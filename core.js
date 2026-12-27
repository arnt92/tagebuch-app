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
        id: m.id, name: str(m.name, 120), dose: str(m.dose, 80), when: str(m.when, 120), complex: m.complex === true,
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

  return { defaults, iso, parse, addDays, validDay, clean, merge, filled, valueOf, stats, encrypt, decrypt, sync, Pdf };
})();
