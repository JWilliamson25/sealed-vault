#!/usr/bin/env python3
"""Grading gaps: cards whose raw copies are cheap but whose PSA 9 / PSA 10 copies sell for a lot.

Two steps, both through the Scrydex API (secrets SCRYDEX_API_KEY and SCRYDEX_TEAM_ID):

  discover  Search every English card of the Pokémon in config.json → gradingGaps.pokemon, with today's
            raw and graded prices and the PSA population. Keep the printings where a raw near-mint copy
            is cheap and a PSA 10 or PSA 9 is worth many times more. About 1 credit per 100 cards.
            Runs weekly (gradingGaps.discoverEveryDays), or with --discover.
  refresh   For every candidate, download its actual eBay sales from the last 200 days (raw, PSA 9,
            PSA 10, with sale dates and links). One credit per card, two when a card sells so often
            that its graded sales don't fit on the first page. Runs every day.

Writes data/grading_gaps.json. The Grading gaps tab scores the cards in the browser, and only calls a
card "verified" when its graded sales are recent — a price guide's estimate is never enough.

  python scripts/grading_gaps.py                 # refresh, plus discover if it's due
  python scripts/grading_gaps.py --discover      # force a discovery pass
  python scripts/grading_gaps.py --max-credits 300
"""
from __future__ import annotations

import argparse
import json
import os
import sys
from datetime import date, datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import DATA, load_config, write_json  # noqa: E402
from scrydex_import import Api, Budget, pages, plain_flags  # noqa: E402

OUT = DATA / "grading_gaps.json"
SOLD_DAYS = 200          # sales window downloaded per card (the tab uses the last 6 months)
KEEP_SALES = 30          # most recent sales kept per grade
POP_HIST_KEEP = 40       # discovery snapshots of the PSA population kept per card

DEFAULTS = {
    "rawMax": 25,            # most a raw near-mint copy may cost to be a candidate
    "psa10Min": 300,         # PSA 10 worth at least this much …
    "psa9Min": 120,          # … or a PSA 9 worth at least this much
    "minMultiple": 12,       # PSA 10 (or PSA 9 x 3) at least this many times the raw price
    "maxCandidates": 60,     # cards whose eBay sales are downloaded every day
    "discoverEveryDays": 7,
    "maxCreditsPerRun": 450,
    "pokemon": [],
}


def now_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def is_english(c: dict) -> bool:
    return (c.get("language_code") or (c.get("expansion") or {}).get("language_code") or "EN").upper() == "EN"


def sdate(s) -> str | None:
    """Scrydex dates are YYYY/MM/DD."""
    return str(s).replace("/", "-")[:10] if s else None


def variant_prices(v: dict) -> dict:
    """Raw near-mint and PSA 9 / 10 market prices of one printing (normal copies only)."""
    out = {}
    for p in v.get("prices") or []:
        if not p.get("market") or plain_flags(p):
            continue
        if p.get("type", "raw") == "raw" and (p.get("condition") or "NM") == "NM":
            out["raw"] = float(p["market"])
            if p.get("low"):
                out["rawLow"] = float(p["low"])
            pc = ((p.get("trends") or {}).get("days_90") or {}).get("percent_change")
            if pc is not None:
                out["raw90"] = round(float(pc), 1)
        elif p.get("type") == "graded" and str(p.get("company", "")).upper() == "PSA":
            g = str(p.get("grade", "")).strip()
            if g in ("10", "10.0"):
                out["psa10"] = float(p["market"])
            elif g in ("9", "9.0"):
                out["psa9"] = float(p["market"])
    return out


def variant_pop(v: dict) -> dict | None:
    for r in v.get("pop_reports") or []:
        if str(r.get("company", "")).upper() != "PSA":
            continue
        g = {str(x.get("grade")): int(x.get("count") or 0) for x in r.get("grades") or []}
        total = int(r.get("grade_total") or r.get("total") or 0)
        return {"psa10": g.get("10", 0), "psa9": g.get("9", 0), "psa8": g.get("8", 0), "total": total}
    return None


def is_candidate(px: dict, cfg: dict) -> bool:
    raw = px.get("raw")
    if not raw or raw > cfg["rawMax"] or raw < 0.25:
        return False
    p10, p9 = px.get("psa10") or 0, px.get("psa9") or 0
    big = p10 >= cfg["psa10Min"] or p9 >= cfg["psa9Min"]
    gap = max(p10, p9 * 3) / raw >= cfg["minMultiple"]
    return big and gap


def search(api: Api, mon: str):
    # Prices only: asking for prices and pop_reports together came back without prices (Dec 2026 run).
    params = {"q": f'name:"{mon}"', "include": "prices", "page_size": 100}
    return [c for c in pages(api, "/pokemon/v1/cards", params) if is_english(c)]


def fetch_pop(api: Api, sid: str, variant: str | None):
    """PSA population of one printing (1 credit)."""
    r = api.get(f"/pokemon/v1/cards/{sid}", {"include": "pop_reports"}) or {}
    card = r.get("data") or {}
    vs = card.get("variants") or []
    v = next((x for x in vs if x.get("name") == variant), None) or (vs[0] if len(vs) == 1 else None)
    return variant_pop(v) if v else None


def price_shape(c: dict) -> dict:
    """What one card's price data looks like (field names and a few values, no secrets), for diagnosing a run."""
    return {"id": c.get("id"), "name": c.get("name"), "keys": sorted(c.keys()),
            "variants": [{"name": v.get("name"), "keys": sorted(v.keys()),
                          "prices": [{k: p.get(k) for k in ("type", "condition", "company", "grade", "market", "low", "is_perfect", "is_signed", "is_error")}
                                     for p in (v.get("prices") or [])[:8]]} for v in (c.get("variants") or [])[:4]]}


def discover(api: Api, cfg: dict, old: dict) -> tuple[dict, list, int | None]:
    found: dict[str, dict] = {}
    log = []
    diag = {"sample": None, "closest": []}
    searched = set()
    mons = cfg["pokemon"]
    start = int(old.get("discoverResume") or 0) % max(1, len(mons))  # pick up where a capped run stopped
    resume = None
    for i, mon in enumerate(mons[start:]):  # a capped run resumes here next time; a full pass ends the cycle
        try:
            cards = search(api, mon)
        except Budget:
            log.append(f"Stopped at the credit cap before {mon}; the rest keep their earlier candidates and are searched next run.")
            print(f"  {log[-1]}")
            resume = start + i
            break
        searched.add(mon)
        n = 0
        priced = sum(1 for c in cards if any(variant_prices(v).get("raw") for v in c.get("variants") or []))
        if diag["sample"] is None and cards:
            diag["sample"] = price_shape(cards[0])
        for c in cards:
            for v in c.get("variants") or []:  # the near misses, to tune the thresholds if nothing qualifies
                px = variant_prices(v)
                if px.get("raw") and px["raw"] <= cfg["rawMax"] and (px.get("psa10") or px.get("psa9")):
                    diag["closest"].append([round(max(px.get("psa10") or 0, (px.get("psa9") or 0) * 3) / px["raw"], 1),
                                            c.get("name"), (c.get("expansion") or {}).get("name"), v.get("name"), px])
            exp = c.get("expansion") or {}
            for v in c.get("variants") or []:
                px = variant_prices(v)
                if not is_candidate(px, cfg):
                    continue
                key = f"{c['id']}|{v.get('name')}"
                if key in found:
                    continue
                img = next((i.get("medium") or i.get("small") for i in (v.get("images") or c.get("images") or [])
                            if i.get("type", "front") == "front"), None)
                found[key] = {
                    "key": key, "sid": c["id"], "variant": v.get("name"), "pokemon": mon,
                    "name": c.get("name"), "number": c.get("printed_number") or c.get("number"),
                    "rarity": c.get("rarity"), "set": exp.get("name"), "setId": exp.get("id"),
                    "release": sdate(exp.get("release_date")), "img": img,
                    "guide": {**px, "asOf": date.today().isoformat()},
                    "pop": None,
                }
                n += 1
        log.append(f"{mon}: {len(cards)} cards, {priced} with a raw price, {n} candidates")
        print(f"  {log[-1]} ({api.used} credits)")
    # PSA population for the new candidates (searching with pop_reports dropped the prices).
    prev_pop = {c["key"]: c.get("pop") for c in old.get("cards", [])}
    for k, c in found.items():
        try:
            c["pop"] = fetch_pop(api, c["sid"], c["variant"]) or prev_pop.get(k)
        except Budget:
            c["pop"] = prev_pop.get(k)
            log.append("Credit cap reached while fetching PSA populations; the rest keep their last ones.")
            break
    # Pokémon not reached this time keep their previous candidates.
    for c in old.get("cards", []):
        if c.get("pokemon") not in searched and c["key"] not in found:
            found[c["key"]] = c
    # Keep each card's population history across discoveries (to see a pop rising fast).
    prev = {c["key"]: c for c in old.get("cards", [])}
    today = date.today().isoformat()
    for k, c in found.items():
        hist = list((prev.get(k) or {}).get("popHist") or [])
        if c["pop"] and (not hist or hist[-1][0] != today):
            hist.append([today, c["pop"]["psa10"], c["pop"]["psa9"], c["pop"]["total"]])
        c["popHist"] = hist[-POP_HIST_KEEP:]
        if c["pop"]:
            c["pop"]["asOf"] = today
        if k in prev and prev[k].get("sold"):
            c["sold"] = prev[k]["sold"]  # keep the last sales until today's refresh replaces them
    diag["closest"] = sorted(diag["closest"], key=lambda x: -x[0])[:15]
    log.append({"diagnostics": diag})
    return found, log, resume


def listing_ok(x: dict) -> bool:
    return bool(x.get("price")) and not (x.get("is_signed") or x.get("is_error") or x.get("is_perfect")) \
        and (x.get("currency") or "USD").upper() == "USD"


def sold_for(api: Api, c: dict) -> dict:
    """The card's eBay sales over the last SOLD_DAYS days, newest first, split into raw / PSA 9 / PSA 10."""
    path = f"/pokemon/v1/cards/{c['sid']}/listings"
    base = {"days": SOLD_DAYS, "page_size": 100, "source": "ebay"}
    if c.get("variant"):
        base["variant"] = c["variant"]
    first = api.get(path, base) or {}
    items = list(first.get("data") or [])
    # A busy card's raw sales can fill the page; fetch its PSA sales on their own so none are missed.
    if len(items) >= 100:
        more = api.get(path, {**base, "company": "PSA"}) or {}
        seen = {x.get("id") for x in items}
        items += [x for x in more.get("data") or [] if x.get("id") not in seen]
    out = {"raw": [], "psa9": [], "psa10": []}
    for x in items:
        if not listing_ok(x):
            continue
        comp, grade = str(x.get("company") or "").upper(), str(x.get("grade") or "").strip()
        row = [sdate(x.get("sold_at")), round(float(x["price"]), 2), x.get("url") or "", (x.get("title") or "")[:120]]
        if not comp and not grade:
            out["raw"].append(row)
        elif comp == "PSA" and grade in ("10", "10.0"):
            out["psa10"].append(row)
        elif comp == "PSA" and grade in ("9", "9.0"):
            out["psa9"].append(row)
    for k in out:
        out[k] = sorted((r for r in out[k] if r[0]), key=lambda r: r[0], reverse=True)[:KEEP_SALES]
    out["checkedAt"] = now_iso()
    out["days"] = SOLD_DAYS
    return out


def rank_key(c: dict):
    """Which candidates get their sales downloaded first when there are more than maxCandidates."""
    g = c.get("guide") or {}
    raw = g.get("raw") or 1
    val = max(g.get("psa10") or 0, (g.get("psa9") or 0) * 3)
    return -(val / raw)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--discover", action="store_true", help="search for candidates even if it isn't due")
    ap.add_argument("--max-credits", type=int, default=None)
    args = ap.parse_args()

    key, team = os.environ.get("SCRYDEX_API_KEY"), os.environ.get("SCRYDEX_TEAM_ID")
    if not key or not team:
        sys.exit("SCRYDEX_API_KEY and SCRYDEX_TEAM_ID aren't set. Add them under Settings → Secrets and "
                 "variables → Actions (a Scrydex Starter plan covers this tab's daily use).")
    cfg = {**DEFAULTS, **(load_config().get("gradingGaps") or {})}
    if not cfg["pokemon"]:
        cfg["pokemon"] = [p["name"] for p in load_config()["chasePokemon"]]
    api = Api(key, team, args.max_credits or cfg["maxCreditsPerRun"])

    old = {}
    if OUT.exists():
        old = json.loads(OUT.read_text())
    last_disc = old.get("discoveredAt")
    due = args.discover or not last_disc or old.get("discoverResume") is not None or \
        (date.today() - date.fromisoformat(last_disc[:10])).days >= cfg["discoverEveryDays"]

    out = {k: old.get(k) for k in ("discoveredAt", "discoverLog", "discoverResume")}
    if due:
        print(f"Discovering candidates across {len(cfg['pokemon'])} Pokémon…")
        # Leave enough credits for today's sales refresh.
        cap = api.max
        api.max = max(0, cap - int(cfg["maxCandidates"] * 1.2))
        found, log, resume = discover(api, cfg, old)
        api.max = cap
        cards = list(found.values())
        out["discoverLog"], out["discoverResume"] = log, resume
        if resume is None:  # finished: next full search in discoverEveryDays
            out["discoveredAt"] = now_iso()
    else:
        cards = old.get("cards", [])
    cards.sort(key=rank_key)

    refreshed = 0
    try:
        for c in cards[: cfg["maxCandidates"]]:
            c["sold"] = sold_for(api, c)
            refreshed += 1
    except Budget:
        print(f"Credit cap reached after {refreshed} cards; the rest keep their previous sales (dated).")

    out.update({
        "checkedAt": now_iso(), "creditsUsed": api.used, "refreshed": refreshed,
        "criteria": {k: cfg[k] for k in ("rawMax", "psa10Min", "psa9Min", "minMultiple", "maxCandidates")},
        "soldDays": SOLD_DAYS, "cards": cards,
    })
    write_json(OUT, out)
    print(f"{len(cards)} candidates, eBay sales refreshed for {refreshed}. Credits used: {api.used}.")


if __name__ == "__main__":
    main()
