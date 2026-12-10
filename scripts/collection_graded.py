#!/usr/bin/env python3
"""Graded prices for the slabs in your collection, from real eBay sales (no typing values in).

Scrydex's card data stopped carrying graded prices in Dec 2026, so — like the Grading gaps tab — graded
values come from actual sold listings. Every day this reads collection.json from your PRIVATE collection
repo, finds each graded card (PSA, BGS, CGC, TAG) on Scrydex, downloads its eBay sales from the last
200 days and keeps, per grade, the median of the recent sales. The result goes to graded_prices.json in
that same private repo; the Collection tab uses it for any graded item without a value you typed in.

Matching a card to Scrydex costs a name search once (usually 1–10 credits, then cached); each refresh
costs 1 credit per card. Nothing about your collection is written to this public repo, and the Action
log only prints counts (Action logs are public).

Secrets: SCRYDEX_API_KEY, SCRYDEX_TEAM_ID, COLLECTION_TOKEN (variable COLLECTION_REPO optional).
Settings: config.json → collection.graded (refreshDays, maxCreditsPerRun, recentDays, minSales).

graded_prices.json:
  {"updated": ISO, "cards": {"<productId>|<printing>": {"sid", "variant", "at",
      "grades": {"PSA 9": {"price", "n", "latest", "window", "sales": [[date, price, url], ...]}}}},
   "unmatched": {"<productId>|<printing>": {"why", "at"}}}

  python scripts/collection_graded.py [--max-credits 150] [--force]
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
from collection_sync import load_collection, read_file, write_file  # noqa: E402
from common import DATA, load_config  # noqa: E402
from grading_gaps import listing_ok, sdate  # noqa: E402
from scrydex_import import Api, Budget, card_tokens, match_singles, pages  # noqa: E402

OUT = "graded_prices.json"
SOLD_DAYS = 200
KEEP_SALES = 10
DEFAULTS = {"refreshDays": 1, "maxCreditsPerRun": 150, "recentDays": 90, "minSales": 2, "retryUnmatchedDays": 7}
GRADE_RE = re.compile(r"^(PSA|BGS|CGC|TAG)\s+(\d+(?:\.\d)?)$", re.I)


def now_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def grade_key(company, grade) -> str | None:
    """('psa', '9.0') -> 'PSA 9'; ('BGS', '9.5') -> 'BGS 9.5'. None for anything else."""
    c = str(company or "").strip().upper()
    if c == "BECKETT":
        c = "BGS"
    try:
        g = float(str(grade or "").strip())
    except ValueError:
        return None
    if c not in ("PSA", "BGS", "CGC", "TAG") or not 1 <= g <= 10:
        return None
    return f"{c} {g:g}"


def median(xs: list[float]) -> float:
    s = sorted(xs)
    n = len(s)
    return s[n // 2] if n % 2 else (s[n // 2 - 1] + s[n // 2]) / 2


def summarize(rows: list, today: date, recent_days: int, min_sales: int) -> dict | None:
    """Median of the sales in the last recent_days when there are min_sales of them; otherwise the median of
    the latest 3 sales in the whole window (marked by 'window' so the app can say they're older)."""
    if not rows:
        return None
    rows = sorted(rows, key=lambda r: r[0], reverse=True)
    cutoff = (today - timedelta(days=recent_days)).isoformat()
    recent = [r for r in rows if r[0] >= cutoff]
    use, window = (recent, recent_days) if len(recent) >= min_sales else (rows[:3], SOLD_DAYS)
    return {"price": round(median([r[1] for r in use]), 2), "n": len(use), "latest": rows[0][0], "window": window,
            "sales": [r[:3] for r in rows[:KEEP_SALES]]}


def catalog_entry(cat: dict, pid: int):
    for it in cat["items"]:
        if it[0] == pid:
            return it
    return None


def tcg_card(it: dict, cat: dict | None) -> dict | None:
    """The collection item in the shape match_singles expects, with today's raw TCGplayer price."""
    row = catalog_entry(cat, int(it["id"])) if cat else None
    if not row:
        return None
    _id, name, number, gid, _kind, prices = row
    subs = cat["subs"]
    by_sub = {subs[si]: v for si, v in prices}
    price = by_sub.get(it.get("sub")) if it.get("sub") else None
    price = price or (max(by_sub.values()) if by_sub else None)
    if not price:
        return None
    gname = next((g[1] for g in cat["groups"] if g[0] == gid), it.get("set") or "")
    return {"id": int(it["id"]), "name": name, "number": number or it.get("number"), "group": gname, "setName": gname,
            "sub": it.get("sub"), "price": price}


def find_on_scrydex(api: Api, t: dict) -> tuple[dict | None, str | None]:
    """(match, None) or (None, why). Searches English cards by name; match_singles checks set, number,
    name and that Scrydex's raw price agrees with TCGplayer's (so a different printing isn't used)."""
    base = re.sub(r"\s+-\s+.*$", "", t["name"])                    # 'Charizard ex - 199/165' -> 'Charizard ex'
    base = " ".join(re.sub(r"[\(\[][^\)\]]*[\)\]]", " ", base).split())  # 'Mew V (Alternate Full Art)' -> 'Mew V'
    if not card_tokens(base):
        return None, "no name to search"
    q = base.replace('"', "")
    scry = [c for c in pages(api, "/pokemon/v1/cards", {"q": f'name:"{q}"', "include": "prices", "page_size": 100})
            if (c.get("language_code") or (c.get("expansion") or {}).get("language_code") or "EN").upper() == "EN"]
    matched, skipped = match_singles([t], scry)
    if matched:
        return matched[0], None
    return None, (skipped[0]["why"] if skipped else "not found on Scrydex")


def grade_sales(api: Api, sid: str, variant, number) -> dict[str, list]:
    """{'PSA 9': [[date, price, url], ...], ...} for one printing over SOLD_DAYS (1 credit)."""
    params = {"days": SOLD_DAYS, "page_size": 100, "source": "ebay"}
    if variant:
        params["variant"] = variant
    data = (api.get(f"/pokemon/v1/cards/{sid}/listings", params) or {}).get("data") or []
    out: dict[str, list] = {}
    for x in data:
        if not listing_ok(x, {"variant": variant, "number": number}):
            continue
        k = grade_key(x.get("company"), x.get("grade"))
        d = sdate(x.get("sold_at"))
        if k and d:
            out.setdefault(k, []).append([d, round(float(x["price"]), 2), x.get("url") or ""])
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--max-credits", type=int, default=None)
    ap.add_argument("--force", action="store_true", help="refresh every graded card now")
    args = ap.parse_args()
    key, team = os.environ.get("SCRYDEX_API_KEY"), os.environ.get("SCRYDEX_TEAM_ID")
    if not key or not team:
        sys.exit("SCRYDEX_API_KEY and SCRYDEX_TEAM_ID aren't set.")
    col = load_collection()
    if not col:
        return
    cfg = {**DEFAULTS, **((load_config().get("collection") or {}).get("graded") or {})}
    today = date.today()

    # Graded items we can price: a known grade (not "Other graded"), grouped by printing.
    want: dict[str, dict] = {}
    for it in col.get("items", []):
        if it.get("kind") != "single" or not it.get("grade") or not GRADE_RE.match(it["grade"].strip()):
            continue
        k = f"{it['id']}|{it.get('sub') or ''}"
        want.setdefault(k, {"item": it, "grades": set()})["grades"].add(grade_key(*it["grade"].strip().split()))
    if not want:
        print("Graded prices: no graded cards in the collection.")
        return

    try:
        old, sha = read_file(OUT)
    except Exception as e:
        print(f"Graded prices: couldn't read {OUT} ({e}); stopping.")
        return
    data = old or {"cards": {}, "unmatched": {}}
    cards, unmatched = data.setdefault("cards", {}), data.setdefault("unmatched", {})
    cats = {}
    for lang in ("en", "ja"):
        p = DATA / "catalog" / f"{lang}.json"
        if p.exists():
            cats[lang] = json.loads(p.read_text())

    def due(k):
        if args.force:
            return True
        if k in unmatched:
            return (today - date.fromisoformat(unmatched[k]["at"][:10])).days >= cfg["retryUnmatchedDays"]
        c = cards.get(k)
        if not c:
            return True
        if set(want[k]["grades"]) - set(c.get("grades", {})) - set(c.get("noSales", [])):
            return True
        return (today - date.fromisoformat(c["at"][:10])).days >= cfg["refreshDays"]

    order = sorted((k for k in want if due(k)), key=lambda k: (k in cards, (cards.get(k) or {}).get("at", "")))
    api = Api(key, team, args.max_credits or cfg["maxCreditsPerRun"])
    done = new = failed = 0
    try:
        for k in order:
            it = want[k]["item"]
            c = cards.get(k)
            if not c:
                t = tcg_card(it, cats.get(it.get("lang") or "en"))
                if not t:
                    unmatched[k] = {"why": "not in today's TCGplayer catalog", "at": now_iso()}
                    failed += 1
                    continue
                m, why = find_on_scrydex(api, t)
                if not m:
                    unmatched[k] = {"why": why, "at": now_iso()}
                    failed += 1
                    continue
                unmatched.pop(k, None)
                c = cards[k] = {"sid": m["scrydexId"], "variant": m.get("variant"), "number": t["number"], "grades": {}}
                new += 1
            sales = grade_sales(api, c["sid"], c.get("variant"), c.get("number"))
            grades, none = {}, []
            for g in sorted(set(want[k]["grades"]) | set(sales)):
                s = summarize(sales.get(g, []), today, cfg["recentDays"], cfg["minSales"])
                if s and (g in want[k]["grades"] or g in ("PSA 10", "PSA 9")):
                    grades[g] = s
                elif g in want[k]["grades"]:
                    none.append(g)
            c.update(grades=grades, noSales=none, at=now_iso())
            done += 1
    except Budget:
        print("Graded prices: stopped at the credit limit; the rest continue tomorrow.")
    # Forget printings no longer graded in the collection.
    for k in list(cards):
        if k not in want:
            cards.pop(k)
    for k in list(unmatched):
        if k not in want:
            unmatched.pop(k)
    data["updated"] = now_iso()
    try:
        write_file(OUT, data, sha, f"Graded prices {today.isoformat()}")
    except Exception as e:
        print(f"Graded prices: couldn't save ({e}).")
        return
    print(f"Graded prices: {len(want)} graded printings; refreshed {done} ({new} newly matched), "
          f"{failed} not matched, {len(want) - len(order)} still fresh; {api.used} Scrydex credits.")


if __name__ == "__main__":
    main()
