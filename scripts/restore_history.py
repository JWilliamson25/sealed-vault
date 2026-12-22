#!/usr/bin/env python3
"""One-off repair for #11: put back price history the sync deleted.

Before the fix, scripts/sync.py deleted a product's whole series when the product missed two syncs
in a row. When it came back, its history started over. This script reads earlier versions of
data/history.json (and data/meta.json) and restores:

  * the lost points of series that came back shorter (only points older than the current first
    point, so today's data is never overwritten), and
  * series that are still missing, when their last price is within config.json history.missingGraceDays
    of today, together with their last meta row (marked missingSince), so the app shows them again.

Get the old versions first (one file per commit, named <sha>.json), e.g. for the last five weeks:

  gh api 'repos/JWilliamson25/sealed-vault/commits?path=data/history.json&since=2026-11-15T00:00:00Z&per_page=100' \\
      --paginate --jq '.[].sha' > shas.txt
  mkdir -p old/history old/meta
  for s in $(cat shas.txt); do
    gh api "repos/JWilliamson25/sealed-vault/contents/data/history.json?ref=$s" -H "Accept: application/vnd.github.raw" > old/history/$s.json
    gh api "repos/JWilliamson25/sealed-vault/contents/data/meta.json?ref=$s" -H "Accept: application/vnd.github.raw" > old/meta/$s.json
  done

  python3 scripts/restore_history.py old/history old/meta            # dry run: prints what it would restore
  python3 scripts/restore_history.py old/history old/meta --write    # writes data/history.json and data/meta.json
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import HISTORY_PATH, META_PATH, compact_history, index_to_date, load_config, write_json  # noqa: E402


def load_dir(d: Path) -> list[dict]:
    out = []
    for f in sorted(d.glob("*.json")):
        try:
            out.append(json.loads(f.read_text()))
        except (json.JSONDecodeError, OSError):
            print(f"  skipped unreadable {f.name}")
    return out


def main(argv: list[str]):
    if len(argv) < 2:
        sys.exit(__doc__)
    write = "--write" in argv
    hdir, mdir = Path(argv[0]), Path(argv[1])
    cfg = load_config()
    grace = cfg["history"].get("missingGraceDays", 30)
    history = json.loads(HISTORY_PATH.read_text())
    meta = json.loads(META_PATH.read_text())
    today = history["lastDay"]
    tracked_sets = {s["id"] for s in meta["sets"]}
    in_meta = {str(p["id"]) for p in meta["products"]}

    # Every point each product ever had in the old versions (first one seen for a day wins).
    union: dict[str, dict[int, float]] = {}
    for h in load_dir(hdir):
        for key, pts in h.get("series", {}).items():
            if key.isdigit():
                d = union.setdefault(key, {})
                for day, price in pts:
                    d.setdefault(day, price)
    # Newest meta row seen for each product.
    rows: dict[str, tuple[str, dict]] = {}
    for m in load_dir(mdir):
        pd = m.get("priceDate") or ""
        for p in m.get("products", []):
            k = str(p["id"])
            if k not in rows or pd > rows[k][0]:
                rows[k] = (pd, p)

    grown, added, added_rows, skipped_old = [], [], 0, 0
    for key, old in union.items():
        cur = history["series"].get(key) or []
        first = min((d for d, _ in cur), default=None)
        lost = {d: p for d, p in old.items() if first is None or d < first}
        if not lost:
            continue
        if cur:
            history["series"][key] = sorted([[d, p] for d, p in lost.items()] + cur, key=lambda x: x[0])
            grown.append((key, len(lost)))
            continue
        # Still missing: restore only while it's inside the grace window and its set is still tracked.
        last = max(old)
        row = rows.get(key, (None, None))[1]
        if today - last > grace or not row or row.get("groupId") not in tracked_sets:
            skipped_old += 1
            continue
        history["series"][key] = sorted([[d, p] for d, p in old.items()], key=lambda x: x[0])
        added.append((key, len(old)))
        if key not in in_meta:
            r = {k: v for k, v in row.items() if k not in ("missingSince", "noMarket")}
            r["price"] = old[last]
            r["missingSince"] = index_to_date(last + 1).isoformat()
            meta["products"].append(r)
            added_rows += 1

    keep = set(history["series"])
    h = cfg["history"]
    compact_history(history, today, h["dailyWindowDays"], h["olderBucketDays"], keep)
    print(f"Series that came back shorter, points restored: {len(grown)} ({sum(n for _, n in grown)} points)")
    for k, n in sorted(grown, key=lambda x: -x[1])[:15]:
        print(f"  {k}: +{n}")
    print(f"Missing series restored: {len(added)} ({sum(n for _, n in added)} points), meta rows added back: {added_rows}")
    for k, n in sorted(added, key=lambda x: -x[1])[:15]:
        print(f"  {k}: {n} points ({rows.get(k, ('', {}))[1].get('name', '?')})")
    print(f"Left out (last price over {grace} days ago, or set no longer tracked): {skipped_old}")
    if write:
        write_json(HISTORY_PATH, history)
        write_json(META_PATH, meta)
        print("Wrote data/history.json and data/meta.json")
    else:
        print("Dry run. Add --write to save.")


if __name__ == "__main__":
    main(sys.argv[1:])
