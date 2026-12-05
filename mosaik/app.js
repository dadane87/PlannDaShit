import * as E from './engine.js';
import { SHAPES, textShape, imageMask } from './shapes.js';
import * as F from './flip.js';
import * as MOR from './morph.js';
import * as R from './reel.js';
import * as ST from './stills.js';

/* ── Hilfen ─────────────────────────────────────────── */
const $ = (s, r = document) => r.querySelector(s);
function h(tag, attrs, ...kids) {
  const n = document.createElement(tag);
  if (attrs) for (const k in attrs) {
    const v = attrs[k];
    if (v == null || v === false) continue;
    if (k === 'class') n.className = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (k === 'html') n.innerHTML = v;
    else n.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) n.append(c.nodeType ? c : String(c));
  return n;
}
const frame = () => new Promise((r) => requestAnimationFrame(() => r()));
const nf = (v, d = 0) => v.toLocaleString('de-DE', { maximumFractionDigits: d, minimumFractionDigits: d });
const uid = () => Math.random().toString(36).slice(2) + Date.now().toString(36);
const fileKey = (f) => [f.name, f.size, f.lastModified].join('|');
const toBlob = (c, type, q) => new Promise((res) => c.toBlob ? c.toBlob(res, type, q) : res(null));
function toast(msg, ms = 2600) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('on');
  clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('on'), ms);
}

/* ── Einstellungen ─────────────────────────────────── */
const FORMATS = [['auto', 'Passend'], ['1:1', 'Quadrat 1:1'], ['4:5', 'Hoch 4:5'], ['3:4', 'Hoch 3:4'], ['2:3', 'Hoch 2:3'],
  ['9:16', 'Hoch 9:16'], ['a-h', 'DIN A hoch'], ['5:4', 'Quer 5:4'], ['4:3', 'Quer 4:3'], ['3:2', 'Quer 3:2'], ['16:9', 'Quer 16:9'], ['a-q', 'DIN A quer']];
const aspectOf = (f) => f === 'a-h' ? Math.SQRT1_2 : f === 'a-q' ? Math.SQRT2 : (([w, hh]) => w / hh)(f.split(':').map(Number));
const RES = [[3000, '3K'], [6000, '6K'], [9000, '9K'], [12000, '12K']];
const BGS = ['#ffffff', '#f3ede2', '#8e8e93', '#1c1c1e', '#000000'];
const DEF = {
  mode: 'raster', res: 6000, seed: 1, stillsLevel: 'mittel',
  filter: { range: 'all', from: '', to: '', off: [] },
  raster: { format: 'auto', autoCols: true, cols: 8, sort: 'zufall', big: 0, gap: 0.04, radius: 0, bg: '#ffffff' },
  form: { format: 'auto', shape: 'herz', text: 'LOVE', cols: 36, sort: 'zufall', threshold: 0.5, invert: false, gap: 0.06, radius: 0.12, bg: '#ffffff' },
  flip: { src: 'fotos', order: 'datum', fps: 8, format: '4:5', fit: 'fill', fade: false, date: true, loops: 1, bg: '#000000', out: 'video', vres: 1080,
    vper: 12, mdur: 1.2, mhold: 0.6, mloop: true, morder: 'auswahl', paper: false, sound: true, life: 0.6, thumb: true },
  reel: { style: 'pop', len: 30, title: '', date: true, music: true, vres: 1080 },
  haupt: { format: 'auto', cols: 60, variety: 0.5, spacing: 2, color: 0.3, alpha: 0.12, gap: 0, radius: 0, bg: '#ffffff' },
};
function loadSettings() {
  let s = {};
  try { s = JSON.parse(localStorage.getItem('mosaik-settings') || '{}'); } catch (e) {}
  const o = { ...DEF, ...s };
  for (const m of ['raster', 'form', 'haupt', 'flip', 'reel', 'filter']) o[m] = { ...DEF[m], ...(s[m] || {}) };
  return o;
}
const S = loadSettings();
function save() { try { localStorage.setItem('mosaik-settings', JSON.stringify(S)); } catch (e) {} }

/* ── Speicher (IndexedDB) ──────────────────────────── */
const idb = {
  db: null,
  open() {
    if (this.db !== null) return Promise.resolve(this.db);
    return new Promise((res) => {
      try {
        const r = indexedDB.open('mosaik', 1);
        r.onupgradeneeded = () => { r.result.createObjectStore('tiles', { keyPath: 'id' }); r.result.createObjectStore('meta'); };
        r.onsuccess = () => res(this.db = r.result);
        r.onerror = () => res(this.db = false);
      } catch (e) { res(this.db = false); }
    });
  },
  async run(store, mode, fn) {
    const db = await this.open(); if (!db) return null;
    return new Promise((res) => {
      try {
        const t = db.transaction(store, mode), req = fn(t.objectStore(store));
        t.oncomplete = () => res(req && 'result' in req ? req.result : null);
        t.onerror = t.onabort = () => res(null);
      } catch (e) { res(null); }
    });
  },
  putTile(t) {
    return this.run('tiles', 'readwrite', (s) => s.put({ id: t.id, key: t.key, order: t.order, size: t.size, blob: t.blob,
      feat: Array.from(t.feat), rgb: t.rgb, hue: t.hue, sat: t.sat, light: t.light, lum: t.lum,
      date: t.date, dateExif: t.dateExif, group: t.group }));
  },
  delTile(id) { return this.run('tiles', 'readwrite', (s) => s.delete(id)); },
  clearTiles() { return this.run('tiles', 'readwrite', (s) => s.clear()); },
  allTiles() { return this.run('tiles', 'readonly', (s) => s.getAll()); },
  setMeta(k, v) { return this.run('meta', 'readwrite', (s) => v == null ? s.delete(k) : s.put(v, k)); },
  getMeta(k) { return this.run('meta', 'readonly', (s) => s.get(k)); },
};

/* ── Bibliothek ────────────────────────────────────── */
const lib = [];             // Kacheln: {id,key,size,bmp,blob,feat,rgb,hue,sat,light,lum,date,dateExif,group,file?,demo?}
let libVer = 0, featFlat = null, featVer = -1, orderCounter = 0;
let act = [], poolVer = 0;  // act = Fotos, die nach Zeitraum/Sammlung ins Mosaik kommen
let groups = [];            // Sammlungen (je Import eine): {id,name,at}
let target = null, targetVer = 0;   // Hauptbild {bmp,w,h,blob,demo}
let mask = null, maskVer = 0;       // eigenes Formbild {img,w,h,blob}

function libFeat() {
  if (featVer !== poolVer) {
    featFlat = new Float32Array(act.length * E.F);
    act.forEach((t, i) => featFlat.set(t.feat, i * E.F));
    featVer = poolVer;
  }
  return featFlat;
}

/* ── Aufnahmedatum aus EXIF (JPEG und HEIC, nur lokal gelesen) ── */
async function exifDate(file) {
  try {
    const buf = new Uint8Array(await file.slice(0, 512 * 1024).arrayBuffer());
    let t = -1;
    for (let i = 0; i < buf.length - 10; i++) {
      if (buf[i] === 0x45 && buf[i + 1] === 0x78 && buf[i + 2] === 0x69 && buf[i + 3] === 0x66 && buf[i + 4] === 0 && buf[i + 5] === 0) { t = i + 6; break; }
    }
    if (t < 0) return null;
    const dv = new DataView(buf.buffer), le = buf[t] === 0x49;
    const u16 = (o) => dv.getUint16(t + o, le), u32 = (o) => dv.getUint32(t + o, le);
    if (u16(2) !== 42) return null;
    const ifd = (off) => {
      const n = u16(off), e = {};
      for (let k = 0; k < n && k < 400; k++) { const p = off + 2 + k * 12; e[u16(p)] = { cnt: u32(p + 4), p: p + 8 }; }
      return e;
    };
    const str = (en) => { const o = en.cnt > 4 ? u32(en.p) : en.p; let r = ''; for (let i = 0; i < en.cnt - 1; i++) r += String.fromCharCode(buf[t + o + i]); return r; };
    const i0 = ifd(u32(4));
    let en = null;
    if (i0[0x8769]) { const ex = ifd(u32(i0[0x8769].p)); en = ex[0x9003] || ex[0x9004]; }
    if (!en) en = i0[0x0132];
    if (!en) return null;
    const m = /^(\d{4}):(\d{2}):(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/.exec(str(en));
    if (!m || m[1] === '0000') return null;
    const d = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]).getTime();
    return isNaN(d) ? null : d;
  } catch (e) { return null; }
}

/* ── Filter: Zeitraum und Sammlungen ──────────────── */
const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
const yearOf = (t) => t.date ? new Date(t.date).getFullYear() : null;
const isoDay = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const groupOf = (t) => t.group || 'g0';
function passes(t) {
  if (t.demo) return true;
  const f = S.filter;
  if (f.off.includes(groupOf(t))) return false;
  if (f.range === 'all') return true;
  if (!t.date) return false;
  if (f.range === 'custom') {
    const a = f.from ? new Date(f.from + 'T00:00:00').getTime() : -Infinity, b = f.to ? new Date(f.to + 'T23:59:59').getTime() : Infinity;
    return t.date >= a && t.date <= b;
  }
  return yearOf(t) === +f.range.slice(2);
}
function applyFilter() {
  act = lib.filter(passes); poolVer++;
}
function filterActive() { return S.filter.range !== 'all' || S.filter.off.some((g) => lib.some((t) => groupOf(t) === g)); }
function groupName(id) { const g = groups.find((x) => x.id === id); return g ? g.name : 'Frühere Auswahl'; }
function autoGroupName(tiles) {
  const ds = tiles.filter((t) => t.dateExif).map((t) => t.date).sort((a, b) => a - b);
  const today = new Date().toLocaleDateString('de-DE');
  if (ds.length < tiles.length * 0.6 || !ds.length) return `Auswahl vom ${today}`;
  const a = new Date(ds[0]), b = new Date(ds[ds.length - 1]);
  if (a.getFullYear() === b.getFullYear()) {
    if (a.getMonth() === b.getMonth()) return `${MONTHS[a.getMonth()]} ${a.getFullYear()}`;
    return `${MONTHS[a.getMonth()]} – ${MONTHS[b.getMonth()]} ${a.getFullYear()}`;
  }
  return `${a.getFullYear()} – ${b.getFullYear()}`;
}
function saveGroups() { idb.setMeta('groups', groups); }
function thumbURL(t) { if (!t.url && t.blob) t.url = URL.createObjectURL(t.blob); return t.url || ''; }

// Bild lesen. Handler werden vor dem Laden gesetzt und es gibt ein Zeitlimit,
// damit ein einzelnes problematisches Foto den Import nie blockiert.
function decode(blob, ms = 25000) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob), img = new Image();
    let fin = false;
    const end = (err) => {
      if (fin) return; fin = true; clearTimeout(timer);
      if (err) { img.onload = img.onerror = null; img.src = ''; URL.revokeObjectURL(url); reject(err); return; }
      resolve({ img, w: img.naturalWidth, h: img.naturalHeight, done() { img.src = ''; URL.revokeObjectURL(url); } });
    };
    const timer = setTimeout(() => end(new Error('Zeitüberschreitung beim Lesen')), ms);
    img.onload = () => (img.naturalWidth ? end() : end(new Error('Bild ist leer')));
    img.onerror = () => end(new Error('Format nicht lesbar'));
    img.decoding = 'async';
    img.src = url;
  });
}
const withTimeout = (p, ms, msg) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error(msg)), ms))]);
function squareOf(w, hh) { const s = Math.min(w, hh); return { sx: (w - s) / 2, sy: hh > w ? (hh - s) * 0.38 : (hh - s) / 2, s }; }
async function toBitmap(c) { try { const b = await createImageBitmap(c); E.free(c); return b; } catch (e) { return c; } }

async function tileFromCanvas(c, size, extra) {
  const f = E.tileFeatures(c, size);
  const blob = await toBlob(c, 'image/jpeg', 0.86);
  const bmp = await toBitmap(c);
  return { id: uid(), size, bmp, blob, url: null, order: orderCounter++, ...f, ...extra };
}
async function tileFromFile(file, size, group) {
  const ex = await withTimeout(exifDate(file), 8000, 'EXIF').catch(() => null);
  const d = await decode(file);
  let c, T;
  const ow = d.w, oh = d.h;
  try {
    const sq = squareOf(d.w, d.h);
    T = Math.max(16, Math.min(size, Math.round(sq.s)));
    // Großes Foto sofort auf höchstens 4× Kachelgröße bringen, danach ist das Original frei
    const M = Math.min(Math.round(sq.s), T * 4);
    c = E.canvas(M, M);
    const x = E.ctx2d(c); if (!x) throw new Error('Kein Speicher für Zeichenfläche');
    x.drawImage(d.img, sq.sx, sq.sy, sq.s, sq.s, 0, 0, M, M);
  } finally { d.done(); }
  const small = E.resample(c, 0, 0, c.width, c.height, T, T); E.free(c);
  return await tileFromCanvas(small, T,
    { file, key: fileKey(file), group, date: ex || file.lastModified || null, dateExif: !!ex, ow, oh });
}

async function addFiles(fileList) {
  let files = [...fileList].filter((f) => /^image\//.test(f.type) || /\.(jpe?g|png|heic|heif|webp|gif|bmp|tiff?|avif)$/i.test(f.name));
  if (!files.length) return;
  if (lib.length && lib[0].demo) clearLibrary(true);
  const have = new Set(lib.map((t) => t.key));
  files = files.filter((f) => !have.has(fileKey(f)));
  if (!files.length) { toast('Diese Fotos sind schon dabei.'); return; }
  const total = lib.length + files.length;
  const size = total <= 200 ? 320 : total <= 500 ? 256 : total <= 1000 ? 192 : 144;
  const P = progressModal('Fotos werden vorbereitet', `${nf(files.length)} Fotos werden verkleinert und nach Farben analysiert. Jedes fertige Foto wird sofort gespeichert.`);
  P.set(0, `Foto 1 von ${nf(files.length)} …`);
  await frame(); await frame();
  const gid = 'g' + Date.now().toString(36), added = [];
  groups.push({ id: gid, name: 'Neue Auswahl', at: Date.now() }); saveGroups();
  let failed = 0, firstErr = '';
  // Nacheinander: auf dem iPhone ist der Speicher knapp, große Fotos parallel zu öffnen kann Safari abstürzen lassen
  const par = /iPhone|iPad|iPod/.test(navigator.userAgent) || navigator.maxTouchPoints > 1 ? 1 : 2;
  let next = 0, done = 0;
  async function worker() {
    while (next < files.length && !P.cancelled) {
      const i = next++;
      try {
        const t = await withTimeout(tileFromFile(files[i], size, gid), 40000, 'Zeitüberschreitung');
        added.push(t); lib.push(t); idb.putTile(t);
      } catch (e) { failed++; if (!firstErr) firstErr = (e && e.message) || String(e); }
      done++;
      P.set(done / files.length, `${nf(done)} von ${nf(files.length)}` + (failed ? ` · ${failed} nicht lesbar` : ''));
      await frame();
    }
  }
  await Promise.all(Array.from({ length: par }, worker));
  lib.sort((a, b) => a.order - b.order);
  const g = groups.find((x) => x.id === gid);
  if (added.length) g.name = autoGroupName(added); else groups = groups.filter((x) => x !== g);
  saveGroups();
  libVer++;
  P.close();
  if (failed) toast(`${failed} Foto${failed > 1 ? 's' : ''} nicht lesbar (${firstErr}). ${added.length} übernommen.`, 5000);
  else if (P.cancelled) toast(`Abgebrochen. ${added.length} Fotos übernommen.`);
  refresh();
}

function removeTile(t) {
  const i = lib.indexOf(t); if (i < 0) return;
  lib.splice(i, 1); libVer++;
  if (t.url) URL.revokeObjectURL(t.url);
  if (t.bmp && t.bmp.close) t.bmp.close();
  freeMips(t);
  if (!t.demo) idb.delTile(t.id);
}
function clearLibrary(silent) {
  for (const t of lib) { if (t.url) URL.revokeObjectURL(t.url); if (t.bmp && t.bmp.close) t.bmp.close(); freeMips(t); }
  const wasDemo = lib.length && lib[0].demo;
  lib.length = 0; libVer++;
  if (!wasDemo) { idb.clearTiles(); groups = []; saveGroups(); S.filter = { ...DEF.filter, off: [] }; save(); }
  if (target && target.demo) { target = null; targetVer++; }
  if (!silent) refresh();
}

async function restore() {
  const rows = await idb.allTiles();
  if (rows && rows.length) {
    rows.sort((a, b) => a.order - b.order);
    orderCounter = rows[rows.length - 1].order + 1;
    const out = new Array(rows.length); let next = 0;
    const work = async () => {
      while (next < rows.length) {
        const i = next++, r = rows[i];
        try {
          let bmp;
          try { bmp = await createImageBitmap(r.blob); } catch (e) {
            const d = await decode(r.blob); const c = E.canvas(d.w, d.h); E.ctx2d(c).drawImage(d.img, 0, 0); d.done(); bmp = c;
          }
          out[i] = { ...r, feat: Float32Array.from(r.feat), bmp, url: null };
        } catch (e) {}
      }
    };
    await Promise.all([work(), work(), work(), work()]);
    lib.push(...out.filter(Boolean)); libVer++;
  }
  groups = (await idb.getMeta('groups')) || [];
  const tb = await idb.getMeta('target');
  if (tb) { try { await setTarget(tb, false, true); } catch (e) {} }
  const mb = await idb.getMeta('mask');
  if (mb) { try { await setMask(mb, true); } catch (e) {} }
}

/* Hauptbild und Formbild */
async function setTarget(blob, demo, restoring) {
  const d = await decode(blob);
  try {
    const k = Math.min(1, 3072 / Math.max(d.w, d.h)), w = Math.round(d.w * k), hh = Math.round(d.h * k);
    const c = E.resample(d.img, 0, 0, d.w, d.h, w, hh);
    const b = restoring ? blob : await toBlob(c, 'image/jpeg', 0.9);
    if (target && target.url) URL.revokeObjectURL(target.url);
    target = { bmp: await toBitmap(c), w, h: hh, blob: b, demo: !!demo, url: null };
    targetVer++;
    if (!demo && !restoring) idb.setMeta('target', b);
  } finally { d.done(); }
}
async function setMask(blob, restoring) {
  const d = await decode(blob);
  try {
    const k = Math.min(1, 1200 / Math.max(d.w, d.h)), w = Math.round(d.w * k), hh = Math.round(d.h * k);
    const c = E.canvas(w, hh); E.ctx2d(c).drawImage(d.img, 0, 0, w, hh);
    const b = restoring ? blob : await toBlob(c, 'image/png');
    if (mask && mask.url) URL.revokeObjectURL(mask.url);
    mask = { img: c, w, h: hh, blob: b, url: null }; maskVer++;
    if (!restoring) idb.setMeta('mask', b);
  } finally { d.done(); }
}

/* ── Beispielfotos ─────────────────────────────────── */
function demoPhoto(r, size) {
  const c = E.canvas(size, size), x = E.ctx2d(c);
  const hue = r() * 360, hue2 = (hue + 20 + r() * 90) % 360;
  const sat = r() < 0.15 ? r() * 15 : 35 + r() * 60, li = 8 + r() * 84;
  const g = x.createLinearGradient(0, 0, size * r(), size);
  g.addColorStop(0, `hsl(${hue},${sat}%,${li}%)`);
  g.addColorStop(1, `hsl(${hue2},${sat}%,${Math.max(5, Math.min(95, li + (r() - 0.5) * 40))}%)`);
  x.fillStyle = g; x.fillRect(0, 0, size, size);
  const kind = r();
  if (kind < 0.4) {
    for (let i = 0, n = 2 + r() * 5; i < n; i++) {
      x.fillStyle = `hsla(${(hue + r() * 80 - 40 + 360) % 360},${sat}%,${Math.min(95, li + (r() - 0.4) * 50)}%,${0.35 + r() * 0.5})`;
      x.beginPath(); x.arc(r() * size, r() * size, size * (0.08 + r() * 0.3), 0, 7); x.fill();
    }
  } else if (kind < 0.75) {
    const hz = size * (0.45 + r() * 0.3);
    x.fillStyle = `hsl(${(hue + 180) % 360},${sat * 0.7}%,${Math.max(4, li - 25)}%)`;
    x.beginPath(); x.moveTo(0, size); x.lineTo(0, hz);
    for (let i = 1; i <= 6; i++) x.lineTo(size * i / 6, hz + (r() - 0.5) * size * 0.25);
    x.lineTo(size, size); x.fill();
    x.fillStyle = `hsla(50,100%,${80 + r() * 15}%,.85)`; x.beginPath(); x.arc(size * r(), hz * 0.5 * r() + size * 0.1, size * 0.07, 0, 7); x.fill();
  } else {
    x.save(); x.translate(size / 2, size / 2); x.rotate(r() * Math.PI);
    for (let i = -size; i < size; i += size / 7) {
      x.fillStyle = `hsla(${(hue2 + i) % 360},${sat}%,${Math.min(95, li + (r() - 0.5) * 30)}%,.55)`;
      x.fillRect(i, -size, size / 14, size * 2);
    }
    x.restore();
  }
  return c;
}
function demoTarget() {
  const W = 1600, H = 1200, c = E.canvas(W, H), x = E.ctx2d(c);
  const sky = x.createLinearGradient(0, 0, 0, H * 0.62);
  sky.addColorStop(0, '#141e5c'); sky.addColorStop(0.45, '#7a3f8f'); sky.addColorStop(0.8, '#f0743a'); sky.addColorStop(1, '#ffcf7a');
  x.fillStyle = sky; x.fillRect(0, 0, W, H * 0.62);
  const glow = x.createRadialGradient(1050, 650, 40, 1050, 650, 420);
  glow.addColorStop(0, 'rgba(255,245,200,1)'); glow.addColorStop(0.25, 'rgba(255,220,140,.8)'); glow.addColorStop(1, 'rgba(255,170,90,0)');
  x.fillStyle = glow; x.fillRect(0, 0, W, H);
  x.fillStyle = '#fff6d8'; x.beginPath(); x.arc(1050, 650, 120, 0, 7); x.fill();
  x.fillStyle = '#3b1f4f'; x.beginPath(); x.moveTo(0, 760);
  [[160, 520], [330, 640], [520, 430], [760, 690], [900, 620], [1180, 740], [1380, 560], [1600, 700]].forEach(([a, b]) => x.lineTo(a, b));
  x.lineTo(1600, 760); x.fill();
  x.fillStyle = '#25123a'; x.beginPath(); x.moveTo(0, 760);
  [[220, 650], [480, 740], [700, 670], [1000, 760]].forEach(([a, b]) => x.lineTo(a, b)); x.lineTo(1600, 760); x.fill();
  const sea = x.createLinearGradient(0, 760, 0, H);
  sea.addColorStop(0, '#d9764a'); sea.addColorStop(0.3, '#6a3a6e'); sea.addColorStop(1, '#0e1540');
  x.fillStyle = sea; x.fillRect(0, 760, W, H - 760);
  for (let i = 0; i < 26; i++) {
    x.fillStyle = `rgba(255,230,170,${0.55 - i * 0.02})`;
    const w = 240 - i * 7; x.fillRect(1050 - w / 2 + Math.sin(i) * 20, 780 + i * 16, w, 6);
  }
  x.fillStyle = '#120a20'; x.beginPath(); x.moveTo(380, 880); x.lineTo(560, 880); x.lineTo(530, 905); x.lineTo(405, 905); x.fill();
  x.beginPath(); x.moveTo(470, 875); x.lineTo(470, 700); x.lineTo(545, 870); x.fill();
  return c;
}
async function loadDemo() {
  clearLibrary(true);
  const r = E.rng(4242), n = 260, size = 192;
  const P = progressModal('Beispielfotos', 'Es werden farbige Beispielbilder erzeugt.');
  for (let i = 0; i < n; i++) {
    const t = await tileFromCanvas(demoPhoto(r, size), size, { demo: true, key: 'demo' + i });
    lib.push(t);
    if (i % 20 === 0) { P.set(i / n, `${i} von ${n}`); await frame(); }
  }
  libVer++;
  if (!target) await setTarget(await toBlob(demoTarget(), 'image/jpeg', 0.92), true);
  P.close();
  refresh();
}

/* ── Layout berechnen ──────────────────────────────── */
let L = null, buildTok = 0, building = false, emptyMsg = '';
const cache = { tfKey: '', tf: null, mKey: '', match: null, maskKey: '', maskSrc: null };

function shapeSource() {
  const m = S.form;
  if (m.shape === 'text') return textShape(m.text);
  if (m.shape === 'bild') {
    if (!mask) return null;
    const k = [maskVer, m.threshold, m.invert].join();
    if (cache.maskKey !== k) { cache.maskSrc = imageMask(mask.img, { threshold: m.threshold, invert: m.invert }); cache.maskKey = k; }
    return cache.maskSrc;
  }
  const sh = SHAPES.find((s) => s.id === m.shape) || SHAPES[0];
  if (!sh.bbox) sh.bbox = E.measureBBox(sh.draw);
  return sh;
}

let schedT = 0;
function schedule(delay) {
  clearTimeout(schedT);
  if (delay == null) delay = S.mode === 'haupt' ? 160 : 0;
  schedT = setTimeout(() => requestAnimationFrame(build), delay);
}

async function build() {
  if (S.mode === 'flip') { L = null; reelStop(); return flipStart(); }
  if (S.mode === 'reel') { L = null; flipStop(); return reelStart(); }
  flipStop(); reelStop();
  const tok = ++buildTok, mode = S.mode, m = S[mode];
  const r = E.rng(S.seed * 7919 + mode.length);
  emptyMsg = '';
  let tiles, cols, rows, overlay = null;
  if (!lib.length) { L = null; return drawPreview(); }
  if (!act.length) { L = null; emptyMsg = 'Im gewählten Zeitraum bzw. in den gewählten Sammlungen sind keine Fotos. Ändere unten den Filter bei „Fotos“.'; return drawPreview(); }

  if (mode === 'raster') {
    const n = act.length, share = [0, 0.12, 0.3][m.big] || 0;
    if (m.autoCols) {
      const area = n / (1 - 0.75 * share);
      if (m.format === 'auto') { cols = Math.max(1, Math.ceil(Math.sqrt(area))); rows = Math.max(1, Math.ceil(area / cols)); }
      else { const A = aspectOf(m.format); cols = Math.max(1, Math.round(Math.sqrt(area * A))); rows = Math.max(1, Math.round(cols / A)); }
      m.cols = Math.min(80, cols);
    } else {
      cols = m.cols; rows = Math.max(1, Math.round(cols / (m.format === 'auto' ? 1 : aspectOf(m.format))));
    }
    const cells = E.orderCells(E.rasterCells(cols, rows, share, r), m.sort);
    const picks = E.orderedPicks(act, cells.length, m.sort, r);
    tiles = cells.map((c, i) => ({ x: c.x, y: c.y, s: c.s, t: picks[i] }));
    if (cells.length > n) E.spreadDuplicates({ cols, rows, tiles }, r, m.sort !== 'zufall');
  } else if (mode === 'form') {
    const src = shapeSource();
    if (!src) { L = null; emptyMsg = 'Wähle unten ein Bild, dessen Umriss die Form bestimmt.'; return drawPreview(); }
    const A = m.format === 'auto' ? Math.max(0.2, Math.min(5, src.bbox[2] / src.bbox[3])) : aspectOf(m.format);
    cols = m.cols; rows = Math.max(1, Math.round(cols / A));
    const cov = E.shapeCoverage(src, cols, rows, 0.035), cells = [];
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) if (cov[y * cols + x] >= 0.5) cells.push({ x, y, s: 1 });
    if (!cells.length) { L = null; emptyMsg = 'Die Form ist bei dieser Kachelzahl zu klein. Erhöhe „Kacheln pro Reihe“.'; return drawPreview(); }
    const ord = E.orderCells(cells, m.sort);
    const picks = E.orderedPicks(act, ord.length, m.sort, r);
    tiles = ord.map((c, i) => ({ x: c.x, y: c.y, s: 1, t: picks[i] }));
    if (ord.length > act.length) E.spreadDuplicates({ cols, rows, tiles }, r, m.sort !== 'zufall');
  } else {
    if (!target) { L = null; emptyMsg = 'Wähle unten das Hauptbild, das aus deinen Fotos entstehen soll.'; return drawPreview(); }
    const A = m.format === 'auto' ? target.w / target.h : aspectOf(m.format);
    cols = m.cols; rows = Math.max(1, Math.round(cols / A));
    const crop = E.cropFor(target.w, target.h, cols / rows);
    const tk = [targetVer, cols, rows].join();
    if (cache.tfKey !== tk) { cache.tf = E.targetFeatures(target.bmp, crop, cols, rows); cache.tfKey = tk; }
    const mk = [tk, poolVer, m.variety, m.spacing, S.seed].join();
    if (cache.mKey !== mk) {
      busy(true, 'Suche passende Fotos …');
      const res = await E.matchTiles(libFeat(), act.length, cache.tf, cols, rows,
        { variety: m.variety, spacing: m.spacing, seed: S.seed },
        async (p) => { if (tok !== buildTok) return false; busy(true, `Suche passende Fotos … ${Math.round(p * 100)} %`); await frame(); return tok === buildTok; });
      if (!res || tok !== buildTok) return;
      cache.match = res; cache.mKey = mk;
    }
    tiles = new Array(cols * rows);
    for (let i = 0; i < tiles.length; i++) tiles[i] = { x: i % cols, y: (i / cols) | 0, s: 1, t: cache.match[i] };
    overlay = { img: target.bmp, crop, color: m.color, alpha: m.alpha };
  }
  if (tok !== buildTok) return;
  L = E.buildIndex({ cols, rows, tiles, gap: m.gap, radius: m.radius, bg: m.bg, overlay, mode });
  busy(false);
  drawPreview();
  if (mode === 'raster' && m.autoCols) syncColsSlider();
}

function busy(on, text) {
  const b = $('#pvBusy'); b.hidden = !on; if (text) b.lastElementChild.textContent = text;
}

/* ── Vorschau ──────────────────────────────────────── */
let pvGeo = null;
// Verkleinerte Stufen je Kachel, damit stark verkleinerte Kacheln nicht flimmern
const LEVELS = [16, 32, 64, 128];
function mip(t, px) {
  if (!t) return null;
  const lvl = LEVELS.find((l) => l >= px * 1.15);
  if (!lvl || lvl * 1.6 >= t.size) return t.bmp;
  const m = t.mips || (t.mips = {});
  if (!m[lvl]) {
    const src = m[lvl * 2] || t.bmp, ss = m[lvl * 2] ? lvl * 2 : t.size;
    m[lvl] = E.resample(src, 0, 0, ss, ss, lvl, lvl);
  }
  return m[lvl];
}
function freeMips(t) { if (t.mips) { Object.values(t.mips).forEach(E.free); t.mips = null; } }
const thumb = (t, px) => mip(act[t], px);
function drawPreview() {
  const cv = $('#pv'), st = $('#stage'), em = $('#pvEmpty');
  busy(false);
  if (!L) {
    cv.hidden = true; $('#zoomBtn').hidden = true;
    em.hidden = !emptyMsg; em.textContent = emptyMsg;
    $('#pvInfo').textContent = ''; updateOut(); return;
  }
  cv.hidden = false; em.hidden = true; $('#zoomBtn').hidden = false;
  const sw = st.clientWidth - 28, sh = st.clientHeight - 28;
  const uW = L.cols + L.gap, uH = L.rows + L.gap, fit = Math.min(sw / uW, sh / uH);
  const dpr = Math.min(3, window.devicePixelRatio || 1);
  let cell = Math.max(1, Math.floor(fit * dpr));
  while (cell > 1 && Math.max(uW, uH) * cell > 3600) cell--;
  const geo = E.geometry(L, cell);
  cv.width = geo.W; cv.height = geo.H;
  const k = fit / cell * (uW * cell / geo.W);
  cv.style.width = (geo.W * k) + 'px'; cv.style.height = (geo.H * k) + 'px';
  E.render(E.ctx2d(cv), L, geo, thumb, 0, 0, geo.W, geo.H, 1);
  pvGeo = geo;
  $('#pvInfo').textContent = infoText();
  updateOut();
}
function infoText() {
  const used = new Set(L.tiles.map((t) => t.t)).size, n = L.tiles.length;
  if (S.mode === 'raster') {
    const rep = n - used;
    return `${L.cols} × ${L.rows} Felder · ${nf(used)} Fotos` + (rep > 0 ? ` · ${nf(rep)} doppelt` : act.length > n ? ` · ${nf(act.length - n)} nicht genutzt` : '');
  }
  if (S.mode === 'form') return `${nf(n)} Kacheln in der Form · ${nf(used)} verschiedene Fotos` + (n > used ? ` · je ca. ${nf(n / used, 1)}×` : '');
  return `${L.cols} × ${L.rows} = ${nf(n)} Kacheln · ${nf(used)} verschiedene Fotos`;
}

/* ── Ausgabegröße ──────────────────────────────────── */
function outGeo() {
  if (!L) return null;
  const cell = Math.max(4, Math.floor(S.res / (Math.max(L.cols, L.rows) + L.gap)));
  return E.geometry(L, cell);
}
function updateOut() {
  const f = $('#outFacts'), note = $('#outNote'), go = $('#goBtn');
  if (!f) return;
  if (S.mode === 'reel') {
    const m = S.reel, P = RL.P;
    go.disabled = !P; go.textContent = 'Reel erstellen';
    if (!P) { f.textContent = '–'; note.textContent = ''; return; }
    const { W, H } = reelSize();
    f.innerHTML = `<b>${nf(P.used.length)} Fotos</b> · ${nf(P.T, 0)} s · ${W} × ${H}`;
    note.textContent = F.videoMime() ? 'Das Reel wird in Echtzeit aufgenommen. Bitte die App so lange geöffnet lassen. Danach im Teilen-Menü „Video sichern“ wählen oder direkt bei Instagram teilen.'
      : 'Hinweis: Dieser Browser kann keine Videos aufnehmen. Bitte Safari ab iOS 14.5 verwenden.';
    if (act.some((t) => !t.file && !t.demo)) note.textContent += ' Einige Fotos liegen nur als kleine Vorschau vor. Für volle Schärfe Fotos neu hinzufügen.';
    return;
  }
  if (S.mode === 'flip') {
    const m = S.flip, n = flipCount(), fps = flipFps();
    go.disabled = !n;
    if (m.out === 'video') {
      const { W, H } = flipVideoSize(), sec = n * m.loops / fps;
      go.textContent = 'Video erstellen';
      f.innerHTML = `<b>${nf(n)} Bilder</b> · ${nf(sec, sec < 10 ? 1 : 0)} s · ${W} × ${H}`;
      note.textContent = F.videoMime() ? 'Das Video wird in Echtzeit aufgenommen. Bitte die App so lange geöffnet lassen. Danach im Teilen-Menü „Video sichern“ wählen.'
        : 'Hinweis: Dieser Browser kann keine Videos aufnehmen. Bitte „Zum Ausdrucken“ wählen oder Safari ab iOS 14.5 verwenden.';
    } else {
      const pages = Math.ceil(n / F.PER_PAGE);
      go.textContent = 'PDF erstellen';
      f.innerHTML = `<b>${nf(pages)} Seite${pages === 1 ? '' : 'n'} A4</b> · ${nf(n)} Karten`;
      note.textContent = 'Je Seite 12 nummerierte Karten (10 × 4,6 cm) mit Bindestreifen. In Originalgröße drucken, ausschneiden, nach Nummern stapeln und links klammern. Für ein flüssiges Daumenkino sind 40 oder mehr Bilder ideal.'
        + (m.src === 'morph' && n > 120 ? ' Tipp: Für Papier den Übergang kürzer wählen, sonst werden es sehr viele Seiten.' : '');
    }
    return;
  }
  go.textContent = 'Mosaik erstellen';
  const g = outGeo();
  go.disabled = !g;
  if (!g) { f.textContent = '–'; note.textContent = ''; return; }
  const mp = g.W * g.H / 1e6;
  f.innerHTML = `<b>${nf(g.W)} × ${nf(g.H)} px</b> · ${nf(mp, mp < 10 ? 1 : 0)} MP`;
  const cm = (px) => nf(px / 300 * 2.54, 0);
  let t = `Druckgröße bei 300 dpi: ${cm(g.W)} × ${cm(g.H)} cm · Kachel ${nf(g.cellPx)} px.`;
  const need = g.cellPx * L.tiles.reduce((a, x) => Math.max(a, x.s), 1);
  const small = act.filter((x) => !x.demo && !x.file && x.size < need * 0.8).length;
  if (small) t += ` Hinweis: ${small} Fotos stammen aus einer früheren Sitzung und liegen nur in ${act.find((x) => !x.file).size} px vor. Für volle Schärfe Fotos neu hinzufügen.`;
  note.textContent = t;
}

/* ── Bedienelemente ────────────────────────────────── */
function setPct(inp) { const p = (inp.value - inp.min) / (inp.max - inp.min) * 100; inp.style.setProperty('--p', p + '%'); }
function slider(label, o) {
  const val = h('span', { class: 'rv' }, o.fmt(o.get()));
  const inp = h('input', { type: 'range', min: o.min, max: o.max, step: o.step || 1, value: o.get(), 'aria-label': label });
  setPct(inp);
  inp.addEventListener('input', () => { o.set(+inp.value); val.textContent = o.fmt(+inp.value); setPct(inp); save(); schedule(); });
  const row = h('div', { class: 'row col' }, h('div', { class: 'top' }, h('span', { class: 'rl' }, label), val), inp);
  if (o.sub) row.append(h('div', { class: 'sub' }, o.sub));
  row._inp = inp; row._val = val;
  return row;
}
function segment(label, opts, get, set) {
  const seg = h('div', { class: 'seg' });
  const paint = () => [...seg.children].forEach((b) => b.classList.toggle('on', String(b.dataset.v) === String(get())));
  for (const [v, t] of opts) seg.append(h('button', { 'data-v': v, onclick: () => { set(v); paint(); save(); schedule(); } }, t));
  paint();
  return label ? h('div', { class: 'row col' }, h('span', { class: 'rl' }, label), seg) : h('div', { class: 'row' }, seg);
}
function select(label, opts, get, set) {
  const s = h('select', { 'aria-label': label, onchange: () => { set(s.value); save(); schedule(); } }, opts.map(([v, t]) => h('option', { value: v }, t)));
  s.value = get();
  return h('div', { class: 'row' }, h('span', { class: 'rl' }, label), s);
}
function toggle(label, get, set, sub) {
  const inp = h('input', { type: 'checkbox', role: 'switch', 'aria-label': label });
  inp.checked = !!get();
  inp.addEventListener('change', () => { set(inp.checked); save(); schedule(); });
  return h('div', { class: 'row' }, h('div', { class: 'rl' }, label, sub ? h('div', { class: 'sub' }, sub) : null), h('label', { class: 'sw' }, inp, h('span')));
}
function link(label, onclick, right) {
  return h('div', { class: 'row link', role: 'button', tabindex: 0, onclick }, h('span', { class: 'rl' }, label), right || h('span', { class: 'chev' }, '›'));
}
const pct = (v) => Math.round(v * 100) + ' %';

const DESC = {
  raster: 'Deine Fotos als klassisches Mosaik-Raster, zufällig verteilt, als Farbverlauf oder nach Helligkeit sortiert.',
  form: 'Die Fotos füllen eine Form: Herz, Stern, Text, Zahl oder ein eigenes Bild als Umriss.',
  flip: 'Deine Fotos schnell hintereinander wie in einem Daumenkino. Als Video für die Fotos-App oder als PDF zum Ausdrucken, Ausschneiden und Binden.',
  reel: 'Ein fertig geschnittenes Hochkant-Video wie bei Instagram: Fotos im Takt, Kamerafahrten, Übergänge, Titel und eigene Musik. Alles automatisch und nur auf dem Gerät.',
  haupt: 'Aus vielen kleinen Fotos entsteht ein großes Bild. Für jede Kachel wird das Foto mit den passendsten Farben gewählt.',
};

let colsRow = null;
function syncColsSlider() {
  if (!colsRow) return;
  colsRow._inp.value = S.raster.cols; colsRow._val.textContent = S.raster.cols; setPct(colsRow._inp);
}

function buildModeUI() {
  const g = $('#gMode'), m = S[S.mode], note = $('#gModeNote');
  g.textContent = ''; note.textContent = ''; colsRow = null;
  $('#modeDesc').textContent = DESC[S.mode];
  [...$('#modeSeg').children].forEach((b) => b.classList.toggle('on', b.dataset.m === S.mode));
  const sorts = [['zufall', 'Zufall'], ['farbe', 'Farbverlauf'], ['hell', 'Hell → Dunkel']];

  if (S.mode === 'reel') {
    g.append(segment('Stil', R.STYLES, () => m.style, (v) => m.style = v));
    g.append(segment('Länge', R.LENGTHS, () => m.len, (v) => m.len = +v));
    const auto = R.autoTitle(act).title;
    const ti = h('input', { type: 'text', maxlength: 32, placeholder: auto, 'aria-label': 'Titel' });
    ti.value = m.title;
    ti.addEventListener('input', () => { m.title = ti.value; save(); schedule(250); });
    g.append(h('div', { class: 'row col' }, h('span', { class: 'rl' }, 'Titel'), ti, h('div', { class: 'sub' }, 'Leer lassen für einen automatischen Titel aus den Aufnahmedaten')));
    g.append(toggle('Musik', () => m.music, (v) => { m.music = v; if (v) ensureAudio(); }, 'Wird passend zum Stil auf dem Gerät erzeugt, ohne Urheberrechtsprobleme'));
    g.append(toggle('Monat einblenden', () => m.date, (v) => m.date = v, 'Kleiner Sticker, wenn ein neuer Monat beginnt'));
    g.append(link('Neu mischen', reshuffle, h('span', { class: 'chev' }, '⟳')));
    note.append(h('p', { class: 'note' }, 'Die App wählt die Fotos aus deiner Auswahl, sortiert sie nach Datum, lässt Serienbilder weg und schneidet im Takt der Musik. Querformat-Fotos erscheinen als Bild im Bild. „Neu mischen“ probiert andere Übergänge und Kamerafahrten aus.'));
    return;
  }
  if (S.mode === 'flip') {
    g.append(segment('Quelle', [['fotos', 'Fotos'], ['video', 'Live Photo'], ['morph', 'Gesichter']], () => m.src, (v) => { m.src = v; buildModeUI(); buildOutUI(); }));
    if (m.src === 'video') {
      g.append(link(VD.frames.length ? `${VD.name}` : 'Live Photo oder Video wählen …', () => $('#inVideo').click(),
        h('span', { class: 'rv' }, VD.frames.length ? (VD.stills ? `${VD.frames.length} Bilder ›` : `${VD.frames.length} Bilder · ${nf(VD.dur, 1)} s ›`) : '›')));
      if (!VD.stills) g.append(segment('Bilder aus dem Video', [[6, '6 pro s'], [12, '12 pro s'], [24, '24 pro s']], () => m.vper, (v) => { m.vper = +v; if (VD.file) loadVideo(VD.file); }));
      g.append(slider('Tempo', { min: 1, max: 30, get: () => m.fps, set: (v) => m.fps = v, fmt: (v) => `${v} Bilder/s` + (VD.stills ? '' : v === m.vper ? ' (Echtzeit)' : v < m.vper ? ' (Zeitlupe)' : ' (Zeitraffer)') }));
      g.append(segment('Bildausschnitt', [['fill', 'Füllen'], ['ganz', 'Ganzes Bild']], () => m.fit, (v) => m.fit = v));
      g.append(toggle('Echtes Daumenkino', () => m.paper, (v) => { m.paper = v; if (v && m.sound) ensureAudio(); buildModeUI(); }, 'Geklammerter Papierblock: Der Daumen biegt die Ecke hoch, die Blätter schnellen einzeln weg, das Tempo ist leicht unregelmäßig'));
      if (m.paper) {
        g.append(toggle('Blättergeräusch', () => m.sound, (v) => { m.sound = v; if (v) ensureAudio(); }, 'In der Vorschau und im Video'));
        g.append(toggle('Daumen zeigen', () => m.thumb !== false, (v) => m.thumb = v, 'Ein angedeuteter Daumen hält die Ecke'));
        g.append(slider('Lebendigkeit', { min: 0.2, max: 1, step: 0.05, get: () => m.life, set: (v) => m.life = v, fmt: pct, sub: 'Wie weit sich die Blätter biegen, wie oft eins am Daumen hängen bleibt' }));
      } else g.append(toggle('Überblenden', () => m.fade, (v) => m.fade = v, 'Weicher Übergang statt hartem Schnitt'));
      note.append(h('p', { class: 'note' }, 'Live Photo: Das iPhone gibt an Web-Apps nur das Standbild weiter. Darum das Live Photo in der Fotos-App öffnen, auf Teilen tippen und „Als Video sichern“ wählen, danach hier das neue Video auswählen. Mehrere Fotos auf einmal (z. B. Serienbilder) werden zu je einem Bild. Aus 3 Sekunden Live Photo werden bei 12 pro s 36 Bilder, also 3 Seiten zum Ausdrucken.'));
      return;
    }
    if (m.src === 'morph') {
      g.append(link(MO.faces.length ? 'Weitere Gesichter hinzufügen …' : 'Fotos mit Gesichtern wählen …', () => $('#inFaces').click(), h('span', { class: 'chev' }, '＋')));
      if (MO.faces.length) {
        const strip = h('div', { class: 'faces' });
        morphOrdered().forEach((f) => strip.append(h('div', null, h('img', { src: f.url, alt: '' }),
          h('button', { 'aria-label': 'Entfernen', onclick: () => { removeFace(f); } }, '✕'))));
        g.append(h('div', { class: 'row col' }, h('div', { class: 'top' }, h('span', { class: 'rl' }, `${MO.faces.length} Gesicht${MO.faces.length > 1 ? 'er' : ''}`), h('span', { class: 'rv' }, 'automatisch ausgerichtet')), strip));
        g.append(segment('Reihenfolge', [['auswahl', 'Auswahl'], ['datum', 'Aufnahmedatum']], () => m.morder, (v) => { m.morder = v; MO.ver++; buildModeUI(); }));
      }
      g.append(slider('Übergang', { min: 0.4, max: 3, step: 0.1, get: () => m.mdur, set: (v) => m.mdur = v, fmt: (v) => nf(v, 1) + ' s' }));
      g.append(slider('Standbild', { min: 0, max: 2, step: 0.1, get: () => m.mhold, set: (v) => m.mhold = v, fmt: (v) => v ? nf(v, 1) + ' s' : 'keins', sub: 'Wie lange jedes Gesicht zwischen den Übergängen stehen bleibt' }));
      g.append(toggle('Zurück zum ersten Gesicht', () => m.mloop, (v) => m.mloop = v, 'Endlos-Schleife ohne Sprung'));
      note.append(h('p', { class: 'note' }, 'Die Gesichtserkennung läuft komplett auf dem iPhone. Am besten wirken Fotos von vorne mit gut sichtbaren Augen, z. B. ein Kind über die Jahre oder die ganze Familie nacheinander.'));
      if (MO.fails) note.append(h('p', { class: 'note warn' }, `Bei ${MO.fails} Foto${MO.fails > 1 ? 's' : ''} wurde kein Gesicht gefunden. Sie wurden übersprungen.`));
      return;
    }
    g.append(segment('Reihenfolge', [['datum', 'Datum'], ['auswahl', 'Auswahl'], ['farbe', 'Farbe'], ['zufall', 'Zufall']], () => m.order, (v) => m.order = v));
    g.append(slider('Tempo', { min: 1, max: 24, get: () => m.fps, set: (v) => m.fps = v, fmt: (v) => `${v} Bild${v > 1 ? 'er' : ''}/s`, sub: 'Für ein echtes Daumenkino-Gefühl 8–12 Bilder pro Sekunde' }));
    g.append(segment('Bildausschnitt', [['fill', 'Füllen'], ['ganz', 'Ganzes Foto']], () => m.fit, (v) => m.fit = v));
    g.append(toggle('Echtes Daumenkino', () => m.paper, (v) => { m.paper = v; if (v && m.sound) ensureAudio(); buildModeUI(); }, 'Geklammerter Papierblock: Der Daumen biegt die Ecke hoch, die Blätter schnellen einzeln weg, das Tempo ist leicht unregelmäßig'));
  if (m.paper) {
    g.append(toggle('Blättergeräusch', () => m.sound, (v) => { m.sound = v; if (v) ensureAudio(); }, 'In der Vorschau und im Video'));
    g.append(toggle('Daumen zeigen', () => m.thumb !== false, (v) => m.thumb = v, 'Ein angedeuteter Daumen hält die Ecke'));
    g.append(slider('Lebendigkeit', { min: 0.2, max: 1, step: 0.05, get: () => m.life, set: (v) => m.life = v, fmt: pct, sub: 'Wie weit sich die Blätter biegen, wie oft eins am Daumen hängen bleibt' }));
  } else g.append(toggle('Überblenden', () => m.fade, (v) => m.fade = v, 'Weicher Übergang statt hartem Schnitt'));
    g.append(toggle('Datum einblenden', () => m.date, (v) => m.date = v, 'Aufnahmedatum unten rechts'));
    if (m.order === 'zufall') g.append(link('Neu mischen', reshuffle, h('span', { class: 'chev' }, '⟳')));
    if (act.some((t) => !t.file && !t.demo)) note.append(h('p', { class: 'note' }, 'Einige Fotos stammen aus einer früheren Sitzung und liegen nur als kleine, quadratische Vorschau vor. Für volle Qualität diese Fotos neu hinzufügen.'));
    return;
  }
  if (S.mode === 'raster') {
    g.append(segment('Anordnung', [...sorts, ['auswahl', 'Auswahl']], () => m.sort, (v) => m.sort = v));
    const auto = toggle('Spalten automatisch', () => m.autoCols, (v) => m.autoCols = v, 'So viele Felder wie Fotos');
    g.append(auto);
    colsRow = slider('Spalten', { min: 2, max: 80, get: () => m.cols, set: (v) => { m.cols = v; if (m.autoCols) { m.autoCols = false; $('input', auto).checked = false; } }, fmt: (v) => v });
    g.append(colsRow);
    g.append(segment('Große Kacheln', [[0, 'Keine'], [1, 'Einige'], [2, 'Viele']], () => m.big, (v) => m.big = v));
    g.append(link('Neu mischen', reshuffle, h('span', { class: 'chev' }, '⟳')));
  } else if (S.mode === 'form') {
    const pick = h('div', { class: 'shapes' });
    const btn = (id, name, icon) => {
      const b = h('button', { class: m.shape === id ? 'on' : '', onclick: () => { m.shape = id; save(); buildModeUI(); schedule(); if (id === 'bild' && !mask) $('#inMask').click(); } }, icon, name);
      pick.append(b);
    };
    btn('text', 'Text', h('span', { class: 'ic' }, 'Aa'));
    btn('bild', 'Eigenes', h('span', { class: 'ic', html: '<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="3"/><circle cx="9" cy="10" r="1.8"/><path d="M5 17l5-5 3 3 2-2 4 4"/></svg>' }));
    for (const s of SHAPES) btn(s.id, s.name, shapeIcon(s));
    g.append(h('div', { class: 'row col' }, h('span', { class: 'rl' }, 'Form'), pick));
    requestAnimationFrame(() => { const on = $('.on', pick); if (on) pick.scrollLeft = on.offsetLeft - pick.clientWidth / 2 + 32; });
    if (m.shape === 'text') {
      const ta = h('textarea', { rows: Math.min(3, (m.text.match(/\n/g) || []).length + 1), maxlength: 40, autocapitalize: 'characters', spellcheck: 'false', 'aria-label': 'Text' });
      ta.value = m.text;
      ta.addEventListener('input', () => { m.text = ta.value; ta.rows = Math.min(3, (ta.value.match(/\n/g) || []).length + 1); save(); schedule(120); });
      g.append(h('div', { class: 'row col' }, h('span', { class: 'rl' }, 'Text, Name oder Zahl'), ta, h('div', { class: 'sub' }, 'Zeilenumbruch für mehrere Zeilen. Kurze Wörter wirken am besten.')));
    }
    if (m.shape === 'bild') {
      const im = mask ? h('img', { src: mask.url || (mask.url = URL.createObjectURL(mask.blob)), alt: '' }) : h('span', { class: 'ph' }, '＋');
      g.append(h('div', { class: 'row link', onclick: () => $('#inMask').click() }, h('div', { class: 'thumb-row rl' }, im,
        h('div', null, mask ? 'Anderes Bild wählen' : 'Bild für die Form wählen', h('div', { class: 'sub' }, 'Logo, Silhouette oder Zeichnung. Dunkle oder deckende Flächen werden zur Form.'))), h('span', { class: 'chev' }, '›')));
      const ms = shapeSource();
      if (mask && ms && !ms.useAlpha) g.append(slider('Schwelle', { min: 0.1, max: 0.9, step: 0.01, get: () => m.threshold, set: (v) => m.threshold = v, fmt: pct, sub: 'Ab welcher Helligkeit ein Bereich zur Form gehört' }));
      if (mask) g.append(toggle('Umkehren', () => m.invert, (v) => m.invert = v, 'Hintergrund statt Motiv füllen'));
    }
    g.append(slider('Kacheln pro Reihe', { min: 8, max: 140, get: () => m.cols, set: (v) => m.cols = v, fmt: (v) => v, sub: 'Mehr Kacheln zeichnen die Form genauer' }));
    g.append(segment('Anordnung', sorts, () => m.sort, (v) => m.sort = v));
    g.append(link('Neu mischen', reshuffle, h('span', { class: 'chev' }, '⟳')));
  } else {
    const im = target ? h('img', { src: thumbURLTarget(), alt: '' }) : h('span', { class: 'ph' }, '＋');
    g.append(h('div', { class: 'row link', onclick: () => $('#inTarget').click() }, h('div', { class: 'thumb-row rl' }, im,
      h('div', null, target ? 'Anderes Hauptbild wählen' : 'Hauptbild wählen', h('div', { class: 'sub' }, target && target.demo ? 'Beispielbild' : 'Aus der Galerie: Porträt, Paar, Tier, Landschaft'))), h('span', { class: 'chev' }, '›')));
    if (lib.length) g.append(link('Eines meiner Fotos als Hauptbild', () => openLibrary(true)));
    g.append(slider('Kacheln pro Reihe', { min: 16, max: 160, get: () => m.cols, set: (v) => m.cols = v, fmt: (v) => v, sub: 'Mehr Kacheln = mehr Details im Hauptbild' }));
    g.append(slider('Vielfalt', { min: 0, max: 1, step: 0.05, get: () => m.variety, set: (v) => m.variety = v, fmt: pct, sub: 'Höher = weniger Wiederholungen, dafür etwas ungenauer' }));
    g.append(slider('Abstand gleicher Fotos', { min: 0, max: 6, get: () => m.spacing, set: (v) => m.spacing = v, fmt: (v) => v ? v + ' Kachel' + (v > 1 ? 'n' : '') : 'aus' }));
    g.append(slider('Farben angleichen', { min: 0, max: 0.8, step: 0.02, get: () => m.color, set: (v) => { m.color = v; if (L && L.overlay) L.overlay.color = v; }, fmt: pct, sub: 'Färbt die Fotos leicht im Farbton des Hauptbilds' }));
    g.append(slider('Hauptbild einblenden', { min: 0, max: 0.6, step: 0.02, get: () => m.alpha, set: (v) => { m.alpha = v; if (L && L.overlay) L.overlay.alpha = v; }, fmt: pct, sub: 'Legt das Hauptbild durchscheinend über die Kacheln' }));
    g.append(link('Neu mischen', reshuffle, h('span', { class: 'chev' }, '⟳')));
    if (act.length < 80) note.append(h('p', { class: 'note warn' }, `Tipp: Es sind ${act.length} Fotos ausgewählt. Mit 150 oder mehr Fotos wird das Hauptbild deutlich besser erkennbar.`));
  }
}
function thumbURLTarget() { if (!target.url) target.url = URL.createObjectURL(target.blob); return target.url; }
function reshuffle() { S.seed = (S.seed % 100000) + 1; save(); schedule(0); }

function shapeIcon(s) {
  const c = E.canvas(112, 112), x = E.ctx2d(c);
  if (!s.bbox) s.bbox = E.measureBBox(s.draw);
  E.fitShape(x, s.bbox, 112, 112, 0.2);
  x.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--tint').trim() || '#5E5CE6';
  s.draw(x);
  return c;
}

function buildLookUI() {
  const g = $('#gLook'), m = S[S.mode], flip = S.mode === 'flip';
  g.textContent = '';
  if (S.mode === 'reel') { g.append(h('div', { class: 'row' }, h('span', { class: 'rl' }, 'Format'), h('span', { class: 'rv' }, 'Hochkant 9:16'))); return; }
  if (flip) { if (!F.FLIP_FORMATS.some(([v]) => v === m.format)) m.format = '4:5'; }
  g.append(select('Format', flip ? F.FLIP_FORMATS : FORMATS, () => m.format, (v) => m.format = v));
  if (!flip) g.append(slider('Fugen', { min: 0, max: 0.3, step: 0.01, get: () => m.gap, set: (v) => m.gap = v, fmt: (v) => v ? pct(v) : 'keine' }));
  if (!flip) g.append(slider('Ecken', { min: 0, max: 0.5, step: 0.01, get: () => m.radius, set: (v) => m.radius = v, fmt: (v) => v === 0 ? 'eckig' : v >= 0.5 ? 'rund' : pct(v * 2) }));
  const sw = h('div', { class: 'swatches' });
  const paint = () => [...sw.children].forEach((b) => b.classList.toggle('on', b.dataset.c === m.bg || (b.tagName === 'LABEL' && !BGS.includes(m.bg))));
  for (const c of BGS) sw.append(h('button', { 'data-c': c, style: `background:${c}`, 'aria-label': c, onclick: () => { m.bg = c; paint(); save(); schedule(); } }));
  const ci = h('input', { type: 'color', value: m.bg, 'aria-label': 'Eigene Farbe' });
  ci.addEventListener('input', () => { m.bg = ci.value; paint(); save(); schedule(); });
  sw.append(h('label', { title: 'Eigene Farbe' }, ci));
  paint();
  g.append(h('div', { class: 'row' }, h('span', { class: 'rl' }, 'Hintergrund'), sw));
}

function filterChanged() { save(); applyFilter(); buildPhotosUI(); buildModeUI(); schedule(0); }
function buildPhotosUI() {
  const g = $('#gPhotos'), F = S.filter; g.textContent = '';
  const note = $('#photosNote'); note.textContent = '';
  const strip = h('div', { class: 'strip' }, act.slice(0, 14).map((t) => h('img', { src: thumbURL(t), alt: '' })));
  const demo = lib.length && lib[0].demo;
  const label = demo ? `${nf(lib.length)} Beispielfotos` : filterActive() ? `${nf(act.length)} von ${nf(lib.length)} Fotos im Mosaik` : `${nf(lib.length)} Fotos`;
  g.append(h('div', { class: 'row link', onclick: () => openLibrary(false) },
    h('div', { class: 'rl' }, h('div', null, label), strip), h('span', { class: 'chev' }, '›')));
  g.append(link('Bilder aus Videos holen …', () => $('#inStills').click()));

  if (!demo) {
    // Zeitraum
    const years = new Map();
    for (const t of lib) { const y = yearOf(t); if (y) years.set(y, (years.get(y) || 0) + 1); }
    const opts = [['all', `Alle Fotos (${nf(lib.length)})`]];
    [...years.keys()].sort((a, b) => b - a).forEach((y) => opts.push(['y:' + y, `${y} (${nf(years.get(y))})`]));
    opts.push(['custom', 'Eigener Zeitraum …']);
    if (F.range.startsWith('y:') && !years.has(+F.range.slice(2))) F.range = 'all';
    const sel = h('select', { 'aria-label': 'Zeitraum', onchange: () => {
      F.range = sel.value;
      if (F.range === 'custom' && !F.from) {
        const ds = lib.filter((t) => t.date).map((t) => t.date);
        if (ds.length) { F.from = isoDay(Math.min(...ds)); F.to = isoDay(Math.max(...ds)); }
      }
      filterChanged();
    } }, opts.map(([v, t]) => h('option', { value: v }, t)));
    sel.value = F.range;
    g.append(h('div', { class: 'row' }, h('span', { class: 'rl' }, 'Zeitraum'), sel));
    if (F.range === 'custom') {
      const mk = (k, lab) => {
        const i = h('input', { type: 'date', value: F[k], 'aria-label': lab, onchange: () => { F[k] = i.value; filterChanged(); } });
        return h('label', { class: 'date' }, h('span', null, lab), i);
      };
      g.append(h('div', { class: 'row dates' }, mk('from', 'Von'), mk('to', 'Bis')));
    }
    // Sammlungen (je Import / Album eine)
    const counts = new Map();
    for (const t of lib) counts.set(groupOf(t), (counts.get(groupOf(t)) || 0) + 1);
    const ids = [...counts.keys()].sort((a, b) => (groups.find((x) => x.id === b)?.at || 0) - (groups.find((x) => x.id === a)?.at || 0));
    if (ids.length > 1) {
      const chips = h('div', { class: 'chips' });
      for (const id of ids) {
        const on = !F.off.includes(id);
        chips.append(h('button', { class: on ? 'on' : '', onclick: () => {
          F.off = on ? [...F.off, id] : F.off.filter((x) => x !== id); filterChanged();
        } }, h('span', null, on ? '✓ ' : ''), groupName(id), h('small', null, ' ' + nf(counts.get(id)))));
      }
      g.append(h('div', { class: 'row col' }, h('div', { class: 'top' }, h('span', { class: 'rl' }, 'Sammlungen'), h('span', { class: 'rv' }, 'je Auswahl eine')), chips));
    }
    const noDate = lib.filter((t) => !t.dateExif).length;
    if (F.range !== 'all' && noDate) note.append(h('p', { class: 'note' }, `${nf(noDate)} Fotos haben kein Aufnahmedatum in den Bilddaten. Für sie gilt das Dateidatum.`));
    if (!act.length) note.append(h('p', { class: 'note warn' }, 'Mit diesem Filter ist kein Foto ausgewählt.'));
  }
  g.append(link(demo ? 'Eigene Fotos auswählen …' : 'Fotos hinzufügen …', pickPhotos, h('span', { class: 'chev' }, '＋')));
  note.append(h('p', { class: 'note' }, 'Tipp: In der Fotoauswahl oben auf „Alben“ tippen, um ein ganzes Album zu öffnen. Mit dem Finger über die Fotos wischen markiert viele auf einmal. Jede Auswahl wird hier als eigene Sammlung gemerkt.'));
  $('#libBtn').textContent = `${nf(lib.length)} Fotos`;
}

function buildOutUI() {
  const g = $('#gOut'); g.textContent = '';
  if (S.mode === 'reel') {
    g.append(segment('Videoqualität', [[720, '720p'], [1080, '1080p']], () => S.reel.vres, (v) => { S.reel.vres = +v; updateOut(); }));
    g.append(h('div', { class: 'row' }, h('span', { class: 'rl' }, 'Umfang'), h('span', { class: 'rv', id: 'outFacts' }, '–')));
    updateOut();
    return;
  }
  if (S.mode === 'flip') {
    const m = S.flip;
    g.append(segment('Ergebnis', [['video', 'Video'], ['druck', 'Zum Ausdrucken']], () => m.out, (v) => { m.out = v; buildOutUI(); }));
    if (m.out === 'video') {
      g.append(segment('Videoqualität', [[720, '720p'], [1080, '1080p']], () => m.vres, (v) => { m.vres = +v; updateOut(); }));
      g.append(slider('Durchläufe', { min: 1, max: 5, get: () => m.loops, set: (v) => { m.loops = v; updateOut(); }, fmt: (v) => v === 1 ? 'einmal' : v + '×' }));
    }
    g.append(h('div', { class: 'row' }, h('span', { class: 'rl' }, 'Umfang'), h('span', { class: 'rv', id: 'outFacts' }, '–')));
    updateOut();
    return;
  }
  g.append(segment('Auflösung (lange Seite)', RES, () => S.res, (v) => { S.res = +v; updateOut(); }));
  g.append(h('div', { class: 'row' }, h('span', { class: 'rl' }, 'Ergebnis'), h('span', { class: 'rv', id: 'outFacts' }, '–')));
}

function refresh() {
  const has = lib.length > 0;
  $('#welcome').hidden = has; $('#work').hidden = !has; $('#libBtn').hidden = !has;
  if (!has) { drawHero(); return; }
  applyFilter();
  buildModeUI(); buildLookUI(); buildPhotosUI(); buildOutUI();
  schedule(0);
}

/* ── Bibliothek-Ansicht ────────────────────────────── */
function sheet(title, left, right, body, foot) {
  const bd = h('div', { class: 'backdrop' });
  const close = () => { bd.remove(); document.body.classList.remove('locked'); };
  const sh = h('div', { class: 'sheet' },
    h('div', { class: 'sheet-head' }, h('button', { onclick: () => (left.fn || close)(close) }, left.label), h('h3', null, title), h('button', { onclick: () => (right.fn || close)(close) }, right.label)),
    h('div', { class: 'sheet-body' }, body, foot));
  bd.append(sh);
  bd.addEventListener('click', (e) => { if (e.target === bd) close(); });
  document.body.append(bd); document.body.classList.add('locked');
  return { close, bd };
}
function openLibrary(pickMode) {
  const grid = h('div');
  let changed = false;
  if (!pickMode && !(lib[0] && lib[0].demo)) {
    const counts = new Map();
    for (const t of lib) counts.set(groupOf(t), (counts.get(groupOf(t)) || 0) + 1);
    const gl = h('div', { class: 'group', style: 'margin-bottom:16px' });
    for (const [id, n] of counts) {
      const name = h('span', null, groupName(id));
      gl.append(h('div', { class: 'row' },
        h('div', { class: 'rl' }, name, h('div', { class: 'sub' }, `${nf(n)} Fotos${S.filter.off.includes(id) ? ' · nicht im Mosaik' : ''}`)),
        h('button', { class: 'mini', onclick: () => {
          const v = prompt('Name der Sammlung', name.textContent); if (!v) return;
          let g = groups.find((x) => x.id === id); if (!g) groups.push(g = { id, at: 0, name: v }); g.name = v.trim().slice(0, 40);
          name.textContent = g.name; saveGroups(); changed = true;
        } }, 'Umbenennen'),
        h('button', { class: 'mini bad', onclick: () => {
          if (!confirm(`Sammlung „${groupName(id)}“ mit ${n} Fotos aus dem Mosaik entfernen? Die Originale bleiben in deiner Galerie.`)) return;
          lib.filter((t) => groupOf(t) === id).forEach(removeTile);
          groups = groups.filter((x) => x.id !== id); saveGroups(); s.close(); refresh();
        } }, 'Entfernen')));
    }
    grid.append(h('h4', { class: 'gh', style: 'margin-top:4px' }, 'Sammlungen'), gl);
  }
  // Fotos nach Monat gruppiert, neueste zuerst
  const sorted = lib.slice().sort((a, b) => (b.date || 0) - (a.date || 0));
  let cur = null, box = null;
  for (const t of sorted) {
    const key = t.demo ? 'demo' : t.date ? (() => { const d = new Date(t.date); return MONTHS[d.getMonth()] + ' ' + d.getFullYear(); })() : 'Ohne Datum';
    if (key !== cur) {
      cur = key; box = h('div', { class: 'libgrid' });
      if (key !== 'demo') grid.append(h('h4', { class: 'gh' }, key));
      grid.append(box);
    }
    const cell = h('div', { class: passes(t) ? '' : 'off' }, h('img', { src: thumbURL(t), alt: '', loading: 'lazy' }));
    if (pickMode) cell.addEventListener('click', async () => {
      s.close(); toast('Hauptbild wird geladen …');
      await setTarget(t.file || t.blob, false); buildModeUI(); schedule(0);
    });
    else cell.append(h('button', { 'aria-label': 'Entfernen', onclick: () => { removeTile(t); cell.remove(); changed = true; } }, '✕'));
    box.append(cell);
  }
  const foot = pickMode ? null : h('div', { style: 'margin-top:18px' },
    h('button', { class: 'btn', style: 'color:var(--bad)', onclick: () => { if (confirm('Alle Fotos aus dem Mosaik entfernen? Die Originale in deiner Galerie bleiben erhalten.')) { s.close(); clearLibrary(false); } } }, 'Alle entfernen'));
  const done = (close) => { close(); if (changed) refresh(); };
  const s = sheet(pickMode ? 'Hauptbild wählen' : `${nf(lib.length)} Fotos`,
    { label: pickMode ? 'Abbrechen' : '', fn: done },
    { label: pickMode ? '' : 'Fertig', fn: done }, grid, foot);
  s.bd.addEventListener('click', (e) => { if (e.target === s.bd && changed) refresh(); });
}

/* ── Fortschritt / Ergebnis ────────────────────────── */
function progressModal(title, text, cancellable = true) {
  const bar = h('i'), st = h('p', { style: 'font-size:14px;margin:0 0 14px;font-variant-numeric:tabular-nums' }, ' ');
  const P = { cancelled: false };
  const cancel = cancellable ? h('button', { class: 'btn', onclick: () => { P.cancelled = true; cancel.disabled = true; cancel.textContent = 'Wird abgebrochen …'; } }, 'Abbrechen') : null;
  const box = h('div', { class: 'modal' }, h('h3', null, title), h('p', null, text), h('div', { class: 'track' }, bar), st, cancel);
  const bd = h('div', { class: 'backdrop center' }, box);
  document.body.append(bd); document.body.classList.add('locked');
  P.set = (p, s) => { bar.style.width = Math.round(p * 100) + '%'; if (s != null) st.textContent = s; };
  P.close = () => { bd.remove(); document.body.classList.remove('locked'); };
  P.box = box; P.bd = bd;
  return P;
}

/* ── Export in voller Auflösung ────────────────────── */
async function makeHires(file, px) {
  const d = await decode(file);
  try { const { sx, sy, s } = squareOf(d.w, d.h); return await toBitmap(E.resample(d.img, sx, sy, s, s, Math.min(px, Math.round(s)), Math.min(px, Math.round(s)))); }
  finally { d.done(); }
}
function workerCall(w, msg, transfer) {
  return new Promise((res, rej) => {
    w.onmessage = (e) => e.data.cmd === 'error' ? rej(new Error(e.data.message)) : res(e.data);
    w.onerror = (e) => rej(new Error(e.message || 'Fehler im Encoder'));
    w.postMessage(msg, transfer || []);
  });
}
async function exportMosaic() {
  if (!L) return;
  const Lx = L, geo = outGeo(), mode = S.mode;
  const P = progressModal('Mosaik wird erstellt', `${nf(geo.W)} × ${nf(geo.H)} Pixel (${nf(geo.W * geo.H / 1e6, 0)} MP). Bitte die App geöffnet lassen.`);
  const hires = new Map(); let worker = null;
  try {
    // 1) Fotos bei Bedarf in höherer Auflösung laden
    const span = Lx.tiles.reduce((a, t) => Math.max(a, t.s), 1), need = geo.cellPx * span;
    const used = [...new Set(Lx.tiles.map((t) => t.t))];
    const pool = act;
    const cand = used.filter((t) => pool[t].file && pool[t].size < need * 0.9);
    if (cand.length) {
      const px = Math.min(need, 2400, Math.floor(Math.sqrt(200e6 / 4 / cand.length)));
      const todo = cand.filter((t) => px > pool[t].size * 1.15);
      let next = 0, done = 0;
      const work = async () => {
        while (next < todo.length && !P.cancelled) {
          const t = todo[next++];
          try { hires.set(t, await makeHires(pool[t].file, px)); } catch (e) {}
          done++; P.set(0.25 * done / todo.length, `Fotos in voller Auflösung: ${done} von ${todo.length}`);
        }
      };
      await Promise.all([work(), work()]);
    }
    if (P.cancelled) throw new Error('abort');
    const base = hires.size ? 0.25 : 0;
    const getImg = (t, px) => hires.get(t) || mip(pool[t], px);

    // 2) Streifenweise rendern und im Worker als JPEG kodieren
    worker = new Worker('jpeg-worker.js');
    await workerCall(worker, { cmd: 'start', w: geo.W, h: geo.H, q: 92 });
    const SH = 128, CW = Math.min(geo.W, 4096);
    const cv = E.canvas(CW, SH), cx = E.ctx2d(cv, { willReadFrequently: false });
    let pending = null;
    for (let y = 0; y < geo.H; y += SH) {
      if (P.cancelled) throw new Error('abort');
      const hh = Math.min(SH, geo.H - y), buf = new Uint8ClampedArray(geo.W * hh * 4);
      for (let x = 0; x < geo.W; x += CW) {
        const w = Math.min(CW, geo.W - x);
        E.render(cx, Lx, geo, getImg, x, y, w, hh, 1);
        const d = cx.getImageData(0, 0, w, hh).data;
        if (w === geo.W) buf.set(d);
        else for (let r = 0; r < hh; r++) buf.set(d.subarray(r * w * 4, (r + 1) * w * 4), (r * geo.W + x) * 4);
      }
      if (pending) await pending;
      pending = workerCall(worker, { cmd: 'strip', buf: buf.buffer, h: hh }, [buf.buffer]);
      P.set(base + (1 - base) * Math.min(1, (y + hh) / geo.H), `Rendern und Speichern: ${Math.round((y + hh) / geo.H * 100)} %`);
    }
    await pending;
    const res = await workerCall(worker, { cmd: 'end' });
    E.free(cv);
    P.close();
    showResult(res.blob, geo, mode);
  } catch (e) {
    P.close();
    if (e.message !== 'abort') { console.error(e); alert('Das Mosaik konnte nicht erstellt werden: ' + e.message + '\nTipp: eine kleinere Auflösung wählen.'); }
  } finally {
    if (worker) worker.terminate();
    for (const b of hires.values()) if (b.close) b.close();
  }
}

function showResult(blob, geo, mode) {
  const name = `Mosaik-${{ raster: 'Raster', form: 'Form', haupt: 'Hauptbild' }[mode]}-${geo.W}x${geo.H}.jpg`;
  const file = new File([blob], name, { type: 'image/jpeg' });
  const url = URL.createObjectURL(blob);
  const img = h('img', { class: 'res', src: $('#pv').toDataURL('image/jpeg', 0.85), alt: 'Vorschau' });
  const canShare = !!(navigator.canShare && navigator.canShare({ files: [file] }));
  const bd = h('div', { class: 'backdrop center' });
  const close = () => { bd.remove(); document.body.classList.remove('locked'); setTimeout(() => URL.revokeObjectURL(url), 60000); };
  const box = h('div', { class: 'modal' },
    h('h3', null, 'Fertig!'), img,
    h('div', { class: 'facts', html: `<b>${nf(geo.W)} × ${nf(geo.H)} px</b> · ${nf(geo.W * geo.H / 1e6, 0)} MP · ${nf(blob.size / 1048576, 1)} MB` }),
    canShare ? h('button', { class: 'btn primary', onclick: async () => {
      try { await navigator.share({ files: [file] }); } catch (e) { if (e.name !== 'AbortError') toast('Teilen nicht möglich. Bitte „Datei laden“ verwenden.'); }
    } }, 'In Fotos sichern oder teilen') : null,
    h('a', { class: 'btn' + (canShare ? '' : ' primary'), href: url, download: name, style: 'text-decoration:none' }, 'Datei laden'),
    h('button', { class: 'btn', onclick: close }, 'Schließen'),
    canShare ? h('p', { style: 'font-size:13px;margin:12px 0 0' }, 'Im Teilen-Menü auf „Bild sichern“ tippen, dann liegt das Mosaik in deiner Fotos-App.') : null);
  bd.append(box); document.body.append(bd); document.body.classList.add('locked');
}

/* ── Daumenkino ────────────────────────────────────── */
// Bildquellen: Fotos, Einzelbilder aus Video/Live Photo oder Gesichter-Morph.
// Jedes Bild ist ein Eintrag {id, date, thumb?, load(maxSide) → {img,w,h,own}, draw?(ctx,W,H)}
const FL = { items: [], playing: true, k: -1, t0: 0, raf: 0, cache: new Map(), loading: new Set(), W: 0, H: 0, style: '' };
const VD = { frames: [], file: null, name: '', dur: 0, ver: 0, stills: false };
const MO = { faces: [], ver: 0, fails: 0, morph: null, key: '', sq: null };

function flipFrames() { return F.orderFrames(act, S.flip.order, E.rng(S.seed * 31 + 7)); }
function flipFps() { return S.flip.src === 'morph' ? 30 : S.flip.fps; }
function flipVideoSize() {
  const A = aspectOf(S.flip.format), s = S.flip.vres, ev = (v) => Math.round(v / 2) * 2;
  return A >= 1 ? { W: ev(s * A), H: s } : { W: s, H: ev(s / A) };
}
// Foto für das Daumenkino laden: aus dem Original (diese Sitzung) mit Seitenverhältnis, sonst die Vorschau
async function loadSource(t, maxSide) {
  if (t.file) { try { return await blobSource(t.file, maxSide); } catch (e) {} }
  return { img: t.bmp, w: t.size, h: t.size };
}
async function blobSource(blob, maxSide) {
  const d = await decode(blob);
  try {
    const k = Math.min(1, maxSide / Math.max(d.w, d.h)), w = Math.max(1, Math.round(d.w * k)), hh = Math.max(1, Math.round(d.h * k));
    return { img: E.resample(d.img, 0, 0, d.w, d.h, w, hh), w, h: hh, own: true };
  } finally { d.done(); }
}
function morphOrdered() {
  const f = MO.faces.slice();
  if (S.flip.morder === 'datum') f.sort((a, b) => (a.date || 0) - (b.date || 0));
  return f;
}
function getMorph() {
  const m = S.flip, key = [MO.ver, m.mdur, m.mhold, m.mloop, m.morder].join();
  if (MO.key !== key) {
    if (MO.morph) MO.morph.dispose();
    MO.morph = new MOR.Morph(morphOrdered().map((f) => ({ canvas: f.bmp, pts: f.pts })), { dur: m.mdur, hold: m.mhold, loop: m.mloop });
    MO.key = key;
  }
  return MO.morph;
}
function morphSquare(R) {
  if (!MO.sq || MO.sq.width !== R) { if (MO.sq) E.free(MO.sq); MO.sq = E.canvas(R, R); }
  return MO.sq;
}
function flipItems() {
  const m = S.flip;
  if (m.src === 'video') {
    return VD.frames.map((f) => ({ id: f.id, date: null, load: (ms) => blobSource(f.blob, ms) }));
  }
  if (m.src === 'morph') {
    if (!MO.faces.length) return [];
    const mo = getMorph(), key = MO.key;
    return Array.from({ length: mo.count }, (_, i) => ({
      id: 'm' + key + '_' + i, date: null,
      load: async (ms) => { const c = E.canvas(ms, ms); mo.draw(E.ctx2d(c), i, ms); return { img: c, w: ms, h: ms, own: true }; },
      draw: (ctx, W, H) => {
        const R = Math.max(W, H), sq = morphSquare(R);
        mo.draw(E.ctx2d(sq), i, R);
        F.composeFrame(ctx, W, H, { img: sq, w: R, h: R }, { date: null }, { fit: 'fill', date: false, bg: S.flip.bg });
      },
    }));
  }
  return flipFrames().map((t) => ({ id: t.id, date: t.date, thumb: { img: t.bmp, w: t.size, h: t.size }, load: (ms) => loadSource(t, ms) }));
}
function flipCount() {
  const m = S.flip;
  if (m.src === 'video') return VD.frames.length;
  if (m.src === 'morph') return MO.faces.length ? getMorph().count : 0;
  return act.length;
}
function flipPaper() { return S.flip.src !== 'morph' && S.flip.paper; }
function flipOpts() {
  const m = S.flip;
  return { fit: m.src === 'morph' ? 'fill' : m.fit, date: m.src === 'fotos' && m.date, bg: flipPaper() ? F.PAPER : m.bg, fade: m.src !== 'morph' && !m.paper && m.fade };
}
// Ton für die Vorschau: iOS erlaubt Audio erst nach einer Berührung
const PA = { actx: null };
function ensureAudio() {
  try {
    if (!PA.actx) PA.actx = new (window.AudioContext || window.webkitAudioContext)();
    if (PA.actx.state !== 'running') PA.actx.resume();
  } catch (e) {}
}
function flipStop() { cancelAnimationFrame(FL.raf); FL.raf = 0; $('#flipPlay').hidden = true; }
function flipClear() { for (const c of FL.cache.values()) E.free(c); FL.cache.clear(); }
function flipStart() {
  flipStop(); busy(false);
  const cv = $('#pv'), st = $('#stage'), em = $('#pvEmpty'), m = S.flip;
  $('#zoomBtn').hidden = true;
  FL.items = flipItems();
  if (!FL.items.length) {
    cv.hidden = true; em.hidden = false;
    em.textContent = m.src === 'video' ? 'Wähle unten ein Live Photo (als Video gesichert) oder ein Video.'
      : m.src === 'morph' ? 'Füge unten mindestens zwei Fotos mit Gesichtern hinzu.'
      : 'Mit dem aktuellen Filter ist kein Foto ausgewählt.';
    $('#pvInfo').textContent = ''; updateOut(); return;
  }
  cv.hidden = false; em.hidden = true;
  const A = aspectOf(m.format), sw = st.clientWidth - 28, sh = st.clientHeight - 28;
  const cw = Math.min(sw, sh * A), ch = cw / A, dpr = Math.min(2.5, window.devicePixelRatio || 1);
  const W = Math.min(m.src === 'morph' ? 800 : 1100, Math.round(cw * dpr)), H = Math.round(W / A);
  const o = flipOpts(), style = [W, H, o.fit, o.date, o.bg, m.src, VD.ver].join();
  if (style !== FL.style) { flipClear(); FL.style = style; }
  FL.W = W; FL.H = H; cv.width = W; cv.height = H;
  cv.style.width = cw + 'px'; cv.style.height = ch + 'px';
  const n = FL.items.length, fps = flipFps();
  FL.durs = flipPaper() ? F.paperDurations(n, fps, m.life, S.seed) : new Float64Array(n).fill(1000 / fps);
  FL.cum = new Float64Array(n + 1); for (let i = 0; i < n; i++) FL.cum[i + 1] = FL.cum[i] + FL.durs[i];
  FL.k = -1; FL.el = 0; FL.t0 = performance.now(); FL.playing = true;
  FL.raf = requestAnimationFrame(flipTick);
  updateOut();
}
function flipComposed(i) {
  const it = FL.items[i]; if (!it || it.draw) return null;
  const c = FL.cache.get(it.id); if (c) return c;
  if (!FL.loading.has(it.id)) {
    FL.loading.add(it.id);
    const style = FL.style, W = FL.W, H = FL.H;
    it.load(Math.max(W, H)).then((src) => {
      FL.loading.delete(it.id);
      if (style !== FL.style) { if (src.own) E.free(src.img); return; }
      const cc = E.canvas(W, H); F.composeFrame(E.ctx2d(cc), W, H, src, it, flipOpts());
      if (src.own) E.free(src.img);
      FL.cache.set(it.id, cc);
      if (FL.cache.size > 36) {           // weit entfernte Bilder freigeben
        const n = FL.items.length, near = new Set();
        for (let j = -2; j < 10; j++) { const f = FL.items[((FL.k + j) % n + n) % n]; if (f) near.add(f.id); }
        for (const [id, v] of FL.cache) { if (!near.has(id)) { E.free(v); FL.cache.delete(id); if (FL.cache.size <= 30) break; } }
      }
    }, () => FL.loading.delete(it.id));
  }
  return null;
}
function flipDraw(i, x) {
  const it = FL.items[i];
  if (it.draw) { it.draw(x, FL.W, FL.H); return; }
  const c = flipComposed(i);
  if (c) { x.drawImage(c, 0, 0); return; }
  if (it.thumb) F.composeFrame(x, FL.W, FL.H, it.thumb, it, flipOpts());
  else { x.fillStyle = S.flip.bg; x.fillRect(0, 0, FL.W, FL.H); }
}
// Bild i als Zeichenfläche (fertig geladen oder vorläufig aus der kleinen Vorschau)
function flipImg(i) {
  const n = FL.items.length; i = ((i % n) + n) % n;
  const c = flipComposed(i); if (c) return c;
  const it = FL.items[i]; if (!it || !it.thumb) return null;
  FL.fb = FL.fb || new Map();
  let f = FL.fb.get(it.id);
  if (!f) {
    f = E.canvas(Math.round(FL.W / 2), Math.round(FL.H / 2));
    F.composeFrame(E.ctx2d(f), f.width, f.height, it.thumb, it, flipOpts());
    FL.fb.set(it.id, f);
    if (FL.fb.size > 40) { const [k0, v0] = FL.fb.entries().next().value; E.free(v0); FL.fb.delete(k0); }
  }
  return f;
}
function flipTick(now) {
  const n = FL.items.length, fps = flipFps(), o = flipOpts(), m = S.flip, paper = flipPaper();
  if (!n) return;
  const cv = $('#pv'), x = cv.getContext('2d'), T = FL.cum[n];
  // rAF-Zeitstempel kann knapp vor t0 liegen → nie negativ werden lassen
  if (FL.playing) FL.el = Math.max(0, now - FL.t0) % T;
  const el = FL.el;
  let lo = 0, hi = n - 1;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (FL.cum[mid] <= el) lo = mid; else hi = mid - 1; }
  const k = lo, u = el - FL.cum[k], d = FL.durs[k];
  for (let j = 1; j <= 6; j++) flipComposed((k + j) % n);
  if (paper) {
    F.drawPaper(x, FL.W, FL.H, { cur: flipImg(k), prev: n > 1 ? flipImg(k - 1) : null, next: n > 1 ? flipImg(k + 1) : null, u, d, k, total: n, life: m.life, bg: m.bg, thumb: m.thumb !== false });
    if (k !== FL.k && FL.playing && m.sound && PA.actx && PA.actx.state === 'running')
      F.paperClick(PA.actx, PA.actx.destination, PA.actx.currentTime + (F.soundAt(d) - u) / 1000, k);
  } else {
    const fadeMs = o.fade ? Math.min(d * 0.6, 450) : 0;
    if (k !== FL.k || (FL.playing && fadeMs && u < fadeMs + 20)) {
      flipDraw(k, x);
      if (FL.playing && fadeMs && u < fadeMs && n > 1) {
        x.globalAlpha = 1 - u / fadeMs;
        const prev = flipComposed((k - 1 + n) % n); if (prev) x.drawImage(prev, 0, 0);
        x.globalAlpha = 1;
      }
    }
  }
  if (k !== FL.k) {
    FL.k = k;
    const it = FL.items[k], sec = T / 1000;
    $('#pvInfo').textContent = `Bild ${k + 1} von ${n} · ${fps} Bilder/s · ${nf(sec, sec < 10 ? 1 : 0)} s` + (it.date && S.flip.src === 'fotos' ? ' · ' + new Date(it.date).toLocaleDateString('de-DE') : '');
  }
  FL.raf = requestAnimationFrame(flipTick);
}
function flipToggle() {
  if (!FL.items.length) return;
  if (flipPaper() && S.flip.sound) ensureAudio();
  FL.playing = !FL.playing;
  if (FL.playing) FL.t0 = performance.now() - FL.el;
  $('#flipPlay').hidden = FL.playing;
}

/* ── Reel: Vorschau und Export ─────────────────────── */
const RL = { P: null, items: [], raf: 0, playing: true, t0: 0, el: 0, cache: new Map(), loading: new Set(), W: 0, H: 0,
  music: null, musicKey: '', src: null, aStart: 0, sound: false, key: '', info: 0 };
function reelSize() { const s = S.reel.vres; return { W: s, H: Math.round(s * 16 / 9 / 2) * 2 }; }
function reelItems() {
  return act.slice().sort((a, b) => (a.date || 0) - (b.date || 0) || a.order - b.order)
    .map((t) => ({ id: t.id, date: t.date, hue: t.hue, light: t.light, w: t.ow || t.size, h: t.oh || t.size, t }));
}
function reelPlan() {
  const m = S.reel, items = reelItems();
  if (!items.length) return null;
  return { items, P: R.planReel(items, { style: m.style, len: m.len, seed: S.seed, title: m.title, date: m.date }) };
}
function reelMute() { if (RL.src) { try { RL.src.stop(); } catch (e) {} RL.src = null; } }
function reelStop() { cancelAnimationFrame(RL.raf); RL.raf = 0; reelMute(); }
function reelClear() { for (const v of RL.cache.values()) if (v.own) E.free(v.img); RL.cache.clear(); R.clearCaches(); }
function reelStart() {
  reelStop(); busy(false);
  const cv = $('#pv'), st = $('#stage'), em = $('#pvEmpty');
  $('#zoomBtn').hidden = true; $('#flipPlay').hidden = true;
  const r = reelPlan();
  RL.P = r ? r.P : null; RL.items = r ? r.items : [];
  if (!RL.P) {
    cv.hidden = true; em.hidden = false; em.textContent = 'Mit dem aktuellen Filter ist kein Foto ausgewählt.';
    $('#pvInfo').textContent = ''; updateOut(); return;
  }
  cv.hidden = false; em.hidden = true;
  const A = 9 / 16, sw = st.clientWidth - 28, sh = st.clientHeight - 28;
  const cw = Math.min(sw, sh * A), ch = cw / A, dpr = Math.min(2, window.devicePixelRatio || 1);
  const W = Math.min(720, Math.round(cw * dpr)), H = Math.round(W / A);
  if (W !== RL.W) reelClear();
  RL.W = W; RL.H = H; cv.width = W; cv.height = H; cv.style.width = cw + 'px'; cv.style.height = ch + 'px';
  const key = [S.reel.style, S.reel.len, S.seed, RL.items.length].join();
  if (key !== RL.key) { RL.key = key; RL.el = 0; }
  RL.el = Math.max(0, Math.min(RL.el, RL.P.T - 0.05));
  RL.playing = true; RL.t0 = performance.now() - RL.el * 1000;
  if (RL.sound) reelSound();
  RL.raf = requestAnimationFrame(reelTick);
  updateOut();
}
async function reelMusicBuf() {
  const P = RL.P, k = [P.style, P.T, P.mainEnd, P.dropAt, P.introBars].join();
  if (RL.musicKey === k && RL.music) return RL.music;
  RL.musicKey = k; RL.music = null;
  $('#pvInfo').textContent = 'Musik wird erzeugt …';
  const buf = await R.renderMusic(P);
  if (RL.musicKey !== k) return null;
  RL.music = buf; return buf;
}
// Musik ab der aktuellen Stelle abspielen (iOS: ensureAudio muss direkt in der Berührung laufen)
async function reelSound() {
  if (!S.reel.music) return;
  ensureAudio(); if (!PA.actx) return;
  let buf;
  try { buf = await reelMusicBuf(); } catch (e) { console.error(e); return; }
  if (!buf || !RL.playing || S.mode !== 'reel' || !RL.sound) return;
  reelMute();
  const src = PA.actx.createBufferSource(); src.buffer = buf; src.connect(PA.actx.destination);
  const off = Math.min(RL.el, buf.duration - 0.05), at = PA.actx.currentTime + 0.03;
  src.start(at, off); RL.src = src; RL.aStart = at - off;
}
function reelImg(i) {
  const it = RL.items[i]; if (!it) return null;
  const c = RL.cache.get(it.id); if (c) return c;
  return it.t.bmp ? { img: it.t.bmp, w: it.t.size, h: it.t.size } : null;
}
function reelLoad(i) {
  const it = RL.items[i]; if (!it || RL.cache.has(it.id) || RL.loading.has(it.id)) return;
  RL.loading.add(it.id);
  const W = RL.W;
  loadSource(it.t, Math.round(RL.H * 1.15)).then((src) => {
    RL.loading.delete(it.id);
    if (W !== RL.W) { if (src.own) E.free(src.img); return; }
    RL.cache.set(it.id, src);
    if (RL.cache.size > 14 && RL.P) {
      const keep = new Set(R.neededAt(RL.P, RL.el, 6).map((j) => RL.items[j] && RL.items[j].id));
      for (const [id, v] of RL.cache) if (!keep.has(id)) { if (v.own) E.free(v.img); RL.cache.delete(id); if (RL.cache.size <= 10) break; }
    }
  }, () => RL.loading.delete(it.id));
}
function reelTick(now) {
  const P = RL.P; if (!P) return;
  const x = $('#pv').getContext('2d');
  if (RL.playing) {
    RL.el = RL.src && PA.actx ? PA.actx.currentTime - RL.aStart : (now - RL.t0) / 1000;
    if (RL.el >= P.T) { RL.el = 0; RL.t0 = now; if (RL.src) { reelMute(); reelSound(); } }
    if (RL.el < 0) RL.el = 0;
  }
  const t = RL.el;
  R.neededAt(P, t, 4).forEach(reelLoad);
  R.drawReel(x, RL.W, RL.H, P, t, reelImg, (i) => RL.items[i].id);
  if (now - RL.info > 250) {
    RL.info = now;
    const mmss = (v) => `${Math.floor(v / 60)}:${String(Math.floor(v % 60)).padStart(2, '0')}`;
    $('#pvInfo').textContent = `${mmss(t)} / ${mmss(P.T)} · ${P.used.length} Fotos` + (S.reel.music ? (RL.sound ? ' · mit Musik' : ' · Tippen für Musik') : '');
  }
  RL.raf = requestAnimationFrame(reelTick);
}
function reelToggle() {
  if (!RL.P) return;
  if (S.reel.music && !RL.sound) {           // erste Berührung: Ton an, weiterspielen
    RL.sound = true; RL.playing = true; RL.t0 = performance.now() - RL.el * 1000; $('#flipPlay').hidden = true; reelSound(); return;
  }
  RL.playing = !RL.playing;
  if (RL.playing) { RL.t0 = performance.now() - RL.el * 1000; if (RL.sound) reelSound(); } else reelMute();
  $('#flipPlay').hidden = RL.playing;
}
async function exportReel() {
  const m = S.reel, r = reelPlan(); if (!r) return;
  const { P, items } = r, { W, H } = reelSize();
  reelStop();
  let lock = null; try { lock = await navigator.wakeLock.request('screen'); } catch (e) {}
  const Pm = progressModal('Reel wird erstellt', 'Bitte die App geöffnet lassen und den Bildschirm nicht sperren, bis das Video fertig ist.');
  try {
    const blobs = new Map();
    for (let j = 0; j < P.used.length; j++) {
      if (Pm.cancelled) throw new Error('abort');
      const i = P.used[j], src = await loadSource(items[i].t, Math.round(H * 1.2));
      const c = E.canvas(src.w, src.h); E.ctx2d(c).drawImage(src.img, 0, 0, src.w, src.h); if (src.own) E.free(src.img);
      blobs.set(i, await toBlob(c, 'image/jpeg', 0.92)); E.free(c);
      Pm.set(0.25 * (j + 1) / P.used.length, `Fotos vorbereiten: ${j + 1} von ${P.used.length}`);
      if (j % 3 === 2) await frame();
    }
    let music = null;
    if (m.music) { Pm.set(0.27, 'Musik wird erzeugt …'); await frame(); music = await R.renderMusic(P); }
    const getSrc = async (i) => {
      const b = blobs.get(i);
      try { const bm = await createImageBitmap(b); return { img: bm, w: bm.width, h: bm.height, close: () => bm.close() }; } catch (e) {
        const d = await decode(b); const c = E.canvas(d.w, d.h); E.ctx2d(c).drawImage(d.img, 0, 0); d.done();
        return { img: c, w: c.width, h: c.height, close: () => E.free(c) };
      }
    };
    const { blob, mime } = await R.recordReel({ W, H, P, music, getSrc, idOf: (i) => 'x' + items[i].id,
      onProgress: (p) => Pm.set(0.3 + 0.7 * p, `Aufnahme (Echtzeit): ${Math.round(p * 100)} %`), isCancelled: () => Pm.cancelled });
    Pm.close();
    const ext = mime.includes('mp4') ? 'mp4' : 'webm', poster = URL.createObjectURL(blobs.get(P.shots[0].i));
    showFileResult(blob, `Reel-${W}x${H}.${ext}`, { video: true, poster,
      facts: `<b>${W} × ${H}</b> · ${nf(P.T, 0)} s · ${nf(blob.size / 1048576, 1)} MB` + (music && /mp4a|opus/.test(mime) ? ' · mit Musik' : ''),
      hint: ext === 'mp4' ? 'Im Teilen-Menü „Video sichern“ wählen oder direkt Instagram auswählen. Im Video ist oben und unten Platz für die Bedienelemente von Reels und Stories.' : 'Dieser Browser erzeugt WebM-Videos. Die Fotos-App auf dem iPhone kann sie nicht sichern, „Datei laden“ funktioniert.' });
  } catch (e) {
    Pm.close();
    if (e.message !== 'abort') { console.error(e); alert('Das Reel konnte nicht erstellt werden: ' + e.message); }
  } finally {
    if (lock) lock.release().catch(() => {});
    if (S.mode === 'reel') reelStart();
  }
}

/* ── Bilder aus Videos ─────────────────────────────── */
async function stillsFromVideos(fileList) {
  const files = [...fileList].filter(isVideoFile);
  if (!files.length) { toast('Bitte Videos auswählen.'); return; }
  flipStop(); reelStop();
  const P = progressModal('Bilder aus Videos', 'Jedes Bild wird auf Schärfe geprüft, ähnliche Bilder werden zusammengefasst. Alles bleibt auf dem Gerät.');
  const videos = [], fails = [];
  try {
    for (let k = 0; k < files.length; k++) {
      const f = files[k], pre = files.length > 1 ? `Video ${k + 1} von ${files.length} · ` : '';
      if (P.cancelled) throw new Error('abort');
      P.set(k / files.length, pre + 'wird geöffnet …');
      try {
        const date = (await ST.videoDate(f)) || f.lastModified || null;
        const v = await ST.readVideo(f, { isCancelled: () => P.cancelled,
          onProgress: (p) => P.set((k + p) / files.length, pre + `${Math.round(p * 100)} %`), onStatus: (t) => P.set(k / files.length, pre + t) });
        const base = (f.name || 'Video').replace(/\.[^.]+$/, '');
        v.scenes.forEach((s) => { s.date = date ? date + s.t * 1000 : null; s.name = base; });
        videos.push(v);
      } catch (e) { if (e.message === 'abort') throw e; fails.push(`${f.name || 'Video'}: ${e.message}`); }
    }
  } catch (e) {
    P.close(); videos.forEach((v) => (v.scenes = [])); if (e.message !== 'abort') alert(e.message); return;
  }
  P.close();
  if (fails.length) toast(`${fails.length} Video${fails.length > 1 ? 's' : ''} nicht lesbar: ${fails[0]}`, 5000);
  if (!videos.some((v) => v.scenes.length)) { if (videos.length) alert('In diesem Video wurden keine scharfen Bilder gefunden.'); return; }
  stillsSheet(videos);
}
function stillsSheet(videos) {
  const urls = new Map(), off = new Set();
  const url = (s) => { if (!urls.has(s)) urls.set(s, URL.createObjectURL(s.blob)); return urls.get(s); };
  const sum = h('p', { class: 'note', style: 'margin:0 4px 12px' }), grid = h('div', { class: 'libgrid' });
  let sel = null;
  const render = () => {
    sel = ST.select(videos, S.stillsLevel);
    const n = sel.keep.filter((s) => !off.has(s)).length;
    sum.textContent = `${nf(sel.frames)} Bilder aus ${videos.length > 1 ? nf(videos.length) + ' Videos' : 'dem Video'} geprüft, ${nf(sel.keep.length)} scharfe und unterschiedliche behalten. Aussortiert: ${nf(sel.blurry)} unscharf, ${nf(sel.dups)} doppelt oder fast gleich`
      + (sel.flat ? `, ${nf(sel.flat)} leer` : '') + '. Antippen nimmt ein Bild heraus.';
    grid.textContent = '';
    for (const s of sel.keep) {
      const cell = h('div', { class: off.has(s) ? 'off' : '' }, h('img', { src: url(s), alt: '', loading: 'lazy' }));
      cell.addEventListener('click', () => { if (off.has(s)) off.delete(s); else off.add(s); cell.classList.toggle('off'); updateBtns(); });
      grid.append(cell);
    }
    updateBtns();
  };
  const chosen = () => sel.keep.filter((s) => !off.has(s));
  const pad = (v) => String(Math.floor(v)).padStart(2, '0');
  const asFiles = () => chosen().map((s, i) => new File([s.blob], `${s.name}_${Math.floor(s.t / 60)}m${pad(s.t % 60)}s${pad((s.t % 1) * 100)}.jpg`,
    { type: 'image/jpeg', lastModified: s.date || Date.now() + i }));
  const addBtn = h('button', { class: 'btn primary', onclick: () => { const fs = asFiles(); close(); addFiles(fs); } });
  const canShareMany = !!(navigator.canShare && navigator.canShare({ files: [new File([new Blob(['x'], { type: 'image/jpeg' })], 'a.jpg', { type: 'image/jpeg' })] }));
  const shareBtn = canShareMany ? h('button', { class: 'btn', onclick: async () => {
    try { await navigator.share({ files: asFiles() }); } catch (e) { if (e.name !== 'AbortError') toast('Teilen nicht möglich. Bitte „Als ZIP laden“ verwenden.'); }
  } }) : null;
  const zipBtn = h('button', { class: 'btn', onclick: async () => {
    const z = await ST.makeZip(asFiles()), u = URL.createObjectURL(z), a = h('a', { href: u, download: `Bilder-aus-Video-${chosen().length}.zip` });
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 60000);
  } }, 'Als ZIP laden');
  function updateBtns() {
    const n = chosen().length;
    addBtn.textContent = `${nf(n)} Bild${n === 1 ? '' : 'er'} zur Auswahl hinzufügen`; addBtn.disabled = !n;
    if (shareBtn) { shareBtn.textContent = 'In Fotos sichern oder teilen'; shareBtn.disabled = !n; }
    zipBtn.disabled = !n;
  }
  const body = h('div', null,
    h('div', { class: 'group', style: 'margin-bottom:12px' }, segment('', ST.LEVELS, () => S.stillsLevel, (v) => { S.stillsLevel = v; off.clear(); render(); })),
    sum, grid);
  const foot = h('div', { class: 'btns', style: 'margin-top:16px;display:grid;gap:8px' }, addBtn, shareBtn, zipBtn);
  const s = sheet('Bilder aus Videos', { label: '' }, { label: 'Fertig' }, body, foot);
  const close = () => s.close();
  const obs = new MutationObserver(() => { if (!s.bd.isConnected) { obs.disconnect(); for (const u of urls.values()) URL.revokeObjectURL(u); videos.length = 0; } });
  obs.observe(document.body, { childList: true });
  render();
}

/* Video / Live Photo laden */
const isVideoFile = (f) => /^video\//.test(f.type) || /\.(mov|mp4|m4v|3gp|webm)$/i.test(f.name || '');
function pickVideoFiles(fileList) {
  const files = [...fileList]; if (!files.length) return;
  const vid = files.find(isVideoFile);
  if (vid) {
    if (files.length > 1) toast('Es wird nur das erste Video verwendet.', 3000);
    loadVideo(vid);
  } else if (files.length === 1) {
    liveStillHint();
  } else loadStills(files);
}
// Safari gibt bei einem Live Photo nur das Standbild heraus, nicht die Bewegung
function liveStillHint() {
  const box = h('div', { class: 'modal' },
    h('h3', null, 'Nur das Standbild angekommen'),
    h('p', null, 'Bei einem Live Photo gibt das iPhone an Web-Apps nur das Foto weiter, nicht die Bewegung. So geht es trotzdem:'),
    h('p', null, '1. In der Fotos-App das Live Photo öffnen.\n2. Auf Teilen tippen und „Als Video sichern“ wählen.\n3. Hier erneut „Live Photo oder Video wählen“ und das neue Video (ganz oben unter „Neueste“) nehmen.'),
    h('p', null, 'Tipp: Wählst du mehrere Fotos auf einmal (z. B. Serienbilder), wird jedes Foto ein Bild im Daumenkino.'),
    h('button', { class: 'btn primary', onclick: () => bd.remove() }, 'Verstanden'));
  box.querySelectorAll('p')[1].style.whiteSpace = 'pre-line';
  const bd = h('div', { class: 'backdrop center' }, box);
  document.body.append(bd);
}
async function loadVideo(file) {
  flipStop();
  const P = progressModal('Video wird zerlegt', 'Die Einzelbilder werden aus dem Video gelesen. Alles bleibt auf dem Gerät.');
  P.set(0, 'Video wird geöffnet …');
  try {
    const r = await F.extractVideoFrames(file, { perSec: S.flip.vper, maxFrames: 240, maxSide: 1440,
      onProgress: (p) => P.set(p, `${Math.round(p * 100)} %`), onStatus: (t) => P.set(0, t), isCancelled: () => P.cancelled });
    VD.ver++;
    VD.frames = r.frames.map((f, i) => ({ ...f, id: 'v' + VD.ver + '_' + i }));
    VD.file = file; VD.name = file.name || 'Video'; VD.dur = r.duration; VD.stills = false;
    P.close();
    if (r.frames.length >= 240) toast('Langes Video: Es wurden 240 Bilder gleichmäßig verteilt übernommen.', 4000);
  } catch (e) {
    P.close();
    if (e.message !== 'abort') alert('Das Video konnte nicht gelesen werden: ' + e.message
      + '\n\nTipp: Ein Live Photo vorher in der Fotos-App über Teilen → „Als Video sichern“ in ein Video umwandeln.');
  }
  buildModeUI(); schedule(0);
}
// Mehrere Fotos (Serienbilder, Live-Photo-Standbilder) als Einzelbilder, sortiert nach Aufnahmezeit
async function loadStills(files) {
  flipStop();
  const P = progressModal('Fotos werden vorbereitet', 'Jedes Foto wird ein Bild im Daumenkino. Alles bleibt auf dem Gerät.');
  const out = []; let fails = 0;
  try {
    for (let i = 0; i < files.length && i < 240; i++) {
      if (P.cancelled) throw new Error('abort');
      P.set(i / files.length, `Foto ${i + 1} von ${files.length}`);
      try {
        const date = await withTimeout(exifDate(files[i]), 8000, 'EXIF').catch(() => null);
        const src = await blobSource(files[i], 1440);
        const blob = await toBlob(src.img, 'image/jpeg', 0.9);
        out.push({ blob, w: src.w, h: src.h, date: date || files[i].lastModified || 0, i });
        E.free(src.img);
      } catch (e) { fails++; }
    }
    if (out.length < 2) throw new Error('Es konnten nicht genug Fotos gelesen werden.');
    out.sort((a, b) => (a.date - b.date) || (a.i - b.i));
    VD.ver++;
    VD.frames = out.map((f, i) => ({ blob: f.blob, w: f.w, h: f.h, id: 'v' + VD.ver + '_' + i }));
    VD.file = null; VD.name = `${out.length} Fotos`; VD.dur = 0; VD.stills = true;
    P.close();
    if (fails) toast(`${fails} Fotos konnten nicht gelesen werden.`, 3500);
    if (files.length > 240) toast('Es wurden die ersten 240 Fotos übernommen.', 3500);
  } catch (e) {
    P.close();
    if (e.message !== 'abort') alert(e.message);
  }
  buildModeUI(); schedule(0);
}

/* Gesichter hinzufügen: erkennen und ausrichten, alles lokal */
async function addFaces(fileList) {
  const files = [...fileList]; if (!files.length) return;
  flipStop();
  const P = progressModal('Gesichter werden erkannt', 'Beim ersten Mal wird die Gesichtserkennung geladen (ca. 2 MB, danach offline). Die Fotos bleiben auf dem Gerät.');
  P.set(0, 'Gesichtserkennung wird geladen …');
  let fails = 0, added = 0;
  try {
    await MOR.loadModel();
    for (let i = 0; i < files.length && !P.cancelled; i++) {
      P.set(i / files.length, `Foto ${i + 1} von ${files.length}`);
      try {
        const date = await withTimeout(exifDate(files[i]), 8000, 'EXIF').catch(() => null);
        const src = await blobSource(files[i], 2000);
        const pts = await MOR.findFace(src.img, src.w, src.h);
        if (!pts) { fails++; E.free(src.img); continue; }
        const al = MOR.alignFace(src.img, src.w, src.h, pts);
        E.free(src.img);
        const th = E.resample(al.canvas, 0, 0, MOR.SIZE, MOR.SIZE, 160, 160);
        const url = URL.createObjectURL(await toBlob(th, 'image/jpeg', 0.85)); E.free(th);
        MO.faces.push({ id: uid(), bmp: await toBitmap(al.canvas), pts: al.pts, url, date: date || files[i].lastModified || null });
        added++;
      } catch (e) { fails++; }
    }
    MO.fails = fails; MO.ver++;
    P.close();
    if (!added && fails) toast('In den gewählten Fotos wurde kein Gesicht gefunden.', 4000);
  } catch (e) {
    P.close(); alert('Die Gesichtserkennung konnte nicht gestartet werden: ' + e.message);
  }
  buildModeUI(); schedule(0);
}
function removeFace(f) {
  MO.faces = MO.faces.filter((x) => x !== f);
  URL.revokeObjectURL(f.url); if (f.bmp.close) f.bmp.close();
  MO.ver++; buildModeUI(); schedule(0);
}

async function exportFlip() {
  const m = S.flip, items = flipItems(), n = items.length, fps = flipFps(), o = flipOpts();
  if (!n) return;
  flipStop();
  let lock = null; try { lock = await navigator.wakeLock.request('screen'); } catch (e) {}
  const P = progressModal(m.out === 'video' ? 'Video wird erstellt' : 'Druckbogen wird erstellt',
    m.out === 'video' ? 'Bitte die App geöffnet lassen und den Bildschirm nicht sperren, bis das Video fertig ist.' : `${nf(n)} Karten auf ${nf(Math.ceil(n / F.PER_PAGE))} Seiten A4.`);
  const name = { fotos: 'Daumenkino', video: 'Daumenkino-LivePhoto', morph: 'Gesichter-Morph' }[m.src];
  try {
    if (m.out === 'video') {
      const { W, H } = flipVideoSize(), blobs = new Array(n);
      for (let i = 0; i < n; i++) {
        if (P.cancelled) throw new Error('abort');
        const src = await items[i].load(Math.max(W, H));
        const c = E.canvas(W, H); F.composeFrame(E.ctx2d(c), W, H, src, items[i], o);
        if (src.own) E.free(src.img);
        blobs[i] = await toBlob(c, 'image/jpeg', 0.92); E.free(c);
        P.set(0.4 * (i + 1) / n, `Bilder vorbereiten: ${i + 1} von ${n}`);
        if (i % 4 === 3) await frame();
      }
      const poster = URL.createObjectURL(blobs[0]);
      const getFrame = async (i) => {
        try { return await createImageBitmap(blobs[i]); } catch (e) {
          const d = await decode(blobs[i]); const c = E.canvas(d.w, d.h); E.ctx2d(c).drawImage(d.img, 0, 0); d.done(); return c;
        }
      };
      const N = n * m.loops, paper = flipPaper();
      const durs = paper ? F.paperDurations(N, fps, m.life, S.seed) : new Float64Array(N).fill(1000 / fps);
      const paint = paper
        ? (x, k, u, d, img) => F.drawPaper(x, W, H, { cur: img(0), prev: k > 0 ? img(-1) : null, next: img(1), u, d, k: k % n, total: n, life: m.life, bg: m.bg, thumb: m.thumb !== false })
        : (x, k, u, d, img) => {
          const cur = img(0), prev = k > 0 ? img(-1) : null, fadeMs = o.fade ? Math.min(d * 0.6, 450) : 0;
          if (prev && fadeMs && u < fadeMs) { x.globalAlpha = 1; x.drawImage(prev, 0, 0, W, H); x.globalAlpha = u / fadeMs; x.drawImage(cur, 0, 0, W, H); x.globalAlpha = 1; }
          else x.drawImage(cur, 0, 0, W, H);
        };
      const { blob, mime } = await F.recordVideo({ W, H, N, count: n, durs, getFrame, paint,
        sound: paper && m.sound ? F.paperClick : null, soundAt: F.soundAt,
        onProgress: (p) => P.set(0.4 + 0.6 * p, `Aufnahme (Echtzeit): ${Math.round(p * 100)} %`), isCancelled: () => P.cancelled });
      P.close();
      const ext = mime.includes('mp4') ? 'mp4' : 'webm';
      showFileResult(blob, `${name}-${W}x${H}.${ext}`, { video: true, poster,
        facts: `<b>${W} × ${H}</b> · ${nf(durs.reduce((a, b) => a + b, 0) / 1000, 1)} s · ${nf(blob.size / 1048576, 1)} MB` + (paper && m.sound && /mp4a|opus/.test(mime) ? ' · mit Ton' : ''),
        hint: ext === 'mp4' ? 'Im Teilen-Menü auf „Video sichern“ tippen, dann liegt das Video in deiner Fotos-App.' : 'Dieser Browser erzeugt WebM-Videos. Die Fotos-App auf dem iPhone kann sie nicht sichern, „Datei laden“ funktioniert.' });
    } else {
      const dpi = 200, pages = Math.ceil(n / F.PER_PAGE), out = [];
      let poster = null;
      for (let p = 0; p < pages; p++) {
        const cards = [];
        for (let j = 0; j < F.PER_PAGE && p * F.PER_PAGE + j < n; j++) {
          if (P.cancelled) throw new Error('abort');
          const i = p * F.PER_PAGE + j;
          cards.push({ no: i + 1, t: items[i], src: await items[i].load(800) });
          P.set((i + 1) / n * 0.95, `Karte ${i + 1} von ${n}`);
        }
        const mm = dpi / 25.4, c = E.canvas(Math.round(210 * mm), Math.round(297 * mm));
        F.drawPrintPage(E.ctx2d(c), dpi, cards, p + 1, pages, o);
        cards.forEach((it) => { if (it.src.own) E.free(it.src.img); });
        const b = await toBlob(c, 'image/jpeg', 0.9);
        if (!poster) poster = URL.createObjectURL(b);
        out.push({ bytes: new Uint8Array(await b.arrayBuffer()), w: c.width, h: c.height });
        E.free(c);
      }
      const pdf = F.makePdf(out);
      P.close();
      showFileResult(pdf, `${name}-${n}-Karten.pdf`, { image: poster,
        facts: `<b>${pages} Seite${pages === 1 ? '' : 'n'} A4</b> · ${n} Karten · ${nf(pdf.size / 1048576, 1)} MB`,
        hint: 'Zum Drucken im Teilen-Menü „Drucken“ wählen und die Größe auf 100 % lassen. Oder „In Dateien sichern“.' });
    }
  } catch (e) {
    P.close();
    if (e.message !== 'abort') { console.error(e); alert('Das Daumenkino konnte nicht erstellt werden: ' + e.message); }
  } finally {
    if (lock) lock.release().catch(() => {});
    if (S.mode === 'flip') flipStart();
  }
}

function showFileResult(blob, name, o) {
  const file = new File([blob], name, { type: blob.type });
  const url = URL.createObjectURL(blob);
  const canShare = !!(navigator.canShare && navigator.canShare({ files: [file] }));
  const media = o.video ? h('video', { class: 'res', src: url, poster: o.poster, controls: true, playsinline: true, loop: true, muted: true, autoplay: true })
    : h('img', { class: 'res', src: o.image, alt: 'Vorschau' });
  const bd = h('div', { class: 'backdrop center' });
  const close = () => { bd.remove(); document.body.classList.remove('locked'); setTimeout(() => { URL.revokeObjectURL(url); if (o.poster) URL.revokeObjectURL(o.poster); if (o.image) URL.revokeObjectURL(o.image); }, 60000); };
  const box = h('div', { class: 'modal' }, h('h3', null, 'Fertig!'), media, h('div', { class: 'facts', html: o.facts }),
    canShare ? h('button', { class: 'btn primary', onclick: async () => {
      try { await navigator.share({ files: [file] }); } catch (e) { if (e.name !== 'AbortError') toast('Teilen nicht möglich. Bitte „Datei laden“ verwenden.'); }
    } }, o.video ? 'In Fotos sichern oder teilen' : 'Drucken, sichern oder teilen') : null,
    h('a', { class: 'btn' + (canShare ? '' : ' primary'), href: url, download: name, style: 'text-decoration:none' }, 'Datei laden'),
    h('button', { class: 'btn', onclick: close }, 'Schließen'),
    h('p', { style: 'font-size:13px;margin:12px 0 0' }, o.hint));
  bd.append(box); document.body.append(bd); document.body.classList.add('locked');
}

/* ── Vollbild-Betrachter mit Zoom ──────────────────── */
const V = { s: 1, tx: 0, ty: 0, fit: 1, ptrs: new Map(), raf: 0, lastTap: 0, moved: false, pinch: null };
function openViewer() {
  if (!L || !pvGeo) return;
  const vw = $('#viewer'); vw.hidden = false; document.body.classList.add('locked');
  $('.vhint', vw).style.opacity = 1; setTimeout(() => $('.vhint', vw).style.opacity = 0, 2600);
  vResize(); vFit(); vDraw();
}
function closeViewer() { $('#viewer').hidden = true; document.body.classList.remove('locked'); }
function vResize() {
  const cv = $('#viewer canvas'), d = window.devicePixelRatio || 1;
  cv.width = Math.round(innerWidth * d); cv.height = Math.round(innerHeight * d);
}
function vFit() {
  const cv = $('#viewer canvas');
  V.fit = Math.min(cv.width / pvGeo.W, cv.height / pvGeo.H) * 0.94;
  V.s = V.fit; V.tx = (cv.width - pvGeo.W * V.s) / 2; V.ty = (cv.height - pvGeo.H * V.s) / 2;
}
function vMax() { const big = Math.max(64, ...act.slice(0, 50).map((t) => t.size)); return Math.max(V.fit * 2, big * 1.6 / pvGeo.cellPx); }
function vClamp() {
  const cv = $('#viewer canvas'), W = pvGeo.W * V.s, H = pvGeo.H * V.s, m = 0.4;
  V.tx = W < cv.width ? (cv.width - W) / 2 : Math.min(cv.width * m, Math.max(cv.width * (1 - m) - W, V.tx));
  V.ty = H < cv.height ? (cv.height - H) / 2 : Math.min(cv.height * m, Math.max(cv.height * (1 - m) - H, V.ty));
}
function vDraw(fast) {
  cancelAnimationFrame(V.raf);
  V.raf = requestAnimationFrame(() => {
    const cv = $('#viewer canvas'), x = cv.getContext('2d');
    x.setTransform(1, 0, 0, 1, 0, 0); x.fillStyle = '#0b0b0c'; x.fillRect(0, 0, cv.width, cv.height);
    const rx = Math.max(0, -V.tx / V.s), ry = Math.max(0, -V.ty / V.s);
    const rw = Math.min(pvGeo.W, (cv.width - V.tx) / V.s) - rx, rh = Math.min(pvGeo.H, (cv.height - V.ty) / V.s) - ry;
    if (rw <= 0 || rh <= 0) return;
    if (pvGeo.cellPx * V.s < 14) {
      x.imageSmoothingEnabled = true; x.imageSmoothingQuality = 'high';
      x.drawImage($('#pv'), V.tx, V.ty, pvGeo.W * V.s, pvGeo.H * V.s);
    } else {
      // Ausschnitt mit Kacheln in voller Vorschau-Schärfe
      x.save(); x.beginPath(); x.rect(V.tx + rx * V.s, V.ty + ry * V.s, rw * V.s, rh * V.s); x.clip();
      E.render(x, L, pvGeo, thumb, rx, ry, rw, rh, V.s, { seamless: true, fast, tx: V.tx, ty: V.ty });
      x.restore();
    }
  });
}
function vZoomAt(f, px, py) {
  const ns = Math.max(V.fit * 0.8, Math.min(vMax(), V.s * f)); f = ns / V.s;
  V.tx = px - (px - V.tx) * f; V.ty = py - (py - V.ty) * f; V.s = ns;
}
function initViewer() {
  const vw = $('#viewer'), cv = $('canvas', vw), d = () => window.devicePixelRatio || 1;
  $('.close', vw).addEventListener('click', closeViewer);
  cv.addEventListener('pointerdown', (e) => {
    cv.setPointerCapture(e.pointerId);
    V.ptrs.set(e.pointerId, { x: e.clientX * d(), y: e.clientY * d(), x0: e.clientX, y0: e.clientY });
    if (V.ptrs.size === 1) V.moved = false; else V.moved = true;
    if (V.ptrs.size === 2) {
      const [a, b] = [...V.ptrs.values()];
      V.pinch = { dist: Math.hypot(a.x - b.x, a.y - b.y), s: V.s, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2, tx: V.tx, ty: V.ty };
    }
  });
  cv.addEventListener('pointermove', (e) => {
    const p = V.ptrs.get(e.pointerId); if (!p) return;
    const nx = e.clientX * d(), ny = e.clientY * d();
    if (V.ptrs.size === 1) { V.tx += nx - p.x; V.ty += ny - p.y; }
    p.x = nx; p.y = ny;
    if (Math.hypot(e.clientX - p.x0, e.clientY - p.y0) > 8) V.moved = true;
    if (V.ptrs.size === 2 && V.pinch) {
      const [a, b] = [...V.ptrs.values()], P = V.pinch;
      const dist = Math.hypot(a.x - b.x, a.y - b.y), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      const ns = Math.max(V.fit * 0.8, Math.min(vMax(), P.s * dist / P.dist)), f = ns / P.s;
      V.s = ns; V.tx = mx - (P.mx - P.tx) * f; V.ty = my - (P.my - P.ty) * f;
    }
    vClamp(); vDraw(true);
  });
  const up = (e) => {
    const was = V.ptrs.size; V.ptrs.delete(e.pointerId);
    if (V.ptrs.size < 2) V.pinch = null;
    if (was === 1 && !V.moved) {
      const now = performance.now();
      if (now - V.lastTap < 320) {
        const px = e.clientX * d(), py = e.clientY * d();
        if (V.s > V.fit * 1.5) vFit(); else vZoomAt(4, px, py);
        vClamp(); V.lastTap = 0;
      } else V.lastTap = now;
    }
    vDraw(false);
  };
  cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
  cv.addEventListener('wheel', (e) => { e.preventDefault(); vZoomAt(Math.exp(-e.deltaY * 0.0022), e.clientX * d(), e.clientY * d()); vClamp(); vDraw(); }, { passive: false });
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !vw.hidden) closeViewer(); });
}

/* ── Startseite: kleine Illustrationen ─────────────── */
function drawHero() {
  const c = $('#heroCv'), x = c.getContext('2d'), W = c.width, H = c.height, r = E.rng(7);
  const cols = 32, cell = W / cols, rows = Math.ceil(H / cell);
  const heart = SHAPES[0]; if (!heart.bbox) heart.bbox = E.measureBBox(heart.draw);
  const cov = E.shapeCoverage(heart, cols, rows, 0.1);
  for (let y = 0; y < rows; y++) for (let xx = 0; xx < cols; xx++) {
    const inside = cov[y * cols + xx] > 0.5;
    x.fillStyle = inside ? `hsl(${(335 + xx * 1.6 + y * 1.2 + r() * 16) % 360},${72 + r() * 22}%,${52 + r() * 16}%)`
      : `hsl(${232 + xx * 1.2 + r() * 20},${28 + r() * 22}%,${20 + r() * 16}%)`;
    x.fillRect(xx * cell + 2, y * cell + 2, cell - 4, cell - 4);
  }
  document.querySelectorAll('[data-ic]').forEach((cv) => {
    const k = cv.getContext('2d'), n = 6, s = cv.width / n, kind = cv.dataset.ic, rr = E.rng(kind.length * 31);
    const cvv = kind === 'form' ? E.shapeCoverage(heart, n, n, 0.02) : null;
    for (let y = 0; y < n; y++) for (let xx = 0; xx < n; xx++) {
      let col;
      if (kind === 'raster') col = `hsl(${(xx + y) * 28 + 180},70%,${55 + rr() * 15}%)`;
      else if (kind === 'form') col = cvv[y * n + xx] > 0.45 ? `hsl(${340 + rr() * 30},80%,${55 + rr() * 12}%)` : 'rgba(128,128,128,.18)';
      else { const d = Math.hypot(xx - 3.6, y - 2.2); col = `hsl(${30 + d * 30},${80 - d * 6}%,${78 - d * 9 + rr() * 6}%)`; }
      k.fillStyle = col; k.fillRect(xx * s + 1.5, y * s + 1.5, s - 3, s - 3);
    }
  });
}

/* ── Start ─────────────────────────────────────────── */
// Nach dem Schließen der Fotoauswahl braucht iOS manchmal lange (HEIC umwandeln, Originale aus iCloud laden),
// bevor die App die Fotos bekommt. In der Zeit zeigen wir einen Hinweis statt eines leeren Bildschirms.
let waitBox = null, waitT = 0;
function pickPhotos() {
  const inp = $('#inPhotos');
  const arm = () => {
    window.removeEventListener('focus', arm); document.removeEventListener('visibilitychange', vis);
    clearTimeout(waitT);
    waitT = setTimeout(() => {
      if (waitBox) return;
      waitBox = progressModal('Fotos werden übergeben …',
        'iOS bereitet die ausgewählten Fotos vor. Bei vielen Fotos oder Fotos aus iCloud kann das etwas dauern.');
      waitBox.box.querySelector('.track i').classList.add('indet');
      waitBox.box.querySelector('.btn').onclick = hideWait;
    }, 700);
  };
  const vis = () => { if (!document.hidden) arm(); };
  window.addEventListener('focus', arm); document.addEventListener('visibilitychange', vis);
  inp.click();
}
function hideWait() { clearTimeout(waitT); if (waitBox) { waitBox.close(); waitBox = null; } }

function wire() {
  $('#inPhotos').addEventListener('change', (e) => { hideWait(); const f = e.target.files; if (f && f.length) addFiles(f); e.target.value = ''; });
  $('#inPhotos').addEventListener('cancel', hideWait);
  $('#inVideo').addEventListener('change', (e) => { const f = e.target.files; if (f && f.length) pickVideoFiles(f); e.target.value = ''; });
  $('#inFaces').addEventListener('change', (e) => { const f = e.target.files; if (f && f.length) addFaces(f); e.target.value = ''; });
  $('#inTarget').addEventListener('change', async (e) => {
    const f = e.target.files && e.target.files[0]; e.target.value = ''; if (!f) return;
    try { await setTarget(f, false); buildModeUI(); schedule(0); } catch (err) { toast('Das Bild konnte nicht gelesen werden.'); }
  });
  $('#inMask').addEventListener('change', async (e) => {
    const f = e.target.files && e.target.files[0]; e.target.value = ''; if (!f) return;
    try { await setMask(f); S.form.shape = 'bild'; save(); buildModeUI(); schedule(0); } catch (err) { toast('Das Bild konnte nicht gelesen werden.'); }
  });
  $('#pickFirst').addEventListener('click', pickPhotos);
  $('#demoBtn').addEventListener('click', loadDemo);
  $('#stillsFirst').addEventListener('click', () => $('#inStills').click());
  $('#inStills').addEventListener('change', (e) => { const f = e.target.files; if (f && f.length) stillsFromVideos(f); e.target.value = ''; });
  $('#libBtn').addEventListener('click', () => openLibrary(false));
  $('#modeSeg').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    S.mode = b.dataset.m; save(); buildModeUI(); buildLookUI(); buildOutUI(); schedule(0);
  });
  $('#goBtn').addEventListener('click', () => (S.mode === 'flip' ? exportFlip() : S.mode === 'reel' ? exportReel() : exportMosaic()));
  $('#zoomBtn').addEventListener('click', openViewer);
  $('#pv').addEventListener('click', () => (S.mode === 'flip' ? flipToggle() : S.mode === 'reel' ? reelToggle() : openViewer()));
  $('#flipPlay').addEventListener('click', () => (S.mode === 'reel' ? reelToggle() : flipToggle()));
  let rt = 0;
  window.addEventListener('resize', () => {
    clearTimeout(rt); rt = setTimeout(() => { if (S.mode === 'flip' && lib.length) flipStart(); else if (S.mode === 'reel' && lib.length) reelStart(); else if (L) drawPreview(); if (!$('#viewer').hidden) { vResize(); vFit(); vDraw(); } }, 150);
  });
  initViewer();
}

wire();
// Offline-Modus: App-Dateien auf dem Gerät ablegen (sendet keine Daten)
if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});
restore().then(refresh, refresh);
