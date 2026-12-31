#!/usr/bin/env python3
"""Full art trainer cards: their own list and price history, kept apart from the Pokemon singles (#35).

Runs at the end of every price sync (scripts/sync.py) and writes data/trainers.json. Nothing here is read by
the singles or sealed scoring, and there are no buy calls: the Trainers tab only shows prices and how they move.

A card counts when its name is on config.json's `trainers` list and it is a full art: marked "(Full Art)" or
"(Secret)", numbered past the set (269/193), the last card of a set before 2020, or in a Trainer Gallery,
Galarian Gallery or Shiny Vault. Promos, league, staff and other event prints are left out (#30 covers those).
Mega Evolution cards are tracked at any price; older ones only inside the singles price band.
Prices are TCGplayer market prices, or the listing midpoint when a card has no recent sale, as in the Singles tab.

  python scripts/trainers.py --backfill   # one-time: rebuild from the catalog's git history (needs a full clone)
"""
from __future__ import annotations

import argparse
import json
import re
import subprocess
import sys
from datetime import date
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import (  # noqa: E402
    DATA, ROOT, SINGLE_EXCLUDE_RE, card_era, compact_history, day_index, is_deck_group, load_config, parent_name, put_point, write_json,
)

OUT = DATA / "trainers.json"
GROUP_EXCLUDE = re.compile(r"promo|league|championship|professor program|exclusive|pop series|world|trainer kit|jumbo|miscellaneous", re.I)
MEGA_FROM = "2025-09-26"  # first Mega Evolution set
MARKED = re.compile(r"full art\)|\(secret\)", re.I)


def base_name(name: str) -> str:
    """'Iono - 269/193' / 'N (Supporter) (Full Art)' / "Professor's Research [Professor Oak]" -> the plain card name."""
    n = re.sub(r"\s-\s[A-Za-z]*\d+[a-z]?/[A-Za-z]*\d+|\(.*?\)|\[.*?\]", " ", name or "")
    return re.sub(r"\s+", " ", n).strip()


def is_full_art(name: str, number: str | None, release: str | None) -> bool:
    if MARKED.search(name):
        return True
    num = (number or "").upper()
    if re.match(r"(TG|GG|SV)\d", num):
        return True
    m = re.fullmatch(r"(\d+)/(\d+)", num)
    if not m or not release or release < "2011":
        return False
    n, total = int(m[1]), int(m[2])
    return n > total or (n == total and release < "2020")


def kind(name: str, number: str | None, rarity: str | None) -> str:
    r = (rarity or "").lower()
    if "special illustration" in r:
        return "Special illustration rare"
    if re.match(r"(TG|GG)\d", (number or "").upper()):
        return "Gallery"
    if re.match(r"SV\d", (number or "").upper()):
        return "Shiny Vault"
    if re.search(r"secret|hyper|rainbow|gold", r) or "(secret)" in name.lower():
        return "Secret rare"
    return "Full art"


def era(release: str | None) -> str:
    """card_era(), with the Mega Evolution sets split from Scarlet & Violet. Only this tab splits them."""
    return "mega" if (release or "") >= MEGA_FROM else card_era(release)


def names(cfg: dict) -> dict[str, str]:
    t = cfg.get("trainers") or {}
    return {n: who for who in ("women", "men", "other") for n in t.get(who) or []}


def pick(rows: list[dict], who: dict[str, str]) -> list[dict]:
    """The full art trainers among English single rows: {id, name, number, group, setName, release, price, ...}"""
    out = []
    for r in rows:
        b = base_name(r["name"])
        group = r.get("group") or ""
        if b not in who or not r.get("price") or GROUP_EXCLUDE.search(group) or is_deck_group(group):
            continue
        if SINGLE_EXCLUDE_RE.search(r["name"]) or SINGLE_EXCLUDE_RE.search(group):
            continue
        if is_full_art(r["name"], r.get("number"), r.get("release")):
            out.append({**r, "card": b, "who": who[b]})
    return out


def build(picked: list[dict], old: dict, price_date: str, cfg: dict) -> dict:
    """Today's list and history. Cards enter inside the singles price band and stay while they are near it.
    Mega Evolution cards are all kept, whatever the price (owner's ask, 2026-12-31)."""
    sc = cfg.get("singles") or {}
    lo, hi = sc.get("trackMin", 20), sc.get("trackMax", 450)
    was = {c["id"] for c in old.get("cards", [])}
    today = day_index(date.fromisoformat(price_date))
    hist = {"series": old.get("series") or {}}
    cards, keep = [], set()
    for r in picked:
        p = r["price"]
        if era(r.get("release")) != "mega" and not (lo <= p <= hi or (r["id"] in was and lo * 0.5 <= p <= hi * 2)):
            continue
        cards.append({"id": r["id"], "name": r["name"], "card": r["card"], "who": r["who"], "number": r.get("number"),
                      "setName": r.get("setName"), "group": r.get("group"), "release": r.get("release"), "era": era(r.get("release")),
                      "kind": kind(r["name"], r.get("number"), r.get("rarity")), "price": p, "low": r.get("low"),
                      "img": r.get("img"), "url": r.get("url")})
        put_point(hist, str(r["id"]), today, p)
        keep.add(str(r["id"]))
    # A card missing from today's feed keeps its history for a while.
    grace = cfg["history"].get("missingGraceDays", 30)
    seen = {r["id"] for r in picked}
    for c in old.get("cards", []):
        pts = hist["series"].get(str(c["id"]))
        if c["id"] not in seen and pts and today - max(d for d, _ in pts) <= grace:
            cards.append(c)
            keep.add(str(c["id"]))
    compact_history(hist, today, cfg["history"]["dailyWindowDays"], cfg["history"]["olderBucketDays"], keep)
    cards.sort(key=lambda c: -c["price"])
    return {"priceDate": price_date, "epoch": "2024-01-01", "lastDay": today, "cards": cards, "series": hist["series"]}


def update(singles: dict[int, list], groups: list[dict], price_date: str, release_of):
    """Called by the sync with every single it saw, grouped by parent set."""
    cfg = load_config()
    gby = {g["groupId"]: g for g in groups}
    rows = []
    for gid, lst in singles.items():
        g = gby.get(gid, {})
        rel = release_of(g, price_date) if g else None
        rows += [{**c, "price": c["sprice"], "setName": g.get("name", c.get("group")), "release": rel} for c in lst if c.get("lang") != "ja"]
    picked = pick(rows, names(cfg))
    old = json.loads(OUT.read_text()) if OUT.exists() else {}
    if not picked:  # a broken feed must not empty the list
        print("Trainers: none found today, kept yesterday's list")
        return
    out = build(picked, old, price_date, cfg)
    write_json(OUT, out)
    print(f"Trainers: {len(out['cards'])} full art trainer cards tracked")


def catalog_rows(cat: dict) -> list[dict]:
    groups = {g[0]: g for g in cat["groups"]}
    by_name = {g[1].strip(): g for g in cat["groups"]}
    rows = []
    for pid, name, number, gid, k, prices in cat["items"]:
        if k != "s" or not prices or gid not in groups:
            continue
        g = groups[gid]
        parent = by_name.get(parent_name(g[1]) or "", g)
        rel = None if parent[2] == cat["date"] else parent[2]  # catch-all groups come stamped with today
        rows.append({"id": pid, "name": name, "number": number, "group": g[1], "setName": parent[1], "release": rel,
                     "price": max(v for _s, v in prices), "img": f"https://tcgplayer-cdn.tcgplayer.com/product/{pid}_200w.jpg",
                     "url": f"https://www.tcgplayer.com/product/{pid}"})
    return rows


def backfill():
    cfg = load_config()
    who = names(cfg)
    git = lambda *a: subprocess.run(["git", *a], cwd=ROOT, check=True, capture_output=True, text=True).stdout  # noqa: E731
    days: dict[str, dict] = {}
    for sha in git("log", "--format=%h", "--", "data/catalog/en.json").split():
        cat = json.loads(git("show", f"{sha}:data/catalog/en.json"))
        days.setdefault(cat["date"], cat)  # newest version of each day
    out: dict = {}
    for d in sorted(days):
        out = build(pick(catalog_rows(days[d]), who), out, d, cfg)
    # Prices from before a card reached the price band.
    tracked = {c["id"] for c in out["cards"]}
    for d, cat in days.items():
        for r in pick(catalog_rows(cat), who):
            if r["id"] in tracked:
                put_point(out, str(r["id"]), day_index(date.fromisoformat(d)), r["price"])
    write_json(OUT, out)
    print(f"{len(out['cards'])} cards, {len(days)} days, {min(days)} to {max(days)}")


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--backfill", action="store_true", required=True)
    ap.parse_args()
    backfill()
