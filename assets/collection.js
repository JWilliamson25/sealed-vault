/* Sealed Vault — your collection.
 *
 * Saved to collection.json in a PRIVATE GitHub repo (default JWilliamson25/sealed-vault-collection),
 * read and written straight from the browser with a fine-grained token kept only on this device.
 * The public site never contains your collection; without the token nobody can load it.
 *
 * Lookups use data/catalog/{en,ja}.json (every Pokémon product on TCGplayer, written by the daily
 * sync). Values use today's catalog price for the exact printing; history comes from
 * price_history.json in the private repo (the daily sync writes it) plus the public price history
 * for anything the tracker already follows.
 *
 * Graded cards are valued at the median of their recent eBay sales for that grade (graded_prices.json in
 * the private repo, written daily by scripts/collection_graded.py); a value you type in overrides it.
 *
 * Raw singles carry a condition (NM, LP, MP, HP, DMG); anything below NM is valued at a share of the
 * NM price (collection.conditionMultipliers in config.json).
 *
 * Profit: a card with no price entered counts as pulled ($0 cost). Sealed product with no price
 * entered is left out of profit until you add what you paid.
 */
(function (global) {
  "use strict";
  const E = global.Engine;
  const LSK = { conf: "sv.collection.conf", cache: "sv.collection.cache" };
  const DEFAULT_REPO = "JWilliamson25/sealed-vault-collection";
  const API = "https://api.github.com";
  const IMG = (id) => `https://tcgplayer-cdn.tcgplayer.com/product/${id}_200w.jpg`;
  const TESSERACT = "https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js";
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmt$ = (v) => E.fmt$(v);
  const ls = {
    get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } },
  };
  const today = () => new Date().toISOString().slice(0, 10);
  const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

  /* ------------------------------------------------------- GitHub storage --- */
  const conf = () => ls.get(LSK.conf, null);
  const b64enc = (str) => { const bytes = new TextEncoder().encode(str); let bin = ""; for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000)); return btoa(bin); };
  async function gh(method, path, body, raw) {
    const c = conf();
    const r = await fetch(API + path, {
      method, cache: "no-store",
      headers: { Authorization: `Bearer ${c.token}`, "X-GitHub-Api-Version": "2022-11-28", Accept: raw ? "application/vnd.github.raw+json" : "application/vnd.github+json", ...(body ? { "Content-Type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (r.status === 404) return null;
    if (!r.ok) { const e = new Error(`GitHub said ${r.status}`); e.status = r.status; throw e; }
    return raw ? r.text() : r.json();
  }
  async function readFile(name) {
    const c = conf();
    const meta = await gh("GET", `/repos/${c.repo}/contents/${name}`);
    if (!meta) return { json: null, sha: null };
    const text = await gh("GET", `/repos/${c.repo}/contents/${name}`, null, true);
    return { json: JSON.parse(text), sha: meta.sha };
  }
  async function writeFile(name, obj, sha, message) {
    const c = conf();
    const body = { message, content: b64enc(JSON.stringify(obj, null, 1)) };
    if (sha) body.sha = sha;
    const r = await gh("PUT", `/repos/${c.repo}/contents/${name}`, body);
    return r.content.sha;
  }

  const S = { col: null, sha: null, history: null, status: "idle", error: null, catalog: {}, catalogLoading: null };

  async function loadCollection(force) {
    const cached = ls.get(LSK.cache, null);
    if (cached && !force && !S.col) { S.col = cached.col; S.sha = cached.sha; }
    if (!conf()) return;
    S.status = "loading";
    try {
      const { json, sha } = await readFile("collection.json");
      S.col = json || { version: 1, items: [] };
      S.sha = sha;
      ls.set(LSK.cache, { col: S.col, sha: S.sha, at: Date.now() });
      S.status = "ok"; S.error = null;
      readFile("price_history.json").then(({ json: h }) => { S.history = h; global.dispatchEvent(new Event("collection:history")); }).catch(() => {});
      readFile("graded_prices.json").then(({ json: g }) => { S.graded = g; global.dispatchEvent(new Event("collection:history")); }).catch(() => {});
    } catch (e) {
      S.status = "error";
      S.error = e.status === 401 ? "The token was refused — it may have expired. Paste a new one below."
        : e.status === 403 ? "The token can't read that repo. Check it has Contents: Read and write on it."
        : navigator.onLine === false ? "You're offline — showing the copy saved on this device." : `Couldn't load your collection (${e.message}).`;
    }
  }

  /** Apply a change and save it. On a conflict (changed on another device), reload and re-apply once. */
  async function mutate(fn, message) {
    if (!S.col) S.col = { version: 1, items: [] };
    fn(S.col);
    ls.set(LSK.cache, { col: S.col, sha: S.sha, at: Date.now(), dirty: true });
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        S.col.updated = new Date().toISOString();
        S.sha = await writeFile("collection.json", S.col, S.sha, message);
        ls.set(LSK.cache, { col: S.col, sha: S.sha, at: Date.now() });
        return true;
      } catch (e) {
        if ((e.status === 409 || e.status === 422) && attempt === 0) {
          const { json, sha } = await readFile("collection.json");
          S.col = json || { version: 1, items: [] }; S.sha = sha; fn(S.col); continue;
        }
        S.error = "Saved on this device, but not to GitHub yet (" + e.message + "). It'll retry on your next change.";
        return false;
      }
    }
    return false;
  }

  /* ------------------------------------------------------------- catalog --- */
  function loadCatalog(lang) {
    if (S.catalog[lang]) return Promise.resolve(S.catalog[lang]);
    if (S.catalogLoading?.[lang]) return S.catalogLoading[lang];
    S.catalogLoading ||= {};
    return (S.catalogLoading[lang] = fetch(`data/catalog/${lang}.json`).then((r) => (r.ok ? r.json() : null)).then((d) => {
      if (!d) return null;
      const groups = new Map(d.groups.map(([id, name, release, abbr]) => [id, { id, name, release, abbr }]));
      const items = d.items.map(([id, name, number, gid, kind, prices]) => {
        const g = groups.get(gid) || {};
        const p = {}; for (const [si, v] of prices) p[d.subs[si]] = v;
        const best = prices.length ? Math.max(...prices.map((x) => x[1])) : null;
        const hay = `${name} ${number} ${g.name || ""} ${g.abbr || ""}`.toLowerCase();
        return { id, name, number, gid, kind, prices: p, best, lang, set: g.name || "", release: g.release || null, hay, numKey: numKey(number) };
      });
      const byId = new Map(items.map((i) => [i.id, i]));
      return (S.catalog[lang] = { date: d.date, items, byId, groups });
    }));
  }
  const numKey = (n) => { const m = String(n || "").toUpperCase().match(/^([A-Z-]*?)0*(\d+)([A-Z]?)(?:\s*\/\s*([A-Z-]*?)0*(\d*)([A-Z-]*))?$/); return m ? { pre: m[1], n: m[2], suf: m[3], dpre: m[4] || "", d: m[5] || "", dsuf: m[6] || "" } : null; };
  const catItem = (it) => S.catalog[it.lang || "en"]?.byId.get(Number(it.id)) || null;

  /** Search the catalog: every word must appear in the name, number or set; numbers match exactly. */
  function search(q, { lang = "both", kind = "all", limit = 40 } = {}) {
    const words = q.toLowerCase().replace(/[^\p{L}\p{N}/\-' ]/gu, " ").split(/\s+/).filter(Boolean);
    if (!words.length) return [];
    const nums = words.filter((w) => /\d/.test(w)).map(numKey).filter(Boolean);
    const text = words.filter((w) => !/\d/.test(w));
    const langs = lang === "both" ? ["en", "ja"] : [lang];
    const out = [];
    for (const l of langs) {
      const cat = S.catalog[l]; if (!cat) continue;
      for (const it of cat.items) {
        if (kind === "single" && it.kind !== "s") continue;
        if (kind === "sealed" && it.kind !== "p") continue;
        if (!text.every((w) => it.hay.includes(w))) continue;
        let score = 0;
        if (nums.length) {
          const k = it.numKey; if (!k) continue;
          const hit = nums.find((n) => n.n === k.n && (n.pre === k.pre || !n.pre) && (!n.d || (n.d === k.d && (!n.dpre || n.dpre === k.dpre))));
          if (!hit) continue;
          score += hit.d ? 60 : 30;
        }
        const nm = it.name.toLowerCase();
        if (text.length && text.every((w) => nm.includes(w))) score += 20;
        const phrase = text.join(" ");
        if (phrase && nm.includes(phrase)) score += 8;
        if (/\bcase\b/.test(nm) && !text.includes("case")) score -= 15; // "booster box" means the box, not a case of them
        score -= Math.min(8, nm.length / 12); // shorter, closer names first
        if (text.length && nm.startsWith(text[0])) score += 10;
        score += Math.min(10, Math.log10((it.best || 0) + 1) * 4);
        out.push([score, it]);
      }
    }
    return out.sort((a, b) => b[0] - a[0]).slice(0, limit).map((x) => x[1]);
  }

  /* -------------------------------------------------------------- values --- */
  // Raw condition of a single. Catalog prices are near mint, so other conditions are valued at a share
  // of the NM price (config.json → collection.conditionMultipliers overrides these defaults).
  const CONDITIONS = [["NM", "Near Mint"], ["LP", "Lightly Played"], ["MP", "Moderately Played"], ["HP", "Heavily Played"], ["DMG", "Damaged"]];
  const COND_MULT = { NM: 1, LP: 0.85, MP: 0.7, HP: 0.5, DMG: 0.3 };
  const condOf = (it) => (it.kind === "single" && !it.grade ? it.condition || "NM" : null);
  function condMult(it, ctx) {
    const k = condOf(it); if (!k) return 1;
    const m = { ...COND_MULT, ...(ctx?.conditionMultipliers || {}) }[k];
    return typeof m === "number" && m >= 0 ? m : 1;
  }
  function itemValue(it, ctx) {
    const c = catItem(it);
    const raw = c ? (it.sub && c.prices[it.sub] != null ? c.prices[it.sub] : c.best) : null;
    let unit = raw, how = "market";
    const cond = condOf(it);
    if (cond && cond !== "NM" && raw != null) { const m = condMult(it, ctx); unit = raw * m; how = `${cond} · ${Math.round(m * 100)}% of NM ${fmt$(raw)}`; }
    if (it.grade) {
      const psa = ctx.psa10?.[it.id]?.price;
      const g = gradedSales(it);
      if (it.gradedValue != null) { unit = it.gradedValue; how = "your value"; }
      else if (g) { unit = g.price; how = `${it.grade} · median of ${g.n} eBay sale${g.n === 1 ? "" : "s"}${g.window > 90 ? " (older)" : ""}, latest ${g.latest}`; }
      else if (/^PSA 10$/i.test(it.grade) && psa) { unit = psa; how = "PSA 10 price"; }
      else how = gradedNote(it);
    }
    return { unit, total: unit != null ? unit * it.qty : null, raw, how, c };
  }
  // Recent eBay sales of a graded copy, from graded_prices.json (scripts/collection_graded.py, daily).
  function gradedSales(it) {
    const c = S.graded?.cards?.[`${it.id}|${it.sub || ""}`];
    const g = c?.grades?.[String(it.grade || "").trim()];
    return g && g.price ? g : null;
  }
  function gradedNote(it) {
    const k = `${it.id}|${it.sub || ""}`;
    if (/^other/i.test(it.grade || "")) return "raw price (add a graded value)";
    if (S.graded?.cards?.[k]?.noSales?.includes(String(it.grade).trim())) return `raw price — no ${it.grade} sales in 200 days`;
    if (S.graded?.unmatched?.[k]) return "raw price — couldn't find this card's sales";
    return "raw price — graded sales update daily";
  }
  function costBasis(it) {
    if (it.cost != null) return { known: true, total: it.cost * it.qty };
    if (it.kind === "single") return { known: true, total: 0, pulled: true };
    return { known: false, total: null };
  }

  function totals(items, ctx) {
    let value = 0, cost = 0, valueKnown = 0, missing = 0, sealedNoCost = 0, sealedPaid = 0, sealedValue = 0;
    for (const it of items) {
      const v = itemValue(it, ctx), cb = costBasis(it);
      if (v.total == null) { missing++; continue; }
      value += v.total;
      if (cb.known) { cost += cb.total; valueKnown += v.total; }
      if (it.kind === "sealed") { if (cb.known) { sealedPaid += cb.total; sealedValue += v.total; } else sealedNoCost++; }
    }
    return { value, cost, profit: valueKnown - cost, valueKnown, missing, sealedNoCost, sealedPaid, sealedValue };
  }

  /** Daily value of the current collection: private history + public history, flat-filled at the edges. */
  function valueSeries(items, ctx, sinceAdded) {
    const perItem = items.map((it) => {
      const key = `${it.id}|${it.sub || ""}`;
      const priv = S.history?.series?.[key] || S.history?.series?.[`${it.id}|`] || [];
      const pub = ctx.publicSeries(it.id) || [];
      const m = new Map(pub.map(([d, v]) => [d, v])); for (const [d, v] of priv) m.set(d, v);
      const pts = [...m.entries()].sort((a, b) => a[0] - b[0]);
      return { it, pts, from: sinceAdded && it.added ? E.dateToDay(it.added) : -Infinity };
    }).filter((x) => x.pts.length && !x.it.grade);
    if (!perItem.length) return [];
    const last = Math.max(...perItem.map((x) => x.pts[x.pts.length - 1][0]));
    const first = Math.max(Math.min(...perItem.map((x) => Math.max(x.pts[0][0], x.from))), last - 730);
    const out = [];
    const idx = perItem.map(() => 0);
    for (let d = first; d <= last; d++) {
      let sum = 0;
      perItem.forEach((x, i) => {
        if (d < x.from) return;
        while (idx[i] + 1 < x.pts.length && x.pts[idx[i] + 1][0] <= d) idx[i]++;
        sum += x.pts[idx[i]][1] * x.it.qty * condMult(x.it, ctx); // before its first price, its first known price
      });
      out.push([E.dayToDate(d).getTime(), Math.round(sum * 100) / 100]);
    }
    return out;
  }

  /* ---------------------------------------------------------------- scan --- */
  // Reads a card photo on the device (Tesseract OCR; the photo is never uploaded) in passes:
  //  1. the whole photo, to find where the card's text is;
  //  2. the name strip (top of the card) and 3. the collector-number strip (bottom), each cropped from the
  //     full-resolution photo and enlarged, because the number is tiny and shrinking the photo blurs it away.
  // Then OCR slips are corrected (O→0 and I/l→1 inside numbers, a missing slash), the name is matched to
  // catalog names with a typo allowance, and candidates are ranked. `best` is set only when one card
  // clearly matches both the name and the full number (or a promo code), so the app can go straight to adding it.
  let workerP = null;
  function loadTesseract() {
    if (global.Tesseract) return Promise.resolve(global.Tesseract);
    return new Promise((res, rej) => { const s = document.createElement("script"); s.src = TESSERACT; s.onload = () => res(global.Tesseract); s.onerror = () => rej(new Error("Couldn't load the text reader")); document.head.appendChild(s); });
  }
  function getWorker() {
    if (!workerP) workerP = loadTesseract().then((T) => T.createWorker("eng")).catch((e) => { workerP = null; throw e; });
    return workerP;
  }
  async function loadBitmap(file) {
    try { return await createImageBitmap(file, { imageOrientation: "from-image" }); } catch { return createImageBitmap(file); }
  }
  /** Crop (x, y, w, h of the source) into a grayscale, contrast-stretched canvas `outW` wide; dark strips are inverted. */
  function prep(src, x, y, w, h, outW, invertDark) {
    const sc = outW / w;
    const cv = document.createElement("canvas"); cv.width = Math.max(1, Math.round(w * sc)); cv.height = Math.max(1, Math.round(h * sc));
    const g = cv.getContext("2d", { willReadFrequently: true }); g.imageSmoothingQuality = "high";
    g.drawImage(src, x, y, w, h, 0, 0, cv.width, cv.height);
    const d = g.getImageData(0, 0, cv.width, cv.height), a = d.data;
    let lo = 255, hi = 0, sum = 0; const lum = new Uint8ClampedArray(a.length / 4);
    for (let i = 0, j = 0; i < a.length; i += 4, j++) { const v = 0.299 * a[i] + 0.587 * a[i + 1] + 0.114 * a[i + 2]; lum[j] = v; sum += v; }
    const hist = new Uint32Array(256); for (const v of lum) hist[v]++;
    let acc = 0; const n = lum.length; for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc > n * 0.02) { lo = v; break; } }
    acc = 0; for (let v = 255; v >= 0; v--) { acc += hist[v]; if (acc > n * 0.02) { hi = v; break; } }
    const inv = invertDark && sum / n < 110, span = Math.max(20, hi - lo);
    for (let i = 0, j = 0; i < a.length; i += 4, j++) { let v = ((lum[j] - lo) / span) * 255; if (inv) v = 255 - v; a[i] = a[i + 1] = a[i + 2] = v; }
    g.putImageData(d, 0, 0);
    return cv;
  }
  const OUT = { text: true, blocks: true, hocr: false, tsv: false };
  function wordsOf(data) {
    const out = [];
    for (const b of data.blocks || []) for (const p of b.paragraphs || []) for (const l of p.lines || []) for (const w of l.words || []) out.push(w);
    return out;
  }
  async function ocr(worker, cv, psm) {
    await worker.setParameters({ tessedit_pageseg_mode: String(psm) });
    const { data } = await worker.recognize(cv, {}, OUT);
    return data;
  }
  /** Where the card is. Card text spans about 85% of a card's width and the name line sits about 4.5% from
   *  the top; cards are 63 x 88 mm. So the confident words give the card's outline even when the tiny
   *  number line at the bottom wasn't readable in the first pass. Null if too little was read. */
  function cardBox(words, W, H) {
    const ok = words.filter((w) => w.confidence >= 55 && /[a-z0-9]{2}/i.test(w.text || "")).map((w) => w.bbox);
    if (ok.length < 4) return null;
    const q = (arr, f) => { const s = [...arr].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.max(0, Math.floor(f * s.length)))]; };
    const x0 = q(ok.map((b) => b.x0), 0.03), x1 = q(ok.map((b) => b.x1), 0.97), y0 = q(ok.map((b) => b.y0), 0.02), y1 = q(ok.map((b) => b.y1), 0.98);
    if (x1 - x0 < W * 0.15) return null;
    const cw = (x1 - x0) / 0.85, ch = cw * 88 / 63;
    const cx = x0 - 0.075 * cw, cy = Math.min(y0 - 0.045 * ch, y1 - 0.8 * ch);
    return { x: Math.max(0, cx), y: cy, w: Math.min(W, cx + cw) - Math.max(0, cx), h: ch, W, H };
  }
  // Collector numbers. Inside the number part, OCR's O/o → 0 and I/l → 1.
  const fixDigits = (t) => t.replace(/[Oo]/g, "0").replace(/[Iil]/g, "1");
  function findNumbers(text) {
    const out = [];
    const t = text.replace(/[|\\]/g, "/");
    for (const m of t.matchAll(/\b([A-Za-z]{0,4}?)([0-9OoIil]{1,3})([a-z]?)\s*\/\s*([A-Za-z]{0,4}?)([0-9OoIil]{1,3}|[A-Z]{1,4}-P)\b/g)) {
      const a = fixDigits(m[2]), b = /-P$/.test(m[5]) ? m[5] : fixDigits(m[5]);
      if (!/\d/.test(m[2]) && !/\d/.test(m[5])) continue; // "OO/OI" is noise, not a number
      let pa = m[1].toUpperCase(); const pb = m[4].toUpperCase();
      // Gallery numbers share a prefix (TG06/TG30): repair a clipped or missing one ("G06/TG30", "06/TG30").
      if (pb && pa !== pb && (pa === "" || pb.endsWith(pa))) pa = pb;
      out.push(`${pa}${a}/${pb}${b}`);
    }
    for (const m of t.matchAll(/\b(SWSH|SM|XY|BW|DP|HGSS|SVP|SV|MEP|TG|GG)\s?([0-9OoIil]{2,3})\b/gi)) out.push(`${m[1]}${fixDigits(m[2])}`.toUpperCase());
    return [...new Set(out)];
  }
  // Name words: tolerate a typo (Charizord) against the first word of catalog card names.
  function lev(a, b, max) {
    if (Math.abs(a.length - b.length) > max) return max + 1;
    let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      const cur = [i]; let rowMin = i;
      for (let j = 1; j <= b.length; j++) { cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); rowMin = Math.min(rowMin, cur[j]); }
      if (rowMin > max) return max + 1; prev = cur;
    }
    return prev[b.length];
  }
  let startsCache = null;
  function nameStarts() {
    if (startsCache && startsCache.n === (S.catalog.en?.items.length || 0) + (S.catalog.ja?.items.length || 0)) return startsCache.set;
    const set = new Set();
    for (const l of ["en", "ja"]) for (const it of S.catalog[l]?.items || []) if (it.kind === "s") { const w = it.name.toLowerCase().split(/[\s-]/)[0]; if (w.length >= 3) set.add(w); }
    startsCache = { n: (S.catalog.en?.items.length || 0) + (S.catalog.ja?.items.length || 0), set };
    return set;
  }
  const NOT_NAMES = new Set(["pokémon", "pokemon", "basic", "stage", "evolves", "weakness", "resistance", "retreat", "trainer", "energy", "illus", "nintendo", "creatures", "damage", "attack", "ability", "rule", "prize", "cards", "card", "from", "your", "this", "each", "more", "does", "opponent"]);
  function nameWordsFrom(text, starts, minLen) {
    const toks = text.toLowerCase().replace(/evolves from\s+\S+/g, " ").split(/[^a-zé'-]+/).filter((w) => w.length >= minLen && !NOT_NAMES.has(w));
    const out = [];
    for (const w of toks) {
      if (starts.has(w)) { out.push(w); continue; }
      const max = w.length >= 8 ? 2 : w.length >= 5 ? 1 : 0; if (!max) continue;
      let hit = null; for (const s of starts) if (Math.abs(s.length - w.length) <= max && lev(w, s, max) <= max) { hit = s; break; }
      if (hit && !NOT_NAMES.has(hit)) out.push(hit);
    }
    return [...new Set(out)];
  }
  /** Set codes printed on Scarlet & Violet-era and newer cards ("PAL EN", "MEW EN"), as known to the catalog. */
  let codeCache = null;
  function setCodesIn(text) {
    if (!codeCache || codeCache.n !== S.catalog.en?.groups.size) {
      const set = new Set();
      for (const g of S.catalog.en?.groups.values() || []) {
        const a = String(g.abbr || "").split(":")[0].toUpperCase();
        if (/^[A-Z0-9]{3}$/.test(a) && (g.release || "") >= "2023-03-01" && /[A-Z]/.test(a)) set.add(a);
      }
      codeCache = { n: S.catalog.en?.groups.size, set };
    }
    const out = [];
    for (const m of text.toUpperCase().matchAll(/\b([A-Z0-9]{3})\s*(?:EN|ENG)?\b/g)) {
      const raw = m[1], fixed = raw.replace(/0(?=[A-Z])|(?<=[A-Z])0/g, "O"); // "M3W" stays out; "0BF" → "OBF"
      for (const c of [raw, fixed]) if (codeCache.set.has(c) && !out.includes(c)) out.push(c);
    }
    return out;
  }
  const numMatches = (n, k) => { const q = numKey(n); return !!(q && k && q.n === k.n && (q.pre === k.pre || !q.pre) && (!q.d || (q.d === k.d && (!q.dpre || q.dpre === k.dpre)))); };

  /** Read a card photo: name and collector number → ranked catalog candidates, and `best` when sure. */
  async function scan(file, onStatus) {
    onStatus("Loading the text reader (first time takes a moment)…");
    const [worker, bmp] = await Promise.all([getWorker(), loadBitmap(file)]);
    onStatus("Finding the card…");
    // Work on at most 3000 px (phone browsers cap canvas size); the strips are cut from this.
    const ws = Math.min(1, 3000 / Math.max(bmp.width, bmp.height));
    let src = document.createElement("canvas"); src.width = Math.round(bmp.width * ws); src.height = Math.round(bmp.height * ws);
    src.getContext("2d").drawImage(bmp, 0, 0, src.width, src.height);
    let W = src.width, H = src.height;
    const fs = Math.min(1, 1800 / Math.max(W, H));
    let full = await ocr(worker, prep(src, 0, 0, W, H, Math.round(W * fs), false), 11);
    // Tilt: pair each confident word with its nearest same-size neighbour to the right on the same row and
    // take the median slope between their centres (image y runs down: positive = turned clockwise).
    const ws1 = wordsOf(full).filter((w) => w.confidence >= 55 && (w.text || "").replace(/[^a-z0-9]/gi, "").length >= 2)
      .map((w) => ({ cx: (w.bbox.x0 + w.bbox.x1) / 2, cy: (w.bbox.y0 + w.bbox.y1) / 2, x0: w.bbox.x0, x1: w.bbox.x1, h: w.bbox.y1 - w.bbox.y0 }));
    const slopes = [];
    for (const a of ws1) {
      let best = null;
      for (const b of ws1) {
        if (b === a || b.x0 <= a.x1 || b.x0 - a.x1 > 5 * a.h || Math.abs(b.cy - a.cy) > a.h || b.h < a.h * 0.6 || b.h > a.h * 1.6) continue;
        if (!best || b.x0 < best.x0) best = b;
      }
      if (best && best.cx - a.cx > 2 * a.h) slopes.push((best.cy - a.cy) / (best.cx - a.cx));
    }
    const tilt = slopes.length >= 3 ? Math.atan(slopes.sort((x, y) => x - y)[slopes.length >> 1]) : 0;
    if (Math.abs(tilt) > 0.006 && Math.abs(tilt) < 0.35) {
      const r = document.createElement("canvas"); r.width = W; r.height = H; const g = r.getContext("2d");
      g.fillStyle = "#808080"; g.fillRect(0, 0, W, H); g.translate(W / 2, H / 2); g.rotate(-tilt); g.drawImage(src, -W / 2, -H / 2);
      src = r;
      full = await ocr(worker, prep(src, 0, 0, W, H, Math.round(W * fs), false), 11);
    }
    const bmp2 = src;
    const words = wordsOf(full).map((w) => ({ ...w, bbox: { x0: w.bbox.x0 / fs, x1: w.bbox.x1 / fs, y0: w.bbox.y0 / fs, y1: w.bbox.y1 / fs } }));
    const box = cardBox(words, W, H) || { x: W * 0.06, y: H * 0.5 - W * 0.88 * 0.7, w: W * 0.88, h: W * 0.88 * 88 / 63 };
    onStatus("Reading the name and number…");
    // A strip of the card from `top` to `bottom` (fractions of its height; may run past the edge, clamped to the photo).
    const strip = (top, bottom, wide, left = 0, right = 1) => {
      const y0 = Math.max(0, box.y + box.h * top), y1 = Math.min(H, box.y + box.h * bottom);
      const x0 = box.x + box.w * left, x1 = box.x + box.w * right;
      return y1 - y0 < 8 ? null : prep(bmp2, x0, y0, x1 - x0, y1 - y0, wide, true);
    };
    const read = async (cv, psm) => (cv ? (await ocr(worker, cv, psm)).text || "" : "");
    const nameText = await read(strip(-0.01, 0.13, 1500), 6);
    let numText = await read(strip(0.885, 0.995, 2200), 11);
    const hasFull = (ns) => ns.some((n) => n.includes("/") || /^[A-Z]{2,4}\d/.test(n));
    let nums = findNumbers(`${numText}\n${full.text || ""}`);
    // Not found: the corners on their own, enlarged (the number sits bottom-left on newer cards, bottom-right on older).
    for (const [t, b, l, r] of [[0.9, 0.995, 0, 0.55], [0.9, 0.995, 0.45, 1], [0.82, 1.04, 0, 1]]) {
      if (hasFull(nums)) break;
      onStatus("Looking closer at the card number…");
      numText += "\n" + await read(strip(t, b, 2400, l, r), 11);
      nums = findNumbers(`${numText}\n${full.text || ""}`);
    }
    // "199 165" with the slash lost, only from the number strip
    if (!nums.length) for (const m of numText.matchAll(/\b(\d{1,3})\s+(\d{2,3})\b/g)) nums.push(`${m[1]}/${m[2]}`);
    const starts = nameStarts();
    // The name comes from the card's top line; other words on the card (attack names, "Evolves from") only if that fails.
    const topWords = nameWordsFrom(nameText, starts, 3);
    const nameWords = (topWords.length ? topWords : nameWordsFrom(full.text || "", starts, 4)).slice(0, 3);
    // Set code printed beside the number (Scarlet & Violet on: "MEW EN 199/165"); TCGplayer uses the same codes.
    const codes = setCodesIn(numText); // the number line only: "MEW" is also a Pokémon's name
    const codeOf = (it) => (S.catalog[it.lang]?.groups.get(it.gid)?.abbr || "").split(":")[0].toUpperCase();
    // Rank: name + full number is strongest; the name from the card's top line counts more than any word on it;
    // a matching set code adds a lot and settles cards that share a name and number.
    const seen = new Map();
    const add = (list, bonus) => list.forEach((it, i) => seen.set(it, (seen.get(it) || 0) + bonus - i * 0.5));
    for (const n of nums) {
      const byNum = search(n, { kind: "single", limit: 60 });
      add(byNum, 40);
      if (codes.length) add(byNum.filter((it) => codes.includes(codeOf(it))), 100);
      for (const w of nameWords) add(search(`${w} ${n}`, { kind: "single", limit: 15 }), topWords.includes(w) ? 90 : 60);
      const first = n.split("/")[0]; for (const w of nameWords) add(search(`${w} ${first}`, { kind: "single", limit: 15 }), 25);
    }
    for (const w of nameWords) add(search(w, { kind: "single", limit: 20 }), topWords.includes(w) ? 8 : 3);
    // Number unreadable but the set code read: that Pokémon's cards from that set.
    if (codes.length) for (const w of nameWords) add(search(w, { kind: "single", limit: 400 }).filter((it) => codes.includes(codeOf(it))), topWords.includes(w) ? 45 : 20);
    if (codes.length) for (const it of seen.keys()) if (codes.includes(codeOf(it))) seen.set(it, seen.get(it) + 30);
    const ranked = [...seen.entries()].sort((a, b) => b[1] - a[1]);
    const results = ranked.slice(0, 24).map((x) => x[0]);
    // Sure only when one card fits: name + full number (or promo code), narrowed by the set code when there is one;
    // or set code + full number alone (unique within a set) when the name couldn't be read.
    const fullNum = (it) => nums.some((n) => (n.includes("/") || /^[A-Z]{2,4}\d/.test(n)) && numMatches(n, it.numKey));
    const named = (it) => nameWords.some((w) => it.name.toLowerCase().startsWith(w) || it.name.toLowerCase().includes(" " + w));
    let sure = results.filter((it) => named(it) && fullNum(it));
    if (sure.length > 1 && codes.length) sure = sure.filter((it) => codes.includes(codeOf(it)));
    if (!sure.length && codes.length) sure = results.filter((it) => fullNum(it) && codes.includes(codeOf(it)));
    const best = sure.length === 1 ? sure[0] : null;
    if (best) results.splice(0, results.length, best, ...results.filter((x) => x !== best));
    return { results, best, text: [nameText, numText, full.text].join("\n"), nums, nameWords, codes, query: [nameWords[0], codes[0], nums[0]].filter(Boolean).join(" ") };
  }

  /* ----------------------------------------------------------- live scan --- */
  // Auto-detect (like DeckTradr): the camera runs live inside the sheet and a card-shaped frame is drawn over it.
  // About 8 times a second the frame's area is shrunk to a small grayscale image and checked for:
  //  - something there: enough contrast (a bare table or a blank wall has little);
  //  - held still: the small image barely changes from the last one;
  //  - in focus: edge strength (mean |Laplacian|) near the best seen while it's been still, so autofocus has settled.
  // Still + sharp for STEADY_MS → the full-resolution frame (the card area plus a margin) is cut out and read
  // with scan() above. While it's reading, checks pause. If the read isn't sure, it retries after a short wait;
  // after a couple of tries it holds off until the view changes (a new card, a new angle) or LOCK_MS passes.
  // "Changes" means movement, or a view that differs from a snapshot of the one last read — so a card swapped
  // in while the previous one was being read still gets picked up. `requireMotion` (after "Add & scan next")
  // starts held off against the card just added, so it isn't read again but the next card is, even if it's
  // already in place when the camera comes back.
  const LIVE = { tickMs: 120, smallW: 120, stillDiff: 6, moveDiff: 14, newView: 10, steadyMs: 550, minStd: 22, minEdge: 5, retryMs: 900, triesPerView: 2, lockMs: 8000 };
  let lastSig = null; // snapshot of the last view read (kept across camera restarts)
  const liveScanSupported = () => !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && global.isSecureContext !== false);

  /** Start the live scanner. handlers: onStatus(text, state), onFrame(blob, manual) → Promise<"done"|"unsure">.
   *  state is one of "search" | "steady" | "reading". Returns { stop, snap, torch } once the camera is running. */
  async function startLive(video, guide, { onStatus, onFrame, requireMotion = false }) {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: false,
      video: { facingMode: { ideal: "environment" }, width: { ideal: 3840 }, height: { ideal: 2160 } } });
    const track = stream.getVideoTracks()[0];
    try { await track.applyConstraints({ advanced: [{ focusMode: "continuous" }] }); } catch { /* not supported: fine */ }
    video.srcObject = stream; video.muted = true; video.setAttribute("playsinline", "");
    await video.play().catch(() => {});
    getWorker().catch(() => {}); // warm up the text reader while the card is being lined up

    let stopped = false, busy = false, timer = null, prev = null, stillSince = 0, bestEdge = 0;
    let lock = requireMotion && lastSig ? { sig: lastSig, until: 0 } : null, tries = 0, retryAt = 0, cur = null;
    const small = document.createElement("canvas"), sg = small.getContext("2d", { willReadFrequently: true });
    const stop = () => { stopped = true; clearTimeout(timer); stream.getTracks().forEach((t) => t.stop()); video.srcObject = null; };

    /** The guide frame's area in video pixels (the video is shown with object-fit: cover). */
    function guideRect(margin) {
      const vw = video.videoWidth, vh = video.videoHeight; if (!vw || !vh) return null;
      const vr = video.getBoundingClientRect(), gr = guide.getBoundingClientRect();
      const sc = Math.max(vr.width / vw, vr.height / vh), ox = (vr.width - vw * sc) / 2, oy = (vr.height - vh * sc) / 2;
      let x = (gr.left - vr.left - ox) / sc, y = (gr.top - vr.top - oy) / sc, w = gr.width / sc, h = gr.height / sc;
      x -= w * margin; y -= h * margin; w *= 1 + 2 * margin; h *= 1 + 2 * margin;
      const x0 = Math.max(0, x), y0 = Math.max(0, y), x1 = Math.min(vw, x + w), y1 = Math.min(vh, y + h);
      return x1 - x0 < 16 || y1 - y0 < 16 ? null : { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
    }
    function measure() {
      const r = guideRect(0); if (!r) return null;
      const w = LIVE.smallW, h = Math.round(w * r.h / r.w);
      if (small.width !== w || small.height !== h) { small.width = w; small.height = h; prev = null; }
      sg.drawImage(video, r.x, r.y, r.w, r.h, 0, 0, w, h);
      const a = sg.getImageData(0, 0, w, h).data, n = w * h, lum = new Float32Array(n);
      let sum = 0; for (let i = 0, j = 0; j < n; i += 4, j++) { lum[j] = 0.299 * a[i] + 0.587 * a[i + 1] + 0.114 * a[i + 2]; sum += lum[j]; }
      const mean = sum / n; let v = 0, diff = 0, edge = 0, ec = 0;
      for (let j = 0; j < n; j++) { const d = lum[j] - mean; v += d * d; if (prev) diff += Math.abs(lum[j] - prev[j]); }
      for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
        const j = y * w + x; edge += Math.abs(4 * lum[j] - lum[j - 1] - lum[j + 1] - lum[j - w] - lum[j + w]); ec++;
      }
      const out = { std: Math.sqrt(v / n), diff: prev ? diff / n : 99, edge: edge / Math.max(1, ec), lum, w, h };
      prev = lum; return out;
    }
    async function capture(manual) {
      const r = guideRect(0.1); if (!r) return;
      busy = true; tries++;
      const sig = cur ? { w: cur.w, h: cur.h, lum: cur.lum } : null; lastSig = sig;
      try { navigator.vibrate?.(25); } catch { /* ignore */ }
      onStatus("Reading the card…", "reading");
      const cv = document.createElement("canvas"); cv.width = Math.round(r.w); cv.height = Math.round(r.h);
      cv.getContext("2d").drawImage(video, r.x, r.y, r.w, r.h, 0, 0, cv.width, cv.height);
      const blob = await new Promise((res) => cv.toBlob(res, "image/jpeg", 0.92));
      let res = "unsure";
      try { res = await onFrame(blob, manual); } catch { res = "unsure"; }
      if (res === "done") { stop(); return; }
      busy = false; retryAt = Date.now() + LIVE.retryMs; stillSince = 0; bestEdge = 0;
      // Same view read twice without a sure match: hold off until it changes.
      if (tries >= LIVE.triesPerView && sig) { lock = { sig, until: Date.now() + LIVE.lockMs }; tries = 0; }
    }
    const viewDiff = (m, sig) => {
      if (!sig || sig.w !== m.w || sig.h !== m.h) return 99;
      let d = 0; for (let j = 0; j < m.lum.length; j++) d += Math.abs(m.lum[j] - sig.lum[j]);
      return d / m.lum.length;
    };
    function tick() {
      if (stopped) return;
      if (!video.isConnected) { stop(); return; } // the sheet moved on or closed
      timer = setTimeout(tick, LIVE.tickMs);
      if (busy || document.hidden || video.readyState < 2) return;
      const m = measure(); if (!m) return;
      cur = m; const now = Date.now();
      if (m.diff > LIVE.moveDiff) tries = 0;
      if (lock) {
        const still = m.diff <= LIVE.stillDiff, changed = still && viewDiff(m, lock.sig) > LIVE.newView;
        // After an unsure read: any movement, a new view or time unlocks. After adding a card: only taking it
        // away (empty frame) or a different card held still — a bump of the card just added doesn't.
        if (lock.until ? (m.diff > LIVE.moveDiff || changed || now > lock.until) : (m.std < LIVE.minStd || changed)) { lock = null; tries = 0; }
      }
      if (m.diff > LIVE.stillDiff || m.std < LIVE.minStd) { stillSince = 0; bestEdge = 0; }
      else if (!stillSince) stillSince = now;
      bestEdge = Math.max(bestEdge, m.edge);
      if (m.std < LIVE.minStd) { onStatus("Hold a card inside the frame", "search"); return; }
      if (lock) { onStatus(lock.until ? "Not sure of that one — move it a little, flatten it or tilt away from glare" : "Swap in the next card", "search"); return; }
      if (!stillSince) { onStatus("Hold it still…", "search"); return; }
      const sharp = m.edge >= LIVE.minEdge && m.edge >= bestEdge * 0.85;
      if (now - stillSince < LIVE.steadyMs || !sharp || now < retryAt) { onStatus(sharp ? "Hold it still…" : "Focusing…", "steady"); return; }
      capture(false);
    }
    tick();
    const caps = track.getCapabilities ? track.getCapabilities() : {};
    let torchOn = false;
    return {
      stop,
      snap: () => { if (!busy && !stopped) capture(true); },
      torch: caps.torch ? async () => { torchOn = !torchOn; try { await track.applyConstraints({ advanced: [{ torch: torchOn }] }); } catch { torchOn = false; } return torchOn; } : null,
    };
  }

  global.Collection = { liveScanSupported, startLive, conf, setConf: (c) => ls.set(LSK.conf, c), clearConf: () => { localStorage.removeItem(LSK.conf); localStorage.removeItem(LSK.cache); S.col = null; S.sha = null; },
    S, DEFAULT_REPO, IMG, CONDITIONS, gradedSales, condOf, condMult, loadCollection, mutate, loadCatalog, search, itemValue, costBasis, totals, valueSeries, scan, uid, today, numKey, catItem, readFile };
})(window);
