/* Sealed Vault — Sealed vs set value tab.
 *
 * Shows data/sealed_value.json (scripts/sealed_value.py, every price sync): what each set's sealed product
 * costs against what its cards are worth, compared with the other sets of its era. All the maths and the
 * calls are made in the script; this file only draws them.
 */
(function (global) {
  "use strict";
  const DAY = 86400000, EPOCH = Date.UTC(2024, 0, 1);
  const FORMAT = { booster_box: "Booster box", pc_etb: "Pokémon Center ETB", etb: "ETB", booster_bundle: "Booster bundle", pack: "Loose pack" };
  const CALLS = {
    candidate: { label: "Worth a look", cls: "sig-buy", rank: 0 },
    falling: { label: "Cheap, cards falling", cls: "sig-falling", rank: 1 },
    one_card: { label: "Cheap, one-card set", cls: "sig-wait", rank: 2 },
    printing: { label: "Cheap, still printing", cls: "sig-wait", rank: 3 },
    fair: { label: "Fair", cls: "sig-no_call", rank: 4 },
    dear: { label: "Pricey for its cards", cls: "sig-overheated", rank: 5 },
    new: { label: "Too new", cls: "sig-no_call", rank: 6 },
    no_peers: { label: "Can't compare", cls: "sig-no_call", rank: 7 },
  };
  const F = { era: "Sword & Shield", fmt: "booster_box" };
  let cache = null;

  const money = (v) => (v == null ? "—" : v >= 100 ? "$" + Math.round(v).toLocaleString() : "$" + v.toFixed(2));
  const pct = (v) => (v == null ? "—" : (v > 0 ? "+" : "") + Math.round(v) + "%");
  const fmtDate = (iso) => new Date(iso + "T00:00:00Z").toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
  const tone = (r) => (r.call === "candidate" ? "cheap" : r.call === "dear" ? "dear" : "mid");

  async function load() {
    if (!cache) cache = await fetch("data/sealed_value.json", { cache: "no-cache" }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    return cache;
  }

  /* ----------------------------------------------------------------- chart --- */
  function ticks(lo, hi) {
    const out = [];
    for (let e = Math.floor(Math.log10(lo)); e <= Math.ceil(Math.log10(hi)); e++) for (const m of [1, 2, 5]) { const v = m * 10 ** e; if (v >= lo && v <= hi) out.push(v); }
    return out;
  }
  /** Card value against sealed price on log scales, with the era's curve. */
  function scatter(box, readout, sets, curve, fmt, esc) {
    const rows = sets.filter((r) => r.prices[fmt]);
    const W = Math.max(320, Math.round(box.clientWidth || 700)), H = W < 520 ? 340 : 420, m = { t: 14, r: 16, b: 44, l: 58 };
    const xs = rows.map((r) => r.value), ys = rows.map((r) => r.prices[fmt]);
    const x0 = Math.min(...xs) / 1.25, x1 = Math.max(...xs) * 1.35, y0 = Math.min(...ys) / 1.25, y1 = Math.max(...ys) * 1.25;
    const X = (v) => m.l + (Math.log(v / x0) / Math.log(x1 / x0)) * (W - m.l - m.r);
    const Y = (v) => H - m.b - (Math.log(v / y0) / Math.log(y1 / y0)) * (H - m.t - m.b);
    const line = (level, cls) => {
      if (level == null) return "";
      const pts = [];
      for (let i = 0; i <= 40; i++) { const x = x0 * (x1 / x0) ** (i / 40), y = Math.exp(level + curve.slope * Math.log(x)); if (y >= y0 && y <= y1) pts.push(`${X(x).toFixed(1)},${Y(y).toFixed(1)}`); }
      return `<polyline class="${cls}" points="${pts.join(" ")}"/>`;
    };
    // Labels: right of the dot, else left, above or below; a label that fits nowhere is left to the readout and table.
    const boxes = rows.map((r) => ({ x: X(r.value) - 7, y: Y(r.prices[fmt]) - 7, w: 14, h: 14 }));
    const hit = (a) => a.x < m.l || a.x + a.w > W || a.y < 0 || a.y + a.h > H - m.b || boxes.some((b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h);
    const order = rows.map((r, i) => i).sort((a, b) => CALLS[rows[a].call].rank - CALLS[rows[b].call].rank);
    const labels = [];
    for (const i of order) {
      const r = rows[i], cx = X(r.value), cy = Y(r.prices[fmt]), w = r.name.length * 6.6 + 4, h = 14;
      const spot = [[cx + 9, cy - 7], [cx - 9 - w, cy - 7], [cx - w / 2, cy - 23], [cx - w / 2, cy + 9]].map(([x, y]) => ({ x, y, w, h })).find((b) => !hit(b));
      if (spot) { boxes.push(spot); labels.push(`<text x="${(spot.x + 2).toFixed(1)}" y="${(spot.y + 11).toFixed(1)}">${esc(r.name)}</text>`); }
    }
    const say = (r) => {
      const e = r.expected[fmt], g = e ? (r.prices[fmt] / e - 1) * 100 : null;
      return `${r.name}: ${FORMAT[fmt].toLowerCase()} ${money(r.prices[fmt])}${e ? `, about ${money(e)} expected (${pct(g)})` : ""}. Cards worth ${money(r.value)}.`;
    };
    box.innerHTML = `<svg class="vchart" viewBox="0 0 ${W} ${H}" role="group" aria-label="Card value against ${esc(FORMAT[fmt])} price">
      <g class="vgrid">${ticks(y0, y1).map((v) => `<line x1="${m.l}" x2="${W - m.r}" y1="${Y(v)}" y2="${Y(v)}"/><text x="${m.l - 8}" y="${Y(v) + 4}" text-anchor="end">$${v.toLocaleString()}</text>`).join("")}
      ${ticks(x0, x1).map((v) => `<text x="${X(v)}" y="${H - m.b + 18}" text-anchor="middle">$${v.toLocaleString()}</text>`).join("")}
      <text x="${(m.l + W - m.r) / 2}" y="${H - 6}" text-anchor="middle">Value of every card in the set</text></g>
      ${curve ? line(curve.main, "vline") + line(curve.special, "vline vline-special") : ""}
      <g class="vlabels">${labels.join("")}</g>
      ${rows.map((r, i) => `<g class="vdot v-${tone(r)}${r.special ? " v-special" : ""}" data-i="${i}" tabindex="0" role="button" aria-label="${esc(say(r))}"><circle class="vhit" cx="${X(r.value)}" cy="${Y(r.prices[fmt])}" r="14"/><circle class="vmark" cx="${X(r.value)}" cy="${Y(r.prices[fmt])}" r="5.5"/></g>`).join("")}</svg>`;
    box.querySelectorAll(".vdot").forEach((g) => {
      const show = () => { readout.textContent = say(rows[+g.dataset.i]); box.querySelectorAll(".vdot").forEach((x) => x.classList.toggle("on", x === g)); };
      for (const ev of ["pointerenter", "focus", "click"]) g.addEventListener(ev, show);
    });
  }

  /** The gap over time; the dashed line is 0%, right on the era's curve. */
  function spark(pts) {
    if (!pts || pts.length < 2) return "";
    const W = 96, H = 28, ys = pts.map((p) => p[1]), lo = Math.min(0, ...ys), hi = Math.max(0, ...ys), a = pts[0][0], b = pts[pts.length - 1][0];
    const Y = (v) => 3 + (1 - (v - lo) / (hi - lo || 1)) * (H - 6);
    return `<svg class="vspark" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" aria-hidden="true"><line x1="0" x2="${W}" y1="${Y(0)}" y2="${Y(0)}"/><polyline points="${pts.map((p) => `${(((p[0] - a) / (b - a || 1)) * W).toFixed(1)},${Y(p[1]).toFixed(1)}`).join(" ")}"/></svg>`;
  }
  const trend = (pts) => {
    if (!pts || pts.length < 2) return "—";
    const last = pts[pts.length - 1], first = pts.find((p) => p[0] >= last[0] - 30) || pts[0];
    return `<span class="small">${pct(first[1])} → ${pct(last[1])}</span>`;
  };

  /* ------------------------------------------------------------------ view --- */
  const priceList = (r, esc) => Object.keys(FORMAT).filter((f) => r.prices[f]).map((f) => {
    const e = r.expected[f];
    return `<tr><td>${esc(FORMAT[f])}</td><td class="num">${money(r.prices[f])}</td><td class="num">${money(e)}</td><td class="num">${e ? pct((r.prices[f] / e - 1) * 100) : "—"}</td></tr>`;
  }).join("");

  function cautions(r) {
    const out = [];
    if (!r.chase.length) out.push("None of your chase Pokémon are in its top 10, which may be why it's cheap. It could stay that way.");
    if (r.oneCard > 0.25) out.push(`${Math.round(r.oneCard * 100)}% of its value is ${r.topCard.name} (${money(r.topCard.price)}).`);
    if (r.top90 != null && r.top90 <= -5) out.push(`Its top cards are down ${Math.abs(Math.round(r.top90))}% in 90 days.`);
    if (r.gapTop != null && r.gapTop > -12) out.push("The gap is smaller against its ten best cards alone.");
    if (r.products.some((p) => p.src !== "sales")) out.push("Some of its prices may be listing prices until the next sync.");
    return out;
  }

  function card(r, ctx) {
    const { esc } = ctx, warn = cautions(r);
    const sig = ctx.sealed.filter((p) => r.products.some((x) => x.id === p.id) && p.signal !== "no_call");
    return `<article class="card vcard"><div class="tile-top"><h3><a href="#sets/set/${encodeURIComponent(r.id)}">${esc(r.name)}</a></h3><strong class="vgap">${pct(r.gap)}</strong></div>
      <p class="small muted">${esc(r.series)} · cards worth ${money(r.value)}${r.top90 != null ? ` · top 10 ${pct(r.top90)} in 90 days` : ""}</p>
      <table><thead><tr><th>Sealed</th><th class="num">Now</th><th class="num">Expected</th><th class="num">Gap</th></tr></thead><tbody>${priceList(r, esc)}</tbody></table>
      ${warn.length ? `<ul class="small vwarn">${warn.map((w) => `<li>${esc(w)}</li>`).join("")}</ul>` : ""}
      <p class="small vsig">${sig.length ? `Buy-under calls: ${sig.map((p) => `<a href="#p/${encodeURIComponent(p.id)}">${esc(FORMAT[r.products.find((x) => x.id === p.id).type])}</a> ${ctx.sigPill(p.signal, p.target)}`).join(" ")}` : "No buy-under calls: the app's price targets only cover sets with one of your chase Pokémon."}</p></article>`;
  }

  async function render(main, ctx) {
    const { esc } = ctx;
    main.innerHTML = `<h1>Sealed vs set value</h1><p class="lede">Loading…</p>`;
    const d = await load();
    if (main.dataset.view !== "value") return;
    if (!d) { main.innerHTML = `<h1>Sealed vs set value</h1><div class="empty"><p>No comparison yet. It's written by the next daily price sync.</p></div>`; return; }
    const picks = d.sets.filter((r) => r.call === "candidate").sort((a, b) => a.gap - b.gap);
    const eras = [...new Set(d.sets.map((r) => r.series))].filter((e) => d.sets.some((r) => r.series === e && r.gap != null));
    if (!eras.includes(F.era)) F.era = eras[0];
    main.innerHTML = `
      <h1>Sealed vs set value</h1>
      <p class="lede">Which sets have sealed that's cheap for what their cards are worth? Each set is compared with the others in its era.</p>
      <p class="small muted" style="margin:10px 0 0">Sealed: TCGplayer, ${fmtDate(d.date)}. Cards: Scrydex raw near-mint, ${fmtDate(d.cardsAsOf)}.</p>
      <section class="section"><div class="section-head"><h2>Worth a look (${picks.length})</h2><button class="btn" id="vask">Ask Claude about these</button></div>
        <p class="small muted">At least ${-d.rules.cheapGap}% under their era, done or likely done printing, and not propped up by one card. A shortlist to research, not a buy call: over the five months before this was built, sets that looked cheap this way did about the same as the rest.</p>
        ${picks.length ? `<div class="vcards">${picks.map((r) => card(r, ctx)).join("")}</div>` : `<div class="empty">Nothing stands out today.</div>`}</section>
      <section class="section"><h2>Compare an era</h2>
        <div class="controls"><div class="seg segwrap" role="group" aria-label="Era">${eras.map((e) => `<button data-era="${esc(e)}">${esc(e)}</button>`).join("")}</div>
          <select id="vfmt" aria-label="Sealed format"></select></div>
        <div class="card"><div id="vchart"></div><p class="small vread" id="vread" aria-live="polite"></p>
          <div class="vlegend small"><span><i class="k-cheap"></i>Worth a look</span><span><i class="k-dear"></i>Pricey for its cards</span><span><i class="k-mid"></i>Everything else</span><span><i class="k-special"></i>Special set (no booster box)</span><span><i class="k-line"></i>Typical price (dashed: special sets)</span></div></div>
        <div class="table-wrap" style="margin-top:16px"><table><thead><tr><th>Set</th><th class="num">Card value</th><th class="num">Sealed vs expected</th><th>Last 30 days</th><th class="num">Top 10, 90d</th><th>Read</th></tr></thead><tbody id="vrows"></tbody></table></div></section>
      <details class="small muted" style="margin-top:20px"><summary>How this works</summary>
        <p>A set worth twice as much doesn't have boxes that cost twice as much, so a plain price-to-value ratio would call every valuable set cheap. Instead, each era gets a curve per format: how sealed prices rise with card value. A set's gap is how far its sealed sits from that curve, using the middle result across its formats, and it's never compared with itself. Special sets like 151, which have no booster box, are compared with other special sets.</p>
        <p>Card value is one near-mint copy of every card, including galleries and vaults pulled from the same packs. It doesn't know pull rates, so a set can be worth a lot and still be bad to open. Sets under two years old count as still printing unless marked otherwise in config.json. Eras with fewer than ${esc(d.rules.minPeers)} comparable sets, and XY and older, where too few boxes sell, aren't judged. Heuristics, not financial advice.</p></details>`;
    const draw = () => {
      const sets = d.sets.filter((r) => r.series === F.era);
      const fmts = Object.keys(FORMAT).filter((f) => sets.filter((r) => r.expected[f]).length >= 3);
      if (!fmts.includes(F.fmt)) F.fmt = fmts[0];
      main.querySelectorAll("[data-era]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.era === F.era));
      const sel = main.querySelector("#vfmt");
      sel.innerHTML = fmts.map((f) => `<option value="${f}" ${f === F.fmt ? "selected" : ""}>${FORMAT[f]}</option>`).join("");
      const read = main.querySelector("#vread");
      read.textContent = "Below the line is cheap for its cards, above is pricey. Tap a dot for its numbers.";
      scatter(main.querySelector("#vchart"), read, sets.filter((r) => r.call !== "new"), d.curves[F.era]?.[F.fmt], F.fmt, esc);
      main.querySelector("#vrows").innerHTML = sets.slice().sort((a, b) => (a.gap ?? 1e9) - (b.gap ?? 1e9)).map((r) => {
        const h = d.history[r.id];
        return `<tr><td class="pname"><a href="#sets/set/${encodeURIComponent(r.id)}">${esc(r.name)}</a></td><td class="num">${money(r.value)}</td><td class="num"><strong>${pct(r.gap)}</strong></td>
          <td>${r.gap != null ? spark(h?.filter((p) => p[0] >= h[h.length - 1][0] - 30)) + trend(h) : "—"}</td><td class="num">${pct(r.top90)}</td><td><span class="sig ${CALLS[r.call].cls}">${CALLS[r.call].label}</span><div class="small muted vwhy">${esc(r.why)}</div></td></tr>`;
      }).join("");
    };
    main.querySelectorAll("[data-era]").forEach((b) => (b.onclick = () => { F.era = b.dataset.era; draw(); }));
    main.querySelector("#vfmt").onchange = (e) => { F.fmt = e.target.value; draw(); };
    main.querySelector("#vask").onclick = () => ctx.askClaude(prompt(picks, d));
    draw();
  }

  function prompt(picks, d) {
    return [
      "Act as a veteran Pokémon TCG sealed investor. I buy sealed to hold 4+ years.",
      `My tracker compares each set's sealed prices (TCGplayer, ${d.date}) with what its cards are worth (Scrydex raw near-mint, ${d.cardsAsOf}) and with the other sets of its era. These look cheap for their card value:`,
      "", ...picks.map((r) => `- ${r.name} (${r.series}, ${r.release?.slice(0, 4)}): sealed ${pct(r.gap)} vs expected; cards ${money(r.value)}, top 10 ${pct(r.top90)} in 90d; ${Object.keys(FORMAT).filter((f) => r.prices[f]).map((f) => `${FORMAT[f]} ${money(r.prices[f])}${r.expected[f] ? ` (expected ${money(r.expected[f])})` : ""}`).join(", ")}; chase Pokémon in its top 10: ${r.chase.join(", ") || "none"}`),
      "", "Search the web for recent sold prices, reprint news, pull rates and supply for each. Which discounts are deserved, and which look like real mispricings? Rank the 2–3 best, with the format to buy and a max price for each, and say how recent each figure you quote is.",
    ].join("\n");
  }

  global.SealedValue = { render };
})(window);
