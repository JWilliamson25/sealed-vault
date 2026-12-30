#!/usr/bin/env python3
"""What sealed products really sold for, eBay first, next to our market price (#53). Prices by PokeInvest.

Every day it reads the last 90 days of sales for up to MAX_CALLS products by TCGplayer product id, drops the ones that
aren't one sealed copy of the product, and saves how many sold and the middle price, eBay and TCGplayer apart, to
data/sealed_solds.json. The app shows it beside the market price and sealed_calls.js hands it to the research check.
No buy rule reads it.

Only counts and middle prices are saved, and no price below MIN_SALES sales: PokeInvest's terms allow showing prices and
summaries with credit, not passing on its list of sales, and this repo is public.

Who is asked first: products that are a call, in review, or that the rules would buy (every CALL_DAYS days); then other
products worth MIN_PRICE or more with enough data for a call (every OTHER_DAYS days), longest unchecked first. Products
PokeInvest doesn't have are tried again after MISSING_DAYS days.

Needs the secret POKEINVEST_API_KEY. One call per product, retries included in the limit: at most 4,650 in a month.

  python scripts/sealed_solds.py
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
from common import DATA, ROOT, write_json  # noqa: E402
from sealed_solds_test import ApiError, one_sealed_copy  # noqa: E402

BASE = "https://www.pokeinvest.io/api"
OUT = DATA / "sealed_solds.json"
DAYS, MAX_CALLS = 90, 150
CALL_DAYS, OTHER_DAYS, MISSING_DAYS, KEEP_DAYS = 2, 14, 30, 45
MIN_PRICE = 40
MIN_SALES = 3  # fewer than this and a "middle price" is somebody's actual sale: only the count is saved
MULTI = re.compile(r"\b\d+\s*(pk|pack)s?\s*(of|bundle)|\bbox\s*\d+\s*pk\b|\b(two|three|four|pair|both)\b|\bqty\b", re.I)


class Stop(Exception):
    """Out of calls: save what there is."""


class Missing(ApiError):
    pass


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
        raise Stop("reached this run's call limit")
    used += 1


def sales(key: str, pid: int) -> list[dict]:
    q = urllib.parse.urlencode({"days": DAYS, "limit": 500})
    req = urllib.request.Request(f"{BASE}/sales/{int(pid)}?{q}", headers={"X-API-Key": key, "Accept": "application/json", "User-Agent": "SealedVault/1.0"})
    for attempt in range(3):
        spend()
        try:
            with OPENER.open(req, timeout=60) as r:
                d = json.loads(r.read())
            if not isinstance(d, dict) or not isinstance(d.get("sales"), list):
                raise ApiError("sent something unexpected")
            if str(d.get("tcgplayer_id") or pid) != str(pid):
                raise ApiError("answered with another product")
            return [x for x in d["sales"] if isinstance(x, dict)]
        except urllib.error.HTTPError as e:
            if e.code in (401, 403):
                sys.exit(f"PokeInvest refused the key (HTTP {e.code}).")
            if e.code == 429:
                raise Stop("PokeInvest says the calls are used up, or came too fast") from None
            if e.code >= 500:
                time.sleep(4 * (attempt + 1))
                continue
            if e.code == 404:
                raise Missing("not in their catalog") from None
            raise ApiError(f"HTTP {e.code}") from None  # never print the answer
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


def summarise(rows: list[dict], product: str) -> dict:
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
    return {"ebay": ebay, "tcg": tcg}


def queue(rows: list[dict], old: dict, today: date) -> list[dict]:
    """Products due for a check, most important first."""
    calls = ("strong_buy", "buy", "accumulate")
    out = []
    for r in rows:
        first = r["rulesSay"] in calls or r["appShows"] in (*calls, "review")
        if not r.get("price") or (not first and (r["price"] < MIN_PRICE or r["rulesSay"] == "no_call")):
            continue
        o = old.get(str(r["id"])) or {}
        age = (today - date.fromisoformat(o["at"])).days if o.get("at") else 9999
        if age >= (MISSING_DAYS if o.get("missing") else CALL_DAYS if first else OTHER_DAYS):
            rank = 0 if r["appShows"] in calls else 1 if first else 2  # what the app calls a buy today, then the rest
            out.append((rank, -age, r))
    out.sort(key=lambda x: x[:2])
    return [x[2] for x in out]


def main():
    key = (os.environ.get("POKEINVEST_API_KEY") or "").strip()
    if not key:
        sys.exit("The secret POKEINVEST_API_KEY isn't set (Settings → Secrets and variables → Actions).")
    # A key with a break or odd character in it would be repeated in Python's own error message, in a public log.
    if not re.fullmatch(r"[\x21-\x7e]{8,200}", key):
        sys.exit("The secret POKEINVEST_API_KEY has a space, line break or odd character in it. Paste it again as one line.")
    r = subprocess.run(["node", str(ROOT / "scripts" / "sealed_calls.js")], capture_output=True, text=True, timeout=180)
    if r.returncode:
        sys.exit("sealed_calls.js failed, so there is no list of products to check.")
    rows = json.loads(r.stdout)
    today = date.today()
    old = json.loads(OUT.read_text()).get("products", {}) if OUT.exists() else {}
    tracked = {str(x["id"]) for x in rows}
    keep = {k: v for k, v in old.items() if k in tracked and (today - date.fromisoformat(v["at"])).days <= KEEP_DAYS}
    due = queue(rows, keep, today)
    done = missing = failed = streak = 0
    for p in due:
        try:
            keep[str(p["id"])] = {"at": today.isoformat(), **summarise(sales(key, p["id"]), p["name"])}
            done, streak = done + 1, 0
        except Stop as e:
            print(f"Stopped early: {e}.")
            break
        except Missing:
            keep[str(p["id"])] = {"at": today.isoformat(), "missing": True}
            missing, streak = missing + 1, 0
        except ApiError as e:  # keep yesterday's figures
            failed, streak = failed + 1, streak + 1
            print(f"  {int(p['id'])}: {e}")
            if streak >= 5:
                print("Five in a row failed, stopping for today.")
                break
        time.sleep(0.3)
    if done or missing:
        write_json(OUT, {"updatedAt": datetime.now(timezone.utc).isoformat(timespec="seconds"), "days": DAYS,
                         "source": "Prices by PokeInvest (https://www.pokeinvest.io); summary figures only", "products": keep})
    print(f"Sealed sold prices: {done} checked, {missing} not in their catalog, {failed} failed, {len(due) - done - missing - failed} still due; {used} calls.")
    if failed and not done:
        sys.exit(1)  # a red run, so somebody notices


if __name__ == "__main__":
    main()
