// Bilder aus Videos: holt scharfe, unterschiedliche Einzelbilder aus Videos. Alles läuft lokal im Browser.
// Ablauf je Video: in kurzen Abständen Bilder lesen → Schärfe messen → aufeinanderfolgende ähnliche Bilder zu einer
// Szene zusammenfassen und davon nur das schärfste behalten. Die Auswahl (wie streng) passiert danach ohne neues Lesen.
import * as E from './engine.js';
import { extractVideoFrames } from './flip.js';

// Wie streng aussortiert wird: sim = ab welcher Ähnlichkeit zwei Bilder als doppelt gelten, rel = Mindestschärfe relativ zu den
// schärfsten Bildern desselben Videos
export const LEVELS = [['wenige', 'Nur die besten'], ['mittel', 'Ausgewogen'], ['viele', 'Mehr Bilder']];
const LV = { wenige: { sim: 0.66, rel: 0.5, rmin: 0.55 }, mittel: { sim: 0.78, rel: 0.4, rmin: 0.42 }, viele: { sim: 0.88, rel: 0.3, rmin: 0.3 } };
const SCENE_SIM = 0.93;        // beim Lesen: so ähnlich = dieselbe Szene
const ABS_MIN = 6;             // darunter hat ein Bild praktisch keine Details (völlig verschwommen oder leer)
const R_HARD = 0.2;            // darunter ist ein Bild in jedem Fall unscharf (gemessen: stark unscharf und verwackelt < 0,2)
const MAX_SCENES = 120;        // je Video höchstens so viele Kandidaten im Speicher
const SIG = 24;

/* ── Messen ───────────────────────────────────────── */
let SC = null;
function signature(c) {
  if (!SC) SC = E.canvas(SIG, SIG);
  const x = SC.getContext('2d', { willReadFrequently: true });
  x.imageSmoothingEnabled = true; x.imageSmoothingQuality = 'medium';
  x.drawImage(c, 0, 0, SIG, SIG);
  const d = x.getImageData(0, 0, SIG, SIG).data, n = SIG * SIG, g = new Float32Array(n);
  let s = 0, s2 = 0, r = 0, gg = 0, b = 0;
  for (let i = 0, j = 0; i < n; i++, j += 4) {
    const v = 0.299 * d[j] + 0.587 * d[j + 1] + 0.114 * d[j + 2];
    g[i] = v; s += v; s2 += v * v; r += d[j]; gg += d[j + 1]; b += d[j + 2];
  }
  const mean = s / n, sd = Math.sqrt(Math.max(0, s2 / n - mean * mean));
  for (let i = 0; i < n; i++) g[i] = (g[i] - mean) / (sd || 1);
  // gröbere Stufe (8 × 8): unempfindlich gegen leichtes Zoomen, Schwenken und Wackeln
  const q = SIG / 8, z8 = new Float32Array(64);
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
    let v = 0; for (let yy = 0; yy < q; yy++) for (let xx = 0; xx < q; xx++) v += g[(y * q + yy) * SIG + x * q + xx];
    z8[y * 8 + x] = v / (q * q);
  }
  let m8 = 0, v8 = 0; for (const v of z8) m8 += v / 64; for (const v of z8) v8 += (v - m8) ** 2 / 64;
  const s8 = Math.sqrt(v8) || 1; for (let i = 0; i < 64; i++) z8[i] = (z8[i] - m8) / s8;
  return { z: g, z8, sd, mean, rgb: [r / n, gg / n, b / n] };
}
// Schärfe in Originalauflösung, an drei Stellen (Mitte, links und rechts oben); die beste zählt, irgendwo sitzt meist der Fokus.
// s: Detailmenge (Laplace-Varianz auf halber Größe, das dämpft Rauschen) – gut, um innerhalb einer Szene das schärfste Bild zu finden.
// r: feine Details im Verhältnis zu groben Kanten (halbe gegen viertel Größe). Unschärfe löscht zuerst die feinen Details,
//    deshalb ist r weitgehend unabhängig vom Motiv und taugt, um unscharfe Bilder über Szenen hinweg zu erkennen.
function lapVar(g, w, h) {
  let s = 0, s2 = 0, n = 0;
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x, l = 4 * g[i] - g[i - 1] - g[i + 1] - g[i - w] - g[i + w];
    s += l; s2 += l * l; n++;
  }
  const m = s / n; return s2 / n - m * m;
}
function half(g, w) {
  const h = w >> 1, o = new Float32Array(h * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < h; x++) { const i = y * 2 * w + x * 2; o[y * h + x] = (g[i] + g[i + 1] + g[i + w] + g[i + w + 1]) / 4; }
  return o;
}
function sharpness(c) {
  const W = c.width, H = c.height, cs = Math.max(64, Math.min(512, Math.floor(W / 3), Math.floor(H / 2)) & ~3);
  const x = c.getContext('2d', { willReadFrequently: true });
  let best = { s: 0, r: 0 };
  for (const [fx, fy] of [[0.5, 0.5], [0.3, 0.4], [0.7, 0.4]]) {
    const x0 = Math.max(0, Math.min(W - cs, Math.round(W * fx - cs / 2))), y0 = Math.max(0, Math.min(H - cs, Math.round(H * fy - cs / 2)));
    const d = x.getImageData(x0, y0, cs, cs).data, g0 = new Float32Array(cs * cs);
    for (let i = 0, j = 0; i < g0.length; i++, j += 4) g0[i] = 0.299 * d[j] + 0.587 * d[j + 1] + 0.114 * d[j + 2];
    const g1 = half(g0, cs), g2 = half(g1, cs >> 1);
    const s = lapVar(g1, cs >> 1, cs >> 1), s2 = lapVar(g2, cs >> 2, cs >> 2), r = s2 > 1 ? s / s2 : 0;
    if (s > best.s) best = { s, r };
  }
  return best;
}
export function similarity(a, b) {
  let c = 0, c8 = 0;
  for (let i = 0; i < a.z.length; i++) c += a.z[i] * b.z[i];
  for (let i = 0; i < 64; i++) c8 += a.z8[i] * b.z8[i];
  c = Math.max(c / a.z.length, c8 / 64 - 0.05);
  const dc = Math.abs(a.rgb[0] - b.rgb[0]) + Math.abs(a.rgb[1] - b.rgb[1]) + Math.abs(a.rgb[2] - b.rgb[2]);
  return dc > 60 ? Math.min(c, 0.5) : c - dc / 400;     // deutlich andere Farben: nie doppelt
}
const percentile = (arr, p) => { if (!arr.length) return 0; const a = arr.slice().sort((x, y) => x - y); return a[Math.min(a.length - 1, Math.floor(p * a.length))]; };

/* Aufnahmedatum aus dem QuickTime/MP4-Kopf („mvhd“), sonst null */
export async function videoDate(file) {
  const scan = (u8) => {
    const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    for (let i = 4; i + 16 < u8.length; i++) {
      if (u8[i] !== 0x6d || u8[i + 1] !== 0x76 || u8[i + 2] !== 0x68 || u8[i + 3] !== 0x64) continue;
      const secs = u8[i + 4] === 1 ? Number(dv.getBigUint64(i + 8)) : dv.getUint32(i + 8);
      const ms = (secs - 2082844800) * 1000;
      if (ms > Date.UTC(2001, 0, 1) && ms < Date.now() + 864e5) return ms;
    }
    return null;
  };
  try {
    const L = 4 << 20, head = new Uint8Array(await file.slice(0, L).arrayBuffer());
    let d = scan(head);
    if (d == null && file.size > L) d = scan(new Uint8Array(await file.slice(Math.max(0, file.size - L)).arrayBuffer()));
    return d;
  } catch (e) { return null; }
}

/* Ein Video lesen. Ergebnis: Szenen-Kandidaten [{blob,w,h,t,score,sig}] und alle gemessenen Schärfewerte. */
export async function readVideo(file, { onProgress, onStatus, isCancelled }) {
  const scenes = [], scores = [], trace = [];
  let cur = null, frames = 0, flat = 0, dropped = 0;
  const encode = (c) => new Promise((r) => c.toBlob(r, 'image/jpeg', 0.9));
  const finalize = async () => {
    if (!cur) return;
    const s = cur; cur = null;
    // offensichtlich unscharf (gemessen an den bisher schärfsten Bildern): gar nicht erst speichern
    if (s.score < ABS_MIN || s.r < R_HARD) { E.free(s.canvas); dropped++; return; }
    s.blob = await encode(s.canvas); s.w = s.canvas.width; s.h = s.canvas.height; E.free(s.canvas); s.canvas = null;
    scenes.push(s);
    if (scenes.length > MAX_SCENES) { let lo = 0; for (let i = 1; i < scenes.length; i++) if (scenes[i].score < scenes[lo].score) lo = i; scenes.splice(lo, 1); }
  };
  const copy = (c, into) => {
    const o = into && into.width === c.width && into.height === c.height ? into : E.canvas(c.width, c.height);
    const x = o.getContext('2d'); x.drawImage(c, 0, 0); return o;
  };
  const r = await extractVideoFrames(file, {
    perSec: 5, maxFrames: 420, maxSide: 2880, onProgress, onStatus, isCancelled,
    onRestart: () => { scenes.length = 0; scores.length = 0; trace.length = 0; frames = 0; flat = 0; dropped = 0; if (cur) { E.free(cur.canvas); cur = null; } },
    onFrame: async (c, t) => {
      frames++;
      const sig = signature(c);
      if (sig.sd < 6) { flat++; return; }                 // schwarz, weiß oder einfarbig
      const { s: score, r } = sharpness(c);
      scores.push(r); trace.push([+t.toFixed(2), Math.round(score), +r.toFixed(3)]);
      if (cur && similarity(sig, cur.anchor) > SCENE_SIM) {
        if (score > cur.score) { copy(c, cur.canvas); cur.score = score; cur.r = r; cur.t = t; cur.sig = sig; }
      } else {
        await finalize();
        cur = { anchor: sig, sig, score, r, t, canvas: copy(c) };
      }
    },
  });
  await finalize();
  return { scenes, scores, trace, frames, flat, dropped, duration: r.duration };
}

/* Auswahl über alle Videos: unscharfe raus (relativ zum jeweiligen Video), dann Doppelte raus – das schärfere bleibt. */
export function select(videos, level) {
  const L = LV[level] || LV.mittel, cand = [];
  let blurry = 0;
  for (const v of videos) {
    const ref = percentile(v.scores, 0.9);
    for (const s of v.scenes) { if (s.r >= Math.max(L.rmin, ref * L.rel)) cand.push(s); else blurry++; }
    blurry += v.dropped || 0;
  }
  cand.sort((a, b) => b.r - a.r);
  const keep = [];
  for (const s of cand) if (!keep.some((k) => similarity(k.sig, s.sig) > L.sim)) keep.push(s);
  keep.sort((a, b) => (a.date || 0) - (b.date || 0) || a.t - b.t);
  // für die Anzeige in Einzelbildern zählen: unscharf, leer, und der Rest war doppelt oder fast gleich
  let frames = 0, flat = 0; blurry = 0;
  for (const v of videos) {
    const ref = percentile(v.scores, 0.9), lim = Math.max(L.rmin, ref * L.rel);
    frames += v.frames; flat += v.flat;
    for (const [, sc, r] of v.trace) if (sc < ABS_MIN || r < lim) blurry++;
  }
  return { keep, frames, flat, blurry, dups: Math.max(0, frames - flat - blurry - keep.length) };
}

/* ── ZIP (ohne Kompression, JPEGs sind schon komprimiert) ── */
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(u8) { let c = 0xffffffff; for (let i = 0; i < u8.length; i++) c = CRC[(c ^ u8[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
export async function makeZip(files) {
  const enc = new TextEncoder(), parts = [], cen = [];
  let off = 0;
  for (const f of files) {
    const data = new Uint8Array(await f.arrayBuffer()), name = enc.encode(f.name), crc = crc32(data);
    const d = new Date(f.lastModified || Date.now());
    const time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1), date = ((Math.max(1980, d.getFullYear()) - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
    const lh = new DataView(new ArrayBuffer(30));
    lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true); lh.setUint16(8, 0, true);
    lh.setUint16(10, time, true); lh.setUint16(12, date, true); lh.setUint32(14, crc, true); lh.setUint32(18, data.length, true); lh.setUint32(22, data.length, true);
    lh.setUint16(26, name.length, true); lh.setUint16(28, 0, true);
    parts.push(lh.buffer, name, data);
    const ch = new DataView(new ArrayBuffer(46));
    ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true); ch.setUint16(10, 0, true);
    ch.setUint16(12, time, true); ch.setUint16(14, date, true); ch.setUint32(16, crc, true); ch.setUint32(20, data.length, true); ch.setUint32(24, data.length, true);
    ch.setUint16(28, name.length, true); ch.setUint32(42, off, true);
    cen.push(ch.buffer, name);
    off += 30 + name.length + data.length;
  }
  const cenLen = cen.reduce((a, b) => a + b.byteLength, 0), end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
  end.setUint32(12, cenLen, true); end.setUint32(16, off, true);
  return new Blob([...parts, ...cen, end.buffer], { type: 'application/zip' });
}
