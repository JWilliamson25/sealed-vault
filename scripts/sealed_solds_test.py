#!/usr/bin/env python3
"""Coverage test for sealed eBay sold prices (#6): does PkmnPrices have enough recent sales to be useful?

For a mix of new and old sealed products it reads the last 90 days of sold eBay listings, drops the ones that
aren't one sealed copy of the product, and compares the median with TCGplayer's market price. Writes
data/sealed_solds_test.json. The repo is public and their terms don't allow republishing the data as a
downloadable dataset, so only counts and summary figures are saved, never the individual sales.

Needs the secret PKMNPRICES_API_KEY (Pro plan). 1 credit per row: at most about 1,400 of the 20,000 a day.

  python scripts/sealed_solds_test.py
"""
from __future__ import annotations

import json
import os
import re
import statistics
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import DATA, META_PATH, write_json  # noqa: E402

BASE = "https://api.pkmnprices.com"
OUT = DATA / "sealed_solds_test.json"
DAYS, MAX_ROWS = 90, 100
# New to old: PFL B&B, 151 ETB, PF PC ETB, ST box, ST PC ETB, Celebrations ETB, FS PC ETB, ES ETB x2, ES PC ETB,
# ES box, Unified Minds box, Team Up box.
PRODUCTS = (662725, 503313, 528039, 283389, 285860, 242811, 247673, 242434, 242443, 245376, 242436, 191882, 181698)

BAD = re.compile(r"\b(lots?|bundle of|set of|empty|opened|open box|no packs?|box only|damaged?|torn|tear|ripped|dented|"
                 r"resealed|repack|read|custom|proxy|digital|codes?|acrylic|display case|protector|sleeves only|dice|"
                 r"[2-9]\d?\s*x|x\s*[2-9]\d?|[2-9]\s*(boxes|etbs?|packs))\b", re.I)
PC = re.compile(r"\b(pok[eé]mon cent(er|re)|pc|exclusive)\b", re.I)


class ApiError(Exception):
    pass


def get(key: str, path: str, params: dict | None = None) -> dict:
    url = BASE + path + ("?" + urllib.parse.urlencode(params) if params else "")
    req = urllib.request.Request(url, headers={"X-API-Key": key, "Accept": "application/json", "User-Agent": "SealedVault/1.0"})
    for attempt in range(4):
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                time.sleep(0.3)
                return json.loads(r.read())
        except urllib.error.HTTPError as e:
            if e.code == 429 or e.code >= 500:
                time.sleep(5 * (attempt + 1))
                continue
            raise ApiError(f"HTTP {e.code}") from None  # never print the response: it could echo the key
        except urllib.error.URLError:
            time.sleep(3 * (attempt + 1))
    raise ApiError("kept failing")


def one_sealed_copy(title: str, product: str) -> bool:
    """A title that looks like one sealed copy of this product."""
    if BAD.search(title):
        return False
    is_pc = "pokemon center" in product.lower()
    if is_pc != bool(PC.search(title)) and "elite trainer" in product.lower():
        return False
    return ("case" in product.lower()) or not re.search(r"\bcase\b", title, re.I)


def summarise(rows: list[dict], product: str, market: float | None) -> dict:
    good = [r for r in rows if isinstance(r.get("price"), (int, float)) and r["price"] > 0 and one_sealed_copy(str(r.get("title") or ""), product)]
    if len(good) >= 3:  # drop prices far from the middle: wrong items and parts that slipped through
        mid = statistics.median(r["price"] for r in good)
        good = [r for r in good if mid * 0.5 <= r["price"] <= mid * 2]
    prices = [r["price"] for r in good]
    cut = (date.today() - timedelta(days=30)).isoformat()
    med = round(statistics.median(prices), 2) if prices else None
    return {
        "salesFound": len(rows), "salesUsed": len(good), "usedLast30Days": sum(str(r.get("sold_at") or "")[:10] >= cut for r in good),
        "median": med, "low": min(prices, default=None), "high": max(prices, default=None),
        "newestSale": max((str(r.get("sold_at") or "")[:10] for r in good), default=None),
        "tcgplayerMarket": market, "medianVsMarketPct": round((med / market - 1) * 100, 1) if med and market else None,
    }


def shape(key: str, path: str, params: dict | None = None) -> dict:
    """What a request returns, without the data itself: field names, row count and the newest sale date."""
    try:
        r = get(key, path, params)
    except ApiError as e:
        return {"error": str(e)}
    d = r.get("data", r)
    rows = d if isinstance(d, list) else []
    return {"topFields": sorted(r), "dataType": type(d).__name__, "rows": len(rows),
            "rowFields": sorted(rows[0]) if rows and isinstance(rows[0], dict) else sorted(d) if isinstance(d, dict) else [],
            "newestSale": max((str(x.get("sold_at") or "")[:10] for x in rows if isinstance(x, dict)), default=None)}


def diagnose(key: str) -> dict:
    """The first run found every product but no sales. Is that the request, or have they no sealed sales?
    Same calls with other time windows, more products, and a card that sells daily as a control (~250 credits)."""
    out = {}
    card = 246723  # Umbreon VMAX alternate art, TCGplayer id
    hits = get(key, "/v1/cards", {"tcg_player_id": card, "per_page": 3}).get("data") or []
    out["control: card found"] = len(hits)
    if hits:
        out["control: card sales, 90 days"] = shape(key, f"/v1/cards/{int(hits[0]['id'])}/listings/ebay", {"period": "90d", "limit": 20})
    for pid in (242436, 242434, 503313, 283389):
        hits = get(key, "/v1/sealed", {"tcg_player_id": pid, "per_page": 3}).get("data") or []
        for h in hits[:1]:
            base = f"/v1/sealed/{int(h['id'])}"
            for label, q in (("no window", {"limit": 20}), ("365 days", {"period": "365d", "limit": 20}), ("bare 90", {"period": "90", "limit": 20})):
                out[f"{pid}: sales, {label}"] = shape(key, base + "/listings/ebay", q)
            out[f"{pid}: product"] = shape(key, base)
    found = 0
    popular = get(key, "/v1/sealed", {"name": "elite trainer box", "language": "en", "per_page": 20}).get("data") or []
    for h in popular:
        found += shape(key, f"/v1/sealed/{int(h['id'])}/listings/ebay", {"limit": 1}).get("rows", 0) > 0
    out["other Elite Trainer Boxes with any sale"] = f"{found} of {len(popular)}"
    return out


def main():
    key = (os.environ.get("PKMNPRICES_API_KEY") or "").strip()
    if not key:
        sys.exit("The secret PKMNPRICES_API_KEY isn't set.")
    try:
        quota = get(key, "/v1/quota")
    except ApiError as e:
        sys.exit(f"PkmnPrices refused the key: {e}")
    quota = quota.get("data", quota)
    print("Plan:", quota.get("plan"))
    meta = json.loads(META_PATH.read_text())
    products = {p["id"]: p for p in meta["products"]}
    out = {"ranAt": datetime.now(timezone.utc).isoformat(timespec="seconds"), "priceDate": meta["priceDate"], "days": DAYS,
           "source": "Sold eBay listings via PkmnPrices; summary figures only", "products": {}}
    for pid in PRODUCTS:
        p = products.get(pid)
        if not p:
            continue
        row = {"name": p["name"]}
        try:
            hits = [h for h in get(key, "/v1/sealed", {"tcg_player_id": pid, "per_page": 5}).get("data") or [] if h.get("tcg_player_id") == pid]
            if not hits:
                row["error"] = "not in their catalog"
            else:
                rows, cursor = [], None
                while len(rows) < MAX_ROWS:
                    q = {"period": f"{DAYS}d", "limit": 20, **({"cursor": cursor} if cursor else {})}
                    r = get(key, f"/v1/sealed/{int(hits[0]['id'])}/listings/ebay", q)
                    rows += r.get("data") or []
                    cursor = (r.get("pagination") or {}).get("next_cursor")
                    if not cursor or not r.get("data"):
                        break
                row.update(summarise(rows, p["name"], p.get("market")))
                row["moreAvailable"] = bool(cursor)
        except ApiError as e:
            row["error"] = str(e)
        out["products"][str(pid)] = row
        print(json.dumps(row))
    if not any(r.get("salesFound") for r in out["products"].values()):
        try:
            out["diagnosis"] = diagnose(key)
        except ApiError as e:
            out["diagnosis"] = {"error": str(e)}
        print(json.dumps(out["diagnosis"], indent=1))
    write_json(OUT, out, compact=False)


if __name__ == "__main__":
    main()
