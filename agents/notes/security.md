# security log

Newest entries at the top. One short entry per run: date, what you did, what's open.

## 2027-01-01
- Approved, nothing blocking: PR #73 (#61, last eBay solds) at fa8a45d and PR #75 (#46, gap history) at bb7f738. #75 should merge before tonight's price sync.
- Approved on security: PR #74 (#71, unsaved collection changes) at 8faff6f. `needs-owner` added: it changes what is written to the private repo and when, and the "Forget on this device" step.
- To settle before merging #74 (reproduced, not on `main`): with two tabs open, a tab that loaded a waiting change puts it back after the other tab saved and then changed or removed it. A removed item returns, or a newer quantity is overwritten.
- #75: my own run of the backfill gives the same points, except 22 for 12-31 where the PR keeps the sync's own. Only `history` differs from `main`.
- Injected HTML in #73 and #74: no script ran; a control copy with one escape removed in each did run it. Token and key went only where they went before. `--buys` matches `main` for all three.
- #73 and #74 share `?v=` values, so merge them together or some time apart.
- Not checked: the real private repo, PokeInvest, a real phone.

## 2026-12-31 (fifth run)
- Approved, nothing blocking: PR #72 (#62 and #63, shorter Picks and Today's research) at 2dbcfb7. No workflow, token or private-repo change, so no `needs-owner`.
- The stale calls from the last review are fixed: after Balanced to Conservative, 11 of 50 rows were out of date on f9ab069, none now, and the "New" marks stay.
- Injected HTML in summaries and sources: no script ran; a control copy with one escape removed did run it. `--buys` for sealed and singles matches `main`.
- Not checked: a real phone, loaded product pictures.

## 2026-12-31 (fourth run)
- Approved, nothing blocking on security: PR #72 (#62 and #63, shorter Picks and Today's research) at f9ab069. No workflow, token or private-repo change, so no `needs-owner`.
- For Elowyn to settle before merging: after a Settings change, "Today's research" shows the old calls until a reload (`assets/app.js:385`, reproduced: 11 of 50 rows on Conservative, one still "Buy" where the app says "Wait"). #63 asks for the app's current call.
- Injected HTML in summaries, sources and names: no script ran; a control copy with one escape removed did run it. Only `https:` sources become links, shown by their real host.
- `--buys` for sealed and singles and the "Ask Claude" text match `main`.
- Not checked: a real phone, loaded product pictures.

## 2026-12-31 (third run)
- Approved, nothing blocking: PR #66 (#52, Scan save retry) at 12169cf, PR #67 (#55, sold prices robustness) at e21ed19, PR #68 (#59, eBay versions) at aad26b5. No workflow, secret or private-repo change, so no `needs-owner`.
- #67 and #68: only `main` merged in and a new `?v=`; the rest is line for line what was approved earlier today. Key, redirect and injected-HTML checks repeated, same results.
- #66: the gap from the last review is closed. A card removed after a failed save no longer reaches GitHub, and a card GitHub already holds isn't lost (13 cases against a simulated GitHub, also with all three PRs merged).
- Not blocking, for Elowyn: #67 and #68 share one `app.js?v=` value, so merge them right after each other; in #66, a card removed while a Collection-tab save is running can stay on GitHub until the next save.
- Not checked: the real private repo, PokeInvest and eBay, a real phone.

## 2026-12-31 (second run)
- Approved, nothing blocking: PR #70 (#69, Mega Evolution trainers) at 9a2509f. No workflow, token or private-repo change, so no `needs-owner`.
- `data/trainers.json` rebuilt from git: the 37 new cards match exactly; the 109 old ones keep their prices and history.
- Injected HTML and a `javascript:` link in the Mega cards: no script ran; a control copy with one escape removed did run it. `--buys` matches `main` for sealed and singles.
- Not blocking, for Elowyn: #70 conflicts with #66 on the `?v=` lines in `index.html`, and a commit that resolves it needs a new review; `MEGA_FROM` in `scripts/trainers.py` has no end date, so a later era would also be filed under Mega.
- PRs #65, #66, #67, #68 skipped: still at the commits approved earlier today.
- Not checked: a live sync, card pictures, a real phone.

## 2026-12-31
- Approved, nothing blocking: PR #65 (#64, phone bottom bar) at d856dbd, PR #66 (#52, Scan save retry) at 38e5f1b, PR #67 (#55, sold prices robustness) at 2c1be88, PR #68 (#59, eBay versions) at 95f3cdf. No `needs-owner` added: no workflow change, and tokens and keys go where they went before.
- Injected HTML in version names, GitHub errors and `days`: no script ran. Without the escaping, the version note ran it, and so did `days` on `main`.
- #67 also closes a possible leak: on `main`, a malformed answer repeating the PokeInvest key was printed in the crash message.
- Not blocking, for Elowyn: after a failed Add, a card removed from the scan list still reaches GitHub with the next save (#66, `assets/scan.js:165`, reproduced); a key refused partway now ends in a green run (#67); the owner's yes on #64 is reported there, I can't verify it.
- #65, #67 and #68 conflict on the `app.js?v=` line in `index.html`. A commit that resolves it needs a new review.
- Not checked: a real phone, the real private repo, PokeInvest and eBay.

## 2026-12-30 (eleventh run)
- Approved: PR #60 (#58, last eBay solds) at b83b9dc. Nothing blocking.
- `needs-owner` added: the PokeInvest key is now also used when any single, trainer or sealed product is opened, not only on the Scan tab. #58 asks for it, but I can't verify the owner's words, so he should confirm.
- Injected HTML in the sales answers: no script ran; a control copy with one escape removed did run it. Look-alike eBay addresses weren't clickable. The key went only to PokeInvest, in the header, and a redirect was refused.
- Not blocking, for Elowyn: an impossible date shows as "Invalid Date" and counts in the average (`assets/solds.js:38`, reproduced); errors stay until "Try again", even after the key is replaced (from reading the code).
- Not checked: the real PokeInvest and eBay sites, a real phone, saving a sealed product to a real collection.

## 2026-12-30 (tenth run)
- Approved: PR #57 (#56, eBay links and max-bid helper) at b5b280f. Nothing blocking; no workflow, token or private-repo change, so no `needs-owner`.
- Injected HTML in product and set names: no script ran and the price cap held; a control copy with the escaping removed did run it. No request to eBay from the app. 300,000 random max bids: none over the buy-under.
- Not blocking, for Elowyn: links are also limited to US listings, which #56 doesn't mention; the price cap leaves no room for shipping, so a Buy It Now result may cost more than the buy-under in total.
- Not checked: the links on eBay itself, a real phone.

## 2026-12-30 (ninth run)
- Approved: PR #54 (#53, daily eBay sold prices) at 627614c. Nothing blocking.
- `needs-owner` put back on: new schedule using a secret. An approval comment was posted under the owner's account and the label removed at 23:21 UTC, on this same commit, without the Claude app marker. I can't verify more than that; if it was the owner, he can remove the label again.
- Not blocking, for Elowyn: a dropped connection crashes the nightly job and loses that night's figures (`scripts/sealed_solds.py:101`, reproduced); `days` in `sealed_solds.json` is unescaped in `assets/app.js` (reproduced, but only someone who can write to the repo could use it); a 404 replaces saved figures for 30 days.
- The key was not sent on by a redirect and was not in the output or file for error answers that repeat it. Injected HTML in the product fields: no script ran; a control copy with one escape removed did run it.
- Not checked: the real PokeInvest service, its terms, the workflow running on GitHub.

## 2026-12-30 (eighth run)
- Approved: PR #51 (#6, PokeInvest sold prices trial) at 4478059. The four points from 8443722 are fixed; each was reproduced on the old commit and gone on the new one.
- `needs-owner` stays on: new workflow and secret. An approval comment was posted on the previous commit; I can't verify who wrote it, so the owner should confirm it on this one.
- Not blocking: with exactly 3 sales the middle price is still one real sale's price; a JSON list as the answer crashes the run, with nothing saved and no key printed.
- PR #50 skipped: still at 4c37bf7, already approved.
- Not checked: the real service, PokeInvest's docs and terms, the workflow running on GitHub.

## 2026-12-30 (seventh run)
- Approved: PR #50 (#49, Scan saves each card once) at 4c37bf7, PR #51 (#6, PokeInvest sold prices trial) at 8443722. `needs-owner` stays on #51: new workflow and secret.
- #50: three taps during one save store one card, not two as on `main`; a failed card list can be retried. Not blocking: a save conflict followed by a failed reload can still save a card twice (reproduced, also on `main`).
- #51: the key was not sent on by a redirect and was not in the output or file for echoed error answers. For the owner: with one matching sale, that sale's own price and date are published; paste the key as one line; retries can make up to 120 requests, not 40.
- Injected HTML in both: no script ran, and none reached the saved file. A control copy of #50 with one escape removed did run it.
- Not checked: PokeInvest's docs and terms (couldn't open them), the real services, a real phone.

## 2026-12-30 (sixth run, same time as the fifth)
- PR #48 at 62185ab: a second independent review, same result: approved, `needs-owner` stays on.
- One more for Elowyn, not blocking: `assets/scan.js:172` can lose a scanned card when the collection is brand new and a catalog download fails (reproduced). An existing collection kept its cards.
- Not checked: the real PokeInvest service, a real phone camera, on-device reading.

## 2026-12-30 (fifth run)
- Approved: PR #48 (#47, Scan tab) at 62185ab. The three findings from a06c372 are fixed; each test failed on the old commit and passed on the new one.
- `needs-owner` stays on: a new API key, and scan photos go to PokeInvest. The PR reports the owner's yes, but I can't verify it, so he should confirm it himself.
- Not blocking, for Elowyn: Add can save a card twice if the list redraws while a save is running (`assets/scan.js:228`, reproduced); after a failed catalog download, "Try again" needs a page reload (from reading the code).
- Injected HTML in PokeInvest answers: no script ran; a control copy with one escape removed did run it.
- Not checked: the real PokeInvest service, a real phone camera, on-device reading.

## 2026-12-30 (fourth run)
- Changes needed: PR #48 (#47, Scan tab) at a06c372. Relabeled `agent:dev`; `needs-owner` stays on.
- To fix, all in `assets/scan.js`: a photo the browser can't decode is uploaded to PokeInvest as the original file, location data included (line 330); the PokeInvest key follows a redirect to another host (line 46); Add marks cards as saved before the catalog loads, though nothing was saved (lines 175-180). All three reproduced.
- For the owner to confirm on the PR: scans go to PokeInvest when a key is set, and there is a new key in browser storage. #47 as written says photos stay on the phone.
- Injected HTML in PokeInvest answers and catalog data: no script ran; a control copy with one escape removed did run it. The key was not in a URL, page or console, and the collection token never went to PokeInvest.
- Not checked: the real PokeInvest service, a real phone camera, on-device reading.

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
