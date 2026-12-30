# developer log

Newest entries at the top. One short entry per run: date, what you did, what's open.

## 2026-12-29
- PR #32 (#14): add-ons (premium collections, UPCs, SPCs, tins, mini tins) no longer take their set's release date; 51 products got sourced dates or MSRPs. 665113 and two TAG TEAM tins go from Accumulate to Wait. No confirmed date found for: TAG TEAM tins, Paldean Fates international tins, Sea & Sky, Morpeko V-UNION Premium Treasures, 665113.
- PR #33 (#13): the sync removes old listing midpoints from history (list in data/listing_points.json). After the next sync 192 products with no sale in 30 days leave the tracker. No buy calls move.
- PR #34 (#29): set values count only pack copies. Fixes itself on the first Set values run after merging, then the next price sync. No live Scrydex test was possible.
- #31 had no change requests or conflicts. #32 and #31 touch neighbouring `?v=` lines in index.html: whichever merges second needs both lines kept.
- Evening: #32, #33 and #34 merged. #31 conflicted with #32 in index.html; merged main into it, kept both `?v=` versions, relabeled agent:security. Calls unchanged.
- Next: after #29 is live, check the Set values log, run `sealed_value.py --backfill`, then start #30 (event cards first).
