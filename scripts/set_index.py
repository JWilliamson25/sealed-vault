#!/usr/bin/env python3
"""Set values: what every English Pokémon set's cards are worth, and how that changes over time.

Every day (workflow "Set values"), through the Scrydex API:
  1. List the English expansions.
  2. Price every card in each one (include=prices, 100 cards a credit).
  3. Per set, record two numbers:
       value  the whole set: every card at its main printing's raw near-mint price
       top10  the chase basket: today's 10 most valuable cards — what investors buy, and what moves sealed
     Only copies that come out of packs count: no tournament, staff, store or promo stamps, no jumbos (#29).
     plus breadth (share of cards worth $1+ that rose over 90 days) and the top cards.
  4. Rebuild each set's value 7, 30, 90 and 180 days ago from Scrydex's per-card price trends (same
     cards, their price then), so the tab shows changes from day one. Real daily points accumulate after.

  --history  one-time: download daily price history for each set's top 10 cards (3 credits a card) so
             the top-10 chart has every day for as far back as Scrydex keeps (about six months).
             Resumes where it stopped; finished sets are skipped.

Writes data/sets_index.json (today) and data/sets_history.json (daily points per set).

  python scripts/set_index.py
  python scripts/set_index.py --history --max-credits 6000
"""
from __future__ import annotations

import argparse
import json
import os
import re
import sys
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import DATA, day_index, load_config, write_json  # noqa: E402
from scrydex_import import HISTORY_COST, Api, Budget, pages, plain_flags  # noqa: E402

OUT = DATA / "sets_index.json"
HIST = DATA / "sets_history.json"
PERIODS = (7, 30, 90, 180)
TOP_N = 10
TIME_LIMIT = 85 * 60  # seconds: stop and save well inside the workflow's 120-minute limit
STARTED = __import__("time").monotonic()
SECONDARY = re.compile(r"first ?edition|shadowless|1st", re.I)  # separate markets; the main printing is the unlimited one
# Which Scrydex variants come out of packs (#29). It's a list of what counts, so a new stamp is left out by default.
PACK = re.compile(r"(normal|holofoil|reverseHolofoil|unlimited\w*|firstEdition\w*|shadowless\w*|\w*ballReverseHolofoil|peelableDitto)", re.I)
NEVER = re.compile(r"stamp|staff|jumbo|metal|league|championship|prerelease|winner", re.I)


def now_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def sdate(s) -> str | None:
    return str(s).replace("/", "-")[:10] if s else None


def raw_nm(v: dict) -> dict | None:
    for p in v.get("prices") or []:
        if p.get("type", "raw") == "raw" and (p.get("condition") or "NM") == "NM" and p.get("market") and not plain_flags(p):
            return p
    return None


def pack_variants(card: dict) -> list[dict]:
    """The card's variants found in packs. Special finishes (cosmos, cracked ice: theme decks, blisters) count only
    for a card with no pack variant at all, such as a promo. Stamps and jumbos never count."""
    vs = [v for v in card.get("variants") or [] if not NEVER.search(v.get("name") or "")]
    return [v for v in vs if PACK.fullmatch(v.get("name") or "")] or vs


def main_printing(card: dict, variants: list[dict] | None = None):
    """(variant, raw price object) of the card's most valuable main printing."""
    best = None
    for v in pack_variants(card) if variants is None else variants:
        p = raw_nm(v)
        if not p:
            continue
        sec = bool(SECONDARY.search(v.get("name") or ""))
        key = (not sec, float(p["market"]))
        if best is None or key > best[0]:
            best = (key, v, p)
    return (best[1], best[2]) if best else (None, None)


def then_price(p: dict, days: int):
    """The price `days` ago, from Scrydex's trend (market minus the change over that period)."""
    t = (p.get("trends") or {}).get(f"days_{days}") or {}
    ch = t.get("price_change")
    if ch is None:
        pc = t.get("percent_change")
        if pc is None or pc <= -100:
            return None
        return float(p["market"]) / (1 + pc / 100)
    v = float(p["market"]) - float(ch)
    return v if v > 0 else None


def image(card: dict, v: dict | None):
    for src in ((v or {}).get("images") or [], card.get("images") or []):
        for i in src:
            if i.get("type", "front") == "front":
                return i.get("medium") or i.get("small") or i.get("large")
    return None


def summarize(exp: dict, cards: list[dict], chase: list[str]) -> dict | None:
    rows = []
    for c in cards:
        v, p = main_printing(c)
        if not p:
            continue
        rows.append({"c": c, "v": v, "p": p, "price": float(p["market"])})
    if not rows:
        return None
    rows.sort(key=lambda r: -r["price"])
    top = rows[:TOP_N]
    value, top10 = sum(r["price"] for r in rows), sum(r["price"] for r in top)

    then = {}
    for d in PERIODS:
        tv, tt, miss_v, miss_t = 0.0, 0.0, 0, 0
        for i, r in enumerate(rows):
            x = then_price(r["p"], d)
            if x is None:
                x = r["price"]
                miss_v += r["price"]
                if i < TOP_N:
                    miss_t += r["price"]
            tv += x
            if i < TOP_N:
                tt += x
        # A period only counts when most of the value has a trend for it.
        then[f"d{d}"] = {"value": round(tv, 2) if miss_v / value <= 0.3 else None,
                         "top10": round(tt, 2) if top10 and miss_t / top10 <= 0.3 else None}

    # Breadth only from cards Scrydex sent a 90-day trend for (bulk results sometimes come without trends).
    worth = [r for r in rows if r["price"] >= 1 and ((r["p"].get("trends") or {}).get("days_90") or {}).get("percent_change") is not None]
    up = [r for r in worth if r["p"]["trends"]["days_90"]["percent_change"] > 0]
    chase_re = [(m, re.compile(rf"\b{re.escape(m)}\b", re.I)) for m in chase]

    def pct(p, d):
        return (((p.get("trends") or {}).get(f"days_{d}") or {}).get("percent_change"))

    tops = []
    for r in top:
        c = r["c"]
        mon = next((m for m, rx in chase_re if rx.search(c.get("name") or "")), None)
        tops.append({"sid": c["id"], "name": c.get("name"), "number": c.get("printed_number") or c.get("number"),
                     "rarity": c.get("rarity"), "variant": r["v"].get("name"), "price": round(r["price"], 2),
                     "ch30": pct(r["p"], 30), "ch90": pct(r["p"], 90), "ch180": pct(r["p"], 180),
                     "img": image(c, r["v"]), **({"chase": mon} if mon else {})})
    name = exp.get("name") or ""
    return {
        "id": exp["id"], "name": name, "series": exp.get("series"), "release": sdate(exp.get("release_date")),
        "total": exp.get("total"), "printed": exp.get("printed_total"), "logo": exp.get("logo"),
        "kind": "promo" if re.search(r"promo|black star|miscellaneous|trainer kit|mcdonald", name, re.I) else "set",
        "seen": len(cards), "n": len(rows), "value": round(value, 2), "top10": round(top10, 2),
        "topIds": [[r["c"]["id"], r["v"].get("name")] for r in top],
        "then": then, "breadth90": round(len(up) / len(worth), 3) if worth else None, "worthN": len([r for r in rows if r["price"] >= 1]),
        "conc": round(rows[0]["price"] / value, 3) if value else None, "cards": tops,
    }


def drop_stamped_history(hist: dict, s: dict, cards: list[dict]) -> str | None:
    """Once per set: past points were built with stamped copies in them (#29). Where that changed today's numbers,
    the old points are wrong too, so remove them; main() then rebuilds what it can from Scrydex's trends."""
    done = hist.setdefault("packOnly", [])
    if s["id"] in done:
        return None
    done.append(s["id"])
    prices = sorted((float(p["market"]) for _v, p in (main_printing(c, c.get("variants") or []) for c in cards) if p), reverse=True)
    value, top10 = sum(prices), sum(prices[:TOP_N])
    if abs(top10 - s["top10"]) >= 0.01:
        hist["series"].pop(s["id"], None)
        hist["historyDone"] = [x for x in hist.get("historyDone") or [] if x != s["id"]]  # --history may fetch it again
    elif abs(value - s["value"]) >= 0.01:  # the top 10 was right: keep it, forget only the whole-set value
        hist["series"][s["id"]] = [[p[0], None, p[2], 2] for p in hist["series"].get(s["id"], []) if p[2] is not None]
    else:
        return None
    return f"{s['name']}: value ${value:,.0f} -> ${s['value']:,.0f}, top 10 ${top10:,.0f} -> ${s['top10']:,.0f}"


def load(path, default):
    return json.loads(path.read_text()) if path.exists() else default


def put(hist: dict, sid: str, day: int, value, top10, flag: int = 0):
    """flag 0 = priced that day; 1 = rebuilt from trends; 2 = imported top-10 history (value unknown).
    A real (flag 0) point is never replaced by a rebuilt or imported one."""
    pts = hist["series"].setdefault(sid, [])
    for i, p in enumerate(pts):
        if p[0] == day:
            old_flag = p[3] if len(p) > 3 else 0
            if old_flag == 0 and flag != 0:
                return
            if flag == 2 and old_flag == 1:  # imported daily top 10 beats a rebuilt one; keep the rebuilt set value
                pts[i] = [day, p[1], top10, 2]
                return
            pts[i] = [day, value, top10] + ([flag] if flag else [])
            return
    pts.append([day, value, top10] + ([flag] if flag else []))
    pts.sort(key=lambda p: p[0])


def import_history(api: Api, sets: list[dict], hist: dict, today: date):
    """Daily raw NM prices of each set's top 10 cards, summed into a top-10 series (flag 2)."""
    done = set(hist.get("historyDone") or [])
    start = (today - timedelta(days=400)).isoformat()
    end = (today - timedelta(days=1)).isoformat()
    n = 0
    for s in sorted(sets, key=lambda s: -s["top10"]):
        if s["id"] in done or s["kind"] == "promo":
            continue
        if __import__("time").monotonic() - STARTED > TIME_LIMIT:
            print(f"  Stopping at the time limit after {n} sets; re-run to continue (finished sets are skipped).")
            break
        per_day: dict[int, list] = {}
        for sid, variant in s["topIds"]:
            params = {"start_date": start, "end_date": end, "page_size": 100, "condition": "NM"}
            if variant:
                params["variant"] = variant
            for e in pages(api, f"/pokemon/v1/cards/{sid}/price_history", params, cost=HISTORY_COST):
                try:
                    d = day_index(date.fromisoformat(sdate(e["date"])))
                except (KeyError, ValueError, TypeError):
                    continue
                px = [x for x in e.get("prices") or [] if x.get("type", "raw") == "raw" and x.get("market")
                      and (x.get("condition") or "NM") == "NM" and not plain_flags(x)
                      and (not variant or x.get("variant") == variant)]
                if px:
                    per_day.setdefault(d, []).append(float(px[0]["market"]))
        need = max(1, int(len(s["topIds"]) * 0.8))
        # Scale up for the few cards missing a day so the series doesn't dip on gaps.
        sums = {d: sum(v) * len(s["topIds"]) / len(v) for d, v in per_day.items() if len(v) >= need}
        if sums:
            # Line the history up with today's top 10 (Scrydex's history and its current price can differ a little).
            recent = [v for d, v in sums.items() if d >= max(sums) - 7]
            scale = s["top10"] / (sum(recent) / len(recent))
            if 0.67 <= scale <= 1.5:
                for d, v in sums.items():
                    put(hist, s["id"], d, None, round(v * scale, 2), flag=2)
            else:
                print(f"  {s['name']}: history skipped (its prices are {scale:.2f}x apart from today's)")
        done.add(s["id"])
        n += 1
        if n % 10 == 0:
            print(f"  history for {n} sets ({api.used} credits)")
    hist["historyDone"] = sorted(done)
    return n


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--history", action="store_true", help="one-time import of daily top-10 history")
    ap.add_argument("--max-credits", type=int, default=None)
    args = ap.parse_args()
    key, team = os.environ.get("SCRYDEX_API_KEY"), os.environ.get("SCRYDEX_TEAM_ID")
    if not key or not team:
        sys.exit("SCRYDEX_API_KEY and SCRYDEX_TEAM_ID aren't set (Settings → Secrets and variables → Actions).")
    cfgall = load_config()
    cfg = {"maxCreditsPerRun": 600, "minCards": 20, **(cfgall.get("setValues") or {})}
    chase = (cfgall.get("gradingGaps") or {}).get("pokemon") or [p["name"] for p in cfgall["chasePokemon"]]
    api = Api(key, team, args.max_credits or cfg["maxCreditsPerRun"])
    today = date.today()
    tday = day_index(today)

    exps = [e for e in pages(api, "/pokemon/v1/expansions", {"page_size": 100})
            if (e.get("language_code") or "EN").upper() == "EN"]
    exps.sort(key=lambda e: sdate(e.get("release_date")) or "9999")
    print(f"{len(exps)} English expansions ({api.used} credits)")

    old = load(OUT, {})
    old_sets = {s["id"]: s for s in old.get("sets", [])}
    hist = load(HIST, {"epoch": "2024-01-01", "series": {}})
    sets, skipped, odd = [], [], {}  # odd: variant names that are neither pack copies nor stamps, for the log
    try:
        for e in exps:
            if (e.get("total") or 0) < cfg["minCards"] and not re.search(r"promo", e.get("name") or "", re.I):
                skipped.append(e.get("name"))
                continue
            cards = list(pages(api, f"/pokemon/v1/expansions/{e['id']}/cards", {"include": "prices", "page_size": 100}))
            for v in (v.get("name") or "" for c in cards for v in c.get("variants") or []):
                if not PACK.fullmatch(v) and not NEVER.search(v):
                    odd[v] = odd.get(v, 0) + 1
            s = summarize(e, cards, chase)
            if not s:
                print(f"  {e.get('name')}: {len(cards)} cards, none with a raw near-mint price")
                continue
            sets.append(s)
            fixed = drop_stamped_history(hist, s, cards)
            if fixed:
                print(f"  Stamped copies taken out, history restarted. {fixed}")
            put(hist, s["id"], tday, s["value"], s["top10"])
            for d in PERIODS:  # rebuilt points, only where no real one exists yet
                t = s["then"][f"d{d}"]
                if t["value"] is not None or t["top10"] is not None:
                    put(hist, s["id"], tday - d, t["value"], t["top10"], flag=1)
    except Budget:
        print(f"Credit cap reached after {len(sets)} sets; the rest keep yesterday's numbers.")
        done = {s["id"] for s in sets}
        sets += [s for sid, s in old_sets.items() if sid not in done]

    if odd:
        print("Special finishes left out, unless a card has nothing else: " + ", ".join(f"{k} ({n})" for k, n in sorted(odd.items())))
    hist["lastDay"] = tday
    imported = 0
    if args.history:
        try:
            imported = import_history(api, sets, hist, today)
        except Budget:
            print("Credit cap reached during the history import; re-run to continue (finished sets are skipped).")

    write_json(HIST, hist)
    write_json(OUT, {"packOnly": all(s["id"] in hist.get("packOnly", []) for s in sets), "asOf": today.isoformat(), "checkedAt": now_iso(), "creditsUsed": api.used,
                     "historySets": len(hist.get("historyDone") or []), "skipped": skipped, "sets": sets})
    print(f"{len(sets)} sets priced; history imported for {imported} sets. Credits used: {api.used}.")


if __name__ == "__main__":
    main()
