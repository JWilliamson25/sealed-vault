/* Sealed Vault — Grading gaps tab.
 *
 * Cards whose raw copies are cheap but whose PSA 9 / PSA 10 copies sell for many times more, found by
 * scripts/grading_gaps.py (Scrydex search weekly, each candidate's eBay sales daily).
 *
 * Rules:
 *  - Graded values come only from actual eBay sales in the sales window (salesWindowDays, 6 months by
 *    default — low-population cards don't sell every month), never from a price guide.
 *  - A card is "Verified" only when its PSA 10 or PSA 9 has sold at least twice in that window, most
 *    recently within freshDays (also 6 months), and the sales were downloaded in the last 3 days.
 *  - The expected value of one attempt uses PSA's population as the odds, scaled down by oddsHaircut
 *    (people only send their best copies, so a random raw copy does worse), selling fees on graded sales,
 *    and the raw price for anything that comes back 8 or lower.
 * Every number shows the date it's from. Heuristics, not financial advice.
 */
(function (global) {
  "use strict";
  const DAY = 86400000;
  const FEE = 0.1325, FEE_FIXED = 1.5; // eBay/TCGplayer-style selling fees on a graded sale
  const RAW_WINDOW = 60, CHECK_STALE = 3;

  const median = (a) => { if (!a.length) return null; const v = a.slice().sort((x, y) => x - y); const n = v.length; return n % 2 ? v[n >> 1] : (v[n / 2 - 1] + v[n / 2]) / 2; };
  const days = (iso, now) => (iso ? Math.floor((now - Date.parse(iso.slice(0, 10) + "T00:00:00Z")) / DAY) : null);
  const fmtDate = (iso) => (iso ? new Date(iso.slice(0, 10) + "T00:00:00Z").toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }) : "—");
  const ago = (n) => (n == null ? "" : n <= 0 ? "today" : n === 1 ? "yesterday" : `${n} days ago`);

  /** Sales of one grade inside the window, with one-off outliers (lots, mislabeled slabs) set aside. */
  function grade(list, now, window) {
    const all = (list || []).filter((r) => days(r[0], now) <= window);
    const m0 = median(all.map((r) => r[1]));
    const kept = all.filter((r) => !m0 || (r[1] <= m0 * 4 && r[1] >= m0 / 4));
    const prices = kept.map((r) => r[1]);
    return {
      n: kept.length, median: median(prices), low: prices.length ? Math.min(...prices) : null, high: prices.length ? Math.max(...prices) : null,
      last: kept[0] || null, lastDays: kept[0] ? days(kept[0][0], now) : null, outliers: all.length - kept.length, sales: kept,
    };
  }

  function analyse(data, opt, nowMs) {
    const now = nowMs ?? Date.now();
    const checkedDays = days(data.checkedAt, now);
    return (data.cards || []).map((c) => {
      const s = c.sold || {};
      const soldDays = s.checkedAt ? days(s.checkedAt, now) : null;
      const WINDOW = opt.salesWindow;
      const g10 = grade(s.psa10, now, WINDOW), g9 = grade(s.psa9, now, WINDOW), raw = grade(s.raw, now, RAW_WINDOW);
      const rawFromSales = raw.n >= 3;
      const rawBuy = rawFromSales ? raw.median : c.guide?.raw ?? null;
      const pop = c.pop && c.pop.total ? c.pop : null;
      const gem = pop ? pop.psa10 / pop.total : null, nine = pop ? pop.psa9 / pop.total : null;

      // Freshness: the whole point of this tab.
      const fresh10 = g10.n >= 2 && g10.lastDays <= opt.freshDays, fresh9 = g9.n >= 2 && g9.lastDays <= opt.freshDays;
      const salesCurrent = soldDays != null && soldDays <= CHECK_STALE;
      let status;
      if (!s.checkedAt) status = "unchecked";
      else if (!g10.n && !g9.n) status = "unconfirmed";
      else if (!salesCurrent) status = "stale";
      else if (fresh10 || fresh9) status = "verified";
      else if ((g10.n && g10.lastDays <= opt.freshDays) || (g9.n && g9.lastDays <= opt.freshDays)) status = "thin";
      else status = "stale";

      // Expected value of grading one raw copy.
      // Only grades that sold within freshDays count. A 10 with no recent sale is valued like a 9.
      const use10 = g10.n > 0 && g10.lastDays <= opt.freshDays, use9 = g9.n > 0 && g9.lastDays <= opt.freshDays;
      const v9 = use9 ? g9.median : null, v10 = use10 ? g10.median : v9;
      let ev = null;
      if (rawBuy != null && pop && (v10 || v9)) {
        const h = opt.oddsHaircut;
        const p10 = v10 ? gem * h : 0, p9 = v9 ? nine * h : 0;
        const net = (v) => v * (1 - FEE) - FEE_FIXED;
        const back = p10 * net(v10 || 0) + p9 * net(v9 || 0) + Math.max(0, 1 - p10 - p9) * rawBuy;
        const cost = rawBuy + opt.gradingFee + opt.shipPerCard;
        ev = { cost, back, profit: back - cost, multiple: back / cost, p10, p9 };
      }
      // Without PSA population there are no odds; show the odds a submission needs to break even instead:
      // p × (graded price after fees) + (1 − p) × raw = raw + grading + shipping.
      let be = null;
      if (rawBuy != null && (v10 || v9)) {
        const cost = rawBuy + opt.gradingFee + opt.shipPerCard, net = (v10 || v9) * (1 - FEE) - FEE_FIXED;
        if (net > rawBuy) { const p = (cost - rawBuy) / (net - rawBuy); be = { p, oneIn: Math.max(1, Math.floor(1 / p)), grade: use10 ? "PSA 10" : "PSA 9 or 10", cost }; }
      }

      // Warnings an experienced buyer would want next to the numbers.
      const flags = [];
      if (g10.n && !use10) flags.push(`PSA 10 last sold ${ago(g10.lastDays)} — too old to count; 10s are valued like 9s here.`);
      if (g9.n && !use9) flags.push(`PSA 9 last sold ${ago(g9.lastDays)} — too old to count.`);
      if (use10 && g10.lastDays > 90) flags.push(`Last PSA 10 sale was ${ago(g10.lastDays)} (${fmtDate(g10.last[0])}) — prices that old may not hold today.`);
      else if (!use10 && use9 && g9.lastDays > 90) flags.push(`Last PSA 9 sale was ${ago(g9.lastDays)} (${fmtDate(g9.last[0])}) — prices that old may not hold today.`);
      if (use10 && g10.n === 1) flags.push(`The PSA 10 value is a single sale (${fmtDate(g10.last[0])}).`);
      if (pop && pop.psa10 <= 2 && g10.n) flags.push(`Only ${pop.psa10} PSA 10${pop.psa10 === 1 ? "" : "s"} exist — every new 10 graded can pull this price down.`);
      const ph = (c.popHist || []).filter((r) => days(r[0], now) <= 60);
      if (ph.length >= 2 && ph[0][1] > 0 && pop && pop.psa10 / ph[0][1] >= 1.25) flags.push(`PSA 10 pop up from ${ph[0][1]} to ${pop.psa10} since ${fmtDate(ph[0][0])} — others are grading this too.`);
      if (c.guide?.raw90 != null && c.guide.raw90 >= 50) flags.push(`Raw price already up ${Math.round(c.guide.raw90)}% in 90 days — the gap is being noticed.`);
      if (g10.n >= 2 && g10.high / g10.low >= 3) flags.push(`PSA 10 sales range ${money(g10.low)}–${money(g10.high)}: thin, jumpy market.`);
      if (g10.outliers + g9.outliers) flags.push(`${g10.outliers + g9.outliers} odd sale${g10.outliers + g9.outliers === 1 ? "" : "s"} (4× off the median) left out.`);
      if (!rawFromSales) flags.push(`Raw price is the ${fmtDate(c.guide?.asOf)} price guide (fewer than 3 raw eBay sales in ${RAW_WINDOW} days).`);
      if (gem != null && gem < 0.03) flags.push(`Under 3% of graded copies get a 10 — most attempts come back 9 or lower.`);

      return { ...c, g10, g9, raw, rawBuy, rawFromSales, pop, gem, nine, ev, be, status, flags, soldDays, checkedDays };
    });
  }

  const money = (v) => (v == null ? "—" : v >= 1000 ? "$" + Math.round(v).toLocaleString() : "$" + v.toFixed(2));
  const STATUS = {
    verified: { label: "Verified", cls: "sig-buy", what: "PSA 9/10 sold at least twice in the last 6 months" },
    thin: { label: "Thin sales", cls: "sig-accumulate", what: "only one recent PSA 9/10 sale, or no population data" },
    stale: { label: "Stale", cls: "sig-overheated", what: "no recent PSA 9/10 sale, or the sales download is old" },
    unconfirmed: { label: "Unconfirmed", cls: "sig-pass", what: "no PSA 9/10 sales in the last 6 months — price guide only" },
    unchecked: { label: "Not checked", cls: "sig-no_call", what: "sales not downloaded yet" },
  };
  const SORTS = {
    breakeven: { label: "Easiest to pay off", fn: (a, b) => (b.be?.p != null ? -b.be.p : -9) - (a.be?.p != null ? -a.be.p : -9) },
    profit: { label: "Expected profit per attempt", fn: (a, b) => (b.ev?.profit ?? -1e9) - (a.ev?.profit ?? -1e9) },
    multiple: { label: "Return per $ spent", fn: (a, b) => (b.ev?.multiple ?? -1) - (a.ev?.multiple ?? -1) },
    psa10: { label: "PSA 10 sold price", fn: (a, b) => (b.g10.median ?? 0) - (a.g10.median ?? 0) },
    gem: { label: "Easiest to gem", fn: (a, b) => (b.gem ?? -1) - (a.gem ?? -1) },
    rarest: { label: "Fewest PSA 10s", fn: (a, b) => (a.pop?.psa10 ?? 1e9) - (b.pop?.psa10 ?? 1e9) },
    raw: { label: "Cheapest raw", fn: (a, b) => (a.rawBuy ?? 1e9) - (b.rawBuy ?? 1e9) },
    recent: { label: "Most recent PSA 10 sale", fn: (a, b) => (a.g10.lastDays ?? 1e9) - (b.g10.lastDays ?? 1e9) },
  };

  const F = { status: "verified", sort: "breakeven", pokemon: "", rawMax: "", q: "", limit: 36 };
  let cache = null;

  function opts(config) {
    const g = config.gradingGaps || {};
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem("sv.gaps") || "{}"); } catch { /* private mode */ }
    return { gradingFee: g.gradingFee ?? 25, shipPerCard: g.shipPerCard ?? 4, oddsHaircut: g.oddsHaircut ?? 0.7, freshDays: g.freshDays ?? 180, salesWindow: g.salesWindowDays ?? 180, ...saved };
  }
  function saveOpt(k, v) {
    try { const s = JSON.parse(localStorage.getItem("sv.gaps") || "{}"); s[k] = v; localStorage.setItem("sv.gaps", JSON.stringify(s)); } catch { /* private mode */ }
  }

  async function render(main, ctx) {
    const { esc, config } = ctx;
    main.innerHTML = `<h1>Grading gaps</h1><p class="lede">Loading…</p>`;
    if (!cache) {
      cache = await fetch("data/grading_gaps.json", { cache: "no-cache" }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    }
    if (main.dataset.view !== "gaps") return; // the user moved on while it loaded
    if (!cache) {
      main.innerHTML = `<h1>Grading gaps</h1>
        <div class="empty" style="margin-top:16px;text-align:left">
          <p><strong>No grading-gap data yet.</strong> This tab needs actual eBay sales, which come from Scrydex:</p>
          <ol>
            <li>Make sure the repo has the <code>SCRYDEX_API_KEY</code> and <code>SCRYDEX_TEAM_ID</code> secrets (Settings → Secrets and variables → Actions). A Scrydex Starter plan (5,000 credits a month) covers this tab: about 60 credits a day plus a weekly search.</li>
            <li>Actions → <strong>Grading gaps</strong> → Run workflow, with “Search for new candidates now” ticked.</li>
            <li>Reload this page when it finishes (a few minutes). After that it runs every evening on its own.</li>
          </ol></div>`;
      return;
    }
    const o = opts(config);
    const rows = analyse(cache, o);
    const mons = [...new Set(rows.map((r) => r.pokemon))].sort();
    const ck = days(cache.checkedAt, Date.now());
    const counts = Object.fromEntries(Object.keys(STATUS).map((k) => [k, rows.filter((r) => r.status === k).length]));
    main.innerHTML = `
      <h1>Grading gaps</h1>
      <p class="lede">Cards with cheap raw copies whose PSA 9 and PSA 10 copies sell for many times more. Graded prices are actual eBay sales from the last ${Math.round(o.salesWindow / 30)} months (low-population cards don't sell every month), never a price guide; every number shows its date.</p>
      ${ck == null || ck > 1 ? `<div class="banner" style="padding:0;margin:12px 0 0"><p><strong>Sales data is ${ck == null ? "missing" : ck + " days old"}.</strong> The Grading gaps workflow should run every evening. Check its last run in the Actions tab; until it runs again, cards drop to “Stale” after ${CHECK_STALE} days.</p></div>` : ""}
      <p class="small muted" style="margin:10px 0 0">eBay sales downloaded ${fmtDate(cache.checkedAt)} (${ago(ck)}) · candidates searched ${fmtDate(cache.discoveredAt)} · ${cache.cards.some((c) => c.pop) ? "PSA population from Scrydex, dated on each card" : "no PSA population (Scrydex stopped supplying it)"} · ${cache.scannedTotal != null ? `PSA sales checked for ${cache.scannedTotal.toLocaleString()} of ${cache.catalogSize.toLocaleString()} printings${cache.scanDue ? ` (${cache.scanDue.toLocaleString()} still to check — a few hundred a day)` : ""} · ` : ""}${cache.cards.length} candidates (raw up to ${money(cache.criteria?.rawMax)}, PSA 10 at least ${money(cache.criteria?.psa10Min)} or PSA 9 at least ${money(cache.criteria?.psa9Min)}).</p>
      <div class="controls">
        <div class="seg" role="group" aria-label="Which cards">
          <button data-gstatus="verified" aria-pressed="${F.status === "verified"}">Verified (${counts.verified})</button>
          <button data-gstatus="" aria-pressed="${F.status === ""}">All (${rows.length})</button>
        </div>
        <input type="search" id="gq" placeholder="Search card or set" value="${esc(F.q)}" aria-label="Search">
        <select id="gmon" aria-label="Pokémon"><option value="">Any Pokémon</option>${mons.map((m) => `<option ${F.pokemon === m ? "selected" : ""}>${esc(m)}</option>`).join("")}</select>
        <select id="graw" aria-label="Raw price">${["", 5, 10, 15, 25, 40].map((v) => `<option value="${v}" ${String(F.rawMax) === String(v) ? "selected" : ""}>${v ? `Raw up to $${v}` : "Any raw price"}</option>`).join("")}</select>
        <select id="gsort" aria-label="Sort">${Object.entries(SORTS).map(([k, v]) => `<option value="${k}" ${F.sort === k ? "selected" : ""}>${v.label}</option>`).join("")}</select>
        <label class="small" style="display:inline-flex;gap:6px;align-items:center">Grading fee $<input id="gfee" type="number" min="0" step="1" value="${o.gradingFee}" style="width:64px" aria-label="Grading fee per card"></label>
      </div>
      <div id="ggrid"></div>
      <details class="small muted" style="margin-top:20px"><summary>How the numbers work</summary>
        <p><strong>Raw buy</strong> is the median raw eBay sale of the last ${RAW_WINDOW} days (or the dated price guide when there were fewer than 3). <strong>PSA 9 / PSA 10</strong> are medians of actual sales in the last ${o.salesWindow} days, with sales 4× off the median left out. <strong>Break-even</strong>: Scrydex no longer supplies PSA population, so the real odds of a 10 aren't known; each card shows the share of submissions that must come back a PSA 10 (or 9) for buying raw and grading to pay off, counting the rest at the raw price. Compare it with the card's gem rate on PSA's population report. <strong>Per attempt</strong> (when population is known): you pay raw + ${money(o.gradingFee)} grading + ${money(o.shipPerCard)} shipping; you get back PSA's gem rate × ${o.oddsHaircut} (people only submit their best copies, so a random raw copy does worse) × the PSA 10 price after ~13% selling fees, the same for PSA 9s, and the raw price for anything graded 8 or lower. <strong>Verified</strong> means the PSA 10 or PSA 9 sold at least twice in ${o.salesWindow} days, most recently within ${o.freshDays} days, and the sales were downloaded in the last ${CHECK_STALE} days. Statuses: ${Object.values(STATUS).map((s) => `${s.label} — ${s.what}`).join("; ")}.</p>
        <p>The catch with every card here: today's PSA 10 price assumes the population stays small. Cheap raw copies mean anyone can grade more, so expect the best gaps to shrink. Buy raw copies with sharp front and back photos — centering decides most 10s.</p>
      </details>`;
    const draw = () => {
      const q = F.q.trim().toLowerCase();
      const list = rows.filter((r) => (!F.status || r.status === F.status) && (!F.pokemon || r.pokemon === F.pokemon) &&
        (!F.rawMax || (r.rawBuy != null && r.rawBuy <= +F.rawMax)) && (!q || `${r.name} ${r.set} ${r.number}`.toLowerCase().includes(q))).sort(SORTS[F.sort].fn);
      const grid = main.querySelector("#ggrid");
      grid.innerHTML = list.length
        ? `<div class="slabs cards gaps-grid">${list.slice(0, F.limit).map((r) => card(r, esc, o)).join("")}</div>${list.length > F.limit ? `<div class="more"><button class="btn" id="gmore">Show more</button></div>` : ""}`
        : `<div class="empty">${F.status === "verified" ? `No verified cards match. Switch to “All” to see cards whose graded sales are thin or old.` : "No cards match."}</div>`;
      const m = grid.querySelector("#gmore"); if (m) m.onclick = () => { F.limit += 36; draw(); };
    };
    main.querySelectorAll("[data-gstatus]").forEach((b) => (b.onclick = () => { F.status = b.dataset.gstatus; F.limit = 36; render(main, ctx); }));
    const upd = () => { F.q = main.querySelector("#gq").value; F.pokemon = main.querySelector("#gmon").value; F.rawMax = main.querySelector("#graw").value; F.sort = main.querySelector("#gsort").value; F.limit = 36; draw(); };
    ["#gq", "#gmon", "#graw", "#gsort"].forEach((x) => main.querySelector(x).addEventListener("input", upd));
    main.querySelector("#gfee").addEventListener("change", (e) => { const v = Math.max(0, +e.target.value || 0); saveOpt("gradingFee", v); render(main, ctx); });
    draw();
  }

  function card(r, esc, o) {
    const st = STATUS[r.status];
    const gradeCell = (label, g) => `<div>${label}<strong class="price">${money(g.median)}</strong><span class="gsub">${g.n ? `${g.n} sale${g.n === 1 ? "" : "s"} · last ${ago(g.lastDays)}` : "no sales in 6 mo"}</span></div>`;
    const sales = [["PSA 10", r.g10.sales], ["PSA 9", r.g9.sales], ["Raw", r.raw.sales]]
      .flatMap(([g, l]) => l.map((x) => [g, ...x])).sort((a, b) => (a[1] < b[1] ? 1 : -1));
    return `<div class="slab card-slab gap-slab">
      <div class="slab-label${r.status === "verified" && r.ev?.multiple >= 2 ? " holo" : ""}">
        <span class="slab-set">${esc(r.set || "")}${r.release ? ` · ${esc(r.release.slice(0, 4))}` : ""}</span>
        <span class="slab-name">${esc(r.name)}${r.number ? ` ${esc(r.number)}` : ""}</span>
        <span class="grade">${r.ev ? `<b>${(r.ev.profit >= 0 ? "+" : "−") + money(Math.abs(r.ev.profit))}</b><span>per attempt</span>` : r.be ? `<b>1 in ${r.be.oneIn}</b><span>${r.be.grade}s to break even</span>` : `<b>—</b><span>per attempt</span>`}</span>
      </div>
      <div class="card-art">${r.img ? `<img src="${esc(r.img)}" alt="${esc(r.name)}" loading="lazy">` : `<div class="noimg">${esc(r.name)}</div>`}</div>
      <div class="card-set">${esc(r.variantLabel || variantName(r.variant))} · ${esc(r.rarity || "")}</div>
      <div class="prices gprices">
        <div>Raw buy<strong class="price">${money(r.rawBuy)}</strong><span class="gsub">${r.rawFromSales ? `${r.raw.n} sales, 60d` : "price guide"}</span></div>
        ${gradeCell("PSA 9", r.g9)}
        ${gradeCell("PSA 10", r.g10)}
      </div>
      <p class="slab-why">${r.pop ? `${r.pop.psa10} PSA 10${r.pop.psa10 === 1 ? "" : "s"} and ${r.pop.psa9} PSA 9${r.pop.psa9 === 1 ? "" : "s"} of ${r.pop.total} graded (${(r.gem * 100).toFixed(1)}% gem rate; PSA pop ${fmtDate(r.pop.asOf)}).` : ""}
        ${r.ev ? ` Each try costs about ${money(r.ev.cost)}; expected back ${money(r.ev.back)} (${r.ev.multiple.toFixed(1)}×).` : r.be ? `Each try costs about ${money(r.be.cost)} (raw + grading + shipping). It pays off if at least <strong>1 in ${r.be.oneIn}</strong> copies you submit comes back a ${r.be.grade} (${(r.be.p * 100).toFixed(1)}%), counting the rest at the raw price. Check PSA's population report for this card's real gem rate before buying.` : ""}</p>
      ${r.flags.length ? `<ul class="gflags">${r.flags.map((f) => `<li>${esc(f)}</li>`).join("")}</ul>` : ""}
      <details class="gsales"><summary>eBay sales (${sales.length})</summary>
        ${sales.length ? `<table><tbody>${sales.map(([g, d, p, url, title]) => `<tr><td>${g}</td><td>${fmtDate(d)}</td><td>${url ? `<a href="${esc(url)}" target="_blank" rel="noopener" title="${esc(title || "")}">${money(p)}</a>` : money(p)}</td></tr>`).join("")}</tbody></table>` : `<p class="small muted">None in the last ${o.salesWindow} days.</p>`}
        ${r.guide ? `<p class="small muted">Price guide (${fmtDate(r.guide.asOf)}, not used for the math): raw ${money(r.guide.raw)}, PSA 9 ${money(r.guide.psa9)}, PSA 10 ${money(r.guide.psa10)}.</p>` : ""}
      </details>
      <div class="slab-foot"><span class="sig ${st.cls}" title="${esc(st.what)}">${st.label}</span><span>sales checked ${r.soldDays == null ? "never" : ago(r.soldDays)}</span></div>
    </div>`;
  }
  const variantName = (v) => ({ normal: "Non-holo", holofoil: "Holo", reverseHolofoil: "Reverse holo", firstEdition: "1st Edition", unlimited: "Unlimited" }[v] || String(v || "").replace(/([A-Z])/g, " $1").replace(/^./, (x) => x.toUpperCase()));

  global.Gaps = { analyse, render, STATUS };
})(window);
