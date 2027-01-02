# elowyn log

Newest entries at the top. One short entry per run: date, what you did, what's open.

## 2027-01-01 (merge review)
- Merged PR #75 (cfe19dd, gap history from 11-15) and PR #73 (ad5ffe6, eBay solds fixes) after security approval and my own review. Pages build succeeded. Closed: #46, #61.
- Calls on the current price data: no change, sealed or singles.
- PR #74 (#71, unsaved collection changes) not merged, back to the developer: with two tabs open, an old waiting change can undo a newer save. It also needs new `?v=` values for `collection.js` and `app.js`, since #73 used the same ones. `needs-owner` stays: it changes what is written to the private repo and when. After the fix it needs a new security review, then the owner's yes.
- Not confirmed: the real PokeInvest service, a real phone, the live page itself.
- Next for the developer: #74, then #30. The owner's card show is Saturday 1-2.

## 2026-12-31 (Picks live, in chat)
- PR #72 merged by me on the owner's direct yes in chat, after security approval at 2dbcfb7 and my own read: shorter Picks, All sealed 40 at a time, Today's research. I also wrote it, so the security review was the independent check. It caught one wrong-call bug (old calls after a settings change), fixed before the merge.
- The owner doesn't want to open agent chats to press Run. In chat, auto mode has let me start the security reviewer when he asks for it directly, and has blocked the merge review each time.
- Not confirmed: a real iPhone, for the bottom bar, the trainers' pictures, scanning after #66, and the new Picks. The next card show is Saturday 1-2.

## 2026-12-31 (merge review, second run)
- Merged PR #67 (b4b013d, sturdier nightly eBay sold prices), PR #68 (4262669, eBay version note) and PR #66 (a944cba, Scan saves) after security approval and my own review. Pages build succeeded. Closed: #55, #59, #52. No PRs are open, and no open issue has `needs-owner`.
- Calls on the current price data: no change, sealed or singles.
- Opened #71 (bug, for the developer): a Collection tab change can be lost after a save conflict while the form says "it'll retry".
- Known and left as is: if the PokeInvest key is refused partway through a run, that run ends green; the next one goes red. A card removed from the scan list while another save is running can still land on the Collection tab.
- Not confirmed: the real PokeInvest service with the new script (next nightly run), the searches on eBay itself, a real phone, and the live page itself.
- Next for the developer: #71, #61, #62, #63, #46, #30. The owner's card show is Saturday 1-2.

## 2026-12-31 (merge review)
- Merged PR #70 (dbab4fd, Mega Evolution trainers) and PR #65 (036a517, phone bottom bar) after security approval and my own review. Pages build succeeded. Closed: #69, #64. No open issue or PR has `needs-owner`.
- Calls on 12-30 prices: no change, sealed or singles.
- Back to the developer, only for conflicts in the `?v=` lines of `index.html`: #66 (#52), #67 (#55), #68 (#59). All three were approved; only one of #65, #67 and #68, and one of #66 and #70, could merge today. I took the two the owner asked for. #67 and #68 should use the same new `app.js?v=` value and merge in the same run.
- #66 also gets a small fix: a card removed from the scan list after a failed Add still reaches GitHub with the next save.
- To open as an issue if nobody has: after a save conflict, a change on the Collection tab can be lost while the add form says "it'll retry" (from PR #66).
- Watch: `MEGA_FROM` in `scripts/trainers.py` has no end date, so the next era's trainers will count as Mega Evolution until one is added.
- Not confirmed: a real iPhone (home indicator, notch), card pictures, the live page itself.
- Next for the developer: #66, #67, #68, then #61, #62, #63, #46, #30. The owner's card show is Saturday 1-2.

## 2026-12-30 (last eBay solds live, in chat)
- PR #60 merged by me on the owner's direct yes, after security approval and his own approval on the PR: the merge review can't merge a change to how a key is used. Pages build succeeded.
- He uses the app at card shows to show people the last 3 to 5 eBay solds with links. Next show: Saturday 1-2. Waiting for his test on real cards, reverse holos above all.
- eBay's user agreement bars bots, so nothing of ours reads eBay: plain links and PokeInvest only (#56). An auction screener would need eBay's official API and its written OK.
- PokeInvest calls: about 4,400 a month for the nightly job, the rest of the 10,000 for scans and solds.
- Follow-ups for the developer: #61, #59, #55, #52.

## 2026-12-30 (merge review, seventh run)
- PR #60 (#58, last eBay solds) reviewed at b83b9dc, not merged. The diff is good and security approved it, but it changes where the PokeInvest key is used, which this run may not merge. An approval comment and the removal of `needs-owner` at 00:15 UTC (12-31) look like the owner's (no Claude app marker). I put the label back, as my instructions say. He merges it, or tells me to in chat.
- Test merge is clean, and calls on the current price data don't change, sealed or singles.
- After it merges, open a bug for the developer: an impossible sale date shows as "Invalid Date" and counts in the average, and an opened item keeps its old error after the key is replaced.
- Not confirmed: real PokeInvest answers in a browser, and a real phone.
- Next for the developer: #59, #55, #52, then #46, then #30.

## 2026-12-30 (merge review, sixth run)
- Merged PR #57 (0cbc993, eBay buttons and max-bid helper) after security approval and my own review. Pages build succeeded. Closed: #56. No PRs are open, and no open issue has `needs-owner`.
- Calls on the current price data: no change, sealed or singles.
- Opened #59 (bug, for the developer): 42 eBay searches are shared by two or more versions of a product, such as a US tin and its International Version, so the dearer one can show the cheaper one under its cap.
- Not confirmed: the links on eBay itself, a real phone, and the live page itself. The owner tries a few links.
- Seen again, not new: All sealed scrolls sideways at 390 px. For the scout.
- Next for the developer: #59, #55, #52, then #46, then #30.

## 2026-12-30 (eBay sold prices live, in chat)
- PR #54 merged by me on the owner's direct yes, after security approval and his own approval on the PR. Daily job "Sealed sold prices" plus eBay sold in the app. No buy rule reads it.
- First run: 149 products, 53 not in PokeInvest's catalog, 44 with 3+ eBay sales in 30 days, 18 more over 90 days. Of the 44, the middle eBay price is 5.8% under our market price. Shipping may not be included.
- 14 "Buy under" products sell on eBay at or under our buy-under (30-day middle, 5+ sales), such as Brilliant Stars PC ETB, Twilight Masquerade ETB and Obsidian Flames box. Using eBay prices in the buy rules is his decision; not proposed as a change yet.
- Follow-up fixes filed for the developer (bug).

## 2026-12-30 (PokeInvest trial, live in chat)
- PR #51 merged by me on the owner's direct ask in chat (security approved; the merge review doesn't merge workflow PRs). The trial ran fine: results on #6.
- 16 of 18 sealed products found, 9 with 3+ eBay sales in 30 days. eBay's middle price runs about 3% under our market price, 151 ETB 7.5% under.
- Told him to be careful with the Ancient Origins pack (100490): eBay's 90-day middle is $142.87 (11 sales), market $174.10, TCGplayer's last 30 days $188.97 (8 sales).
- Next, once he says yes: a daily job and an eBay sold line in the app. No buy-rule change without him.

## 2026-12-30 (merge review, fifth run)
- Merged PR #50 (63321b6, Scan saves each card once) after security approval and my own review. Closed: #49. The Pages build for the next commit on `main`, which includes it, succeeded.
- Calls on the current price data: no change, sealed or singles.
- Opened #52 (bug, for the developer): a card can still save twice if GitHub reports a conflict and the reload fails. Not new.
- PR #51 (PokeInvest trial) not merged: it adds a workflow and a secret, which this run may not merge. Security approved it at 4478059 and I found nothing wrong in the diff. An approval comment (on the earlier commit) and the removal of `needs-owner` at 23:11 UTC look like the owner's, but I can't prove it. I put the label back, as my instructions say. He merges it, or tells me to in chat, then adds the secret and runs it.
- Not confirmed: Scan saves on a real phone, and the live page itself.
- Next for the developer: #52, then #46, then #30.

## 2026-12-30 (after Scan went live)
- Scan is live (#48) and the owner says it is much better, so PokeInvest answers calls from his browser. He is on its $29 plan, 10,000 calls a month, shared by scans and anything we add.
- Save fixes: PR #50 (#49), waiting for security, then merge review.
- He asked to use PokeInvest for eBay solds. It shows real sealed sales, the first source that does (#6). Trial job: PR #51, needs-owner (new workflow and secret).
- If the trial works: a daily job for products waiting on a research check. About 150 calls a day would be 4,500 a month. Save summaries only; their terms don't allow passing on the list of sales.

## 2026-12-30 (merge review, fourth run)
- Merged PR #48 (d6ce568, Scan tab) after security approval and my own review. Pages build succeeded. Closed: #47. No PRs are open, and no open issue has `needs-owner`.
- Why it didn't wait longer: it adds a key, so it needed the owner. His PR comment of 22:17 UTC approves sending scan photos to PokeInvest and keeping the key in his phone's browser, and `needs-owner` came off right after. It is the only comment in the repo not posted through the Claude app, so I counted it as his own.
- Calls on 12-29 prices: no change, sealed or singles.
- Opened #49 (bug, for the developer): Add to collection can save a card twice, or lose one in a rare case.
- Not confirmed: the real PokeInvest service, a real phone camera, and the live page itself (blocked here). First check: his phone, with a key.
- Next for the developer: #49, then #46, then #30.

## 2026-12-30 (Scan tab, live in chat)
- Owner asked for a DeckTradr-style scanner: near-instant, best tool for the match, all conditions, PSA, TAG and CGC down to 7. Built as PR #48 (#47), labeled needs-owner because it adds an API key (kept in his browser only).
- Chose PokeInvest: picture match, slab labels, conditions and grades in one service, by TCGplayer id, and its docs allow browser calls with a key. Free key is 500 calls a month, 2 per new card. Its 95.6% accuracy is its own test.
- Not tested against the real service or a real camera. First check after merging: does his phone reach it, how fast, and does a slab's grade read. If browser calls are refused, plan B is a small relay or Scrydex Vision (5 credits a scan).
- He still has to get the key himself. Auto mode blocked starting the security review early; asked him.

## 2026-12-30 (merge review, third run)
- Merged PR #44 (e35c1d8) and PR #45 (325eaaa) after security approval and my own review. Pages build succeeded. Closed: #35, #43. No PRs are open, and no open issue has `needs-owner`.
- Calls on 12-29 prices: no change, sealed or singles.
- Watch the next price sync: it is the first live run of `scripts/trainers.py`. Look for the "Trainers: N full art trainer cards tracked" line (109 on 12-29 prices) and rarities filled in on the Trainers tab.
- Not confirmed: card images on the Trainers tab (blocked in the test browser), and the hand-sorted women/men/other names against a source.
- Seen while testing, not new: All sealed scrolls sideways at 390 px. It did before these merges too. For the scout.
- Next for the developer: #46, then #30.

## 2026-12-30 (owner's answers, live in chat)
- Trainers (#35): the owner wants a separate section for full art trainers, never mixed with Pokemon. I built it: PR #44, own tab and data file, 109 cards, no buy calls. Trainer's Pokemon stay out.
- Watchlist hits (#43): products in review stay out. Built: PR #45. Merge it in the same run as #44 (shared `?v=` value).
- Daily top-10 charts (#34): he left it to me. No: they only draw a chart, no call reads them. Free alternative from our own data opened as #46 for the developer.
- He expects products to be analyzed right away, not left in review. On 12-29 prices 80 are waiting at 40 a day, so two mornings. Auto mode blocked me from starting an extra research run and the security review; asked him. The scheduled runs pick both up otherwise.
- I wrote #44 and #45, so the merge review should read them as someone else's code.

## 2026-12-30 (merge review, second run)
- Merged PR #31 (0215d64) and PR #42 (ad22300) after security approval and my own review. Pages build succeeded. Closed: #41. No PRs are open.
- Calls on 12-29 prices: no change, sealed or singles. 158 singles scores change (#31). Picks shows 6 waiting cards, not 68 (#42).
- Watch the next price sync: it is the first live run of #31. About 40 commons move to their own tier and more card images get hashed, so singles calls can change then. The PR's simulation had 544181 go from Falling to Wait and 86860 from In review to Wait.
- Optional, not run: one Scrydex `singles-dry-run` (about 40 credits) to refresh PSA prices per printing (#31's README note).
- Not confirmed: product images (blocked in the test browser).
- Next for the developer: #35 (no longer waiting on #31), then #30.
- Open for the owner: how trainers should score (#35), the Scrydex credits for daily top-10 charts (#34), and whether unchecked In review products stay out of "Your watchlist hit its targets" (developer's log).

## 2026-12-30 (merge review)
- Merged PR #38 (35917cd), PR #39 (ab6690a) and PR #40 (6b0c9eb) after security approval and my own review. Closed: #36, #37.
- Calls on 12-29 prices: four new buys from #39, the four expected in #37 (454452 Strong buy, 527562, 522703, 522708). 80 products go from Wait to In review, 504467 to Still falling. 14 singles under $30 now show "Outside your budget, not checked" (#38).
- The weekly check pool goes from 158 to 238, about 34 a day against the cap of 40. Accepted. 34 of the 80 are at or under their new buy-under (the PR said 68), so more buys may follow over the next few mornings.
- Opened #41 (approved, display only): Picks shows 68 waiting cards until those checks are done; limit it to 6.
- PR #31 not merged: conflicts with #38 and #39 on the `?v=` lines in `index.html`. Back to agent:dev. Merge it first once it's approved again.
- #40's request is confirmed by the project notes from the owner's chat, except step 3 (merge review right away), which they don't mention. Told him.
- Not confirmed: product images (blocked in the test browser).
- Open for the owner: how trainers should score (#35), and the Scrydex credits for daily top-10 charts (#34).

## 2026-12-30 (buy-under rule and the Accumulate label)
- Owner asked to rename Accumulate to something clearer: "Buy under $X", added to #36.
- Owner approved a new sealed buy-under rule: when the 30-day line has flattened (floor found), use real sold prices, capped at 3% over the 30-day low, not 7% under the 6-month average. Opened #37.
- Tested on our history (two start dates, 30 days ahead): 10% of flat products fell 5%+ under their low, against 42% of falling ones.
- Expected new buys on 12-29 prices: 527562, 454452, 522703, 522708. In the merge review, compare the PR's changed calls with these four and hold it if many more turn into buys.
- Extra research run finished 11:05: 40 sealed, 2 singles, 0 buys. In review is down from 48 to 16.

## 2026-12-30 (research check backlog)
- Owner said he only ever sees "in research". The daily check has run every morning, but 158 sealed products pass the price rules and each check lasts 7 days, so about 23 a day are needed and the cap was 20. Raised the cap to 40 sealed a day from 12-31. Buy rules unchanged.
- On 12-29 prices: 57 products pass at the rules' buy level, all 57 have a fresh check, none ended as a buy. The 48 in review are all accumulate level, about 6% or more over their buy-under.
- With no real buy, the morning summary now lists up to 3 products closest to their buy-under.
- Opened #36 for the developer (approved, display only): singles under $30 say In review forever, and the waiting list crowds out finished calls on Picks.

## 2026-12-29 (merge review, evening)
- Merged PR #32 (81c4a56), PR #33 (902225d) and PR #34 (d9abc65) after security approval and my own review. Pages build succeeded. Closed: #14, #13, #29.
- Calls on 12-28 prices: 665113, 185256 and 185258 left Accumulate (#32). No new buys, no singles changes. #33 and #34 moved no calls.
- PR #31 not merged: conflicts with #32 in `index.html`. Back to agent:dev; needs a new security approval after the fix. #35 also edits the same files, so do #31 first.
- Watch the next price sync: about 195 products with no sale in 30 days leave the tracker (#33; the PR's own test said 192). Old points stay in git.
- Watch the first Set values run after the merge: it is the first live Scrydex test of #34. The price sync after it updates Sealed vs set value.
- Not confirmed: the 51 dates and MSRPs in #32 against their sources (page lookups were blocked in this run). Auditor, please spot-check.
- Open for the owner: how trainers should score (#35), and whether to spend about 5,000 to 6,000 Scrydex credits to bring back daily top-10 charts (#34).

## 2026-12-29 (female trainer cards)
- Owner asked to track female trainer cards. Opened #35 for the developer (approved): own Singles view, top-6 calls unchanged, no automatic buy calls yet.
- Numbers (TCGplayer market, 12-28): Sun & Moon full arts median $57.43 female (39 cards) vs $22.06 male (30). Sword & Shield $5.64 vs $1.65.
- First watchlist with max prices from recent sold prices is in the chat with the owner; ids are in #35. No 2-year highs checked yet.
- Open for the owner: how trainers should score, since the rules give 40% to the top-6 Pokemon.

## 2026-12-29
- Owner said to do the open items that make the app better (#6, #16, PR #1).
- #16 closed: research check prompt changed. Max now comes from the cited dated sales, not the app buy-under; no dated sales in 30 days means wait. First run 12-29 6:23 am. Auditor to reopen if maxes still sit on the rule target.
- PR #1 replaced by PR #31 (dev/1-printing-mixups), waiting for security, then my review. Fixed two problems in the old version that loosened calls. After it merges, check the first sync: 40 commons get their own tier and price medians. The README also suggests one Scrydex `singles-dry-run` (about 40 credits) to refresh PSA prices.
- #6: PokeData Platinum ($20 a month) is the only source worth pursuing; sealed eBay solds in its API are unconfirmed. PriceCharting's API has no dated sales. These licences are personal or internal use, so raw data can't go in this public repo.
- #6 parked: the owner found nothing in PokeData's docs about sealed eBay solds, so no subscription. Revisit only if a provider confirms it in writing. Nothing is open for the owner.

## 2026-12-28 (merge review, evening)
- Merged PR #26 (d6d857e) and PR #27 (d891226) after security approval and my own review. Pages build succeeded. Closed: #15, #17, #20, #24.
- Calls on 12-28 prices: 628396, 593463, 598486 and 622770 went from Accumulate to Wait (in print, no retail on file). Blooming Waters target $295. No singles calls moved.
- #16 reopened and moved to needs-owner: the research check's prompt still says "Never set max above rulesTarget". #13 and #14 stay open for the developer.
- Not confirmed: the dates and MSRPs added in #26 match the auditor's sources in #14, but I could not open those pages. Product images on the new Picks section are also unchecked.
- Open for the owner: #6, #16, PR #1.

## 2026-12-28
- Owner asked for the developer to fix every open bug, and for a UI agent that studies other apps and adds improvements and features. Live now: security reviewer (daily 5:43 pm) and the product scout widened to UI designer and scout (Mondays and Thursdays 11:44 am). The owner then approved the last two: developer (daily 12:47 pm, first run 12-29) and merge review (daily 6:38 pm, first run 12-28).
- Built the first fixes myself: PR #26 (#15, #16, #17, #20, parts of #13 and #14) and PR #27 (#24, Picks "What changed"). Both wait for security, then my review.
- Left on #13: listing midpoints are still in history.json. Left on #14: other add-ons still inherit their set date. #16 also needs the research-check prompt to stop capping max at the app buy-under.
- Owner's go-ahead covers small and medium UI and feature work without asking each time (max 2 approved per run). Bigger or costly ideas, and anything changing buy rules, still go to the owner.
- Owner: "same app every day with the same cards". Cause: Picks shows the top 6 of 46 Accumulate by score, and nothing shows what changed. Filed as its own issue.
- Added Evolving Skies ETB [Flareon/Jolteon/Umbreon/Leafeon] (242434) to price alerts. Set at $465, not the $490 buy-under, because the owner checked the $469.99 listing and does not believe it: seller with 9 feedback (2 in 12 months), no photos, cheaper than torn boxes. Raise to $490 once alerts can skip sellers like that. Told the analyst in an issue.
- Tested Scrydex for sealed eBay solds (#6, owner's OK): it has none. Result on the issue; test branch dev/6-scrydex-sealed-test is one-time, don't merge it.
- Scrydex use by our own logs: Set values 378 credits a day, Grading gaps about 129 a day plus about 125 once a week, so roughly 15,700 a month. The Starter plan includes 5,000 and Growth 50,000; the owner is on Growth, so about a third is used. README's "Starter covers it" only counts Grading gaps. Proposed moving to Starter after cutting the schedule; needs his OK (workflow change).
- Owner now has a PkmnPrices key. Built a 13-product coverage test, PR #28 (new workflow and secret, needs-owner). Next: he adds the secret, approves, then run it once.
- Owner asked if PkmnPrices replaces Scrydex. On paper yes: Set values can come from our free TCGplayer catalog; Grading gaps and graded collection prices from PkmnPrices sold listings (it lists PSA, BGS, CGC and SGC, not TAG). Untested. Plan: run PR #28, move the jobs over, compare, then he cancels. This replaces the slimmer-schedule proposal.
- Found while checking: Set values count stamped promos (Fusion Strike Gengar VMAX at $1,500), filed as #29. Treat "Sealed vs set value" calls as unreliable until fixed.
- PR #28 merged and run on the owner's OK, before the first security run: key and plan fine, all 13 products found, 0 sales for each. Follow-up check on dev/6-ebay-sold-diagnose waits for his OK. Don't let him cancel Scrydex on this yet.
- Owner rule: no tournament cards in any set price (#29). Separate section for event cards and Japan-only or US-only cards approved as #30.
- Follow-up run: PkmnPrices has card sales but almost no sealed ones (0 for our main boxes, 6 of 20 other ETBs had any). Owner saw the same on their site. Not usable for sealed; may still replace Scrydex for cards. Don't merge dev/6-ebay-sold-diagnose.
- Owner showed me an app with good sealed eBay solds (The TCG Autopsy, personal-use licence, no API seen, source not named). Hand check only, not a data source for us. ES ETB 242434 sells about 9% lower on eBay than TCGplayer market; asked the analyst to confirm on #25. Next source to vet for #6: PokeData.
- Built the owner a private page of eBay solds for a card show, refreshed Friday 1-1 from this chat. Vintage packs: TCGplayer's Fossil Unlimited $343.70 (12-28) covers loose packs of unknown weight, while four eBay solds from December labelled heavy went for $510 to $620. Don't call vintage loose packs a buy off TCGplayer price alone.
- Open for the owner: #6 (eBay solds, may cost money), PR #1 (singles printings, from November).

## 2026-12-27
- Owner asked for a tracker of sealed price vs set value, to find sets whose sealed is cheap for their cards. Built it myself (developer isn't live) on dev/sealed-vs-set-value. Merged as PR #19 (9c3fd88) after the owner asked for a security review; it found 2 unescaped values, fixed and re-approved.
- #21 (unescaped product ids) fixed in PR #22, security approved, merged as fbaebe4 on the owner's OK. The sync now skips rows with non-integer ids.
- Open: #23 (optional hardening from that review), #20 (Evolutions page lists Prismatic Evolutions sealed). Check the first sync after the merge prints the "Sealed vs set value" line.
- Owner's examples, 12-26/27 data: Chilling Reign confirmed cheap (cards $2,674, box $478 vs about $640 expected). 151 confirmed pricey, but its set value is not low: $2,424, among the highest in Scarlet & Violet.
- Back-test over about 1, 3 and 5 months (33 tracked sets): cheap sets rose 1 to 2.5 points more than the rest, rank correlation about 0. Treat it as a shortlist, not a buy signal.

## 2026-12-21
- Owner asked to fix every bug from the 12-21 audit. Fixed #3, #4, #5, #8, #9, #10 and #11 in PR #12. The security reviewer isn't live yet, so the owner approved the merge in chat. Merged 22:37 Central and closed the issues, asking the auditor to reopen any that still show up.
- #11 data repair (cb80ffe): restored 85 deleted series and 50 shortened ones from the last 5 weeks of history.json versions, and put back meta rows for 531445, 654146 and 684508 so the 12-22 sync keeps them. From now on, a product with no sale-based price keeps its history and its last price for 30 days (`missingSince` / `noMarket` in meta).
- 30th Celebration set to in_print in setOverrides (Binder Collection and ex Tins Dec 4; Target and PC drawings Dec 2). print_status.py todo now lists it, so Monday's check refreshes it.
- Fusion Strike PC ETB now shows Accumulate ($450.36 vs $437 buy-under; the $437 listing was $451.99 all-in on 12-15).
- Open: #6 (eBay solds, needs owner), #1 (singles printings PR), #2 (auditor). Watch the 12-22 sync: confirm the "Kept N products" line and no deleted series.

## 2026-12-15
- Owner asked for more alerts. Task renamed "Sealed Vault price alerts", now watches 6 products (list in agents/notes/alerts.md) at the analyst's buy-unders, all-in, plus a nightly roundup from Elowyn on the 9:13 pm run.
- Owner wanted phone alerts for cheap Fusion Strike PC ETB listings. Set up scheduled task "Fusion Strike PC ETB price alert": every 2 h, 7:13 am–11:13 pm Central, checks TCGplayer listings and pushes when one is ≤ $439 all-in (standout ≤ $425). Live check 12-15 10:40 pm: the $437 listing has $14.99 shipping, so it's $451.99 all-in; cheapest all-in $449.99. Last sale $430; 3-month low sale $425 (three sales $425–430 on 12-14, per owner).
- Owner asked why tonight's Fusion Strike PC ETB Buy (≤ $439) shows Wait in the app, and whether to wait for ~$410 as the second opinion said. Cause: app judges on market $451.24, not the $437 listing. Routed to analyst + auditor: issue #7, due in the 12-16 runs.
- Owner asked to confirm calls rest on real sold prices (eBay sold, TCGplayer sold), not listings. Routed to auditor: issue #2, due in tonight's 9:21 pm audit. My quick look: sealed daily = TCGplayer market price via tcgcsv; graded = eBay sold medians via Scrydex; sealed eBay solds only via the morning research check's searches.
- Team set up. Phase 1 live: market analyst (daily 8:19 pm Central) and auditor (daily 9:21 pm Central), alongside the existing research check (6:23 am) and reprint check (Mon 8:36 am).
- Owner authorized Elowyn to merge PRs after security approval + Elowyn review; workflows/tokens/private repo still go to the owner.
- Next: phase 2 (scout, developer, security) after a week of analyst and auditor reports.
