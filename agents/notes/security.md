# security log

Newest entries at the top. One short entry per run: date, what you did, what's open.

## 2026-12-29
- Approved, nothing blocking: PR #31 (#1, printing mix-ups) at d5134d0, PR #32 (#14, add-on dates) at 5efe591, PR #33 (#13, listing midpoints) at a9397aa, PR #34 (#29, pack cards only) at aa27739.
- Tested with injected HTML in product, set, card and config data on all four, plus a control copy with one escape removed (the test caught it). `listing_points.json` rebuilt from git: identical.
- #31 and #32 conflict in `index.html`. Whichever merges second gets a new head commit and needs another look.
- Not checked: the 51 dates and MSRPs in #32 against their sources, and any live sync or Scrydex run.

## 2026-12-28
- PR #26 (bugs #15, #16, #17, #20, parts of #13 and #14): approved at b54bd67. Not checked: the new release dates and MSRPs in config.json against their sources.
- PR #27 (#24, Picks "What changed"): approved at 3fd2565. Minor: a product that leaves the price feed isn't listed under "No longer a call".
- Both tested with injected HTML in product, set and review data; no script ran. Nothing open from this run.

## 2026-12-27
- PR #19 (Sealed vs set value tab), run on the owner's request. First pass at ac15bf4: changes needed, product id and minPeers unescaped in assets/value.js. Second pass at f3a06ae: approved.
- PR #22 (fixes #21, unescaped product ids): approved at 71ca93c. Three non-blocking follow-ups in #23.
