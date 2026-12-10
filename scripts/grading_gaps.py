#!/usr/bin/env python3
"""Grading gaps: cards whose raw copies are cheap but whose PSA 9 / PSA 10 copies sell for a lot.

Scrydex's card data stopped carrying graded prices, trends and PSA population in Dec 2026, so graded
values come only from actual sold listings (eBay, with sale dates). Through the Scrydex API (secrets
SCRYDEX_API_KEY and SCRYDEX_TEAM_ID):

  catalog  Weekly: every English printing of the Pokémon in config.json → gradingGaps.pokemon whose raw
           near-mint copy costs rawMin–rawMax (about 1 credit per 100 cards).
  scan     Daily: check a batch of those printings' PSA sales over the last 200 days (1 credit each),
           never-checked and oldest sets first, rechecking each about monthly. A printing whose PSA 10 or
           PSA 9 sales clear the thresholds becomes a candidate.
  refresh  Daily: download every candidate's full sales (raw, PSA 9, PSA 10).

Writes data/grading_gaps.json (the tab) and data/grading_gaps_scan.json (catalog and scan results).

  python scripts/grading_gaps.py                     # daily run
  python scripts/grading_gaps.py --discover --scan 2000 --max-credits 2600   # rebuild the catalog, scan a lot
"""
from __future__ import annotations

import argparse
import json
import os
import re
import sys
from datetime import date, datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import DATA, load_config, write_json  # noqa: E402
from scrydex_import import Api, Budget, pages, plain_flags  # noqa: E402

OUT = DATA / "grading_gaps.json"
SOLD_DAYS = 200          # sales window downloaded per card (the tab uses the last 6 months)
KEEP_SALES = 30          # most recent sales kept per grade
SCAN = DATA / "grading_gaps_scan.json"

DEFAULTS = {
    "rawMax": 25,            # most a raw near-mint copy may cost to be a candidate
    "psa10Min": 300,         # PSA 10 worth at least this much …
    "psa9Min": 120,          # … or a PSA 9 worth at least this much
    "minMultiple": 12,       # PSA 10 (or PSA 9 x 3) at least this many times the raw price
    "maxCandidates": 60,     # cards whose eBay sales are downloaded every day
    "discoverEveryDays": 7,
    "scanPerRun": 300,       # printings whose PSA sales are checked per daily run
    "recheckDays": 30,       # check each printing's PSA sales again after this many days
    "rawMin": 0.5,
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


def search(api: Api, mon: str):
    params = {"q": f'name:"{mon}"', "include": "prices", "page_size": 100}
    return [c for c in pages(api, "/pokemon/v1/cards", params) if is_english(c)]


def build_catalog(api: Api, cfg: dict, old: dict) -> tuple[dict, list, int | None]:
    """Every printing of the chosen Pokémon whose raw near-mint copy is under rawMax (re-searched weekly).

    Scrydex's card data no longer carries graded prices, trends or PSA population (Dec 2026), so this only
    gathers raw prices; graded values come from each card's sold listings (scan below)."""
    cat = dict(old.get("catalog") or {})
    log, mons = [], cfg["pokemon"]
    start = int(old.get("catalogResume") or 0) % max(1, len(mons))
    resume = None
    for i, mon in enumerate(mons[start:]):
        try:
            cards = search(api, mon)
        except Budget:
            resume = start + i
            log.append(f"Stopped at the credit cap before {mon}; the next run continues from there.")
            break
        n = 0
        for c in cards:
            if str(c.get("id", "")).startswith("tcgp-"):
                continue  # Pokémon TCG Pocket (digital)
            exp = c.get("expansion") or {}
            for v in c.get("variants") or []:
                px = variant_prices(v)
                raw = px.get("raw")
                key = f"{c['id']}|{v.get('name')}"
                if not raw or raw > cfg["rawMax"] or raw < cfg.get("rawMin", 0.5):
                    cat.pop(key, None)
                    continue
                img = next((im.get("medium") or im.get("small") for im in (v.get("images") or c.get("images") or [])
                            if im.get("type", "front") == "front"), None)
                cat[key] = {"key": key, "sid": c["id"], "variant": v.get("name"), "pokemon": mon,
                            "name": c.get("name"), "number": c.get("printed_number") or c.get("number"),
                            "rarity": c.get("rarity"), "set": exp.get("name"), "setId": exp.get("id"),
                            "release": sdate(exp.get("release_date")), "img": img,
                            "guide": {**px, "asOf": date.today().isoformat()}}
                n += 1
        log.append(f"{mon}: {len(cards)} cards, {n} printings with raw ${cfg.get('rawMin', 0.5):g}-${cfg['rawMax']:g}")
        print(f"  {log[-1]} ({api.used} credits)")
    return cat, log, resume


NUM_RE = re.compile(r"\b([A-Z]{0,3}\d{1,3})\s*/\s*[A-Z]{0,3}\d{2,3}\b", re.I)


def wrong_card(title: str, number) -> bool:
    """A listing whose title names a different card number ('Mewtwo & Gengar ... 9/100' style mismatches)."""
    want = re.sub(r"/.*$", "", str(number or "")).strip().lstrip("0").upper()
    got = [m.lstrip("0").upper() for m in NUM_RE.findall(title or "")]
    return bool(want and got and want not in got)


def summarize_sales(rows: list) -> list:
    """[count, median price, latest date] of a list of [date, price, ...] rows."""
    if not rows:
        return [0, None, None]
    prices = sorted(r[1] for r in rows)
    n = len(prices)
    med = prices[n // 2] if n % 2 else (prices[n // 2 - 1] + prices[n // 2]) / 2
    return [n, round(med, 2), max(r[0] for r in rows)]


def scan_card(api: Api, c: dict) -> dict:
    """Raw and PSA sales of one printing over SOLD_DAYS (1 credit). Raw sales check Scrydex's raw price,
    which is badly off for some cards (Legend Maker Mew ex at $1.40 against $4,800 PSA 9 sales)."""
    params = {"days": SOLD_DAYS, "page_size": 100, "source": "ebay"}
    if c.get("variant"):
        params["variant"] = c["variant"]
    data = (api.get(f"/pokemon/v1/cards/{c['sid']}/listings", params) or {}).get("data") or []
    out = {"psa10": [], "psa9": [], "raw": []}
    for x in data:
        if not listing_ok(x, c):
            continue
        g = str(x.get("grade") or "").strip()
        row = [sdate(x.get("sold_at")), round(float(x["price"]), 2), x.get("url") or "", (x.get("title") or "")[:120]]
        if not x.get("company") and not g:
            out["raw"].append(row)
        elif str(x.get("company") or "").upper() == "PSA" and g in ("10", "10.0"):
            out["psa10"].append(row)
        elif str(x.get("company") or "").upper() == "PSA" and g in ("9", "9.0"):
            out["psa9"].append(row)
    for k in out:
        out[k] = sorted((r for r in out[k] if r[0]), key=lambda r: r[0], reverse=True)[:KEEP_SALES]
    return out


def raw_price(c: dict, summ: dict):
    """What a raw copy really costs: the median raw eBay sale when there are 2+, else the price guide."""
    guide = (c.get("guide") or {}).get("raw")
    n, med = (summ.get("raw") or [0, None])[:2]
    return med if n >= 2 and med else guide


def qualifies(c: dict, summ: dict, cfg: dict) -> bool:
    """Real gap: raw (checked against raw sales) under the cap, and a grade with 2+ sales worth far more."""
    raw = raw_price(c, summ)
    if not raw or raw > cfg["rawMax"]:
        return False
    n10, m10 = (summ.get("psa10") or [0, None])[:2]
    n9, m9 = (summ.get("psa9") or [0, None])[:2]
    m10 = (m10 or 0) if n10 >= 2 else 0  # one sale isn't a price
    m9 = (m9 or 0) if n9 >= 2 else 0
    big = m10 >= cfg["psa10Min"] or m9 >= cfg["psa9Min"]
    # A gap of several hundred times raw with no raw sales to confirm the raw price is a data error, not a deal.
    if (summ.get("raw") or [0])[0] < 2 and max(m10, m9) / raw > 300:
        return False
    return big and max(m10, m9) / raw >= cfg["minMultiple"]


def scan_order(cat: dict, checked: dict, today: date, recheck_days: int):
    """Never-checked printings first (oldest sets first: likeliest low pops), then the stalest checks."""
    due = []
    for k, c in cat.items():
        e = checked.get(k) or {}
        at = e.get("at") if "raw" in e else None  # checks from before raw sales were recorded are redone
        age = (today - date.fromisoformat(at)).days if at else 10 ** 6
        if age >= recheck_days:
            due.append((-age, c.get("release") or "9999", -((c.get("guide") or {}).get("raw") or 0), k))
    return [k for *_, k in sorted(due)]


def listing_ok(x: dict, c: dict | None = None) -> bool:
    if not x.get("price") or x.get("is_signed") or x.get("is_error") or x.get("is_perfect"):
        return False
    if (x.get("currency") or "USD").upper() != "USD":
        return False
    if c is not None:
        if c.get("variant") and x.get("variant") and x["variant"] != c["variant"]:
            return False
        if wrong_card(x.get("title") or "", c.get("number")):
            return False
    return True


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
        if not listing_ok(x, c):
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
    """Which candidates get their full sales downloaded first: biggest graded-to-raw gap."""
    sc = c.get("scan") or {}
    raw = raw_price(c, sc) or 1
    n10, m10 = (sc.get("psa10") or [0, 0])[:2]
    n9, m9 = (sc.get("psa9") or [0, 0])[:2]
    return -(max((m10 or 0) if n10 >= 2 else 0, (m9 or 0) if n9 >= 2 else 0) / raw)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--discover", action="store_true", help="rebuild the catalog now even if it isn't due")
    ap.add_argument("--scan", type=int, default=None, help="printings to check this run (default scanPerRun)")
    ap.add_argument("--max-credits", type=int, default=None)
    args = ap.parse_args()

    key, team = os.environ.get("SCRYDEX_API_KEY"), os.environ.get("SCRYDEX_TEAM_ID")
    if not key or not team:
        sys.exit("SCRYDEX_API_KEY and SCRYDEX_TEAM_ID aren't set. Add them under Settings → Secrets and "
                 "variables → Actions.")
    cfg = {**DEFAULTS, **(load_config().get("gradingGaps") or {})}
    if not cfg["pokemon"]:
        cfg["pokemon"] = [p["name"] for p in load_config()["chasePokemon"]]
    api = Api(key, team, args.max_credits or cfg["maxCreditsPerRun"])
    today = date.today()
    old = json.loads(OUT.read_text()) if OUT.exists() else {}
    st = json.loads(SCAN.read_text()) if SCAN.exists() else {}
    checked = st.get("checked") or {}
    reserve = int(cfg["maxCandidates"] * 1.2)

    # 1. Catalog (weekly).
    cat_at = st.get("catalogAt")
    due = args.discover or not cat_at or st.get("catalogResume") is not None or \
        (today - date.fromisoformat(cat_at[:10])).days >= cfg["discoverEveryDays"]
    log = []
    if due:
        print(f"Cataloguing raw prices for {len(cfg['pokemon'])} Pokémon…")
        cap = api.max
        api.max = max(0, cap - reserve - 50)
        cat, log, resume = build_catalog(api, cfg, st)
        api.max = cap
        st.update(catalog=cat, catalogResume=resume)
        if resume is None:
            st["catalogAt"] = now_iso()
    cat = st.get("catalog") or {}

    # 2. Scan a batch of printings' PSA sales.
    want = args.scan if args.scan is not None else cfg["scanPerRun"]
    order = scan_order(cat, checked, today, cfg["recheckDays"])
    fresh_sales, scanned = {}, 0
    for k in order[:want]:
        if api.used + 1 > api.max - reserve:
            break
        try:
            res = scan_card(api, cat[k])
        except Budget:
            break
        checked[k] = {"at": today.isoformat(), "psa10": summarize_sales(res["psa10"]), "psa9": summarize_sales(res["psa9"]),
                      "raw": summarize_sales(res["raw"])}
        fresh_sales[k] = res
        scanned += 1
    checked = {k: v for k, v in checked.items() if k in cat}  # drop printings no longer under the raw cap
    print(f"Scanned PSA sales for {scanned} printings; {len(order) - scanned} still due; {len(checked)} of {len(cat)} checked so far.")

    # 3. Candidates: printings whose real PSA sales clear the thresholds.
    prev = {c["key"]: c for c in old.get("cards", [])}
    cards = []
    for k, summ in checked.items():
        c = cat.get(k)
        if not c or not qualifies(c, summ, cfg):
            continue
        card = {**c, "scan": summ, "pop": None}
        if k in prev and prev[k].get("sold"):
            card["sold"] = prev[k]["sold"]
        elif k in fresh_sales:  # seed with the scan's PSA sales until the full refresh below
            card["sold"] = {**fresh_sales[k], "raw": [], "checkedAt": now_iso(), "days": SOLD_DAYS, "psaOnly": True}
        cards.append(card)
    cards.sort(key=rank_key)

    # 4. Full sales (raw + graded) for the top candidates.
    refreshed = 0
    try:
        for c in cards[: cfg["maxCandidates"]]:
            c["sold"] = sold_for(api, c)
            refreshed += 1
    except Budget:
        print(f"Credit cap reached after refreshing {refreshed} candidates; the rest keep their earlier sales (dated).")

    st.update(checked=checked, scannedAt=now_iso(), catalogLog=log or st.get("catalogLog"))
    write_json(SCAN, st)
    write_json(OUT, {
        "checkedAt": now_iso(), "discoveredAt": st.get("catalogAt"), "creditsUsed": api.used, "refreshed": refreshed,
        "catalogSize": len(cat), "scannedTotal": len(checked), "scannedToday": scanned, "scanDue": max(0, len(order) - scanned),
        "criteria": {k: cfg[k] for k in ("rawMin", "rawMax", "psa10Min", "psa9Min", "minMultiple", "maxCandidates")},
        "soldDays": SOLD_DAYS, "note": "Graded values are from sold listings; Scrydex no longer supplies graded price guides or PSA population.",
        "cards": cards,
    })
    print(f"{len(cards)} candidates, full sales refreshed for {refreshed}. Credits used: {api.used}.")


if __name__ == "__main__":
    main()
