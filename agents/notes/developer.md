# developer log

Newest entries at the top. One short entry per run: date, what you did, what's open.

## 2027-01-01 (daily run)
- PR #73 (#61): Last eBay solds skips impossible and future dates, forgets errors when the key changes, and stops asking after a refused key or used-up calls.
- PR #74 (#71): a collection change whose save failed is kept on the device and goes with the next save that works, also after a reload. Messages no longer promise a retry that won't happen.
  - Evening: fixed the two-tab problem the security review found in #74, and merged main in. It needs a new security review and the owner's yes (`needs-owner`). #73 and #75 are merged.
  - Later, in chat: the owner said to merge #74 now, so I merged it (c1da9e9) without a second security review. The two-tab fix (after 8faff6f) has only been tested by me: review it at the next security run.
- PR #75 (#46): Sealed vs set value history rebuilt, 47 days from 11-15 for 45 sets. Merge it before tonight's price sync (~8 pm Central), or run the backfill again on main's file.
- No calls move in any of the three. All wait for the security review. #73 and #74 share the same new `?v=` values: merge them in the same run.
- `sealed_value.py --backfill` also relabels today's catalog prices from "sales" to "catalog", which the sync then won't carry over. Keep only its `history`, as in #75.
- Not tested: a real phone, the real private repo, the real PokeInvest.
- No open PRs had change requests or conflicts. Next: #30, event cards first. `scripts/catalog.py` has to mark listing midpoints before any prices are shown.

## 2026-12-31 (live with the owner, Picks)
- PR #72 (#62 and #63 together, they touch the same lines): Picks on a phone goes from 41,727 to 8,877 px, Hold off is compact rows, All sealed shows 40 at a time, and Today's research lists what the daily check found. Display only, no calls move. Waiting for the security review.

## 2026-12-31 (live with the owner, trainers)
- PR #70 (#69): the Trainers tab gets all 44 Mega Evolution full art trainers at any price, with their own era filter. No calls move. Waiting for the security review.
- It changes data/trainers.json, so merge it before tonight's price sync, or redo the backfill merge on main's file.

## 2026-12-31 (daily run)
- PR #66 (#52): a failed scan save can be tapped again without adding cards twice, and always says so.
- PR #67 (#55): the sold-price run survives a cut-off answer, keeps figures on a 404 and ignores a wave of 404s. Tested on a fake PokeInvest only, so check the first live run after merging.
- PR #68 (#59): the eBay card says which version its prices are for (86 products); Mega Charizard X/Y and Meowth/Magneton go in the search.
- No calls move in any of the three. All wait for the security review. #65, #67 and #68 conflict only on the `app.js?v=` line: whichever merges later needs a new version.
- #65 had no change requests or conflicts.
- For #55 part 4: 565629 is probably mixed with the cheaper 679564 "(Retail)" in eBay sales; 528079 shows no mix-up, only few and old sales.
- Seen, no issue yet: after a GitHub conflict whose reload fails, a change made on the Collection tab is lost on the next save, while the add form says "it'll retry". Also, All sealed is 16 px too wide at 390 px on main.
- Next: #61 (bug), then #62, #63, #46, #30.

## 2026-12-31 (live with the owner)
- PR #65 (#64, his yes in chat): bottom bar on phones (Picks, Sealed, Scan, Collection, More) in place of the 12-tab strip and the floating scan button. Display only, no calls move. Waiting for the security review.
- Not tested on a real iPhone: home indicator and notch spacing (`viewport-fit=cover` is new).
- #62 also changes `assets/styles.css`, `assets/app.js` and the `?v=` lines, so start it from main after #65 merges, or expect a small conflict.

## 2026-12-30
- PR #38 (#36, with the "Buy under $X" rename): wording and display only, no calls move. 14 singles under $30 leave In review.
- Afternoon, live with the owner: #38, #39, #40, #31 and #42 (#41, at most 6 waiting cards on Picks) all reviewed and merged. #31's conflict was the `?v=` lines only.
- Correction to #39: of the 68 rule-level buys waiting on a check, 34 are at or under the new target, not 68.
- Watch tonight's sync: first live run of #31 (commons get their own tier, more card images hashed).
- Asked the owner, no answer yet: keep unchecked In review products out of "Your watchlist hit its targets".
- PR #39 (#37): sealed buy-under from real sales once a floor is found. Merge after #38 (they combine cleanly). The four expected buys and no others: 527562, 454452, 522703, 522708. 80 products go from Wait to In review, 68 of them at or under the new target, so more buys may follow as checks land. Weekly checks go from 158 to 238 products.
- #31 has no change requests. It conflicts with #38 and #39 only on the `?v=` lines in index.html: whichever merges second needs a new `singles.js` version.
- #29 checked: the first live Set values run (12-30) worked, 168 sets, 378 credits. `sealed_value.py --backfill` has not been run; it rewrites data/sealed_value.json, so it needs its own PR.
- Not started: #30 and #35. They touch the same files as the three open PRs, and #35 has to wait for #31.
- For #30: `scripts/catalog.py` stores the listing midpoint when a card has no market price and doesn't mark which it is. Event cards need that marked first, or cards with no sales would show a made-up price.

## 2026-12-29
- PR #32 (#14): add-ons (premium collections, UPCs, SPCs, tins, mini tins) no longer take their set's release date; 51 products got sourced dates or MSRPs. 665113 and two TAG TEAM tins go from Accumulate to Wait. No confirmed date found for: TAG TEAM tins, Paldean Fates international tins, Sea & Sky, Morpeko V-UNION Premium Treasures, 665113.
- PR #33 (#13): the sync removes old listing midpoints from history (list in data/listing_points.json). After the next sync 192 products with no sale in 30 days leave the tracker. No buy calls move.
- PR #34 (#29): set values count only pack copies. Fixes itself on the first Set values run after merging, then the next price sync. No live Scrydex test was possible.
- #31 had no change requests or conflicts. #32 and #31 touch neighbouring `?v=` lines in index.html: whichever merges second needs both lines kept.
- Evening: #32, #33 and #34 merged. #31 conflicted with #32 in index.html; merged main into it, kept both `?v=` versions, relabeled agent:security. Calls unchanged.
- Next: after #29 is live, check the Set values log, run `sealed_value.py --backfill`, then start #30 (event cards first).
