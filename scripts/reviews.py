#!/usr/bin/env python3
"""Record the daily research check of buy candidates, sealed and singles (data/reviews.json).

The app lists a sealed product as a buy only when the price rules say buy AND a research check from the
last 7 days agrees (and the price is still within 7% of the price checked). A check looks at recent sold
prices (last 2-4 weeks), restocks, reprints and other news, and records a verdict:

  buy    agree at today's price (maxPrice = the most worth paying, at or above the price checked)
  lower  buy only at or under maxPrice (lower than the app's buy-under)
  wait   not yet (still falling, restock coming, sold prices lower than market...); maxPrice = where it would be a buy
  skip   not a good hold at any sensible price

  python scripts/reviews.py set 12345 verdict=lower max=210 price=235.40 \\
      summary="Sold $205-220 last 2 weeks on eBay; Target restock Dec 12." source=https://... source=https://...
  python scripts/reviews.py set --single 284266 verdict=buy max=48 price=50.10 summary="..." source=https://...
      (singles: also record the long-run facts with scripts/card_facts.py set — the check needs both)
  python scripts/reviews.py done            # stamp the run time once all checks are written
  python scripts/reviews.py show [ID]
"""
from __future__ import annotations

import json
import sys
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import DATA, write_json  # noqa: E402

PATH = DATA / "reviews.json"
VERDICTS = ("buy", "lower", "wait", "skip")


def load() -> dict:
    return json.loads(PATH.read_text()) if PATH.exists() else {"products": {}}


def main(argv: list[str]):
    if not argv or argv[0] not in ("set", "done", "show"):
        sys.exit(__doc__)
    d = load()
    if argv[0] == "show":
        if len(argv) < 2:
            print(json.dumps(d, indent=1))
        else:
            print(json.dumps({argv[1]: d["products"].get(argv[1]) or d.get("singles", {}).get(argv[1])}, indent=1))
        return
    if argv[0] == "done":
        d["ranAt"] = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
        write_json(PATH, d)
        print(f"Stamped {d['ranAt']}; {len(d['products'])} products on file.")
        return
    if len(argv) < 3:
        sys.exit("usage: reviews.py set ID verdict=… max=… price=… summary=\"…\" source=URL …")
    single = argv[1] == "--single"
    if single:
        argv = argv[:1] + argv[2:]
    pid, fields, sources = argv[1], {}, []
    for a in argv[2:]:
        k, _, v = a.partition("=")
        if k == "source":
            sources.append(v)
        else:
            fields[k] = v
    verdict = fields.get("verdict")
    if verdict not in VERDICTS:
        sys.exit(f"verdict must be one of {VERDICTS}")
    try:
        price = float(fields["price"])
        mx = float(fields["max"]) if fields.get("max") not in (None, "", "none") else None
    except (KeyError, ValueError):
        sys.exit("price=… (today's market price that was checked) is required; max=… must be a number")
    if verdict in ("buy", "lower") and mx is None:
        sys.exit("verdict buy/lower needs max=…")
    if verdict == "buy" and mx < price:
        verdict = "lower"  # "buy" means at today's price; a cap under it is "buy only up to max" (#16)
        print(f"max ${mx:,.2f} is under today's ${price:,.2f}: recorded as lower, not buy")
    summary = (fields.get("summary") or "").strip()
    if len(summary) < 20:
        sys.exit("summary=… must say what the check found (sold prices with dates, restock/reprint news)")
    if not sources:
        sys.exit("at least one source=URL is required")
    d.setdefault("singles", {})
    (d["singles"] if single else d["products"])[str(pid)] = {
        "verdict": verdict, "maxPrice": mx, "priceAtReview": price, "summary": summary[:600], "sources": sources[:6],
        "reviewedAt": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
    }
    write_json(PATH, d)
    print(f"{'single ' if single else ''}{pid}: {verdict}{f' up to ${mx:,.2f}' if mx else ''}")


if __name__ == "__main__":
    main(sys.argv[1:])
