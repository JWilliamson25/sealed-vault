# Sealed Vault

A personal sealed Pokémon TCG tracker for long holds (4+ years). It follows every sealed product from sets carried by your chase Pokémon (Charizard, Umbreon, Pikachu, Lugia, Rayquaza, Mew, Mewtwo, Gengar, Eevee, Sylveon by default), records TCGplayer market prices every day, and gives each product a buy-under price and a signal: Strong buy, Buy, Buy under $X (worth owning, but only at or under that price), Wait, Overheated, Still falling, or Pass.

It runs entirely free on GitHub: GitHub Pages hosts the site and a GitHub Action refreshes prices daily.

## How it works

```
tcgcsv.com (daily TCGplayer price mirror)
        │  once a day, 21:37 UTC
        ▼
GitHub Action  ──  scripts/sync.py  ──►  data/meta.json + data/history.json  (committed to the repo)
                                                   │
                                                   ▼
                                     GitHub Pages site (index.html) reads the JSON,
                                     scores everything in your browser
```

TCGplayer closed its API to new developers, and the free mirror (tcgcsv.com) blocks browser requests, so prices are pulled by the Action, not by the page. That also means the site loads instantly and never hammers anyone's servers.

## Setup (about 10 minutes)

1. **Create a repository.** On GitHub, click **New repository**, name it (for example `sealed-vault`), make it public (Pages is free for public repos), and create it.
2. **Upload these files.** On the new repo page choose **uploading an existing file**, drag in everything from this folder (including the hidden `.github` folder and `.nojekyll` — on a Mac press ⌘⇧. in Finder to show hidden files), and commit. Or with git:
   ```
   git init && git add . && git commit -m "Sealed Vault"
   git branch -M main && git remote add origin https://github.com/YOU/sealed-vault.git && git push -u origin main
   ```
3. **Let the Action write data.** Settings → Actions → General → Workflow permissions → **Read and write permissions** → Save.
4. **Turn on Pages.** Settings → Pages → Source: **Deploy from a branch** → Branch `main`, folder `/ (root)` → Save. Your site appears at `https://YOU.github.io/sealed-vault/` within a minute or two.
5. **Pull real prices now.** Actions tab → **Daily price sync** → **Run workflow** (tick “force”). Takes 2–4 minutes. This replaces the demo data.
6. **Backfill history (once).** Actions tab → **Backfill price history (run once)** → **Run workflow**. It downloads weekly price snapshots back to February 2024 so trends and targets work immediately. Takes 20–60 minutes. Don't run it repeatedly — it remembers what it already fetched.

After that the daily sync runs on its own. If a GitHub repo has no activity for 60 days, GitHub pauses scheduled workflows; the daily data commits count as activity, so this normally isn't an issue.

## Collection

The **Collection** tab keeps what you own — cards and sealed, English and Japanese — sorted by set (oldest first), with market value, what you paid, profit, and value over time.

- **Private:** it's saved to `collection.json` in a *private* repo (default `JWilliamson25/sealed-vault-collection`), read and written straight from your browser with a fine-grained token kept only on that device. This public site never contains it. Setup steps are on the Collection tab.
- **Adding:** search by name, number or set (`gengar tg06`, `charizard delta`, `151 booster box`) and pick from the possible matches, or **Scan a card** with your phone's camera — the app reads the name and collector number (on-device text recognition) and lists the likely matches. Sealed is added by search.
- **Cost:** price paid is optional. A card with no price counts as pulled ($0). Sealed with no price stays out of the profit total until you add what you paid.
- **Graded:** pick the grade; value uses the PSA 10 price when known, or a graded value you enter.
- **Catalog:** the daily sync writes `data/catalog/en.json` (every English Pokémon product, rebuilt daily) and `data/catalog/ja.json` (Japanese, rebuilt weekly).
- **Daily value history:** add the same token as the `COLLECTION_TOKEN` secret on this repo (and a `COLLECTION_REPO` variable if your private repo has another name). Each sync then appends your items' prices to `price_history.json` in the private repo. Action logs only print counts.
- **Raw condition:** raw cards carry a condition (NM, LP, MP, HP, Damaged). TCGplayer's data is near-mint only, so lower conditions are valued at 85%, 70%, 50% and 30% of NM (`config.json` → `collection.conditionMultipliers`).
- **Graded prices, automatically:** the **Collection graded prices** workflow runs daily (with `SCRYDEX_API_KEY`, `SCRYDEX_TEAM_ID` and `COLLECTION_TOKEN`). It finds each graded card in your collection (PSA, BGS, CGC or TAG, any grade) on Scrydex and saves the median of that grade's recent eBay sales (last 90 days, or the latest 3 in 200 days for rarely sold grades) to `graded_prices.json` in your private repo. About 1 Scrydex credit per graded card a day, plus a one-time search per new card. A graded value you type in still overrides it.

## eBay sold prices for sealed

The **Sealed sold prices** workflow runs daily (`scripts/sealed_solds.py`, secret `POKEINVEST_API_KEY`). It reads dated sales from [PokeInvest](https://www.pokeinvest.io) and saves counts and middle prices to `data/sealed_solds.json`, never single sales. The app shows "eBay sold" beside the market price with the difference; fewer than 3 sales shows no price. No call uses it. Up to 150 calls a day: products that are a call or in review every 2 days, the rest about every 2 weeks.

Each sealed product also has **Buy it on eBay**: links to auctions (ending soonest) and Buy It Now, capped at the buy-under price, and a max-bid helper that takes off shipping and sales tax. When the search would also find another version of the product (International Version, Retail, 1-tab), the panel says which version its prices are for. They are plain links you open yourself. The app and its jobs never read eBay, because eBay's user agreement bars bots without its permission.

### Last eBay solds, on everything

Cards, trainers, sealed products and anything on the Scan list show their five newest eBay sales, raw or by grade, each linked to its listing, plus links to all solds, auctions and Buy It Now on eBay. Search on the **Scan** tab also finds any card or sealed product by name. The sales come from PokeInvest with the key saved on that device, one call for each product and grade, and are not saved.

## Scan

The **Scan** tab is a full-screen camera. Hold a card or slab in the frame (or tap), and it joins a list with its prices and a running total. Nothing goes into your collection until you tap **Add to collection**.

- **Recognition:** with a [PokeInvest](https://www.pokeinvest.io/developers) key, the card is found from the picture, and a slab's grade is read off its label. The key is pasted in on your phone, kept in that browser and sent only to PokeInvest; it never goes in this repo. The photo is sent there too. Without a key, or when PokeInvest can't answer, the name and number are read on the phone.
- **Prices:** near mint is the TCGplayer market price. LP, MP and HP, and PSA, TAG and CGC grades, are PokeInvest's middle price of recent sales. A condition with too few sales, and Damaged, is estimated from `collection.conditionMultipliers` and marked "est.". A grade with no recent sales shows a dash.
- **Calls:** a new card uses 2 (find it, price it). The free key has 500 a month.

## Singles

The daily sync also tracks singles of the top-6 characters (`singles.framework.top6`: Charizard, Pikachu, Gengar, Umbreon, Mew, Mewtwo — your full chase list still drives sealed products) (about $20–$450, a little wider than the default $30–$300 budget so cards drifting past it keep their history). The **Singles** tab runs each card through a five-step framework — **the ceiling** (its highest sale; never pay within 25% of it), **distribution** (event promo, pack pull, stamp, box promo, mass giveaway, reprint), **top-6 character** (Charizard, Pikachu, Gengar, Umbreon, Mew, Mewtwo — 40% of the score), **Full Art / SIR**, and **graded data** (PSA 10 population judged against whether the PSA 10 price holds). A Buy needs 3 of 5 and must not fail the ceiling; a Strong buy needs all 5; price is the final filter. Settings: `config.json` → `singles.framework`. It also scores each card on an investor checklist — demand (Pokémon × card type), value against like-for-like cards, price position in its long-run range, momentum against the market and the Pokémon, supply and reprints, grading, and liquidity and costs — then applies hard rules so a guess never becomes a buy. The full rules are at the top of `assets/singles.js` and on the site's How it works page. Budget and sweet spot are in Settings and in `config.json` → `singles`.

PSA 10 prices and older raw history come from a one-time Scrydex import: **Actions → Import price history from Scrydex → mode `singles-dry-run`** (matches cards and saves today's PSA 10 and PSA 9 prices, ~40 credits), then **mode `singles`** (daily raw + PSA 10 history, roughly 25–35 credits per card). Scrydex history only reaches back about six months.

### Guards against mixing up printings

- **Commons and uncommons** get their own tier ("Common / uncommon"), so a reverse holo common is compared with other commons, never with the set's holo rares.
- **Same artwork elsewhere.** The art check also compares every tracked English card with every other English single of the same Pokémon, including promo groups the tracker doesn't follow (Burger King, McDonald's, deck exclusives, World Championship decks). Matches show on the card and in the Ask Claude prompt, and a card with an unresearched match in another product line is **Check first** until `reprint=` is recorded.
- **PSA prices are per printing.** The Scrydex import no longer borrows another printing's PSA 10 or PSA 9 (for example the non-holo's for a reverse holo). Re-run **mode `singles-dry-run`** once (~40 credits) to replace older mixed PSA prices; until a card's PSA data is backed by researched sales or a population of 5+ PSA 10s, it can fail the graded-data step but never pass it.
- **Thin listings.** When the cheapest listing is 1.5× the market price or more, the market price is treated as stale: liquidity drops and a buy becomes **Check first** until recent sold prices are recorded.

### Trainers

Full art trainer cards have their own **Trainers** tab, never scored with or against Pokémon. `scripts/trainers.py` runs at the end of each sync and writes `data/trainers.json`: prices and history only, no buy calls. The names it follows are in `config.json` → `trainers` (women, men, other); a new trainer isn't tracked until its name is added there. Promos, league and staff prints are left out. Mega Evolution trainers are tracked at any price, older ones only inside the singles price band.

### Japanese promos

The sync also reads TCGplayer's **Pokemon Japan** category, but only promo-type groups (SV-P, S-P, Pokémon Center, campaign, tournament, magazine and similar), and keeps singles of the top 6 in the same price band. They're tagged **JP**, filtered with the language menu on the Singles tab, and compared only with other Japanese cards. Step 2 of the framework sorts them into tournament/staff prizes, Japan-exclusive promos (Pokémon Center, campaigns, special boxes), magazine promos and mass giveaways (movie, convenience-store). Prices are what they sell for on TCGplayer in the US, not in Japan. Only **Japan-exclusive art** is shown: each sync compares every Japanese card's artwork with all English cards of the same Pokémon (`scripts/art_check.py`, image hashes cached in `data/art_hashes.json`) and hides the ones whose art was also printed in English. `data/art_matches.json` shows every Japanese card's closest English matches; override a wrong call with `python scripts/card_facts.py set ID jpexclusive=yes` (or `no`). `data/japan_groups.json` lists every Japanese group and whether it's included; tune `config.json` → `singles.japan.groupInclude` / `groupExclude`.

### Researched card facts

A price feed can't see where a card traded two years ago, what copies actually sell for, the PSA population, or whether the art was reprinted. Those go in `data/card_facts.json`:

```
python scripts/card_facts.py todo                  # cards worth researching next ("Check first" cards first)
python scripts/card_facts.py set 284266 ceiling=65.93@2026-06-20 dist=pack low=28.48@2025-12-26 high=65.93@2026-06-20 sold=38-55.25 \
    psa10=400-676 psa9=75 pop10=433 poptotal=8250 reprint=none hype="..." note="..." source=https://...
python scripts/card_facts.py show 284266
node scripts/singles_calls.js 284266               # the app's call for one card, with reasons
```

Theme deck and trainer kit reprints (TCGplayer's **Deck Exclusives**) get their own card type and distribution, are compared with their pack original instead of vintage holos, and skip setmates (that group mixes every product and era). Scrydex files them under the original set, so their PSA 10 prices aren't used until real sales are recorded (`psa10=LO-HI`); the same goes for any PSA 10 over 100× raw. The Scrydex import now only takes graded prices from the card's own printing.

A card with under a year of price history and no researched two-year low shows **Check first** instead of Buy: that's exactly the case where a run-up giving some back looks like a discount. Once its facts are recorded the call updates on its own. "Ask Claude" on a card ends its answer with the facts to record. Long-run lows/highs count for a year, reprint and population for 120 days, sold prices for 45 days.

## Three checks before a sealed buy

Today's desk lists a sealed product under **Buy now** only after three checks:

1. **Fresh prices, realistic target** — prices no more than 2 days old, and the buy-under is capped at 3% over the product's 30-day low (long averages lag a falling price). Once a product is past its print run and its price has **found a floor**, the buy-under comes from real sales instead of averages: the lower of the research check's max price and 3% over the 30-day low. A floor means 15+ daily prices and 4+ different prices in the last 30 days, a trend no worse than -3% over those 30 days, and, unless it's rising more than 3%, a high within 6% of the low. With no fresh check that has a max price, it stays In review: the 30-day low alone is never a buy. Checks from before 2026-12-29 keep the old rule.
2. **A floor** — no buy while it's down 5%+ in 30 days, 4%+ in 14 days, or made a new low in the last two weeks. Those show as **Still falling**, with the buy-under lowered to about 5% under the latest low.
3. **A research check** — every morning a scheduled Claude task takes up to 40 products the rules call a buy (`node scripts/sealed_calls.js --due`), looks up recent sold prices, listings and restock/reprint news, and records a verdict with `scripts/reviews.py` (buy / lower / wait / skip, a max price, a summary and sources) in `data/reviews.json`. A check counts for 7 days while the price stays within 7% of the price checked; the app's buy-under becomes the lower of its own and the check's max price. Products waiting for a check show as **In review**.

In messages to the owner, write "Buy under $X", never "Accumulate" (`accumulate` stays as the internal key).

**Singles get the same three checks**: the buy-under is capped at 3% over the card's 30-day low; no buy while it's down 5%+ in 30 days, 4%+ in 14 or making new lows (shown as **Still falling**); and no buy until a research check from the last 7 days agrees. The same morning task checks about 10 in-budget cards a day (`node scripts/singles_calls.js --due`): it records the card's long-run facts with `scripts/card_facts.py` (ceiling, 2-year low/high, recent solds, PSA 9/10 sales, population, reprints — what "Check first" asks for) and a verdict with `scripts/reviews.py set --single`. Cards outside the budget are never checked: they show **Outside your budget, not checked**, not In review.

## Sets (card values and sealed)

The **Sealed vs set value** tab compares what each set's sealed product costs with what its cards are worth, against the other sets of its era (`scripts/sealed_value.py`, run by the daily price sync, no extra requests or credits). It covers every Sun & Moon to Mega Evolution set, including ones without a chase Pokémon. Thresholds can be changed under a `sealedValue` block in `config.json`; the defaults are in the script.

The **Sets** tab (eras → sets → set page, with each set's sealed products alongside) prices every English set every day (`scripts/set_index.py`, workflow **Set values**, Scrydex raw near-mint, about 250–300 credits a day):

- **Top 10** — the set's ten most valuable cards today (the chase basket investors buy and sealed prices follow) — and **whole set**, every card at its main printing (1st Edition and Shadowless are left out as separate markets). Only copies found in packs count: tournament, staff, store and promo stamps and jumbos never do.
- **Changes over 7, 30, 90 and 180 days** compare the same cards' prices then. Until real daily history covers a period, those points are rebuilt from Scrydex's per-card price trends; a 1-year column fills in once the daily run has a year of history. Tick **“Also import daily history”** once when running the workflow to download each set's top-10 daily prices for as far back as Scrydex keeps (about six months, ~10,000 credits once).
- **Cards rising** — the share of the set's $1+ cards up over 90 days. A broad climb (most cards rising) is a whole-set re-rating like Platinum Arceus; a narrow one is a few chase cards spiking.
- **Calls** — Buy into (steady, broad climb in a set 2+ years old, not parabolic), Turning up (flat base starting to climb), Overheated (`setValues.buyMax90`% in 90 days or 25% in 30), Falling, Still printing (under a year old), Watch. Each set has an **Ask Claude** button for a second opinion with fresh news, and the tab has **Ask Claude for set picks**.

## Grading gaps

The **Grading gaps** tab lists cards whose raw copies are cheap but whose PSA 9 and PSA 10 copies sell for many times more — cards worth buying raw and grading. It covers the Pokémon in `config.json` → `gradingGaps.pokemon` (popular ones, not just the top 6).

- **Where the numbers come from:** Scrydex. Its card data stopped carrying graded prices, trends and PSA population in Dec 2026, so graded values come only from **actual eBay sales**. Weekly it catalogs every English printing of those Pokémon with a raw near-mint price between `rawMin` and `rawMax`; every day it checks the PSA sales (last 200 days) of a batch of those printings (`scanPerRun`, oldest sets first, each rechecked about monthly), and printings whose PSA 10 or PSA 9 sales clear `psa10Min` / `psa9Min` and `minMultiple` become candidates. Each candidate's full sales (raw, PSA 9, PSA 10, with dates and links) are downloaded daily. Ticking “Search for new candidates now” checks up to 2,000 printings in one run (~2,500 credits).
- **Freshness rules:** graded values are medians of real sales in the last 6 months (`salesWindowDays`; low-pop cards don't sell every month), never a price guide. A grade only counts in the math if it sold within `freshDays` (180); a card is **Verified** only if its PSA 9 or PSA 10 sold at least twice in that window, and the sales were downloaded in the last 3 days. Every number on the tab shows its date, and a banner appears if the daily download stops.
- **Break-even:** with no population data, each card shows how many submissions must come back a PSA 10 (or 9) for buying raw and grading to pay off — compare it with the card's gem rate on PSA's population report.
- **Per attempt** (only when population is known): raw price + grading fee + shipping, against PSA's gem rate (scaled down by `oddsHaircut`, because people only submit their best copies) × the sold prices after selling fees, and the raw price back for anything graded 8 or lower.
- **Cost:** needs the `SCRYDEX_API_KEY` and `SCRYDEX_TEAM_ID` secrets. About 60 credits a day plus ~200 for the weekly search, roughly 2,000–2,500 a month: a Scrydex Starter plan (5,000 credits) covers it. `maxCreditsPerRun` caps every run.
- **First run:** Actions → **Grading gaps** → Run workflow with “Search for new candidates now” ticked.

## Older price points from Scrydex (optional, one-time)

Scrydex's API doesn't offer price history for sealed products, but every sealed price it returns includes how much it changed over recent periods (7, 30, 90, 180 days…). `scripts/scrydex_import.py --trends` works back from today's price to rebuild one approximate past price per period, scaled to match TCGplayer, so trend-based calls work without waiting months. It never overwrites real TCGplayer days.

1. Repo **Settings → Secrets and variables → Actions**: add `SCRYDEX_API_KEY` and `SCRYDEX_TEAM_ID` (the team **ID** from the Scrydex dashboard, not the team name). GitHub encrypts secrets and never shows them in logs or on the site.
2. **Actions → Import price history from Scrydex (one-time) → Run workflow**, mode **dry-run** to check product matching (results in `data/scrydex_report.json`), then mode **trends** (about 30 credits).
3. Cancel the Scrydex plan and delete the two secrets afterwards if you don't need them.

## Using it

- **Picks** — what's under target today, what's worth buying if you find it cheaper, and what to hold off on. Watched items that hit their target appear first. "Today's research" lists what the latest daily check found, with anything new since your last visit marked.
- **All products** — sortable, filterable table of everything tracked.
- **Sets** — every chase set with its chase score, top chase cards and the best sealed call.
- **My vault** — log what you own and what you paid; star products to watch them. Stored in your browser; use Export backup to move it between devices.
- **Settings** — change the chase list and weights, retail reference prices, and risk profile. Changes apply instantly in your browser.
- **Ask Claude** — on any product (or the whole desk), builds a prompt with the numbers and opens Claude for a second opinion that can check current news like reprints and restocks.

## Tuning what's tracked

Edit `config.json` in the repo:

| Setting | What it does |
|---|---|
| `chasePokemon` | Which Pokémon make a set worth tracking, with weights 0–1. |
| `tracking.minChaseCardPrice` | A set is tracked if a card of a chase Pokémon sells for at least this. Default $25. |
| `tracking.minSealedPrice` | Ignore sealed items cheaper than this (loose packs mostly). |
| `tracking.alwaysIncludeGroupIds` / `excludeGroupIds` | Force a TCGplayer set in or out by its group id. |
| `retailReference` | US retail prices per format for the “× retail” math. Update when MSRPs change. |
| `retailOverrides` | Per-product retail, keyed by TCGplayer product id. |
| `formatScore` | How much each format is trusted as a long hold (0–10). |

To track Japanese sets too, change `categoryId` to `85` (or run a second copy of the repo).

## Running locally

```
python3 -m http.server 8000        # then open http://localhost:8000
python3 scripts/sync.py --force    # pull live prices (needs internet)
python3 scripts/make_demo.py       # regenerate the demo data
```

The scripts use only the Python standard library. The backfill also needs `7z` (`p7zip-full`).

## The method, briefly

Score = chase strength 30% + entry price vs target 25% + life-cycle phase 15% + momentum 15% + format 15%.

Buy-under targets depend on the set's age: near retail in the first two months, retail to retail +15% while still printing, just under the 90-day average during the out-of-print climb (12–24 months), and 5–7% under the 6-month average after that. Past the print run, a price that has been flat or rising slowly for 30 days uses recent sales instead (see Three checks). 30-day spikes over 25% are flagged Overheated; in-print slides over 10% a month are flagged Still falling. The full reasoning lives in `assets/engine.js` and on the site's How it works page.

## Caveats

- Prices are TCGplayer “market price”, which lags on thinly traded items and can be skewed by a single sale.
- It can't see reprint announcements or Pokémon Center restocks in the price data. A weekly scheduled Claude task searches that news and records each set's print status in `config.json` → `setOverrides` (see below). Use Ask Claude for anything newer.
- Not financial advice. Sealed product can and does fall in value.

Data: TCGplayer prices via [tcgcsv.com](https://tcgcsv.com) (please respect its usage guidelines — the scripts already sync once a day with a custom User-Agent and a delay between requests). Not affiliated with TCGplayer, Nintendo, or The Pokémon Company.

## Print status (weekly reprint check)

Whether a set is still being printed changes the call more than anything else: a set that's still reprinting stays in its print-run phase with a retail-based target, however old it is, and only a set that's out of print gets the out-of-print climb. The price data can't tell, so a scheduled Claude task runs every Monday morning:

1. `python scripts/print_status.py todo` lists every tracked set aged 9 months to 5 years with its status and last check date.
2. It searches recent reprint, restock and print-run news for each set.
3. It records each result with `python scripts/print_status.py set "<set>" <in_print|likely_out_of_print|out_of_print> "<evidence>"` (or `touch` when nothing changed), then commits and pushes.

`likely_out_of_print` is for inferred cases (no reprint news, rotated, old stock only) and earns part of the out-of-print bonus. A status unchecked for 30+ days goes stale: an out-of-print call stops counting and the product can't be a Strong buy; an in-print call stays in force, since that's the cautious direction.

## Updating the app code

After changing anything in `assets/`, bump the `?v=` value on the script and stylesheet links in `index.html` (any new value works, e.g. the date and time). Otherwise browsers can keep showing the old code, and the old buy calls, for about 10 minutes after GitHub Pages publishes.
