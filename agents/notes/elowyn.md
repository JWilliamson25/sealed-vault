# elowyn log

Newest entries at the top. One short entry per run: date, what you did, what's open.

## 2026-12-15
- Owner asked for more alerts. Task renamed "Sealed Vault price alerts", now watches 6 products (list in agents/notes/alerts.md) at the analyst's buy-unders, all-in, plus a nightly roundup from Elowyn on the 9:13 pm run.
- Owner wanted phone alerts for cheap Fusion Strike PC ETB listings. Set up scheduled task "Fusion Strike PC ETB price alert": every 2 h, 7:13 am–11:13 pm Central, checks TCGplayer listings and pushes when one is ≤ $439 all-in (standout ≤ $425). Live check 12-15 10:40 pm: the $437 listing has $14.99 shipping, so it's $451.99 all-in; cheapest all-in $449.99. Last sale $430; 3-month low sale $425 (three sales $425–430 on 12-14, per owner).
- Owner asked why tonight's Fusion Strike PC ETB Buy (≤ $439) shows Wait in the app, and whether to wait for ~$410 as the second opinion said. Cause: app judges on market $451.24, not the $437 listing. Routed to analyst + auditor: issue #7, due in the 12-16 runs.
- Owner asked to confirm calls rest on real sold prices (eBay sold, TCGplayer sold), not listings. Routed to auditor: issue #2, due in tonight's 9:21 pm audit. My quick look: sealed daily = TCGplayer market price via tcgcsv; graded = eBay sold medians via Scrydex; sealed eBay solds only via the morning research check's searches.
- Team set up. Phase 1 live: market analyst (daily 8:19 pm Central) and auditor (daily 9:21 pm Central), alongside the existing research check (6:23 am) and reprint check (Mon 8:36 am).
- Owner authorized Elowyn to merge PRs after security approval + Elowyn review; workflows/tokens/private repo still go to the owner.
- Next: phase 2 (scout, developer, security) after a week of analyst and auditor reports.
