/* Sealed Vault — recommendation engine.
 *
 * Encodes the rules of thumb long-time sealed Pokémon investors use for 4+ year holds:
 *  1. Chase cards drive sealed demand. A set carried by Charizard / Umbreon / Pikachu-tier
 *     cards keeps getting opened (and so gets scarcer) long after print ends.
 *  2. Modern sets follow a life cycle: release hype -> print-run trough -> out-of-print climb
 *     -> established appreciation -> slower "vintage-modern" growth.
 *     The best entries are usually the late print-run trough and the out-of-print transition.
 *  3. Never chase a spike. 30-day jumps usually retrace; set a target and wait.
 *  4. Don't catch a falling knife in-print — wait for the slide to flatten unless at retail.
 *  5. When chase singles climb but sealed hasn't moved, sealed tends to catch up.
 *  6. Format matters: booster boxes / cases > Pokémon Center ETBs / UPCs > ETBs > bundles >
 *     blisters/packs/tins for long-term liquidity and growth.
 *
 * Data rules (added after the app called guesses "Strong buy"):
 *  A. A buy-under target is never derived from today's price. It comes from a verified retail
 *     price (early in a set's life) or from real price history. With neither, there is no call.
 *  B. Catch-all TCGplayer groups (Miscellaneous, promos, POP series…) are not sets. Their
 *     release date and "chase cards" mean nothing for a given product.
 *  C. Retail is only known for formats with one fixed MSRP, or when set per product in
 *     config.json → productOverrides. Everything else has no retail.
 *  D. Strong buy needs real history, a real release date and real chase cards.
 *  E. "Real history" means 30+ actual daily prices in the last 45 days, not a long span made of a
 *     few scattered snapshots.
 *  F. Print status is a fact to look up, not a function of age. Sets confirmed still printing
 *     (config.json → setOverrides) stay in the print-run phase; second-year sets nobody has confirmed
 *     out of print get no out-of-print bonus, no Strong buy, and no buy at all above 2× retail.
 *  G. A slow drift down is not a floor: no Strong buy while 30d and 90d are both falling.
 *  H. One-day blips are not prices: a point that jumps 25%+ away from both neighbours (which agree
 *     within 10%, no more than 4 days apart) is ignored (#10).
 *  I. A frozen price is not a floor: when TCGplayer's market price hasn't moved for FROZEN_DAYS days,
 *     nothing has sold, so there's no buy call on it (#4).
 *  J. MSRP depends on the era: older products use config.json → retailEras by release date (#5).
 *  K. Once a product is past its print run and its price has stopped falling for 30 days (floorFrom), the buy-under
 *     comes from real sales, not averages: the lower of the research check's max and 3% over the 30-day low.
 *     Without a fresh check that has a max price it stays In review: the 30-day low alone is never a buy (#37).
 *
 * Everything here is transparent heuristics, not financial advice.
 */
(function (global) {
  "use strict";

  const DAY = 86400000;
  const EPOCH = Date.UTC(2024, 0, 1);
  const MIN_HIST_DAYS = 45;
  // Real daily prices needed inside that window. A few scattered snapshots (a backfill or import
  // that only caught some dates) span many days but say nothing about the trend between them.
  const MIN_HIST_POINTS = 30;
  // Print status is re-checked weekly by a scheduled task (scripts/print_status.py). Past this age an
  // "out of print" call no longer earns its bonus; "in print" stays in force (the cautious direction).
  const PRINT_STALE_DAYS = 30;
  // A market price that hasn't changed for this many days means no sales: no buy call on it (#4).
  const FROZEN_DAYS = 10;
  // Checks made before this date had their max price held at or under the average-based target, so they can't
  // stand in for real sales: they keep the old rule (#16, #37). The last of them expires by 2027-01-05.
  const SOLD_MAX_SINCE = "2026-12-29";
  const MISSING_GRACE_NOTE = "up to 30 days"; // scripts/sync.py → config.json history.missingGraceDays

  const TYPE_LABEL = {
    booster_box: "Booster Box", case: "Sealed Case", display: "Display (multi-unit)", lot: "Bundle / lot",
    pc_etb: "Pokémon Center ETB", etb: "Elite Trainer Box", upc: "Ultra-Premium Collection", spc: "Super-Premium Collection",
    booster_bundle: "Booster Bundle", premium_collection: "Collection", build_battle: "Build & Battle",
    blister3: "3-Pack Blister", blister2: "2-Pack Blister", blister1: "Checklane / 1-Pack Blister", blister_other: "Blister",
    sleeved: "Sleeved Pack", pack: "Booster Pack", pack_other: "Mini / promo pack", tin: "Tin", mini_tin: "Mini Tin",
  };

  const PHASES = {
    hype:        { label: "Release hype",       lifecycle: 30, blurb: "Brand new — prices usually sag as print waves land." },
    trough:      { label: "Print-run trough",   lifecycle: 80, blurb: "Still printing; historically the cheapest window to buy." },
    transition:  { label: "Out-of-print climb", lifecycle: 90, blurb: "Supply is drying up — this is when sealed historically starts to climb." },
    established: { label: "Established",        lifecycle: 70, blurb: "Already appreciating; buy dips, not rips." },
    vintage:     { label: "Vintage-modern",     lifecycle: 55, blurb: "Mature; slower, steadier growth — only the strongest chase sets keep compounding." },
    unknown:     { label: "Release date unknown", lifecycle: 50, blurb: "This product's release date isn't known, so its life-cycle phase can't be judged." },
  };

  const REVIEW_DAYS = 7; // a research check counts for a week, while the price stays within 7% of the reviewed one
  const SIGNALS = {
    strong_buy: { label: "Strong buy", rank: 0, icon: "▲▲" },
    buy:        { label: "Buy",        rank: 1, icon: "▲" },
    verify:     { label: "Check first", rank: 1.5, icon: "◇" }, // singles: looks like a buy, but its long-run price isn't known yet
    review:     { label: "In review", rank: 1.6, icon: "◇" }, // sealed: passes the rules, waiting on the daily research check
    accumulate: { label: "Buy under", rank: 2, icon: "◆" }, // worth owning, but only at or under its target: callLabel() adds the price
    wait:       { label: "Wait",       rank: 3, icon: "■" },
    overheated: { label: "Overheated", rank: 4, icon: "!" },
    falling:    { label: "Still falling", rank: 4, icon: "▼" },
    unchecked:  { label: "Outside your budget, not checked", rank: 4.5, icon: "–" }, // singles: passes the price rules, but the research check only covers the budget
    pass:       { label: "Pass",       rank: 5, icon: "–" },
    no_call:    { label: "Not enough data", rank: 6, icon: "?" },
  };

  const CONFIDENCE = {
    high:   { label: "High confidence" },
    medium: { label: "Medium confidence" },
    low:    { label: "Low confidence" },
  };

  // Add-ons usually come out weeks to months after their set, so the set's release date isn't theirs (#14).
  // Without a date in config.json → productOverrides, their release counts as unknown.
  const ADDON_TYPES = new Set(["premium_collection", "upc", "spc", "tin", "mini_tin"]);

  // TCGplayer groups that are grab-bags of products from many years, not one set.
  const CATCHALL_RE = /miscellaneous|promo|pop series|mcdonald|burger king|prize pack|exclusives|jumbo|league|championship|trainer kit|my first battle|trading card game classic|calendar|best of|world collection|alternate art/i;

  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const lscale = (v, lo, hi) => (v <= 0 ? 0 : clamp((Math.log10(v) - Math.log10(lo)) / (Math.log10(hi) - Math.log10(lo)), 0, 1));
  const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const dayToDate = (d) => new Date(EPOCH + d * DAY);
  const dateToDay = (iso) => Math.round((Date.parse(iso + "T00:00:00Z") - EPOCH) / DAY);

  /** Finer format than the sync's classifier, from the product name. */
  function refineType(name, t) {
    const n = name || "";
    if (/\bcase\b/i.test(n)) return "case";
    if (/\bdisplay\b/i.test(n)) return "display";
    if (/costco|sam'?s club|\bbj'?s\b|\bset of \d+\b|\b\d+-pack\b(?!\s*blister)|\bbundle of\b|\band (?:tin|pok[eé] ?ball|booster bundle|\d+ bonus)/i.test(n)) return "lot";
    if (/\+|\bhalf booster box\b|hanger box/i.test(n)) return "lot";
    if (/mini[- ]pack(?!\s*blister)|fun pack|prize pack/i.test(n)) return "pack_other";
    if (/super[- ]premium collection/i.test(n)) return "spc";
    if (/ultra[- ]premium collection/i.test(n)) return "upc";
    if (/mini tin/i.test(n)) return "mini_tin";
    if (/\b(?:3|three)[- ]pack blister/i.test(n)) return "blister3";
    if (/\b(?:2|two)[- ]?(?:mini-)?pack blister|2 mini-pack blister/i.test(n)) return "blister2";
    if (/checklane|single[- ]pack blister|\b1[- ]pack blister/i.test(n)) return "blister1";
    if (t === "blister3") return "blister_other";
    return t;
  }

  /** What a case / display / lot contains, for its format score. */
  function innerType(name) {
    const n = (name || "").replace(/\b(case|display)\b/gi, "");
    for (const [t, re] of [["booster_box", /booster box/i], ["pc_etb", /pok[eé]mon center.*elite trainer box/i], ["etb", /elite trainer box/i],
      ["booster_bundle", /booster bundle/i], ["upc", /ultra[- ]premium/i], ["spc", /super[- ]premium/i], ["mini_tin", /mini tin/i], ["tin", /\btins?\b/i],
      ["sleeved", /sleeved/i], ["blister3", /blister/i]]) if (re.test(n)) return t;
    return null;
  }

  /** Mirror of scripts/common.py chase_score so the Settings chase list can rescore live. */
  function chaseScore(topSingles, chaseList) {
    const rx = chaseList.map((c) => ({ name: c.name, w: c.weight ?? 1, re: new RegExp(`\\b${escRe(c.name)}\\b`, "i") }));
    const iconic = [];
    for (const s of topSingles) {
      const hit = rx.find((r) => r.re.test(s.name));
      if (hit) iconic.push({ ...s, pokemon: hit.name, weight: hit.w });
    }
    const best = Math.max(0, ...iconic.map((c) => c.price * c.weight));
    const s1 = lscale(best, 15, 1200) * 60;
    const s2 = (Math.min(iconic.filter((c) => c.price >= 40).length, 4) / 4) * 20;
    const depth = topSingles.slice(0, 10).reduce((a, s) => a + s.price, 0);
    const s3 = lscale(depth, 80, 3000) * 20;
    const score = Math.round((s1 + s2 + s3) * 10) / 10;
    const tier = score >= 70 ? "Elite" : score >= 50 ? "Strong" : score >= 30 ? "Moderate" : "Weak";
    return { score, tier, iconic, depth };
  }

  /* ----------------------------------------------------------- stats ---- */
  /** Drop one-day blips (#10): a point 25%+ below or 33%+ above the day before, while the day after is
   *  back within 10% of the day before, both neighbours no more than 4 days away. The last point is kept. */
  function dropBlips(pts) {
    if (pts.length < 3) return { pts, dropped: 0 };
    const keep = [pts[0]];
    let dropped = 0;
    for (let i = 1; i < pts.length - 1; i++) {
      const [d0, a] = pts[i - 1], [d, p] = pts[i], [d1, b] = pts[i + 1];
      const close = d - d0 <= 4 && d1 - d <= 4 && a > 0 && Math.abs(b / a - 1) <= 0.1;
      if (close && (p < a * 0.75 || p > a * 1.33)) { dropped++; continue; }
      keep.push(pts[i]);
    }
    keep.push(pts[pts.length - 1]);
    return { pts: keep, dropped };
  }

  /** Has the price found a floor? Daily prices of the last 30 days: 15+ points, 4+ different prices, a straight-line
   *  slope of -3% per 30 days or better, and, unless it's rising more than 3%, a high no more than 6% over the low. */
  function floorFrom(pts, end) {
    const w = pts.filter(([d]) => d >= end - 30);
    if (w.length < 15 || new Set(w.map(([, p]) => p)).size < 4) return { found: false, why: "data" };
    const mx = w.reduce((a, [d]) => a + d, 0) / w.length, my = w.reduce((a, [, p]) => a + p, 0) / w.length;
    const slope = (w.reduce((a, [d, p]) => a + (d - mx) * (p - my), 0) / w.reduce((a, [d]) => a + (d - mx) ** 2, 0)) * 30 / my * 100;
    const ps = w.map(([, p]) => p), range = (Math.max(...ps) / Math.min(...ps) - 1) * 100;
    if (slope < -3) return { found: false, why: "falling", slope, range };
    if (slope <= 3 && range > 6) return { found: false, why: "swinging", slope, range };
    return { found: true, why: slope > 3 ? "rising" : "flat", slope, range };
  }

  function seriesStats(series, lastDay) {
    if (!series || !series.length) return { n: 0, spanDays: 0 };
    const cleaned = dropBlips(series.slice().sort((a, b) => a[0] - b[0]));
    const pts = cleaned.pts;
    const end = lastDay ?? pts[pts.length - 1][0];
    const valueAt = (day, ahead = 0) => {
      // last point at or before `day` (within 21 days); failing that, the first point up to `ahead` days after it
      let v = null;
      for (const [d, p] of pts) { if (d <= day) v = d >= day - 21 ? p : null; else break; }
      // (only across a gap in the history: a product whose prices start after `day` can't show that change yet)
      if (v == null && ahead > 0 && pts[0][0] < day) { const nx = pts.find(([d]) => d > day && d <= day + ahead); if (nx) v = nx[1]; }
      return v;
    };
    const cur = pts[pts.length - 1][1];
    // Look up to a quarter of the window (max 21 days) past the start date when no earlier point exists, so a
    // gap in the history (sparse snapshots before mid-October) doesn't switch the 90-day checks off (#9).
    const ch = (days) => { const v = valueAt(end - days, Math.min(21, Math.floor(days / 4))); return v ? (cur / v - 1) * 100 : null; };
    // How long the price has sat at exactly today's value: TCGplayer's market price only moves on a sale (#4).
    let flatFrom = pts[pts.length - 1][0];
    for (let i = pts.length - 2; i >= 0 && pts[i][1] === cur; i--) flatFrom = pts[i][0];
    const win = (days) => pts.filter(([d]) => d >= end - days).map(([, p]) => p);
    const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
    const w90 = win(90), w180 = win(180), w365 = win(365);
    return {
      n: pts.length, spanDays: end - pts[0][0], staleDays: end - pts[pts.length - 1][0], cur,
      flatDays: pts[pts.length - 1][0] - flatFrom, blips: cleaned.dropped,
      recentN: pts.filter(([d]) => d > end - MIN_HIST_DAYS).length,
      ch7: ch(7), ch14: ch(14), ch30: ch(30), ch90: ch(90), ch365: ch(365),
      low14: win(14).length ? Math.min(...win(14)) : null,
      // The low of the month before the last two weeks: a fresh low below it means no floor yet.
      lowPrior: (() => { const a = pts.filter(([d]) => d > end - 45 && d <= end - 14).map(([, p]) => p); return a.length ? Math.min(...a) : null; })(),
      ma30: mean(win(30)),
      floor: floorFrom(pts, end),
      low30: w90.length ? Math.min(...win(30)) : null,
      low90: w90.length ? Math.min(...w90) : null,
      low180: w180.length ? Math.min(...w180) : null,
      high365: w365.length ? Math.max(...w365) : null,
      ma90: mean(w90), ma180: mean(w180),
      allLow: Math.min(...pts.map((p) => p[1])), allHigh: Math.max(...pts.map((p) => p[1])),
    };
  }

  function phaseFor(ageMonths) {
    if (ageMonths == null) return "unknown";
    if (ageMonths < 2) return "hype";
    if (ageMonths < 12) return "trough";
    if (ageMonths < 24) return "transition";
    if (ageMonths < 48) return "established";
    return "vintage";
  }

  /** Real daily prices the app has: the most any product has inside the last MIN_HIST_DAYS days.
   *  (Not the span: a few old snapshots would make a week of syncing look like months.) */
  function historyDays(meta, history) {
    let best = 0;
    for (const p of meta.products) {
      const s = history.series[String(p.id)];
      if (s && s.length) best = Math.max(best, seriesStats(s, history.lastDay).recentN);
    }
    return best;
  }

  const fmt$ = (v) => (v == null ? "—" : "$" + (v >= 1000 ? Math.round(v).toLocaleString() : v.toFixed(2)));
  const fmtPct = (v) => { if (v == null) return "—"; const r = Math.round(v); return r === 0 ? "0%" : (r > 0 ? "+" : "") + r + "%"; };

  /** A buy-under price for a label: whole dollars from $20, cents below, always rounded down. */
  const fmtUnder = (v) => (v >= 20 ? "$" + Math.floor(v + 1e-6).toLocaleString() : "$" + (Math.floor(v * 100 + 1e-6) / 100).toFixed(2));
  /** The label for one item's call: "accumulate" reads "Buy under $430", with that item's own target. */
  const callLabel = (signal, target) => (signal === "accumulate" && target != null ? `Buy under ${fmtUnder(target)}` : SIGNALS[signal].label);

  /* ---------------------------------------------------------- engine ---- */
  /**
   * @param ctx {meta, history, settings:{chasePokemon, retailReference, retailOverrides, productOverrides, formatScore, risk}}
   * @returns array of analysed products
   */
  function analyse(ctx) {
    const { meta, history, settings } = ctx;
    const lastDay = history.lastDay ?? dateToDay(meta.priceDate);
    const nowMs = Date.parse(meta.priceDate + "T00:00:00Z");
    const ageOf = (iso) => (iso ? (nowMs - Date.parse(iso + "T00:00:00Z")) / DAY / 30.44 : null);
    const riskMult = { conservative: 0.95, balanced: 1, aggressive: 1.05 }[settings.risk || "balanced"];
    const overrides = settings.productOverrides || {};
    const setOv = settings.setOverrides || {};

    const sets = {};
    for (const s of meta.sets) {
      const catchall = CATCHALL_RE.test(s.name);
      // tcgcsv stamps some old catch-all groups with today's date; a release "today" is not a release.
      const release = catchall || !s.release || s.release === meta.priceDate ? null : s.release;
      const cs = chaseScore(s.topSingles, settings.chasePokemon);
      const idx = seriesStats(history.series["set:" + s.id], lastDay);
      const ageMonths = ageOf(release);
      sets[s.id] = { ...s, kind: catchall ? "catchall" : "expansion", release, chase: cs, singlesStats: idx, ageMonths, phase: phaseFor(ageMonths) };
    }
    // Real expansions, longest name first, for linking catch-all products ("Costco Evolving Skies ETB…") to a set.
    const linkable = Object.values(sets).filter((s) => s.kind === "expansion")
      .map((s) => ({ s, key: s.name.replace(/^[A-Z0-9]+:\s*/i, "").replace(/^(?:SV|SWSH|ME|SM|XY)\s*-\s*/i, "").trim() }))
      .filter((x) => x.key.length >= 5).sort((a, b) => b.key.length - a.key.length)
      .map((x) => ({ ...x, re: new RegExp(`\\b${escRe(x.key)}\\b`, "i") }));
    const chaseRx = settings.chasePokemon.map((c) => ({ name: c.name, w: c.weight ?? 1, re: new RegExp(`\\b${escRe(c.name)}\\b`, "i") }));

    const out = [];
    for (const p of meta.products) {
      const set = sets[p.groupId];
      if (!set) continue;
      const ov = overrides[p.id] || overrides[String(p.id)] || {};
      const type = refineType(p.name, p.type);
      const price = p.price;
      const st = seriesStats(history.series[String(p.id)], lastDay);
      // Enough history = 30+ real daily prices in the last 45 days, still updating, with a recent 90-day window.
      // Counting points, not the span, so a handful of scattered snapshots can't pass for months of data.
      const enoughHist = st.recentN >= MIN_HIST_POINTS && st.spanDays >= MIN_HIST_DAYS && st.staleDays <= 21 && st.ma90 != null && st.low90 != null;

      /* --- retail: per product, else a fixed-MSRP format default (never for catch-all multi-era groups' odd formats) */
      let retail = null, retailSrc = "none", retailEra = null;
      if (ov.retail != null) { retail = ov.retail; retailSrc = "product"; }
      else if (settings.retailOverrides?.[p.id] != null) { retail = settings.retailOverrides[p.id]; retailSrc = "product"; }
      else {
        // Standard MSRP for the format, from the price table of the product's era (#5). retailReference is the
        // current era (and holds the owner's edits); retailEras covers older products by release date.
        // (An add-on's own date may be unknown, but its set's date is close enough to pick the era.)
        const rel = ov.release || set.release || null;
        const era = rel ? (settings.retailEras || []).find((e) => rel >= e.from && (!e.until || rel < e.until)) : null;
        const table = era ? era.prices || {} : settings.retailReference || {};
        if (table[type] != null) { retail = table[type]; retailSrc = "format"; retailEra = era ? era.label : null; }
      }
      const mult = retail ? price / retail : null;

      /* --- release & phase: from the product override, else the set (only if it's a real set, and never for add-ons) */
      const release = ov.release || (ADDON_TYPES.has(type) ? null : set.release) || null;
      const ageMonths = ageOf(release);
      // Print status comes from config.json → setOverrides (by set name or id), never from age alone.
      // A set confirmed still printing stays in the print-run phase however old it is; a second-year set
      // nobody has confirmed out of print can't claim the "out-of-print climb".
      const so = setOv[set.name] || setOv[set.id] || setOv[String(set.id)] || {};
      // "in_print" | "out_of_print" (confirmed, e.g. its era has ended) | "likely_out_of_print" (inferred: no reprint
      // news, rotated, old stock only — TPCi never announces when printing stops) | null (not looked up)
      const printStatus = ov.printStatus || so.printStatus || null;
      const printNote = ov.note && ov.printStatus ? ov.note : so.note || null;
      const printChecked = ov.verified || so.verified || null;
      const printAge = printChecked ? Math.round((nowMs - Date.parse(printChecked + "T00:00:00Z")) / DAY) : null;
      const printStale = printStatus != null && (printAge == null || printAge > PRINT_STALE_DAYS);
      const oop = !printStale && (printStatus === "out_of_print" || printStatus === "likely_out_of_print");
      let phase = phaseFor(ageMonths);
      // An add-on with no date of its own in a set still printing is treated as in its print run too: "unknown" would
      // swap its retail-tied target for a 6-month average, several times retail for the Prismatic mini tins.
      if (printStatus === "in_print" && ["transition", "established", "unknown"].includes(phase)) phase = "trough";
      const printUnverified = phase === "transition" && !oop;

      /* --- chase: the set's cards, a set named in the product, or only the Pokémon on the box */
      let chaseInfo, chaseSrc;
      if (set.kind === "expansion") { chaseInfo = set.chase; chaseSrc = "set"; }
      else {
        const link = linkable.find((x) => x.re.test(p.name));
        if (link) { chaseInfo = { ...link.s.chase, linkedSet: link.s.name }; chaseSrc = "linked"; }
        else {
          const hit = chaseRx.find((r) => r.re.test(p.name));
          chaseInfo = hit ? { score: Math.round(40 * hit.w), tier: "Name only", iconic: [], pokemon: hit.name } : { score: 0, tier: "None", iconic: [] };
          chaseSrc = hit ? "name" : "none";
        }
      }
      const chase = chaseInfo.score;
      const c01 = chase / 100;

      /* --- target buy price: from retail or from history, never from today's price ---------- */
      let target = null, targetWhy;
      const early = phase === "hype" || phase === "trough";
      if (early && retail) {
        if (phase === "hype") {
          target = Math.min(retail * (1 + 0.1 * c01), enoughHist && st.low30 != null ? st.low30 : Infinity);
          targetWhy = "near retail — let the release premium bleed out";
        } else {
          const r = retail * (1 + 0.15 * c01);
          target = enoughHist && st.low90 != null ? Math.min(Math.max(st.low90 * 1.05, retail * 0.9), r) : r;
          targetWhy = "retail-ish while it's still printing";
        }
      } else if (enoughHist) {
        if (phase === "hype" || phase === "trough") { target = st.low90; targetWhy = "its 90-day low — no retail price on file, so only buy it at its cheapest"; }
        else if (phase === "transition") { target = Math.min(st.ma90 * 0.97, st.low90 * 1.08); targetWhy = "just under the 90-day average — buy the dips while supply dries up"; }
        else if (phase === "established") { target = (st.ma180 ?? st.ma90) * 0.93; targetWhy = "~7% under the 6-month average"; }
        else if (phase === "vintage") { target = (st.ma180 ?? st.ma90) * 0.95; targetWhy = "~5% under the 6-month average"; }
        else { target = (st.ma180 ?? st.ma90) * 0.93; targetWhy = "~7% under the 6-month average (release date unknown)"; }
      } else {
        targetWhy = early
          ? `no retail price on file and only ${st.n} day${st.n === 1 ? "" : "s"} of price history`
          : `needs ${MIN_HIST_POINTS} daily prices in the last ${MIN_HIST_DAYS} days (has ${st.recentN})`;
      }
      // The daily research review (recent sold prices, restock and reprint news), data/reviews.json. Used as the third check below.
      const rev = (settings.reviews || {})[String(p.id)];
      const revAge = rev?.reviewedAt ? Math.floor((Date.now() - Date.parse(rev.reviewedAt)) / DAY) : null;
      const revFresh = rev && revAge != null && revAge <= REVIEW_DAYS && (!rev.priceAtReview || Math.abs(price / rev.priceAtReview - 1) <= 0.07);
      // Rule K: past the print run with a floor found, start from the 30-day low instead of the averages.
      const canFloor = enoughHist && !early && printStatus !== "in_print";
      const byFloor = canFloor && st.floor.found && !(revFresh && rev.reviewedAt.slice(0, 10) < SOLD_MAX_SINCE);
      const formula = { target: target != null ? Math.min(Math.round(target * riskMult * 100) / 100, st.low30 != null ? Math.round(st.low30 * 1.03 * 100) / 100 : Infinity) : null, why: targetWhy };
      if (byFloor) { target = st.low30 * 1.03; targetWhy = "3% over its 30-day low"; }
      if (target != null) target = Math.round(target * riskMult * 100) / 100;
      // Second check: never pay more than 3% over where it actually traded this month. Long averages lag a
      // falling price, so a target from them alone can sit above today's market on the way down.
      let capped = false;
      if (target != null && enoughHist && st.low30 != null && target > st.low30 * 1.03) {
        target = Math.round(st.low30 * 1.03 * 100) / 100;
        capped = !byFloor;
      }

      /* --- component scores (0-100) ---------------------------------------- */
      let value = null;
      if (target != null) {
        value = clamp(100 - ((price / target - 0.95) / 0.4) * 100, 0, 100);
        if (phase === "hype" && mult && mult > 1.4) value = Math.min(value, 20);
      }
      // The out-of-print bonus is only earned once print status is confirmed.
      // An inferred end of printing earns part of it.
      const lifecycle = printUnverified ? 70 : phase === "transition" && printStatus === "likely_out_of_print" ? 80 : PHASES[phase].lifecycle;
      const fmtType = type === "case" || type === "display" || type === "lot" ? innerType(p.name) : type;
      let format = (settings.formatScore?.[fmtType] ?? 5) * 10;
      if (type === "lot") format = Math.max(0, format - 10);

      let momentum = 50;
      const flags = [];
      const ch30 = st.ch30, ch90 = st.ch90, ch365 = st.ch365;
      const idx90 = chaseSrc === "set" ? set.singlesStats.ch90 : null;
      if (ch30 != null) {
        if (ch30 > 25) { momentum = 15; flags.push("spike"); }
        else if (ch30 > 15) momentum = 35;
        else if (ch30 < -10 && early) {
          if (retail && price <= retail * 1.05) momentum = 60; else { momentum = 30; flags.push("falling"); }
        } else if (ch90 != null && ch90 < -15 && ch30 < -5) { momentum = 25; flags.push("falling"); }
        else if (ch90 != null && ch90 < -8 && Math.abs(ch30) < 4) { momentum = 80; flags.push("bottoming"); }
        else if (ch365 != null && ch365 > 15 && ch30 < -5) { momentum = 85; flags.push("dip_in_uptrend"); }
        else if (ch90 != null && ch90 >= 5 && ch90 <= 25 && ch30 > -5 && ch30 < 10) { momentum = 70; flags.push("steady_up"); }
        // A slow drift down (too gentle for "falling") is still not a floor.
        else if (ch90 != null && ch30 < -1 && ch90 <= -5) { momentum = 40; flags.push("slow_slide"); }
      }
      if (idx90 != null && ch90 != null) {
        if (idx90 > 15 && ch90 < 5) { momentum = Math.min(100, momentum + 15); flags.push("divergence"); }
        if (idx90 < -20) { momentum = Math.max(0, momentum - 15); flags.push("chase_falling"); }
      }

      const score = value != null
        ? Math.round(0.3 * chase + 0.25 * value + 0.15 * lifecycle + 0.15 * momentum + 0.15 * format)
        : Math.round((0.3 * chase + 0.15 * lifecycle + 0.15 * momentum + 0.15 * format) / 0.75);
      const quality = Math.round((0.3 * chase + 0.15 * lifecycle + 0.15 * format) / 0.6);

      /* --- data checks & confidence ---------------------------------------- */
      const checks = [
        { k: "history", ok: enoughHist, label: enoughHist ? `${st.recentN} daily prices in the last ${MIN_HIST_DAYS} days` : `Only ${st.recentN} daily price${st.recentN === 1 ? "" : "s"} in the last ${MIN_HIST_DAYS} days (needs ${MIN_HIST_POINTS})${st.n > st.recentN ? `, plus ${st.n - st.recentN} older snapshot${st.n - st.recentN === 1 ? "" : "s"}` : ""}` },
        { k: "print", ok: !printUnverified && !printStale, label: printStatus ? `${{ in_print: "Still being printed", out_of_print: "Out of print", likely_out_of_print: "Likely out of print (inferred)" }[printStatus]} (${printChecked ? "checked " + printChecked : "no check date"}${printStale ? ` — stale, over ${PRINT_STALE_DAYS} days old; re-check for reprints` : ""})` : printUnverified ? "Print status unverified — it may still be reprinting" : "Print status not needed at this age" },
        { k: "release", ok: release != null, label: release ? `Release date ${release}${ov.release ? " (set for this product)" : ""}` : `Release date unknown${ADDON_TYPES.has(type) && set.release ? ` (add-on: the set's date, ${set.release}, isn't used)` : ""}` },
        { k: "retail", ok: retailSrc !== "none", label: retailSrc === "product" ? `Retail ${fmt$(retail)} (set for this product)` : retailSrc === "format" ? `Retail ${fmt$(retail)} (standard ${TYPE_LABEL[type] || type} MSRP${retailEra ? `, ${retailEra}` : ""})` : "No retail price on file" },
        { k: "chase", ok: chaseSrc === "set", label: chaseSrc === "set" ? `Chase cards from ${set.name}` : chaseSrc === "linked" ? `Chase cards borrowed from ${chaseInfo.linkedSet} (named in the product)` : chaseSrc === "name" ? `No set chase cards — scored only on ${chaseInfo.pokemon} being on the box` : "Can't tie this product to any chase cards" },
      ];
      const misses = checks.filter((c) => !c.ok).map((c) => c.k);
      const confidence = !enoughHist ? "low" : misses.length === 0 && st.spanDays > 365 && st.n > 40 ? "high" : misses.length <= 1 ? "medium" : "low";

      /* --- signal ------------------------------------------------------------ */
      let signal;
      if (target == null) signal = chaseSrc === "set" && (quality < 40 || chase < 30) ? "pass" : "no_call";
      else if (quality < 40 || chase < 30) signal = chaseSrc === "set" || chaseSrc === "linked" ? "pass" : "no_call";
      else if (flags.includes("spike") && price > target) signal = "overheated";
      else if (flags.includes("falling")) signal = "falling";
      else if (price <= target && score >= 68) signal = "strong_buy";
      else if (price <= target * 1.05 && score >= 55) signal = "buy";
      else if (price <= target * 1.12 && quality >= 60 && chase >= 50) signal = "accumulate";
      else signal = "wait";

      // Strong buy only on real data: history, release date, the set's own chase cards.
      const downgraded = [];
      if (signal === "strong_buy" && (confidence === "low" || misses.length)) { signal = "buy"; downgraded.push("Capped at Buy until the data checks below pass."); }
      // A low-confidence Buy is only allowed when it's anchored to a known retail price.
      if ((signal === "buy" || signal === "accumulate") && confidence === "low" && !(early && retail)) { signal = "wait"; downgraded.push("Not a buy on this little data."); }
      // Still drifting down: no Strong buy until it flattens.
      if (signal === "strong_buy" && flags.includes("slow_slide")) { signal = "buy"; downgraded.push("Capped at Buy while the price is still drifting down."); }
      // Paying a big multiple of retail is only a buy once supply is confirmed to have stopped.
      if (["strong_buy", "buy", "accumulate"].includes(signal) && printUnverified && mult != null && mult > 2) {
        signal = "wait";
        downgraded.push(`At ${mult.toFixed(1)}× retail with print status unverified — not a buy until it's confirmed out of print (add it under setOverrides in config.json).`);
      }

      /* --- double and triple checks before anything is called a buy -------------- */
      const BUYISH = ["strong_buy", "buy", "accumulate"];
      // Floor: no buy while it's still making new lows or down 5%+ this month / 4%+ in two weeks.
      const newLow = st.low14 != null && st.lowPrior != null && st.low14 < st.lowPrior * 0.98;
      const sliding = (ch30 != null && ch30 <= -5) || (st.ch14 != null && st.ch14 <= -4) || newLow;
      if (BUYISH.includes(signal) && sliding && enoughHist) {
        signal = "falling";
        if (st.low14 != null) target = Math.min(target, Math.round(st.low14 * 0.95 * 100) / 100);
        downgraded.push(`Still finding a floor (${fmtPct(ch30)} in 30 days, ${fmtPct(st.ch14)} in 14${newLow ? ", with a new low in the last two weeks" : ""}). Buy-under lowered to ${fmt$(target)}, about 5% under its latest low. It becomes a buy once the price holds for two weeks without a new low.`);
      }
      // Frozen price (#4): no sales for FROZEN_DAYS days means today's "market price" is an old sale, not a floor.
      const frozen = st.flatDays != null && st.flatDays >= FROZEN_DAYS;
      if (BUYISH.includes(signal) && frozen) {
        signal = "wait";
        downgraded.push(`No recent sales — TCGplayer's market price has been stuck at ${fmt$(price)} for ${st.flatDays} days, so it isn't a real current price. No buy call until it trades again.`);
      }
      // Freshness: today's prices, and this product priced in the last two days.
      const priceAgeDays = Math.floor((Date.now() - nowMs) / DAY);
      if (BUYISH.includes(signal) && (priceAgeDays > 2 || st.staleDays > 2)) {
        signal = "wait";
        downgraded.push(priceAgeDays > 2 ? `Prices are ${priceAgeDays} days old — no buy calls until the daily sync runs again.` : `This product hasn't had a price for ${st.staleDays} days — no buy call on a stale price.`);
      }
      // Listings: the cheapest copy listed well under "market" means the market figure may be running high.
      const listedLow = p.low && p.low > 0 && p.low < price * 0.85 ? p.low : null;
      // In print with no retail on file (#15): its target is only a 90-day low, and supply is still landing, so there
      // is no paying over it. The 12% Accumulate band is for products with a retail price or out of print.
      const noBand = printStatus === "in_print" && !retail;
      const overNoBand = () => BUYISH.includes(signal) && noBand && target != null && price > target;
      const noBandNote = () => `Still in print with no retail price on file — only worth it at or under ${fmt$(target)}, not a little over.`;
      // Third check: the research review.
      const review = rev ? { ...rev, ageDays: revAge, fresh: !!revFresh } : null;
      // A "buy" capped under the price it was checked at is really "buy only up to that cap" (#16).
      const upTo = !!rev && !!rev.maxPrice && (rev.verdict === "lower" || (rev.verdict === "buy" && rev.priceAtReview > rev.maxPrice));
      const ruleSignal = signal, ruleTarget = target; // what the rules say before the research check
      if (BUYISH.includes(signal)) {
        if (!revFresh) {
          downgraded.push(rev ? `The last research check (${rev.reviewedAt.slice(0, 10)}) is ${revAge > REVIEW_DAYS ? "too old" : "from a different price"} — waiting on a fresh one before calling it a buy.` : "Passes the rules; waiting on the daily research check (recent sold prices, restock and reprint news) before it's listed as a buy.");
          signal = "review";
        } else if (rev.verdict === "skip" || rev.verdict === "wait") {
          signal = rev.verdict === "skip" ? "pass" : "wait";
          if (rev.maxPrice) target = Math.min(target, rev.maxPrice);
          downgraded.push(`Research check ${rev.reviewedAt.slice(0, 10)}: ${rev.verdict === "skip" ? "skip" : "wait"} — ${rev.summary}`);
        } else if (byFloor && !rev.maxPrice) {
          signal = "review";
          downgraded.push(`The last research check (${rev.reviewedAt.slice(0, 10)}) has no max price from recent sales — waiting on one before calling it a buy.`);
        } else {
          if (rev.maxPrice && rev.maxPrice < target) target = rev.maxPrice;
          // Over the buy-under: within 12% it's an Accumulate (the same band an accumulate call gets), beyond that Wait.
          // A Buy must never end up with a weaker label than an Accumulate at the same distance from target (#8).
          if (price > target * 1.12) { signal = "wait"; downgraded.push(`Research check ${rev.reviewedAt.slice(0, 10)} would pay at most ${fmt$(rev.maxPrice ?? target)} — wait for that price.`); }
          else if (overNoBand()) { signal = "wait"; downgraded.push(`Research check ${rev.reviewedAt.slice(0, 10)}: ${noBandNote()} ${rev.summary}`); }
          else if (price > target) {
            const was = signal;
            signal = "accumulate";
            downgraded.push(`Research check ${rev.reviewedAt.slice(0, 10)}: ${upTo ? `buy only up to ${fmt$(rev.maxPrice)}` : "agrees"}, but today's ${fmt$(price)} is ${fmtPct((price / target - 1) * 100)} over the ${fmt$(target)} buy-under${was !== "accumulate" ? " — only worth buying at or under that price" : ""}${p.low && p.low <= target ? `; a listing from ${fmt$(p.low)} is at or under it, but it is an unverified asking price: check the seller, photos and shipping` : ""}. ${rev.summary}`);
          }
          else {
            if (upTo && signal === "strong_buy") signal = "buy";
            downgraded.push(`Research check ${rev.reviewedAt.slice(0, 10)}: ${upTo ? `buy, but only up to ${fmt$(rev.maxPrice)}` : "agrees"} — ${rev.summary}`);
          }
        }
      }

      // The 30-day low alone never raises a buy-under: without a buy or lower check with a max from recent sales, it
      // only stands while In review.
      const soldMax = byFloor && revFresh && ["buy", "lower"].includes(rev.verdict) && rev.maxPrice ? rev.maxPrice : null;
      if (byFloor && !soldMax && signal !== "review" && formula.target != null && formula.target < target) { target = formula.target; targetWhy = formula.why; }
      if (soldMax && target === soldMax) targetWhy = "the most recent sales support";
      const moved = st.floor.why === "rising" ? "Rising slowly over the last 30 days" : "Flat for 30 days";
      const floorNote = !canFloor ? null
        : byFloor ? `${moved}. ${soldMax ? `Recent sales: up to ${fmt$(soldMax)}.` : revFresh ? "" : "Recent sales haven't been checked yet."}`.trim()
        : st.floor.why === "falling" ? "Still falling, no floor yet."
        : st.floor.why === "swinging" ? `No floor yet: its price moved ${Math.round(st.floor.range)}% between high and low this month.` : null;

      /* --- reasons, veteran voice -------------------------------------------- */
      const reasons = [];
      const topIconic = (chaseInfo.iconic || []).slice(0, 2).map((c) => `${c.name} (${fmt$(c.price)})`).join(" and ");
      if (chaseSrc === "set" || chaseSrc === "linked") {
        const via = chaseSrc === "linked" ? ` (from ${chaseInfo.linkedSet})` : "";
        if (chaseInfo.tier === "Elite" || chaseInfo.tier === "Strong")
          reasons.push(`${chaseInfo.tier} chase${via}: ${topIconic || "deep chase list"} — the kind of cards that keep people ripping this set for years.`);
        else if ((chaseInfo.iconic || []).length) reasons.push(`${chaseInfo.tier} chase${via}: ${topIconic}. Not enough to carry the set on its own.`);
        else reasons.push("No headline chase from your list — long-term demand will be weaker.");
        if (chase < 30) reasons.push("Chase score under 30 — not a set I'd park money in for 4+ years.");
      } else if (chaseSrc === "name") {
        reasons.push(`Filed in TCGplayer's “${set.name}” group, which isn't a set. The only chase signal is ${chaseInfo.pokemon} on the box — no chase cards are tied to it.`);
      } else {
        reasons.push(`Filed in TCGplayer's “${set.name}” group, which isn't a set, and the name doesn't point to one — there are no chase cards to judge it by.`);
      }
      if (phase === "unknown") reasons.push("Release date unknown — add it in config.json → productOverrides to get a life-cycle read.");
      else if (ageMonths == null) reasons.push(`Its own release date isn't on file, but ${ov.printStatus ? "it" : "its set"} is still being printed${printNote ? ` (${printNote})` : ""} — treated as in its print run, ${retail ? "so the target stays tied to retail" : "and with no retail price on file the target is its 90-day low"}. Add the date in config.json → productOverrides.`);
      else if (printStatus === "in_print" && phaseFor(ageMonths) !== phase) reasons.push(`${Math.max(0, ageMonths).toFixed(0)} months old but still being reprinted${printNote ? ` (${printNote})` : ""} — treated as in its print run, ${retail ? "so the target stays tied to retail" : "and with no retail price on file the target is its 90-day low"}.`);
      else if (printStatus === "in_print") reasons.push(`${PHASES[phase].label} (${Math.max(0, ageMonths).toFixed(0)} mo old) and reprints are actively landing${printNote ? ` (${printNote})` : ""} — expect supply to keep a lid on prices.`);
      else if (printUnverified) reasons.push(`Second year (${Math.max(0, ageMonths).toFixed(0)} mo old): sealed usually starts climbing once printing stops, but nothing confirms printing has stopped for this set. Reprints in year two are common.`);
      else reasons.push(`${PHASES[phase].label} (${Math.max(0, ageMonths).toFixed(0)} mo old): ${PHASES[phase].blurb}${oop ? ` ${printStatus === "out_of_print" ? "Confirmed out of print" : "Likely out of print"}${printNote ? ` (${printNote})` : ""}.` : ""}`);
      if (target == null) reasons.push(`No buy-under price yet: ${targetWhy}.`);
      if (mult != null) {
        const m = mult.toFixed(2) + "× retail";
        if (mult <= 1.05 && chaseSrc === "set") reasons.push(`At ${m} — buying near retail on a chase set is the cleanest long-term entry there is.`);
        else if (phase === "hype" && mult > 1.3) reasons.push(`At ${m} on a brand-new product — you're paying the release premium.`);
        else reasons.push(`Trading at ${m}${retailSrc === "format" ? " (standard MSRP for this format)" : ""}.`);
      } else if (type === "case" || type === "display" || type === "lot") reasons.push("Multi-unit product — there's no single retail price to compare against.");
      if (flags.includes("spike")) reasons.push(`Up ${fmtPct(ch30)} in 30 days. Spikes like this usually retrace — set an alert at ${fmt$(target)} and be patient.`);
      const down = (v) => `${Math.abs(Math.round(v))}%`;
      if (flags.includes("falling")) reasons.push(early
        ? `Down ${down(ch30)} in 30 days${ch90 != null && ch90 < -15 ? ` and ${down(ch90)} over 90` : ""} while still in print — let it flatten before buying.`
        : `Down ${down(ch90)} over 90 days and still sliding (${fmtPct(ch30)} this month) — don't catch a falling knife; wait for it to flatten.`);
      if (flags.includes("slow_slide")) reasons.push(`Drifting down: ${down(ch30)} this month, ${down(ch90)} over 90 days. Not a crash, but not a floor yet either.`);
      if (flags.includes("bottoming")) reasons.push(`Fell ${down(ch90)} over 90 days but has flattened this month — looks like it's finding a floor.`);
      if (flags.includes("dip_in_uptrend")) reasons.push(`A ${fmtPct(ch30)} pullback inside a ${fmtPct(ch365)} yearly uptrend — dips like this are where you add.`);
      if (flags.includes("steady_up")) reasons.push(`Steady climb (${fmtPct(ch90)} over 90 days) without a blow-off — healthy.`);
      if (flags.includes("divergence")) reasons.push(`Chase singles are up ${fmtPct(idx90)} over 90 days but this is flat — sealed tends to catch up to its singles.`);
      if (flags.includes("chase_falling")) reasons.push(`Chase singles are down ${fmtPct(idx90)} over 90 days — demand for the set is cooling.`);
      if (["pack", "sleeved", "tin", "mini_tin", "blister1"].includes(type)) reasons.push("Loose packs, blisters and tins are the weakest long-term format (weighing risk, low premium).");
      if (type === "booster_box" || fmtType === "booster_box") reasons.push("Booster boxes are the most liquid long-term sealed format.");
      if (p.presale) reasons.push("Still in presale — no real market yet.");
      if (floorNote) reasons.push(floorNote);
      reasons.push(...downgraded);
      if (confidence === "low" && target != null) reasons.push("Thin data so far — treat this call as provisional.");
      if (capped) reasons.push(`Buy-under capped at ${fmt$(target)}: no more than 3% over its 30-day low (${fmt$(st.low30)}).`);
      if (st.blips) reasons.push(`Ignored ${st.blips} one-day price blip${st.blips === 1 ? "" : "s"} in its history (a single day 25%+ off both neighbours).`);
      if (p.missingSince) reasons.push(`No TCGplayer market price since ${p.missingSince}${p.noMarket ? " (listed, but nothing has sold)" : " (dropped out of TCGplayer's feed)"} — showing the last price on file, which may be an asking price rather than a sale; its history is kept for ${MISSING_GRACE_NOTE}.`);
      if (listedLow) reasons.push(`Listed from ${fmt$(listedLow)} on TCGplayer, well under the ${fmt$(price)} market price — check the condition and seller; the market figure may be running high.`);

      const pick = (re) => reasons.find((x) => re.test(x));
      const lead = (signal === "no_call" ? pick(/^No buy-under price/) : null) ||
        pick(/^(Research check|No recent sales|Still finding a floor|Passes the rules|The last research check|Prices are|This product hasn't had a price)/) ||
        pick(/print status unverified — not a buy/) ||
        pick(/^(Up |Down |Fell |A [-+]|Chase singles|Steady climb|Drifting down)/) || pick(/retail —|release premium/) ||
        (chase < 30 && chaseSrc === "set" ? pick(/Chase score under/) : null) || reasons[1] || reasons[0];
      const headline = soldMax && BUYISH.includes(signal) ? `${floorNote} ${lead}` : lead; // say where the price comes from first

      out.push({
        ...p, type, set, release, releaseSrc: ov.release ? "product" : release ? "set" : "none", printStatus, printNote, printChecked, printStale, printUnverified,
        ageMonths, chaseInfo, chaseSrc, headline, retail, retailSrc, mult, stats: st, phase, target, targetWhy,
        value, lifecycle, format, momentum, chase, score, quality, signal, confidence, checks, flags, reasons, review, listedLow, ruleSignal, ruleTarget, retailEra, frozen,
        gap: target != null ? (price / target - 1) * 100 : null,
      });
    }

    // Comparable-set benchmark: what 4-6 year old sets of the same chase tier & type trade at today.
    for (const a of out) {
      if (a.chaseSrc !== "set" || a.ageMonths == null || a.ageMonths >= 42) continue;
      const peers = out.filter((b) => b.type === a.type && b.chaseSrc === "set" && b.retailSrc !== "none" && b.chaseInfo.tier === a.chaseInfo.tier && b.ageMonths != null && b.ageMonths >= 42 && b.ageMonths <= 78 && b.mult);
      if (peers.length >= 2) {
        const ms = peers.map((b) => b.mult).sort((x, y) => x - y);
        a.benchmark = { median: ms[Math.floor(ms.length / 2)], n: ms.length };
      }
    }
    return out;
  }

  function claudePrompt(a, meta) {
    const s = a.stats;
    const rel = a.release
      ? `released ${a.release}${a.releaseSrc === "set" ? " (the set's date; this product may have launched later)" : ""}, ~${Math.round(a.ageMonths)} months ago`
      : "release date unknown to my tracker";
    const print = a.printStatus
      ? `${{ in_print: "still being reprinted", out_of_print: "out of print", likely_out_of_print: "likely out of print (inferred, not confirmed)" }[a.printStatus]} per my config${a.printNote ? ` — ${a.printNote}` : ""}${a.printChecked ? ` (checked ${a.printChecked}${a.printStale ? ", now stale" : ""})` : ""}`
      : "unknown to my tracker";
    const phaseLbl = a.printUnverified ? "second year, print status unverified" : PHASES[a.phase].label;
    const chase = a.chaseSrc === "set" || a.chaseSrc === "linked"
      ? (a.chaseInfo.iconic || []).slice(0, 4).map((c) => `${c.name} ${fmt$(c.price)}`).join("; ") || "none from my list"
      : "none tied to this product (it's in a catch-all TCGplayer group)";
    return [
      `I'm a sealed Pokémon TCG investor holding 4+ years. Act as a veteran sealed-product investor and give me a second opinion on this buy. Search the web for anything recent (reprint announcements, Pokémon Center restocks, set news) before answering. Check the release date and MSRP yourself — my tracker may have them wrong.`,
      ``,
      `Product: ${a.name} — TCGplayer group "${a.set.name}" (${rel})`,
      `Format: ${TYPE_LABEL[a.type] || a.type}`,
      `TCGplayer market price (${meta.priceDate}): ${fmt$(a.price)}${a.retail ? ` (${a.mult.toFixed(2)}× retail of ${fmt$(a.retail)}${a.retailSrc === "format" ? ", a standard format MSRP" : ""})` : " (no retail price on file)"}`,
      `Print status: ${print}`,
      `Change: 30d ${fmtPct(s.ch30)}, 90d ${fmtPct(s.ch90)}, 1y ${fmtPct(s.ch365)}; 90-day low ${fmt$(s.low90)}; 1-year high ${fmt$(s.high365)} (${s.recentN} daily price${s.recentN === 1 ? "" : "s"} in the last ${MIN_HIST_DAYS} days${s.n > s.recentN ? ` plus ${s.n - s.recentN} older snapshot${s.n - s.recentN === 1 ? "" : "s"}, so the longer changes are rough` : ""})`,
      `Top chase cards${a.chaseSrc === "linked" ? ` (from ${a.chaseInfo.linkedSet})` : ""}: ${chase}`,
      `Chase singles index 90d: ${fmtPct(a.chaseSrc === "set" ? a.set.singlesStats.ch90 : null)}`,
      `My tracker says: ${callLabel(a.signal, a.target)}${a.target != null ? `, target buy ${fmt$(a.target)}` : ", no target yet"}, score ${a.score}/100 (${phaseLbl}), ${CONFIDENCE[a.confidence].label.toLowerCase()}.`,
      `Data gaps: ${a.checks.filter((c) => !c.ok).map((c) => c.label).join("; ") || "none"}`,
      ``,
      `Questions: Is this a good entry for a 4+ year hold? Would you buy now, set a lower limit, or skip? What's the biggest risk (reprints, print volume, chase card decline)?`,
    ].join("\n");
  }

  global.Engine = { REVIEW_DAYS, analyse, chaseScore, seriesStats, historyDays, claudePrompt, refineType, TYPE_LABEL, PHASES, SIGNALS, CONFIDENCE, MIN_HIST_DAYS, MIN_HIST_POINTS, PRINT_STALE_DAYS, FROZEN_DAYS, dayToDate, dateToDay, fmt$, fmtPct, callLabel };
})(window);
