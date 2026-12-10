/* Sealed Vault — Set values tab.
 *
 * What every English set's cards are worth (scripts/set_index.py, Scrydex, daily), how that has moved,
 * and which sets look worth buying into. Two numbers per set:
 *   Top 10  today's ten most valuable cards — the chase basket investors buy and sealed prices follow.
 *   Value   every card at its main printing's raw near-mint price.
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
      for (const d of [7, 30, 90, 180]) c[d] = { top: ch(s.top10, t(d).top10), val: ch(s.value, t(d).value) };
      const y = pointBack(pts, 365, 2);
      c[365] = { top: y ? ch(s.top10, y[2]) : null, val: y && y[1] ? ch(s.value, y[1]) : null };
      const ageY = s.release ? (now - Date.parse(s.release + "T00:00:00Z")) / DAY / 365.25 : null;
      const chaseCards = s.cards.filter((x) => x.chase);
      const chaseTop6 = chaseCards.filter((x) => top6.has(x.chase.toLowerCase()));
      const chaseW = Math.min(1, chaseCards.reduce((a, x) => a + (weights[x.chase.toLowerCase()] ?? 0.6), 0) / 2);
      const inBudget = s.cards.filter((x) => x.price >= b.budgetMin && x.price <= b.budgetMax);
      const m30 = c[30].top, m90 = c[90].top, m180 = c[180].top, br = s.breadth90;

      // The call, most cautious rule first.
      let call, why;
      if (s.kind === "promo") { call = "watch"; why = "A promo group, not one set: its cards came out over years, so its index mixes many markets."; }
      else if (m30 != null && m90 != null && m30 <= -8 && m90 <= -15) { call = "falling"; why = `Top 10 down ${pctTxt(m30)} in 30 days and ${pctTxt(m90)} in 90 — let it find a floor.`; }
      else if ((m90 != null && m90 >= sv.buyMax90) || (m30 != null && m30 >= 25)) { call = "overheated"; why = `Top 10 up ${pctTxt(m90)} in 90 days${m30 != null ? ` (${pctTxt(m30)} in 30)` : ""}. Runs this steep usually give some back — wait for a pullback before buying in.`; }
      else if (ageY != null && ageY < 1) { call = "printing"; why = "Under a year old and likely still being printed — singles usually keep sliding until printing stops."; }
      else if (m90 != null && m90 >= 8 && (m30 ?? 0) >= 0 && br != null && br >= 0.55 && ageY >= 2) { call = "buy"; why = `Steady, broad climb: top 10 ${pctTxt(m90)} in 90 days with ${Math.round(br * 100)}% of its cards rising — demand for the whole set, not one card — and not parabolic.`; }
      else if (ageY >= 2 && m180 != null && m180 <= 10 && m30 != null && m30 >= 3 && (br ?? 0) >= 0.5) { call = "accumulate"; why = `Flat for six months (${pctTxt(m180)}) and turning up (${pctTxt(m30)} in 30 days) with most cards rising — the early part of a move like Arceus had.`; }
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
      return { ...s, c, ageY, chaseCards, chaseTop6, inBudget, call, why, score, flags, pts, rebuilt, imported };
    });
  }

  const F = { q: "", call: "", era: "", sort: "score", promos: false };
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

  async function render(main, ctx) {
    const { esc } = ctx;
    main.innerHTML = `<h1>Set values</h1><p class="lede">Loading…</p>`;
    const data = await load();
    if (main.dataset.view !== "setvalues") return;
    if (!data) {
      main.innerHTML = `<h1>Set values</h1><div class="empty" style="margin-top:16px;text-align:left">
        <p><strong>No set data yet.</strong> Actions → <strong>Set values</strong> → Run workflow. Tick “Also import daily history” the first time for full charts (about 10,000 Scrydex credits, once). After that it runs every evening (about 250–300 credits a day).</p></div>`;
      return;
    }
    const rows = analyse(data.index, data.hist, ctx);
    const arg = decodeURIComponent((location.hash.split("/")[1] || ""));
    if (arg) return detail(main, ctx, rows.find((r) => r.id === arg), rows);
    const age = Math.floor((Date.now() - Date.parse(data.index.checkedAt)) / DAY);
    const eras = [...new Set(rows.map((r) => r.series).filter(Boolean))];
    const shown = rows.filter((r) => F.promos || r.kind !== "promo");
    const counts = Object.fromEntries(Object.keys(CALLS).map((k) => [k, shown.filter((r) => r.call === k).length]));
    main.innerHTML = `
      <h1>Set values</h1>
      <p class="lede">What every English set's cards are worth and how fast that's moving. <strong>Top 10</strong> is the set's ten most valuable cards today — the chase basket investors buy. Changes compare the same cards' prices then.</p>
      ${age > 1 ? `<div class="banner" style="padding:0;margin:12px 0 0"><p><strong>Set prices are ${age} days old.</strong> The Set values workflow should run every evening — check the Actions tab.</p></div>` : ""}
      <p class="small muted" style="margin:10px 0 0">Scrydex raw near-mint prices as of ${fmtDate(data.index.asOf)} · ${rows.length} sets · ${data.index.historySets ? `daily top-10 history imported for ${data.index.historySets} sets` : "changes before today are rebuilt from Scrydex's 7/30/90/180-day price trends (daily history builds from here)"}.</p>
      <div class="controls">
        <div class="seg segwrap" role="group" aria-label="Call">
          <button data-scall="" aria-pressed="${F.call === ""}">All</button>
          ${["buy", "accumulate", "overheated", "falling"].map((k) => `<button data-scall="${k}" aria-pressed="${F.call === k}">${CALLS[k].label} (${counts[k]})</button>`).join("")}
        </div>
        <input type="search" id="setq" placeholder="Search set" value="${esc(F.q)}" aria-label="Search sets">
        <select id="setera" aria-label="Series"><option value="">All series</option>${eras.map((e) => `<option ${F.era === e ? "selected" : ""}>${esc(e)}</option>`).join("")}</select>
        <select id="setsort" aria-label="Sort">${Object.entries(SORTS).map(([k, v]) => `<option value="${k}" ${F.sort === k ? "selected" : ""}>${v.label}</option>`).join("")}</select>
        <label class="small" style="display:inline-flex;gap:6px;align-items:center"><input type="checkbox" id="setpromo" ${F.promos ? "checked" : ""}> Promo groups</label>
        <button class="btn" id="setask">Ask Claude for set picks</button>
      </div>
      <div class="table-wrap"><table class="settable">
        <thead><tr><th>Set</th><th class="num">Top 10</th><th class="num">30d</th><th class="num">90d</th><th class="num">180d</th><th class="num">1y</th><th class="num">Cards rising</th><th>Call</th></tr></thead>
        <tbody id="setbody"></tbody></table></div>
      <details class="small muted" style="margin-top:20px"><summary>How the calls work</summary>
        <p>${Object.entries(CALLS).map(([, v]) => `<strong>${v.label}</strong>`).join(", ")}. Most cautious rule first: <strong>Falling</strong> — top 10 down 8%+ in 30 days and 15%+ in 90. <strong>Overheated</strong> — top 10 up ${(ctx.config.setValues?.buyMax90) ?? 60}%+ in 90 days or 25%+ in 30. <strong>Still printing</strong> — under a year old. <strong>Buy into</strong> — at least two years old, top 10 up 8% or more in 90 days without going parabolic, still rising this month, and at least 55% of its $1+ cards rising (a whole-set move, like Arceus). <strong>Accumulate</strong> — at least two years old, flat or down over six months, turning up this month, most cards rising. The score adds steady momentum, breadth, age, chase Pokémon in the top 10, and whether the set is more than one card. “Cards rising” is the share of cards worth $1+ that are up over 90 days. Changes before real daily history exists are rebuilt from Scrydex's per-card trends. Heuristics, not financial advice.</p></details>`;
    const draw = () => {
      const q = F.q.trim().toLowerCase();
      const list = shown.filter((r) => (!F.call || r.call === F.call) && (!F.era || r.series === F.era) && (!q || r.name.toLowerCase().includes(q))).sort(SORTS[F.sort].fn);
      main.querySelector("#setbody").innerHTML = list.map((r) => `<tr data-set="${esc(r.id)}" tabindex="0">
        <td class="pname">${esc(r.name)}<div class="small muted">${esc(r.series || "")}${r.release ? ` · ${r.release.slice(0, 4)}` : ""}${r.chaseCards.length ? ` · ${esc([...new Set(r.chaseCards.map((x) => x.chase))].slice(0, 3).join(", "))}` : ""}</div></td>
        <td class="num">${money(r.top10)}<div class="small muted">set ${money(r.value)}</div></td>
        <td class="num">${pctCell(r.c[30].top)}</td><td class="num">${pctCell(r.c[90].top)}</td><td class="num">${pctCell(r.c[180].top)}</td><td class="num">${pctCell(r.c[365].top)}</td>
        <td class="num">${r.breadth90 == null ? "—" : Math.round(r.breadth90 * 100) + "%"}</td>
        <td><span class="sig ${CALLS[r.call].cls}">${CALLS[r.call].label}</span><div class="small muted">score ${r.score}</div></td></tr>`).join("") || `<tr><td colspan="8" class="muted">No sets match.</td></tr>`;
    };
    main.querySelectorAll("[data-scall]").forEach((x) => (x.onclick = () => { F.call = x.dataset.scall; render(main, ctx); }));
    const upd = () => { F.q = main.querySelector("#setq").value; F.era = main.querySelector("#setera").value; F.sort = main.querySelector("#setsort").value; draw(); };
    ["#setq", "#setera", "#setsort"].forEach((x) => main.querySelector(x).addEventListener("input", upd));
    main.querySelector("#setpromo").onchange = (e) => { F.promos = e.target.checked; render(main, ctx); };
    main.querySelector("#setbody").addEventListener("click", (e) => { const tr = e.target.closest("tr[data-set]"); if (tr) location.hash = "#setvalues/" + encodeURIComponent(tr.dataset.set); });
    main.querySelector("#setbody").addEventListener("keydown", (e) => { if (e.key === "Enter") { const tr = e.target.closest("tr[data-set]"); if (tr) tr.click(); } });
    main.querySelector("#setask").onclick = () => ctx.askClaude(picksPrompt(shown, data.index, ctx));
    draw();
  }

  function detail(main, ctx, r, rows) {
    const { esc } = ctx;
    if (!r) { location.hash = "#setvalues"; return; }
    const st = CALLS[r.call];
    main.innerHTML = `
      <p><a href="#setvalues">← All sets</a></p>
      <h1>${esc(r.name)}</h1>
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
      <h2 style="margin-top:20px">Top 10 cards</h2>
      <div class="table-wrap"><table><thead><tr><th>Card</th><th class="num">Raw NM</th><th class="num">30d</th><th class="num">90d</th><th class="num">180d</th></tr></thead><tbody>
        ${r.cards.map((x) => `<tr><td class="pname">${esc(x.name)} <span class="muted small">${esc(x.number || "")} · ${esc(variantName(x.variant))}</span>${x.chase ? ` <span class="tier-tag">· ${esc(x.chase)}</span>` : ""}</td><td class="num">${money(x.price)}</td><td class="num">${pctCell(x.ch30)}</td><td class="num">${pctCell(x.ch90)}</td><td class="num">${pctCell(x.ch180)}</td></tr>`).join("")}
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
