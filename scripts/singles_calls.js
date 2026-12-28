#!/usr/bin/env node
/* Run the app's singles engine outside the browser and print each card's call as JSON.
 *   node scripts/singles_calls.js            # all cards
 *   node scripts/singles_calls.js --due      # in-budget cards the price rules call a buy that need a research check
 *   node scripts/singles_calls.js --buys     # what the app lists as buys now (after every check)
 *   node scripts/singles_calls.js 284266     # one card, with reasons and checklist
 * Used by scripts/card_facts.py todo to find the cards worth researching. */
const fs = require("fs"), path = require("path"), vm = require("vm");
const repo = path.resolve(__dirname, "..");
const J = (f, d) => { try { return JSON.parse(fs.readFileSync(path.join(repo, f), "utf8")); } catch { return d; } };
const ctx = { console, Date, Math, JSON, Intl }; ctx.window = ctx; vm.createContext(ctx);
for (const f of ["assets/engine.js", "assets/singles.js"]) vm.runInContext(fs.readFileSync(path.join(repo, f), "utf8"), ctx, { filename: f });
const config = J("config.json", {});
const settings = { chasePokemon: config.chasePokemon, setOverrides: config.setOverrides || {}, risk: "balanced",
  singles: { budgetMin: 30, budgetMax: 300, sweetSpotMax: 100, ...(config.singles || {}) },
  reviews: { singles: J("data/reviews.json", {}).singles || {} } };
const singles = J("data/singles.json", null);
if (!singles) { console.error("No data/singles.json yet."); process.exit(1); }
const rows = ctx.Singles.analyse({ singles, history: J("data/singles_history.json", { series: {} }), meta: J("data/meta.json", {}),
  sealedHistory: J("data/history.json", { series: {} }), settings, facts: J("data/card_facts.json", { cards: {} }) });
const one = process.argv[2];
const BUY = ["strong_buy", "buy", "accumulate", "verify"];
// Due: no fresh check, or one that runs out before tomorrow's run (#17). The app drops a check once it is
// REVIEW_DAYS + 1 days old, so a check already REVIEW_DAYS old can't wait for the next daily run.
const ageDays = (r) => (Date.now() - Date.parse(r.review.reviewedAt)) / 86400000;
const expiring = (r) => !!r.review?.fresh && ageDays(r) >= ctx.Engine.REVIEW_DAYS;
const atRisk = (r) => expiring(r) && ["strong_buy", "buy", "accumulate"].includes(r.signal); // shown as a call today: check these first
const isDue = (r) => !r.review?.fresh || expiring(r);
const slim = (r) => ({ id: r.id, name: r.name, group: r.group || r.setName, number: r.number, tier: r.tierLabel, price: r.price, target: r.target,
  signal: r.signal, score: r.score, pillars: r.pillars, longKnown: r.longKnown, factsVerified: r.facts?.verified || null, missing: r.missing,
  rulesSay: r.ruleSignal, rulesTarget: r.ruleTarget, lowestListing: r.low ?? null, lang: r.lang, sub: r.sub,
  ch14: r.stats?.ch14, ch30: r.stats?.ch30, ch90: r.stats?.ch90, low30: r.stats?.low30, low90: r.stats?.low90, high365: r.stats?.high365,
  lastReview: r.review ? { verdict: r.review.verdict, maxPrice: r.review.maxPrice, reviewedAt: r.review.reviewedAt, fresh: r.review.fresh } : null,
  ...(one ? { targetWhy: r.targetWhy, reasons: r.reasons } : {}) });
const b = settings.singles;
const inBudget = (r) => r.price >= b.budgetMin && r.price <= b.budgetMax;
const out = one === "--due"
  ? rows.filter((r) => BUY.includes(r.ruleSignal) && isDue(r) && inBudget(r)).sort((x, y) => atRisk(y) - atRisk(x) || ctx.Engine.SIGNALS[x.ruleSignal].rank - ctx.Engine.SIGNALS[y.ruleSignal].rank || y.score - x.score).map(slim)
  : one === "--buys" ? rows.filter((r) => ["strong_buy", "buy", "accumulate"].includes(r.signal)).map(slim)
  : one ? rows.filter((r) => String(r.id) === one).map(slim) : rows.map(slim);
process.stdout.write(JSON.stringify(out, null, one && !one.startsWith("--") ? 1 : 0) + "\n");
