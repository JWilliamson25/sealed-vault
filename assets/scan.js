/* Scan: its own full-screen camera (#47). Hold a card in the frame, it's recognised, and it joins a running list with
 * its prices by condition and by grade. Scans run in the background, so the camera is ready for the next card at once.
 *
 * Two readers:
 *  1. PokeInvest (www.pokeinvest.io/api), when a key is set: finds the card from the picture, and reads the grade off a
 *     slab's label. The key is typed in on this device, kept in this browser's localStorage and sent only to that site.
 *     The photo is sent there too; without a key no photo leaves the phone.
 *  2. The on-device text reader (Collection.scan): name and card number. Used without a key, and as the backup when
 *     PokeInvest is unsure, offline or out of calls.
 *
 * Prices: near mint is the app's own TCGplayer market price. Other conditions and graded copies are PokeInvest's medians
 * of real sales. A condition with too few sales is estimated as a share of near mint and marked "est."; a grade with no
 * sales shows a dash, never a guess. Everything that comes from a feed is escaped before it goes into HTML. */
(function (global) {
  "use strict";
  const C = global.Collection, E = global.Engine;
  const API = "https://www.pokeinvest.io/api", SITE = "https://www.pokeinvest.io";
  const K = { key: "sv.scan.key", list: "sv.scan.list", auto: "sv.scan.auto", calls: "sv.scan.calls" };
  const MAX_ROWS = 200;
  const CONDS = [["NM", "near_mint"], ["LP", "lightly_played"], ["MP", "moderately_played"], ["HP", "heavily_played"], ["DMG", "damaged"]];
  const GRADERS = ["PSA", "TAG", "CGC"], GRADES = ["10", "9.5", "9", "8.5", "8", "7.5", "7"];
  const ls = {
    get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } },
    del(k) { try { localStorage.removeItem(k); } catch { /* private mode */ } },
  };
  const $ = (s) => document.querySelector(s);
  const num = (v) => (typeof v === "number" && isFinite(v) && v > 0 ? v : null);
  let ctx = {}, cam = null, rows = null, open = null, apiNote = "", apiOff = false, session = 0, saving = false;
  const prices = new Map(); // PokeInvest answers of this visit, by id
  const esc = (s) => ctx.esc(s);
  const fmt = (v) => (v >= 100 ? "$" + Math.round(v).toLocaleString() : E.fmt$(v)); // whole dollars from $100, to fit a phone
  const key = () => ls.get(K.key, "");

  /* ---------------------------------------------------------- PokeInvest --- */
  function countCall() {
    const m = new Date().toISOString().slice(0, 7), c = ls.get(K.calls, {});
    ls.set(K.calls, { m, n: (c.m === m ? c.n : 0) + 1 });
  }
  const callsUsed = () => { const c = ls.get(K.calls, {}); return c.m === new Date().toISOString().slice(0, 7) ? c.n : 0; };

  async function api(path, init = {}) {
    const ac = new AbortController(), t = setTimeout(() => ac.abort(), 10000);
    try {
      countCall();
      const r = await fetch(API + path, { ...init, headers: { "X-API-Key": key() }, signal: ac.signal, credentials: "omit", referrerPolicy: "no-referrer", redirect: "error" }); // a redirect would carry the key to another site
      if (r.ok) return await r.json();
      const e = new Error(r.status === 401 ? "PokeInvest didn't accept the key. Check it under Settings (the gear)." : r.status === 429 ? "PokeInvest's calls for this month are used up." : `PokeInvest answered ${r.status}.`);
      e.status = r.status; throw e;
    } catch (e) {
      if (e.status) throw e;
      throw new Error(e.name === "AbortError" ? "PokeInvest took too long." : "Couldn't reach PokeInvest.");
    } finally { clearTimeout(t); }
  }
  /** A refused key or a used-up plan won't fix itself on the next card: read on the phone until the page is reopened. */
  function apiFailed(e) { apiNote = `${e.message} Reading on your phone instead.`; if (e.status === 401 || e.status === 429) apiOff = true; }
  const useApi = () => !!key() && !apiOff;

  function identify(blob) {
    const f = new FormData(); f.append("image", blob, "card.jpg");
    return api("/identify", { method: "POST", body: f });
  }

  /** Only what the list needs, with every number checked. */
  function slimPrices(p) {
    const cond = {}, graded = {}, by = p?.ungraded?.by_condition || {};
    for (const [k, name] of CONDS) { const v = num(by[name]?.median_usd); if (v) cond[k] = { v, n: num(by[name].sales) || 1 }; }
    for (const g of Array.isArray(p?.graded) ? p.graded : []) {
      const v = num(g?.median_usd); if (!v) continue;
      const newest = String(g.newest_sale?.date || g.newest_sale_date || "").slice(0, 10);
      graded[`${String(g.grader).toUpperCase()} ${String(g.grade)}`.slice(0, 24)] = { v, n: num(g.sales) || 1, d: /^\d{4}-\d\d-\d\d$/.test(newest) ? newest : "" };
    }
    return { cond, graded, tcg: Number(p?.tcgplayer_id) || null, name: String(p?.name || ""), set: String(p?.set_name || ""), any: num(p?.ungraded?.median_usd),
      url: String(p?.page_url || "").startsWith(SITE + "/") ? p.page_url : "",
      other: (Array.isArray(p?.other_printings) ? p.other_printings : []).slice(0, 6).map((o) => ({ name: String(o?.name || ""), id: String(o?.pokeinvest_id || "") })) };
  }
  function getPrices(id) {
    const k = String(id);
    if (!prices.has(k)) prices.set(k, api("/prices/" + encodeURIComponent(k)).then(slimPrices).catch((e) => { prices.delete(k); throw e; }));
    return prices.get(k);
  }

  /* ---------------------------------------------------------------- list --- */
  const save = () => ls.set(K.list, rows.filter((r) => r.state === "ok").slice(0, MAX_ROWS).map(({ photo, ...r }) => r));
  const catCard = (r) => (r.id ? C.S.catalog[r.lang]?.byId.get(r.id) || null : null);
  const byTcg = (id) => { for (const l of ["en", "ja"]) { const it = C.S.catalog[l]?.byId.get(Number(id)); if (it && it.kind === "s") return it; } return null; };
  /** The regular print first: a photo can't always tell a reverse holo, so it's a choice on the card. */
  function defaultSub(it) {
    const s = Object.entries(it.prices), reg = s.filter(([n]) => !/reverse|1st edition/i.test(n));
    return (reg.length ? reg : s).sort((a, b) => b[1] - a[1])[0]?.[0] || "";
  }
  function setCard(r, it) { Object.assign(r, { id: it.id, lang: it.lang, sub: defaultSub(it), name: it.name, set: it.set, number: it.number || "", state: "ok", sealed: it.kind === "p", soldId: undefined }); }

  const market = (r) => { const it = catCard(r); return num(it ? it.prices[r.sub] ?? it.best : null) || num(r.quick); };
  /** {v, est, n} for one condition or grade; null when nothing is known. */
  function valueAs(r, as) {
    if (!CONDS.some(([k]) => k === as)) return r.px?.graded[as] || null;
    const m = market(r);
    if (as === "NM") return m ? { v: m, market: true } : r.px?.cond.NM || null;
    if (r.px?.cond[as]) return r.px.cond[as];
    const base = m || r.px?.cond.NM?.v;
    if (!base) return null;
    // An estimate never goes above what a better copy really sold for.
    const better = CONDS.slice(0, CONDS.findIndex(([k]) => k === as)).map(([k]) => r.px?.cond[k]?.v).filter(Boolean);
    return { v: Math.min(base * C.condMult({ kind: "single", condition: as }, ctx.colCtx()), ...better), est: true };
  }

  async function loadPrices(r, id) {
    if (!useApi() || r.sealed) return; // sealed has no conditions or grades: its solds load when it's opened
    r.loading = true; draw();
    try {
      const px = await getPrices(id);
      r.px = px;
      if (!r.id) { const it = px.tcg && byTcg(px.tcg); if (it) setCard(r, it); else Object.assign(r, { name: px.name || r.name, set: px.set || r.set, quick: px.any || r.quick }); }
      if (r.slab && (px.graded[r.slab] || !px.graded[r.as])) r.as = r.slab;
    } catch (e) { apiFailed(e); }
    r.loading = false; save(); draw();
  }

  let ocrQueue = Promise.resolve();
  /** The phone's own reader handles one picture at a time. */
  function readOnPhone(r, blob) {
    ocrQueue = ocrQueue.then(async () => {
      if (!rows.includes(r)) return;
      await Promise.all([C.loadCatalog("en"), C.loadCatalog("ja")]);
      const res = await C.scan(blob, (m) => { r.note = m; draw(); });
      r.alts = res.results.slice(0, 8).map((it) => ({ id: it.id, lang: it.lang }));
      if (res.best) { setCard(r, res.best); r.sure = true; } else if (!r.id && !r.name && res.results.length) { setCard(r, res.results[0]); r.sure = false; }
    }).catch(() => { r.note = "Couldn't read this one"; });
    return ocrQueue;
  }

  async function addScan(blob, auto) {
    const r = { k: C.uid(), state: "busy", note: "Finding the card…", as: "NM", photo: URL.createObjectURL(blob), at: C.today() };
    rows.unshift(r); draw();
    let got = false;
    if (useApi()) {
      try {
        const [a] = await Promise.all([identify(blob), C.loadCatalog("en"), C.loadCatalog("ja")]);
        const b = a?.best;
        if (b?.id) {
          got = true; apiNote = "";
          const conf = String(b.confidence || "");
          Object.assign(r, { pi: String(b.id), name: String(b.name || ""), set: String(b.set || ""), quick: num(b.ungraded_usd), sure: conf === "verified" || conf === "likely", state: "ok",
            piAlts: (Array.isArray(a.candidates) ? a.candidates : []).filter((c) => c?.id && c.id !== b.id).slice(0, 6).map((c) => ({ pi: String(c.id), name: String(c.name || ""), set: String(c.set || ""), quick: num(c.ungraded_usd) })) });
          const s = a.slab, who = String(s?.grader || s?.company || s?.grading_company || "").toUpperCase(), g = String(s?.grade ?? s?.grade_number ?? "").replace(/\.0$/, "");
          if (/^[A-Z]{2,4}$/.test(who) && /^(Pristine )?\d{1,2}(\.5)?$/.test(g)) r.slab = r.as = `${who} ${g}`;
          // The same card still in front of an automatic scan isn't a second copy. Tapping always counts.
          const prev = rows[rows.indexOf(r) + 1];
          if (auto && prev && prev.pi === r.pi && prev.slab === r.slab && Date.now() - (prev.t || 0) < 8000) { drop(r); return; }
          r.t = Date.now(); save(); draw();
          if (r.sure) { await loadPrices(r, r.pi); return; }
        }
      } catch (e) { apiFailed(e); }
    }
    // No key, no answer, or an unsure one: read the name and number on the phone as well.
    await readOnPhone(r, blob);
    if (!rows.includes(r)) return;
    r.note = r.id || r.name ? "" : "No match. Try again in better light, or search.";
    r.state = r.id || r.name ? "ok" : "fail"; r.t = Date.now();
    save(); draw();
    if (r.id && useApi()) await loadPrices(r, r.id);
    else if (got) await loadPrices(r, r.pi);
  }
  function drop(r) { rows = rows.filter((x) => x !== r); if (r.photo) URL.revokeObjectURL(r.photo); if (open === r.k) open = null; save(); draw(); if (!saving) forget([r]); }
  /** A scan taken off the list after a failed save must not reach the collection with a later one. */
  function forget(gone) {
    const ids = gone.filter((r) => r.uid && !r.added).map((r) => r.uid);
    if (!ids.length) return;
    const one = ids.length === 1, kept = C.forgetUnsaved(ids).length;
    ctx.toast(kept ? `${kept === 1 ? "One card is" : `${kept} cards are`} already in your collection. Remove ${kept === 1 ? "it" : "them"} on the Collection tab.`
      : `Removed, and ${one ? "it won't" : "they won't"} be added later. If GitHub already had ${one ? "it, it stays" : "them, they stay"} on the Collection tab.`);
  }

  const NOT_SAVED = "Not saved to GitHub yet. Tap Add again in a moment; nothing is added twice.";
  /** One save at a time: the list redraws while a save runs, and a second tap would add the same cards again. */
  async function addToCollection() {
    if (saving) return;
    const list = rows.filter((r) => r.state === "ok" && r.id && !r.added);
    if (!list.length) { ctx.toast("Nothing new to add."); return; }
    if (!C.conf()) { ctx.toast("Set up your collection first, on the Collection tab."); return; }
    saving = true; draw();
    try { await saveCards(list); } catch { ctx.toast(NOT_SAVED); } finally { saving = false; draw(); }
  }
  async function saveCards(list) {
    // Settled one by one: a card list that won't load must not cut the wait for the collection short.
    await Promise.allSettled([C.loadCatalog("en"), C.loadCatalog("ja"), C.S.sha ? null : C.loadCollection()]);
    if (!C.S.col) { ctx.toast(C.S.error || "Couldn't load your collection."); return; }
    const saved = list.filter(catCard); // a card that has left the catalog can't be saved, so it isn't marked as added
    if (!saved.length) { ctx.toast("Couldn't load the card list. Try again in a moment."); return; }
    // The id stays with the scan until a save works, so a second try finds the first one's copy.
    saved.forEach((r) => (r.uid ||= C.uid())); save();
    const recs = saved.map((r) => {
      const it = catCard(r), graded = !CONDS.some(([k]) => k === r.as);
      return { uid: r.uid, id: it.id, lang: it.lang, kind: r.sealed ? "sealed" : "single", groupId: it.gid, name: it.name, number: it.number || "", set: it.set, sub: r.sub || null, qty: 1, cost: null,
        grade: graded ? r.as : null, gradedValue: null, condition: graded || r.sealed ? null : r.as, added: C.today(), note: "" };
    });
    const ok = await C.mutate((col) => {
      for (const x of recs) {
        const had = col.items.find((i) => i.uid === x.uid);
        if (!had) col.items.push(x);
        else { const { qty, cost, gradedValue, added, note, ...card } = x; Object.assign(had, card); } // changed on the list since the first try
      }
    }, `Add ${recs.length} scanned card${recs.length === 1 ? "" : "s"}`);
    if (!ok) { ctx.toast(NOT_SAVED); forget(saved.filter((r) => !rows.includes(r))); return; } // taken off the list during the save
    saved.forEach((r) => { r.added = true; delete r.uid; }); save(); draw();
    ctx.toast(`Added ${recs.length} card${recs.length === 1 ? "" : "s"}. Add what you paid on the Collection tab.`);
  }

  /* ---------------------------------------------------------------- view --- */
  const cell = (r, as) => { const v = valueAs(r, as); return v ? `${v.est ? "~" : ""}${fmt(v.v)}<small>${v.est ? "est." : v.market ? "market" : `${v.n} sale${v.n === 1 ? "" : "s"}`}</small>` : `<span class="muted">—</span>`; };
  function detail(r) {
    const it = catCard(r), subs = it ? Object.entries(it.prices) : [];
    const extra = Object.keys(r.px?.graded || {}).filter((g) => /^(PSA|TAG|CGC) Pristine 10$/i.test(g));
    const graded = r.px ? `<table class="sc-table"><thead><tr><th scope="col">Grade</th>${GRADERS.map((g) => `<th scope="col">${g}</th>`).join("")}</tr></thead><tbody>
        ${GRADES.map((g) => `<tr><th scope="row">${g}</th>${GRADERS.map((w) => `<td>${cell(r, `${w} ${g}`)}</td>`).join("")}</tr>`).join("")}
        ${extra.map((g) => `<tr><th scope="row">${esc(g)}</th><td colspan="3">${cell(r, g)}</td></tr>`).join("")}</tbody></table>
        <p class="small muted">Middle price of recent sales. A dash means no recent sale of that grade.</p>`
      : `<p class="small muted">${r.loading ? "Loading sold prices…" : key() ? "Sold prices didn't load." : "Graded prices need a free PokeInvest key. Tap the gear to add one."}</p>${key() && !r.loading ? `<button class="btn small" data-act="retry">Try again</button>` : ""}`;
    const choices = [...CONDS.map(([k]) => k), ...new Set([...(r.slab ? [r.slab] : []), ...Object.keys(r.px?.graded || {}).filter((g) => /^(PSA|TAG|CGC|BGS) /.test(g))])];
    const alts = [...(r.piAlts || []).map((a, i) => ({ t: `${a.name} · ${a.set}`, d: `p${i}` })), ...(r.alts || []).map((a, i) => { const c = C.S.catalog[a.lang]?.byId.get(a.id); return c && c.id !== r.id ? { t: `${c.name} · ${c.set}${c.number ? ` · ${c.number}` : ""}`, d: `c${i}` } : null; }).filter(Boolean)];
    if (r.sealed) return `<div class="sc-detail"><div class="sc-solds" data-solds></div>
      <div class="sc-row-actions"><button class="btn small" data-act="again">Add another copy</button><button class="btn small" data-act="drop">Remove</button></div></div>`;
    return `<div class="sc-detail">
      <div class="sc-solds" data-solds></div>
      <div class="sc-picks" style="margin-top:14px">
        <label>Count it as <select data-act="as">${choices.map((c) => `<option value="${esc(c)}" ${c === r.as ? "selected" : ""}>${esc(c)}</option>`).join("")}</select></label>
        ${subs.length > 1 ? `<label>Printing <select data-act="sub">${subs.map(([s]) => `<option ${s === r.sub ? "selected" : ""}>${esc(s)}</option>`).join("")}</select></label>` : ""}
      </div>
      <h3>Raw, by condition</h3>
      <div class="sc-conds">${CONDS.map(([k]) => `<div><b>${k}</b>${cell(r, k)}</div>`).join("")}</div>
      <h3>Graded</h3>${graded}
      ${alts.length ? `<details ${r.sure ? "" : "open"}><summary>Not this card?</summary>${alts.map((a) => `<button class="sc-alt" data-alt="${a.d}">${esc(a.t)}</button>`).join("")}</details>` : ""}
      <div class="sc-row-actions"><button class="btn small" data-act="again">Add another copy</button><button class="btn small" data-act="drop">Remove</button>${r.px?.url ? `<a class="small" href="${esc(r.px.url)}" target="_blank" rel="noopener">Prices by PokeInvest</a>` : ""}</div>
    </div>`;
  }
  function rowHtml(r) {
    const v = r.state === "ok" ? valueAs(r, r.as) : null, it = catCard(r);
    const pic = r.photo || (it ? C.IMG(it.id) : "");
    const sub = r.state === "ok" ? `${esc(r.set)}${r.number ? ` · ${esc(r.number)}` : ""}` : esc(r.note || "");
    return `<li class="sc-item${open === r.k ? " on" : ""}" data-k="${esc(r.k)}">
      <button class="sc-row" aria-expanded="${open === r.k}" ${r.state === "busy" ? "disabled" : ""}>${pic ? `<img src="${esc(pic)}" alt="">` : "<span></span>"}
        <span class="sc-name"><b>${esc(r.name || (r.state === "fail" ? "Not recognised" : "Scanning…"))}</b><small>${sub}</small>${r.state === "ok" && !r.sure ? `<small class="sc-check">Check this one</small>` : ""}${r.added ? `<small class="sc-added">In your collection</small>` : ""}</span>
        <span class="sc-val">${v ? `${v.est ? "~" : ""}${fmt(v.v)}` : r.state === "busy" || r.loading ? "…" : "—"}<small>${r.state === "ok" ? (r.sealed ? "Sealed" : esc(r.as)) : ""}</small></span></button>
      ${open === r.k && r.state !== "busy" ? (r.state === "ok" ? detail(r) : `<div class="sc-detail"><button class="btn small" data-act="drop">Remove</button></div>`) : ""}</li>`;
  }
  function draw() {
    const el = $("#sc-list"); if (!el) return;
    const ok = rows.filter((r) => r.state === "ok"), vals = ok.map((r) => valueAs(r, r.as)).filter(Boolean), blank = ok.length - vals.length;
    const top = el.scrollTop;
    el.innerHTML = rows.map(rowHtml).join("") || `<li class="sc-empty">Your scans collect here with their prices. Nothing is saved to your collection until you tap Add.</li>`;
    el.scrollTop = top;
    const o = rows.find((r) => r.k === open && r.state === "ok");
    if (o) global.Solds.mount(el.querySelector("[data-solds]"), { id: o.soldId === undefined ? o.id || o.pi : o.soldId, name: o.name, number: o.number, set: o.set, lang: o.lang, sealed: o.sealed, words: o.sealed ? ctx.sealedWords(o) : "", grade: CONDS.some(([k]) => k === o.as) ? "RAW" : o.as });
    $("#sc-total").innerHTML = `<b>${fmt(vals.reduce((a, v) => a + v.v, 0))}</b> <span>${ok.length} card${ok.length === 1 ? "" : "s"}${blank ? ` · ${blank} with no price` : ""}</span>`;
    $("#sc-bar").hidden = !rows.length;
    $("#sc-add").disabled = saving || !ok.some((r) => r.id && !r.added); $("#sc-add").textContent = saving ? "Saving…" : "Add to collection";
    $("#sc-note").textContent = apiNote; $("#sc-note").hidden = !apiNote;
  }

  function onListClick(e) {
    const li = e.target.closest("[data-k]"); if (!li) return;
    const r = rows.find((x) => x.k === li.dataset.k); if (!r) return;
    const alt = e.target.closest("[data-alt]"), act = e.target.closest("[data-act]")?.dataset.act;
    if (e.target.closest(".sc-row")) { open = open === r.k ? null : r.k; draw(); return; }
    if (alt) {
      const i = Number(alt.dataset.alt.slice(1)); Object.assign(r, { px: null, sure: true, added: false });
      if (alt.dataset.alt[0] === "p") { const a = r.piAlts[i]; Object.assign(r, { id: null, number: "", sub: "", pi: a.pi, name: a.name, set: a.set, quick: a.quick }); save(); draw(); loadPrices(r, a.pi); }
      else { const a = r.alts[i], it = C.S.catalog[a.lang]?.byId.get(a.id); if (!it) return; r.quick = null; setCard(r, it); save(); draw(); loadPrices(r, it.id); }
    } else if (act === "drop") drop(r);
    else if (act === "again") { rows.splice(rows.indexOf(r), 0, { ...r, k: C.uid(), photo: undefined, added: false, uid: undefined, t: 0 }); save(); draw(); }
    else if (act === "retry") { apiOff = false; apiNote = ""; loadPrices(r, r.pi || r.id); }
  }
  function onListChange(e) {
    const li = e.target.closest("[data-k]"), r = li && rows.find((x) => x.k === li.dataset.k), act = e.target.dataset.act; if (!r) return;
    if (act === "as") { r.as = e.target.value; r.added = false; }
    if (act === "sub") {
      // Sold prices belong to one printing. Fetch the other one's if PokeInvest lists it, else show none.
      const want = e.target.value, rev = /reverse/i.test(want), was = r.px; r.sub = want; r.added = false; r.px = null;
      const o = want === defaultSub(catCard(r)) ? { id: r.id } : was?.other.find((x) => /reverse/i.test(x.name) === rev && x.id);
      r.soldId = o?.id || null;
      if (o?.id) loadPrices(r, o.id);
    }
    save(); draw();
  }

  function settings() {
    const box = $("#sc-panel"); if (!box.hidden && box.dataset.kind === "set") { box.hidden = true; return; }
    box.dataset.kind = "set"; box.hidden = false;
    box.innerHTML = `<h2>Card recognition</h2>
      <p>With a PokeInvest key, cards are recognised from the picture and you get sold prices by condition and grade. Each photo is sent to PokeInvest, which says it doesn't save it. Without a key, the name and number are read on your phone and nothing is sent.</p>
      <p><a href="${SITE}/developers" target="_blank" rel="noopener">Get a key</a>. A new card uses 2 calls: a free key has 500 a month, the $29 plan 10,000.${key() ? ` This phone has used about ${callsUsed()} this month.` : ""}</p>
      <label class="field">Key<input id="sc-key" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" value="" placeholder="${key() ? "A key is saved on this device" : "Paste your key"}"></label>
      <div class="sc-row-actions"><button class="btn primary small" id="sc-key-save">Save key</button>${key() ? `<button class="btn small" id="sc-key-del">Remove key</button>` : ""}<button class="btn ghost small" id="sc-key-close">Close</button></div>
      <p class="small muted">The key stays in this browser and is only sent to PokeInvest. It is never saved to GitHub.</p>`;
    const done = () => { apiOff = false; apiNote = ""; prices.clear(); global.Solds.keyChanged(); box.hidden = true; draw(); };
    $("#sc-key-save").onclick = () => { const v = $("#sc-key").value.trim(); if (!/^[\x21-\x7e]{8,200}$/.test(v)) { ctx.toast("That doesn't look like a key."); return; } ctx.toast(ls.set(K.key, v) ? "Key saved on this device." : "This browser won't save it (private mode?)."); done(); };
    if ($("#sc-key-del")) $("#sc-key-del").onclick = () => { ls.del(K.key); ctx.toast("Key removed."); done(); };
    $("#sc-key-close").onclick = () => { box.hidden = true; };
  }
  async function searchBox() {
    const box = $("#sc-panel"); if (!box.hidden && box.dataset.kind === "find") { box.hidden = true; return; }
    box.dataset.kind = "find"; box.hidden = false;
    box.innerHTML = `<label class="field">Find any card or sealed product<input type="search" id="sc-q" autocomplete="off" placeholder="gengar tg06"></label><div id="sc-found"></div>`;
    $("#sc-q").focus();
    await Promise.all([C.loadCatalog("en"), C.loadCatalog("ja")]);
    if (!$("#sc-q")) return;
    $("#sc-q").oninput = () => {
      const res = C.search($("#sc-q").value, { limit: 20 });
      $("#sc-found").innerHTML = res.map((it, i) => `<button class="sc-alt" data-i="${i}">${esc(it.name)} · ${esc(it.set)}${it.number ? ` · ${esc(it.number)}` : ""} · ${fmt(it.best)}</button>`).join("");
      $("#sc-found").querySelectorAll("[data-i]").forEach((b) => b.onclick = () => {
        const r = { k: C.uid(), as: "NM", sure: true, at: C.today() }; setCard(r, res[b.dataset.i]); rows.unshift(r); open = r.k; box.hidden = true; save(); draw(); loadPrices(r, r.id);
      });
    };
  }

  function render(el, c) {
    ctx = c; const me = ++session;
    if (cam) { cam.stop(); cam = null; }
    if (!rows) rows = ls.get(K.list, []).filter((r) => r && r.k && r.state !== "busy");
    apiOff = false;
    const auto = ls.get(K.auto, true);
    el.innerHTML = `<div class="sc">
      <div class="sc-cam"><video id="sc-video" playsinline muted autoplay></video><div class="sc-frame" id="sc-frame"><i></i><i></i><i></i><i></i></div>
        <button class="sc-tap" id="sc-tap" aria-label="Scan the card in the frame"></button>
        <div class="sc-top"><button class="sc-btn" id="sc-close" aria-label="Close the scanner">✕</button><span></span>
          <button class="sc-btn" id="sc-auto" aria-pressed="${auto}">Auto</button><button class="sc-btn" id="sc-light" aria-pressed="false" hidden>Light</button>
          <button class="sc-btn" id="sc-find">Search</button><button class="sc-btn" id="sc-gear" aria-label="Settings">⚙</button></div>
        <div class="sc-status" id="sc-status" role="status" aria-live="polite">Starting the camera…</div>
        <label class="sc-btn sc-file" id="sc-file" hidden>Take or choose a photo<input type="file" accept="image/*" capture="environment" hidden></label></div>
      <div class="sc-under"><div id="sc-panel" class="sc-panel" hidden></div><p id="sc-note" class="sc-note" role="status" hidden></p>
        <div class="sc-bar" id="sc-bar" hidden><div id="sc-total"></div><button class="btn small" id="sc-clear">Clear</button><button class="btn primary small" id="sc-add">Add to collection</button></div>
        <ul class="sc-list" id="sc-list"></ul></div></div>`;
    const status = (t, s) => { const x = $("#sc-status"), f = $("#sc-frame"); if (x && x.textContent !== t) x.textContent = t; if (f && s) f.dataset.state = s; };
    $("#sc-close").onclick = () => { if (cam) { cam.stop(); cam = null; } location.hash = "#picks"; };
    $("#sc-gear").onclick = settings; $("#sc-find").onclick = searchBox; $("#sc-add").onclick = addToCollection;
    $("#sc-clear").onclick = () => { if (!confirm("Clear this list? Cards already in your collection stay there.")) return; rows.forEach((r) => r.photo && URL.revokeObjectURL(r.photo)); const gone = rows; rows = []; open = null; save(); draw(); if (!saving) forget(gone); };
    $("#sc-list").onclick = onListClick; $("#sc-list").onchange = onListChange;
    $("#sc-auto").onclick = (e) => { const on = !ls.get(K.auto, true); ls.set(K.auto, on); e.currentTarget.setAttribute("aria-pressed", on); if (cam) cam.auto(on); };
    $("#sc-file input").onchange = async (e) => { const f = e.target.files[0]; e.target.value = ""; if (!f) return; let b; try { b = await shrink(f); } catch { ctx.toast("Couldn't read that photo. Try another, or search."); return; } addScan(b, false); };
    draw();
    Promise.all([C.loadCatalog("en"), C.loadCatalog("ja")]).then(() => { if (me === session) draw(); }).catch(() => {});
    startCamera($("#sc-video"), $("#sc-frame"), { status, onShot: addScan, auto }).then((x) => {
      if (me !== session || !$("#sc-video")) { x.stop(); return; }
      cam = x; $("#sc-tap").onclick = () => cam && cam.snap();
      if (x.torch) { const b = $("#sc-light"); b.hidden = false; b.onclick = async () => b.setAttribute("aria-pressed", String(await cam.torch())); }
    }).catch((e) => {
      if (me !== session || !$("#sc-file")) return;
      status(e?.name === "NotAllowedError" ? "Camera access is off. Allow it in your browser's settings for this site, or use a photo." : "The live camera isn't available here. Use a photo instead.", "search");
      $("#sc-file").hidden = false; $("#sc-frame").hidden = true;
    });
  }

  /* -------------------------------------------------------------- camera --- */
  const toBlob = (cv) => new Promise((res, rej) => cv.toBlob((b) => (b ? res(b) : rej(new Error("no picture"))), "image/jpeg", 0.88));
  const LONG = 1500; // enough for the small card number, small enough to send quickly
  /** Always redrawn: that drops the location and other details a phone saves in a photo. A photo that can't be redrawn
   *  is refused, never sent as it is. */
  async function shrink(file) {
    const b = await createImageBitmap(file), s = Math.min(1, 2200 / Math.max(b.width, b.height)), cv = document.createElement("canvas");
    cv.width = Math.round(b.width * s); cv.height = Math.round(b.height * s); cv.getContext("2d").drawImage(b, 0, 0, cv.width, cv.height);
    return toBlob(cv);
  }
  // About 8 times a second the frame's area is shrunk to a small grey picture and checked: is something there
  // (contrast), is it held still (little change), is it in focus (edges near the best seen while still). Then one shot
  // is taken, and nothing more until the frame has been empty or shows a different picture. Each shot can cost a call.
  const T = { tick: 120, w: 120, still: 6, view: 18, steady: 450, std: 22, edge: 5, gap: 900 };
  async function startCamera(video, frame, { status, onShot, auto }) {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error("no camera");
    const stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: "environment" }, width: { ideal: 2560 }, height: { ideal: 1440 } } });
    const track = stream.getVideoTracks()[0];
    try { await track.applyConstraints({ advanced: [{ focusMode: "continuous" }] }); } catch { /* not supported */ }
    video.srcObject = stream; await video.play().catch(() => {});
    let on = auto, stopped = false, timer = null, prev = null, since = 0, best = 0, lock = null, last = 0, cur = null, busy = false;
    const small = document.createElement("canvas"), g = small.getContext("2d", { willReadFrequently: true });
    const wake = () => { if (!document.hidden && !stopped) video.play().catch(() => {}); };
    const stop = () => { stopped = true; clearTimeout(timer); document.removeEventListener("visibilitychange", wake); stream.getTracks().forEach((t) => t.stop()); };
    document.addEventListener("visibilitychange", wake);
    /** The frame's area in video pixels (the video fills its box, cropped). */
    function area(margin) {
      const vw = video.videoWidth, vh = video.videoHeight; if (!vw || !vh) return null;
      const v = video.getBoundingClientRect(), f = frame.getBoundingClientRect(), s = Math.max(v.width / vw, v.height / vh);
      const ox = (v.width - vw * s) / 2, oy = (v.height - vh * s) / 2, mx = f.width * margin, my = f.height * margin;
      const x0 = Math.max(0, (f.left - mx - v.left - ox) / s), y0 = Math.max(0, (f.top - my - v.top - oy) / s);
      const x1 = Math.min(vw, (f.right + mx - v.left - ox) / s), y1 = Math.min(vh, (f.bottom + my - v.top - oy) / s);
      return x1 - x0 < 16 || y1 - y0 < 16 ? null : { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
    }
    function measure() {
      const r = area(0); if (!r) return null;
      const w = T.w, h = Math.round(w * r.h / r.w), n = w * h;
      if (small.width !== w || small.height !== h) { small.width = w; small.height = h; prev = null; }
      g.drawImage(video, r.x, r.y, r.w, r.h, 0, 0, w, h);
      const a = g.getImageData(0, 0, w, h).data, lum = new Float32Array(n); let sum = 0, va = 0, df = 0, ed = 0;
      for (let i = 0, j = 0; j < n; i += 4, j++) sum += lum[j] = 0.299 * a[i] + 0.587 * a[i + 1] + 0.114 * a[i + 2];
      const mean = sum / n;
      for (let j = 0; j < n; j++) { va += (lum[j] - mean) ** 2; if (prev) df += Math.abs(lum[j] - prev[j]); }
      for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const j = y * w + x; ed += Math.abs(4 * lum[j] - lum[j - 1] - lum[j + 1] - lum[j - w] - lum[j + w]); }
      const m = { std: Math.sqrt(va / n), diff: prev ? df / n : 99, edge: ed / ((w - 2) * (h - 2)), lum }; prev = lum; return m;
    }
    const far = (a, b) => { if (!a || !b || a.length !== b.length) return 99; let d = 0; for (let j = 0; j < a.length; j++) d += Math.abs(a[j] - b[j]); return d / a.length; };
    async function shoot(isAuto) {
      const r = area(0.08); if (!r || busy) return;
      busy = true; last = Date.now(); lock = cur?.lum || null; since = 0; best = 0;
      try { navigator.vibrate?.(25); } catch { /* ignore */ }
      status("Got it. Next card!", "got");
      try {
        const s = Math.min(1, LONG / Math.max(r.w, r.h)), cv = document.createElement("canvas"); cv.width = Math.round(r.w * s); cv.height = Math.round(r.h * s);
        cv.getContext("2d").drawImage(video, r.x, r.y, r.w, r.h, 0, 0, cv.width, cv.height);
        const blob = await toBlob(cv); onShot(blob, isAuto);
      } catch { status("That didn't work. Try again.", "search"); }
      busy = false;
    }
    (function tick() {
      if (stopped) return;
      if (!video.isConnected) { stop(); return; } // another tab was opened
      timer = setTimeout(tick, T.tick);
      if (document.hidden || video.readyState < 2) return;
      const m = measure(); if (!m) return; cur = m;
      const now = Date.now(), empty = m.std < T.std, still = m.diff <= T.still;
      if (now - last < T.gap) return;
      if (!on) { status(empty ? "Fill the frame with a card or slab" : "Tap to scan", "search"); return; }
      if (lock && (empty || (still && far(m.lum, lock) > T.view))) lock = null;
      if (empty) { since = 0; best = 0; status("Fill the frame with a card or slab", "search"); return; }
      if (lock) { status("Next card, or tap to scan this one again", "search"); return; }
      if (!still) { since = 0; best = 0; status("Hold it still…", "search"); return; }
      since ||= now; best = Math.max(best, m.edge);
      if (m.edge < T.edge || m.edge < best * 0.85) { status("Focusing…", "steady"); return; }
      if (now - since < T.steady) { status("Hold it still…", "steady"); return; }
      shoot(true);
    })();
    let lit = false; const caps = track.getCapabilities?.() || {};
    return { stop, snap: () => shoot(false), auto: (v) => { on = v; lock = null; },
      torch: caps.torch ? async () => { lit = !lit; try { await track.applyConstraints({ advanced: [{ torch: lit }] }); } catch { lit = false; } return lit; } : null };
  }

  global.Scan = { render, api, hasKey: () => !!key() };
})(window);
