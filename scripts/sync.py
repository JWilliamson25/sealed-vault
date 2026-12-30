#!/usr/bin/env python3
"""Daily sync: pull TCGplayer Pokémon prices (via the tcgcsv.com mirror), find sets whose
chase cards feature the tracked Pokémon, record today's sealed-product prices into history.

Run by .github/workflows/sync.yml once a day. Standard library only.

  python scripts/sync.py              # normal run (skips if source hasn't updated)
  python scripts/sync.py --force      # run even if already synced today
  python scripts/sync.py --fixture DIR  # read responses from a local mirror (testing)
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import (  # noqa: E402
    BASE, META_PATH, best_price, chase_score, classify_sealed, compact_history, day_index, index_to_date, sealed_price,
    http_get, is_single, load_config, load_history, parent_name, parse_ts, put_point, write_json,
)
from common import DATA, HISTORY_PATH  # noqa: E402
import collection_sync  # noqa: E402
import listing_points  # noqa: E402
from catalog import Catalog  # noqa: E402
from common import (  # noqa: E402
    SINGLE_EXCLUDE_RE, SINGLES_HISTORY_PATH, is_deck_group, SINGLES_PATH, card_era, card_tier, chase_regexes, single_price,
)

FIXTURE: Path | None = None


def fetch(path: str, text: bool = False):
    if FIXTURE:
        p = FIXTURE / path.lstrip("/")
        if not p.exists():
            return None
        return p.read_text() if text else json.loads(p.read_text())
    if text:
        b = http_get(BASE + path, binary=True)
        return b.decode().strip() if b else None
    return http_get(BASE + path)


def results(resp) -> list:
    if not resp or not resp.get("success", True):
        return []
    rows = resp.get("results") or []
    # Ids end up in the web page, so only whole numbers get in (#21).
    good = [r for r in rows if all(type(r[k]) is int for k in ("productId", "groupId") if k in r)]
    if len(good) < len(rows):
        print(f"Skipped {len(rows) - len(good)} rows with an id that isn't a whole number")
        if not good:  # the feed itself changed: stop before good data is overwritten
            raise RuntimeError("Every row in a price feed response had an invalid id")
    return good


def main():
    global FIXTURE
    ap = argparse.ArgumentParser()
    ap.add_argument("--force", action="store_true")
    ap.add_argument("--fixture")
    args = ap.parse_args()
    if args.fixture:
        FIXTURE = Path(args.fixture)

    cfg = load_config()
    cat = cfg["categoryId"]
    tr = cfg["tracking"]

    last_updated = (fetch("/last-updated.txt", text=True) or "").strip()
    old_meta = json.loads(META_PATH.read_text()) if META_PATH.exists() else {}
    if not args.force and last_updated and old_meta.get("sourceUpdated") == last_updated and not old_meta.get("demo"):
        print(f"Source unchanged since {last_updated}; nothing to do.")
        return

    price_date = parse_ts(last_updated) or datetime.now(timezone.utc).date().isoformat()
    today = day_index(datetime.fromisoformat(price_date).date())

    groups = results(fetch(f"/tcgplayer/{cat}/groups"))
    print(f"{len(groups)} groups")
    by_name = {g["name"].strip(): g for g in groups}

    # Map gallery/vault sub-groups onto their parent set so their chase cards count.
    parent_of: dict[int, int] = {}
    for g in groups:
        pn = parent_name(g["name"])
        if pn and pn in by_name:
            parent_of[g["groupId"]] = by_name[pn]["groupId"]

    singles: dict[int, list] = {}  # parent groupId -> [{id,name,price,number,rarity,img}]
    old_singles = json.loads(SINGLES_PATH.read_text()) if SINGLES_PATH.exists() else {}
    old_sub = {c["id"]: c.get("sub") for c in old_singles.get("cards", [])}
    sealed: list[dict] = []
    excluded = set(tr.get("excludeGroupIds") or [])
    cat_en = Catalog("en", price_date)  # every English product, for the Collection tab
    collection = collection_sync.load_collection()  # your private collection (needs COLLECTION_TOKEN)

    for i, g in enumerate(groups, 1):
        gid = g["groupId"]
        if gid in excluded:
            continue
        products = results(fetch(f"/tcgplayer/{cat}/{gid}/products"))
        if not products:
            continue
        prices_rows = results(fetch(f"/tcgplayer/{cat}/{gid}/prices"))
        by_pid: dict[int, list] = {}
        for r in prices_rows:
            by_pid.setdefault(r["productId"], []).append(r)
        pgid = parent_of.get(gid, gid)
        cat_en.add_group(g)
        cat_en.add_products(gid, products, by_pid)
        for p in products:
            bp = best_price(by_pid.get(p["productId"], []))
            if is_single(p):
                if bp:
                    ext = {e["name"]: e["value"] for e in p.get("extendedData") or []}
                    sp = single_price(by_pid.get(p["productId"], []), old_sub.get(p["productId"]))
                    singles.setdefault(pgid, []).append({
                        "id": p["productId"], "name": p["name"], "price": bp["price"],
                        "number": ext.get("Number"), "rarity": ext.get("Rarity"),
                        "img": p.get("imageUrl"), "url": p.get("url"),
                        "group": g["name"], "sub": sp["sub"], "sprice": sp["price"], "low": sp["low"],
                    })
            else:
                t = classify_sealed(p["name"])
                if t and pgid == gid:  # sealed lives in the main group
                    bp = sealed_price(by_pid.get(p["productId"], []))  # real sales only, no listing midpoint (#3)
                    sealed.append({
                        "id": p["productId"], "groupId": gid, "name": p["name"], "type": t,
                        "img": p.get("imageUrl"), "url": p.get("url"),
                        "presale": bool((p.get("presaleInfo") or {}).get("isPresale")),
                        **({"price": bp["price"], "market": bp["market"], "low": bp["low"], "mid": bp["mid"]} if bp else {"price": None}),
                    })
        if i % 25 == 0:
            print(f"  {i}/{len(groups)} groups processed")

    # ---- decide which sets to track -------------------------------------------------
    always = set(tr.get("alwaysIncludeGroupIds") or [])
    sets_out = {}
    for g in groups:
        gid = g["groupId"]
        if gid in parent_of or gid in excluded:
            continue
        top = sorted(singles.get(gid, []), key=lambda s: -s["price"])[: tr["topSinglesPerSet"]]
        cs = chase_score(top, cfg["chasePokemon"])
        has_chase = any(c["price"] >= tr["minChaseCardPrice"] for c in cs["iconic"])
        if not (has_chase or gid in always):
            continue
        release = parse_ts(g.get("publishedOn"))
        if release and release == price_date:
            # Old catch-all groups (Miscellaneous, POP Series…) come back stamped with today's
            # date. That isn't a release date; the app treats it as unknown.
            release = None
        sets_out[gid] = {
            "id": gid, "name": g["name"], "abbr": g.get("abbreviation"),
            "release": release,
            "topSingles": [{k: s[k] for k in ("id", "name", "price", "number", "rarity", "img", "url")} for s in top],
            "singlesIndex": round(sum(s["price"] for s in top[:5]), 2),
            "chaseScore": cs["score"],
        }

    products_out = []
    for s in sealed:
        if s["groupId"] not in sets_out:
            continue
        if s["price"] is None or s["price"] < tr["minSealedPrice"]:
            continue
        products_out.append(s)
    # Group-specific Pokémon Center ETB: TCGplayer often names them "... Elite Trainer Box [Pokemon Center Exclusive]"
    print(f"Tracking {len(sets_out)} sets, {len(products_out)} sealed products")

    # ---- history ----------------------------------------------------------------------
    history = load_history()
    dropped = listing_points.drop(history)  # old points that were listing midpoints, not sales (#13)
    if dropped:
        print(f"Removed {dropped} old listing-midpoint prices from the sealed history")
    h = cfg["history"]
    grace = h.get("missingGraceDays", 30)
    keep = set()
    for p in products_out:
        key = str(p["id"])
        put_point(history, key, today, p["price"])
        keep.add(key)
    # Products with no sale-based price today (missing from the feed, or listed with no recent sales) keep
    # their history and their last real price row for `grace` days after their last price (#11, #3). The sync
    # used to keep a series only if the product was in yesterday's meta, so two misses in a row deleted it.
    seen = {str(p["id"]) for p in products_out}
    now_feed = {str(s["id"]): s for s in sealed}
    carried = []
    for op in old_meta.get("products", []):
        key = str(op["id"])
        pts = history["series"].get(key)
        if key in seen or not pts or op.get("groupId") not in sets_out:
            continue
        last_day = max(d for d, _ in pts)
        if today - last_day > grace:
            continue
        row = {k: v for k, v in op.items() if k not in ("missingSince", "noMarket")}
        row["price"] = next(v for d, v in sorted(pts, reverse=True))  # last real price
        feed = now_feed.get(key)
        if feed and feed.get("price") is not None:
            continue  # it has a real price today but fell under minSealedPrice: dropped on purpose
        row["missingSince"] = index_to_date(last_day + 1).isoformat()
        if feed:  # still listed, just nothing sold: show today's listings
            row.update({"noMarket": True, "market": None, "low": feed.get("low"), "mid": feed.get("mid")})
        carried.append(row)
        keep.add(key)
    products_out += carried
    if carried:
        print(f"Kept {len(carried)} products with no sale-based price today (history kept up to {grace} days)")
    for s in sets_out.values():
        key = f"set:{s['id']}"
        put_point(history, key, today, s["singlesIndex"])
        keep.add(key)
    compact_history(history, today, h["dailyWindowDays"], h["olderBucketDays"], keep)
    history["lastDay"] = today

    meta = {
        "generated": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "sourceUpdated": last_updated,
        "priceDate": price_date,
        "source": "TCGplayer market prices via tcgcsv.com",
        "demo": False,
        "sets": list(sets_out.values()),
        "products": products_out,
    }
    write_json(META_PATH, meta)
    write_json(HISTORY_PATH, history)
    print(f"Wrote {META_PATH.name} and {HISTORY_PATH.name} for {price_date}")

    cat_en.save()
    cat_ja, jp_groups = fetch_japan(cfg, singles, old_sub, price_date, collection_sync.jp_group_ids(collection))
    # Sealed price against card value, every set (scripts/sealed_value.py).
    try:
        import sealed_value  # noqa: PLC0415
        sealed_value.update(sealed, groups, price_date)
    except Exception as e:  # never let it stop the price sync
        print(f"Sealed vs set value failed, skipped: {e}")
    if collection:
        collection_sync.record_prices(collection, {"en": cat_en, "ja": cat_ja}, price_date, today)
    sync_singles(cfg, groups + jp_groups, parent_of, singles, old_singles, price_date, today)
    # Full art trainers: their own list, never mixed with the Pokemon singles (scripts/trainers.py).
    try:
        import trainers  # noqa: PLC0415
        trainers.update(singles, groups, price_date, group_release)
    except Exception as e:  # never let it stop the price sync
        print(f"Trainers failed, skipped: {e}")
    # Hide Japanese promos whose artwork was also printed in English (scripts/art_check.py).
    try:
        import art_check  # noqa: PLC0415
        english = [c for lst in singles.values() for c in lst if c.get("lang") != "ja"]
        art_check.run(cfg, english)
    except Exception as e:  # never let the art check stop the price sync
        print(f"Art check failed, skipped: {e}")


def fetch_japan(cfg, singles, old_sub, price_date, extra_groups: set[int]):
    """Japanese category: promo-type singles for the Singles tab (added to `singles`, tagged lang=ja),
    plus the Japanese catalog for the Collection tab. The full catalog (every group) is rebuilt weekly;
    on other days only promo groups and groups holding your collection's Japanese items are fetched.
    Returns (catalog or None, promo groups used). Writes data/japan_groups.json."""
    jc = (cfg.get("singles") or {}).get("japan") or {}
    cat = jc.get("categoryId", 85)
    groups = results(fetch(f"/tcgplayer/{cat}/groups"))
    if not groups:
        return Catalog.load("ja"), []
    inc = re.compile(jc.get("groupInclude") or "promo", re.I)
    exc = re.compile(jc.get("groupExclude") or "$^", re.I)
    picked = [g for g in groups if jc.get("enabled") and inc.search(g["name"]) and not exc.search(g["name"])]
    picked_ids = {g["groupId"] for g in picked}
    write_json(DATA / "japan_groups.json", {"categoryId": cat, "groups": sorted(
        [{"id": g["groupId"], "name": g["name"], "published": parse_ts(g.get("publishedOn")), "included": g["groupId"] in picked_ids} for g in groups],
        key=lambda x: (not x["included"], x["name"]))})

    old = Catalog.load("ja")
    full_date = (old.full if old and hasattr(old, "full") else None)
    stale = not old or not full_date or (datetime.fromisoformat(price_date) - datetime.fromisoformat(full_date)).days >= 7
    cat_ja = Catalog("ja", price_date)
    if old and not stale:
        cat_ja.subs, cat_ja.groups, cat_ja.items = old.subs, old.groups, old.items
    for g in groups:
        cat_ja.add_group(g)
    todo = groups if stale else [g for g in groups if g["groupId"] in picked_ids or g["groupId"] in extra_groups]
    print(f"Japanese: {len(groups)} groups, {len(picked)} promo-type groups for singles; fetching {len(todo)}"
          f"{' (weekly full catalog refresh)' if stale else ''}")
    n = 0
    for g in todo:
        gid = g["groupId"]
        products = results(fetch(f"/tcgplayer/{cat}/{gid}/products"))
        prices_rows = results(fetch(f"/tcgplayer/{cat}/{gid}/prices"))
        by_pid: dict[int, list] = {}
        for r in prices_rows:
            by_pid.setdefault(r["productId"], []).append(r)
        cat_ja.add_products(gid, products, by_pid)
        if gid not in picked_ids:
            continue
        for p in products:
            bp = best_price(by_pid.get(p["productId"], []))
            if not (bp and is_single(p)):
                continue
            ext = {e["name"]: e["value"] for e in p.get("extendedData") or []}
            sp = single_price(by_pid.get(p["productId"], []), old_sub.get(p["productId"]))
            singles.setdefault(gid, []).append({
                "id": p["productId"], "name": p["name"], "price": bp["price"],
                "number": ext.get("Number"), "rarity": ext.get("Rarity"),
                "img": p.get("imageUrl"), "url": p.get("url"), "lang": "ja",
                "group": g["name"], "sub": sp["sub"], "sprice": sp["price"], "low": sp["low"],
            })
            n += 1
    cat_ja.full = price_date if stale else full_date
    cat_ja.save()
    print(f"Japanese: {n} priced promo singles; catalog has {len(cat_ja.items)} products")
    return cat_ja, [{**g, "lang": "ja"} for g in picked]


def group_release(g: dict, price_date: str) -> str | None:
    rel = parse_ts(g.get("publishedOn"))
    return None if rel == price_date else rel  # catch-all groups come back stamped with today


def sync_singles(cfg, groups, parent_of, singles, old_singles, price_date, today):
    """Track singles of the chase Pokemon inside the configured price band, plus peer medians."""
    sc = cfg.get("singles") or {}
    lo, hi = sc.get("trackMin", 20), sc.get("trackMax", 450)
    # Singles cover only the framework's top-6 characters; the full chase list still feeds the peer
    # medians (more cards to compare with) and the sealed side. Top 6 are matched first, so a card
    # naming two Pokemon ("Poncho-wearing Pikachu (Rayquaza)") counts as the top-6 one.
    top6 = {n.lower() for n in ((sc.get("framework") or {}).get("top6") or [c["name"] for c in cfg["chasePokemon"]])}
    rx = sorted(chase_regexes(cfg["chasePokemon"]), key=lambda t: t[0].lower() not in top6)
    gby = {g["groupId"]: g for g in groups}
    was_tracked = {c["id"] for c in old_singles.get("cards", [])}
    srarity = old_singles.get("srarity") or {}  # Scrydex rarity per card, from the singles import

    cards, peers_raw = [], {}
    set_tiers_raw: dict[str, list] = {}  # "group|tier" -> prices of EVERY card in that (sub)set, any Pokemon
    spotlight_raw: dict[str, list] = {}  # chase Pokemon -> its recent big cards, any price
    pd = datetime.fromisoformat(price_date).date()
    for pgid, lst in singles.items():
        parent = gby.get(pgid, {})
        release = group_release(parent, price_date)
        for c in lst:
            ja = c.get("lang") == "ja"
            if ja:
                if JP_EXCLUDE_RE.search(c["name"]):
                    continue
            elif SINGLE_EXCLUDE_RE.search(c["name"]) or SINGLE_EXCLUDE_RE.search(c.get("group") or ""):
                continue
            mon = next((nm for nm, _w, r in rx if r.search(c["name"])), None)
            deck = is_deck_group(c.get("group") or parent.get("name"))
            tier = card_tier(c["name"], c.get("rarity"), c.get("number"), release, srarity.get(str(c["id"])),
                             c.get("group") or parent.get("name"))
            if ja and tier not in ("sir", "alt", "ir", "gold", "gallery_v"):
                tier = "jp_promo"  # compared only with other Japanese promos
            if c.get("sprice") and c["sprice"] >= 0.25:
                set_tiers_raw.setdefault(f"{c.get('group') or parent.get('name')}|{tier}", []).append(c["sprice"])
            if not mon:
                continue
            # A deck-exclusive group's date is when TCGplayer opened the group, not the card's release.
            era = "unknown" if deck else card_era(release)
            price = c["sprice"]
            if release and price and price >= 60 and (pd - datetime.fromisoformat(release).date()).days <= 300:
                spotlight_raw.setdefault(mon, []).append({"name": c["name"], "set": parent.get("name", c.get("group")),
                                                          "price": price, "release": release, "tier": tier})
            if price and price >= 3:  # peers use every price, so the band doesn't skew them
                peers_raw.setdefault(f"{mon}|{tier}{'_ja' if ja and tier != 'jp_promo' else ''}|{era}", []).append(price)
            if mon.lower() not in top6:
                continue
            in_band = lo <= price <= hi
            keep_band = c["id"] in was_tracked and lo * 0.5 <= price <= hi * 2
            if not (in_band or keep_band):
                continue
            cards.append({
                "id": c["id"], "name": c["name"], "pokemon": mon, "tier": tier, "era": era,
                "rarity": c.get("rarity"), "number": c.get("number"), "sub": c.get("sub"),
                "setId": pgid, "setName": parent.get("name", c.get("group")), "group": c.get("group"),
                "release": None if deck else release, "price": price, "low": c.get("low"), "img": c.get("img"), "url": c.get("url"),
                **({"lang": "ja"} if ja else {}),
            })

    def med(v):
        v = sorted(v)
        n = len(v)
        return v[n // 2] if n % 2 else (v[n // 2 - 1] + v[n // 2]) / 2
    peers = {k: {"median": round(med(v), 2), "n": len(v)} for k, v in peers_raw.items()}
    # Setmates: what the same card type sells for in the same (sub)set across all Pokemon. Only for sets
    # with a tracked card, to keep the file small.
    tracked_groups = {c.get("group") or c.get("setName") for c in cards}
    set_tiers = {k: {"median": round(med(v), 2), "n": len(v), "max": round(max(v), 2)}
                 for k, v in set_tiers_raw.items() if k.rsplit("|", 1)[0] in tracked_groups}
    spotlight = {m: sorted(v, key=lambda x: -x["price"])[:4] for m, v in spotlight_raw.items()}

    hist = load_history_file(SINGLES_HISTORY_PATH)
    keep = set()
    for c in cards:
        put_point(hist, str(c["id"]), today, c["price"])
        keep.add(str(c["id"]))
        keep.add(f"g:{c['id']}")  # PSA 10 series from the Scrydex import
    h = cfg["history"]
    compact_history(hist, today, h["dailyWindowDays"], h["olderBucketDays"], keep)
    hist["lastDay"] = today
    out = {**{k: v for k, v in old_singles.items() if k in ("psa10", "psa9", "psa10Date", "psaStrict", "scrydex", "srarity")},
           "priceDate": price_date, "cards": cards, "peers": peers, "setTiers": set_tiers, "spotlight": spotlight}
    write_json(SINGLES_PATH, out)
    write_json(SINGLES_HISTORY_PATH, hist)
    print(f"Tracking {len(cards)} singles of your chase Pokemon (${lo}-${hi}); {len(peers)} peer groups")


JP_EXCLUDE_RE = re.compile(r"\b(jumbo|oversized|code card|error|misprint|sleeve|playmat|deck box)\b", re.I)


def load_history_file(path):
    if path.exists():
        return json.loads(path.read_text())
    return {"epoch": "2024-01-01", "series": {}}


if __name__ == "__main__":
    main()
