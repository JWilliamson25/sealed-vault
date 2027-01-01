/* Sealed Vault — UI. Vanilla JS, no build step. */
(function () {
  "use strict";
  const E = window.Engine;
  const S = window.Singles;
  const $ = (s, r = document) => r.querySelector(s);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmt$ = E.fmt$, fmtPct = E.fmtPct;
  const LS = { settings: "sv.settings", watch: "sv.watch", hold: "sv.holdings", seen: "sv.seenCalls", research: "sv.seenResearch" };
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } },
  };

  const state = {
    meta: null, history: null, config: null, rows: [], byId: new Map(),
    singles: null, singlesHistory: null, sRows: [], sById: new Map(),
    sFilters: { q: "", band: "sweet", pokemon: "", tier: "", signal: "", sort: "score", lang: "", limit: 48 },
    sChart: "raw",
    watch: new Set(store.get(LS.watch, [])), holdings: store.get(LS.hold, {}),
    filters: { q: "", type: "", signal: "", pokemon: "", sort: "rank", dir: 1, limit: 40 },
    showAll: new Set(), // Picks lists opened with "Show all": they stay open when a panel closes and Picks is drawn again
    range: "1y",
  };

  const SETTINGS_V = 2; // v2: retail prices saved before the data fix are ignored (they carried the wrong defaults)
  function settings() {
    const s = store.get(LS.settings, {});
    const c = state.config;
    // Saved retail prices only apply while config.json's retail list is the one they were saved against.
    const fresh = (s.v || 1) >= SETTINGS_V && s.cfgRetail === JSON.stringify(c.retailReference);
    return {
      chasePokemon: s.chasePokemon || c.chasePokemon,
      retailReference: { ...c.retailReference, ...(fresh ? s.retailReference || {} : {}) },
      retailOverrides: { ...(c.retailOverrides || {}), ...(fresh ? s.retailOverrides || {} : {}) },
      retailEras: c.retailEras || [],
      productOverrides: c.productOverrides || {},
      setOverrides: c.setOverrides || {},
      formatScore: c.formatScore,
      risk: s.risk || "balanced",
      singles: { budgetMin: 30, budgetMax: 300, sweetSpotMax: 100, ...(c.singles || {}), ...(s.singles || {}) },
    };
  }

  function toast(msg) { const t = $("#toast"); t.textContent = msg; t.classList.add("show"); clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove("show"), 2600); }
  const sigPill = (k, target) => `<span class="sig sig-${k}"><i aria-hidden="true">${E.SIGNALS[k].icon}</i>${E.callLabel(k, target)}</span>`;
  const confPill = (r) => `<span class="conf conf-${r.confidence}" title="${esc(r.checks.filter((c) => !c.ok).map((c) => c.label).join("; ") || "All data checks pass")}">${E.CONFIDENCE[r.confidence].label}</span>`;
  const pct = (v) => (v == null ? '<span class="muted">—</span>' : `<span class="${v > 0.5 ? "up" : v < -0.5 ? "down" : ""}">${fmtPct(v)}</span>`);
  const thumb = (r) => (r.img ? `<img class="thumb" src="${esc(r.img)}" alt="" loading="lazy">` : `<div class="thumb">${esc(E.TYPE_LABEL[r.type] || "")}</div>`);
  const seriesPts = (id, sinceDays, hist = state.history) => {
    const s = hist.series[String(id)] || [];
    const last = hist.lastDay ?? 0;
    return s.filter(([d]) => sinceDays == null || d >= last - sinceDays).map(([d, v]) => [E.dayToDate(d).getTime(), v]);
  };

  /* ------------------------------------------------------------- load ---- */
  async function load() {
    try {
      const [config, meta, history] = await Promise.all([
        fetch("config.json", { cache: "no-cache" }).then((r) => r.json()),
        fetch("data/meta.json", { cache: "no-cache" }).then((r) => { if (!r.ok) throw new Error("meta"); return r.json(); }),
        fetch("data/history.json", { cache: "no-cache" }).then((r) => (r.ok ? r.json() : { series: {} })),
      ]);
      Object.assign(state, { config, meta, history });
      // Singles are optional: older syncs didn't write them.
      const [singles, singlesHistory, cardFacts, reviews, solds] = await Promise.all([
        fetch("data/singles.json", { cache: "no-cache" }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
        fetch("data/singles_history.json", { cache: "no-cache" }).then((r) => (r.ok ? r.json() : { series: {} })).catch(() => ({ series: {} })),
        // Researched long-run prices, sold prices, population and reprint status (scripts/card_facts.py).
        fetch("data/card_facts.json", { cache: "no-cache" }).then((r) => (r.ok ? r.json() : { cards: {} })).catch(() => ({ cards: {} })),
        // Daily research checks of sealed buy candidates (scripts/reviews.py, written by the scheduled review).
        fetch("data/reviews.json", { cache: "no-cache" }).then((r) => (r.ok ? r.json() : { products: {} })).catch(() => ({ products: {} })),
        // What sealed products really sold for on eBay and TCGplayer (scripts/sealed_solds.py, daily).
        fetch("data/sealed_solds.json", { cache: "no-cache" }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
      ]);
      Object.assign(state, { singles, singlesHistory, cardFacts, reviews, solds });
    } catch (e) {
      $("#main").innerHTML = `<div class="empty"><h2>No price data yet</h2><p>Run the “Daily price sync” workflow from your repository's Actions tab, then reload. If you opened index.html straight from disk, serve the folder instead (for example <code>python -m http.server</code>) — browsers block local data files.</p></div>`;
      $("#asof").textContent = "";
      return;
    }
    const d = new Date(state.meta.priceDate + "T00:00:00Z").toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
    $("#asof").textContent = `TCGplayer market prices as of ${d}`;
    const hd = E.historyDays(state.meta, state.history);
    if (state.meta.demo) $("#banner").innerHTML = `<div class="banner"><p><strong>Demo data.</strong> These are fictional sets with simulated prices so you can try the app. Real TCGplayer prices replace them after the first daily sync runs.</p></div>`;
    else if (hd < E.MIN_HIST_POINTS) $("#banner").innerHTML = `<div class="banner"><p><strong>${hd} day${hd === 1 ? "" : "s"} of daily prices so far.</strong> Until there are ${E.MIN_HIST_POINTS} (about ${E.MIN_HIST_DAYS} days of syncing), the only calls the app makes are against a known retail price, and most products show “Not enough data.” Nothing is a Strong buy until then.</p></div>`;
    recompute();
    window.addEventListener("hashchange", route);
    route();
  }

  function recompute() {
    state.rows = E.analyse({ meta: state.meta, history: state.history, settings: { ...settings(), reviews: state.reviews?.products || {} } });
    state.byId = new Map(state.rows.map((r) => [String(r.id), r]));
    if (state.singles && S) {
      state.sRows = S.analyse({ singles: state.singles, history: state.singlesHistory, meta: state.meta, sealedHistory: state.history, settings: { ...settings(), reviews: { singles: state.reviews?.singles || {} } }, facts: state.cardFacts });
      state.sById = new Map(state.sRows.map((r) => [String(r.id), r]));
    }
  }
  // Load your collection in the background (if set up) so product pages can show what you own.
  setTimeout(() => { if (window.Collection?.conf()) window.Collection.loadCollection(); }, 0);
  const anyById = (id) => state.byId.get(String(id)) || state.sById.get(String(id));

  /* ------------------------------------------------------------ router --- */
  function route() {
    const h = location.hash.slice(1) || "picks";
    if (h.startsWith("setvalues")) { location.replace("#sets" + h.slice(9)); return; } // the old Set values tab
    const [view, arg] = h.split("/");
    if (view === "p" && arg) { if (!$("#main").dataset.view) renderView("picks"); openDetail(arg); return; }
    if (view === "s" && arg) { if (!$("#main").dataset.view) renderView("singles"); openSingle(arg); return; }
    if (view === "t" && arg) {
      if (!$("#main").dataset.view) renderView("trainers");
      window.Trainers.open(arg, trainerCtx(), () => {
        const sheet = $("#sheet");
        if (sheet.getAttribute("aria-hidden") !== "false") { sheet.setAttribute("aria-hidden", "false"); document.body.style.overflow = "hidden"; }
        $("#sheet-panel").scrollTop = 0; $("#sheet-panel").querySelector("[data-close]").focus();
      });
      return;
    }
    closeDetail(false);
    renderView(view);
  }
  const trainerCtx = () => ({ esc, budget: settings().singles });
  function renderView(view) {
    const views = { picks: renderPicks, singles: renderSingles, scan: () => window.Scan.render($("#main"), { esc, toast, colCtx, sealedWords: (x) => ebayWords({ name: x.name, set: { name: x.set || "" } }) }), trainers: () => window.Trainers.render($("#main"), trainerCtx()), gaps: () => window.Gaps.render($("#main"), { esc, config: state.config }), products: renderProducts, sets: () => (window.SetValues ? window.SetValues.render($("#main"), { esc, config: state.config, budget: settings().singles, askClaude, sealed: state.rows, sigPill, fallback: renderSets }) : renderSets()), value: () => window.SealedValue.render($("#main"), { esc, askClaude, sealed: state.rows, sigPill }), portfolio: renderPortfolio, collection: renderCollection, settings: renderSettings, about: renderAbout };
    const fn = views[view] || renderPicks;
    $("#main").dataset.view = view;
    document.querySelectorAll(".tabs a, .dock a, .dock-sheet-links a").forEach((a) => { if (a.dataset.view === view) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current"); });
    const more = $("#more");
    if (more.querySelector("[aria-current]")) $("#dock-more").setAttribute("aria-current", "true"); else $("#dock-more").removeAttribute("aria-current");
    if (more.open) more.close();
    fn();
  }

  /* ------------------------------------------------------------- picks --- */
  const CALLS_SHOWN = ["strong_buy", "buy", "accumulate", "review"];
  // Saved in the browser to spot calls that changed between visits, never shown: keep the names as they are.
  const TIERS = { strong_buy: "Buy", buy: "Buy", accumulate: "Accumulate", review: "In review" };

  /** Calls that changed since your last visit on an earlier day of prices. The comparison stays put while you
   *  browse the same day's prices, and nothing is marked on a first visit. */
  function sinceLastVisit(rows) {
    if (state.since) return state.since;
    const calls = {};
    for (const r of rows) if (CALLS_SHOWN.includes(r.signal)) calls[r.id] = TIERS[r.signal];
    const saved = store.get(LS.seen, null);
    const ok = (x) => x && typeof x === "object" && typeof x.date === "string" && x.calls && typeof x.calls === "object";
    const day = state.meta.priceDate;
    const last = ok(saved?.now) ? saved.now : null;
    const base = !last ? null : last.date === day ? (ok(saved.before) ? saved.before : null) : last;
    store.set(LS.seen, { now: { date: day, calls }, before: base });
    const entered = new Map(), left = [];
    if (base) {
      for (const [id, t] of Object.entries(calls)) if (base.calls[id] !== t) entered.set(id, base.calls[id] || null);
      for (const id of Object.keys(base.calls)) { const r = state.byId.get(id); if (r && !calls[id]) left.push(r); }
    }
    return (state.since = { date: base?.date || null, entered, left });
  }

  /** What moved in the latest prices: real, traded products only. */
  function whatChanged(rows) {
    const last = state.history.lastDay;
    const live = rows.filter((r) => !r.missingSince && !r.presale && r.price >= 20 && r.chase >= 30 && r.stats.staleDays === 0 && r.stats.recentN >= 14).map((r) => {
      const pts = state.history.series[String(r.id)] || [];
      const prev = pts.length > 1 && pts[pts.length - 1][0] === last && pts[pts.length - 2][0] >= last - 2 ? pts[pts.length - 2][1] : null;
      const before = pts.filter(([d]) => d < last && d >= last - 90).map(([, v]) => v);
      return { r, prev, d1: prev ? (r.price / prev - 1) * 100 : null, low: before.length >= 30 && r.price < Math.min(...before) };
    });
    // A one-day jump of 25%+ is more often a single odd sale than a move, so it waits for a second day.
    const sane = live.filter((x) => x.d1 == null || Math.abs(x.d1) < 25);
    const top = (list, by, n = 4) => list.slice().sort((a, b) => by(b) - by(a)).slice(0, n);
    return {
      crossed: top(sane.filter((x) => x.prev && x.r.target != null && ["strong_buy", "buy", "accumulate", "review"].includes(x.r.signal) && x.prev > x.r.target && x.r.price <= x.r.target), (x) => x.r.score),
      day: top(sane.filter((x) => x.d1 != null && Math.abs(x.d1) >= 2), (x) => Math.abs(x.d1)),
      week: top(sane.filter((x) => x.r.stats.ch7 != null && Math.abs(x.r.stats.ch7) >= 4), (x) => Math.abs(x.r.stats.ch7)),
      lows: top(sane.filter((x) => x.low), (x) => x.r.score),
    };
  }
  function changedSection(rows, since) {
    const c = whatChanged(rows);
    const item = (r, v) => `<li><button class="chg" data-open="${esc(r.id)}">${thumb(r)}<span class="chg-name">${esc(r.name)}<small>${esc(r.set.name)}</small></span><span class="chg-val">${v}<small>${fmt$(r.price)}</small></span></button></li>`;
    const box = (title, list, val) => (list.length ? `<div class="chg-box"><h3>${title}</h3><ul>${list.map((x) => item(x.r, val(x))).join("")}</ul></div>` : "");
    const fresh = [...since.entered].map(([id, was]) => ({ r: state.byId.get(id), was })).filter((x) => x.r).sort((a, b) => E.SIGNALS[a.r.signal].rank - E.SIGNALS[b.r.signal].rank || b.r.score - a.r.score);
    const left = since.left.slice().sort((a, b) => b.score - a.score);
    const day = new Date(state.meta.priceDate + "T00:00:00Z").toLocaleDateString(undefined, { month: "short", day: "numeric", timeZone: "UTC" });
    const boxes = [
      box("New calls since your last visit", fresh.slice(0, 4), (x) => sigPill(x.r.signal, x.r.target)),
      box("No longer a call", left.slice(0, 4).map((r) => ({ r })), (x) => sigPill(x.r.signal, x.r.target)),
      box("Reached your buy-under", c.crossed, (x) => `under ${fmt$(x.r.target)}`),
      box("Biggest moves today", c.day, (x) => pct(x.d1)),
      box("Biggest moves this week", c.week, (x) => pct(x.r.stats.ch7)),
      box("New 90-day lows", c.lows, (x) => `90d ${pct(x.r.stats.ch90)}`),
    ].join("");
    return `<section class="section"><div class="section-head"><h2>What changed</h2><span class="muted small">Prices of ${esc(day)}, for products from sets with chase cards you follow. A move isn't a buy call.</span></div>${boxes ? `<div class="chg-grid">${boxes}</div>` : `<p class="muted">Nothing worth noting moved in the latest prices.</p>`}</section>`;
  }

  /** Closest to the buy-under first, score breaking near-ties, and one per set in the first `n`. */
  function variedPicks(list, n) {
    const over = (r) => (r.target ? Math.max(0, r.price / r.target - 1) * 100 : 99);
    const sorted = list.slice().sort((a, b) => (over(a) - a.score / 10) - (over(b) - b.score / 10));
    const sets = new Set(), first = [];
    for (const r of sorted) if (first.length < n && !sets.has(r.set.id)) { sets.add(r.set.id); first.push(r); }
    return [...first, ...sorted.filter((r) => !first.includes(r))];
  }

  /* eBay sold prices beside our market price. Shown for information: no call reads them. */
  const SOLD_MIN = 3, SOLD_MAX_AGE = 21; // sales needed for a middle price; days before a check is too old to show
  const SOLD_BY = `<a href="https://www.pokeinvest.io" target="_blank" rel="noopener">Prices by PokeInvest</a>`;
  /** One marketplace's middle price: the last 30 days, or 90 when there are too few. {v, n, days, diff} or null. */
  function soldOf(r, where) {
    const s = state.solds?.products?.[r.id], m = s?.[where];
    if (!m || (Date.now() - Date.parse(s.at)) / 864e5 > SOLD_MAX_AGE) return null;
    const pick = m.n30 >= SOLD_MIN && m.median30 > 0 ? { v: m.median30, n: m.n30, days: 30 } : m.n >= SOLD_MIN && m.median > 0 ? { v: m.median, n: m.n, days: Number(state.solds.days) || 90 } : null;
    return pick && { ...pick, diff: r.price ? (pick.v / r.price - 1) * 100 : null, newest: m.newest, at: s.at };
  }
  const soldDiff = (x) => (x?.diff == null ? "" : `${x.diff > 0 ? "+" : x.diff < 0 ? "−" : ""}${Math.abs(x.diff).toFixed(Math.abs(x.diff) < 10 ? 1 : 0)}%`);
  function soldCard(r) {
    if (!state.solds) return "";
    const s = state.solds.products?.[r.id], e = soldOf(r, "ebay"), t = soldOf(r, "tcg");
    const line = (name, x, m) => `<tr><th scope="row">${name}</th>${x ? `<td class="num">${fmt$(x.v)}</td><td class="num">${soldDiff(x)}</td><td class="num">${x.n} · ${x.days}d</td>` : `<td class="num muted" colspan="3">${m?.n ? `Only ${Number(m.n)} sale${m.n === 1 ? "" : "s"} in 90 days` : "No sales found"}</td>`}</tr>`;
    const body = !s ? `<p class="small muted">Not checked yet. Products that are a call or in review are checked first.</p>`
      : s.missing ? `<p class="small muted">PokeInvest doesn't have this product.</p>`
      : (Date.now() - Date.parse(s.at)) / 864e5 > SOLD_MAX_AGE ? `<p class="small muted">The last check is too old to show.</p>`
      : `<table class="peers"><thead><tr><th>Where</th><th class="num">Price</th><th class="num">vs mkt</th><th class="num">Sales</th></tr></thead><tbody>${line("eBay", e, s.ebay)}${line("TCGplayer", t, s.tcg)}</tbody></table>
         <p class="small muted" style="margin:8px 0 0">Middle price of recent sales, next to today's ${fmt$(r.price)} market price. Checked ${esc(s.at)}${e ? `, newest eBay sale ${esc(e.newest)}` : ""}. Shipping may not be included. This doesn't change the call. ${SOLD_BY}</p>`;
    return `<div class="card"><h3>What it really sold for</h3>${body}</div>`;
  }

  /* eBay: plain links to a search, opened by you. The app never reads eBay (its rules bar bots), so nothing here fetches. */
  const clean = (x) => x.replace(/[^\p{L}\p{N}'& -]+/gu, " ").replace(/\s-+|-+\s/g, " ").replace(/\s+/g, " ").trim();
  /** Search words for one sealed product. "[Flareon/Jolteon]" becomes (Flareon,Jolteon): eBay's way to say either one.
   *  What's in parentheses is left out; `extra` puts words of it back. */
  function searchWords(r, extra = "") {
    const pc = /pok[eé]mon center/i.test(r.name), etb = /elite trainer box/i.test(r.name), either = [];
    const name = clean(r.name.replace(/\(.*?\)/g, " ").replace(/\[(.*?)\]/g, (_, v) => {
      const w = v.split(/\/|&|,/).map(clean).filter(Boolean);
      either.push(w.length > 1 ? `(${w.map((x) => (/\s/.test(x) ? `"${x}"` : x)).join(",")})` : w[0] || "");
      return " ";
    })).replace(/^XY - /.test(r.set.name) ? /^XY / : /^$/, ""); // "XY Ancient Origins": sellers often leave the era out. The XY set itself keeps it.
    const not = ["empty", "opened", "lot", "damaged", "code", "codes", "acrylic", "repack", ...(/\b(case|display)\b/i.test(r.name) ? [] : ["case"]), ...(etb && !pc ? ["center"] : [])];
    return [/pok[eé]mon/i.test(name) ? "" : "pokemon", name, ...either, extra, ...not.map((x) => "-" + x)].filter(Boolean).join(" ");
  }
  const versionOf = (name) => [...name.matchAll(/\((.*?)\)/g)].map((m) => m[1].trim()).join(", ");
  // Labels sellers rarely put in a title: a search with them would miss most listings, so the panel warns instead.
  const LABEL_ONLY = /version|international|retail|exclusive|\btab\b|\bQ\d\b|,/i;
  let alike = { of: null };
  /** Tracked products whose names differ from this one only in the parentheses. */
  function sameButVersion(r) {
    if (alike.of !== state.rows) {
      const by = new Map();
      for (const x of state.rows) { const w = searchWords(x); if (by.has(w)) by.get(w).push(x); else by.set(w, [x]); }
      alike = { of: state.rows, by };
    }
    return (alike.by.get(searchWords(r)) || []).filter((x) => x.name !== r.name);
  }
  /** The search words, with the version when another product would get the same search and sellers name it (Meowth, X). */
  function ebayWords(r) {
    const v = versionOf(r.name);
    if (!v || LABEL_ONLY.test(v) || !sameButVersion(r).length) return searchWords(r);
    const has = r.name.replace(/\(.*?\)/g, " ").toLowerCase().split(/[^\p{L}\p{N}]+/u);
    return searchWords(r, clean(v).split(" ").filter((w) => !has.includes(w.toLowerCase())).join(" "));
  }
  /** Which version the prices are for, when the search can't tell them apart. */
  function versionNote(r) {
    const words = ebayWords(r), also = sameButVersion(r).filter((x) => ebayWords(x) === words);
    if (!also.length) return "";
    const label = (x) => { const v = versionOf(x.name); return v ? `“${esc(v)}”` : "the regular version"; };
    return `<p class="small" style="margin:0 0 10px"><strong>Check the version.</strong> The prices here are for ${label(r)}. The same search also finds ${also.map((x) => `${label(x)} (market ${fmt$(x.price)})`).join(", ")}. Make sure the listing is for the right one before you buy.</p>`;
  }
  function ebayUrl(r, auction) {
    const q = new URLSearchParams({ _nkw: ebayWords(r), LH_PrefLoc: "1", ...(auction ? { LH_Auction: "1", _sop: "1" } : { LH_BIN: "1", _sop: "15" }), ...(r.target > 0 ? { _udhi: r.target.toFixed(2) } : {}) });
    return "https://www.ebay.com/sch/i.html?" + q;
  }
  /** The most to bid so that (bid + shipping) plus tax stays at or under the buy-under price. */
  const maxBid = (target, ship, tax) => Math.floor((target / (1 + tax / 100) - ship) * 100 + 1e-6) / 100;
  function ebayCard(r) {
    const call = ["strong_buy", "buy", "accumulate"].includes(r.signal), has = r.target > 0, cap = has ? ` under ${fmt$(r.target)}` : "";
    const link = (a, t) => `<a class="btn" href="${esc(ebayUrl(r, a))}" target="_blank" rel="noopener noreferrer">${t}</a>`;
    return `<div class="card"><h3>Buy it on eBay</h3>
      ${call ? "" : `<p class="small" style="margin:0 0 10px"><strong>Not a buy right now:</strong> the app says “${esc(E.callLabel(r.signal, r.target))}”.</p>`}
      ${versionNote(r)}<div class="actions">${link(true, `Auctions ending soon${cap}`)}${link(false, `Buy It Now${cap}`)}</div>
      ${has ? `<div class="bid"><label class="field">Shipping $<input type="number" id="bid-ship" min="0" step="0.01" inputmode="decimal" placeholder="0"></label><label class="field">Sales tax %<input type="number" id="bid-tax" min="0" max="20" step="0.01" inputmode="decimal" placeholder="0"></label><p id="bid-out" role="status"></p></div>` : ""}
      <p class="small muted" style="margin:10px 0 0">On eBay, save the search to get eBay's alerts for new matches. For an auction, enter your max once and eBay bids for you, never above it. Check the photos and the seller first: a search can't tell a real sealed box from a bad listing.</p></div>`;
  }
  function wireBid(r) {
    const ship = $("#bid-ship"), tax = $("#bid-tax"), out = $("#bid-out"); if (!out) return;
    const num = (el, top) => Math.min(top, Math.max(0, parseFloat(el.value) || 0)), saved = store.get("sv.bidTax", 0);
    if (typeof saved === "number" && saved > 0) tax.value = saved;
    const upd = () => {
      const s = num(ship, 1e6), t = num(tax, 20), b = maxBid(r.target, s, t);
      out.innerHTML = b > 0 ? `Bid up to <strong>${fmt$(b)}</strong><span class="small muted"> ${s || t ? `so the total stays at ${fmt$(r.target)}.` : "before shipping and tax: add them above."}</span>` : `Shipping and tax alone take it past ${fmt$(r.target)}. Skip this one.`;
    };
    ship.oninput = upd; tax.oninput = () => { store.set("sv.bidTax", num(tax, 20)); upd(); }; upd();
  }

  function slab(r) {
    const isNew = state.since?.entered.has(String(r.id));
    const holo = r.signal === "strong_buy";
    const pts = seriesPts(r.id, 180), sold = soldOf(r, "ebay");
    return `<button class="slab" data-open="${esc(r.id)}">
      <div class="slab-label${holo ? " holo" : ""}">
        <span class="slab-set">${isNew ? `<span class="new-tag">New</span> ` : ""}${esc(r.set.name)}</span>
        <span class="slab-name">${esc(r.name)}</span>
        <span class="grade g-${r.signal}"><b>${E.callLabel(r.signal, r.target)}</b><span>score ${r.score}</span></span>
      </div>
      <div class="slab-body">${thumb(r)}
        <div class="prices">
          <div>Market<strong class="price">${fmt$(r.price)}</strong></div>
          <div>Buy under<strong class="price">${fmt$(r.target)}</strong></div>
          ${sold ? `<div class="sold">eBay sold<strong class="price">${fmt$(sold.v)}</strong><small>${soldDiff(sold)} vs market · ${sold.n} sale${sold.n === 1 ? "" : "s"}, ${sold.days}d</small></div>` : ""}
        </div>
      </div>
      <p class="slab-why">${esc(r.headline)}</p>
      <div class="slab-foot"><span>${confPill(r)}</span><span class="foot-trend">30d ${pct(r.stats.ch30)} ${Charts.sparkline(pts)}</span></div>
    </button>`;
  }

  function renderPicks() {
    const rows = state.rows.slice();
    const buys = rows.filter((r) => ["strong_buy", "buy"].includes(r.signal)).sort((a, b) => E.SIGNALS[a.signal].rank - E.SIGNALS[b.signal].rank || b.score - a.score);
    const since = sinceLastVisit(rows);
    const accAll = variedPicks(rows.filter((r) => r.signal === "accumulate"), 6), acc = accAll.slice(0, 6);
    const hot = rows.filter((r) => r.signal === "overheated" || r.signal === "falling").sort((a, b) => b.score - a.score);
    const noCall = rows.filter((r) => r.signal === "no_call").length;
    // Waiting on the research check: only those the rules call a buy at today's price get a card; the rest can't be one yet.
    const pending = rows.filter((r) => r.signal === "review").sort((a, b) => E.SIGNALS[a.ruleSignal].rank - E.SIGNALS[b.ruleSignal].rank || b.score - a.score);
    const pendingBuys = pending.filter((r) => ["strong_buy", "buy"].includes(r.ruleSignal));
    const checked = rows.filter((r) => r.review?.ageDays != null && r.review.ageDays <= E.REVIEW_DAYS);
    const noneAt = checked.some((r) => r.target != null && r.price <= r.target) ? "none passed as a buy at today's price" : "none is at its buy-under price";
    const noBuys = [
      checked.length ? `${checked.length} product${checked.length === 1 ? " was" : "s were"} checked in the last ${E.REVIEW_DAYS} days and ${noneAt}.` : "Nothing is a buy today.",
      pendingBuys.length ? `${pendingBuys.length} more could be, once the research check below is done.` : "",
      acc.length ? `The closest are under <a href="#picks" data-jump="acc-head">Worth buying if you find them cheaper</a>.` : "",
      !checked.length && noCall ? `${noCall} products don't have enough data for a call yet.` : "",
    ].filter(Boolean).join(" ");
    const vetoed = rows.filter((r) => r.review?.fresh && ["strong_buy", "buy", "accumulate"].includes(r.ruleSignal) && !["strong_buy", "buy", "accumulate"].includes(r.signal));
    const lastCheck = state.reviews?.ranAt ? new Date(state.reviews.ranAt) : null;
    const watched = rows.filter((r) => state.watch.has(String(r.id)));
    const near = watched.filter((r) => r.signal !== "review" && r.target != null && r.price <= r.target * 1.03);
    $("#main").innerHTML = `
      <h1>Today's desk</h1>
      <p class="desk-line">${buys.length} at or under target · ${lastCheck ? `last research check ${lastCheck.toLocaleDateString(undefined, { month: "short", day: "numeric" })}` : "no research check yet"}${state.solds ? ` · eBay sold: ${SOLD_BY}` : ""}</p>
      <details class="how-picks"><summary>How picks work</summary>
      <p class="small">Sealed products from sets carried by ${esc(settings().chasePokemon.slice(0, 4).map((c) => c.name).join(", "))} and the rest of your chase list, scored for a 4+ year hold. “Buy under” is the price I'd be happy paying today.</p>
      <p class="small muted">Nothing is listed as a buy until it passes three checks: today's prices (no more than 2 days old) with the buy-under capped near its 30-day low; a floor check (no new lows for two weeks); and a research check of recent sold prices and restock/reprint news, done daily by Claude and good for 7 days. ${lastCheck ? `Last research check: ${lastCheck.toLocaleDateString(undefined, { month: "short", day: "numeric" })} — ${Object.keys(state.reviews.products || {}).length} products reviewed${vetoed.length ? `, ${vetoed.length} turned down` : ""}.` : "No research checks have run yet."}</p>
      ${state.solds ? `<p class="small muted">“eBay sold” is the middle price of recent eBay sales, for comparison only.</p>` : ""}
      </details>
      <div class="controls"><button class="btn" id="brief">Ask Claude about today's picks</button></div>
      ${changedSection(rows, since)}
      ${researchSection()}
      ${near.length ? `<section class="section"><div class="section-head"><h2>Your watchlist hit its targets</h2></div><div class="slabs">${near.map(slab).join("")}</div></section>` : ""}
      <section class="section">
        <div class="section-head"><h2>Buy now</h2><span class="muted small">${buys.length} products at or under target</span></div>
        ${buys.length ? `<div class="slabs">${buys.map(slab).join("")}</div>` : `<div class="empty">${noBuys}</div>`}
      </section>
      ${acc.length ? `<section class="section"><div class="section-head"><h2 id="acc-head" tabindex="-1">Worth buying if you find them cheaper</h2><span class="muted small">Today's price is a little high. Only buy at or under the price shown.</span></div><div class="slabs" id="acc">${(state.showAll.has("acc") ? accAll : acc).map(slab).join("")}</div>${accAll.length > acc.length && !state.showAll.has("acc") ? `<p><button class="btn" id="acc-all">Show all ${accAll.length}</button></p>` : ""}</section>` : ""}
      ${pending.length ? `<section class="section"><div class="section-head"><h2>Waiting on the research check</h2></div>${pendingBuys.length ? `<div class="slabs">${pendingBuys.slice(0, 6).map(slab).join("")}</div>` : ""}<p class="small muted"><a href="#products" id="to-review">${pending.length} product${pending.length === 1 ? "" : "s"} in review</a>: they pass the price rules, but aren't a call until recent sales and restock news are checked (up to 40 a day, best first).</p></section>` : ""}
      ${singlesTeaser()}
      ${hot.length ? `<section class="section"><div class="section-head"><h2>Hold off</h2><span class="muted small">Spiking or still sliding — wait for these to settle</span></div>${rowList("hot", hot, holdRow, 6)}</section>` : ""}`;
    $("#brief").onclick = () => askClaude(deskBrief(buys, acc, hot));
    const review = $("#to-review");
    if (review) review.onclick = () => Object.assign(state.filters, { q: "", type: "", pokemon: "", signal: "review" });
    const jump = $("[data-jump]");
    if (jump) jump.onclick = (e) => { e.preventDefault(); const h = $("#" + jump.dataset.jump); h.scrollIntoView(); h.focus({ preventScroll: true }); };
    const more = $("#acc-all");
    if (more) more.onclick = () => { state.showAll.add("acc"); $("#acc").innerHTML = accAll.map(slab).join(""); more.parentElement.remove(); $("#acc").children[acc.length]?.focus(); };
    wireRowList("hot", hot, holdRow, 6);
    wireRowList("research", freshResearch().list, researchRow, 5);
  }

  /* Compact rows with a "Show all" button, for lists that would run on for screens as full cards. */
  function rowList(key, list, row, n) {
    const all = state.showAll.has(key) || list.length <= n;
    return `<div class="chg-box chg-list"><ul id="${key}-rows">${(all ? list : list.slice(0, n)).map(row).join("")}</ul></div>${all ? "" : `<p><button class="btn" id="${key}-all">Show all ${list.length}</button></p>`}`;
  }
  function wireRowList(key, list, row, n) {
    const b = $(`#${key}-all`);
    if (b) b.onclick = () => { state.showAll.add(key); const ul = $(`#${key}-rows`); ul.innerHTML = list.map(row).join(""); b.parentElement.remove(); ul.children[n]?.querySelector("button").focus(); };
  }
  const holdRow = (r) => `<li><button class="chg" data-open="${esc(r.id)}">${thumb(r)}<span class="chg-name">${esc(r.name)}<small>${esc(r.set.name)} · ${esc(E.SIGNALS[r.signal].label)}</small></span><span class="chg-val">${fmt$(r.price)}<small>30d ${pct(r.stats.ch30)}</small></span></button></li>`;

  /** What the daily research check wrote (data/reviews.json): the latest run, plus anything since your last visit.
   *  Like sinceLastVisit(), the comparison stays put until a newer run, and a first visit marks nothing.
   *  Only that comparison is kept: the rows are read each time, so a settings change shows in the calls. */
  function freshResearch() {
    const day = (v) => String(v || "").slice(0, 10), stamp = (v) => typeof v === "string" && /^\d{4}-\d\d-\d\dT/.test(v);
    const rows = [];
    for (const [group, byId] of [["products", state.byId], ["singles", state.sById]])
      for (const [id, v] of Object.entries(state.reviews?.[group] || {})) { const r = byId.get(id); if (r && stamp(v?.reviewedAt)) rows.push({ r, v }); }
    if (!rows.length) return { list: [] };
    const newest = rows.reduce((m, x) => (x.v.reviewedAt > m ? x.v.reviewedAt : m), "");
    if (!state.researchSeen) {
      const saved = store.get(LS.research, null), last = stamp(saved?.now) ? saved.now : null;
      state.researchSeen = { before: !last ? null : last === newest ? (stamp(saved.before) ? saved.before : null) : last };
      store.set(LS.research, { now: newest, before: state.researchSeen.before });
    }
    const before = state.researchSeen.before;
    const ran = stamp(state.reviews.ranAt) ? state.reviews.ranAt : newest;
    const run = rows.some((x) => day(x.v.reviewedAt) === day(ran)) ? day(ran) : day(newest);
    const rank = (r) => (["strong_buy", "buy"].includes(r.signal) ? 0 : r.signal === "accumulate" ? 1 : 2);
    const list = rows.filter((x) => day(x.v.reviewedAt) === run || (before && x.v.reviewedAt > before))
      .map((x) => ({ ...x, isNew: !!before && x.v.reviewedAt > before }))
      .sort((a, b) => rank(a.r) - rank(b.r) || b.isNew - a.isNew || b.r.score - a.r.score);
    const days = list.map((x) => day(x.v.reviewedAt)).sort();
    return { list, from: days[0], to: days[days.length - 1], old: Date.now() - Date.parse(ran) > 2 * 864e5 };
  }
  const shortDay = (d) => new Date(d + "T00:00:00Z").toLocaleDateString(undefined, { month: "short", day: "numeric", timeZone: "UTC" });
  // The call shown is the app's own for today, not the check's verdict: the price may have moved since.
  const researchRow = ({ r, v, isNew }) => `<li><button class="chg res" ${openAttr(r)}>${thumb(r)}<span class="chg-name">${isNew ? `<span class="new-tag">New</span> ` : ""}${esc(r.name)}<small>${esc(r.set?.name || r.setName)}</small></span><span class="chg-val">${fmt$(r.price)}</span><span class="res-note">${sigPill(r.signal, r.target)}<span class="res-text">${esc(v.summary)}</span></span></button></li>`;
  function researchSection() {
    const x = freshResearch();
    if (!x.list.length) return "";
    const singles = x.list.filter((y) => y.r.kind === "single").length, sealed = x.list.length - singles;
    const n = [sealed ? `${sealed} sealed` : "", singles ? `${singles} single${singles === 1 ? "" : "s"}` : ""].filter(Boolean).join(", ");
    const when = x.from === x.to ? shortDay(x.to) : `${shortDay(x.from)} to ${shortDay(x.to)}`;
    return `<section class="section"><div class="section-head"><h2>Today's research</h2><span class="muted small">${x.old ? `No new research since ${shortDay(x.to)} · ${n} checked` : `${when} · ${n} checked`}</span></div>${rowList("research", x.list, researchRow, 5)}</section>`;
  }
  /** The latest research note in full, with its sources, for the product and card panels. */
  function researchCard(r) {
    const v = r.review;
    if (!v?.summary) return "";
    const links = (Array.isArray(v.sources) ? v.sources : []).map((s) => { try { const u = new URL(s); return u.protocol === "https:" ? `<a href="${esc(u.href)}" target="_blank" rel="noopener">${esc(u.hostname.replace(/^www\./, ""))}</a>` : ""; } catch { return ""; } }).filter(Boolean);
    return `<div class="card"><h3>Latest research <span class="muted small">${esc(String(v.reviewedAt || "").slice(0, 10))}</span></h3><p class="small res-full">${esc(v.summary)}</p>${v.fresh ? "" : `<p class="small muted">This check is over a week old or from a different price, so it doesn't count toward today's call.</p>`}${links.length ? `<p class="small">Sources: ${links.join(" · ")}</p>` : ""}</div>`;
  }

  function deskBrief(buys, acc, hot) {
    const line = (r) => `- ${r.name} (${r.set.name}, ${r.ageMonths != null ? Math.round(r.ageMonths) + " mo" : "release unknown"}): ${fmt$(r.price)}${r.retail ? ` (retail ${fmt$(r.retail)})` : ""}, target ${fmt$(r.target)}, 30d ${fmtPct(r.stats.ch30)}, 1y ${fmtPct(r.stats.ch365)}, ${E.callLabel(r.signal, r.target)}, ${E.CONFIDENCE[r.confidence].label.toLowerCase()}`;
    return [
      `Act as a veteran sealed Pokémon TCG investor. I hold sealed product 4+ years. My tracker (TCGplayer market prices, ${state.meta.priceDate}) flagged the items below. It only has ${E.historyDays(state.meta, state.history)} day(s) of price history, so check MSRPs and release dates yourself. Search the web for any recent reprint or restock news on these sets, then tell me which 3 you'd actually buy, which you'd skip, and why. Give a max price for each.`,
      "", "Buy now:", ...buys.slice(0, 12).map(line), "", "Worth buying if cheaper (only at or under the target):", ...acc.map(line), "", "Hold off:", ...hot.slice(0, 6).map(line),
    ].join("\n");
  }

  function askClaude(prompt) {
    const done = () => toast("Prompt copied. Paste it into Claude if it isn't already filled in.");
    (navigator.clipboard?.writeText(prompt) || Promise.reject()).then(done, () => toast("Opening Claude with your prompt."));
    window.open("https://claude.ai/new?q=" + encodeURIComponent(prompt), "_blank", "noopener");
  }


  /* ----------------------------------------------------------- singles --- */
  const openAttr = (r) => (r.kind === "single" ? `data-open-single="${esc(r.id)}"` : `data-open="${esc(r.id)}"`);
  const cardImg = (r, big) => (r.img ? `<img src="${esc(big ? r.img.replace(/_200w(\.\w+)$/, "_in_1000x1000$1") : r.img)}" alt="${esc(r.name)}" loading="lazy">` : `<div class="noimg">${esc(r.name)}</div>`);
  const sPts = (id, days) => seriesPts(id, days, state.singlesHistory);
  const whole$ = (v) => "$" + Math.round(v).toLocaleString();

  function cardSlab(r) {
    const holo = r.signal === "strong_buy";
    return `<button class="slab card-slab" data-open-single="${esc(r.id)}">
      <div class="slab-label${holo ? " holo" : ""}">
        <span class="slab-set">${esc(r.tierLabel)}</span>
        <span class="slab-name">${esc(r.name)}</span>
        <span class="grade g-${r.signal}"><b>${E.callLabel(r.signal, r.target)}</b><span>score ${r.score} · ${r.passes}/5 steps</span></span>
      </div>
      <div class="card-art">${cardImg(r)}</div>
      <div class="card-set">${r.lang === "ja" ? `<span class="lang-ja">JP</span> ` : ""}${esc(r.setName)}${r.number ? ` · ${esc(r.number)}` : ""}</div>
      <div class="prices">
        <div>Raw<strong class="price">${fmt$(r.price)}</strong></div>
        <div>Buy under<strong class="price">${fmt$(r.target)}</strong></div>
        <div>PSA 10<strong class="price">${fmt$(r.psa.price)}</strong></div>
      </div>
      <p class="slab-why">${esc(r.short)}</p>
      <div class="slab-foot"><span>${confPill(r)}</span><span class="foot-trend">30d ${pct(r.stats.ch30)} ${Charts.sparkline(sPts(r.id, 180))}</span></div>
    </button>`;
  }

  function inBand(r) {
    const b = settings().singles;
    return r.price >= b.budgetMin && r.price <= (state.sFilters.band === "sweet" ? b.sweetSpotMax : b.budgetMax);
  }

  function singlesTeaser() {
    if (!state.sRows.length) return "";
    const b = settings().singles;
    const inBudget = (r) => r.price >= b.budgetMin && r.price <= b.budgetMax;
    const rank = (a, z) => E.SIGNALS[a.signal].rank - E.SIGNALS[z.signal].rank || z.score - a.score;
    const buys = state.sRows.filter((r) => ["strong_buy", "buy"].includes(r.signal) && inBudget(r)).sort(rank);
    const queue = state.sRows.filter((r) => r.signal === "review" && inBudget(r)).sort((a, z) => E.SIGNALS[a.ruleSignal].rank - E.SIGNALS[z.ruleSignal].rank || z.score - a.score);
    if (buys.length) return `<section class="section"><div class="section-head"><h2>Singles that passed every check</h2><a class="small" href="#singles">All singles</a></div><div class="slabs cards">${buys.slice(0, 4).map(cardSlab).join("")}</div></section>`;
    if (!queue.length) return "";
    return `<section class="section"><div class="section-head"><h2>Singles waiting on the research check</h2><span class="muted small">${queue.length} in your budget pass the price rules — about 10 are checked a day</span></div><div class="slabs cards">${queue.slice(0, 4).map(cardSlab).join("")}</div></section>`;
  }

  const S_SORTS = {
    score: { label: "Best score", fn: (a, z) => E.SIGNALS[a.signal].rank - E.SIGNALS[z.signal].rank || z.score - a.score },
    value: { label: "Most under similar cards", fn: (a, z) => (z.ratio ?? 0) - (a.ratio ?? 0) },
    pullback: { label: "Biggest pullback", fn: (a, z) => (a.stats.high365 ? a.price / a.stats.high365 : 9) - (z.stats.high365 ? z.price / z.stats.high365 : 9) },
    price: { label: "Lowest price", fn: (a, z) => a.price - z.price },
  };

  function renderSingles() {
    const f = state.sFilters; const b = settings().singles;
    if (!state.singles) {
      $("#main").innerHTML = `<h1>Singles</h1><div class="empty" style="margin-top:16px">No singles data yet. It appears after the next daily price sync runs.</div>`;
      return;
    }
    const mons = [...new Set(state.sRows.map((r) => r.pokemon))].sort();
    const tiers = Object.entries(S.TIERS).filter(([k]) => state.sRows.some((r) => r.tier === k));
    $("#main").innerHTML = `
      <h1>Singles</h1>
      <p class="lede">Cards of your chase Pokémon, raw near-mint TCGplayer prices, scored for a 4+ year hold. “Buy under” is the most I'd pay for a raw copy today.${state.singles.psa10Date ? ` PSA 10 prices as of ${esc(state.singles.psa10Date)}.` : ""}</p>
      <div class="controls">
        <div class="seg" role="group" aria-label="Price range">
          <button data-band="sweet" aria-pressed="${f.band === "sweet"}">Sweet spot ${whole$(b.budgetMin)}–${whole$(b.sweetSpotMax)}</button>
          <button data-band="all" aria-pressed="${f.band === "all"}">Up to ${whole$(b.budgetMax)}</button>
        </div>
        <input type="search" id="sq" placeholder="Search card or set" value="${esc(f.q)}" aria-label="Search singles">
        <select id="slang" aria-label="Language"><option value="">English & Japanese</option><option value="en" ${f.lang === "en" ? "selected" : ""}>English</option><option value="ja" ${f.lang === "ja" ? "selected" : ""}>Japanese promos</option></select>
        <select id="smon" aria-label="Pokémon"><option value="">Any Pokémon</option>${mons.map((m) => `<option ${f.pokemon === m ? "selected" : ""}>${esc(m)}</option>`).join("")}</select>
        <select id="stier" aria-label="Rarity"><option value="">Any rarity</option>${tiers.map(([k, v]) => `<option value="${k}" ${f.tier === k ? "selected" : ""}>${esc(v.label)}</option>`).join("")}</select>
        <select id="ssig" aria-label="Signal"><option value="">All signals</option>${Object.entries(E.SIGNALS).map(([k, v]) => `<option value="${k}" ${f.signal === k ? "selected" : ""}>${v.label}</option>`).join("")}</select>
        <select id="ssort" aria-label="Sort">${Object.entries(S_SORTS).map(([k, v]) => `<option value="${k}" ${f.sort === k ? "selected" : ""}>${v.label}</option>`).join("")}</select>
      </div>
      <div id="sgrid"></div>`;
    const upd = () => { f.q = $("#sq").value; f.pokemon = $("#smon").value; f.tier = $("#stier").value; f.signal = $("#ssig").value; f.sort = $("#ssort").value; f.lang = $("#slang").value; f.limit = 48; drawSingles(); };
    ["#sq", "#slang", "#smon", "#stier", "#ssig", "#ssort"].forEach((x) => $(x).addEventListener("input", upd));
    document.querySelectorAll("[data-band]").forEach((x) => x.onclick = () => { f.band = x.dataset.band; f.limit = 48; renderSingles(); });
    drawSingles();
  }

  function drawSingles() {
    const f = state.sFilters; const q = f.q.trim().toLowerCase();
    const rows = state.sRows.filter((r) => inBand(r) && (!q || (r.name + " " + r.setName).toLowerCase().includes(q)) &&
      (!f.lang || r.lang === f.lang) && (!f.pokemon || r.pokemon === f.pokemon) && (!f.tier || r.tier === f.tier) && (!f.signal || r.signal === f.signal)).sort(S_SORTS[f.sort].fn);
    const buys = rows.filter((r) => r.signal === "strong_buy" || r.signal === "buy").length;
    const checkFirst = rows.filter((r) => r.signal === "verify").length;
    $("#sgrid").innerHTML = rows.length
      ? `<p class="small muted" style="margin:0 0 12px">${rows.length} cards · ${buys} buy${buys === 1 ? "" : "s"}${checkFirst ? ` · ${checkFirst} to check first (look like buys, but their long-run price isn't known yet)` : ""}${f.lang !== "en" && S.hiddenJp.length ? ` · ${S.hiddenJp.length} Japanese promo${S.hiddenJp.length === 1 ? "" : "s"} hidden because the same art was printed in English` : ""}</p>
         <div class="slabs cards">${rows.slice(0, f.limit).map(cardSlab).join("")}</div>
         ${rows.length > f.limit ? `<div class="more"><button class="btn" id="smore">Show ${Math.min(48, rows.length - f.limit)} more</button></div>` : ""}`
      : `<div class="empty">No cards match. Try the full budget range or clear a filter.</div>`;
    const m = $("#smore"); if (m) m.onclick = () => { f.limit += 48; drawSingles(); };
  }

  function openSingle(id) {
    const r = state.sById.get(String(id));
    if (!r) { location.hash = "#singles"; return; }
    const sheet = $("#sheet"), panel = $("#sheet-panel");
    const st = r.stats, b = settings().singles;
    const watched = state.watch.has(String(r.id));
    const lots = state.holdings[r.id] || [];
    const peers = state.sRows.filter((x) => x.pokemon === r.pokemon && x.tier === r.tier && x.era === r.era).sort((a, z) => z.price - a.price).slice(0, 8);
    const hasPsaHist = (state.singlesHistory.series["g:" + r.id] || []).length > 1;
    panel.innerHTML = `
      <div class="sheet-head">
        <div><div class="pset">${esc(r.setName)}${r.number ? ` · ${esc(r.number)}` : ""} · ${esc(r.tierLabel)}${r.sub ? ` · ${esc(r.sub)}` : ""}</div><h2 id="sheet-title">${esc(r.name)}</h2></div>
        <div style="display:flex;gap:4px"><button class="star" id="star" aria-pressed="${watched}" aria-label="Watch this card" title="Watch">★</button><button class="btn ghost" data-close aria-label="Close">Close</button></div>
      </div>
      <div class="sheet-body">
        <div class="card verdict">
          <div><span class="big grade g-${r.signal}" style="text-align:left"><b>${E.callLabel(r.signal, r.target)}</b></span>
          <p style="margin-top:8px">${r.target != null
            ? `Buy a raw copy under <strong>${fmt$(r.target)}</strong> — ${esc(r.targetWhy)}. Market is ${fmt$(r.price)} (${Math.abs(Math.round(r.gap)) === 0 ? "right at" : Math.abs(Math.round(r.gap)) + "% " + (r.gap > 0 ? "over" : "under")} target).`
            : `No buy-under price yet — ${esc(r.targetWhy)}. Market is ${fmt$(r.price)}.`}</p>
          <p class="small" style="margin:6px 0 0">${confPill(r)}</p></div>
          <div class="detail-art">${cardImg(r, true)}</div>
        </div>
        <div class="card" id="solds"></div>
        <div class="card">
          <div class="section-head" style="margin:0 0 8px"><h3 style="margin:0">Price history</h3>
            <div style="display:flex;gap:8px;flex-wrap:wrap">
              ${hasPsaHist ? `<div class="seg" role="group" aria-label="Copy">${[["raw", "Raw"], ["psa", "PSA 10"]].map(([k, l]) => `<button data-copy="${k}" aria-pressed="${state.sChart === k}">${l}</button>`).join("")}</div>` : ""}
              <div class="seg" role="group" aria-label="Range">${[["3m", 90], ["1y", 365], ["all", null]].map(([k]) => `<button data-range="${k}" aria-pressed="${state.range === k}">${k === "all" ? "All" : k.toUpperCase()}</button>`).join("")}</div>
            </div></div>
          <div id="chart"></div>
          <div class="legend" id="slegend"></div>
        </div>
        ${researchCard(r)}
        <div class="card"><h3>Why</h3><ul class="reasons">${r.reasons.map((x) => `<li>${esc(x)}</li>`).join("")}</ul></div>
        <div class="card"><h3>Five-step framework <span class="muted small">— passes ${r.passes} of 5</span></h3>
          <ol class="steps">${Object.entries(S.STEPS).map(([k, label]) => { const v = r.steps[k]; return `<li class="step-${v === true ? "pass" : v === false ? "fail" : "unknown"}"><span aria-hidden="true">${v === true ? "✓" : v === false ? "✗" : "?"}</span> <strong>${esc(label)}</strong> <span class="sr-only">${v === true ? "passes" : v === false ? "fails" : "unknown"}</span></li>`; }).join("")}</ol>
          <p class="small muted" style="margin:8px 0 0">A Buy needs ${settings().singles.framework?.minPasses ?? 3} of 5 and must not fail the ceiling; a Strong buy passes all five. Price is the final filter either way.</p>
        </div>
        <div class="card"><h3>Investor checklist</h3>
          <table class="pillars"><tbody>${Object.entries(S.PILLARS).map(([k, p]) => `<tr><th scope="row">${esc(p.label)} <span class="muted small">${Math.round(p.w * 100)}% · ${esc(p.what)}</span></th><td class="num">${r.pillars[k]}</td><td class="bar-cell"><span class="pbar"><i style="width:${r.pillars[k]}%"></i></span></td></tr>`).join("")}
            <tr class="total"><th scope="row">Score</th><td class="num">${r.score}</td><td></td></tr></tbody></table>
          <ul class="checks" style="margin-top:12px">${r.checks.map((c) => `<li><span aria-hidden="true">${c.ok ? "✓" : "✗"}</span><span class="sr-only">${c.ok ? "Checked:" : "Missing:"}</span> ${esc(c.label)}</li>`).join("")}</ul>
          ${r.checks.some((c) => !c.ok && ["range", "sold", "pop", "reprint", "psa9"].includes(c.k)) ? `<p class="small muted" style="margin:10px 0 0">Researched facts live in <code>data/card_facts.json</code> (card id <code>${esc(r.id)}</code>). Record them with <code>python scripts/card_facts.py set ${esc(r.id)} low=PRICE@DATE high=PRICE@DATE sold=LO-HI …</code> — Ask Claude lists them at the end of its answer.</p>` : ""}
        </div>
        <div class="card"><h3>Numbers</h3><div class="kv">
          <div>Raw market<strong>${fmt$(r.price)}</strong></div><div>TCGplayer low<strong>${fmt$(r.low)}</strong></div>
          <div>PSA 10<strong>${fmt$(r.psa.price)}</strong></div><div>PSA 10 ÷ raw<strong>${r.psa.price ? (r.psa.price / r.price).toFixed(1) + "×" : "—"}</strong></div>
          <div>30 days<strong>${pct(st.ch30)}</strong></div><div>90 days<strong>${pct(st.ch90)}</strong></div>
          <div>90-day low<strong>${fmt$(st.low90)}</strong></div><div>1-year high<strong>${fmt$(st.high365)}</strong></div>
          <div>Long-run low<strong>${fmt$(r.lowAll)}</strong></div><div>Long-run high<strong>${fmt$(r.highAll)}</strong></div>
          <div>PSA 9<strong>${fmt$(r.psa9)}</strong></div><div>Gem rate<strong>${r.gem != null ? Math.round(r.gem * 100) + "%" : "—"}</strong></div>
          <div>Like-for-like<strong>${r.fair ? fmt$(r.fair.value) : "—"}</strong></div><div>Setmates median<strong>${r.mates ? fmt$(r.mates.median) : "—"}</strong></div>
          <div>Break-even sale<strong>${fmt$(r.breakeven)}</strong></div><div>Released<strong>${esc(r.release || "—")}</strong></div>
        </div></div>
        ${peers.length > 1 ? `<div class="card"><h3>Similar cards you're tracking</h3>
          <p class="small muted" style="margin:0 0 8px">${esc(r.pokemon)} · ${esc(r.tierLabel)} · ${esc(r.eraLabel)}${r.fair ? `. Like-for-like median: ${fmt$(r.fair.value)}` : ""}</p>
          <table class="peers"><tbody>${peers.map((x) => `<tr class="${x.id === r.id ? "me" : ""}" data-open-single="${esc(x.id)}"><td>${esc(x.name)} <span class="muted small">${esc(x.setName)}</span></td><td class="num">${fmt$(x.price)}</td><td>${sigPill(x.signal, x.target)}</td></tr>`).join("")}</tbody></table>
        </div>` : ""}
        <div class="card"><h3>Your collection</h3>
          ${(() => { const own = (C.S.col?.items || []).filter((x) => String(x.id) === String(r.id)); return own.length ? `<p class="small" style="margin:0 0 8px">You have ${own.reduce((a, x) => a + x.qty, 0)} (${own.map((x) => `${x.qty}${x.grade ? " " + esc(x.grade) : C.condOf(x) ? " " + esc(C.condOf(x)) : ""}${x.cost != null ? " @ " + fmt$(x.cost) : ""}`).join(", ")}). Edit them on the <a href="#collection">Collection</a> tab.</p>` : ""; })()}
          <div class="actions"><button class="btn" id="addcol">Add to collection</button></div>
        </div>
        <div class="actions">
          <button class="btn primary" id="ask">Ask Claude for a second opinion</button>
          ${r.url ? `<a class="btn" href="${esc(r.url)}" target="_blank" rel="noopener">Open on TCGplayer</a>` : ""}
        </div>
      </div>`;
    const draw = () => {
      const days = { "3m": 90, "1y": 365, all: null }[state.range];
      const psa = state.sChart === "psa" && hasPsaHist;
      const refs = !psa && r.target != null ? [{ value: r.target, label: "Buy " + fmt$(r.target), cls: "series-target" }] : [];
      Charts.priceChart($("#chart"), sPts(psa ? "g:" + r.id : r.id, days), refs);
      $("#slegend").innerHTML = psa ? "<span>PSA 10 price (Scrydex)</span>" : `<span>Raw near-mint price</span>${refs.length ? '<span class="l-target">Buy under</span>' : ""}`;
    };
    if (sheet.getAttribute("aria-hidden") !== "false") { sheet.setAttribute("aria-hidden", "false"); document.body.style.overflow = "hidden"; panel.querySelector("[data-close]").focus(); }
    draw();
    panel.querySelectorAll("[data-range]").forEach((x) => x.onclick = () => { state.range = x.dataset.range; panel.querySelectorAll("[data-range]").forEach((y) => y.setAttribute("aria-pressed", y === x)); draw(); });
    panel.querySelectorAll("[data-copy]").forEach((x) => x.onclick = () => { state.sChart = x.dataset.copy; panel.querySelectorAll("[data-copy]").forEach((y) => y.setAttribute("aria-pressed", y === x)); draw(); });
    $("#star").onclick = (e) => {
      const k = String(r.id); state.watch.has(k) ? state.watch.delete(k) : state.watch.add(k); store.set(LS.watch, [...state.watch]);
      e.currentTarget.setAttribute("aria-pressed", state.watch.has(k)); toast(state.watch.has(k) ? "Added to watchlist." : "Removed from watchlist.");
    };
    $("#addcol").onclick = () => openCollectionAdd({ pick: { lang: r.lang === "ja" ? "ja" : "en", id: r.id } });
    panel.querySelectorAll("[data-rmlot]").forEach((x) => x.onclick = () => { state.holdings[r.id].splice(+x.dataset.rmlot, 1); if (!state.holdings[r.id].length) delete state.holdings[r.id]; store.set(LS.hold, state.holdings); openSingle(r.id); });
    $("#ask").onclick = () => askClaude(S.claudePrompt(r, state.singles.priceDate, b));
    window.Solds.mount($("#solds"), { id: r.id, name: r.name, number: r.number, set: r.setName, lang: r.lang, reverse: /reverse/i.test(r.sub || ""), cap: ["strong_buy", "buy", "accumulate"].includes(r.signal) ? r.target : null });
  }

  /* ---------------------------------------------------------- products --- */
  function renderProducts() {
    const f = state.filters; f.limit = 40;
    const types = [...new Set(state.rows.map((r) => r.type))];
    const mons = settings().chasePokemon.map((c) => c.name);
    $("#main").innerHTML = `
      <h1>All tracked sealed</h1>
      <p class="lede">${state.rows.length} products across ${state.meta.sets.length} chase sets. Click any row for the full read.${state.solds ? ` “eBay sold” is the middle price of recent eBay sales and how far it is from market. ${SOLD_BY}.` : ""}</p>
      <div class="controls">
        <input type="search" id="q" placeholder="Search product or set" value="${esc(f.q)}" aria-label="Search">
        <select id="ftype" aria-label="Format"><option value="">All formats</option>${types.map((t) => `<option value="${t}" ${f.type === t ? "selected" : ""}>${E.TYPE_LABEL[t] || t}</option>`).join("")}</select>
        <select id="fsig" aria-label="Signal"><option value="">All signals</option>${Object.entries(E.SIGNALS).filter(([k]) => k !== "verify" && k !== "unchecked").map(([k, v]) => `<option value="${k}" ${f.signal === k ? "selected" : ""}>${v.label}</option>`).join("")}</select>
        <select id="fmon" aria-label="Chase Pokémon"><option value="">Any chase Pokémon</option>${mons.map((m) => `<option ${f.pokemon === m ? "selected" : ""}>${esc(m)}</option>`).join("")}</select>
      </div>
      <div id="ptable"></div>`;
    const upd = () => { f.q = $("#q").value; f.type = $("#ftype").value; f.signal = $("#fsig").value; f.pokemon = $("#fmon").value; f.limit = 40; drawTable(); };
    ["#q", "#ftype", "#fsig", "#fmon"].forEach((s) => $(s).addEventListener("input", upd));
    drawTable();
  }

  const COLS = [
    { k: "name", label: "Product", get: (r) => r.name },
    { k: "price", label: "Market", num: true, get: (r) => r.price },
    { k: "ebay", label: "eBay sold", num: true, get: (r) => soldOf(r, "ebay")?.diff ?? -999 },
    { k: "target", label: "Buy under", num: true, get: (r) => r.target },
    { k: "gap", label: "vs target", num: true, get: (r) => r.gap ?? 999 },
    { k: "ch30", label: "30d", num: true, get: (r) => r.stats.ch30 ?? -999 },
    { k: "ch365", label: "1y", num: true, get: (r) => r.stats.ch365 ?? -999 },
    { k: "mult", label: "× retail", num: true, get: (r) => r.mult ?? 0 },
    { k: "rank", label: "Signal", get: (r) => E.SIGNALS[r.signal].rank * 1000 - r.score },
    { k: "score", label: "Score", num: true, get: (r) => r.score },
  ];

  function filtered() {
    const f = state.filters; const q = f.q.trim().toLowerCase();
    let rows = state.rows.filter((r) =>
      (!q || (r.name + " " + r.set.name).toLowerCase().includes(q)) && (!f.type || r.type === f.type) && (!f.signal || r.signal === f.signal) &&
      (!f.pokemon || (r.chaseInfo.iconic || []).some((c) => c.pokemon === f.pokemon) || r.chaseInfo.pokemon === f.pokemon));
    const col = COLS.find((c) => c.k === f.sort) || COLS.find((c) => c.k === "rank");
    rows.sort((a, b) => { const x = col.get(a), y = col.get(b); return (typeof x === "string" ? x.localeCompare(y) : x - y) * f.dir; });
    return rows;
  }

  function drawTable() {
    const all = filtered(), f = state.filters, rows = all.slice(0, f.limit), left = all.length - rows.length;
    const head = COLS.map((c) => `<th class="${c.num ? "num" : ""}" ${f.sort === c.k ? `aria-sort="${f.dir > 0 ? "ascending" : "descending"}"` : ""}><button data-sort="${c.k}">${c.label}</button></th>`).join("");
    const body = rows.map((r) => `<tr data-open="${esc(r.id)}">
        <td><div class="pname">${esc(r.name)}</div><div class="pset">${esc(r.set.name)} · ${esc(E.TYPE_LABEL[r.type])}</div></td>
        <td class="num">${fmt$(r.price)}</td><td class="num">${((x) => (x ? `${fmt$(x.v)}<div class="small muted">${soldDiff(x)}</div>` : '<span class="muted">—</span>'))(soldOf(r, "ebay"))}</td><td class="num">${fmt$(r.target)}</td><td class="num">${pct(r.gap)}</td>
        <td class="num">${pct(r.stats.ch30)}</td><td class="num">${pct(r.stats.ch365)}</td><td class="num">${r.mult ? r.mult.toFixed(2) + "×" : "—"}</td>
        <td>${sigPill(r.signal, r.target)}<div>${confPill(r)}</div></td><td class="num">${r.score}<span class="score-bar"><span style="width:${r.score}%"></span></span></td></tr>`).join("");
    const list = rows.map((r) => `<div class="list-item" data-open="${esc(r.id)}" role="button" tabindex="0">
        <div><div class="pname">${esc(r.name)}</div><div class="pset">${esc(r.set.name)}</div></div>
        <div style="text-align:right"><strong class="price">${fmt$(r.price)}</strong><div class="small muted">under ${fmt$(r.target)}</div>${((x) => (x ? `<div class="small muted">eBay ${fmt$(x.v)} (${soldDiff(x)})</div>` : ""))(soldOf(r, "ebay"))}</div>
        <div>${sigPill(r.signal, r.target)} ${confPill(r)}</div><div class="small" style="text-align:right">30d ${pct(r.stats.ch30)}</div></div>`).join("");
    $("#ptable").innerHTML = rows.length
      ? `<div class="table-wrap collapsible"><table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div><div class="list list-wrap">${list}</div>
         <div class="more"><span class="small muted">Showing ${rows.length.toLocaleString()} of ${all.length.toLocaleString()}</span>${left ? `<button class="btn" id="pmore">Show ${Math.min(40, left)} more</button>` : ""}</div>`
      : `<div class="empty">No products match those filters.</div>`;
    $("#ptable").querySelectorAll("[data-sort]").forEach((b) => b.onclick = () => { const k = b.dataset.sort; if (f.sort === k) f.dir *= -1; else { f.sort = k; f.dir = k === "rank" || k === "name" ? 1 : -1; } f.limit = 40; drawTable(); });
    const m = $("#pmore");
    if (m) m.onclick = () => {
      const from = f.limit; f.limit += 40; drawTable();
      const next = $("#ptable").querySelectorAll(".list-item")[from]; // the first new row on a phone; the button again on desktop, where rows don't take focus
      (next?.offsetParent ? next : $("#pmore"))?.focus({ preventScroll: true });
    };
  }

  /* -------------------------------------------------------------- sets --- */
  function renderSets() {
    const sets = new Map();
    for (const r of state.rows) sets.set(r.set.id, r.set);
    const list = [...sets.values()].sort((a, b) => b.chase.score - a.chase.score);
    const best = (s) => state.rows.filter((r) => r.set.id === s.id).sort((a, b) => E.SIGNALS[a.signal].rank - E.SIGNALS[b.signal].rank || b.score - a.score)[0];
    $("#main").innerHTML = `
      <h1>Chase sets</h1>
      <p class="lede">Sets where a card from your chase list sells for at least $${state.config.tracking.minChaseCardPrice}. Chase score blends the strongest chase card, how many big hits there are, and the depth of the top 10 singles.</p>
      <div class="table-wrap" style="margin-top:16px"><table>
        <thead><tr><th>Set</th><th>Released</th><th>Phase</th><th class="num">Chase score</th><th>Top chase cards</th><th class="num">Chase singles 90d</th><th>Best sealed call</th></tr></thead>
        <tbody>${list.map((s) => { const b = best(s); return `<tr ${b ? `data-open="${esc(b.id)}"` : ""}>
          <td class="pname">${esc(s.name)}${s.kind === "catchall" ? '<div class="small muted">Catch-all group, not a set — products are scored one by one</div>' : ""}</td><td style="white-space:nowrap">${esc(s.release || "—")}</td><td>${s.kind === "catchall" ? '<span class="muted">—</span>' : esc(E.PHASES[s.phase].label)}</td>
          <td class="num">${s.kind === "catchall" ? '<span class="muted">—</span>' : `${s.chase.score.toFixed(0)} <span class="muted small">${s.chase.tier}</span>`}</td>
          <td class="small">${s.kind === "catchall" ? '<span class="muted">Not one set\'s cards</span>' : s.chase.iconic.slice(0, 3).map((c) => `${esc(c.name)} <span class="muted">${fmt$(c.price)}</span>`).join("<br>") || '<span class="muted">none from your list</span>'}</td>
          <td class="num">${pct(s.singlesStats.ch90)}</td><td>${b ? `${sigPill(b.signal, b.target)}<div class="small muted">${esc(E.TYPE_LABEL[b.type])}</div>` : ""}</td></tr>`; }).join("")}</tbody>
      </table></div>`;
  }

  /* --------------------------------------------------------- portfolio --- */
  function renderPortfolio() {
    const ids = new Set([...state.watch, ...Object.keys(state.holdings)]);
    const rows = [...ids].map((id) => anyById(id)).filter(Boolean);
    let cost = 0, value = 0;
    const holdRows = rows.filter((r) => (state.holdings[r.id] || []).length).map((r) => {
      const lots = state.holdings[r.id]; const qty = lots.reduce((a, l) => a + l.qty, 0); const c = lots.reduce((a, l) => a + l.qty * l.cost, 0);
      cost += c; value += qty * r.price; return { r, qty, c, v: qty * r.price };
    });
    const watchRows = rows.filter((r) => state.watch.has(String(r.id)));
    $("#main").innerHTML = `
      <h1>Watchlist</h1>
      <p class="lede">Your watchlist lives in this browser only. What you own is now in <a href="#collection">Collection</a>, saved privately and synced between devices.</p>
      <div class="controls"><button class="btn" id="exp">Export backup</button><label class="btn">Import backup<input type="file" id="imp" accept="application/json" hidden></label></div>
      <section class="section">
        ${watchRows.length ? `<div class="slabs">${watchRows.filter((r) => r.kind !== "single").map(slab).join("")}</div>${watchRows.some((r) => r.kind === "single") ? `<div class="slabs cards" style="margin-top:16px">${watchRows.filter((r) => r.kind === "single").map(cardSlab).join("")}</div>` : ""}` : `<div class="empty">Star products from their detail view to watch them. Watched items that drop under target show at the top of Picks.</div>`}
      </section>`;
    $("#exp").onclick = () => {
      const blob = new Blob([JSON.stringify({ watch: [...state.watch], holdings: state.holdings, settings: store.get(LS.settings, {}) }, null, 1)], { type: "application/json" });
      const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = `sealed-vault-backup-${state.meta.priceDate}.json`; a.click();
    };
    $("#imp").onchange = async (e) => {
      try {
        const j = JSON.parse(await e.target.files[0].text());
        state.watch = new Set(j.watch || []); state.holdings = j.holdings || {};
        store.set(LS.watch, [...state.watch]); store.set(LS.hold, state.holdings); if (j.settings) store.set(LS.settings, j.settings);
        recompute(); renderPortfolio(); toast("Backup imported.");
      } catch { toast("That file isn't a Sealed Vault backup."); }
    };
  }

  /* -------------------------------------------------------- collection --- */
  const C = window.Collection;
  const colCtx = () => ({ psa10: state.singles?.psa10 || {}, conditionMultipliers: state.config?.collection?.conditionMultipliers || null, publicSeries: (id) => state.history?.series?.[String(id)] || state.singlesHistory?.series?.[String(id)] || null });
  const GRADES = ["", ...["PSA 10", "PSA 9", "PSA 8", "PSA 7"], ...["TAG", "CGC", "BGS"].flatMap((g) => ["10", "9.5", "9", "8.5", "8", "7.5", "7"].map((n) => `${g} ${n}`)), "Other graded"];
  const langBadge = (l) => (l === "ja" ? '<span class="lang-ja">JP</span> ' : "");
  let colLoaded = false;

  async function renderCollection() {
    const main = $("#main");
    if (!C.conf()) { renderCollectionSetup(); return; }
    if (!colLoaded) {
      main.innerHTML = `<h1>Collection</h1><p class="lede">Loading your collection…</p>`;
      colLoaded = true;
      await Promise.all([C.loadCollection(), C.loadCatalog("en")]);
      if ((C.S.col?.items || []).some((i) => i.lang === "ja")) await C.loadCatalog("ja");
      if ($("#main").dataset.view === "collection") renderCollection();
      return;
    }
    const items = C.S.col?.items || [];
    const ctx = colCtx();
    const t = C.totals(items, ctx);
    const q = (state.colQ || "").toLowerCase();
    const shown = items.filter((it) => !q || `${it.name} ${it.number || ""} ${it.set || ""}`.toLowerCase().includes(q));
    // Group by set (TCGplayer group), oldest set first; cards by number, sealed after cards.
    const sets = new Map();
    for (const it of shown) {
      const k = `${it.lang || "en"}:${it.groupId}`;
      const g = C.S.catalog[it.lang || "en"]?.groups.get(Number(it.groupId));
      if (!sets.has(k)) sets.set(k, { name: g?.name || it.set || "Unknown set", release: g?.release || "", lang: it.lang || "en", items: [] });
      sets.get(k).items.push(it);
    }
    const nk = (it) => { const k = C.numKey(it.number); return k ? `${k.pre}${String(k.n).padStart(4, "0")}${k.suf}` : "zzzz"; };
    const setList = [...sets.values()].sort((a, b) => (a.release || "9999").localeCompare(b.release || "9999") || a.name.localeCompare(b.name));
    for (const s of setList) s.items.sort((a, b) => (a.kind === b.kind ? 0 : a.kind === "sealed" ? 1 : -1) || nk(a).localeCompare(nk(b)) || a.name.localeCompare(b.name));
    const profitPct = t.cost > 0 ? (t.profit / t.cost) * 100 : null;
    const oldLots = Object.values(state.holdings || {}).reduce((a, l) => a + l.length, 0);
    main.innerHTML = `
      <div class="section-head" style="margin-top:0"><h1 style="margin:0">Collection</h1>
        <div class="actions"><button class="btn primary" id="col-add">Add cards or sealed</button><button class="btn" id="col-refresh" title="Reload from GitHub">Refresh</button></div></div>
      ${C.S.error ? `<div class="card warn-card" role="alert" style="margin-top:12px">${esc(C.S.error)}</div>` : ""}
      <div class="kv col-totals" style="margin-top:14px">
        <div>Market value<strong>${fmt$(t.value)}</strong></div>
        <div>You paid<strong>${fmt$(t.cost)}</strong></div>
        <div>Profit<strong class="${t.profit >= 0 ? "up" : "down"}">${t.profit >= 0 ? "+" : "−"}${fmt$(Math.abs(t.profit))}${profitPct != null ? ` <span class="small">(${fmtPct(profitPct)})</span>` : ""}</strong></div>
        <div>Items<strong>${items.reduce((a, i) => a + i.qty, 0)}</strong></div>
        ${t.sealedPaid > 0 ? `<div>Sealed: paid → now<strong>${fmt$(t.sealedPaid)} → ${fmt$(t.sealedValue)}</strong></div>` : ""}
      </div>
      <p class="small muted" style="margin:8px 0 0">Cards with no price entered count as pulled ($0 cost).${t.sealedNoCost ? ` <strong>${t.sealedNoCost} sealed item${t.sealedNoCost === 1 ? " has" : "s have"} no price paid</strong> — left out of profit until you add it.` : ""}${t.missing ? ` ${t.missing} item${t.missing === 1 ? " has" : "s have"} no market price on TCGplayer.` : ""}</p>
      ${oldLots ? `<div class="card" style="margin-top:12px"><p style="margin:0 0 8px">${oldLots} holding${oldLots === 1 ? "" : "s"} from the old “My vault” list are saved in this browser only.</p><button class="btn" id="col-import">Move them into your collection</button></div>` : ""}
      ${items.length ? `<div class="card" style="margin-top:16px">
        <div class="section-head" style="margin:0 0 8px"><h3 style="margin:0">Value over time</h3>
          <div class="seg" role="group" aria-label="What to chart"><button data-cv="all" aria-pressed="${state.colChart !== "added"}">What it's all worth</button><button data-cv="added" aria-pressed="${state.colChart === "added"}">Since I added each</button></div></div>
        <div id="col-chart"></div>
        <p class="small muted" style="margin:6px 0 0">Market value of what's in your collection now, from daily prices. Graded items are left out of the chart. Items without older prices count at their first known price.</p>
      </div>` : ""}
      <div class="controls" style="margin-top:16px"><input type="search" id="col-q" placeholder="Search your collection" value="${esc(state.colQ || "")}" aria-label="Search your collection"></div>
      ${items.length ? setList.map((s) => {
        const sv = s.items.reduce((a, it) => a + (C.itemValue(it, ctx).total || 0), 0);
        return `<section class="col-set"><div class="section-head"><h2>${langBadge(s.lang)}${esc(s.name)} <span class="muted small">${esc((s.release || "").slice(0, 4))}</span></h2><span class="small">${s.items.reduce((a, i) => a + i.qty, 0)} · ${fmt$(sv)}</span></div>
          <div class="table-wrap"><table class="col-table"><thead><tr><th>Item</th><th class="num">Qty</th><th class="num">Paid each</th><th class="num">Market each</th><th class="num">Value</th><th class="num">Gain</th></tr></thead><tbody>
          ${s.items.map((it) => { const v = C.itemValue(it, ctx), cb = C.costBasis(it); const gain = v.total != null && cb.known ? v.total - cb.total : null;
            return `<tr class="col-row" data-col-edit="${esc(it.uid)}" tabindex="0"><td><div class="col-item"><img src="${C.IMG(it.id)}" alt="" loading="lazy"><div><div class="pname">${esc(it.name)}</div><div class="pset">${it.number ? esc(it.number) + " · " : ""}${esc(it.kind === "sealed" ? "Sealed" : it.sub || "")}${it.grade ? ` · <strong>${esc(it.grade)}</strong>` : ""}${C.condOf(it) ? ` · <span class="cond cond-${esc(C.condOf(it))}">${esc(C.condOf(it))}</span>` : ""}</div></div></div></td>
              <td class="num">${it.qty}</td><td class="num">${it.cost != null ? fmt$(it.cost) : it.kind === "single" ? '<span class="muted">pulled</span>' : '<span class="down small">add price</span>'}</td>
              <td class="num">${v.unit != null ? fmt$(v.unit) : "—"}${v.how !== "market" ? `<div class="muted small">${esc(v.how)}</div>` : ""}</td><td class="num">${v.total != null ? fmt$(v.total) : "—"}</td>
              <td class="num">${gain == null ? "—" : `<span class="${gain >= 0 ? "up" : "down"}">${gain >= 0 ? "+" : "−"}${fmt$(Math.abs(gain))}</span>`}</td></tr>`; }).join("")}
          </tbody></table></div></section>`; }).join("") : `<div class="empty">Nothing here yet. Use “Add cards or sealed” to search, or scan a card with your phone's camera.</div>`}
      <p class="small muted" style="margin-top:20px">Saved to <code>${esc(C.conf().repo)}</code> (private). <button class="btn ghost small" id="col-setup">Connection settings</button></p>`;
    $("#col-add").onclick = () => openCollectionAdd();
    $("#col-refresh").onclick = async () => { colLoaded = false; await C.loadCollection(true); renderCollection(); };
    $("#col-setup").onclick = () => renderCollectionSetup();
    $("#col-q").oninput = (e) => { state.colQ = e.target.value; const pos = e.target.selectionStart; renderCollection(); const n = $("#col-q"); n.focus(); n.setSelectionRange(pos, pos); };
    document.querySelectorAll("[data-col-edit]").forEach((tr) => { tr.onclick = () => openCollectionEdit(tr.dataset.colEdit); tr.onkeydown = (e) => { if (e.key === "Enter") tr.click(); }; });
    document.querySelectorAll("[data-cv]").forEach((b) => b.onclick = () => { state.colChart = b.dataset.cv; renderCollection(); });
    if ($("#col-import")) $("#col-import").onclick = importOldHoldings;
    if (items.length) Charts.priceChart($("#col-chart"), C.valueSeries(items, ctx, state.colChart === "added"), []);
  }
  window.addEventListener("collection:history", () => { if ($("#main").dataset.view === "collection") renderCollection(); });

  async function importOldHoldings() {
    const add = [];
    for (const [id, lots] of Object.entries(state.holdings || {})) {
      const r = anyById(id); if (!r) continue;
      for (const l of lots) add.push({ uid: (l.uid ||= C.uid()), id: Number(id), lang: r.lang === "ja" ? "ja" : "en", kind: r.kind === "single" ? "single" : "sealed", groupId: r.kind === "single" ? (r.groupId ?? null) : r.groupId ?? r.set?.id, name: r.name, number: r.number || "", set: r.group || r.set?.name || "", sub: r.sub || null, qty: l.qty, cost: l.cost ?? null, grade: null, added: l.date || C.today(), note: l.note || "" });
    }
    // Fill missing group ids from the catalog.
    await C.loadCatalog("en"); await C.loadCatalog("ja");
    for (const a of add) { const c = C.catItem(a); if (c) { a.groupId = c.gid; a.set = c.set; } }
    store.set(LS.hold, state.holdings); // each lot keeps its id, so a second try doesn't add it twice
    const ok = await C.mutate((col) => col.items.push(...add.filter((a) => !col.items.some((x) => x.uid === a.uid))), `Import ${add.length} holdings`);
    if (ok) { state.holdings = {}; store.set(LS.hold, {}); }
    toast(ok ? `Moved ${add.length} holdings into your collection.` : "Couldn't save to GitHub. Try again; nothing is added twice.");
    renderCollection();
  }

  function renderCollectionSetup() {
    const c = C.conf() || {};
    $("#main").innerHTML = `
      <h1>Collection</h1>
      <p class="lede">Your collection is saved in a <strong>private</strong> GitHub repo, so nobody visiting this site can see what you own or what you paid. One-time setup, about five minutes:</p>
      <div class="card" style="margin-top:16px"><ol class="setup-steps">
        <li><strong>Create a private repo.</strong> <a href="https://github.com/new?name=sealed-vault-collection&visibility=private" target="_blank" rel="noopener">Open github.com/new</a>, name it <code>sealed-vault-collection</code>, choose <strong>Private</strong>, and create it.</li>
        <li><strong>Create a token.</strong> <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener">Open the fine-grained token page</a>. Name it “Sealed Vault”, pick an expiration (up to a year), under <em>Repository access</em> choose <strong>Only select repositories</strong> → <code>sealed-vault-collection</code>, and under <em>Permissions → Repository permissions</em> set <strong>Contents: Read and write</strong>. Generate it and copy it.</li>
        <li><strong>Paste it below</strong> and press Connect. Do the same on your phone (or on your computer) — the token is only kept in the browser you paste it into.</li>
        <li><strong>Turn on daily value history.</strong> In <a href="https://github.com/JWilliamson25/sealed-vault/settings/secrets/actions/new" target="_blank" rel="noopener">sealed-vault → Settings → Secrets and variables → Actions</a>, add a secret named <code>COLLECTION_TOKEN</code> with the same token. ${c.repo && c.repo !== C.DEFAULT_REPO ? `Since your repo isn't the default name, also add a <em>variable</em> <code>COLLECTION_REPO</code> = <code>${esc(c.repo)}</code>.` : ""}</li>
      </ol></div>
      <div class="card" style="margin-top:16px"><div class="form-grid">
        <label class="field">Private repo (owner/name)<input id="cs-repo" value="${esc(c.repo || C.DEFAULT_REPO)}" autocomplete="off" spellcheck="false"></label>
        <label class="field">Token<input id="cs-token" type="password" value="${esc(c.token || "")}" autocomplete="off" spellcheck="false" placeholder="github_pat_…"></label>
      </div>
      <div class="actions" style="margin-top:12px"><button class="btn primary" id="cs-save">Connect</button>${c.token ? '<button class="btn" id="cs-forget">Forget on this device</button>' : ""}${C.conf() ? '<button class="btn ghost" id="cs-back">Back to collection</button>' : ""}</div>
      <p class="small muted" style="margin:10px 0 0" id="cs-msg"></p></div>`;
    $("#cs-save").onclick = async () => {
      const repo = $("#cs-repo").value.trim().replace(/^https:\/\/github\.com\//, "").replace(/\/$/, ""), token = $("#cs-token").value.trim();
      if (!/^[\w.-]+\/[\w.-]+$/.test(repo) || !token) { $("#cs-msg").textContent = "Enter the repo as owner/name and paste the token."; return; }
      $("#cs-msg").textContent = "Checking…";
      const prev = C.conf(); C.setConf({ repo, token });
      try {
        const { json } = await C.readFile("collection.json");
        if (!json) await C.mutate(() => {}, "Start collection");
        colLoaded = false; toast("Connected."); renderCollection();
      } catch (e) {
        if (prev) C.setConf(prev); else C.clearConf();
        $("#cs-msg").textContent = e.status === 401 ? "GitHub refused that token. Copy it again (it starts with github_pat_)." : e.status === 403 ? "That token can't use this repo. Give it Contents: Read and write on the repo." : `Couldn't reach the repo (${e.message}). Check the name and that the token has access to it.`;
      }
    };
    if ($("#cs-forget")) $("#cs-forget").onclick = () => { const n = C.unsavedCount(); if (n && !confirm(`${n} item${n === 1 ? " has a change" : "s have changes"} not on GitHub yet. Forgetting the token loses ${n === 1 ? "it" : "them"}. Go on?`)) return; C.clearConf(); colLoaded = false; toast("Token removed from this device."); renderCollectionSetup(); };
    if ($("#cs-back")) $("#cs-back").onclick = () => renderCollection();
  }

  /* add / scan / edit sheet */
  function showSheet(html) {
    const sheet = $("#sheet"), panel = $("#sheet-panel");
    panel.innerHTML = html;
    if (sheet.getAttribute("aria-hidden") !== "false") { sheet.setAttribute("aria-hidden", "false"); document.body.style.overflow = "hidden"; }
    return panel;
  }
  function hideSheet() { const sheet = $("#sheet"); sheet.setAttribute("aria-hidden", "true"); document.body.style.overflow = ""; }

  function resultList(list) {
    if (!list.length) return `<p class="muted small">No matches. Try fewer words, or the card number like <code>TG06</code> or <code>4/102</code>.</p>`;
    return `<div class="pick-list">${list.map((it) => `<button class="pick" data-pick="${esc(it.lang)}:${esc(it.id)}">
      <img src="${C.IMG(it.id)}" alt="" loading="lazy"><span class="pick-text"><span class="pname">${langBadge(it.lang)}${esc(it.name)}</span>
      <span class="pset">${esc(it.set)}${it.number ? ` · ${esc(it.number)}` : ""}${it.kind === "p" ? " · Sealed" : ""}</span></span>
      <span class="price">${it.best != null ? fmt$(it.best) : "—"}</span></button>`).join("")}</div>`;
  }

  async function openCollectionAdd(opts = {}) {
    if (!C.conf()) { location.hash = "#collection"; toast("Set up your collection first."); return; }
    const st = state.colAdd ||= { mode: "search", q: "", lang: "en", kind: "all" };
    const panel = showSheet(`
      <div class="sheet-head"><div><h2 id="sheet-title">Add to collection</h2></div><button class="btn ghost" id="ca-close" aria-label="Close">Close</button></div>
      <div class="sheet-body">
        <div class="seg" role="group" aria-label="How to add"><button data-mode="search" aria-pressed="${st.mode === "search"}">Search</button><button data-mode="scan" aria-pressed="${st.mode === "scan"}">Scan a card</button></div>
        <div id="ca-body" style="margin-top:12px"></div>
      </div>`);
    panel.querySelector("#ca-close").onclick = () => { hideSheet(); if ($("#main").dataset.view === "collection") renderCollection(); };
    panel.querySelectorAll("[data-mode]").forEach((b) => b.onclick = () => { st.mode = b.dataset.mode; openCollectionAdd(); });
    const body = panel.querySelector("#ca-body");
    if (opts.pick) { await C.loadCatalog(opts.pick.lang); const it = C.S.catalog[opts.pick.lang]?.byId.get(Number(opts.pick.id)); if (it) return itemForm(body, it, null); }
    if (st.mode === "search") {
      body.innerHTML = `<div class="controls" style="margin:0">
          <input type="search" id="ca-q" placeholder="Name, number or set — e.g. gengar tg06, charizard delta, 151 booster box" value="${esc(st.q)}" aria-label="Search for a card or product" style="flex:1 1 260px">
          <select id="ca-lang" aria-label="Language"><option value="en" ${st.lang === "en" ? "selected" : ""}>English</option><option value="ja" ${st.lang === "ja" ? "selected" : ""}>Japanese</option><option value="both" ${st.lang === "both" ? "selected" : ""}>Both</option></select>
          <select id="ca-kind" aria-label="Type"><option value="all">Cards & sealed</option><option value="single" ${st.kind === "single" ? "selected" : ""}>Cards</option><option value="sealed" ${st.kind === "sealed" ? "selected" : ""}>Sealed</option></select></div>
        <p class="small muted" id="ca-status" style="margin:8px 0">Loading the card list…</p><div id="ca-results"></div>`;
      const run = async () => {
        st.q = $("#ca-q").value; st.lang = $("#ca-lang").value; st.kind = $("#ca-kind").value;
        const langs = st.lang === "both" ? ["en", "ja"] : [st.lang];
        await Promise.all(langs.map(C.loadCatalog));
        const res = st.q.trim().length >= 2 ? C.search(st.q, { lang: st.lang, kind: st.kind }) : [];
        $("#ca-status").textContent = st.q.trim().length < 2 ? "Type at least two letters. Every word has to match; numbers match the card number." : `${res.length === 40 ? "Top 40" : res.length} possible match${res.length === 1 ? "" : "es"} — pick yours:`;
        $("#ca-results").innerHTML = st.q.trim().length >= 2 ? resultList(res) : "";
        bindPicks(body);
      };
      let tm; $("#ca-q").oninput = () => { clearTimeout(tm); tm = setTimeout(run, 200); };
      $("#ca-lang").onchange = run; $("#ca-kind").onchange = run;
      $("#ca-q").focus(); run();
    } else {
      body.innerHTML = `<p class="small" style="margin:0 0 10px">${opts.again ? "<strong>Next card.</strong> " : ""}Lay the card flat, fill most of the photo with it, and avoid glare (tilt sleeves and toploaders away from the light). The name at the top and the small number in the bottom corner are what's read — on your phone; the photo is never uploaded.</p>
        <label class="btn primary">${opts.again ? "Scan next card" : "Take or choose a photo"}<input type="file" id="ca-photo" accept="image/*" capture="environment" hidden></label>
        <div id="ca-scan" style="margin-top:12px"></div>`;
      $("#ca-photo").onchange = async (e) => {
        const f = e.target.files[0]; if (!f) return;
        const out = $("#ca-scan"), url = URL.createObjectURL(f);
        out.innerHTML = `<img src="${url}" alt="Your photo" class="scan-preview"><p class="small muted" id="ca-sstat">Loading…</p>`;
        try {
          await Promise.all([C.loadCatalog("en"), C.loadCatalog("ja")]);
          const r = await C.scan(f, (m) => { const s = $("#ca-sstat"); if (s) s.textContent = m; });
          r.photo = url;
          if (r.best) itemForm(body, r.best, null, { scan: r }); // sure of it: straight to quantity and condition
          else scanResults(body, r);
        } catch (err) { out.innerHTML = `<p class="down">Scanning didn't work here (${esc(err.message)}). Use Search instead.</p>`; }
      };
    }
  }
  /** The scan's candidate list (when it wasn't sure, or "Not this card?"). Picking one opens the quick add. */
  function scanResults(body, r) {
    const ambiguous = !r.best && r.results.length > 1 && r.nums.length && r.nameWords.length;
    body.innerHTML = `<div class="scan-head"><img src="${r.photo}" alt="Your photo" class="scan-thumb"><div>
        <p class="small" style="margin:0 0 6px">${r.nums.length || r.nameWords.length ? `Read: <strong>${esc([...r.nameWords, ...(r.codes || []), ...r.nums.filter((n) => n.includes("/") || /^[A-Z]{2,4}\d/.test(n))].join(" · "))}</strong>` : "Couldn't read the name or number."}
        ${ambiguous ? " — more than one card fits; pick yours (check the set symbol)." : r.nums.length ? "" : " — couldn't read the number; type it to narrow the list (e.g. 4/102)."}</p>
        <div class="controls" style="margin:0"><input type="search" id="ca-sq" value="${esc(r.query)}" aria-label="Search" style="flex:1"><button class="btn" id="ca-sgo">Search</button></div></div></div>
      <div id="ca-sres" style="margin-top:10px">${resultList(r.results)}</div>
      <div class="actions" style="margin-top:12px"><button class="btn ghost" id="ca-retake">Take another photo</button></div>`;
    const pick = () => body.querySelectorAll("[data-pick]").forEach((b) => b.onclick = () => { const [l, id] = b.dataset.pick.split(":"); itemForm(body, C.S.catalog[l].byId.get(Number(id)), null, { scan: r }); });
    pick();
    $("#ca-sgo").onclick = () => { $("#ca-sres").innerHTML = resultList(C.search($("#ca-sq").value, { lang: "both" })); pick(); };
    $("#ca-sq").onkeydown = (ev) => { if (ev.key === "Enter") $("#ca-sgo").click(); };
    $("#ca-retake").onclick = () => { state.colAdd.mode = "scan"; openCollectionAdd({ again: true }); };
  }
  function bindPicks(body) {
    body.querySelectorAll("[data-pick]").forEach((b) => b.onclick = () => { const [l, id] = b.dataset.pick.split(":"); itemForm(body, C.S.catalog[l].byId.get(Number(id)), null); });
  }

  /** Add / edit form. `opts.scan` (a scan result) adds a "Not this card?" way back to the scan's other matches,
   *  and after adding goes straight back to the camera for the next card. */
  function itemForm(body, it, existing, opts = {}) {
    const st = state.colAdd ||= { mode: "search", q: "", lang: "en", kind: "all" };
    const subs = Object.entries(it.prices);
    const e = existing || {};
    // A scanned card is usually the regular print: prefer a non-reverse, non-1st-edition printing over the priciest.
    const regular = subs.filter(([s]) => !/reverse|1st edition/i.test(s));
    const defSub = e.sub || (opts.scan && regular.length ? regular.sort((x, y) => y[1] - x[1])[0][0] : subs.length ? [...subs].sort((x, y) => y[1] - x[1])[0][0] : "");
    const owned = (C.S.col?.items || []).filter((x) => x.id === it.id && x.uid !== e.uid).reduce((a, x) => a + x.qty, 0);
    const grade = existing ? e.grade || "" : opts.scan ? st.lastGrade || "" : "";
    const cond = existing ? e.condition || "NM" : st.lastCond || "NM";
    const pct = (k) => Math.round(C.condMult({ kind: "single", condition: k }, colCtx()) * 100);
    body.innerHTML = `
      ${opts.scan ? `<div class="scan-match"><span><strong>✓ Matched from your photo.</strong> Check the set and number.</span><button class="btn ghost small" id="cf-other">Not this card?</button></div>` : ""}
      <div class="col-form-head"><img src="${C.IMG(it.id)}" alt=""><div><div class="pname">${langBadge(it.lang)}${esc(it.name)}</div><div class="pset">${esc(it.set)}${it.number ? ` · ${esc(it.number)}` : ""}</div>
        <div class="small muted">${it.kind === "p" ? "Sealed product" : "Card"}${owned ? ` · you already have ${owned}` : ""}</div></div></div>
      <div class="form-grid" style="margin-top:12px">
        ${subs.length > 1 ? `<label class="field">Printing<select id="cf-sub">${subs.map(([s, p]) => `<option value="${esc(s)}" ${s === defSub ? "selected" : ""}>${esc(s)} — ${fmt$(p)}</option>`).join("")}</select></label>` : `<input type="hidden" id="cf-sub" value="${esc(defSub)}">`}
        <div class="field">Quantity<div class="stepper"><button type="button" class="btn" data-step="-1" aria-label="One fewer">−</button><input type="number" id="cf-qty" min="1" step="1" inputmode="numeric" value="${e.qty || 1}" aria-label="Quantity"><button type="button" class="btn" data-step="1" aria-label="One more">+</button></div></div>
        ${it.kind === "s" ? `<label class="field">Raw or graded<select id="cf-grade">${(GRADES.includes(grade) ? GRADES : [...GRADES, grade]).map((g) => `<option value="${esc(g)}" ${g === grade ? "selected" : ""}>${esc(g || "Raw")}</option>`).join("")}</select></label>
        <div class="field" id="cf-cond-wrap" style="grid-column:1/-1" ${grade ? "hidden" : ""}>Condition
          <div class="cond-pick" role="radiogroup" aria-label="Condition">${C.CONDITIONS.map(([k, l]) => `<button type="button" role="radio" aria-checked="${k === cond}" data-cond="${k}" title="${esc(l)}"><b>${k}</b><span>${esc(l)}${k === "NM" ? "" : ` · ${pct(k)}%`}</span></button>`).join("")}</div>
          <input type="hidden" id="cf-cond" value="${cond}"></div>
        <label class="field" id="cf-gv-wrap" ${grade ? "" : "hidden"}>Your own graded value <span class="muted small">(optional — overrides sales)</span><input type="number" id="cf-gv" min="0" step="0.01" value="${e.gradedValue ?? ""}" placeholder="Blank = recent eBay sales"></label>` : ""}
        <label class="field">Price paid each <span class="muted small">(optional)</span><input type="number" id="cf-cost" min="0" step="0.01" inputmode="decimal" value="${e.cost ?? ""}" placeholder="${it.kind === "p" ? "What you paid" : "Blank = pulled it"}"></label>
        <label class="field">Date you got it<input type="date" id="cf-date" value="${e.added || C.today()}"></label>
        <label class="field" style="grid-column:1/-1">Note <span class="muted small">(optional)</span><input id="cf-note" value="${esc(e.note || "")}" maxlength="200"></label>
      </div>
      <p class="small muted" style="margin:8px 0 0">${it.kind === "p" ? "What you paid is subtracted from your profit. Leave it blank and this item stays out of the profit total until you add it." : "Leave the price blank if you pulled it — it counts as $0 cost."}</p>
      <div class="actions" style="margin-top:12px"><button class="btn primary" id="cf-save">${existing ? "Save changes" : opts.scan ? "Add & scan next" : "Add to collection"}</button>${existing ? '<button class="btn" id="cf-del">Remove from collection</button>' : opts.scan ? '<button class="btn" id="cf-save-done">Add & finish</button>' : '<button class="btn ghost" id="cf-back">Back to results</button>'}</div>`;
    const gsel = $("#cf-grade"); if (gsel) gsel.onchange = () => { $("#cf-gv-wrap").hidden = !gsel.value; $("#cf-cond-wrap").hidden = !!gsel.value; };
    body.querySelectorAll("[data-step]").forEach((b) => b.onclick = () => { const q = $("#cf-qty"); q.value = Math.max(1, (parseInt(q.value, 10) || 1) + Number(b.dataset.step)); });
    body.querySelectorAll("[data-cond]").forEach((b) => b.onclick = () => {
      body.querySelectorAll("[data-cond]").forEach((x) => x.setAttribute("aria-checked", String(x === b))); $("#cf-cond").value = b.dataset.cond;
    });
    if ($("#cf-back")) $("#cf-back").onclick = () => openCollectionAdd();
    if ($("#cf-other")) $("#cf-other").onclick = () => scanResults(body, opts.scan);
    const save = async (next) => {
      const qty = parseInt($("#cf-qty").value, 10);
      if (!(qty > 0)) { toast("Enter how many you have."); return; }
      const num = (id) => { const v = $(id)?.value; return v === "" || v == null ? null : Math.max(0, parseFloat(v)); };
      const rec = { uid: e.uid || C.uid(), id: it.id, lang: it.lang, kind: it.kind === "p" ? "sealed" : "single", groupId: it.gid, name: it.name, number: it.number || "", set: it.set,
        sub: $("#cf-sub")?.value || null, qty, cost: num("#cf-cost"), grade: $("#cf-grade")?.value || null, gradedValue: $("#cf-grade")?.value ? num("#cf-gv") : null,
        condition: it.kind === "s" && !$("#cf-grade")?.value ? $("#cf-cond")?.value || "NM" : null,
        added: $("#cf-date").value || C.today(), note: $("#cf-note").value.trim() };
      if (it.kind === "s" && !existing) { st.lastGrade = rec.grade || ""; if (rec.condition) st.lastCond = rec.condition; }
      body.querySelectorAll("#cf-save, #cf-save-done").forEach((x) => (x.disabled = true));
      const ok = await C.mutate((col) => { const i = col.items.findIndex((x) => x.uid === rec.uid); if (i >= 0) col.items[i] = rec; else col.items.push(rec); }, `${existing ? "Edit" : "Add"} ${rec.name}`);
      toast(ok ? (existing ? "Saved." : `Added ${rec.qty > 1 ? rec.qty + " × " : ""}${rec.name}${rec.condition && rec.condition !== "NM" ? ` (${rec.condition})` : rec.grade ? ` (${rec.grade})` : ""}.`) : `Not on GitHub yet. ${C.unsavedNote()}`);
      if (existing || next === "done") { hideSheet(); renderCollection(); }
      else if (opts.scan) { st.mode = "scan"; openCollectionAdd({ again: true }); }
      else { st.q = ""; openCollectionAdd(); }
    };
    $("#cf-save").onclick = () => save();
    if ($("#cf-save-done")) $("#cf-save-done").onclick = () => save("done");
    if ($("#cf-del")) $("#cf-del").onclick = async () => {
      const ok = await C.mutate((col) => { col.items = col.items.filter((x) => x.uid !== e.uid); }, `Remove ${e.name}`);
      toast(ok ? "Removed." : `Not removed on GitHub yet. ${C.unsavedNote()}`); hideSheet(); renderCollection();
    };
  }

  async function openCollectionEdit(u) {
    const e = (C.S.col?.items || []).find((x) => x.uid === u); if (!e) return;
    await C.loadCatalog(e.lang || "en");
    const it = C.catItem(e) || { id: e.id, lang: e.lang || "en", name: e.name, number: e.number, set: e.set, kind: e.kind === "sealed" ? "p" : "s", prices: {}, gid: e.groupId };
    const panel = showSheet(`<div class="sheet-head"><div><h2 id="sheet-title">Edit</h2></div><button class="btn ghost" id="ce-close" aria-label="Close">Close</button></div><div class="sheet-body" id="ce-body"></div>`);
    panel.querySelector("#ce-close").onclick = () => hideSheet();
    itemForm(panel.querySelector("#ce-body"), it, e);
  }

  /* ---------------------------------------------------------- settings --- */
  function renderSettings() {
    const s = settings();
    const types = Object.keys(state.config.retailReference).filter((k) => !k.startsWith("_"));
    $("#main").innerHTML = `
      <h1>Settings</h1>
      <p class="lede">Saved in this browser. To change which sets the daily sync tracks, edit <code>config.json</code> in your repository.</p>
      <div class="card" style="margin-top:16px"><h3>Chase Pokémon</h3>
        <p class="small muted">One per line as “Name, weight” (weight 0–1). Scores and signals update instantly. Sets are only pulled in by the sync if they match the list in config.json.</p>
        <label class="field"><span class="sr-only">Chase list</span><textarea id="chase">${esc(s.chasePokemon.map((c) => `${c.name}, ${c.weight ?? 1}`).join("\n"))}</textarea></label>
      </div>
      <div class="card" style="margin-top:16px"><h3>Singles budget</h3>
        <p class="small muted">What the Singles tab shows and calls buys. Cards slightly outside this range are still tracked so their history continues.</p>
        <div class="form-grid">
          <label class="field">Lowest price<input type="number" min="0" step="1" id="smin" value="${s.singles.budgetMin}"></label>
          <label class="field">Sweet spot up to<input type="number" min="0" step="1" id="ssweet" value="${s.singles.sweetSpotMax}"></label>
          <label class="field">Most you'd pay<input type="number" min="0" step="1" id="smax" value="${s.singles.budgetMax}"></label>
        </div>
      </div>
      <div class="card" style="margin-top:16px"><h3>Risk profile</h3>
        <div class="seg" role="group" aria-label="Risk profile">${["conservative", "balanced", "aggressive"].map((k) => `<button data-risk="${k}" aria-pressed="${s.risk === k}">${k[0].toUpperCase() + k.slice(1)}</button>`).join("")}</div>
        <p class="small muted">Conservative sets buy targets 5% lower; aggressive 5% higher.</p>
      </div>
      <div class="card" style="margin-top:16px"><h3>Retail reference prices</h3>
        <p class="small muted">Used for the “× retail” math and early-life targets. Only fill in formats with one fixed MSRP; leave the rest blank and set them per product in config.json → productOverrides. If unsure, a lower number is safer — a retail price that's too high creates fake buys.</p>
        <div class="form-grid">${types.map((t) => `<label class="field">${E.TYPE_LABEL[t] || t}<input type="number" step="0.01" min="0" data-retail="${t}" value="${s.retailReference[t] ?? ""}"></label>`).join("")}</div>
      </div>
      <div class="controls"><button class="btn primary" id="save">Save settings</button><button class="btn" id="reset">Reset to defaults</button></div>`;
    let risk = s.risk;
    document.querySelectorAll("[data-risk]").forEach((b) => b.onclick = () => { risk = b.dataset.risk; document.querySelectorAll("[data-risk]").forEach((x) => x.setAttribute("aria-pressed", x === b)); });
    $("#save").onclick = () => {
      const chasePokemon = $("#chase").value.split("\n").map((l) => l.trim()).filter(Boolean).map((l) => { const [n, w] = l.split(","); return { name: n.trim(), weight: Math.max(0, Math.min(1, parseFloat(w) || 1)) }; });
      // Only keep the retail prices you actually changed from config.json.
      const retailReference = {}; document.querySelectorAll("[data-retail]").forEach((i) => {
        const v = i.value === "" ? null : parseFloat(i.value); const d = state.config.retailReference[i.dataset.retail] ?? null;
        if (v !== d) retailReference[i.dataset.retail] = v;
      });
      const sv = (id, d) => { const v = parseFloat($(id).value); return v >= 0 ? v : d; };
      const sing = { budgetMin: sv("#smin", 30), sweetSpotMax: sv("#ssweet", 100), budgetMax: sv("#smax", 300) };
      store.set(LS.settings, { ...store.get(LS.settings, {}), v: SETTINGS_V, cfgRetail: JSON.stringify(state.config.retailReference), chasePokemon, retailReference, risk, singles: sing });
      recompute(); toast("Settings saved. Signals updated.");
    };
    $("#reset").onclick = () => { store.set(LS.settings, {}); recompute(); renderSettings(); toast("Settings reset."); };
  }

  /* ------------------------------------------------------------- about --- */
  function renderAbout() {
    $("#main").innerHTML = `<div class="prose">
      <h1>How the calls are made</h1>
      <p class="lede">Every number here is TCGplayer's market price, pulled once a day. The signals are rules long-time sealed investors use, written down so they're applied the same way every day. It's a second brain, not a crystal ball.</p>
      <h2>What gets tracked</h2>
      <p>The daily sync reads every English Pokémon set on TCGplayer, finds the top singles in each (including Trainer Gallery and Galarian Gallery subsets), and keeps sets where a card featuring one of your chase Pokémon sells for at least $${state.config.tracking.minChaseCardPrice}. Booster boxes, ETBs, Pokémon Center ETBs, bundles, UPCs, collections, blisters, tins and packs from those sets are recorded.</p>
      <h2>The five things the score looks at</h2>
      <ul class="reasons">
        <li><strong>Chase strength (30%).</strong> Sealed only appreciates if people keep wanting to open it. A $1,000 Umbreon keeps a set alive; a $40 chase doesn't.</li>
        <li><strong>Entry price (25%).</strong> How far the market price is from the buy-under target.</li>
        <li><strong>Life-cycle phase (15%).</strong> Modern sets usually spike at release, sag while still printing, then climb once print ends around 12–24 months in. The late print-run trough and the out-of-print climb are the best windows.</li>
        <li><strong>Momentum (15%).</strong> Rewards bottoming and dips inside uptrends; penalises 30-day spikes and in-print slides; adds a bonus when chase singles are rising faster than sealed.</li>
        <li><strong>Format (15%).</strong> Booster boxes and cases hold value best, then Pokémon Center ETBs and premium collections, then ETBs and bundles. Loose packs and tins trail.</li>
      </ul>
      <h2>How the buy-under target is set</h2>
      <p>A target is never worked out from today's price. It comes from a known retail price early in a product's life, or from real price history after that: at least ${E.MIN_HIST_POINTS} daily prices in the last ${E.MIN_HIST_DAYS} days. A few scattered older snapshots don't count. With neither, the product shows “Not enough data.”</p>
      <ul class="reasons">
        <li>Brand new (under 2 months): around retail — let the release premium bleed out.</li>
        <li>Still printing (2–12 months): retail to 15% over retail, depending on chase strength.</li>
        <li>Out-of-print climb (12–24 months): just under the 90-day average — only once the set is confirmed out of print. Sets confirmed still reprinting stay on the retail-based target above, whatever their age. Print status is set per set under <code>setOverrides</code> in config.json.</li>
        <li>Established (2–4 years): about 7% under the 6-month average.</li>
        <li>Older than 4 years: about 5% under the 6-month average.</li>
        <li><strong>Once the price has found a floor</strong> (past the print run, and flat or rising slowly for 30 days), real sales replace those averages: the lower of the research check's max price and 3% over the 30-day low. Until a check has a max price from recent sales, it stays In review.</li>
      </ul>
      <h2>What the signals mean</h2>
      <ul class="reasons">
        <li>${sigPill("strong_buy")} At or under target and a strong overall score.</li>
        <li>${sigPill("buy")} At or very near target with a good score.</li>
        <li>${sigPill("accumulate")} Worth owning, but only at or under the price shown. Today's price is a little over it.</li>
        <li>${sigPill("wait")} Good product, wrong price. Watch it.</li>
        <li>${sigPill("overheated")} Jumped over 25% in a month. Spikes usually give some back.</li>
        <li>${sigPill("falling")} Sliding more than 10% a month while still in print, or still sliding after a 15%+ drop over 90 days.</li>
        <li>${sigPill("pass")} Weak chase or weak format for a 4+ year hold.</li>
        <li>${sigPill("no_call")} No known retail price and not enough price history, or no chase cards to judge it by. No call is better than a guess.</li>
      </ul>
      <h2>Confidence</h2>
      <p>Every call checks five things: enough price history, a real release date, a known retail price, chase cards from the product's own set, and — for second-year sets — confirmed print status. <strong>Strong buy</strong> needs all five, and a price that isn't still drifting down. A second-year product above 2× retail is never a buy until its set is confirmed out of print. With thin history, the only calls made are against a known retail price, and they top out at Buy. Products in TCGplayer's catch-all groups (Miscellaneous, promos, POP series) aren't treated as part of a set; add their MSRP and release date under <code>productOverrides</code> in config.json.</p>
      <h2>Singles</h2>
      <p><strong>Sets.</strong> Every English set, grouped by era, priced daily from Scrydex, with its sealed products alongside: the value of its ten most valuable cards (the chase basket) and of the whole set, how both have moved over 7, 30, 90 and 180 days (rebuilt from Scrydex's price trends until daily history covers it), and how many of its cards are rising. Each set gets a call — Buy into for a steady, broad climb in an out-of-print set, Turning up for a base that's turning up, Overheated, Falling, Still printing or Watch — and an Ask Claude button for a second opinion with fresh news.</p>
      <p><strong>Grading gaps.</strong> A separate tab for cards with cheap raw copies and expensive PSA 9 / PSA 10 sales. Its graded values are actual eBay sales from the last 90 days (downloaded daily from Scrydex), never a price guide; a card is Verified only when its PSA 9 or 10 sold at least twice recently, and every number shows its date. Each card shows the expected result of buying one raw copy and grading it, plus warnings when the PSA 10 population is tiny or rising.</p>
      <p><strong>The five-step framework.</strong> Every card is run through five steps: <strong>1. the ceiling</strong> — its highest sale, same card, language and version; the buy-under price stays at least 25% under it; <strong>2. distribution</strong> — event, winner and staff promos are scarcest, then pack pulls, prerelease and prize-pack stamps, box promos, theme deck / kit reprints, mass giveaways and reprints (TCGplayer's <em>Deck Exclusives</em> are other printings of pack cards: they're compared with their pack original, their group date isn't treated as a release date, and Scrydex PSA 10 prices for them aren't used until real sales are recorded — Scrydex files them under the original set); <strong>3. the top-6 characters</strong> — Charizard, Pikachu, Gengar, Umbreon, Mew and Mewtwo, which carry 40% of the score; <strong>4. Full Art / SIR</strong> — the card types that hold value; <strong>5. graded data</strong> — a big PSA 10 population is fine while the PSA 10 price holds, and a warning when it slides. A PSA 10 price over 100× raw with no recorded sales is treated as unverified — it's almost always another printing's slab. A card needn't pass every step (a Buy needs three and must not fail the ceiling), but a Strong buy passes all five — and price is the final filter. Japanese promos are tracked too (only promo-type groups, for the top 6, and only Japan-exclusive art — any whose artwork matches an English card are hidden), and compared only with other Japanese cards; their prices are TCGplayer's US sales, not Japan's own market. Everything is re-run daily, so a play this month can be a pass next month. The settings live in <code>config.json</code> → <code>singles.framework</code>.</p>
      <p>The daily sync tracks singles of the top-6 characters only (Charizard, Pikachu, Gengar, Umbreon, Mew, Mewtwo — <code>singles.framework.top6</code>); your full chase list still drives sealed products. It covers every one priced roughly ${fmt$(settings().singles.budgetMin)}–${fmt$(settings().singles.budgetMax)} (a little wider, so cards drifting past your budget keep their history). Each card is scored on the checklist an experienced buyer runs through:</p>
      <ul class="reasons">
        <li><strong>Character (40%).</strong> Top-6 characters score 100; the rest score by their weight in your chase list.</li>
        <li><strong>Card type (12%).</strong> Full Art / SIR-class cards (SIRs, alt arts, illustration rares, gallery V/VMAX, full arts, rainbows, golds) score high; plain gallery holos (Trainer Gallery, Galarian Gallery, Radiant Collection), regular rares, promos and reprints don't.</li>
        <li><strong>Value against like-for-like cards (6%).</strong> The median of the same card type and era — a Trainer Gallery holo is compared with gallery holos, never with illustration rares or alt arts. Its <em>setmates</em> (the same card type in the same set, any Pokémon) show how much of the price is the Pokémon rather than the card.</li>
        <li><strong>Ceiling and long-run range (15%).</strong> How far today's price sits under the ceiling, and where it sits in the longest range known: daily history plus researched two-year lows and highs. A card that ran up from its low isn't a discount when it gives some back; its buy-under price stays within 30% of the pre-run-up low and no more than a third of the way back up.</li>
        <li><strong>Momentum and hype (7%).</strong> Spikes, slides and flattened pullbacks, the card against the whole singles market, and its Pokémon: when a Pokémon's cards are up 30%+ in six months and well ahead of the market, it's a hype cycle — targets drop 7% and nothing is a Strong buy. New chase cards of the same Pokémon are flagged.</li>
        <li><strong>Distribution and supply (8%).</strong> How the card entered the market, where the set is in its print life and its recorded print status, and reprints of the same art.</li>
        <li><strong>Graded data (7%).</strong> PSA 10 and PSA 9 against raw, the PSA 10 price trend and the population: whether demand is absorbing the graded supply, and whether raw or a slab is the better way in.</li>
        <li><strong>Liquidity and costs (5%).</strong> Budget fit, real sold prices against TCGplayer's market price, the gap to the lowest listing, and the ~19% a card has to rise just to cover selling fees.</li>
      </ul>
      <p><strong>What it takes to be a buy.</strong> The buy-under price is the lowest of every anchor that applies: the card's own recent history, its pre-run-up level, like-for-like cards' median, and recent sold prices. It's never worked out from today's price. ${sigPill("verify")} means a card looks like a buy on its recent prices, but its price history is under a year and nobody has looked up where it traded before — exactly the case where a run-up giving some back looks like a discount. Once its ceiling or two-year low and high are recorded in <code>data/card_facts.json</code> (Ask Claude lists them; a weekly task can fill them in), the call updates on its own. <strong>Strong buy</strong> needs the long-run range, like-for-like peers, no hype cycle on the Pokémon, and agreeing PSA 10 prices.</p>
      <p>PSA 10 prices come from a one-time Scrydex import plus researched sales; when the two disagree, the sales win. Raw cards carry condition risk; buy clean near-mint copies with photos.</p>
      <h2>Sealed vs set value</h2>
      <p>Compares what a set's sealed costs with what its cards are worth, against the other sets of its era, for every Sun &amp; Moon to Mega Evolution set, including ones without your chase Pokémon. It doesn't change any buy-under price or call elsewhere in the app. The full method is at the bottom of that tab.</p>
      <h2>Collection</h2>
      <p>The Collection tab keeps what you own, grouped by set and sorted oldest set first. It's saved in a private GitHub repo using a token stored only in your browser, so visitors to this site can't see it. Add items by searching (every word must match; numbers match the card number) or by scanning a card with your phone — here the photo is read on your device, never uploaded. (The Scan tab is different: once you add a PokeInvest key there, its photos go to PokeInvest to be recognised.) The scan reads the card's name, the small collector number and, on Scarlet & Violet-era and newer cards, the set code printed beside it (MEW, PAL, PRE…) (straightening a tilted photo and re-reading those two spots at full resolution); when exactly one card matches both, it goes straight to quantity, condition and printing, otherwise you pick from the matches. After adding, it's ready for the next card. Price paid is optional: a card with none counts as pulled ($0 cost); sealed with none stays out of profit until you add it. Values use today's TCGplayer price for the exact printing you picked; raw cards also carry a condition (NM, LP, MP, HP or Damaged), and anything below near mint is valued at a share of the NM price (85%, 70%, 50% and 30% by default — <code>config.json</code> → <code>collection.conditionMultipliers</code>); graded cards (PSA, BGS, CGC and TAG, any grade) use the median of that grade's recent eBay sales, refreshed daily into your private repo by the <strong>Collection graded prices</strong> workflow — a value you type in overrides it. With the <code>COLLECTION_TOKEN</code> secret set, the daily sync records your items' prices so the value chart builds over time; anything the tracker already follows has history from the start.</p>
      <h2>What it can't see</h2>
      <p>Reprint announcements, Pokémon Center restocks, print-run sizes, sales volume, and — for singles — anything older than about six months unless it's been researched. Use “Ask Claude” on any product for a second opinion that checks current news. This isn't financial advice; prices can and do fall.</p>
      <p class="small muted">Data: TCGplayer prices via the free tcgcsv.com daily mirror. Not affiliated with TCGplayer, Nintendo, or The Pokémon Company.</p>
    </div>`;
  }

  /* ------------------------------------------------------------ detail --- */
  function openDetail(id) {
    const r = state.byId.get(String(id));
    if (!r) { location.hash = "#products"; return; }
    const sheet = $("#sheet"), panel = $("#sheet-panel");
    const watched = state.watch.has(String(r.id));
    const st = r.stats;
    const lots = state.holdings[r.id] || [];
    panel.innerHTML = `
      <div class="sheet-head">
        <div><div class="pset">${esc(r.set.name)} · ${esc(E.TYPE_LABEL[r.type])}</div><h2 id="sheet-title">${esc(r.name)}</h2></div>
        <div style="display:flex;gap:4px"><button class="star" id="star" aria-pressed="${watched}" aria-label="Watch this product" title="Watch">★</button><button class="btn ghost" data-close aria-label="Close">Close</button></div>
      </div>
      <div class="sheet-body">
        <div class="card verdict">
          <div><span class="big grade g-${r.signal}" style="text-align:left"><b>${E.callLabel(r.signal, r.target)}</b></span>
          <p style="margin-top:8px">${r.target != null
            ? `Buy under <strong>${fmt$(r.target)}</strong> — ${esc(r.targetWhy)}. Market is ${fmt$(r.price)} (${Math.abs(Math.round(r.gap)) === 0 ? "right at" : Math.abs(Math.round(r.gap)) + "% " + (r.gap > 0 ? "over" : "under")} target).`
            : `No buy-under price yet — ${esc(r.targetWhy)}. Market is ${fmt$(r.price)}.`}</p>
          <p class="small" style="margin:6px 0 0">${confPill(r)}</p></div>
          ${thumb(r)}
        </div>
        <div class="card">
          <div class="section-head" style="margin:0 0 8px"><h3 style="margin:0">Price history</h3>
            <div class="seg" role="group" aria-label="Range">${[["3m", 90], ["1y", 365], ["all", null]].map(([k]) => `<button data-range="${k}" aria-pressed="${state.range === k}">${k === "all" ? "All" : k.toUpperCase()}</button>`).join("")}</div></div>
          <div id="chart"></div>
          <div class="legend"><span>Market price</span><span class="l-target">Buy under</span>${r.retail ? '<span class="l-retail">Retail</span>' : ""}</div>
        </div>
        ${soldCard(r)}
        <div class="card" id="solds"></div>
        ${ebayCard(r)}
        ${researchCard(r)}
        <div class="card"><h3>Data checks</h3><ul class="checks">${r.checks.map((c) => `<li class="${c.ok ? "ok" : "miss"}"><span aria-hidden="true">${c.ok ? "✓" : "✕"}</span> ${esc(c.label)}</li>`).join("")}</ul>
          ${r.checks.some((c) => !c.ok && (c.k === "retail" || c.k === "release")) ? `<p class="small muted" style="margin:10px 0 0">Know the MSRP or release date? Add it under <code>productOverrides</code> in config.json with id <code>${esc(r.id)}</code>.</p>` : ""}
        </div>
        <div class="card"><h3>Why</h3><ul class="reasons">${r.reasons.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>
          ${r.benchmark ? `<p class="small muted" style="margin:12px 0 0">For a 4+ year view: ${esc(E.TYPE_LABEL[r.type])}s from other ${r.chaseInfo.tier.toLowerCase()}-chase sets that are 4–6 years old now trade at a median ${r.benchmark.median.toFixed(1)}× retail (${r.benchmark.n} products). Past sets aren't a promise.</p>` : ""}
        </div>
        <div class="card"><h3>Numbers</h3><div class="kv">
          <div>Market<strong>${fmt$(r.price)}</strong></div><div>TCGplayer low<strong>${fmt$(r.low)}</strong></div>
          <div>× retail<strong>${r.mult ? r.mult.toFixed(2) + "×" : "—"}</strong></div>
          <div>30 days<strong>${pct(st.ch30)}</strong></div><div>90 days<strong>${pct(st.ch90)}</strong></div><div>1 year<strong>${pct(st.ch365)}</strong></div>
          <div>90-day low<strong>${fmt$(st.low90)}</strong></div><div>1-year high<strong>${fmt$(st.high365)}</strong></div>
          <div>Score<strong>${r.score}/100</strong></div><div>Chase score<strong>${r.chase.toFixed(0)} ${esc(r.chaseInfo.tier)}</strong></div>
          <div>Phase<strong>${esc(E.PHASES[r.phase].label)}</strong></div><div>Retail<strong>${fmt$(r.retail)}</strong></div>
        </div></div>
        ${r.chaseSrc === "set" ? `<div class="card"><h3>What's carrying the set</h3>
          <table><tbody>${r.set.topSingles.slice(0, 8).map((c) => `<tr><td>${c.url ? `<a href="${esc(c.url)}" target="_blank" rel="noopener">${esc(c.name)}</a>` : esc(c.name)} <span class="muted small">${esc(c.number || "")}</span></td><td class="num">${fmt$(c.price)}</td></tr>`).join("")}</tbody></table>
        </div>` : ""}
        <div class="card"><h3>Your collection</h3>
          ${(() => { const own = (C.S.col?.items || []).filter((x) => String(x.id) === String(r.id)); return own.length ? `<p class="small" style="margin:0 0 8px">You have ${own.reduce((a, x) => a + x.qty, 0)} (${own.map((x) => `${x.qty}${x.grade ? " " + esc(x.grade) : C.condOf(x) ? " " + esc(C.condOf(x)) : ""}${x.cost != null ? " @ " + fmt$(x.cost) : ""}`).join(", ")}). Edit them on the <a href="#collection">Collection</a> tab.</p>` : ""; })()}
          <div class="actions"><button class="btn" id="addcol">Add to collection</button></div>
        </div>
        <div class="actions">
          <button class="btn primary" id="ask">Ask Claude for a second opinion</button>
          ${r.url ? `<a class="btn" href="${esc(r.url)}" target="_blank" rel="noopener">Open on TCGplayer</a>` : ""}
        </div>
      </div>`;
    const draw = () => {
      const days = { "3m": 90, "1y": 365, all: null }[state.range];
      const refs = r.target != null ? [{ value: r.target, label: "Buy " + fmt$(r.target), cls: "series-target" }] : [];
      if (r.retail) refs.push({ value: r.retail, label: "Retail", cls: "series-retail" });
      Charts.priceChart($("#chart"), seriesPts(r.id, days), refs);
    };
    const wasHidden = sheet.getAttribute("aria-hidden") !== "false";
    if (sheet.getAttribute("aria-hidden") !== "false") { sheet.setAttribute("aria-hidden", "false"); document.body.style.overflow = "hidden"; panel.querySelector("[data-close]").focus(); }
    draw();
    panel.querySelectorAll("[data-range]").forEach((b) => b.onclick = () => { state.range = b.dataset.range; panel.querySelectorAll("[data-range]").forEach((x) => x.setAttribute("aria-pressed", x === b)); draw(); });
    $("#star").onclick = (e) => {
      const k = String(r.id); state.watch.has(k) ? state.watch.delete(k) : state.watch.add(k); store.set(LS.watch, [...state.watch]);
      e.currentTarget.setAttribute("aria-pressed", state.watch.has(k)); toast(state.watch.has(k) ? "Added to watchlist." : "Removed from watchlist.");
    };
    $("#addcol").onclick = () => openCollectionAdd({ pick: { lang: r.lang === "ja" ? "ja" : "en", id: r.id } });
    panel.querySelectorAll("[data-rmlot]").forEach((b) => b.onclick = () => { state.holdings[r.id].splice(+b.dataset.rmlot, 1); if (!state.holdings[r.id].length) delete state.holdings[r.id]; store.set(LS.hold, state.holdings); openDetail(r.id); });
    $("#ask").onclick = () => askClaude(E.claudePrompt(r, state.meta));
    wireBid(r);
    window.Solds.mount($("#solds"), { id: r.id, name: r.name, set: r.set.name, sealed: true, words: ebayWords(r), buy: false });

  }

  function closeDetail(updateHash = true) {
    const sheet = $("#sheet");
    if (sheet.getAttribute("aria-hidden") === "false") {
      sheet.setAttribute("aria-hidden", "true"); document.body.style.overflow = "";
      const v = $("#main").dataset.view || "picks";
      if (updateHash) location.hash = "#" + v; else if (v === "picks" || v === "portfolio" || v === "singles") renderView(v);
    }
  }

  document.addEventListener("click", (e) => {
    if (e.target.closest("[data-close]")) { e.preventDefault(); closeDetail(); return; }
    const so = e.target.closest("[data-open-single]");
    if (so && !e.target.closest("a")) { location.hash = "#s/" + so.dataset.openSingle; return; }
    const t = e.target.closest("[data-trainer]");
    if (t && !e.target.closest("a")) { location.hash = "#t/" + t.dataset.trainer; return; }
    const o = e.target.closest("[data-open]");
    if (o && !e.target.closest("a")) location.hash = "#p/" + o.dataset.open;
  });
  /* phone bottom bar: a section opens at its top, and "More" lists the ones without a button */
  $("#dock-more").onclick = () => $("#more").showModal();
  $("#more-close").onclick = () => $("#more").close();
  $("#more").addEventListener("click", (e) => { if (e.target === e.currentTarget) e.currentTarget.close(); });
  document.querySelectorAll(".dock a, .dock-sheet-links a").forEach((a) => a.addEventListener("click", () => { if ($("#more").open) $("#more").close(); window.scrollTo(0, 0); }));

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeDetail();
    if ((e.key === "Enter" || e.key === " ") && e.target.matches(".list-item, tr[data-open]")) { e.preventDefault(); e.target.click(); }
  });

  load();
})();
