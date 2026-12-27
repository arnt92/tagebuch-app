/* Datenmodell, Zusammenführen, Verschlüsselung, GitHub-Abgleich und PDF. Ohne Bezug zur Oberfläche. */
'use strict';
const Core = (() => {
  const DAY = /^\d{4}-\d{2}-\d{2}$/;
  const ID = /^[a-z0-9_-]{1,40}$/;
  const RESERVED = new Set(['__proto__', 'constructor', 'prototype', 'puls']);
  const validId = v => typeof v === 'string' && ID.test(v) && !RESERVED.has(v);
  const M = (id, name, group, good, low, high) => ({ id, name, group, good, low, high, active: true });

  const defaults = () => ({
    version: 1,
    days: {},
    metrics: [
      M('energie', 'Energie', 'allgemein', true, 'leer', 'voll'),
      M('schlaf', 'Schlaf', 'allgemein', true, 'schlecht', 'erholsam'),
      M('stimmung', 'Stimmung', 'allgemein', true, 'gedrückt', 'gut'),
      M('stress', 'Stress', 'allgemein', false, 'keiner', 'sehr stark'),
      M('schmerzen', 'Schmerzen insgesamt', 'allgemein', false, 'keine', 'sehr stark'),
      M('belastung', 'Belastung am Tag', 'allgemein', false, 'keine', 'sehr hoch'),
      M('fatigue', 'Erschöpfung (Fatigue)', 'symptom', false, 'keine', 'sehr stark'),
      M('pem', 'Verschlechterung nach Belastung (PEM)', 'symptom', false, 'keine', 'sehr stark'),
      M('brainfog', 'Konzentration und Gedächtnis (Brain Fog)', 'symptom', false, 'klar', 'sehr gestört'),
      M('atemnot', 'Kurzatmigkeit', 'symptom', false, 'keine', 'sehr stark'),
      M('husten', 'Husten', 'symptom', false, 'keiner', 'sehr stark'),
      M('kopf', 'Kopfschmerzen', 'symptom', false, 'keine', 'sehr stark'),
      M('muskel', 'Muskel- und Gelenkschmerzen', 'symptom', false, 'keine', 'sehr stark'),
      M('herz', 'Herzklopfen oder Herzrasen', 'symptom', false, 'keins', 'sehr stark'),
      M('schwindel', 'Schwindel', 'symptom', false, 'keiner', 'sehr stark'),
      M('geruch', 'Geruch oder Geschmack gestört', 'symptom', false, 'normal', 'sehr gestört')
    ],
    metricsAt: 0,
    meds: [],
    medsAt: 0
  });

  const pad = n => String(n).padStart(2, '0');
  const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const parse = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d, 12); };
  const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return iso(d); };
  const validDay = s => typeof s === 'string' && DAY.test(s) && iso(parse(s)) === s;
  const stamp = v => (Number.isFinite(v) && v >= 0 ? v : 0);
  const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');

  /* Prüft fremde Daten (Sicherungsdatei, GitHub) und übernimmt nur bekannte Felder. */
  function clean(raw) {
    if (!raw || typeof raw !== 'object' || raw.version !== 1 || !raw.days || typeof raw.days !== 'object' ||
        !Array.isArray(raw.metrics) || !Array.isArray(raw.meds)) throw new Error('Das ist keine Sicherung dieser App.');
    const out = { version: 1, days: {}, metrics: [], metricsAt: stamp(raw.metricsAt), meds: [], medsAt: stamp(raw.medsAt) };
    const seen = new Set();
    for (const m of raw.metrics) {
      if (!m || !validId(m.id) || seen.has(m.id) || !str(m.name, 80).trim()) continue;
      seen.add(m.id);
      out.metrics.push({
        id: m.id, name: str(m.name, 80), group: m.group === 'allgemein' ? 'allgemein' : 'symptom',
        good: m.good === true, low: str(m.low, 30), high: str(m.high, 30), active: m.active !== false
      });
    }
    if (!out.metrics.length) throw new Error('Die Sicherung ist unvollständig.');
    for (const [day, e] of Object.entries(raw.days)) {
      if (!validDay(day) || !e || typeof e !== 'object') continue;
      const values = {};
      for (const [k, v] of Object.entries(e.values || {})) {
        if (validId(k) && Number.isInteger(v) && v >= 0 && v <= 10) values[k] = v;
      }
      const pulse = Number.isInteger(e.pulse) && e.pulse >= 20 && e.pulse <= 250 ? e.pulse : null;
      out.days[day] = { values, pulse, note: str(e.note, 5000), at: stamp(e.at) };
    }
    const medIds = new Set();
    for (const m of raw.meds) {
      if (!m || !validId(m.id) || medIds.has(m.id) || !str(m.name, 120).trim()) continue;
      medIds.add(m.id);
      out.meds.push({
        id: m.id, name: str(m.name, 120), dose: str(m.dose, 80), when: str(m.when, 120), complex: m.complex === true, parts: str(m.parts, 4000), per: str(m.per, 60),
        since: validDay(m.since) ? m.since : '', until: validDay(m.until) ? m.until : ''
      });
    }
    return out;
  }

  /* Je Tag gewinnt der zuletzt geänderte Stand; Listen gewinnen als Ganzes. */
  function merge(a, b) {
    const days = { ...a.days };
    for (const [day, e] of Object.entries(b.days)) if (!days[day] || e.at > days[day].at) days[day] = e;
    const m = b.metricsAt > a.metricsAt ? b : a;
    const d = b.medsAt > a.medsAt ? b : a;
    return { version: 1, days, metrics: m.metrics, metricsAt: m.metricsAt, meds: d.meds, medsAt: d.medsAt };
  }

  const filled = e => !!e && (Object.keys(e.values).length > 0 || e.pulse != null || e.note.trim() !== '');
  const valueOf = (e, id) => (!e ? null : id === 'puls' ? e.pulse : e.values[id] ?? null);

  function stats(state, id, from, to) {
    const v = Object.keys(state.days).filter(d => d >= from && d <= to)
      .map(d => valueOf(state.days[d], id)).filter(x => x != null);
    if (!v.length) return null;
    return { n: v.length, avg: v.reduce((x, y) => x + y, 0) / v.length, min: Math.min(...v), max: Math.max(...v) };
  }

  /* ---------- Packungstext auswerten ---------- */
  const UNIT = '(?:mg|µg|μg|ug|mcg|g|ml|I\\.?\\s?E\\.?|IU|%)';
  const AMOUNT = new RegExp(`\\d+(?:[.,]\\d+)*\\s?${UNIT}(?:\\s?/\\s?(?:\\d+\\s?)?(?:ml|g|Tablette|Kapsel))?(?![a-zäöü])`, 'i');
  const NOT_NAME = /tablette|kapsel|dragee|tropfen|lösung|salbe|creme|filmtab|stück|\bst\b|packung|wirkstoff|zutaten|inhaltsstoff|zusammensetzung|enthält|anwendung|einnehmen|einnahme|verzehr|apotheke|pzn|ch\.?-?b|verwendbar|haltbar|gmbh|\bag\b|pharma|kinder|nahrungsergänzung|arzneimittel|mindestens|täglich|zum |zur /i;
  const PARTS = /^.*?(?:wirkstoffe?|zutaten|inhaltsstoffe?|zusammensetzung|enthält|enthalten)\b[^:]{0,40}:?\s*/i;
  const STOP = /verzehr|einnahme|einnehmen|anwendung|hinweis|aufbewahr|lagern|haltbar|verwendbar|hersteller|gmbh|apotheke|packungsbeilage|pzn|ch\.?-?b|unzugänglich|nahrungsergänzung|^\d+\s*(?:film|hart|weich)?(?:tablette|kapsel|stück)/i;
  /* Eine Mengenangabe zählt nur, wenn sie vollständig aussieht: „00 mg“ ist ein abgeschnittenes „400 mg“. */
  const amount = t => {
    const m = t.match(AMOUNT);
    return m && !/^0(?![.,]\d*[1-9])/.test(m[0]) && !/(?:^|\s)\d[\d.,]*\s*$/.test(t.slice(0, m.index)) ? m[0] : '';
  };
  /* Zeilen mit Schrifthöhe -> Vorschläge. Im Zweifel bleibt ein Feld leer; Einnahmezeiten werden nie geraten. */
  function parsePackage(lines) {
    const all = lines.map(l => ({ ...l, text: l.text.replace(/[|_~«»©®™*]+/g, ' ').replace(/\s+/g, ' ').replace(/(\d\s?)[uμ]g\b/g, '$1µg').trim() }))
      .filter(l => l.text && l.conf >= 40);
    const at = all.findIndex(l => PARTS.test(l.text) && !STOP.test(l.text));
    let end = at < 0 ? -1 : at + 1;
    while (at >= 0 && end < all.length && end < at + 30 && !STOP.test(all[end].text)) end++;
    const inside = i => at >= 0 && i >= at && i < end;
    const listed = all.filter(l => l.conf >= 70 && !STOP.test(l.text) && !PARTS.test(l.text) && amount(l.text) && /^[^\d]*[a-zäöü]{3,}/i.test(l.text));
    const text = all.map(l => l.text).join('\n');
    const complex = /komplex|complex|\d+\s+(?:vitamine|mineralstoffe|wirkstoffe)/i.test(text) || listed.length > 2 || listed.filter(l => inside(all.indexOf(l))).length > 1;
    const best = all.filter((l, i) => !inside(i) && l.conf >= 70 && (l.text.match(/[a-zäöüß]/gi) || []).length >= 4 && !NOT_NAME.test(l.text) &&
      !(at < 0 && listed.length > 2 && listed.includes(l))).reduce((a, l) => (!a || l.height > a.height * 1.05 ? l : a), null);
    let parts = [];
    if (at >= 0) parts = [all[at].text.replace(PARTS, ''), ...all.slice(at + 1, end).filter(l => l.conf >= 60).map(l => l.text)].filter(Boolean);
    else if (listed.length > 2) parts = listed.filter(l => l !== best).map(l => l.text);
    let dose = '';
    if (!complex) {
      const found = new Set(all.filter(l => l.conf >= 80).map(l => amount(l.text)).filter(Boolean));
      dose = (best && best.conf >= 80 && amount(best.text)) || (found.size === 1 ? [...found][0] : '');
    }
    // Mehrzeilige Namen: ähnlich große Zeilen direkt darunter gehören dazu („VITAMIN“ + „STACK“).
    if (best && best.y0 != null && !amount(best.text)) {
      let last = best;
      for (const l of all) {
        if (l === best || l.y0 == null || l.conf < 70 || NOT_NAME.test(l.text) || amount(l.text) || !/^[^\d]*[a-zäöü]{3}/i.test(l.text)) continue;
        const mid = (l.x0 + l.x1) / 2, gap = l.y0 - last.y1;
        if (l.height >= best.height * .6 && gap > -.2 * best.height && gap < best.height && mid > best.x0 && mid < best.x1) { best.text += ' ' + l.text; last = l; }
      }
    }
    const cut = best ? best.text.match(AMOUNT) : null;
    const name = best ? (cut ? best.text.replace(cut[0], '').replace(/[\s\d.,]+$/, '') : best.text).replace(/^[^a-z0-9äöü]+/i, '').trim() : '';
    const nice = name === name.toUpperCase() ? name.replace(/[A-ZÄÖÜ]{4,}/g, w => w[0] + w.slice(1).toLowerCase()) : name;
    return { name: nice.slice(0, 120), dose, parts: parts.join('\n').slice(0, 2000), complex, text,
      score: all.filter(l => l.conf >= 70).reduce((n, l) => n + l.text.length * l.conf / 100, 0) };
  }
  /* Zwei Lesedurchgänge: der bessere zählt, widersprüchliche Dosen werden verworfen. */
  function agree(a, b) {
    const [x, y] = a.score >= b.score ? [a, b] : [b, a], flat = t => t.replace(/\s/g, '').toLowerCase();
    const conflict = !!x.dose && !!y.dose && flat(x.dose) !== flat(y.dose);
    return { ...x, name: x.name || y.name, parts: x.parts || y.parts, complex: x.complex || y.complex,
      dose: conflict || x.complex || y.complex ? '' : x.dose || y.dose };
  }

  /* ---------- Zusammensetzung ---------- */
  /* Gespeichert als Text, je Zeile „Name | Menge | NRV“. Ältere Zeilen ohne Striche bleiben lesbar. */
  const partRows = parts => (parts || '').split('\n').map(s => s.trim()).filter(Boolean).map(s => {
    if (s.includes('|')) { const [name, amt, nrv] = s.split('|').map(x => x.trim()); return { name, amount: amt || '', nrv: nrv || '' }; }
    const a = amount(s);
    return a && s.endsWith(a) ? { name: s.slice(0, -a.length).trim() || s, amount: s.length > a.length ? a : '', nrv: '' } : { name: s, amount: '', nrv: '' };
  });
  const partText = rows => rows.map(r => [r.name, r.amount, r.nrv].map(x => (x || '').replace(/[|\n]/g, ' ').trim()))
    .filter(r => r.some(Boolean)).map(r => r.join(' | ')).join('\n');

  /* Referenzmengen für 100 % NRV nach Verordnung (EU) Nr. 1169/2011, Anhang XIII. */
  const REF = { 'Vitamin A': [800, 'µg'], 'Vitamin D': [5, 'µg'], 'Vitamin E': [12, 'mg'], 'Vitamin K': [75, 'µg'], 'Vitamin C': [80, 'mg'],
    'Vitamin B1': [1.1, 'mg'], Thiamin: [1.1, 'mg'], 'Vitamin B2': [1.4, 'mg'], Riboflavin: [1.4, 'mg'], 'Vitamin B3': [16, 'mg'], Niacin: [16, 'mg'],
    'Vitamin B5': [6, 'mg'], Pantothensäure: [6, 'mg'], 'Vitamin B6': [1.4, 'mg'], 'Vitamin B12': [2.5, 'µg'], Folsäure: [200, 'µg'], Biotin: [50, 'µg'],
    Kalium: [2000, 'mg'], Chlorid: [800, 'mg'], Calcium: [800, 'mg'], Phosphor: [700, 'mg'], Magnesium: [375, 'mg'], Eisen: [14, 'mg'], Zink: [10, 'mg'],
    Kupfer: [1, 'mg'], Mangan: [2, 'mg'], Fluorid: [3.5, 'mg'], Selen: [55, 'µg'], Chrom: [40, 'µg'], Molybdän: [50, 'µg'], Jod: [150, 'µg'] };
  const PLAIN = Object.keys(REF).filter(k => !k.startsWith('Vitamin'));
  /* Liefert die bekannten Nährstoffe einer Zeile mit Position des Namensendes. */
  function nutrients(t) {
    const hits = [];
    for (const m of t.matchAll(/[vy]?itamin\s*([A-EK])\s?([0-9IlZY]{0,2})(?![a-zäöü])/gi)) {
      const letter = m[1].toUpperCase(), digits = letter === 'B' ? m[2].replace(/[IlY]/g, '1').replace(/Z/g, '2') : '';
      hits.push({ name: `Vitamin ${letter}${digits}`, end: m.index + m[0].length - (letter === 'B' ? 0 : m[2].length) });
    }
    for (const k of PLAIN) { const i = t.toLowerCase().indexOf(k.toLowerCase()); if (i >= 0) hits.push({ name: k, end: i + k.length }); }
    return hits;
  }
  /* Wörter mit Position -> Zeilen; folgt auch leicht schiefen Zeilen von links nach rechts. */
  function toRows(words) {
    const rows = [];
    for (const w of words.filter(x => x.conf >= 25 && /[a-z0-9äöüµ%]/i.test(x.text)).sort((a, b) => a.x0 - b.x0)) {
      const h = w.y1 - w.y0, yc = (w.y0 + w.y1) / 2;
      let hit = null, near = Infinity;
      for (const r of rows) {
        const d = Math.abs(yc - r.yc);
        if (d < .55 * Math.max(h, r.h) && w.x0 > r.x1 - r.h * .9 && w.x0 > r.words[r.words.length - 1].x0 && d < near) { hit = r; near = d; }
      }
      if (hit) { hit.words.push(w); hit.x1 = w.x1; hit.yc = yc; hit.h = Math.max(h, hit.h * .8); }
      else rows.push({ words: [w], x0: w.x0, x1: w.x1, yc, h, y: yc });
    }
    return rows;
  }
  const FUZZY = /(\d)\s*[.,]?\s*(?:[uμµyvpjfhıHU][gq9]|[jy][ıi]g)(?![a-zäöü])/g; // „µg“ wird oft als yg, vg oder ug gelesen
  function readRow(row) {
    const t = row.words.map(w => w.text).join(' ').replace(/[|¦‘’'"“”„;*{}\[\]]/g, ' ').replace(FUZZY, '$1 µg').replace(/(\d)\s*[.,]?\s*mg/g, '$1 mg').replace(/\s+/g, ' ').trim();
    if (t.length > 70 || STOP.test(t)) return null;
    const known = nutrients(t);
    if (known.length > 1) return null;
    let name, rest;
    if (known.length) { name = known[0].name; rest = t.slice(known[0].end); }
    else {
      const m = t.match(/^[^a-zäöü]*([a-zäöü][a-zäöüß0-9 .,()\/-]*?[a-zäöü0-9)])\s+(\d+(?:[.,]\d+)?\s*(?:mg|µg|g|I\.?\s?E\.?|KBE)\b.*)$/i);
      if (!m || (m[1].match(/[a-zäöüß]/gi) || []).length < 4 || /pro |portion|nrv|inhalt|netto/i.test(m[1])) return null;
      name = m[1]; rest = m[2];
    }
    // Ohne Lookbehind, weil ältere Safari-Versionen das nicht verstehen und dann die ganze App nicht startet.
    const nums = [...rest.matchAll(/(^|[^\d.,])(\d{1,4}(?:[.,]\d{1,3})?)(?!\d|[.,]\d)(?:\s*(mg|µg|g(?![a-z])|I\.?\s?E\.?|KBE))?(?:\s*(NE\b|RE\b|[aα]\s?-?\s?TE\b))?/g)]
      .map(m => ({ raw: m[2], v: Number(m[2].replace(',', '.')), unit: m[3] || '', tail: (m[4] || '').replace(/^[aα]\s?-?\s?/, 'α-').replace(/\s/g, '') }));
    if (!nums.length && !(known.length && t.length <= 25)) return null;
    const last = nums[nums.length - 1];
    const nrv = last && !last.unit && /^\d+$/.test(last.raw) ? last : null;
    return { name, known: !!known.length, nums: nrv ? nums.slice(0, -1) : nums, nrv: nrv ? nrv.v : null, y: row.y, h: row.h, x0: row.x0, x1: row.x1 };
  }
  const tableRows = words => toRows(words).map(readRow).filter(Boolean);
  /* Bereich der Tabelle für die vergrößerten Durchgänge. */
  function tableBox(words) {
    const rows = tableRows(words).filter(r => r.known || r.nums.some(n => n.unit));
    if (rows.length < 2) return null;
    const h = rows.map(r => r.h).sort((a, b) => a - b)[rows.length >> 1];
    return { x0: Math.min(...rows.map(r => r.x0)) - 2 * h, x1: Math.max(...rows.map(r => r.x1)) + 3 * h,
      y0: Math.min(...rows.map(r => r.y)) - 4 * h, y1: Math.max(...rows.map(r => r.y)) + 3 * h };
  }
  const top = list => {
    const n = new Map();
    list.forEach(x => n.set(x, (n.get(x) || 0) + 1));
    return [...n].sort((a, b) => b[1] - a[1])[0] || [null, 0];
  };
  /* Mehrere Lesedurchgänge -> eine Tabelle. Eine Menge wird nur übernommen, wenn sie zum %-NRV-Wert passt
     oder in mindestens zwei Durchgängen gleich gelesen wurde. Sonst bleibt sie leer (sure: false). */
  function readTable(passes) {
    const groups = [];
    passes.forEach((words, p) => tableRows(words).forEach(r => {
      const g = groups.find(x => Math.abs(x.y - r.y) < .6 * Math.max(x.h, r.h) && !x.rows.some(o => o.p === p));
      if (g) g.rows.push({ ...r, p }); else groups.push({ y: r.y, h: r.h, rows: [{ ...r, p }] });
    }));
    const out = [], unsure = [];
    for (const g of groups.sort((a, b) => a.y - b.y)) {
      const names = g.rows.some(r => r.known) ? g.rows.filter(r => r.known) : g.rows;
      let best = null;
      for (const name of new Set(names.map(r => r.name))) {
        const votes = names.filter(r => r.name === name).length, ref = REF[name];
        const nums = g.rows.flatMap(r => r.nums), nrvs = g.rows.map(r => r.nrv).filter(n => n != null);
        let found = null;
        if (ref) for (const a of nums) for (const n of nrvs) {
          if (a.unit && a.unit !== ref[1]) continue;
          if (Math.abs(a.v / ref[0] * 100 - n) > 1) continue;
          const weight = nums.filter(x => x.raw === a.raw).length + nrvs.filter(x => x === n).length;
          if (!found || weight > found.weight) found = { raw: a.raw, unit: ref[1], nrv: n, weight };
        }
        const score = votes + (found ? 10 : 0);
        if (!best || score > best.score) best = { name, votes, found, nums, nrvs, score };
      }
      if (!best.found && best.votes < 2) {
        unsure.push({ name: best.name, amount: '', nrv: '', sure: false, y: g.y });
        continue;
      }
      const tail = raw => top(best.nums.filter(x => x.raw === raw && x.tail).map(x => x.tail))[0];
      const put = (raw, unit) => [raw, unit, tail(raw)].filter(Boolean).join(' ');
      let row;
      if (best.found) row = { name: best.name, amount: put(best.found.raw, best.found.unit), nrv: String(best.found.nrv), sure: true };
      else {
        const [a, n] = top(best.nums.filter(x => x.unit).map(x => x.raw + '\n' + x.unit)), [v, m] = top(best.nrvs);
        const clash = REF[best.name] && n > 1 && m > 1; // beides klar gelesen, passt aber nicht zusammen
        row = { name: best.name, amount: n > 1 && !clash ? put(...a.split('\n')) : '', nrv: m > 1 && !clash ? String(v) : '', sure: n > 1 && !clash };
      }
      if (!out.some(r => r.name === row.name)) out.push({ ...row, y: g.y });
    }
    // Keine Zeile still verlieren: einmal gelesene Namen innerhalb der Tabelle und auffällige Lücken werden markiert.
    const ys = out.map(r => r.y), gaps = ys.slice(1).map((y, i) => y - ys[i]).sort((a, b) => a - b), step = gaps[gaps.length >> 1] || 0;
    for (const u of unsure) if (step && u.y > ys[0] - 1.5 * step && u.y < ys[ys.length - 1] + 1.5 * step && !out.some(r => r.name === u.name)) out.push(u);
    out.sort((a, b) => a.y - b.y);
    if (gaps.length > 2) for (let i = out.length - 1; i > 0; i--) {
      const missing = Math.round((out[i].y - out[i - 1].y) / step) - 1;
      if (missing > 0 && missing < 5) out.splice(i, 0, ...Array.from({ length: missing }, () => ({ name: '', amount: '', nrv: '', sure: false })));
    }
    const all = passes.map(w => toRows(w).map(r => r.words.map(x => x.text).join(' ')).join('\n')).join('\n');
    const per = all.match(/\bpro\s+(portion\s*\([^)\n]{2,30}\)|(?:\d+\s+)?(?:kapseln?|tabletten?|tagesdosis|tagesportion|portion))/i);
    return { rows: out.map(({ y, ...r }) => r), per: per ? per[1].replace(/\s+/g, ' ') : '' };
  }
  /* Zutatentext ohne Tabelle -> einzelne Einträge; Kommas in Klammern und Zahlen trennen nicht. */
  function splitParts(text) {
    const s = text.replace(/-\n(?=[a-zäöü])/g, '').replace(/\n/g, ' '), items = [];
    let depth = 0, cur = '';
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (c === '(') depth++;
      if (c === ')' && depth) depth--;
      if (c === ',' && !depth && !/\d/.test(s[i + 1] || '')) { items.push(cur); cur = ''; } else cur += c;
    }
    return [...items, cur].map(x => x.trim().replace(/\.$/, '')).filter(x => /[a-zäöü]{3}/i.test(x)).slice(0, 60);
  }

  /* ---------- Verschlüsselung ---------- */
  const b64 = bytes => {
    let s = '';
    for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192));
    return btoa(s);
  };
  const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  const ITER = 600000;
  const keyCache = new Map();

  async function keyFor(pass, salt) {
    const id = b64(salt) + pass;
    if (!keyCache.has(id)) {
      const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, ['deriveKey']);
      keyCache.set(id, await crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: ITER },
        base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']));
    }
    return keyCache.get(id);
  }
  async function encrypt(obj, pass, saltB64) {
    const salt = saltB64 ? unb64(saltB64) : crypto.getRandomValues(new Uint8Array(16));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await keyFor(pass, salt),
      new TextEncoder().encode(JSON.stringify(obj)));
    return JSON.stringify({ format: 'symptomtagebuch-aes-gcm-1', salt: b64(salt), iv: b64(iv), data: b64(new Uint8Array(data)) });
  }
  async function decrypt(text, pass) {
    let box;
    try { box = JSON.parse(text); } catch { box = null; }
    if (!box || box.format !== 'symptomtagebuch-aes-gcm-1') throw new Error('Die Datei auf GitHub stammt nicht von dieser App.');
    let plain;
    try {
      plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(box.iv) }, await keyFor(pass, unb64(box.salt)), unb64(box.data));
    } catch { throw new Error('Das Verschlüsselungs-Passwort passt nicht zu den Daten auf GitHub.'); }
    return { state: clean(JSON.parse(new TextDecoder().decode(plain))), salt: box.salt };
  }

  /* ---------- GitHub ---------- */
  const FILE = 'tagebuch.verschluesselt.json';
  async function gh(cfg, path, opt = {}) {
    let r;
    try {
      r = await fetch(`https://api.github.com/repos/${cfg.repo}${path}`, {
        method: opt.method || 'GET', body: opt.body, cache: 'no-store',
        headers: { Accept: opt.raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json', Authorization: `Bearer ${cfg.token}` }
      });
    } catch { throw new Error('Keine Verbindung zu GitHub.'); }
    if (r.status === 401) throw new Error('GitHub lehnt den Zugangsschlüssel ab. Vielleicht ist er abgelaufen.');
    if (r.status === 403 || r.status === 429) throw new Error('GitHub verweigert den Zugriff. Prüfe die Rechte des Schlüssels.');
    return r;
  }
  function same(a, b) {
    const flat = s => JSON.stringify([Object.keys(s.days).sort().map(d => [d, s.days[d].at]), s.metricsAt, s.medsAt]);
    return flat(a) === flat(b);
  }
  /* Holt den Stand, führt ihn mit dem aktuellen lokalen Stand zusammen und schreibt ihn zurück. */
  async function sync(cfg, getState) {
    const repo = await gh(cfg, '');
    if (repo.status === 404) throw new Error('Speicher nicht gefunden. Prüfe Name und Rechte des Schlüssels.');
    if (!repo.ok) throw new Error(`GitHub meldet Fehler ${repo.status}.`);
    if ((await repo.json()).private !== true) throw new Error('Dieser Speicher ist öffentlich. Bitte nimm einen privaten.');
    for (let attempt = 0; attempt < 3; attempt++) {
      const meta = await gh(cfg, `/contents/${FILE}`);
      let sha, salt, remote = null;
      if (meta.ok) {
        sha = (await meta.json()).sha;
        const blob = await gh(cfg, `/git/blobs/${sha}`, { raw: true });
        if (!blob.ok) throw new Error(`GitHub meldet Fehler ${blob.status}.`);
        const got = await decrypt(await blob.text(), cfg.pass);
        remote = got.state; salt = got.salt;
      } else if (meta.status !== 404) throw new Error(`GitHub meldet Fehler ${meta.status}.`);
      const merged = remote ? merge(getState(), remote) : getState();
      if (remote && same(merged, remote)) return merged;
      const body = { message: 'Tagebuch aktualisiert', content: btoa(await encrypt(merged, cfg.pass, salt)) };
      if (sha) body.sha = sha;
      const put = await gh(cfg, `/contents/${FILE}`, { method: 'PUT', body: JSON.stringify(body) });
      if (put.ok) return merged;
      if (put.status !== 409 && put.status !== 422) throw new Error(`Speichern auf GitHub fehlgeschlagen (${put.status}).`);
    }
    throw new Error('GitHub war gerade beschäftigt. Bitte später noch einmal.');
  }

  /* ---------- PDF (A4, Helvetica) ---------- */
  function Pdf() {
    const W = 595, H = 842, pages = [];
    let out;
    const ctx = document.createElement('canvas').getContext('2d');
    const special = { '€': 128, '‚': 130, '„': 132, '…': 133, '‘': 145, '’': 146, '“': 147, '”': 148, '•': 149, '–': 150, '—': 151 };
    const enc = s => [...s.normalize('NFC')].map(c => {
      const n = special[c] || c.codePointAt(0);
      if (n > 255 || n < 32 || (n > 126 && n < 160 && !special[c])) return '?';
      return n > 126 ? '\\' + n.toString(8) : '\\()'.includes(c) ? '\\' + c : c;
    }).join('');
    const width = (s, size, bold) => { ctx.font = `${bold ? 'bold ' : ''}${size}px Helvetica, Arial`; return ctx.measureText(s).width; };
    return {
      W, H,
      page() { out = []; pages.push(out); },
      color(r, g, b) { out.push(`${r} ${g} ${b} rg ${r} ${g} ${b} RG`); },
      text(s, x, y, size = 10, bold = false) { out.push(`BT /${bold ? 'F2' : 'F1'} ${size} Tf ${x.toFixed(1)} ${(H - y).toFixed(1)} Td (${enc(s)}) Tj ET`); },
      line(points, w = 1) { out.push(`${w} w ` + points.map(([x, y], i) => `${x.toFixed(1)} ${(H - y).toFixed(1)} ${i ? 'l' : 'm'}`).join(' ') + ' S'); },
      rect(x, y, w, h) { out.push(`${x.toFixed(1)} ${(H - y - h).toFixed(1)} ${w.toFixed(1)} ${h.toFixed(1)} re f`); },
      wrap(s, max, size = 10, bold = false) {
        const lines = [];
        for (const para of s.split(/\r?\n/)) {
          let cur = '';
          for (let word of para.split(/\s+/)) {
            while (width(word, size, bold) > max) {
              let n = word.length - 1;
              while (n > 1 && width(word.slice(0, n), size, bold) > max) n--;
              if (cur) { lines.push(cur); cur = ''; }
              lines.push(word.slice(0, n)); word = word.slice(n);
            }
            const next = cur ? cur + ' ' + word : word;
            if (width(next, size, bold) > max) { lines.push(cur); cur = word; } else cur = next;
          }
          lines.push(cur);
        }
        return lines;
      },
      footer(fn) { pages.forEach((p, i) => { out = p; fn(i + 1, pages.length); }); },
      build() {
        const objs = ['<< /Type /Catalog /Pages 2 0 R >>',
          `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${5 + i * 2} 0 R`).join(' ')}] >>`,
          '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
          '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>'];
        pages.forEach((p, i) => {
          const s = p.join('\n');
          objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${6 + i * 2} 0 R >>`);
          objs.push(`<< /Length ${s.length} >>\nstream\n${s}\nendstream`);
        });
        let doc = '%PDF-1.4\n';
        const off = objs.map((o, i) => { const at = doc.length; doc += `${i + 1} 0 obj\n${o}\nendobj\n`; return at; });
        const xref = doc.length;
        doc += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + off.map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('');
        return doc + `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
      }
    };
  }

  return { defaults, iso, parse, addDays, validDay, clean, merge, filled, valueOf, stats, encrypt, decrypt, sync, parsePackage, agree, partRows, partText, readTable, tableBox, splitParts, Pdf };
})();
