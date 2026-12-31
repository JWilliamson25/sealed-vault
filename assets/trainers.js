/* Trainers tab: full art trainer cards, kept apart from the Pokemon singles (#35). Prices only, no buy calls.
 * Data: data/trainers.json (scripts/trainers.py). Every value from the data is escaped before it goes into HTML. */
(function (global) {
  "use strict";
  const E = global.Engine, C = global.Charts;
  const $ = (s) => document.querySelector(s);
  const WHO = { "": "All trainers", women: "Women", men: "Men" };
  const ERAS = { mega: "Mega Evolution", sv: "Scarlet & Violet", swsh: "Sword & Shield", smxy: "XY and Sun & Moon", classic: "Black & White and older" };
  const SORTS = {
    price: { label: "Highest price", fn: (a, z) => z.price - a.price },
    low: { label: "Lowest price", fn: (a, z) => a.price - z.price },
    up: { label: "Up most, 30 days", fn: (a, z) => (z.stats.ch30 ?? -999) - (a.stats.ch30 ?? -999) },
    down: { label: "Down most, 30 days", fn: (a, z) => (a.stats.ch30 ?? 999) - (z.stats.ch30 ?? 999) },
  };
  const S = { data: null, rows: [], loading: null, who: "", era: "", q: "", sort: "price", band: "all", limit: 48 };
  let ctx = {};

  const plain = (c) => String(c.name).replace(/\s-\s[A-Za-z]*\d+[a-z]?\/[A-Za-z]*\d+/, "").replace(/\s*\((?:\d+ )?Full Art\)/i, "").replace(/\s*\(Supporter\)/i, "");
  /** "Lillie's Determination" and "Lillie" are the same person. */
  const person = (c) => String(c.card).split("'s ")[0];
  const pts = (id) => (S.data.series[String(id)] || []).map(([d, v]) => [E.dayToDate(d).getTime(), v]);
  const pct = (v) => (v == null ? '<span class="muted">—</span>' : `<span class="${v > 0.5 ? "up" : v < -0.5 ? "down" : ""}">${E.fmtPct(v)}</span>`);
  const median = (v) => { const s = v.slice().sort((a, b) => a - b), n = s.length; return !n ? null : n % 2 ? s[n >> 1] : (s[n / 2 - 1] + s[n / 2]) / 2; };
  const safeUrl = (u) => (/^https:\/\//.test(u || "") ? u : "");
  const img = (c, big) => { const u = safeUrl(c.img); return u ? `<img src="${ctx.esc(big ? u.replace(/_200w(\.\w+)$/, "_in_1000x1000$1") : u)}" alt="${ctx.esc(plain(c))}" loading="lazy">` : `<div class="noimg">${ctx.esc(plain(c))}</div>`; };

  function load() {
    S.loading = S.loading || fetch("data/trainers.json", { cache: "no-cache" }).then((r) => (r.ok ? r.json() : null)).catch(() => null).then((d) => {
      S.data = d;
      S.rows = d ? d.cards.map((c) => ({ ...c, stats: E.seriesStats(d.series[String(c.id)] || [], d.lastDay) })) : [];
    });
    return S.loading;
  }

  function slab(c) {
    const esc = ctx.esc;
    return `<button class="slab card-slab" data-trainer="${esc(c.id)}">
      <div class="slab-label"><span class="slab-set">${esc(c.kind)}</span><span class="slab-name">${esc(plain(c))}</span></div>
      <div class="card-art">${img(c)}</div>
      <div class="card-set">${esc(c.setName)}${c.number ? ` · ${esc(c.number)}` : ""}</div>
      <div class="prices"><div>Market<strong class="price">${E.fmt$(c.price)}</strong></div><div>30 days<strong>${pct(c.stats.ch30)}</strong></div></div>
      <div class="slab-foot"><span>Watching</span><span class="foot-trend">${C.sparkline(pts(c.id))}</span></div>
    </button>`;
  }

  function render(el, c) {
    ctx = c;
    if (!S.data) {
      el.innerHTML = `<h1>Trainers</h1><p class="muted">Loading…</p>`;
      load().then(() => {
        if (el.dataset.view !== "trainers") return;
        if (S.data) render(el, c);
        else el.innerHTML = `<h1>Trainers</h1><div class="empty" style="margin-top:16px">No trainer prices yet. They appear after the next daily price sync.</div>`;
      });
      return;
    }
    const b = ctx.budget, w$ = (v) => "$" + Math.round(v).toLocaleString();
    const opts = (o, cur) => Object.entries(o).map(([k, v]) => `<option value="${k}" ${cur === k ? "selected" : ""}>${v.label || v}</option>`).join("");
    el.innerHTML = `
      <h1>Trainers</h1>
      <p class="lede">Full art trainer cards, kept apart from your Pokémon singles. Raw near-mint TCGplayer market prices as of ${ctx.esc(S.data.priceDate)}.</p>
      <p class="small muted">For watching only: there are no buy calls here. eBay sales of these cards can run well under the TCGplayer market price, so check recent sold prices before you buy.</p>
      <div class="controls">
        <div class="seg" role="group" aria-label="Who is on the card">${Object.entries(WHO).map(([k, l]) => `<button data-who="${k}" aria-pressed="${S.who === k}">${l}</button>`).join("")}</div>
        <input type="search" id="tq" placeholder="Search trainer or set" value="${ctx.esc(S.q)}" aria-label="Search trainers">
        <select id="tband" aria-label="Price range">${opts({ all: "Any price", sweet: `${w$(b.budgetMin)}–${w$(b.sweetSpotMax)}`, budget: `${w$(b.budgetMin)}–${w$(b.budgetMax)}` }, S.band)}</select>
        <select id="tera" aria-label="Era">${opts({ "": "Any era", ...ERAS }, S.era)}</select>
        <select id="tsort" aria-label="Sort">${opts(SORTS, S.sort)}</select>
      </div>
      <div id="tgrid"></div>`;
    el.querySelectorAll("[data-who]").forEach((x) => x.onclick = () => { S.who = x.dataset.who; S.limit = 48; el.querySelectorAll("[data-who]").forEach((y) => y.setAttribute("aria-pressed", y === x)); draw(); });
    const upd = () => { S.q = $("#tq").value; S.band = $("#tband").value; S.era = $("#tera").value; S.sort = $("#tsort").value; S.limit = 48; draw(); };
    ["#tq", "#tband", "#tera", "#tsort"].forEach((x) => $(x).addEventListener("input", upd));
    draw();
  }

  function draw() {
    const b = ctx.budget, q = S.q.trim().toLowerCase();
    const top = S.band === "sweet" ? b.sweetSpotMax : b.budgetMax;
    const rows = S.rows.filter((r) => (!S.who || r.who === S.who) && (!S.era || r.era === S.era) && (S.band === "all" || (r.price >= b.budgetMin && r.price <= top))
      && (!q || `${r.name} ${r.setName}`.toLowerCase().includes(q))).sort(SORTS[S.sort].fn);
    const mid = median(rows.map((r) => r.price)), m30 = median(rows.map((r) => r.stats.ch30).filter((v) => v != null));
    $("#tgrid").innerHTML = rows.length
      ? `<p class="small muted" style="margin:0 0 12px">${rows.length} card${rows.length === 1 ? "" : "s"} · middle price ${E.fmt$(mid)}${m30 != null ? ` · middle 30-day change ${E.fmtPct(m30)}` : ""}</p>
         <div class="slabs cards">${rows.slice(0, S.limit).map(slab).join("")}</div>
         ${rows.length > S.limit ? `<div class="more"><button class="btn" id="tmore">Show ${Math.min(48, rows.length - S.limit)} more</button></div>` : ""}`
      : `<div class="empty">No trainers match. Clear a filter to see more.</div>`;
    const m = $("#tmore"); if (m) m.onclick = () => { S.limit += 48; draw(); };
  }

  /** The detail panel (#t/<id>). app.js owns opening and closing the sheet. */
  async function open(id, c, showSheet) {
    ctx = c;
    await load();
    if (location.hash !== "#t/" + id) return; // closed or moved on while loading
    const r = S.rows.find((x) => String(x.id) === String(id));
    if (!r) { location.hash = "#trainers"; return; }
    const esc = ctx.esc, st = r.stats, panel = $("#sheet-panel"), url = safeUrl(r.url);
    const line = (x) => `<tr class="${x.id === r.id ? "me" : ""}" data-trainer="${esc(x.id)}"><td>${esc(plain(x))} <span class="muted small">${esc(x.setName)}</span></td><td class="num">${E.fmt$(x.price)}</td><td class="num">${pct(x.stats.ch30)}</td></tr>`;
    const same = S.rows.filter((x) => person(x) === person(r)), set = S.rows.filter((x) => x.setName === r.setName);
    const table = (title, list) => (list.length > 1 ? `<div class="card"><h3>${title}</h3><table class="peers"><tbody>${list.slice().sort(SORTS.price.fn).slice(0, 12).map(line).join("")}</tbody></table></div>` : "");
    panel.innerHTML = `
      <div class="sheet-head">
        <div><div class="pset">${esc(r.setName)}${r.number ? ` · ${esc(r.number)}` : ""} · ${esc(r.kind)}</div><h2 id="sheet-title">${esc(plain(r))}</h2></div>
        <button class="btn ghost" data-close aria-label="Close">Close</button>
      </div>
      <div class="sheet-body">
        <div class="card verdict"><div><p>Market price <strong>${E.fmt$(r.price)}</strong></p><p class="small muted" style="margin-top:8px">Watching only, no buy call. Check recent eBay sold prices before you buy: they can be well under this.</p></div><div class="detail-art">${img(r, true)}</div></div>
        <div class="card" id="solds"></div>
        <div class="card"><h3>Price history</h3><div id="chart"></div></div>
        <div class="card"><h3>Numbers</h3><div class="kv">
          <div>Market<strong>${E.fmt$(r.price)}</strong></div><div>Cheapest listing<strong>${E.fmt$(r.low)}</strong></div>
          <div>7 days<strong>${pct(st.ch7)}</strong></div><div>30 days<strong>${pct(st.ch30)}</strong></div>
          <div>Lowest tracked<strong>${E.fmt$(Math.min(...pts(r.id).map((p) => p[1])))}</strong></div><div>Released<strong>${esc(r.release || "—")}</strong></div>
        </div></div>
        ${table("Other full arts of this trainer", same)}
        ${table("Full art trainers in this set", set)}
        ${url ? `<div class="actions"><a class="btn" href="${esc(url)}" target="_blank" rel="noopener">Open on TCGplayer</a></div>` : ""}
      </div>`;
    showSheet();
    C.priceChart($("#chart"), pts(r.id));
    global.Solds.mount($("#solds"), { id: r.id, name: r.name, number: r.number, set: r.setName, lang: "en" });
  }

  global.Trainers = { render, open };
})(window);
