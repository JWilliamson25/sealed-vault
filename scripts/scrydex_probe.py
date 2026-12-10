#!/usr/bin/env python3
"""Save exactly what Scrydex returns for a few known cards (about 6 credits), to diagnose missing data.

The Grading gaps and Set values runs of Dec 2026 got raw prices from Scrydex's bulk endpoints but no
graded prices and no trends, although the Oct 2026 singles import got PSA 10 prices from the same search.
This asks for cards that had a PSA 10 price in October three ways (search, expansion card list, single
card) plus one card's sold listings, and writes the raw responses to data/scrydex_probe.json.

  python scripts/scrydex_probe.py
"""
from __future__ import annotations

import json
import os
import sys
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import DATA, write_json  # noqa: E402
from scrydex_import import Api  # noqa: E402

OUT = DATA / "scrydex_probe.json"


def trim(card: dict) -> dict:
    """Keep what matters for prices; drop attacks, rules and the like."""
    keep = ("id", "name", "number", "printed_number", "rarity", "language_code")
    out = {k: card.get(k) for k in keep}
    out["expansion"] = {k: (card.get("expansion") or {}).get(k) for k in ("id", "name", "language_code")}
    out["variants"] = [{k: v.get(k) for k in v if k != "images"} for v in card.get("variants") or []]
    return out


def main():
    key, team = os.environ.get("SCRYDEX_API_KEY"), os.environ.get("SCRYDEX_TEAM_ID")
    if not key or not team:
        sys.exit("SCRYDEX_API_KEY and SCRYDEX_TEAM_ID aren't set.")
    api = Api(key, team, 40)
    report = json.loads((DATA / "scrydex_singles_report.json").read_text())
    known = [m for m in report["matched"] if m.get("psa10") and m.get("scrydexId")][:2]
    out = {"ranAt": datetime.now(timezone.utc).isoformat(), "known": known, "calls": []}

    def call(label, path, params):
        try:
            r = api.get(path, params) or {}
            data = r.get("data")
            if isinstance(data, list):
                data = [trim(c) if isinstance(c, dict) and "variants" in c else c for c in data[:3]]
            elif isinstance(data, dict) and "variants" in data:
                data = trim(data)
            out["calls"].append({"label": label, "path": path, "params": params,
                                 "top_keys": sorted(k for k in r if k != "data"), "data": data})
        except Exception as e:  # keep going; the error itself is the finding
            out["calls"].append({"label": label, "path": path, "params": params, "error": str(e)[:500]})

    first = known[0] if known else {"scrydexId": "swsh7-215", "scrydex": "Umbreon VMAX"}
    sid, exp = first["scrydexId"], first["scrydexId"].rsplit("-", 1)[0]
    call("search, include=prices", "/pokemon/v1/cards", {"q": f'id:"{sid}"', "include": "prices", "page_size": 3})
    call("search by name, include=prices", "/pokemon/v1/cards", {"q": f'name:"{first["scrydex"]}"', "include": "prices", "page_size": 3})
    call("expansion card list, include=prices", f"/pokemon/v1/expansions/{exp}/cards", {"include": "prices", "page_size": 3})
    for m in known:
        call(f"single card {m['scrydexId']}, include=prices", f"/pokemon/v1/cards/{m['scrydexId']}", {"include": "prices"})
    call("single card, include=pop_reports", f"/pokemon/v1/cards/{sid}", {"include": "pop_reports"})
    call("sold listings, 180 days", f"/pokemon/v1/cards/{sid}/listings", {"days": 180, "page_size": 5})
    out["creditsUsed"] = api.used
    write_json(OUT, out)
    print(f"Saved {len(out['calls'])} responses to {OUT.name}. Credits used: {api.used}.")


if __name__ == "__main__":
    main()
