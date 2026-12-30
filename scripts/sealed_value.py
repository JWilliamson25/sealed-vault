#!/usr/bin/env python3
"""Sealed vs set value: is a set's sealed product cheap or dear for what its cards are worth?

Runs at the end of every price sync (scripts/sync.py) and writes data/sealed_value.json.

A plain "sealed price / set value" ratio misleads: a set worth twice as much doesn't have boxes that
cost twice as much, so every valuable set would look cheap. Instead, per era and per format:

  expected price = level x (set value ^ slope)

  slope  how fast sealed rises with set value in that era (median of the slopes between pairs of sets)
  level  the median set's level; main sets and special sets (no booster box, e.g. 151) are kept apart
  gap    actual price vs expected, in %. The set being judged is left out of its own comparison.

A set's gap is the median over its formats. Set value = every card at its main printing's raw near-mint
price, pack copies only (data/sets_index.json), with galleries and vaults added to their parent set, since they come out
of the same packs. Sealed prices are TCGplayer sales only, for every set, not just the chase sets.

  python scripts/sealed_value.py              # recompute from the prices already in data/
  python scripts/sealed_value.py --backfill   # one-time: rebuild past days from the catalog's git history
"""
from __future__ import annotations

import argparse
import json
import math
import re
import subprocess
import sys
import unicodedata
from datetime import date
from pathlib import Path
from statistics import median

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import (  # noqa: E402
    DATA, HISTORY_PATH, ROOT, classify_sealed, compact_history, day_index, index_to_date, load_config, parent_name,
    write_json,
)

OUT = DATA / "sealed_value.json"
FORMATS = ("booster_box", "pc_etb", "etb", "booster_bundle", "pack")
# XY and older are left out: too few boxes sell for a steady price, and the comparison swung wildly.
ERAS = ("Mega Evolution", "Scarlet & Violet", "Sword & Shield", "Sun & Moon")
DEFAULTS = {"cheapGap": -15, "dearGap": 20, "minPeers": 8, "minGroupPeers": 3, "minFormats": 2, "maxOneCard": 0.4,
            "fallingTop90": -10, "tooNewDays": 60, "carryDays": 30}
# Bundles of several products, promo packs and part boxes: not the plain format.
ODD = re.compile(r"\bset of\b|\bhalf\b|fun pack|\bmini\b|hanger|art bundle|\bcase\b|display|promo|trick or trade", re.I)


def norm(name: str) -> str:
    """'SWSH06: Chilling Reign' / 'SM - Team Up' / 'Pokémon GO' -> a name both price sources agree on."""
    n = unicodedata.normalize("NFD", name or "").encode("ascii", "ignore").decode().lower()
    n = re.sub(r"^(swsh|sm|sv|me|xy)\d*(pt\d+)?\s*(:|-)\s*", "", n).replace("&", "and")
    n = re.sub(r"[^a-z0-9]+", " ", n).strip()
    n = re.sub(r" base set$", "", n)
    return {"sm": "sun and moon", "151": "scarlet and violet 151"}.get(n, n)


def product_format(name: str) -> str | None:
    if ODD.search(name):
        return None
    t = classify_sealed(name)
    if t == "etb" and re.search(r"\bplus\b", name, re.I):
        return None  # ETB Plus holds more packs than an ETB
    return t if t in FORMATS else None


# ------------------------------------------------------------------ inputs ---

def card_sets(index: dict, chase: list[str]) -> list[dict]:
    """Card value per set, with galleries and vaults folded into the set they're pulled from."""
    by_name = {s["name"]: s for s in index["sets"]}
    out: dict[str, dict] = {}
    parts: dict[str, list] = {}
    for s in index["sets"]:
        if s.get("series") not in ERAS or s.get("kind") == "promo":
            continue
        p = parent_name(s["name"])
        parent = by_name[p] if p in by_name else s
        parts.setdefault(parent["id"], []).append(s)
        out[parent["id"]] = parent
    rows = []
    for sid, s in out.items():
        ps = parts[sid]
        value = sum(p["value"] for p in ps)
        cards = sorted((c for p in ps for c in p["cards"]), key=lambda c: -c["price"])[:10]
        then = [p["then"].get("d90") or {} for p in ps]
        t90 = sum(t["top10"] for t in then) if all(t.get("top10") for t in then) else None
        v90 = sum(t["value"] for t in then) if all(t.get("value") for t in then) else None
        rows.append({
            "id": sid, "ids": [p["id"] for p in ps], "name": s["name"], "series": s["series"], "release": s["release"],
            "value": round(value, 2), "top10": round(sum(c["price"] for c in cards), 2),
            "topCard": {"name": cards[0]["name"], "price": cards[0]["price"]},
            "oneCard": round(cards[0]["price"] / value, 3), "chase": [m for m in chase if any(re.search(rf"\b{re.escape(m)}\b", c["name"], re.I) for c in cards)],
            "top90": round((sum(p["top10"] for p in ps) / t90 - 1) * 100, 1) if t90 else None,
            "value90": round((value / v90 - 1) * 100, 1) if v90 else None,
        })
    return rows


def chase_names(conf: dict) -> list[str]:
    return [c["name"] for c in conf.get("chasePokemon") or []]


def group_ids(groups: list) -> dict[str, int]:
    """Normalised set name -> TCGplayer group id. groups: [[id, name, ...], ...]"""
    out = {}
    for g in groups:
        out.setdefault(norm(g[1]), g[0])
    return out


def catalog_products(cat: dict, sales: dict | None, day: int) -> list[dict]:
    """Sealed products from the catalog. Its price can be a listing midpoint, so where the sync keeps a
    sales-only history (`sales`) that wins, and a tracked product with no sale that day is left out."""
    rows = []
    for pid, name, _num, gid, kind, prices in cat["items"]:
        fmt = product_format(name) if kind == "p" and prices else None
        if not fmt:
            continue
        price, src = max(v for _s, v in prices), "catalog"
        pts = (sales or {}).get(str(pid))
        if pts:
            price, src = next((v for d, v in pts if d == day), None), "sales"
        if price:
            rows.append({"id": pid, "groupId": gid, "name": name, "type": fmt, "price": price, "src": src})
    return rows


# ------------------------------------------------------------------- model ---

def curve(peers: list[dict], fmt: str, key: str, cfg: dict) -> dict | None:
    """One era's curve for one format: {"slope", "main", "special"} (log levels; None with too few sets)."""
    pts = [(math.log(p[key]), math.log(p["prices"][fmt]), p["special"]) for p in peers if fmt in p["prices"]]
    slopes = [(b[1] - a[1]) / (b[0] - a[0]) for i, a in enumerate(pts) for b in pts[i + 1:]
              if a[2] == b[2] and abs(b[0] - a[0]) >= 0.2]
    if len(pts) < cfg["minPeers"] - 1 or len(slopes) < 3:
        return None
    slope = min(1.0, max(0.0, median(slopes)))
    out = {"slope": round(slope, 4)}
    for k, special in (("main", False), ("special", True)):
        lv = [y - slope * x for x, y, sp in pts if sp == special]
        out[k] = round(median(lv), 4) if len(lv) >= cfg["minGroupPeers"] else None
    return out


def expected(target: dict, peers: list[dict], fmt: str, key: str, cfg: dict):
    """Price `target` would have if it followed its era's curve, from the other sets. None = too few peers."""
    c = curve([p for p in peers if p["id"] != target["id"]], fmt, key, cfg)
    level = c and c["special" if target["special"] else "main"]
    return None if level is None else math.exp(level + c["slope"] * math.log(target[key]))


def gaps(rows: list[dict], key: str, cfg: dict) -> dict[str, dict]:
    """{set id: {format: expected price}} on the given value measure."""
    out = {}
    for r in rows:
        peers = [p for p in rows if p["series"] == r["series"]]
        exp = {f: expected(r, peers, f, key, cfg) for f in r["prices"]}
        out[r["id"]] = {f: e for f, e in exp.items() if e}
    return out


def set_gap(prices: dict, exp: dict, cfg: dict) -> float | None:
    logs = [math.log(prices[f] / e) for f, e in exp.items()]
    return round((math.exp(median(logs)) - 1) * 100, 1) if len(logs) >= cfg["minFormats"] else None


def judge(r: dict, cfg: dict) -> tuple[str, str]:
    """The call, most cautious rule first."""
    g, gt = r["gap"], r["gapTop"]
    if r["ageDays"] is not None and r["ageDays"] < cfg["tooNewDays"]:
        return "new", "Out for under two months: release prices haven't settled."
    if g is None:
        return "no_peers", "Not enough comparable sets with sealed prices in its era to say."
    if g >= cfg["dearGap"]:
        return "dear", f"Sealed costs {g:.0f}% more than this era's sets of similar card value."
    if g > cfg["cheapGap"]:
        return "fair", "Sealed is about where its card value puts it."
    cheap = f"Sealed is {-g:.0f}% under this era's sets of similar card value"
    if r["print"] == "printing":
        return "printing", f"{cheap}, but it's still being printed or not confirmed finished, which is the usual reason."
    if r["oneCard"] > cfg["maxOneCard"]:
        return "one_card", f"{cheap}, but {r['oneCard'] * 100:.0f}% of the set's value is one card ({r['topCard']['name']})."
    if gt is None or gt > cfg["cheapGap"] / 3:
        return "fair", "Cheap against the whole set's value, but not against its ten best cards, so the gap isn't solid."
    if r["top90"] is not None and r["top90"] <= cfg["fallingTop90"]:
        return "falling", f"{cheap}, but its top cards fell {-r['top90']:.0f}% in 90 days, so the gap may close the wrong way."
    return "candidate", f"{cheap}, its print run is over or likely over, and its value isn't one card."


def print_state(name: str, gid: int, age_days: int | None, overrides: dict) -> str:
    o = overrides.get(name) or overrides.get(str(gid)) or {}
    st = o.get("printStatus") if isinstance(o, dict) else None
    if st in ("out_of_print", "likely_out_of_print"):
        return "out"
    if st == "in_print" or age_days is None or age_days < 730:
        return "printing"
    return "out"


def day_rows(sets: list[dict], products: list[dict], gmap: dict[str, int]) -> list[dict]:
    """Join card value with sealed prices. Versions of one format (two ETB arts) use their median."""
    by_gid: dict[int, dict] = {}
    for p in products:
        by_gid.setdefault(p["groupId"], {}).setdefault(p["type"], []).append(p)
    rows = []
    for s in sets:
        gid = gmap.get(norm(s["name"]))
        fm = by_gid.get(gid) or {}
        if not fm:
            continue
        rows.append({**s, "gid": gid, "prices": {f: round(median(x["price"] for x in fm[f]), 2) for f in FORMATS if f in fm},
                     "products": [{k: x.get(k) for k in ("id", "name", "type", "price", "src", "date")} for f in FORMATS for x in fm.get(f, [])]})
    return rows


# ---------------------------------------------------------------- the file ---

def build(products: list[dict], groups: list, price_date: str, old: dict | None = None) -> dict:
    conf = load_config()
    cfg = {**DEFAULTS, **(conf.get("sealedValue") or {})}
    old = old if old is not None else (json.loads(OUT.read_text()) if OUT.exists() else {})
    today = date.fromisoformat(price_date)
    day = day_index(today)
    index = json.loads((DATA / "sets_index.json").read_text())
    names = {g[0]: g[1] for g in groups}

    # A product with no sale today keeps its last sale price for a while.
    products = [{**p, "date": p.get("date") or price_date} for p in products]
    have = {p["id"] for p in products}
    for r in old.get("sets", []):
        for p in r["products"]:
            if p["id"] not in have and p.get("src") == "sales" and p.get("date") and (today - date.fromisoformat(p["date"])).days <= cfg["carryDays"]:
                products.append({**p, "groupId": r["gid"]})

    rows = day_rows(card_sets(index, chase_names(conf)), products, group_ids(groups))
    has_box = {p["groupId"] for p in products if p["type"] == "booster_box"} | {r["gid"] for r in old.get("sets", []) if not r["special"]}
    for r in rows:
        r["special"] = r["gid"] not in has_box
        r["ageDays"] = (today - date.fromisoformat(r["release"])).days if r["release"] else None
        r["print"] = print_state(names.get(r["gid"], ""), r["gid"], r["ageDays"], conf.get("setOverrides") or {})
    settled = [r for r in rows if r["ageDays"] is None or r["ageDays"] >= cfg["tooNewDays"]]
    by_value, by_top = gaps(settled, "value", cfg), gaps(settled, "top10", cfg)

    # Gaps worked out while set values still held stamped copies (#29) can't be compared with today's: start over.
    pack_only = bool(index.get("packOnly"))
    hist = (old.get("history") or {}) if pack_only == bool(old.get("packOnly")) else {}
    for r in rows:
        exp = by_value.get(r["id"], {})
        r["expected"] = {f: round(e, 2) for f, e in exp.items()}
        r["gap"] = set_gap(r["prices"], exp, cfg)
        r["gapTop"] = set_gap(r["prices"], by_top.get(r["id"], {}), cfg)
        r["call"], r["why"] = judge(r, cfg)
        if r["gap"] is not None:
            pts = [p for p in hist.get(r["id"], []) if p[0] != day]
            hist[r["id"]] = sorted(pts + [[day, r["gap"]]])
        same = [p for p in settled if p["series"] == r["series"] and p["special"] == r["special"] and p["id"] != r["id"]]
        if r["call"] == "dear" and r["print"] == "out" and sum(p["print"] == "printing" for p in same) * 2 >= len(same):
            r["why"] += " Half or more of the sets it's compared with are still being printed, so part of that is normal."
    curves = {era: {f: c for f in FORMATS if (c := curve([p for p in settled if p["series"] == era], f, "value", cfg))} for era in ERAS}
    h = {"series": hist}
    compact_history(h, day, conf["history"]["dailyWindowDays"], conf["history"]["olderBucketDays"], set(hist))
    order = {s: i for i, s in enumerate(ERAS)}
    rows.sort(key=lambda r: (order[r["series"]], r["release"] or ""))
    return {"date": price_date, "packOnly": pack_only, "cardsAsOf": index["asOf"], "epoch": "2024-01-01", "formats": list(FORMATS),
            "rules": cfg, "curves": curves, "sets": rows, "history": h["series"]}


def update(sealed: list[dict], groups: list[dict], price_date: str):
    """Called by the sync with every set's sealed products at today's sales-only prices."""
    products = []
    for s in sealed:
        fmt = product_format(s["name"])
        if fmt and s.get("price"):
            products.append({"id": s["id"], "groupId": s["groupId"], "name": s["name"], "type": fmt, "price": s["price"], "src": "sales"})
    out = build(products, [[g["groupId"], g["name"]] for g in groups], price_date)
    write_json(OUT, out)
    print(f"Sealed vs set value: {len(out['sets'])} sets, {sum(r['call'] == 'candidate' for r in out['sets'])} worth a look")


def value_on(series: dict, ids: list[str], day: int) -> float | None:
    """Whole-set value on a past day, interpolated between the days it's known."""
    total = 0.0
    for sid in ids:
        pts = [(p[0], p[1]) for p in series.get(sid, []) if p[1]]
        before, after = [p for p in pts if p[0] <= day], [p for p in pts if p[0] >= day]
        if not before or not after:
            return None
        (d0, v0), (d1, v1) = before[-1], after[0]
        total += v0 if d1 == d0 else v0 + (v1 - v0) * (day - d0) / (d1 - d0)
    return total


def backfill() -> dict:
    """Gap history from every past version of data/catalog/en.json in git (needs a full clone)."""
    conf = load_config()
    cfg = {**DEFAULTS, **(conf.get("sealedValue") or {})}
    sales = json.loads(HISTORY_PATH.read_text())["series"]
    values = json.loads((DATA / "sets_history.json").read_text())["series"]
    sets = card_sets(json.loads((DATA / "sets_index.json").read_text()), chase_names(conf))
    hist: dict[str, list] = {}
    done = set()
    git = lambda *a: subprocess.run(["git", *a], cwd=ROOT, check=True, capture_output=True, text=True).stdout  # noqa: E731
    for sha in git("log", "--format=%h", "--", "data/catalog/en.json").split():
        cat = json.loads(git("show", f"{sha}:data/catalog/en.json"))
        day = day_index(date.fromisoformat(cat["date"]))
        if day in done:
            continue
        done.add(day)
        products = catalog_products(cat, sales, day)
        has_box = {p["groupId"] for p in products if p["type"] == "booster_box"}
        rows = []
        for r in day_rows(sets, products, group_ids(cat["groups"])):
            v = value_on(values, r["ids"], day)
            age = (index_to_date(day) - date.fromisoformat(r["release"])).days
            if v and age >= cfg["tooNewDays"]:
                rows.append({**r, "value": v, "special": r["gid"] not in has_box})
        for sid, exp in gaps(rows, "value", cfg).items():
            g = set_gap(next(r for r in rows if r["id"] == sid)["prices"], exp, cfg)
            if g is not None:
                hist.setdefault(sid, []).append([day, g])
    print(f"Rebuilt {len(done)} days for {len(hist)} sets")
    return {k: sorted(v) for k, v in hist.items()}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--backfill", action="store_true", help="one-time: rebuild gap history from git")
    args = ap.parse_args()
    cat = json.loads((DATA / "catalog" / "en.json").read_text())
    products = catalog_products(cat, json.loads(HISTORY_PATH.read_text())["series"], day_index(date.fromisoformat(cat["date"])))
    old = json.loads(OUT.read_text()) if OUT.exists() else {}
    if args.backfill:
        old = {**old, "history": backfill(), "packOnly": bool(json.loads((DATA / "sets_index.json").read_text()).get("packOnly"))}
    out = build(products, cat["groups"], cat["date"], old)
    write_json(OUT, out)
    missing = [s["name"] for s in card_sets(json.loads((DATA / "sets_index.json").read_text()), []) if s["id"] not in {r["id"] for r in out["sets"]}]
    print(f"{len(out['sets'])} sets for {out['date']}. No sealed prices: {', '.join(missing) or 'none'}")


if __name__ == "__main__":
    main()
