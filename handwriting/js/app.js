/* app.js — interface : état, liaison des réglages, aperçu temps réel, génération et téléchargements. */
(function () {
  'use strict';
  const HW = window.HW;
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

  const SAMPLE = `La Révolution industrielle

La Révolution industrielle débute en Angleterre vers 1760. Elle transforme profondément l’économie, la société et les paysages : usines, chemins de fer et villes tentaculaires apparaissent en moins d’un siècle.

1. Les causes
- Une agriculture plus productive (« révolution agricole »)
- Des capitaux disponibles et du charbon en abondance
- Une population en forte croissance

2. Les conséquences
Le monde du travail change durablement : l’ouvrier quitte l’atelier pour l’usine, où les journées de douze heures sont fréquentes. Quelle place reste-t-il alors à la vie de famille ?

En conclusion, ce mouvement d’abord britannique gagne l’Europe au XIXe siècle. Il pose les bases de notre société moderne !`;

  const DEFAULTS = {
    text: SAMPLE, paper: 'seyes', style: 'semi', ink: 'bleu',
    size: 100, slant: 0, wordSpacing: 100, density: 100, irregularity: 100, penWidth: 100, pressure: 100,
    pages: 'auto', paragraphMode: 'both', keepBreaks: true, detectTitles: true, markdown: false,
    underlineTitles: true, titleCenter: false, pageNumbers: false,
    mode: 'scan', lid: 'white', showThrough: 40, realism: 70, desk: 'wood', age: 0, manip: 30,
    quality: '200', seed: 'manuscrit-1', v: 3,
    header: { nom: '', prenom: '', numero: '', date: '', epreuve: '' },
  };
  const LS_KEY = 'manuscrit.state.v1';

  function loadState() {
    const st = JSON.parse(JSON.stringify(DEFAULTS));
    try {
      const raw = localStorage.getItem(LS_KEY);
      if (raw) {
        const o = JSON.parse(raw);
        // Migration : un état enregistré par une version antérieure ne doit pas écraser les nouveaux réglages par défaut
        // du rendu (scan par défaut depuis la v3) ; le texte, le papier, le style, etc. sont conservés.
        if (o.v !== DEFAULTS.v) { delete o.mode; delete o.lid; delete o.realism; delete o.desk; delete o.manip; }
        for (const k of Object.keys(DEFAULTS)) {
          if (!(k in o)) continue;
          if (k === 'header') Object.assign(st.header, o.header);
          else if (typeof o[k] === typeof DEFAULTS[k]) st[k] = o[k];
        }
        if (!HW.papers.PAPERS[st.paper]) st.paper = DEFAULTS.paper;
        if (!HW.styles.STYLES.some((s) => s.id === st.style)) st.style = DEFAULTS.style;
      }
    } catch (e) { /* stockage indisponible : on continue sans */ }
    return st;
  }
  let saveTm = null;
  function saveState() {
    clearTimeout(saveTm);
    saveTm = setTimeout(() => { try { localStorage.setItem(LS_KEY, JSON.stringify(state)); } catch (e) { /* ignoré */ } }, 300);
  }

  let state = loadState();
  const wordCache = new Map();
  let doc = null, curPage = 0, gen = null;

  // ---------------------------------------------------------------- configuration moteur
  function styleUser() {
    return { size: state.size / 100, slantOffset: state.slant, wordSpacing: state.wordSpacing / 100, density: state.density / 100, irregularity: state.irregularity / 100, pressure: state.pressure / 100, penWidth: state.penWidth / 100 };
  }
  function buildDoc() {
    const S = HW.styles.resolve(state.style, styleUser());
    return HW.layout.buildDocument(state.text, {
      paper: HW.papers.PAPERS[state.paper], S, seed: state.seed || 'seed',
      paragraphMode: state.paragraphMode, keepBreaks: state.keepBreaks, markdown: state.markdown, detectTitles: state.detectTitles,
      underlineTitles: state.underlineTitles, titleAlign: state.titleCenter ? 'center' : 'left',
      pages: state.pages === 'auto' ? 'auto' : parseInt(state.pages, 10), pageNumbers: state.pageNumbers, header: state.header, cache: wordCache,
    });
  }
  function renderOpts(k) {
    return { pxPerMm: k, inkColor: state.ink, seed: state.seed || 'seed', age: state.age / 100, mode: state.mode, strength: state.realism / 100, desk: state.desk, lid: state.lid, showThrough: state.showThrough / 100, manip: state.manip / 100 };
  }
  const signature = () => JSON.stringify(state);

  // ---------------------------------------------------------------- liaison des contrôles
  function applyStateToControls() {
    $('#text').value = state.text;
    $$('[data-k]').forEach((el) => {
      const k = el.dataset.k, v = state[k];
      if (el.type === 'checkbox') el.checked = !!v; else el.value = v;
    });
    $$('output[data-o]').forEach((o) => { o.textContent = state[o.dataset.o] + (o.dataset.u || ''); });
    $$('[data-h]').forEach((el) => { el.value = state.header[el.dataset.h] || ''; });
    $$('.paper-tile').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.paper === state.paper)));
    $$('.style-card').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.style === state.style)));
    $$('.ink').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.ink === state.ink)));
    $$('#modeSeg button').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.mode === state.mode)));
    $('#examFields').hidden = state.paper !== 'exam';
    $('#fDesk').hidden = state.mode !== 'photo';
    $('#fLid').hidden = $('#fShow').hidden = state.mode !== 'scan';
  }

  function onChange(opts) {
    saveState();
    markStale();
    if (opts && opts.thumbs) drawThumbs();
    schedulePreview(opts && opts.delay != null ? opts.delay : 140);
  }

  function bindControls() {
    $$('[data-k]').forEach((el) => {
      const k = el.dataset.k;
      el.addEventListener('input', () => {
        if (el.type === 'checkbox') state[k] = el.checked;
        else if (el.type === 'range') { state[k] = parseFloat(el.value); const o = $(`output[data-o="${k}"]`); if (o) o.textContent = state[k] + (o.dataset.u || ''); }
        else state[k] = el.value;
        onChange({ thumbs: ['slant', 'wordSpacing', 'irregularity', 'pressure', 'penWidth', 'seed'].includes(k) });
      });
    });
    $('#text').addEventListener('input', (e) => { state.text = e.target.value; updateCount(); onChange({ delay: 320 }); });
    $$('[data-h]').forEach((el) => el.addEventListener('input', () => { state.header[el.dataset.h] = el.value; onChange({ delay: 300 }); }));
    $$('.paper-tile').forEach((b) => b.addEventListener('click', () => { state.paper = b.dataset.paper; applyStateToControls(); onChange(); }));
    $$('.ink').forEach((b) => b.addEventListener('click', () => { state.ink = b.dataset.ink; applyStateToControls(); onChange({ thumbs: true }); }));
    $$('#modeSeg button').forEach((b) => b.addEventListener('click', () => { state.mode = b.dataset.mode; applyStateToControls(); onChange(); }));
    $('#btnSeed').addEventListener('click', () => { state.seed = Math.random().toString(36).slice(2, 8); $('#seed').value = state.seed; onChange({ thumbs: true }); });
    $('#btnSample').addEventListener('click', () => { state.text = SAMPLE; $('#text').value = SAMPLE; updateCount(); onChange(); });
    $('#btnClear').addEventListener('click', () => { state.text = ''; $('#text').value = ''; updateCount(); onChange(); $('#text').focus(); });
    $('#fileInput').addEventListener('change', (e) => { const f = e.target.files[0]; if (f) readFile(f); e.target.value = ''; });
    const ta = $('#text');
    ta.addEventListener('dragover', (e) => e.preventDefault());
    ta.addEventListener('drop', (e) => { const f = e.dataTransfer && e.dataTransfer.files[0]; if (f) { e.preventDefault(); readFile(f); } });
    $('#prevPage').addEventListener('click', () => goPage(curPage - 1));
    $('#nextPage').addEventListener('click', () => goPage(curPage + 1));
    $('#hdPreview').addEventListener('change', () => { $('#stage').classList.toggle('zoom', $('#hdPreview').checked); schedulePreview(0); });
    document.addEventListener('keydown', (e) => {
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName)) return;
      if (e.key === 'ArrowLeft') goPage(curPage - 1); else if (e.key === 'ArrowRight') goPage(curPage + 1);
    });
    $('#btnGen').addEventListener('click', generate);
    $('#btnPdf').addEventListener('click', downloadPdf);
    $('#btnPng').addEventListener('click', downloadPng);
    $('#btnZip').addEventListener('click', downloadZip);
  }

  function readFile(f) {
    const r = new FileReader();
    r.onload = () => { state.text = String(r.result); $('#text').value = state.text; updateCount(); onChange(); };
    r.readAsText(f, 'utf-8');
  }

  function updateCount() {
    const t = state.text.trim();
    const w = t ? t.split(/\s+/).length : 0;
    $('#count').textContent = `${w.toLocaleString('fr-FR')} mot${w > 1 ? 's' : ''} · ${state.text.length.toLocaleString('fr-FR')} caractères`;
  }

  // ---------------------------------------------------------------- miniatures de styles
  function buildStyleCards() {
    const host = $('#styles');
    for (const st of HW.styles.STYLES) {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'style-card'; b.dataset.style = st.id;
      b.innerHTML = `<canvas width="560" height="92"></canvas><b>${st.name}</b><small>${st.sub}</small>`;
      b.addEventListener('click', () => { state.style = st.id; applyStateToControls(); onChange(); });
      host.appendChild(b);
    }
  }
  function drawThumbs() {
    $$('.style-card').forEach((b) => drawStyleSample(b.querySelector('canvas'), b.dataset.style));
  }
  function drawStyleSample(cv, styleId) {
    const S = HW.styles.resolve(styleId, Object.assign(styleUser(), { size: 1, density: 1 }));
    const Wr = HW.synth.createWriter(S, 'thumb/' + state.seed);
    const words = ['Écrit', 'à', 'la', 'main,', 'vraiment.'];
    const items = []; let x = 0, t = 0;
    words.forEach((w, i) => { const sw = HW.synth.synthWord(Wr, w, i, t); t += w.length + 1; items.push({ word: sw, x, y: 0, ang: 0, sc: 1 }); x += sw.w + S.wordGap * 1.0; });
    const total = x - S.wordGap;
    const W = cv.width, H = cv.height;
    const k = Math.min((W * 0.92) / (total * S.size), (H * 0.2) / 1.0 * 1); // px par unité
    const sc = k / 1; // 1 mm = k px ; chaque unité fait `S.size` mm
    items.forEach((it) => { it.x = it.x * S.size + (W / k) * 0.04; it.y = (H * 0.66) / k; it.sc = S.size; });
    const ink = document.createElement('canvas'); ink.width = W; ink.height = H;
    const ic = ink.getContext('2d', { willReadFrequently: true }); ic.fillStyle = '#fff'; ic.fillRect(0, 0, W, H);
    HW.ink.drawItems(ic, items, { pxPerMm: k, S, rng: HW.prng.makeRng('thumb'), noise: HW.prng.makeNoise1D('thumb'), penMm: 0.19 * S.size });   // rapport trait / hauteur de x identique à une vraie page
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    const out = ctx.createImageData(W, H), src = ic.getImageData(0, 0, W, H).data;
    const tint = (HW.ink.INKS[state.ink] || HW.ink.INKS.bleu).tint, bg = [252, 251, 247];
    for (let i = 0; i < src.length; i += 4) {
      const s = (255 - src[i]) / 255;
      out.data[i] = bg[0] * (1 - s * (1 - tint[0])); out.data[i + 1] = bg[1] * (1 - s * (1 - tint[1])); out.data[i + 2] = bg[2] * (1 - s * (1 - tint[2])); out.data[i + 3] = 255;
    }
    ctx.putImageData(out, 0, 0);
  }

  // ---------------------------------------------------------------- aperçu temps réel
  let busy = false, dirty = false, previewTm = null;
  function schedulePreview(delay) {
    clearTimeout(previewTm);
    previewTm = setTimeout(runPreview, delay == null ? 200 : delay);
  }
  function showSpinner(v) { $('#spinner').hidden = !v; }

  async function runPreview() {
    if (busy) { dirty = true; return; }
    busy = true; dirty = false;
    showSpinner(true);
    try {
      const t0 = performance.now();
      doc = buildDoc();
      updateDocInfo();
      curPage = clamp(curPage, 0, doc.pages.length - 1);
      updatePager();
      const hd = $('#hdPreview').checked;
      const showGen = gen && gen.sig === signature();
      if (showGen) await showGenerated(curPage);
      else {
        const cv = await HW.render.renderPage(doc, curPage, renderOpts(hd ? 7.874 : 4.3));
        const dst = $('#preview');
        dst.width = cv.width; dst.height = cv.height;
        dst.getContext('2d').drawImage(cv, 0, 0);
        $('#stageStatus').textContent = `Aperçu · ${Math.round(performance.now() - t0)} ms`;
      }
    } catch (e) {
      console.error(e);
      $('#stageStatus').textContent = 'Erreur d’aperçu : ' + e.message;
    }
    busy = false; showSpinner(false);
    if (dirty) runPreview();
  }

  function updateDocInfo() {
    const ig = doc.integrity, b = $('#integrity');
    if (ig.ok) { b.className = 'badge ok'; b.textContent = `✓ Texte intègre · ${ig.got} mots identiques`; }
    else { b.className = 'badge bad'; b.textContent = `⚠ Écart détecté au mot ${ig.firstDiff + 1}`; }
    const fw = $('#fallbackWarn');
    if (doc.fallback.length) { fw.hidden = false; fw.textContent = 'Caractères sans tracé manuscrit (police de secours) : ' + doc.fallback.join(' '); } else fw.hidden = true;
    const st = doc.stats;
    let s = `${st.pages} page${st.pages > 1 ? 's' : ''} · ${st.lines} lignes`;
    $('#fitInfo').textContent = '';
    if (state.pages !== 'auto') {
      if (doc.overflow) { s += ` · ⚠ ne tient pas en ${state.pages} page(s) : ${st.pages} pages nécessaires`; $('#fitInfo').textContent = 'débordement'; }
      else if (Math.abs(doc.fit - 1) > 0.015) { $('#fitInfo').textContent = `taille ×${doc.fit.toFixed(2)}`; s += ` · taille ajustée ×${doc.fit.toFixed(2)}`; }
    }
    $('#docStats').textContent = s;
  }

  function updatePager() {
    const n = doc ? doc.pages.length : 1;
    $('#pageLabel').textContent = `Page ${curPage + 1} / ${n}`;
    $('#prevPage').disabled = curPage <= 0;
    $('#nextPage').disabled = curPage >= n - 1;
  }
  function goPage(p) {
    if (!doc) return;
    p = clamp(p, 0, doc.pages.length - 1);
    if (p === curPage) return;
    curPage = p; updatePager(); schedulePreview(0);
  }

  // ---------------------------------------------------------------- génération
  let genBusy = false;
  function setProgress(frac, label) {
    const p = $('#progress'); p.hidden = frac == null;
    if (frac != null) { $('#progressBar').style.width = Math.round(frac * 100) + '%'; $('#progressLabel').textContent = label || ''; }
  }
  const toBlob = (cv, type, q) => new Promise((res, rej) => cv.toBlob((b) => (b ? res(b) : rej(new Error('Encodage image impossible'))), type, q));
  const tick = () => new Promise((r) => setTimeout(r, 0));

  function markStale() {
    const stale = !!gen && gen.sig !== signature();
    $('#staleHint').hidden = !stale;
    const ok = !!gen && !stale && !genBusy;
    for (const id of ['btnPdf', 'btnPng', 'btnZip']) $('#' + id).disabled = !ok;
  }

  async function generate() {
    if (genBusy) return;
    genBusy = true; $('#btnGen').disabled = true; markStale();
    const sig = signature();
    const dpi = parseInt(state.quality, 10), k = dpi / 25.4;
    try {
      const d = buildDoc();
      const n = d.pages.length, pages = [];
      for (let i = 0; i < n; i++) {
        setProgress(i / n, `Page ${i + 1} / ${n} — rendu…`);
        const cv = await HW.render.renderPage(d, i, renderOpts(k));
        const blob = await toBlob(cv, 'image/jpeg', 0.93);
        pages.push({ jpeg: new Uint8Array(await blob.arrayBuffer()), w: cv.width, h: cv.height, url: URL.createObjectURL(blob) });
        cv.width = 0;
        await tick();
      }
      if (gen) gen.pages.forEach((p) => URL.revokeObjectURL(p.url));
      gen = { sig, pages, dpi, png: [] };
      doc = d; curPage = clamp(curPage, 0, n - 1); updateDocInfo(); updatePager();
      await showGenerated(curPage);
      setProgress(1, 'Terminé');
      setTimeout(() => setProgress(null), 900);
    } catch (e) {
      console.error(e);
      setProgress(0, 'Erreur : ' + e.message);
      setTimeout(() => setProgress(null), 4000);
    }
    genBusy = false; $('#btnGen').disabled = false; markStale();
  }

  async function showGenerated(i) {
    const p = gen.pages[i];
    const img = new Image();
    img.src = p.url;
    await img.decode();
    const dst = $('#preview');
    dst.width = p.w; dst.height = p.h;
    dst.getContext('2d').drawImage(img, 0, 0);
    $('#stageStatus').textContent = `Rendu final · ${p.w} × ${p.h} px · ${gen.dpi} dpi`;
  }

  // ---------------------------------------------------------------- téléchargements
  /**
   * Enregistre un fichier. Dans un artefact claude.ai le bac à sable bloque les téléchargements lancés par la page :
   * on passe alors par la capacité `downloads`. Ailleurs (fichier local, serveur), lien <a download> classique.
   */
  async function download(data, name, type) {
    const blob = data instanceof Blob ? data : new Blob([data], { type });
    try {
      const cap = window.claude && window.claude.use ? await window.claude.use('downloads') : null;
      if (cap) {
        try { await cap.save({ filename: name, data: blob }); return; }
        catch (e) {
          if (e && e.code === 'declined') return;                                   // refus de l'utilisateur : rien à faire
          if (e && e.code === 'host_unavailable') { $('#stageStatus').textContent = 'Enregistrement impossible ici : ouvrez la page dans un navigateur.'; return; }
          if (e && e.code === 'rate_limited') { $('#stageStatus').textContent = 'Une demande d’enregistrement est déjà en cours.'; return; }
          /* autre code : on tente le lien classique */
        }
      }
    } catch (e) { /* capacité indisponible */ }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 5000);
  }
  const stamp = () => new Date().toISOString().slice(0, 10).replace(/-/g, '');

  function downloadPdf() {
    if (!gen) return;
    const W_PT = 595.28, A4H = 841.89;
    const lid = state.lid === 'black' ? [12, 12, 14] : [246, 246, 244];
    const pages = gen.pages.map((p) => {
      const imgH = (W_PT * p.h) / p.w;
      // scan : page A4 exacte (impression, dépôt sur une plateforme), image calée en largeur sur le fond du capot ; photo : aspect de l'image
      if (state.mode === 'scan') return { jpeg: p.jpeg, w: p.w, h: p.h, wPt: W_PT, hPt: A4H, imgW: W_PT, imgH, x: 0, y: (A4H - imgH) / 2, bg: lid };
      return { jpeg: p.jpeg, w: p.w, h: p.h, wPt: W_PT, hPt: imgH };
    });
    download(HW.pdf.buildPdf(pages, { title: 'Document manuscrit' }), `manuscrit-${stamp()}.pdf`, 'application/pdf');
  }

  /** PNG : la reproductibilité (graine) permet de re-rendre la page à l'identique plutôt que de garder tous les PNG en mémoire. */
  async function pngFor(d, i) {
    if (gen.png[i]) return gen.png[i];
    const cv = await HW.render.renderPage(d, i, renderOpts(gen.dpi / 25.4));
    const blob = await toBlob(cv, 'image/png');
    cv.width = 0;
    const bytes = HW.pdf.pngWithDpi(new Uint8Array(await blob.arrayBuffer()), gen.dpi);
    gen.png[i] = bytes;
    return bytes;
  }
  async function downloadPng() {
    if (!gen) return;
    $('#btnPng').disabled = true; setProgress(0.3, 'Encodage PNG…');
    try { const bytes = await pngFor(buildDoc(), curPage); download(bytes, `manuscrit-page-${curPage + 1}.png`, 'image/png'); }
    catch (e) { console.error(e); }
    setProgress(null); markStale();
  }
  async function downloadZip() {
    if (!gen) return;
    for (const id of ['btnPdf', 'btnPng', 'btnZip']) $('#' + id).disabled = true;
    try {
      const d = buildDoc(), files = [];
      for (let i = 0; i < gen.pages.length; i++) {
        setProgress(i / gen.pages.length, `PNG ${i + 1} / ${gen.pages.length}…`);
        files.push({ name: `manuscrit-page-${i + 1}.png`, data: await pngFor(d, i) });
        await tick();
      }
      download(HW.pdf.buildZip(files), `manuscrit-pages-${stamp()}.zip`, 'application/zip');
    } catch (e) { console.error(e); }
    setProgress(null); markStale();
  }

  // ---------------------------------------------------------------- démarrage
  function init() {
    buildStyleCards();
    applyStateToControls();
    bindControls();
    updateCount();
    drawThumbs();
    markStale();
    runPreview();
    window.__manuscrit = { get state() { return state; }, get doc() { return doc; }, get gen() { return gen; }, generate, runPreview, set(k, v) { state[k] = v; applyStateToControls(); onChange({ delay: 0 }); } };
  }
  init();
})();
