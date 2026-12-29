#!/usr/bin/env python3
"""Repair for #13: take listing midpoints out of the sealed price history.

Until 2026-12-21 the sync saved the midpoint of the listings when a sealed product had no market price
(no recent sale). Those points look like prices but nobody paid them. Old versions of data/meta.json
show which ones they are: that day's row has "market": null.

  python scripts/listing_points.py    # rebuild data/listing_points.json from git (needs a full clone)

The sync calls drop() on every run, so the repair is applied to whatever history is live at that moment.
A point is only removed when both its day and its price match, so running it again changes nothing.
"""
from __future__ import annotations

import json
import subprocess
import sys
from datetime import date
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import DATA, ROOT, day_index, write_json  # noqa: E402

PATH = DATA / "listing_points.json"


def drop(history: dict) -> int:
    """Remove the listed points from history["series"] in place. Returns how many were removed."""
    if not PATH.exists():
        return 0
    removed = 0
    for key, runs in json.loads(PATH.read_text())["products"].items():
        pts = history["series"].get(key)
        if not pts:
            continue
        kept = [p for p in pts if not any(a <= p[0] <= b and abs(p[1] - price) < 0.01 for a, b, price in runs)]
        removed += len(pts) - len(kept)
        history["series"][key] = kept
    return removed


def find() -> dict[str, list]:
    """{product id: [[first day, last day, price], ...]}: unbroken runs of days saved from a listing midpoint."""
    git = lambda *a: subprocess.run(["git", *a], cwd=ROOT, check=True, capture_output=True, text=True).stdout  # noqa: E731
    listing: dict[str, dict[int, float]] = {}
    sold: set[tuple[str, int]] = set()
    for sha in git("log", "--format=%h", "--", "data/meta.json").split():
        meta = json.loads(git("show", f"{sha}:data/meta.json"))
        if meta.get("demo"):
            continue
        day = day_index(date.fromisoformat(meta["priceDate"]))
        for p in meta["products"]:
            if p.get("missingSince"):  # carried forward: no point was saved that day
                continue
            if p.get("market") is None:
                listing.setdefault(str(p["id"]), {})[day] = round(p["price"], 2)
            else:
                sold.add((str(p["id"]), day))
    out = {}
    for key, days in sorted(listing.items(), key=lambda kv: int(kv[0])):
        runs: list[list] = []
        for day, price in sorted(days.items()):
            if (key, day) in sold:
                continue
            if runs and runs[-1][1] == day - 1 and runs[-1][2] == price:
                runs[-1][1] = day
            else:
                runs.append([day, day, price])
        if runs:
            out[key] = runs
    return out


def main():
    if subprocess.run(["git", "rev-parse", "--is-shallow-repository"], cwd=ROOT, capture_output=True, text=True).stdout.strip() != "false":
        sys.exit("This needs the full git history: git fetch --unshallow")
    products = find()
    write_json(PATH, {"_comment": "Days whose saved sealed price was a listing midpoint, not a sale (#13): [first day, last day, price], "
                                  "days counted from 2024-01-01. Built by scripts/listing_points.py; the sync removes them.",
                      "products": products})
    print(f"{sum(b - a + 1 for runs in products.values() for a, b, _ in runs)} listing-midpoint days for {len(products)} products")


if __name__ == "__main__":
    main()
