/* Oberfläche des Symptomtagebuchs. */
'use strict';
(() => {
  const KEY = 'symptomtagebuch.daten';
  const LOCAL = 'symptomtagebuch.geraet'; // nur dieses Gerät: Zugang, letzte Sicherung, aufgeklappte Bereiche
  const $ = (s, el = document) => el.querySelector(s);
  const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
  const today = () => Core.iso(new Date());
  const newId = () => 'x' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const fmt = (day, opt) => Core.parse(day).toLocaleDateString('de-DE', opt || { day: '2-digit', month: '2-digit', year: 'numeric' });
  const num = n => n.toLocaleString('de-DE', { maximumFractionDigits: 1 });

  let broken = false;
  function readState() {
    let raw = null;
    try {
      raw = localStorage.getItem(KEY);
      return raw ? Core.clean(JSON.parse(raw)) : Core.defaults();
    } catch {
      broken = true;
      // Unlesbaren Stand aufheben, statt ihn beim nächsten Speichern zu überschreiben.
      try { if (raw) localStorage.setItem(KEY + '.defekt', raw); } catch { /* kein Speicher */ }
      return Core.defaults();
    }
  }
  let state = readState();
  let local = { open: { symptom: true } };
  try { local = { ...local, ...JSON.parse(localStorage.getItem(LOCAL) || '{}') }; } catch { /* Standard */ }

  let tab = 'heute', day = today(), lastToday = day, range = 30, editMed = null;
  let report = { from: Core.addDays(day, -29), to: day };
  let syncing = false, dirty = false, syncError = '', syncTimer = 0, toastTimer = 0;

  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg; t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 4000);
  }
  function write(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); return true; }
    catch { toast('Speichern nicht möglich. Bitte sichere deine Daten unter „Mehr“.'); return false; }
  }
  const saveLocal = () => write(LOCAL, local);
  function save() {
    const ok = write(KEY, state);
    dirty = true;
    clearTimeout(syncTimer);
    if (local.cloud) syncTimer = setTimeout(sync, 15000);
    return ok;
  }

  /* ---------- Abgleich ---------- */
  const typing = () => !!document.activeElement && /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName);
  /* Aktualisiert die Ansicht nur, wenn dabei keine angefangene Eingabe verloren geht. */
  function refresh() {
    const started = [...document.querySelectorAll('#view form')].some(f => [...f.elements].some(x =>
      x.tagName !== 'BUTTON' && x.type !== 'file' && (x.type === 'checkbox' ? x.checked !== x.defaultChecked : x.value !== x.defaultValue)));
    if (!typing() && !editMed && !started) render();
  }
  async function sync() {
    if (!local.cloud || syncing) return;
    syncing = true; dirty = false; clearTimeout(syncTimer);
    try {
      const merged = await Core.sync(local.cloud, () => state);
      state = Core.merge(state, merged);
      write(KEY, state);
      syncError = ''; local.syncedAt = Date.now(); saveLocal();
    } catch (e) { syncError = e.message; }
    syncing = false;
    refresh();
    // Während des Abgleichs kam etwas dazu: gleich nachreichen.
    if (dirty && !syncError) sync();
  }

  /* ---------- Eintrag ---------- */
  const entry = d => state.days[d] || { values: {}, pulse: null, note: '', at: 0 };
  function change(fn) {
    const e = entry(day);
    const next = { values: { ...e.values }, pulse: e.pulse, note: e.note, at: Math.max(Date.now(), e.at + 1) };
    fn(next);
    state.days[day] = next;
    save();
  }
  function scale(m) {
    const v = Core.valueOf(entry(day), m.id);
    const cells = Array.from({ length: 11 }, (_, i) =>
      `<button data-set="${esc(m.id)}" data-v="${i}" aria-pressed="${v === i}" class="${v != null && i <= v ? 'on' : ''}">${i}</button>`).join('');
    return `<div class="metric" data-metric="${esc(m.id)}">
      <div class="head"><strong id="l-${esc(m.id)}">${esc(m.name)}</strong><span class="val">${v == null ? 'offen' : v}</span></div>
      <div class="scale ${m.good ? '' : 'load'}" role="group" aria-labelledby="l-${esc(m.id)}">${cells}</div>
      <div class="ends"><span>${esc(m.low)}</span><span>${esc(m.high)}</span></div></div>`;
  }
  const standalone = () => navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
  const iphone = () => /iPhone|iPad|iPod/.test(navigator.userAgent);

  function hints() {
    let h = '';
    if (broken) h += `<div class="card hint">Die gespeicherten Daten konnten nicht gelesen werden. Eine Kopie wurde aufgehoben. Spiele unter „Mehr“ deine letzte Sicherung ein.</div>`;
    if (iphone() && !standalone()) h += `<div class="card hint"><strong>Zuerst zum Home-Bildschirm hinzufügen</strong>
      <p class="soft">Tippe in Safari auf „Teilen“ und dann auf „Zum Home-Bildschirm“. Öffne die App danach nur noch dort. In Safari selbst können Einträge nach einigen Tagen gelöscht werden.</p></div>`;
    if (syncError) h += `<div class="card hint">Abgleich nicht möglich: ${esc(syncError)} Deine Einträge sind auf diesem Gerät gespeichert.</div>`;
    const n = Object.values(state.days).filter(Core.filled).length;
    if (!local.cloud && n >= 7 && Date.now() - (local.backupAt || 0) > 14 * 864e5) {
      h += `<div class="card hint">Deine Einträge liegen nur auf diesem Gerät. <button class="btn" data-act="backup">Jetzt sichern</button></div>`;
    }
    return h;
  }
  function viewHeute() {
    const e = entry(day), t = today();
    const act = g => state.metrics.filter(m => m.active && m.group === g).map(scale).join('');
    const name = day === t ? 'Heute' : day === Core.addDays(t, -1) ? 'Gestern' : fmt(day, { weekday: 'long' });
    const symptoms = act('symptom');
    return `<div class="day">
        <button class="arrow" data-act="prev" aria-label="Vorheriger Tag">‹</button>
        <div><h1>${name}</h1><span class="soft">${fmt(day, { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' })}</span></div>
        <button class="arrow" data-act="next" aria-label="Nächster Tag" ${day >= t ? 'disabled' : ''}>›</button>
      </div>${hints()}
      <p class="soft">Tippe nur an, was du heute schaffst. Alles wird sofort gespeichert. Noch einmal tippen löscht einen Wert.</p>
      <div class="card">${act('allgemein')}
        <label class="pulse"><strong>Ruhepuls</strong><input id="pulse" type="number" inputmode="numeric" min="20" max="250" placeholder="pro Min." value="${e.pulse ?? ''}"></label></div>
      ${symptoms ? `<details class="card" data-open="symptom" ${local.open.symptom ? 'open' : ''}><summary>Symptome</summary>${symptoms}</details>` : ''}
      <div class="card"><label>Notiz, zum Beispiel Auslöser oder Nebenwirkungen<textarea id="note" maxlength="5000">${esc(e.note)}</textarea></label></div>`;
  }

  /* ---------- Verlauf ---------- */
  const pulseMetric = { id: 'puls', name: 'Ruhepuls', good: false, active: true };
  const allMetrics = () => { const a = state.metrics.filter(m => m.group === 'allgemein'); return [...a, pulseMetric, ...state.metrics.filter(m => m.group !== 'allgemein')]; };
  function domain(m, s) {
    if (m.id !== 'puls') return [0, 10];
    return [Math.floor((s.min - 5) / 10) * 10, Math.ceil((s.max + 5) / 10) * 10];
  }
  /* Punkte und Linienstücke; fehlende Tage unterbrechen die Linie. */
  function series(id, from, to, x0, w, y0, h, [lo, hi]) {
    const days = [];
    for (let d = from; d <= to; d = Core.addDays(d, 1)) days.push(d);
    const segs = []; let cur = null;
    days.forEach((d, i) => {
      const v = Core.valueOf(state.days[d], id);
      if (v == null) { cur = null; return; }
      const p = [x0 + (days.length > 1 ? i / (days.length - 1) : .5) * w, y0 + h - (v - lo) / (hi - lo) * h];
      if (cur) cur.push(p); else segs.push(cur = [p]);
    });
    return segs;
  }
  function chart(m, s, from, to) {
    const dom = domain(m, s), segs = series(m.id, from, to, 30, 296, 8, 84, dom);
    const r = range > 45 ? 1.8 : 2.8, mid = (dom[0] + dom[1]) / 2;
    const grid = [dom[1], mid, dom[0]].map((v, i) =>
      `<line class="grid" x1="30" x2="326" y1="${8 + i * 42}" y2="${8 + i * 42}"/><text x="24" y="${12 + i * 42}" text-anchor="end">${v}</text>`).join('');
    return `<svg class="chart ${m.good ? '' : 'load'}" viewBox="0 0 334 112" role="img" aria-label="${esc(m.name)}: Durchschnitt ${num(s.avg)}, von ${s.min} bis ${s.max}">${grid}
      ${segs.map(g => `<polyline class="line" points="${g.map(p => p.map(n => n.toFixed(1)).join()).join(' ')}"/>`).join('')}
      ${segs.flat().map(p => `<circle class="dot" cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="${r}"/>`).join('')}
      <text x="30" y="109">${fmt(from, { day: 'numeric', month: 'short' })}</text><text x="326" y="109" text-anchor="end">${fmt(to, { day: 'numeric', month: 'short' })}</text></svg>`;
  }
  function viewVerlauf() {
    const to = today(), from = Core.addDays(to, 1 - range);
    const cards = allMetrics().map(m => {
      const s = m.active && Core.stats(state, m.id, from, to);
      return s ? `<div class="card"><div class="head"><strong>${esc(m.name)}</strong><span class="val">Ø ${num(s.avg)}</span></div>${chart(m, s, from, to)}</div>` : '';
    }).join('');
    return `<h1>Verlauf</h1><div class="ranges" role="group" aria-label="Zeitraum">${[7, 30, 90].map(n =>
      `<button data-range="${n}" aria-pressed="${n === range}">${n} Tage</button>`).join('')}</div>
      ${cards || '<div class="card">In diesem Zeitraum gibt es noch keine Werte. Trage unter „Eintrag“ deinen ersten Tag ein.</div>'}`;
  }

  /* ---------- Medikamente ---------- */
  const medNow = (m, d = today()) => !m.until || m.until >= d;
  const medInfo = m => [m.complex && 'Komplex', m.dose, m.when].filter(Boolean).join(', ');
  const partList = m => Core.partRows(m.parts).map(r => [r.name, r.amount, r.nrv && `(${r.nrv} % NRV)`].filter(Boolean).join(' ')).join(', ');
  const medTime = m => [m.since && `seit ${fmt(m.since)}`, m.until && `bis ${fmt(m.until)}`].filter(Boolean).join(', ');
  const compRow = (r = {}) => `<div class="comp ${r.sure === false ? 'check-me' : ''}"><input data-c="name" value="${esc(r.name || '')}" maxlength="80" aria-label="Inhaltsstoff" autocomplete="off">
    <input data-c="amount" value="${esc(r.amount || '')}" maxlength="40" aria-label="Menge" autocomplete="off" ${r.sure === false ? 'placeholder="prüfen"' : ''}>
    <input data-c="nrv" value="${esc(r.nrv || '')}" maxlength="8" inputmode="numeric" aria-label="Prozent NRV" autocomplete="off">
    <button type="button" data-act="comp-del" aria-label="Zeile entfernen">×</button></div>`;
  const compRead = form => Core.partText([...form.querySelectorAll('#comp .comp')].map(d =>
    Object.fromEntries([...d.querySelectorAll('input')].map(i => [i.dataset.c, i.value])))).slice(0, 4000);
  /* Tabelle im Stil der Packungsrückseite. */
  function compTable(m) {
    const rows = Core.partRows(m.parts), nrv = rows.some(r => r.nrv);
    return rows.length ? `<details class="pack" data-open="c-${esc(m.id)}" ${local.open['c-' + m.id] ? 'open' : ''}><summary>Zusammensetzung (${rows.length})</summary><table>
      <thead><tr><th scope="col"><span class="sr">Inhaltsstoff</span></th><th scope="col">${m.per ? 'pro ' + esc(m.per) : 'Menge'}</th>${nrv ? '<th scope="col">% NRV*</th>' : ''}</tr></thead>
      <tbody>${rows.map(r => `<tr><th scope="row">${esc(r.name)}</th><td>${esc(r.amount)}</td>${nrv ? `<td>${esc(r.nrv)}</td>` : ''}</tr>`).join('')}</tbody></table>
      ${nrv ? '<p>*Prozentsatz der Nährstoffbezugswerte</p>' : ''}</details>` : '';
  }
  function medForm(m) {
    return `<form class="card" data-form="med">
      <div class="photos"><button type="button" class="btn" data-photo="front">Vorderseite fotografieren<small>Name und Dosis</small></button>
        <button type="button" class="btn" data-photo="back">Rückseite fotografieren<small>Zusammensetzung</small></button></div>
      <input type="file" id="photo" accept="image/*" hidden>
      <p class="soft" id="photo-info" role="status">Halte die Packung gerade und möglichst groß ins Bild. Das Foto bleibt auf deinem Gerät und wird nicht gespeichert.</p>
      <label>Name<input name="name" maxlength="120" required value="${esc(m.name)}" autocomplete="off"></label>
      <label class="check"><input type="checkbox" name="complex" ${m.complex ? 'checked' : ''}>Komplex (mehrere Wirkstoffe)</label>
      <label>Dosis<input name="dose" maxlength="80" placeholder="z. B. 50 mg" value="${esc(m.dose)}" autocomplete="off"></label>
      <label>Einnahme<input name="when" maxlength="120" placeholder="z. B. morgens und abends" value="${esc(m.when)}" autocomplete="off"></label>
      <fieldset><legend>Zusammensetzung (freiwillig)</legend>
        <label>Angaben pro<input name="per" maxlength="60" placeholder="z. B. Portion (1 Kapsel)" value="${esc(m.per || '')}" autocomplete="off"></label>
        <div class="comp head-row" aria-hidden="true"><span>Inhaltsstoff</span><span>Menge</span><span>% NRV</span></div>
        <div id="comp">${Core.partRows(m.parts).map(r => compRow(r)).join('')}</div>
        <button type="button" class="btn" data-act="comp-add">Zeile hinzufügen</button></fieldset>
      <div class="two"><label>Seit<input type="date" name="since" value="${m.since}"></label><label>Bis (falls beendet)<input type="date" name="until" value="${m.until}"></label></div>
      <button class="btn main">Speichern</button><button type="button" class="btn" data-act="med-cancel">Abbrechen</button>
      ${m.id ? '<button type="button" class="btn warn" data-act="med-delete">Löschen</button>' : ''}</form>`;
  }
  function viewMedis() {
    const list = (title, arr) => arr.length ? `<h2>${title}</h2><div class="card">${arr.map(m => `<div class="row"><div><strong>${esc(m.name)}</strong><br>
      ${medInfo(m) ? esc(medInfo(m)) + '<br>' : ''}<span class="soft">${medTime(m)}</span></div><button class="btn" data-med="${esc(m.id)}" aria-label="${esc(m.name)} ändern">Ändern</button>${compTable(m)}</div>`).join('')}</div>` : '';
    const editing = editMed === 'new' ? { id: '', name: '', dose: '', when: '', parts: '', per: '', complex: false, since: today(), until: '' } : state.meds.find(m => m.id === editMed);
    if (editing) return `<h1>${editing.id ? 'Medikament ändern' : 'Neues Medikament'}</h1>
      ${editing.id ? '<p class="soft">Neue Dosis? Trage hier ein Enddatum ein und lege das Medikament mit der neuen Dosis neu an. So bleibt der Verlauf erhalten.</p>' : ''}${medForm(editing)}`;
    return `<h1>Medikamente</h1><p class="soft">Deine Liste erscheint auch im Arztbericht.</p>
      <button class="btn main" data-act="med-new">Medikament hinzufügen</button>
      ${state.meds.length ? '' : '<div class="card">Noch keine Medikamente eingetragen.</div>'}
      ${list('Aktuell', state.meds.filter(m => medNow(m)))}${list('Beendet', state.meds.filter(m => !medNow(m)))}`;
  }

  /* ---------- Texterkennung, läuft vollständig auf dem Gerät ---------- */
  let ocrLib, photoSide = 'front';
  function loadOcr() {
    return ocrLib || (ocrLib = new Promise((ok, fail) => {
      const s = document.createElement('script');
      s.src = 'ocr/tesseract.min.js'; s.onload = ok;
      s.onerror = () => { ocrLib = null; s.remove(); fail(new Error('laden')); };
      document.head.append(s);
    }));
  }
  async function openImage(file) {
    const url = URL.createObjectURL(file), img = new Image();
    try {
      await new Promise((ok, fail) => { img.onload = ok; img.onerror = () => fail(new Error('bild')); img.src = url; });
      return img;
    } finally { URL.revokeObjectURL(url); }
  }
  /* Ausschnitt zeichnen. invert: Farben umkehren (helle Schrift auf dunkler Packung).
     local: Schrift gegen ihre Umgebung freistellen; sign bestimmt helle (-1) oder dunkle (1) Schrift. */
  function draw(img, box, k, mode) {
    const c = document.createElement('canvas');
    c.width = Math.round((box.x1 - box.x0) * k); c.height = Math.round((box.y1 - box.y0) * k);
    const x = c.getContext('2d', { willReadFrequently: true }), W = c.width, H = c.height;
    x.imageSmoothingQuality = 'high';
    x.drawImage(img, box.x0, box.y0, box.x1 - box.x0, box.y1 - box.y0, 0, 0, W, H);
    if (mode === 'plain') return c;
    const d = x.getImageData(0, 0, W, H), p = d.data, g = new Float32Array(W * H);
    let mean = 0;
    for (let i = 0; i < g.length; i++) { g[i] = .3 * p[4 * i] + .59 * p[4 * i + 1] + .11 * p[4 * i + 2]; mean += g[i] / g.length; }
    const set = (i, v) => { p[4 * i] = p[4 * i + 1] = p[4 * i + 2] = v; };
    if (mode === 'invert') for (let i = 0; i < g.length; i++) set(i, 255 - g[i]);
    else {
      const sign = mean < 128 ? -1 : 1, r = Math.max(12, Math.round(H / 40)), w1 = W + 1, sum = new Float64Array(w1 * (H + 1));
      for (let y = 0; y < H; y++) { let s = 0; for (let a = 0; a < W; a++) { s += g[y * W + a]; sum[(y + 1) * w1 + a + 1] = sum[y * w1 + a + 1] + s; } }
      for (let y = 0; y < H; y++) for (let a = 0; a < W; a++) {
        const l = Math.max(0, a - r), e = Math.min(W, a + r + 1), t = Math.max(0, y - r), b = Math.min(H, y + r + 1);
        const m = (sum[b * w1 + e] - sum[t * w1 + e] - sum[b * w1 + l] + sum[t * w1 + l]) / ((e - l) * (b - t));
        set(y * W + a, Math.max(0, Math.min(255, 255 + ((g[y * W + a] - m) * sign + 6) * 5)));
      }
    }
    x.putImageData(d, 0, 0);
    return c;
  }
  const linesOf = data => (data.blocks || []).flatMap(b => b.paragraphs).flatMap(p => p.lines).filter(l => l.words.length);
  async function readPhoto(file, form, side) {
    const btns = [...form.querySelectorAll('[data-photo]')], info = $('#photo-info', form);
    let worker, over = false, failed = '', step = 0;
    const steps = side === 'front' ? 2 : 5, say = p => { info.textContent = `Liest die ${side === 'front' ? 'Vorderseite' : 'Rückseite'} … ${Math.min(99, Math.round((step + p) / steps * 100))} %`; };
    btns.forEach(b => { b.disabled = true; });
    info.textContent = 'Wird vorbereitet …';
    try {
      const img = await openImage(file);
      await loadOcr();
      const base = new URL('ocr/', location.href).href;
      const start = Tesseract.createWorker('deu', 1, {
        workerPath: base + 'worker.min.js', corePath: base + 'tesseract-core-simd-lstm.wasm.js', langPath: base.slice(0, -1),
        workerBlobURL: false, cacheMethod: 'none', errorHandler: e => { failed = String(e); },
        logger: m => { if (m.status === 'recognizing text' && !over) say(m.progress); }
      });
      let timer;
      const limit = new Promise((_, no) => { timer = setTimeout(() => no(new Error('zeit')), 180000); });
      start.then(w => { if (over) w.terminate(); else worker = w; }, () => {});
      const full = { x0: 0, y0: 0, x1: img.naturalWidth, y1: img.naturalHeight };
      const work = start.then(async w => {
        const read = async (box, k, mode, psm, rotateAuto = false) => {
          const c = draw(img, box, k, mode);
          await w.setParameters({ tessedit_pageseg_mode: psm });
          const { data } = await w.recognize(c, { rotateAuto }, { blocks: true, text: false });
          c.width = c.height = 0; step++;
          return data;
        };
        const k = Math.min(1, 2400 / Math.max(full.x1, full.y1));
        const pack = data => Core.parsePackage(linesOf(data).map(l => ({ text: l.text, conf: l.confidence, ...l.bbox,
          height: Math.max(...l.words.map(x => x.bbox.y1 - x.bbox.y0)) })));
        if (side === 'front') return Core.agree(pack(await read(full, k, 'plain', '3', true)), pack(await read(full, k, 'invert', '3', true)));
        // Rückseite: erst die Tabelle suchen, dann nur diesen Ausschnitt mehrfach vergrößert lesen.
        const wordsOf = (data, box, z) => linesOf(data).flatMap(l => l.words).map(x => ({ text: x.text, conf: x.confidence,
          x0: x.bbox.x0 / z + box.x0, x1: x.bbox.x1 / z + box.x0, y0: x.bbox.y0 / z + box.y0, y1: x.bbox.y1 / z + box.y0 }));
        let first, words, box;
        for (const mode of ['invert', 'plain']) {
          const data = await read(full, k, mode, '11'), got = wordsOf(data, full, k), b = Core.tableBox(got);
          if (!first || pack(data).score > pack(first).score) first = data;
          if (b) { words = got; box = b; break; }
        }
        if (!box) return { ...pack(first), rows: null };
        box = { x0: Math.max(0, box.x0), y0: Math.max(0, box.y0), x1: Math.min(full.x1, box.x1), y1: Math.min(full.y1, box.y1) };
        const z = Math.min(3, 1800 / Math.max(box.x1 - box.x0, box.y1 - box.y0)), passes = [words];
        for (const [mode, psm] of [['local', '6'], ['local', '11'], ['invert', '6'], ['plain', '11']]) passes.push(wordsOf(await read(box, z, mode, psm), box, z));
        return { ...Core.readTable(passes), text: pack(first).text, complex: true };
      });
      const got = await Promise.race([work, limit]).finally(() => clearTimeout(timer));
      if (!form.isConnected) return;
      const el = form.elements, done = [];
      if (side === 'front') {
        if (got.name && (!el.name.value.trim() || (el.name.value.trim() !== got.name && confirm(`Name „${el.name.value.trim().slice(0, 60)}“ durch „${got.name}“ ersetzen?`)))) { el.name.value = got.name; done.push('Name'); }
        if (got.dose && !el.dose.value.trim() && !el.complex.checked) { el.dose.value = got.dose; done.push('Dosis'); }
      } else {
        const rows = got.rows && got.rows.length ? got.rows : Core.splitParts(got.parts || '').flatMap(t => Core.partRows(t));
        if (rows.length && (!compRead(form) || confirm('Die vorhandene Zusammensetzung ersetzen?'))) {
          $('#comp', form).innerHTML = rows.map(compRow).join('');
          done.push(`${rows.length} ${rows.length === 1 ? 'Inhaltsstoff' : 'Inhaltsstoffe'}`);
          el.per.value = got.per || '';
          got.complex = rows.length > 1;
        } else got.complex = false;
      }
      if (got.complex && !el.complex.checked) { el.complex.checked = true; done.push('Komplex'); }
      const open = form.querySelectorAll('.check-me').length;
      info.textContent = done.length ? `Erkannt: ${done.join(', ')}. ${side === 'back' && open ? `${open} ${open === 1 ? 'Zeile war' : 'Zeilen waren'} nicht sicher lesbar und ${open === 1 ? 'ist' : 'sind'} markiert. ` : ''}Bitte vergleiche alles mit der Packung, besonders Zahlen und Einheiten.${side === 'back' ? ' Prüfe auch, ob alle Zeilen da sind.' : ''}`
        : 'Nichts Neues erkannt. Fotografiere die Packung gerade, nah und bei gutem Licht, oder trage es selbst ein.';
      let raw = $('#photo-text', form);
      if (got.text) {
        if (!raw) { raw = document.createElement('details'); raw.id = 'photo-text'; raw.innerHTML = '<summary>Erkannter Text</summary><p class="soft raw"></p>'; info.after(raw); }
        $('.raw', raw).textContent = got.text;
      }
    } catch (e) {
      console.error(e, failed);
      info.textContent = e.message === 'bild' ? 'Dieses Bild kann nicht gelesen werden.'
        : e.message === 'zeit' ? 'Das hat zu lange gedauert. Versuche es noch einmal oder trage es selbst ein.'
        : 'Die Texterkennung konnte nicht starten. Beim ersten Mal brauchst du Internet. Du kannst alles auch selbst eintragen.';
    } finally {
      over = true;
      if (worker) worker.terminate();
      btns.forEach(b => { b.disabled = false; });
    }
  }

  /* ---------- Mehr ---------- */
  function viewMehr() {
    const c = local.cloud;
    return `<h1>Mehr</h1>
      <h2>Arztbericht</h2><div class="card"><div class="two">
        <label>Von<input type="date" id="r-from" value="${report.from}" max="${today()}"></label>
        <label>Bis<input type="date" id="r-to" value="${report.to}" max="${today()}"></label></div>
        <label class="check"><input type="checkbox" id="r-notes" ${local.noNotes ? '' : 'checked'}>Notizen aufnehmen</label>
        <button class="btn main" data-act="pdf">PDF erstellen</button></div>

      <h2>Sicherung als Datei</h2><div class="card">
        <p class="soft">${local.backupAt ? `Zuletzt erstellt am ${new Date(local.backupAt).toLocaleDateString('de-DE')}.` : 'Noch keine Sicherung erstellt.'} Die Dateien sind nicht verschlüsselt. Bewahre sie sicher auf.</p>
        <button class="btn" data-act="backup">Sicherung erstellen</button><button class="btn" data-act="restore">Sicherung einspielen</button>
        <button class="btn" data-act="csv">Tabelle (CSV)</button><input type="file" id="file" accept=".json,application/json" hidden></div>

      <h2>Speicherung auf GitHub</h2><div class="card">${c ? `
        <p>Verbunden mit <strong>${esc(c.repo)}</strong>.<br><span class="soft">${syncError ? esc(syncError) : local.syncedAt ? `Zuletzt abgeglichen am ${new Date(local.syncedAt).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' })} Uhr.` : ''}</span></p>
        <button class="btn" data-act="sync" ${syncing ? 'disabled' : ''}>${syncing ? 'Gleicht ab …' : 'Jetzt abgleichen'}</button><button class="btn warn" data-act="cloud-off">Trennen</button>` : `
        <p>Freiwillig. Deine Daten werden auf diesem Gerät verschlüsselt und dann in deinem privaten GitHub-Speicher abgelegt.</p>
        <details><summary>So richtest du es ein</summary><ol>
          <li>Lege auf github.com ein neues, <strong>privates</strong> Repository an, zum Beispiel „tagebuch-daten“.</li>
          <li>Öffne dort Settings → Developer settings → Personal access tokens → Fine-grained tokens und erstelle einen Schlüssel.</li>
          <li>Wähle „Only select repositories“ und nur dieses Repository. Setze unter Repository permissions „Contents“ auf „Read and write“.</li>
          <li>Trage unten alles ein. Das Passwort denkst du dir selbst aus.</li></ol></details>
        <form data-form="cloud">
          <label>Repository<input name="repo" required placeholder="name/tagebuch-daten" autocapitalize="off" autocorrect="off" autocomplete="off" spellcheck="false"></label>
          <label>Zugangsschlüssel von GitHub<input name="token" type="password" required autocomplete="off"></label>
          <label>Verschlüsselungs-Passwort (mindestens 12 Zeichen)<input name="pass" type="password" required minlength="12" autocomplete="new-password"></label>
          <label>Passwort wiederholen<input name="pass2" type="password" required autocomplete="new-password"></label>
          <p class="soft">Notiere das Passwort an einem sicheren Ort. Ohne es kann niemand die Daten auf GitHub lesen, auch du nicht.</p>
          <button class="btn main">Verbinden</button></form>`}</div>

      <h2>Was möchtest du erfassen?</h2><div class="card">
        <p class="soft">Haken entfernen blendet einen Wert aus. Frühere Einträge bleiben erhalten.</p>
        ${state.metrics.map(m => `<div class="row"><input type="checkbox" data-active="${esc(m.id)}" ${m.active ? 'checked' : ''} aria-label="${esc(m.name)} erfassen">
          <input type="text" data-name="${esc(m.id)}" value="${esc(m.name)}" maxlength="80" aria-label="Name von ${esc(m.name)}"></div>`).join('')}</div>
      <form class="card" data-form="metric"><label>Neues Symptom<input name="name" maxlength="80" required autocomplete="off"></label><button class="btn">Hinzufügen</button></form>
      <p class="soft">Diese App ist ein Tagebuch. Sie stellt keine Diagnosen und ersetzt keine ärztliche Beratung.</p>`;
  }

  /* ---------- Dateien ---------- */
  async function deliver(name, type, content) {
    const file = new File([content], name, { type });
    if (matchMedia('(pointer: coarse)').matches && navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file] }); return true; }
      catch (e) { if (e.name === 'AbortError') return false; }
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(file); a.download = name;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    return true;
  }
  async function backup() {
    if (await deliver(`Symptomtagebuch-Sicherung-${today()}.json`, 'application/json', JSON.stringify(state, null, 1))) {
      local.backupAt = Date.now(); saveLocal(); render();
    }
  }
  function csv() {
    // Führende Rechenzeichen entschärfen, damit Excel Text nicht als Formel ausführt.
    const q = v => { let s = v == null ? '' : String(v); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return `"${s.replace(/"/g, '""')}"`; };
    const ms = allMetrics();
    const rows = Object.keys(state.days).filter(d => Core.filled(state.days[d])).sort()
      .map(d => [d, ...ms.map(m => Core.valueOf(state.days[d], m.id)), state.days[d].note]);
    return '\ufeff' + [['Datum', ...ms.map(m => m.name), 'Notiz'], ...rows].map(r => r.map(q).join(';')).join('\r\n');
  }

  function buildPdf({ from, to }, notes) {
    const p = Core.Pdf(), L = 50, R = 545, W = R - L;
    let y;
    const ink = () => p.color(0.1, 0.15, 0.14), soft = () => p.color(0.35, 0.4, 0.38);
    const page = () => { p.page(); y = 56; ink(); };
    const need = h => { if (y + h > 785) page(); };
    const h2 = (t, keep = 40) => { need(26 + keep); y += 26; ink(); p.text(t, L, y, 13, true); y += 8; };
    const days = Object.keys(state.days).filter(d => d >= from && d <= to && Core.filled(state.days[d])).sort();
    const total = Math.round((Core.parse(to) - Core.parse(from)) / 864e5) + 1;
    page();
    p.text('Symptomtagebuch', L, y, 20, true); y += 18;
    p.text(`Zeitraum ${fmt(from)} bis ${fmt(to)}, Einträge an ${days.length} von ${total} Tagen`, L, y); y += 14;
    soft(); p.text('Selbst erfasste Angaben auf einer Skala von 0 bis 10. Ruhepuls in Schlägen pro Minute.', L, y, 9);

    const found = allMetrics().map(m => [m, Core.stats(state, m.id, from, to)]).filter(([, s]) => s);
    h2('Übersicht');
    if (!found.length) { y += 14; p.text('Keine Werte in diesem Zeitraum.', L, y); }
    else {
      const cols = [330, 390, 440, 495];
      y += 12; soft(); ['Durchschnitt', 'Min.', 'Max.', 'Tage'].forEach((t, i) => p.text(t, cols[i] - 10, y, 9)); y += 5;
      for (const [m, s] of found) {
        const lines = p.wrap(m.name + (m.good ? ' (10 = gut)' : ''), 260);
        need(lines.length * 12 + 6);
        lines.forEach((t, i) => { ink(); p.text(t, L, y + 12 + i * 12); });
        [num(s.avg), s.min, s.max, s.n].forEach((v, i) => p.text(String(v), cols[i], y + 12));
        y += lines.length * 12 + 5;
        p.color(0.82, 0.86, 0.84); p.line([[L, y], [R, y]], 0.5);
      }
    }
    if (found.length) {
      h2('Verlauf', 90);
      for (const [m, s] of found) {
        need(84); y += 14; ink(); p.text(m.name, L, y, 9, true); y += 6;
        const dom = domain(m, s);
        [dom[1], dom[0]].forEach((v, i) => { const gy = y + i * 46; soft(); p.text(String(v), L, gy + 3, 7); p.color(0.82, 0.86, 0.84); p.line([[L + 18, gy], [R, gy]], 0.5); });
        if (m.good) p.color(0.11, 0.42, 0.39); else p.color(0.6, 0.29, 0.17);
        for (const g of series(m.id, from, to, L + 18, W - 18, y, 46, dom)) {
          if (g.length > 1) p.line(g, 1.2);
          g.forEach(([a, b]) => p.rect(a - 1.2, b - 1.2, 2.4, 2.4));
        }
        soft(); p.text(fmt(from), L + 18, y + 56, 7); p.text(fmt(to), R - 36, y + 56, 7);
        y += 60;
      }
    }
    const meds = state.meds.filter(m => (!m.since || m.since <= to) && (!m.until || m.until >= from));
    h2('Medikamente im Zeitraum');
    if (!meds.length) { y += 14; ink(); p.text('Keine eingetragen.', L, y); }
    for (const m of meds) {
      const lines = p.wrap([m.name, medInfo(m), medTime(m), m.parts && `Zusammensetzung${m.per ? ' pro ' + m.per : ''}: ${partList(m)}`].filter(Boolean).join(', '), W);
      need(lines.length * 13 + 4); y += 2; ink();
      for (const t of lines) { y += 13; p.text(t, L, y); }
    }
    const noted = notes ? days.filter(d => state.days[d].note.trim()) : [];
    if (noted.length) {
      h2('Notizen');
      for (const d of noted) {
        need(34); y += 16; ink(); p.text(fmt(d), L, y, 10, true);
        for (const t of p.wrap(state.days[d].note.trim(), W)) { need(13); y += 13; ink(); p.text(t, L, y); }
      }
    }
    p.footer((n, all) => { soft(); p.text(`Seite ${n} von ${all}`, L, 815, 8); });
    return p.build();
  }

  /* ---------- Darstellung und Ereignisse ---------- */
  const views = { heute: viewHeute, verlauf: viewVerlauf, medis: viewMedis, mehr: viewMehr };
  function render(top) {
    $('#view').innerHTML = views[tab]();
    document.querySelectorAll('nav button').forEach(b => {
      if (b.dataset.tab === tab) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    });
    if (top) scrollTo(0, 0);
  }
  const saveMetrics = () => { state.metricsAt = Math.max(Date.now(), state.metricsAt + 1); save(); };
  const saveMeds = () => { state.medsAt = Math.max(Date.now(), state.medsAt + 1); save(); };

  const actions = {
    prev() { day = Core.addDays(day, -1); render(true); },
    next() { if (day < today()) { day = Core.addDays(day, 1); render(true); } },
    'med-new'() { editMed = 'new'; render(true); },
    'med-cancel'() { editMed = null; render(true); },
    'med-delete'() {
      if (!confirm('Dieses Medikament ganz löschen? Wenn du es nur nicht mehr nimmst, trage stattdessen ein Enddatum ein.')) return;
      state.meds = state.meds.filter(m => m.id !== editMed); editMed = null; saveMeds(); render(true);
    },
    pdf() {
      const from = $('#r-from').value, to = $('#r-to').value;
      if (!Core.validDay(from) || !Core.validDay(to) || from > to) return toast('Bitte wähle einen gültigen Zeitraum.');
      if (Core.addDays(from, 1096) < to) return toast('Bitte wähle höchstens drei Jahre.');
      report = { from, to };
      deliver(`Symptomtagebuch-${from}-bis-${to}.pdf`, 'application/pdf', buildPdf(report, $('#r-notes').checked));
    },
    backup,
    csv() { deliver(`Symptomtagebuch-${today()}.csv`, 'text/csv', csv()); },
    restore() { $('#file').click(); },
    'comp-add'() { $('#comp').insertAdjacentHTML('beforeend', compRow()); $('#comp .comp:last-child input').focus(); },
    'comp-del'(b) { b.closest('.comp').remove(); },
    sync() { const p = sync(); render(); return p; },
    'cloud-off'() {
      if (!confirm('Verbindung zu GitHub trennen? Die Einträge bleiben hier und auf GitHub erhalten.')) return;
      delete local.cloud; delete local.syncedAt; syncError = ''; clearTimeout(syncTimer); saveLocal(); render();
    }
  };

  document.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    const d = b.dataset;
    if (d.tab) { tab = d.tab; editMed = null; if (tab === 'heute') day = today(); render(true); }
    else if (d.set) {
      const v = Number(d.v);
      change(n => { if (n.values[d.set] === v) delete n.values[d.set]; else n.values[d.set] = v; });
      const now = Core.valueOf(entry(day), d.set), box = b.closest('.metric');
      $('.val', box).textContent = now == null ? 'offen' : now;
      box.querySelectorAll('.scale button').forEach((c, i) => {
        c.classList.toggle('on', now != null && i <= now); c.setAttribute('aria-pressed', String(i === now));
      });
    }
    else if (d.range) { range = Number(d.range); render(); }
    else if (d.photo) { photoSide = d.photo; $('#photo').click(); }
    else if (d.med) { editMed = d.med; render(true); }
    else if (d.act) actions[d.act](b);
  });

  document.addEventListener('input', e => {
    if (e.target.id === 'note') change(n => { n.note = e.target.value; });
    if (e.target.id === 'pulse') {
      const v = e.target.value === '' ? null : Number(e.target.value);
      if (v === null || (Number.isInteger(v) && v >= 20 && v <= 250)) change(n => { n.pulse = v; });
    }
  });

  document.addEventListener('change', async e => {
    const t = e.target;
    if (t.id === 'pulse' && (t.validity.badInput || (t.value && !t.validity.valid))) {
      t.value = entry(day).pulse ?? ''; toast('Bitte gib einen Puls zwischen 20 und 250 ein.');
    }
    if (t.id === 'photo' && t.files[0]) { readPhoto(t.files[0], t.form, photoSide); t.value = ''; }
    if (t.id === 'r-from') report.from = t.value;
    if (t.id === 'r-to') report.to = t.value;
    if (t.id === 'r-notes') { local.noNotes = !t.checked; saveLocal(); }
    if (t.dataset.active || t.dataset.name) {
      const m = state.metrics.find(x => x.id === (t.dataset.active || t.dataset.name));
      if (!m) return;
      if (t.dataset.active) m.active = t.checked;
      else if (t.value.trim()) m.name = t.value.trim();
      else { t.value = m.name; return; }
      saveMetrics();
    }
    if (t.id === 'file' && t.files[0]) {
      try {
        const got = Core.clean(JSON.parse(await t.files[0].text()));
        if (confirm(`Sicherung mit ${Object.keys(got.days).length} Tagen einspielen? Bei doppelten Tagen und bei der Medikamentenliste gilt der zuletzt geänderte Stand.`)) {
          state = Core.merge(state, got); broken = false;
          if (save()) toast('Sicherung eingespielt.');
          render();
        }
      } catch (err) { toast(err instanceof SyntaxError ? 'Diese Datei kann nicht gelesen werden.' : err.message); }
      t.value = '';
    }
  });

  document.addEventListener('toggle', e => {
    if (e.target.dataset && e.target.dataset.open) { local.open = { ...local.open, [e.target.dataset.open]: e.target.open }; saveLocal(); }
  }, true);

  document.addEventListener('submit', async e => {
    e.preventDefault();
    const f = e.target, v = Object.fromEntries(new FormData(f)), kind = f.dataset.form;
    if (kind === 'med') {
      if (!v.name.trim()) return toast('Bitte gib einen Namen ein.');
      if (v.since && v.until && v.until < v.since) return toast('Das Ende liegt vor dem Beginn.');
      const m = { id: editMed === 'new' ? newId() : editMed, name: v.name.trim(), dose: v.dose.trim(), when: v.when.trim(), complex: v.complex === 'on', parts: compRead(f), per: v.per.trim(), since: v.since, until: v.until };
      const i = state.meds.findIndex(x => x.id === m.id);
      if (i < 0) state.meds.push(m); else state.meds[i] = m;
      editMed = null; saveMeds(); render(true);
    }
    if (kind === 'metric' && v.name.trim()) {
      state.metrics.push({ id: newId(), name: v.name.trim(), group: 'symptom', good: false, low: 'keine', high: 'sehr stark', active: true });
      saveMetrics(); render(); toast('Hinzugefügt.');
    }
    if (kind === 'cloud') {
      const repo = v.repo.trim().replace(/^https:\/\/github\.com\//, '').replace(/(\.git)?\/?$/, '');
      if (!/^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/.test(repo)) return toast('Schreibe das Repository als name/repository.');
      if (v.pass !== v.pass2) return toast('Die Passwörter sind verschieden.');
      if (v.pass.length < 12) return toast('Das Passwort braucht mindestens 12 Zeichen.');
      if (!(window.crypto && crypto.subtle)) return toast('Dafür muss die App über https geöffnet werden.');
      const cloud = { repo, token: v.token.trim(), pass: v.pass }, btn = $('button.main', f);
      btn.disabled = true; btn.textContent = 'Verbindet …';
      try {
        state = Core.merge(state, await Core.sync(cloud, () => state));
        write(KEY, state);
        local.cloud = cloud; local.syncedAt = Date.now(); syncError = ''; saveLocal();
        render(); toast('Verbunden und abgeglichen.');
      } catch (err) { btn.disabled = false; btn.textContent = 'Verbinden'; toast(err.message); }
    }
  });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') { if (syncTimer && local.cloud) sync(); return; }
    const t = today();
    if (t !== lastToday) {
      if (day === lastToday) day = t;
      if (report.to === lastToday) report = { from: Core.addDays(t, -29), to: t };
      lastToday = t;
      refresh();
    }
    sync();
  });
  // Ein zweites Fenster hat gespeichert: dessen Stand übernehmen, statt ihn später zu überschreiben.
  addEventListener('storage', e => {
    if (e.key !== KEY || !e.newValue) return;
    try { state = Core.merge(state, Core.clean(JSON.parse(e.newValue))); } catch { return; }
    refresh();
  });

  render();
  if (location.protocol.startsWith('http') && 'serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  sync();
})();
