#!/usr/bin/env node
/* Run the app's sealed engine outside the browser.
 *   node scripts/sealed_calls.js --due      # products the rules call a buy that need a research check
 *   node scripts/sealed_calls.js --buys     # what the app lists as buys right now (after checks)
 *   node scripts/sealed_calls.js 12345      # one product, with reasons
 * Used by the daily research check (see scripts/reviews.py). */
const fs = require("fs"), path = require("path"), vm = require("vm");
const repo = path.resolve(__dirname, "..");
const J = (f, d) => { try { return JSON.parse(fs.readFileSync(path.join(repo, f), "utf8")); } catch { return d; } };
const ctx = { console, Date, Math, JSON, Intl }; ctx.window = ctx; vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(repo, "assets/engine.js"), "utf8"), ctx, { filename: "engine.js" });
const E = ctx.Engine || ctx.SealedEngine || ctx.E;
if (!E) { console.error("engine.js didn't expose its API"); process.exit(1); }
const config = J("config.json", {});
const reviews = J("data/reviews.json", { products: {} });
// Dated sales, eBay and TCGplayer apart: a starting point for the research check. No call reads them (#53).
const solds = J("data/sealed_solds.json", { products: {} });
const settings = {
  chasePokemon: config.chasePokemon, retailReference: config.retailReference, retailEras: config.retailEras || [], retailOverrides: config.retailOverrides,
  productOverrides: config.productOverrides, formatScore: config.formatScore, setOverrides: config.setOverrides || {},
  risk: "balanced", reviews: reviews.products || {},
};
const rows = E.analyse({ meta: J("data/meta.json", {}), history: J("data/history.json", { series: {} }), settings });
const BUY = ["strong_buy", "buy", "accumulate"];
// Due: no fresh check, or one that runs out before tomorrow's run (#17). The app drops a check once it is
// REVIEW_DAYS + 1 days old, so a check already REVIEW_DAYS old can't wait for the next daily run.
const ageDays = (r) => (Date.now() - Date.parse(r.review.reviewedAt)) / 86400000;
const expiring = (r) => !!r.review?.fresh && ageDays(r) >= E.REVIEW_DAYS;
const atRisk = (r) => expiring(r) && ["strong_buy", "buy", "accumulate"].includes(r.signal); // shown as a call today: check these first
const isDue = (r) => !r.review?.fresh || expiring(r) || r.signal === "review"; // a fresh check without a max price is still due (#37)
const slim = (r) => ({
  id: r.id, name: r.name, set: r.set?.name, type: r.type, url: r.url,
  price: r.price, lowestListing: r.low ?? null, retail: r.retail, release: r.release, printStatus: r.printStatus,
  rulesSay: r.ruleSignal, rulesTarget: r.ruleTarget, appShows: r.signal, target: r.target, score: r.score,
  ch7: r.stats?.ch7, ch14: r.stats?.ch14, ch30: r.stats?.ch30, ch90: r.stats?.ch90, ch365: r.stats?.ch365,
  low30: r.stats?.low30, low90: r.stats?.low90, high365: r.stats?.high365,
  sold: solds.products?.[r.id] || null,
  lastReview: r.review ? { verdict: r.review.verdict, maxPrice: r.review.maxPrice, reviewedAt: r.review.reviewedAt, fresh: r.review.fresh } : null,
});
const arg = process.argv[2];
let out;
if (arg === "--due") out = rows.filter((r) => BUY.includes(r.ruleSignal) && isDue(r))
  .sort((a, b) => atRisk(b) - atRisk(a) || E.SIGNALS[a.ruleSignal].rank - E.SIGNALS[b.ruleSignal].rank || b.score - a.score).map(slim);
else if (arg === "--buys") out = rows.filter((r) => BUY.includes(r.signal)).map(slim);
else if (arg) out = rows.filter((r) => String(r.id) === arg).map((r) => ({ ...slim(r), reasons: r.reasons }));
else out = rows.map(slim);
process.stdout.write(JSON.stringify(out, null, arg && !arg.startsWith("--") ? 1 : 0) + "\n");
