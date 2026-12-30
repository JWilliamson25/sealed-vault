/* Sealed Vault — Set values tab.
 *
 * What every English set's cards are worth (scripts/set_index.py, Scrydex, daily), how that has moved,
 * and which sets look worth buying into. Two numbers per set:
 *   Top 10  today's ten most valuable cards — the chase basket investors buy and sealed prices follow.
 *   Value   every card at its main printing's raw near-mint price, pack copies only (no stamped cards).
 * Changes over 7/30/90/180 days compare the same cards' prices then (rebuilt from Scrydex trends until
 * real daily history covers the period). Calls are rules, not predictions:
 *   Buy into     a steady, broad climb that isn't parabolic, in an out-of-print set with chase Pokémon
 *   Accumulate   a flat or dipping base that has started to turn up
 *   Overheated   up too far too fast — wait for a pullback
 *   Falling      still dropping
 *   Watch        nothing decisive
 *   Still printing  under a year old: supply is still growing
 */
(function (global) {
  "use strict";
  const DAY = 86400000;
  const EPOCH = Date.UTC(2024, 0, 1);
  const CALLS = {
    buy: { label: "Buy into", cls: "sig-buy", rank: 0 },
    accumulate: { label: "Accumulate", cls: "sig-accumulate", rank: 1 },
    watch: { label: "Watch", cls: "sig-wait", rank: 2 },
    printing: { label: "Still printing", cls: "sig-no_call", rank: 3 },
    overheated: { label: "Overheated", cls: "sig-overheated", rank: 4 },
    falling: { label: "Falling", cls: "sig-falling", rank: 5 },
  };
  const money = (v) => (v == null ? "—" : v >= 10000 ? "$" + Math.round(v / 1000).toLocaleString() + "k" : v >= 1000 ? "$" + Math.round(v).toLocaleString() : "$" + v.toFixed(2));
  const pctTxt = (v) => (v == null ? "—" : (v > 0 ? "+" : "") + Math.round(v) + "%");
  const pctCell = (v) => (v == null ? '<span class="muted">—</span>' : `<span class="${v > 0.5 ? "up" : v < -0.5 ? "down" : ""}">${pctTxt(v)}</span>`);
  const fmtDate = (iso) => (iso ? new Date(iso.slice(0, 10) + "T00:00:00Z").toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }) : "—");
  const dayDate = (d) => new Date(EPOCH + d * DAY);
  const ch = (now, then) => (now != null && then ? (now / then - 1) * 100 : null);

  /** The series point nearest `back` days before the last one (within a tolerance), for long look-backs. */
  function pointBack(pts, back, idx) {
    if (!pts?.length) return null;
    const last = pts[pts.length - 1][0], want = last - back, tol = Math.max(4, back * 0.08);
    let best = null;
    for (const p of pts) if (p[idx] != null && Math.abs(p[0] - want) <= tol && (!best || Math.abs(p[0] - want) < Math.abs(best[0] - want))) best = p;
    return best;
  }

  function analyse(index, hist, ctx) {
    const now = Date.parse(index.asOf + "T00:00:00Z");
    const weights = Object.fromEntries((ctx.config.chasePokemon || []).map((c) => [c.name.toLowerCase(), c.weight ?? 1]));
    const top6 = new Set(((ctx.config.singles?.framework?.top6) || ["Charizard", "Pikachu", "Gengar", "Umbreon", "Mew", "Mewtwo"]).map((x) => x.toLowerCase()));
    const sv = { buyMax90: 60, ...(ctx.config.setValues || {}) };
    const b = ctx.budget;
    return index.sets.map((s) => {
      const t = (d) => s.then?.[`d${d}`] || {};
      const pts = hist.series?.[s.id] || [];
      const c = {};
      // Changes from Scrydex's per-card trends when it sends them, otherwise from the set's daily history.
      for (const d of [7, 30, 90, 180]) {
        const hp = t(d).top10 == null || t(d).value == null ? pointBack(pts, d, 2) : null;
        const hv = t(d).value == null ? pointBack(pts, d, 1) : null;
        c[d] = { top: ch(s.top10, t(d).top10 ?? hp?.[2]), val: ch(s.value, t(d).value ?? hv?.[1]) };
      }
      const y = pointBack(pts, 365, 2);
      c[365] = { top: y ? ch(s.top10, y[2]) : null, val: y && y[1] ? ch(s.value, y[1]) : null };
      const ageY = s.release ? (now - Date.parse(s.release + "T00:00:00Z")) / DAY / 365.25 : null;
      const chaseCards = s.cards.filter((x) => x.chase);
      const chaseTop6 = chaseCards.filter((x) => top6.has(x.chase.toLowerCase()));
      const chaseW = Math.min(1, chaseCards.reduce((a, x) => a + (weights[x.chase.toLowerCase()] ?? 0.6), 0) / 2);
      const inBudget = s.cards.filter((x) => x.price >= b.budgetMin && x.price <= b.budgetMax);
      const noTrends = [7, 30, 90, 180].every((d) => t(d).top10 == null && t(d).value == null);
      const br = noTrends ? null : s.breadth90; // without trends there's no way to tell how many cards rose
      const m30 = c[30].top, m90 = c[90].top, m180 = c[180].top;

      // The call, most cautious rule first.
      let call, why;
      if (s.kind === "promo") { call = "watch"; why = "A promo group, not one set: its cards came out over years, so its index mixes many markets."; }
      else if (m30 != null && m90 != null && m30 <= -8 && m90 <= -15) { call = "falling"; why = `Top 10 down ${pctTxt(m30)} in 30 days and ${pctTxt(m90)} in 90 — let it find a floor.`; }
      else if ((m90 != null && m90 >= sv.buyMax90) || (m30 != null && m30 >= 25)) { call = "overheated"; why = `Top 10 up ${pctTxt(m90)} in 90 days${m30 != null ? ` (${pctTxt(m30)} in 30)` : ""}. Runs this steep usually give some back — wait for a pullback before buying in.`; }
      else if (ageY != null && ageY < 1) { call = "printing"; why = "Under a year old and likely still being printed — singles usually keep sliding until printing stops."; }
      else if (m90 != null && m90 >= 8 && (m30 ?? 0) >= 0 && (br == null || br >= 0.55) && ageY >= 2) { call = "buy"; why = br != null ? `Steady, broad climb: top 10 ${pctTxt(m90)} in 90 days with ${Math.round(br * 100)}% of its cards rising — demand for the whole set, not one card — and not parabolic.` : `Steady climb: top 10 ${pctTxt(m90)} in 90 days and still rising this month, without going parabolic. (How many of its other cards are rising isn't known yet.)`; }
      else if (ageY >= 2 && m180 != null && m180 <= 10 && m30 != null && m30 >= 3 && (br ?? 0.5) >= 0.5) { call = "accumulate"; why = `Flat for six months (${pctTxt(m180)}) and turning up (${pctTxt(m30)} in 30 days) with most cards rising — the early part of a move like Arceus had.`; }
      else { call = "watch"; why = m90 != null ? `Top 10 ${pctTxt(m90)} in 90 days${br != null ? `, ${Math.round(br * 100)}% of cards rising` : ""} — no clear setup yet.` : "Not enough price history yet."; }

      // Score: steady momentum, breadth, age, chase Pokémon, a real set rather than one card.
      const mom = m90 == null ? 50 : m90 < -15 ? 15 : m90 < 0 ? 35 : m90 <= 40 ? 60 + m90 : m90 <= sv.buyMax90 ? 100 - (m90 - 40) : 30;
      const breadth = br == null ? 50 : br * 100;
      const age = ageY == null ? 50 : ageY < 1 ? 20 : ageY < 2 ? 50 : ageY < 5 ? 75 : ageY < 12 ? 90 : 80;
      const chase = 40 + 60 * chaseW;
      const conc = s.conc == null ? 60 : s.conc > 0.5 ? 25 : s.conc > 0.3 ? 55 : 80;
      const score = Math.round(0.3 * mom + 0.2 * breadth + 0.15 * age + 0.25 * chase + 0.1 * conc);

      const flags = [];
      if (s.conc > 0.4) flags.push(`${Math.round(s.conc * 100)}% of the set's value is one card (${s.cards[0]?.name}) — the "set" is really that card.`);
      if ((s.worthN || 0) < 15) flags.push(`Only ${s.worthN} cards worth $1 or more — thin market.`);
      if (c[90].val != null && c[90].top != null && c[90].top - c[90].val >= 20) flags.push(`The top 10 is up far more than the rest of the set (${pctTxt(c[90].top)} vs ${pctTxt(c[90].val)}) — the move is in the chase cards only.`);
      if (c[90].val != null && c[90].top != null && c[90].val - c[90].top >= 15) flags.push(`The rest of the set is rising faster than its chase cards (${pctTxt(c[90].val)} vs ${pctTxt(c[90].top)}) — broad collector demand, often the start of a re-rating.`);
      const rebuilt = pts.some((p) => p[3] === 1), imported = pts.some((p) => p[3] === 2);
      return { ...s, breadth90: br, c, ageY, chaseCards, chaseTop6, inBudget, call, why, score, flags, pts, rebuilt, imported };
    });
  }

  const F = { q: "", call: "", sort: "score" };
  let cache = null;

  async function load() {
    if (cache) return cache;
    const [index, hist] = await Promise.all([
      fetch("data/sets_index.json", { cache: "no-cache" }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
      fetch("data/sets_history.json", { cache: "no-cache" }).then((r) => (r.ok ? r.json() : { series: {} })).catch(() => ({ series: {} })),
    ]);
    cache = index ? { index, hist } : null;
    return cache;
  }

  const SORTS = {
    score: { label: "Best set to buy into", fn: (a, b) => CALLS[a.call].rank - CALLS[b.call].rank || b.score - a.score },
    m90: { label: "Top 10, 90-day change", fn: (a, b) => (b.c[90].top ?? -1e9) - (a.c[90].top ?? -1e9) },
    m180: { label: "Top 10, 180-day change", fn: (a, b) => (b.c[180].top ?? -1e9) - (a.c[180].top ?? -1e9) },
    m30: { label: "Top 10, 30-day change", fn: (a, b) => (b.c[30].top ?? -1e9) - (a.c[30].top ?? -1e9) },
    top10: { label: "Top 10 value", fn: (a, b) => b.top10 - a.top10 },
    value: { label: "Whole-set value", fn: (a, b) => b.value - a.value },
    newest: { label: "Newest first", fn: (a, b) => (b.release || "").localeCompare(a.release || "") },
  };

  /* ------------------------------------------------------------ mini graphs --- */
  /** Area sparkline sized to its tile; green when the period is up, red when down. */
  function mini(pts, label) {
    if (!pts || pts.length < 2) return `<div class="mini mini-empty">Graph fills in as daily prices build</div>`;
    const W = 240, H = 52;
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), lo = Math.min(...ys), hi = Math.max(...ys);
    const X = (x) => 2 + ((x - x0) / (x1 - x0 || 1)) * (W - 4), Y = (y) => H - 4 - ((y - lo) / (hi - lo || 1)) * (H - 10);
    const line = pts.map((p, i) => `${i ? "L" : "M"}${X(p[0]).toFixed(1)},${Y(p[1]).toFixed(1)}`).join("");
    const up = ys[ys.length - 1] >= ys[0];
    const col = up ? "var(--good)" : "var(--bad)";
    return `<svg class="mini" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="${label}">
      <path d="${line}L${X(x1).toFixed(1)},${H}L${X(x0).toFixed(1)},${H}Z" fill="${col}" opacity=".12"/>
      <path d="${line}" fill="none" stroke="${col}" stroke-width="2" vector-effect="non-scaling-stroke" stroke-linejoin="round"/></svg>`;
  }
  const setPts = (r) => r.pts.filter((p) => p[2] != null).map((p) => [p[0], p[2]]);

  /** Era index: each set's top 10 as a share of today's, averaged over the sets priced that day. */
  function eraPts(sets) {
    const by = new Map();
    const real = sets.filter((r) => r.kind !== "promo" && r.top10);
    for (const r of real) for (const [d, v] of setPts(r)) { const a = by.get(d) || []; a.push(v / r.top10); by.set(d, a); }
    const need = Math.max(2, Math.ceil(real.length * 0.5));
    return [...by.entries()].filter(([, a]) => a.length >= need || real.length < 2).sort((a, b) => a[0] - b[0]).map(([d, a]) => [d, (a.reduce((x, y) => x + y, 0) / a.length) * 100]);
  }
  const median = (a) => { const v = a.filter((x) => x != null).sort((x, y) => x - y); const n = v.length; return n ? (n % 2 ? v[n >> 1] : (v[n / 2 - 1] + v[n / 2]) / 2) : null; };

  function eras(rows) {
    const m = new Map();
    for (const r of rows) { const k = r.series || "Other"; (m.get(k) || m.set(k, []).get(k)).push(r); }
    const thisYear = new Date().getUTCFullYear();
    return [...m.entries()].map(([name, list]) => {
      const sets = list.filter((r) => r.kind !== "promo");
      const years = list.map((r) => +(r.release || "").slice(0, 4)).filter(Boolean);
      const lo = Math.min(...years), hi = Math.max(...years);
      const first = sets.slice().sort((a, b) => (a.release || "").localeCompare(b.release || "")).find((r) => r.logo);
      return {
        name, list, sets, logo: first?.logo || null, latest: hi || 0,
        years: !years.length ? "" : hi >= thisYear ? `${lo}+` : lo === hi ? `${lo}` : `${lo}–${hi}`,
        cards: list.reduce((a, r) => a + (r.seen || r.n || 0), 0),
        m90: median(sets.map((r) => r.c[90].top)), buys: sets.filter((r) => r.call === "buy" || r.call === "accumulate").length,
        pts: eraPts(sets),
      };
    }).sort((a, b) => b.latest - a.latest || a.name.localeCompare(b.name));
  }

  // Set and series logos come from Scrydex; without one the tile just shows its name below.
  const logoImg = (src, alt, esc) => (src ? `<img class="tile-logo" src="${esc(src)}" alt="${esc(alt)} logo" loading="lazy" onerror="this.remove()">` : "");

  function setTile(r, esc) {
    return `<a class="tile set-tile" href="#sets/set/${encodeURIComponent(r.id)}">
      <div class="tile-top">${logoImg(r.logo, r.name, esc)}<span class="sig ${CALLS[r.call].cls}">${CALLS[r.call].label}</span></div>
      <div class="tile-name">${esc(r.name)}</div>
      <div class="tile-sub">${r.release ? fmtDate(r.release) : "release date unknown"}${r.kind === "promo" ? " · promo group" : ""}</div>
      ${mini(setPts(r).map(([d, v]) => [d, v]), `Top 10 value of ${esc(r.name)} over time`)}
      <div class="tile-stats">
        <div>Top 10<strong>${money(r.top10)}</strong></div>
        <div>90d<strong>${pctCell(r.c[90].top)}</strong></div>
        <div>180d<strong>${pctCell(r.c[180].top)}</strong></div>
      </div>
      <div class="chips"><span class="chip"><b>${r.seen || r.n}</b> cards</span>${r.breadth90 != null ? `<span class="chip"><b>${Math.round(r.breadth90 * 100)}%</b> rising</span>` : ""}<span class="chip">score <b>${r.score}</b></span>${r.bestSealed && ["strong_buy", "buy", "accumulate"].includes(r.bestSealed.signal) ? `<span class="chip chip-good">sealed: <b>${SEALED_LABEL[r.bestSealed.signal]}</b></span>` : ""}</div>
    </a>`;
  }
  const SEALED_LABEL = { strong_buy: "Strong buy", buy: "Buy", accumulate: "Accumulate" };

  function eraTile(e, esc) {
    return `<a class="tile era-tile" href="#sets/era/${encodeURIComponent(e.name)}">
      <div class="tile-top">${logoImg(e.logo, e.name, esc)}</div>
      <div class="tile-name">${esc(e.name)}</div>
      <div class="tile-sub">${esc(e.years)}</div>
      ${mini(e.pts, `${esc(e.name)} sets over time`)}
      <div class="tile-stats"><div>Median set, 90d<strong>${pctCell(e.m90)}</strong></div>${e.buys ? `<div>Worth a look<strong>${e.buys} set${e.buys === 1 ? "" : "s"}</strong></div>` : ""}</div>
      <div class="chips"><span class="chip"><b>${e.sets.length}</b> set${e.sets.length === 1 ? "" : "s"}</span><span class="chip"><b>${e.cards.toLocaleString()}</b> cards</span></div>
    </a>`;
  }

  /* ------------------------------------------------- sealed products per set --- */
  // TCGplayer names sets "SWSH07: Evolving Skies" or "SV: Scarlet & Violet 151"; Scrydex says "Evolving Skies", "151".
  const norm = (n) => String(n || "").toLowerCase().replace(/^[a-z0-9.\- ]{1,12}:\s*/, "").replace(/&/g, "and").replace(/[^a-z0-9]+/g, " ").replace(/\b(set|pokemon)\b/g, " ").replace(/\s+/g, " ").trim();
  function sealedFor(r, sealedRows) {
    const want = norm(r.name);
    if (!want) return [];
    const rows = (sealedRows || []).filter((p) => p.set && p.set.kind !== "catchall");
    // "XY - Evolutions" names its series with a dash. Exact names win; the ends-with match is only a fallback,
    // or XY Evolutions also picks up Prismatic Evolutions (#20).
    const exact = rows.filter((p) => [p.set.name, String(p.set.name).replace(/^[a-z0-9&]{1,8}\s+-\s+/i, "")].some((n) => norm(n) === want));
    return exact.length || want.length < 3 ? exact : rows.filter((p) => norm(p.set.name).endsWith(" " + want));
  }
  const SIG_ORDER = ["strong_buy", "buy", "verify", "accumulate", "wait", "overheated", "falling", "pass", "no_call"];
  const bestSealed = (list) => list.slice().sort((a, b) => SIG_ORDER.indexOf(a.signal) - SIG_ORDER.indexOf(b.signal) || b.score - a.score)[0];

  /* ----------------------------------------------------------------- views --- */
  async function render(main, ctx) {
    const { esc } = ctx;
    main.innerHTML = `<h1>Sets</h1><p class="lede">Loading…</p>`;
    const data = await load();
    if (main.dataset.view !== "sets") return;
    if (!data) {
      ctx.fallback(); // the sealed view of each set, until card values arrive
      main.insertAdjacentHTML("afterbegin", `<div class="banner" style="padding:0;margin:0 0 12px"><p><strong>Card values for every set aren't loaded yet</strong> — this is the sealed view for now. Run Actions → <strong>Set values</strong> → Run workflow (tick “Also import daily history” the first time). When it finishes, this tab becomes the era browser with graphs.</p></div>`);
      return;
    }
    const rows = analyse(data.index, data.hist, ctx);
    for (const r of rows) { r.sealed = sealedFor(r, ctx.sealed); r.bestSealed = r.sealed.length ? bestSealed(r.sealed) : null; }
    const parts = location.hash.slice(1).split("/").map(decodeURIComponent);
    if (parts[1] === "set" || (parts[1] && parts[1] !== "era")) return detail(main, ctx, rows.find((r) => r.id === (parts[1] === "set" ? parts[2] : parts[1])), rows);
    const eraList = eras(rows);
    if (parts[1] === "era") return eraView(main, ctx, eraList.find((e) => e.name === parts[2]), rows, data);

    const age = Math.floor((Date.now() - Date.parse(data.index.checkedAt)) / DAY);
    const real = rows.filter((r) => r.kind !== "promo");
    const counts = Object.fromEntries(Object.keys(CALLS).map((k) => [k, real.filter((r) => r.call === k).length]));
    main.innerHTML = `
      <h1>Sets</h1>
      <p class="lede">Every English set: what its cards are worth and how that's moving, plus its sealed products. Pick an era, then a set. Graphs show each set's <strong>top 10</strong> — its ten most valuable cards today, the chase basket investors buy.${data.index.packOnly ? " Only cards found in packs count, never tournament, staff or store stamps." : ""}</p>
      ${age > 1 ? `<div class="banner" style="padding:0;margin:12px 0 0"><p><strong>Set prices are ${age} days old.</strong> The Set values workflow should run every evening — check the Actions tab.</p></div>` : ""}
      <p class="small muted" style="margin:10px 0 0">Scrydex raw near-mint prices as of ${fmtDate(data.index.asOf)} · ${real.length} sets · ${data.index.historySets ? `daily history imported for ${data.index.historySets} sets` : "points before today rebuilt from Scrydex's 7/30/90/180-day price trends"}.</p>
      <div class="controls">
        <input type="search" id="setq" placeholder="Search any set" value="${esc(F.q)}" aria-label="Search sets">
        <div class="seg segwrap" role="group" aria-label="Calls">
          <button data-scall="" aria-pressed="${F.call === ""}">Eras</button>
          ${["buy", "accumulate", "overheated", "falling"].map((k) => `<button data-scall="${k}" aria-pressed="${F.call === k}">${CALLS[k].label} (${counts[k]})</button>`).join("")}
        </div>
        <button class="btn" id="setask">Ask Claude for set picks</button>
      </div>
      <div id="setgrid"></div>
      ${howCalls(ctx)}`;
    const draw = () => {
      const q = F.q.trim().toLowerCase();
      const grid = main.querySelector("#setgrid");
      if (!q && !F.call) { grid.innerHTML = `<div class="tiles">${eraList.map((e) => eraTile(e, esc)).join("")}</div>`; return; }
      const list = real.filter((r) => (!F.call || r.call === F.call) && (!q || r.name.toLowerCase().includes(q) || (r.series || "").toLowerCase().includes(q))).sort(SORTS.score.fn);
      grid.innerHTML = list.length ? `<p class="small muted">${list.length} set${list.length === 1 ? "" : "s"}${F.call ? ` called ${CALLS[F.call].label}` : ""}${q ? ` matching “${esc(F.q)}”` : ""}</p><div class="tiles">${list.map((r) => setTile(r, esc)).join("")}</div>` : `<div class="empty">No sets match.</div>`;
    };
    main.querySelectorAll("[data-scall]").forEach((x) => (x.onclick = () => { F.call = x.dataset.scall; render(main, ctx); }));
    main.querySelector("#setq").addEventListener("input", (e) => { F.q = e.target.value; draw(); });
    main.querySelector("#setask").onclick = () => ctx.askClaude(picksPrompt(real, data.index, ctx));
    draw();
  }

  function eraView(main, ctx, e, rows, data) {
    const { esc } = ctx;
    if (!e) { location.hash = "#sets"; return; }
    main.innerHTML = `
      <p><a href="#sets">← All eras</a></p>
      <div class="era-head">${logoImg(e.logo, e.name, esc)}<div><h1 style="margin:0">${esc(e.name)}</h1><p class="lede" style="margin:2px 0 0">${esc(e.years)} · ${e.sets.length} set${e.sets.length === 1 ? "" : "s"} · ${e.cards.toLocaleString()} cards · median set ${pctTxt(e.m90)} over 90 days</p></div></div>
      <div class="controls">
        <select id="setsort" aria-label="Sort">${Object.entries(SORTS).map(([k, v]) => `<option value="${k}" ${F.sort === k ? "selected" : ""}>${v.label}</option>`).join("")}</select>
      </div>
      <div id="eragrid"></div>
      ${howCalls(ctx)}`;
    const draw = () => {
      const sets = e.sets.slice().sort(SORTS[F.sort].fn), promos = e.list.filter((r) => r.kind === "promo");
      main.querySelector("#eragrid").innerHTML = `<div class="tiles">${sets.map((r) => setTile(r, esc)).join("")}</div>
        ${promos.length ? `<h2 style="margin-top:24px">Promo groups</h2><p class="small muted">Cards released over several years, so their graph mixes many markets.</p><div class="tiles">${promos.map((r) => setTile(r, esc)).join("")}</div>` : ""}`;
    };
    main.querySelector("#setsort").addEventListener("input", (ev) => { F.sort = ev.target.value; draw(); });
    draw();
    window.scrollTo(0, 0);
  }

  const howCalls = (ctx) => `<details class="small muted" style="margin-top:20px"><summary>How the calls work</summary>
        <p>Most cautious rule first: <strong>Falling</strong> — top 10 down 8%+ in 30 days and 15%+ in 90. <strong>Overheated</strong> — top 10 up ${(ctx.config.setValues?.buyMax90) ?? 60}%+ in 90 days or 25%+ in 30. <strong>Still printing</strong> — under a year old. <strong>Buy into</strong> — at least two years old, top 10 up 8% or more in 90 days without going parabolic, still rising this month, and at least 55% of its $1+ cards rising (a whole-set move, like Arceus). <strong>Accumulate</strong> — at least two years old, flat or down over six months, turning up this month, most cards rising. Otherwise <strong>Watch</strong>. The score adds steady momentum, breadth, age, chase Pokémon in the top 10, and whether the set is more than one card. “Rising” is the share of cards worth $1+ that are up over 90 days. Era graphs average each set's top 10 as a share of today's value. Points before real daily history are rebuilt from Scrydex's per-card trends. Heuristics, not financial advice.</p></details>`;

  function detail(main, ctx, r, rows) {
    const { esc } = ctx;
    if (!r) { location.hash = "#sets"; return; }
    const st = CALLS[r.call];
    main.innerHTML = `
      <p><a href="#sets">All eras</a> / <a href="#sets/era/${encodeURIComponent(r.series || "Other")}">${esc(r.series || "Other")}</a></p>
      <div class="era-head">${logoImg(r.logo, r.name, esc)}<h1 style="margin:0">${esc(r.name)}</h1></div>
      <p class="lede">${esc(r.series || "")}${r.release ? ` · released ${fmtDate(r.release)}` : ""} · ${r.n} cards priced · Scrydex raw near-mint, ${fmtDate(cache.index.asOf)}</p>
      <div class="controls"><span class="sig ${st.cls}">${st.label}</span><span class="small">score ${r.score}</span><button class="btn" id="set1ask">Ask Claude about this set</button></div>
      <p>${esc(r.why)}</p>
      ${r.flags.length ? `<ul class="gflags" style="padding-left:20px">${r.flags.map((f) => `<li>${esc(f)}</li>`).join("")}</ul>` : ""}
      <div class="table-wrap"><table><thead><tr><th></th><th class="num">Today</th><th class="num">7d</th><th class="num">30d</th><th class="num">90d</th><th class="num">180d</th><th class="num">1y</th></tr></thead><tbody>
        <tr><td>Top 10 cards</td><td class="num">${money(r.top10)}</td>${[7, 30, 90, 180, 365].map((d) => `<td class="num">${pctCell(r.c[d].top)}</td>`).join("")}</tr>
        <tr><td>Whole set</td><td class="num">${money(r.value)}</td>${[7, 30, 90, 180, 365].map((d) => `<td class="num">${pctCell(r.c[d].val)}</td>`).join("")}</tr>
      </tbody></table></div>
      <h2 style="margin-top:20px">Top 10 value over time</h2>
      <div id="setchart"></div>
      <p class="small muted">${r.imported ? "Daily points from Scrydex's price history for today's top 10 cards." : ""} ${r.rebuilt ? "Some points are rebuilt from Scrydex's 7/30/90/180-day trends." : ""} A year of real history needs the daily run to keep going until ${fmtDate(new Date(Date.parse(cache.index.asOf) + 365 * DAY).toISOString())}${r.imported ? " (or less, counting the imported history)" : ""}.</p>
      <h2 style="margin-top:20px">Sealed</h2>
      ${r.sealed.length ? (() => {
        const sorted = r.sealed.slice().sort((a, b) => SIG_ORDER.indexOf(a.signal) - SIG_ORDER.indexOf(b.signal) || b.score - a.score);
        const tbl = (list) => `<div class="table-wrap"><table><thead><tr><th>Product</th><th class="num">Market</th><th class="num">Buy under</th><th>Call</th></tr></thead><tbody>
          ${list.map((p) => `<tr data-open="${esc(p.id)}" class="clickrow"><td class="pname">${esc(p.name)}</td><td class="num">${money(p.price)}</td><td class="num">${money(p.target)}</td><td>${ctx.sigPill(p.signal)}<div class="small muted">score ${p.score}</div></td></tr>`).join("")}</tbody></table></div>`;
        return tbl(sorted.slice(0, 8)) + (sorted.length > 8 ? `<details style="margin-top:8px"><summary class="small">All ${sorted.length} sealed products</summary>${tbl(sorted.slice(8))}</details>` : "");
      })() : `<p class="small muted">No sealed products from this set are tracked (the sealed side follows sets with a card from your chase list).</p>`}
      <h2 style="margin-top:20px">Top 10 cards</h2>
      <div class="table-wrap"><table><thead><tr><th>Card</th><th class="num">Raw NM</th><th class="num">30d</th><th class="num">90d</th><th class="num">180d</th></tr></thead><tbody>
        ${r.cards.map((x) => `<tr><td class="pname">${esc(x.name)} <span class="muted small">${esc(x.number || "")} · ${esc(variantName(x.variant))}</span>${x.chase && !x.name.toLowerCase().startsWith(x.chase.toLowerCase()) ? ` <span class="tier-tag">· ${esc(x.chase)}</span>` : ""}</td><td class="num">${money(x.price)}</td><td class="num">${pctCell(x.ch30)}</td><td class="num">${pctCell(x.ch90)}</td><td class="num">${pctCell(x.ch180)}</td></tr>`).join("")}
      </tbody></table></div>
      <p class="small">${r.inBudget.length ? `In your budget (${money(ctx.budget.budgetMin)}–${money(ctx.budget.budgetMax)}): ${r.inBudget.map((x) => `${esc(x.name)} ${money(x.price)}`).join(" · ")}.` : `None of its top 10 cards are in your ${money(ctx.budget.budgetMin)}–${money(ctx.budget.budgetMax)} budget.`} The Singles tab scores individual cards of your top-6 Pokémon.</p>`;
    const pts = r.pts.filter((p) => p[2] != null).map((p) => [dayDate(p[0]).getTime(), p[2]]);
    if (global.Charts) global.Charts.priceChart(main.querySelector("#setchart"), pts, []);
    main.querySelector("#set1ask").onclick = () => ctx.askClaude(setPrompt(r, ctx));
    window.scrollTo(0, 0);
  }

  const variantName = (v) => ({ normal: "non-holo", holofoil: "holo", reverseHolofoil: "reverse holo", unlimited: "unlimited" }[v] || String(v || "").replace(/([A-Z])/g, " $1").toLowerCase());

  const intro = (b) => `Act as a veteran Pokémon TCG investor. I buy singles (raw, sometimes PSA 10) of popular Pokémon to hold 4+ years, budget ${money(b.budgetMin)}–${money(b.budgetMax)} per card, sweet spot up to ${money(b.sweetSpotMax)}. I'd also consider sealed product from a set if it's the better way in.`;
  const line = (r) => `- ${r.name} (${r.series || "?"}, ${r.release?.slice(0, 4) || "?"}): top 10 ${money(r.top10)}, 30d ${pctTxt(r.c[30].top)}, 90d ${pctTxt(r.c[90].top)}, 180d ${pctTxt(r.c[180].top)}${r.c[365].top != null ? `, 1y ${pctTxt(r.c[365].top)}` : ""}; whole set ${money(r.value)} (90d ${pctTxt(r.c[90].val)}); ${r.breadth90 == null ? "" : `${Math.round(r.breadth90 * 100)}% of $1+ cards rising; `}top cards ${r.cards.slice(0, 3).map((x) => `${x.name} ${money(x.price)}`).join(", ")}; my tracker: ${CALLS[r.call].label}, score ${r.score}`;

  function picksPrompt(rows, index, ctx) {
    const by = (k) => rows.filter((r) => r.call === k).sort((a, b) => b.score - a.score);
    const pick = [...by("buy").slice(0, 10), ...by("accumulate").slice(0, 8)];
    const hot = by("overheated").slice(0, 6);
    return [
      intro(ctx.budget),
      `My tracker prices every English set daily from Scrydex (raw near-mint, ${index.asOf}). Changes before my daily history began are rebuilt from Scrydex's price trends. Search the web for recent news on these sets (reprints such as Classic Collection or other re-releases, anniversary products, Pokémon game or anime news, sealed prices, PSA population surges), then tell me which 3–5 sets you'd actually buy into now, which you'd skip, and how to buy in (which cards in my budget, or sealed). Give a max price for each card you suggest. Point out where my tracker's call looks wrong and which fact it's missing.`,
      "", "Sets my tracker likes:", ...pick.map(line),
      "", "Sets it calls overheated (tell me if any is still worth it):", ...hot.map(line),
      "", "Only use sales and news from the last few weeks, and say how recent each figure you quote is.",
    ].join("\n");
  }

  function setPrompt(r, ctx) {
    return [
      intro(ctx.budget),
      `Give me a second opinion on buying into this set. Search the web for recent sales and news first (reprints, anniversary products, PSA population, sealed prices) and tell me how recent each figure you quote is.`,
      "", line(r),
      `Top 10 cards today: ${r.cards.map((x) => `${x.name} ${x.number || ""} (${variantName(x.variant)}) ${money(x.price)}, 90d ${pctTxt(x.ch90)}`).join("; ")}.`,
      r.flags.length ? `My tracker's warnings: ${r.flags.join(" ")}` : "",
      `My tracker's call: ${CALLS[r.call].label} — ${r.why}`,
      "", "Is this a whole-set re-rating (like Platinum Arceus) or a few cards spiking? Would you buy in now, wait for a pullback, or skip? Which specific cards in my budget (or sealed) are the best way in, with a max price each? Biggest risks (reprints, more supply, the move already being priced in)?",
    ].filter(Boolean).join("\n");
  }

  global.SetValues = { analyse, render, CALLS };
})(window);
