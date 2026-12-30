#!/usr/bin/env python3
"""Trial of PokeInvest as the source of dated sealed sales, eBay first (#6). Run by hand; nothing in the app reads it yet.

For a mix of new and old sealed products, plus today's buys, it reads the last 90 days of sales by TCGplayer product id,
drops the ones that aren't one sealed copy of the product, and compares eBay's and TCGplayer's middle prices with the
app's market price. Writes data/pokeinvest_solds_test.json: counts and middle prices only. PokeInvest's terms allow
showing prices and summaries with credit, not passing on its list of sales, and this repo is public.

Needs the secret POKEINVEST_API_KEY. One call per product, at most MAX_CALLS with retries.

  python scripts/pokeinvest_solds_test.py
"""
from __future__ import annotations

import json
import os
import re
import statistics
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import DATA, META_PATH, ROOT, write_json  # noqa: E402
from sealed_solds_test import PRODUCTS, ApiError, one_sealed_copy  # noqa: E402

BASE = "https://www.pokeinvest.io/api"
OUT = DATA / "pokeinvest_solds_test.json"
DAYS, MAX_CALLS = 90, 40
MIN_SALES = 3  # fewer than this and a "middle price" is somebody's actual sale: only the count is saved
MULTI = re.compile(r"\b\d+\s*(pk|pack)s?\s*(of|bundle)|\bbox\s*\d+\s*pk\b|\b(two|three|four|pair|both)\b|\bqty\b", re.I)


class NoRedirect(urllib.request.HTTPRedirectHandler):
    """A redirect would carry the key to another address."""

    def redirect_request(self, *a, **k):
        return None


OPENER = urllib.request.build_opener(NoRedirect)


used = 0


def spend():
    """Tries count too, so a failing service can't run past the limit."""
    global used
    if used >= MAX_CALLS:
        raise ApiError("stopped at the call limit")
    used += 1


def sales(key: str, pid: int) -> list[dict]:
    q = urllib.parse.urlencode({"days": DAYS, "limit": 500})
    req = urllib.request.Request(f"{BASE}/sales/{int(pid)}?{q}", headers={"X-API-Key": key, "Accept": "application/json", "User-Agent": "SealedVault/1.0"})
    for attempt in range(3):
        spend()
        try:
            with OPENER.open(req, timeout=60) as r:
                d = json.loads(r.read())
            if str(d.get("tcgplayer_id") or pid) != str(pid):
                raise ApiError("answered with another product")
            return [x for x in d.get("sales") or [] if isinstance(x, dict)]
        except urllib.error.HTTPError as e:
            if e.code in (401, 403):
                sys.exit(f"PokeInvest refused the key (HTTP {e.code}).")
            if e.code == 429:
                raise ApiError("calls for this month are used up, or too many at once") from None
            if e.code >= 500:
                time.sleep(4 * (attempt + 1))
                continue
            raise ApiError("not in their catalog" if e.code == 404 else f"HTTP {e.code}") from None  # never print the answer
        except (urllib.error.URLError, TimeoutError, json.JSONDecodeError):
            time.sleep(4 * (attempt + 1))
    raise ApiError("kept failing")


def middle(rows: list[dict]) -> dict:
    p = [r["price_usd"] for r in rows]
    cut = (date.today() - timedelta(days=30)).isoformat()
    last30 = [r["price_usd"] for r in rows if day(r) >= cut]
    m = lambda v: round(statistics.median(v), 2) if len(v) >= MIN_SALES else None  # noqa: E731
    return {"n": len(p), "median": m(p), "n30": len(last30), "median30": m(last30), "newest": max(day(r) for r in rows) if len(rows) >= MIN_SALES else None}


def day(r: dict) -> str:
    d = str(r.get("date") or "")[:10]
    return d if re.fullmatch(r"\d{4}-\d\d-\d\d", d) else ""


def summarise(rows: list[dict], product: str, market: float | None) -> dict:
    def ok(r):
        p, t = r.get("price_usd"), str(r.get("title") or "")
        if isinstance(p, bool) or not isinstance(p, (int, float)) or not 0 < p < 1e6 or not day(r) or r.get("status") == "held":
            return False
        if str(r.get("grade") or "RAW").upper() not in ("RAW", "UNGRADED", ""):
            return False  # graded sealed boxes sell for more
        # TCGplayer sales are tied to the product already and may carry no title.
        return "tcgplayer" in str(r.get("platform")).lower() or (one_sealed_copy(t, product) and not MULTI.search(t))
    good = [r for r in rows if ok(r)]
    if len(good) >= 3:  # far from the middle: wrong items and parts that slipped through
        mid = statistics.median(r["price_usd"] for r in good)
        good = [r for r in good if mid * 0.5 <= r["price_usd"] <= mid * 2]
    ebay = middle([r for r in good if "ebay" in str(r.get("platform")).lower()])
    tcg = middle([r for r in good if "tcgplayer" in str(r.get("platform")).lower()])
    m = ebay["median30"] if ebay["n30"] >= 3 else None
    return {"salesFound": len(rows), "salesUsed": len(good), "capped": len(rows) >= 500, "ebay": ebay, "tcgplayer": tcg, "market": market,
            "ebay30VsMarketPct": round((m / market - 1) * 100, 1) if m and market else None}


def todays_buys() -> list[int]:
    r = subprocess.run(["node", str(ROOT / "scripts" / "sealed_calls.js"), "--buys"], capture_output=True, text=True, timeout=120)
    return [x["id"] for x in json.loads(r.stdout or "[]") if x["appShows"] in ("strong_buy", "buy")] if r.returncode == 0 else []


def main():
    key = (os.environ.get("POKEINVEST_API_KEY") or "").strip()
    if not key:
        sys.exit("The secret POKEINVEST_API_KEY isn't set (Settings → Secrets and variables → Actions).")
    # A key with a break or odd character in it would be repeated in Python's own error message, in a public log.
    if not re.fullmatch(r"[\x21-\x7e]{8,200}", key):
        sys.exit("The secret POKEINVEST_API_KEY has a space, line break or odd character in it. Paste it again as one line.")
    meta = json.loads(META_PATH.read_text())
    products = {p["id"]: p for p in meta["products"]}
    ids = [i for i in dict.fromkeys([*todays_buys(), *PRODUCTS]) if i in products][:MAX_CALLS]
    out = {"ranAt": datetime.now(timezone.utc).isoformat(timespec="seconds"), "priceDate": meta["priceDate"], "days": DAYS,
           "source": "Prices by PokeInvest (https://www.pokeinvest.io); summary figures only", "products": {}}
    for pid in ids:
        p = products[pid]
        row = {"name": p["name"]}
        try:
            row.update(summarise(sales(key, pid), p["name"], p.get("market")))
        except ApiError as e:
            row["error"] = str(e)
        out["products"][str(pid)] = row
        print(json.dumps(row))
        time.sleep(0.3)
    good = [r for r in out["products"].values() if (r.get("ebay") or {}).get("n30", 0) >= 3]
    out["enoughEbaySales"] = f"{len(good)} of {len(ids)}"
    write_json(OUT, out, compact=False)
    print(f"{len(good)} of {len(ids)} products have 3 or more eBay sales in the last 30 days.")


if __name__ == "__main__":
    main()
