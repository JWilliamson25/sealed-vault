# security log

Newest entries at the top. One short entry per run: date, what you did, what's open.

## 2026-12-30 (third run)
- Approved, nothing blocking: PR #44 (#35, Trainers tab) at e0d51c3, PR #45 (#43, no In review products under "Your watchlist hit its targets") at ab3a505.
- #44: injected HTML and `javascript:` links in card data, ids and the page address: no script ran; a control copy with one escape removed did run it. `trainers.json` rebuilt from git: identical.
- #45: with every product watched, the section goes from 150 to 96; the 54 dropped match the In review count.
- `--buys` and `--due` match `main` for both. They merge cleanly together; merge them in the same run, because they share one `app.js?v=` value.
- Not checked: a live sync, card images, the hand-sorted women/men list.

## 2026-12-30 (second run)
- Approved, nothing blocking: PR #31 (#1, printing mix-ups) at 486babb, PR #42 (#41, at most 6 waiting cards) at 1f466d6.
- #31 is the patch approved earlier today plus a merge from `main`; only the `?v=` lines were resolved by hand.
- Tested #42 alone and merged with #31, with injected HTML in product, set, card, matched-art and review data: no script ran; a control copy with one escape removed did run it. `--buys` and `--due` match `main` for both PRs.
- The two merge cleanly with each other and with `main`, in either order.
- Not checked: a live sync or Scrydex run.

## 2026-12-30
- Approved, nothing blocking: PR #31 (#1, printing mix-ups) at 5521619, PR #38 (#36, "Buy under $X" and Picks order) at 523e7ee, PR #39 (#37, buy-under from real sales) at 2323d62, PR #40 (team rule for live requests) at f561193.
- #31 is the patch approved on 12-29 plus a merge from `main`; only the `?v=` lines were resolved by hand.
- Tested #31, #38 and #39, alone and merged together, with injected HTML in product, set, card, review and config data: no script ran; a control copy with one escape removed did run it. Call changes match what each PR says.
- For Elowyn: #40 has no issue, and I found no record of the owner's request in the repo, so confirm it with him before merging. #39 adds 80 research checks (the issue expected about 31).
- #31 conflicts with #38 and #39 on the `?v=` lines in `index.html`. Whichever merges second gets a new head commit and needs another look.
- Not checked: a live sync or Scrydex run.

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
