/* "Last eBay solds": the five newest eBay sales of a card or sealed product, each linked to its listing (#58).
 *
 * Asked from PokeInvest when a product is opened, with the key kept on this device (Scan tab, gear). One call for each
 * product and grade; answers are kept until the page is closed, and never saved or sent anywhere. Without a key there are
 * still the eBay links. The app itself never reads eBay: those are plain links you open.
 * Everything from the feed is escaped, and only https links to ebay.com are made clickable. */
(function (global) {
  "use strict";
  const E = global.Engine, SHOW = 5;
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const cache = new Map(), chosen = new Map(); // answers by id and grade; the grade last picked for a product
  const GRADES = ["RAW", "PSA 10", "PSA 9", "PSA 8", "PSA 7", "TAG 10", "TAG 9", "TAG 8", "TAG 7", "CGC 10", "CGC 9.5", "CGC 9", "CGC 8", "CGC 7", "BGS 9.5"];
  const label = (g) => (g === "RAW" ? "Raw" : g);

  /* ---------------------------------------------------------- eBay links --- */
  const clean = (x) => String(x || "").replace(/[^\p{L}\p{N}'& /-]+/gu, " ").replace(/\s-+|-+\s/g, " ").replace(/\s+/g, " ").trim();
  /** Search words for a single card: its name and number, plus the grade. */
  function cardWords(it, grade) {
    const num = clean(it.number), name = clean(String(it.name || "").replace(/\(.*?\)|\[.*?\]/g, " ").replace(/\s-\s[A-Za-z]*\d+[a-z]?(\/[A-Za-z-]*\d*)?\s*$/, " ").replace(/\s#\d+\s*$/, " "));
    const raw = !grade || grade === "RAW";
    return ["pokemon", name, num || clean(it.set), it.lang === "ja" ? "japanese" : "", raw ? "" : `"${clean(grade)}"`, "-lot", "-proxy", "-custom", "-digital", "-code", ...(raw ? ["-PSA", "-CGC", "-BGS", "-SGC"] : [])].filter(Boolean).join(" ");
  }
  function ebay(words, how, cap) {
    const p = { sold: { LH_Sold: "1", LH_Complete: "1", _sop: "13" }, auction: { LH_Auction: "1", _sop: "1" }, bin: { LH_BIN: "1", _sop: "15" } }[how];
    return "https://www.ebay.com/sch/i.html?" + new URLSearchParams({ _nkw: words, LH_PrefLoc: "1", ...p, ...(how !== "sold" && cap > 0 ? { _udhi: cap.toFixed(2) } : {}) });
  }
  const listing = (u) => { try { const x = new URL(u); return x.protocol === "https:" && /(^|\.)ebay\.com$/.test(x.hostname) && !x.username ? x.href : ""; } catch { return ""; } };

  /* --------------------------------------------------------------- sales --- */
  async function ask(id, grade, reverse) {
    const q = (x) => `/sales/${encodeURIComponent(x)}?` + new URLSearchParams({ grade, limit: "100" });
    let d = await global.Scan.api(q(id));
    if (reverse && !/reverse/i.test(d?.name || "")) { // a TCGplayer id can cover two printings: the regular one answers
      const o = (Array.isArray(d?.other_printings) ? d.other_printings : []).find((x) => /reverse/i.test(x?.name || "") && x.pokeinvest_id);
      if (!o) return { rows: [], who: "", noPrinting: true };
      d = await global.Scan.api(q(o.pokeinvest_id));
    }
    const rows = (Array.isArray(d?.sales) ? d.sales : []).filter((s) => s && /ebay/i.test(s.platform || "") && s.status !== "held" && typeof s.price_usd === "number" && s.price_usd > 0 && /^\d{4}-\d\d-\d\d/.test(s.date || ""))
      .map((s) => ({ d: s.date.slice(0, 10), v: s.price_usd, t: String(s.title || ""), how: s.sale_type === "best_offer" ? "Best offer" : s.sale_type === "auction" ? "Auction" : "", asked: s.sale_type === "best_offer" && s.list_price_usd > s.price_usd ? s.list_price_usd : null, u: listing(s.url) }))
      .sort((a, b) => (a.d < b.d ? 1 : a.d > b.d ? -1 : 0)).slice(0, SHOW);
    return { rows, who: [d?.name, d?.set_name].filter(Boolean).join(" · ") };
  }
  function get(id, grade, reverse) {
    const k = `${id}|${grade}|${reverse ? 1 : 0}`;
    if (!cache.has(k)) {
      const e = { value: null, error: "" };
      e.wait = ask(id, grade, reverse).then((v) => { e.value = v; }).catch((x) => { e.error = x.status === 404 ? "PokeInvest doesn't have this one." : x.message; }); // kept, so redrawing the box never asks again by itself
      cache.set(k, e);
    }
    return cache.get(k);
  }
  const when = (d) => new Date(d + "T00:00:00Z").toLocaleDateString(undefined, { month: "short", day: "numeric", timeZone: "UTC", ...(Date.now() - Date.parse(d) > 300 * 864e5 ? { year: "numeric" } : {}) });

  /** Fill `el`. item: { id, name, number, set, lang, sealed, words, reverse, grade, cap, buy } */
  function mount(el, item) {
    if (!el) return;
    const me = {}; el._solds = me;
    const key = String(item.id ?? item.name), grade = item.sealed ? "RAW" : chosen.get(key) || (GRADES.includes(item.grade) || /^[A-Z]{2,4} [\w. ]{1,14}$/.test(item.grade || "") ? item.grade : "RAW");
    const grades = GRADES.includes(grade) ? GRADES : [...GRADES, grade], words = item.words || cardWords(item, grade);
    const link = (how, t) => `<a class="btn small" href="${esc(ebay(words, how, item.cap))}" target="_blank" rel="noopener noreferrer">${t}</a>`;
    const hasKey = !!global.Scan?.hasKey(), e = hasKey && item.id != null ? get(item.id, grade, item.reverse) : null;
    const row = (s) => {
      const inner = `<span class="so-when">${esc(when(s.d))}</span><span class="so-what">${esc(s.t || "eBay sale")}${s.how ? `<small>${s.how}${s.asked ? `, asked ${esc(E.fmt$(s.asked))}` : ""}</small>` : ""}</span><strong>${esc(E.fmt$(s.v))}</strong>`;
      return `<li>${s.u ? `<a href="${esc(s.u)}" target="_blank" rel="noopener noreferrer">${inner}</a>` : `<div>${inner}</div>`}</li>`;
    };
    const v = e?.value, avg = v?.rows.length ? v.rows.reduce((a, s) => a + s.v, 0) / v.rows.length : null;
    const body = !hasKey ? `<p class="small muted">Add your PokeInvest key on the Scan tab (the gear) to see the last solds here. The eBay links below work without it.</p>`
      : item.id == null ? `<p class="small muted">No separate sales for this printing. Try the eBay links.</p>`
      : e.error ? `<p class="small muted">${esc(e.error)}</p><button class="btn small" data-so-retry>Try again</button>`
      : !v ? `<p class="small muted">Loading the last solds…</p>`
      : v.noPrinting ? `<p class="small muted">PokeInvest only has the regular printing, not the reverse holo. Try the eBay links.</p>`
      : !v.rows.length ? `<p class="small muted">No eBay sales found${item.sealed ? "" : ` for ${esc(label(grade))}`}.</p>`
      : `<p class="so-avg">Last ${v.rows.length}: average <strong>${esc(E.fmt$(avg))}</strong></p><ul class="so-list">${v.rows.map(row).join("")}</ul>
         <p class="small muted" style="margin:8px 0 0">Tap a sale to open it on eBay. ${v.who ? `Sales of ${esc(v.who)}. ` : ""}Shipping may not be included. <a href="https://www.pokeinvest.io" target="_blank" rel="noopener">Prices by PokeInvest</a></p>`;
    el.innerHTML = `<div class="so-head"><h3>Last eBay solds</h3>${item.sealed ? "" : `<select aria-label="Raw or graded">${grades.map((g) => `<option value="${esc(g)}" ${g === grade ? "selected" : ""}>${esc(label(g))}</option>`).join("")}</select>`}</div>
      ${body}<div class="so-links">${link("sold", "All solds on eBay")}${item.buy === false ? "" : link("auction", "Auctions") + link("bin", "Buy It Now")}</div>`;
    const again = () => { if (el._solds === me && el.isConnected) mount(el, item); };
    const sel = el.querySelector("select"); if (sel) sel.onchange = (x) => { x.stopPropagation(); chosen.set(key, sel.value); again(); };
    const re = el.querySelector("[data-so-retry]"); if (re) re.onclick = () => { cache.delete(`${item.id}|${grade}|${item.reverse ? 1 : 0}`); again(); };
    if (e && !v && !e.error) e.wait.then(again);
  }
  global.Solds = { mount };
})(window);
