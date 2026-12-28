#!/usr/bin/env python3
"""One-time question for Scrydex: does it have sold (eBay) listings for sealed products? (#6)

Its docs only list /cards/<id>/listings. This asks for three sealed products we track in the ways that could
work, plus one card as a control, and saves a short summary of each answer to data/scrydex_probe.json. The repo
is public, so only counts, field names and up to 3 dated prices are saved: no titles, links or account details.
About 10 credits, 15 at most.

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
MAX_CREDITS = 15
PRODUCTS = (242436, 242434, 247673)  # Evolving Skies Booster Box, Evolving Skies ETB, Fusion Strike PC ETB
CONTROL_CARD = "swsh7-215"           # Umbreon VMAX: card listings are known to work
SAFE = ("source", "price", "currency", "sold_at", "variant", "condition")


def summary(resp) -> dict:
    if resp is None:
        return {"result": "404 not found"}
    data = resp.get("data")
    if isinstance(data, list):
        rows = [r for r in data if isinstance(r, dict)]
        return {"result": "list", "count": len(rows), "total": resp.get("total_count", resp.get("totalCount")),
                "fields": sorted({k for r in rows for k in r}), "sample": [{k: r.get(k) for k in SAFE} for r in rows[:3]]}
    if isinstance(data, dict):
        found = {k: len(data[k]) for k in data if "listing" in k.lower() and isinstance(data[k], list)}
        return {"result": "object", "name": data.get("name"), "fields": sorted(data), "listings": found}
    return {"result": "empty"}


def main():
    key, team = os.environ.get("SCRYDEX_API_KEY"), os.environ.get("SCRYDEX_TEAM_ID")
    if not key or not team:
        sys.exit("SCRYDEX_API_KEY and SCRYDEX_TEAM_ID aren't set.")
    api = Api(key, team, MAX_CREDITS)
    matched = {m["tcgplayerId"]: m for m in json.loads((DATA / "scrydex_report.json").read_text())["matched"]}
    out = {"ranAt": datetime.now(timezone.utc).isoformat(timespec="seconds"), "question": "sold listings for sealed products (#6)", "calls": []}

    def call(label: str, path: str, params: dict):
        row = {"label": label, "path": path, "params": params}
        try:
            row.update(summary(api.get(path, params)))
        except (Exception, SystemExit) as e:  # a refusal is a finding too; keep only its first line
            row["error"] = (str(e).splitlines() or [type(e).__name__])[0][:200]
        out["calls"].append(row)
        print(json.dumps(row))

    recent = {"days": 90, "page_size": 5}
    call("control: card sold listings", f"/pokemon/v1/cards/{CONTROL_CARD}/listings", recent)
    for pid in PRODUCTS:
        m = matched.get(pid)
        if not m:
            out["calls"].append({"label": f"{pid}: no Scrydex match on file"})
            continue
        sid, name = m["scrydexId"], m["tcgplayer"]
        call(f"{name}: sealed listings", f"/pokemon/v1/sealed/{sid}/listings", recent)
        call(f"{name}: card listings with the sealed id", f"/pokemon/v1/cards/{sid}/listings", recent)
        call(f"{name}: include=listings", f"/pokemon/v1/sealed/{sid}", {"include": "listings"})
    out["creditsUsed"] = api.used
    write_json(OUT, out)
    print(f"Credits used: {api.used}")


if __name__ == "__main__":
    main()
