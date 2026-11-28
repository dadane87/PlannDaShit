// Reel: automatisch geschnittenes Hochkant-Video (9:16) mit eigener Musik, Kamerafahrten, Übergängen im Takt und Titel.
// Alles läuft lokal im Browser: Auswahl, Schnitt, Musik (WebAudio-Synthese) und Aufnahme. Keine Cloud.
import * as E from './engine.js';
import { videoMime } from './flip.js';

export const STYLES = [['pop', 'Pop'], ['chill', 'Chill'], ['party', 'Party']];
export const LENGTHS = [[15, '15 s'], [30, '30 s'], [60, '60 s']];
const STYLE = {
  pop: { bpm: 118, beats: 2, trans: ['zoom', 'whip', 'flash', 'swipe', 'zoom', 'whip'], punch: 0.035, grade: 'warm', leaks: true },
  chill: { bpm: 86, beats: 4, trans: ['fade', 'swipe', 'fade', 'drift'], punch: 0, grade: 'film', leaks: true },
  party: { bpm: 126, beats: 2, trans: ['glitch', 'whip', 'flash', 'zoom', 'cut', 'glitch'], punch: 0.06, grade: 'punch', leaks: false },
};
const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
const SEASON = (m) => (m <= 1 || m === 11 ? 'Winter' : m <= 4 ? 'Frühling' : m <= 7 ? 'Sommer' : 'Herbst');

/* Titel aus den Aufnahmedaten: „12. Juni 2026“, „Juni 2026“, „Sommer 2026“, „2026“ oder „2024 – 2026“ */
export function autoTitle(items) {
  const ds = items.map((t) => t.date).filter(Boolean).map((d) => new Date(d)).sort((a, b) => a - b);
  if (!ds.length) return { title: 'Unsere Momente', sub: '' };
  const a = ds[0], b = ds[ds.length - 1], y = a.getFullYear();
  if (y === b.getFullYear() && a.getMonth() === b.getMonth()) {
    if (a.getDate() === b.getDate()) return { title: `${a.getDate()}. ${MONTHS[a.getMonth()]}`, sub: String(y) };
    return { title: MONTHS[a.getMonth()], sub: String(y) };
  }
  const span = (b - a) / 864e5;
  if (span < 100 && SEASON(a.getMonth()) === SEASON(b.getMonth())) return { title: SEASON(a.getMonth()), sub: String(b.getFullYear()) };
  if (y === b.getFullYear()) return { title: String(y), sub: `${MONTHS[a.getMonth()]} bis ${MONTHS[b.getMonth()]}` };
  return { title: `${y} – ${b.getFullYear()}`, sub: '' };
}

/* ── Schnittplan ──────────────────────────────────────
   items: [{date, hue, light, w?, h?}] in gewünschter Reihenfolge. Ergebnis: Takt, Einstellungen, Texte. */
export function planReel(items, o) {
  const st = STYLE[o.style] || STYLE.pop, r = E.rng(o.seed * 101 + 13), beat = 60 / st.bpm, bar = 4 * beat;
  // Serienbilder und Doppelte aussortieren (kurz nacheinander und fast gleiche Farben)
  const pool = [];
  for (let i = 0; i < items.length; i++) {
    const t = items[i], p = pool.length ? items[pool[pool.length - 1]] : null;
    if (p && t.date && p.date && Math.abs(t.date - p.date) < 4000 && Math.abs((t.light || 0) - (p.light || 0)) < 7
      && Math.abs(((t.hue || 0) - (p.hue || 0) + 540) % 360 - 180) < 18) continue;
    pool.push(i);
  }
  const introBars = o.len <= 15 ? 1 : 2, outroBars = o.len <= 15 ? 1 : 2;
  const bars = Math.max(introBars + outroBars + 2, Math.round(o.len / bar));
  const mainBeats = (bars - introBars - outroBars) * 4;
  // Mitte: ein Takt Schnellfeuer (halbe Schläge), sonst je Foto st.beats Schläge, bei wenigen Fotos länger
  const dropBeat = Math.round(mainBeats * 0.55 / 4) * 4, dropLen = mainBeats >= 24 && o.style !== 'chill' && pool.length >= 10 ? 4 : 0;
  let per = st.beats;
  const slotsFor = (p) => Math.floor((mainBeats - dropLen) / p) + dropLen * 2;
  while (per < 8 && slotsFor(per) > pool.length + 1) per *= 2;
  const nSlots = Math.max(1, slotsFor(per)) + 1;           // + 1 für das erste Foto unter dem Titel
  // gleichmäßig über die ganze Auswahl verteilen; reicht die Auswahl nicht, wiederholen
  const pick = [];
  for (let s = 0; s < nSlots; s++) pick.push(pool[Math.min(pool.length - 1, Math.floor((s + 0.5) * pool.length / nSlots))]);
  const shots = [];
  const add = (i, t0, t1) => {
    const it = items[i], land = it.w && it.h ? it.w / it.h > 1.15 : false;
    const moves = land ? ['in', 'out'] : ['in', 'out', 'panL', 'panR', 'panU', 'in'];
    shots.push({ i, t0, t1, land, move: moves[Math.floor(r() * moves.length)], trans: shots.length ? st.trans[Math.floor(r() * st.trans.length)] : 'cut', seed: r() });
  };
  let k = 0;
  add(pick[k++] ?? 0, 0, introBars * bar);
  let b = 0;
  while (b < mainBeats && k < pick.length) {
    const inDrop = dropLen && b >= dropBeat && b < dropBeat + dropLen, len = inDrop ? 0.5 : per;
    const t0 = introBars * bar + b * beat;
    add(pick[k++], t0, t0 + len * beat);
    b += len;
  }
  const mainEnd = introBars * bar + b * beat;
  // Schluss: das erste Foto noch einmal ruhig mit Titel (Klammer zum Anfang)
  add(pick[0] ?? 0, mainEnd, mainEnd + outroBars * bar);
  shots[shots.length - 1].move = 'out'; shots[shots.length - 1].trans = o.style === 'party' ? 'flash' : 'fade';
  if (dropLen) { const ds = shots.find((s) => s.t0 >= introBars * bar + dropBeat * beat - 1e-6); if (ds) ds.trans = 'flash'; }
  const T = shots[shots.length - 1].t1;
  // Datums-Sticker, wenn ein neuer Monat beginnt
  const stickers = [];
  let lastKey = '';
  for (const s of shots.slice(1, -1)) {
    const d = items[s.i].date; if (!d) continue;
    const dt = new Date(d), key = dt.getFullYear() + '-' + dt.getMonth();
    if (key !== lastKey && s.t1 - s.t0 >= beat * 1.5) { stickers.push({ t0: s.t0, t1: s.t1, text: `${MONTHS[dt.getMonth()]} ${dt.getFullYear()}`.toUpperCase() }); lastKey = key; }
  }
  const at = autoTitle(pick.map((i) => items[i]));
  return { style: o.style, st, bpm: st.bpm, beat, bar, T, shots, introBars, outroBars, dropAt: dropLen ? introBars * bar + dropBeat * beat : -1, dropLen: dropLen * beat,
    mainEnd, stickers: o.date === false ? [] : stickers, title: (o.title || '').trim() || at.title, sub: (o.title || '').trim() ? '' : at.sub, used: [...new Set(pick)] };
}

/* ── Bild ─────────────────────────────────────────── */
const easeIO = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
const clamp01 = (x) => Math.max(0, Math.min(1, x));
const FONT = '-apple-system, "SF Pro Display", "Helvetica Neue", Arial, sans-serif';

// Weicher Hintergrund für Querformat-Fotos: winzig verkleinert und wieder groß gezogen ergibt Unschärfe
const BLUR = new Map();
function blurOf(id, src) {
  let c = BLUR.get(id);
  if (!c) {
    c = E.canvas(18, 32); const x = c.getContext('2d'), k = Math.max(18 / src.w, 32 / src.h);
    x.imageSmoothingEnabled = true; x.imageSmoothingQuality = 'high';
    x.drawImage(src.img, (18 - src.w * k) / 2, (32 - src.h * k) / 2, src.w * k, src.h * k);
    BLUR.set(id, c); if (BLUR.size > 120) { const [k0, v0] = BLUR.entries().next().value; E.free(v0); BLUR.delete(k0); }
  }
  return c;
}
export function clearCaches() { for (const v of BLUR.values()) E.free(v); BLUR.clear(); }

// Eine Einstellung zeichnen: Kamerafahrt (Ken Burns), Taktschlag-Puls; Querformat als Bild im Bild auf weichem Grund
function drawShot(ctx, W, H, P, s, t, src, id, extra) {
  const u = clamp01((t - s.t0) / (s.t1 - s.t0 + 0.4)), st = P.st;
  let pulse = 1;
  if (st.punch && t >= s.t0) {
    const ph = ((t - s.t0) % P.beat + P.beat) % P.beat;
    pulse = 1 + st.punch * Math.exp(-ph / 0.11) * (t < P.mainEnd && t >= P.introBars * P.bar ? 1 : 0.4);
  }
  const ex = extra || {}, sc0 = ex.scale || 1;
  ctx.save();
  if (ex.alpha != null) ctx.globalAlpha = ex.alpha;
  ctx.translate(W / 2 + (ex.dx || 0), H / 2 + (ex.dy || 0));
  if (ex.rot) ctx.rotate(ex.rot);
  ctx.scale(sc0 * pulse, sc0 * pulse);
  if (!src) { ctx.fillStyle = '#111'; ctx.fillRect(-W / 2, -H / 2, W, H); ctx.restore(); return; }
  if (s.land) {
    const bg = blurOf(id, src);
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bg, -W * 0.56, -H * 0.56, W * 1.12, H * 1.12);
    ctx.fillStyle = 'rgba(0,0,0,.18)'; ctx.fillRect(-W, -H, 2 * W, 2 * H);
    const z = s.move === 'in' ? 1 + 0.08 * u : 1.08 - 0.08 * u, fw = W * 0.9 * z, fh = fw * src.h / src.w;
    ctx.shadowColor = 'rgba(0,0,0,.45)'; ctx.shadowBlur = W * 0.05; ctx.shadowOffsetY = W * 0.015;
    ctx.fillStyle = '#fff'; const bw = W * 0.012;
    ctx.fillRect(-fw / 2 - bw, -fh / 2 - bw, fw + 2 * bw, fh + 2 * bw);
    ctx.shadowColor = 'transparent';
    ctx.drawImage(src.img, -fw / 2, -fh / 2, fw, fh);
  } else {
    const base = Math.max(W / src.w, H / src.h);
    let z = 1.12, ox = 0, oy = 0;
    if (s.move === 'in') z = 1.04 + 0.16 * u; else if (s.move === 'out') z = 1.2 - 0.16 * u;
    const dw = src.w * base * z, dh = src.h * base * z, mx = (dw - W) / 2, my = (dh - H) / 2;
    if (s.move === 'panL') ox = mx * (0.8 - 1.6 * u); else if (s.move === 'panR') ox = mx * (-0.8 + 1.6 * u);
    else if (s.move === 'panU') oy = my * (0.7 - 1.4 * u);
    // Hochformat: Gesichter sitzen meist im oberen Drittel
    if (src.h > src.w * 1.05 && s.move !== 'panU') oy += my * 0.35;
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(src.img, -dw / 2 + ox, -dh / 2 + oy, dw, dh);
  }
  ctx.restore();
}

// Übergang zwischen zwei Einstellungen. p: 0…1 über das Übergangsfenster (Mitte = Schnitt auf dem Schlag)
function drawTransition(ctx, W, H, P, a, b, t, p, A, B, ida, idb) {
  const type = b.trans;
  if (type === 'fade' || type === 'drift') {
    drawShot(ctx, W, H, P, a, t, A, ida, type === 'drift' ? { scale: 1 + 0.04 * p } : null);
    drawShot(ctx, W, H, P, b, t, B, idb, { alpha: easeIO(p), scale: type === 'drift' ? 1.04 - 0.04 * p : 1 });
    return;
  }
  if (type === 'zoom') {             // durch das Bild hindurch zoomen, mit radialer Bewegungsunschärfe
    if (p < 0.5) {
      const q = easeIO(p * 2);
      drawShot(ctx, W, H, P, a, t, A, ida, { scale: 1 + 0.9 * q * q });
      for (let j = 1; j <= 3; j++) drawShot(ctx, W, H, P, a, t, A, ida, { scale: 1 + 0.9 * q * q + j * 0.06 * q, alpha: 0.22 });
    } else {
      const q = 1 - easeIO((p - 0.5) * 2);
      drawShot(ctx, W, H, P, b, t, B, idb, { scale: 1 + 0.5 * q * q });
      for (let j = 1; j <= 3; j++) drawShot(ctx, W, H, P, b, t, B, idb, { scale: 1 + 0.5 * q * q + j * 0.05 * q, alpha: 0.2 });
    }
    return;
  }
  if (type === 'whip' || type === 'swipe') {   // Wischen: seitlich (whip) oder nach oben wie beim Reel-Scrollen (swipe)
    const q = easeIO(p), hz = type === 'whip', L = hz ? W : H;
    const off = (dir, s, S, id, base) => {
      const n = hz ? 5 : 1, blur = Math.sin(Math.PI * p) * L * 0.06;
      for (let j = 0; j < n; j++) {
        const d = base + (j - (n - 1) / 2) * blur / Math.max(1, n - 1);
        drawShot(ctx, W, H, P, s, t, S, id, { dx: hz ? d * dir : 0, dy: hz ? 0 : d * dir, alpha: j === 0 ? 1 : 0.35 });
      }
    };
    off(-1, a, A, ida, q * L);
    off(1, b, B, idb, (1 - q) * L);
    return;
  }
  // cut, flash, glitch: harter Schnitt auf dem Schlag
  if (p < 0.5) drawShot(ctx, W, H, P, a, t, A, ida); else drawShot(ctx, W, H, P, b, t, B, idb);
  if (type === 'flash') {
    const f = Math.exp(-Math.abs(p - 0.5) * 9);
    ctx.fillStyle = `rgba(255,255,255,${0.95 * f})`; ctx.fillRect(0, 0, W, H);
  } else if (type === 'glitch' && Math.abs(p - 0.5) < 0.32) {
    const r = E.rng(Math.floor(t * 60) + 1), S = p < 0.5 ? A : B, s = p < 0.5 ? a : b, id = p < 0.5 ? ida : idb;
    if (S) {
      const tmp = glitchBuf(W, H), x = tmp.getContext('2d');
      x.clearRect(0, 0, W, H); drawShot(x, W, H, P, s, t, S, id);
      for (let j = 0; j < 9; j++) {
        const y = r() * H, hh = H * (0.01 + r() * 0.07), dx = (r() - 0.5) * W * 0.16;
        ctx.drawImage(tmp, 0, y, W, hh, dx, y, W, hh);
      }
    }
    ctx.save(); ctx.globalCompositeOperation = 'screen';
    for (let j = 0; j < 4; j++) {
      ctx.fillStyle = j % 2 ? 'rgba(0,255,240,.35)' : 'rgba(255,0,170,.35)';
      ctx.fillRect(0, r() * H, W, H * (0.004 + r() * 0.02));
    }
    ctx.restore();
  }
}
let GB = null;
function glitchBuf(W, H) { if (!GB || GB.width !== W || GB.height !== H) { if (GB) E.free(GB); GB = E.canvas(W, H); } return GB; }

function grade(ctx, W, H, P, t) {
  const g = P.st.grade;
  ctx.save();
  if (g === 'warm') { ctx.globalCompositeOperation = 'soft-light'; ctx.fillStyle = 'rgba(255,170,110,.22)'; ctx.fillRect(0, 0, W, H); }
  else if (g === 'film') { ctx.globalCompositeOperation = 'screen'; ctx.fillStyle = 'rgba(60,40,70,.16)'; ctx.fillRect(0, 0, W, H);
    ctx.globalCompositeOperation = 'soft-light'; ctx.fillStyle = 'rgba(255,200,150,.18)'; ctx.fillRect(0, 0, W, H); }
  else if (g === 'punch') { ctx.globalCompositeOperation = 'overlay'; ctx.fillStyle = 'rgba(40,0,80,.18)'; ctx.fillRect(0, 0, W, H); }
  ctx.globalCompositeOperation = 'source-over';
  const v = ctx.createRadialGradient(W / 2, H * 0.48, Math.min(W, H) * 0.35, W / 2, H / 2, Math.hypot(W, H) * 0.6);
  v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, `rgba(0,0,0,${g === 'film' ? 0.42 : 0.32})`);
  ctx.fillStyle = v; ctx.fillRect(0, 0, W, H);
  // Lichtreflexe, die bei Übergängen durchs Bild wandern
  if (P.st.leaks) {
    for (const s of P.shots) {
      if (s.trans === 'cut' || Math.abs(t - s.t0) > 0.6) continue;
      const q = (t - s.t0 + 0.6) / 1.2, a = Math.sin(Math.PI * q) * 0.55, x = W * (-0.2 + 1.4 * q), y = H * (0.2 + 0.5 * s.seed);
      ctx.globalCompositeOperation = 'screen';
      const lg = ctx.createRadialGradient(x, y, 0, x, y, W * 0.75);
      lg.addColorStop(0, `rgba(255,170,90,${a})`); lg.addColorStop(0.4, `rgba(255,80,120,${a * 0.45})`); lg.addColorStop(1, 'rgba(255,80,120,0)');
      ctx.fillStyle = lg; ctx.fillRect(0, 0, W, H);
    }
  }
  ctx.restore();
}

// Text mit Buchstaben, die nacheinander einfliegen
function kinetic(ctx, text, x, y, size, t, opts = {}) {
  ctx.save();
  ctx.font = `${opts.weight || 800} ${size}px ${FONT}`; ctx.textBaseline = 'middle';
  const sp = opts.spacing || 0, chars = [...text];
  const widths = chars.map((c) => ctx.measureText(c).width + sp), total = widths.reduce((a, b) => a + b, 0) - sp;
  let cx = x - total / 2;
  ctx.shadowColor = 'rgba(0,0,0,.45)'; ctx.shadowBlur = size * 0.25; ctx.shadowOffsetY = size * 0.04;
  chars.forEach((c, i) => {
    const lt = clamp01((t - i * (opts.stagger ?? 0.035)) / 0.35), e = 1 - Math.pow(1 - lt, 3);
    const out = opts.out != null ? clamp01((opts.out - t) / 0.3) : 1;
    ctx.globalAlpha = e * out; ctx.fillStyle = opts.color || '#fff';
    ctx.fillText(c, cx, y + (1 - e) * size * 0.6);
    cx += widths[i];
  });
  ctx.restore();
}
function fitSize(ctx, text, maxW, size, weight) {
  ctx.font = `${weight} ${size}px ${FONT}`; const w = ctx.measureText(text).width;
  return w > maxW ? Math.floor(size * maxW / w) : size;
}
// Titel groß halten: wird er zu klein, auf zwei ausgewogene Zeilen umbrechen
function titleLines(ctx, text, maxW, size) {
  const one = fitSize(ctx, text, maxW, size, 800);
  const words = text.split(' ');
  if (one >= size * 0.78 || words.length < 2) return { lines: [text], size: one };
  let best = null;
  for (let i = 1; i < words.length; i++) {
    const a = words.slice(0, i).join(' '), b = words.slice(i).join(' ');
    const sz = Math.min(fitSize(ctx, a, maxW, size, 800), fitSize(ctx, b, maxW, size, 800));
    if (!best || sz > best.size) best = { lines: [a, b], size: sz };
  }
  return best.size > one ? best : { lines: [text], size: one };
}
function drawTitle(ctx, W, y, text, size, t, opts) {
  const L = titleLines(ctx, text, W * 0.86, size), lh = L.size * 1.02, y0 = y - (L.lines.length - 1) * lh / 2;
  L.lines.forEach((ln, j) => kinetic(ctx, ln, W / 2, y0 + j * lh, L.size, t - j * 0.12, opts));
  return y0 + (L.lines.length - 1) * lh + L.size / 2;     // Unterkante
}
function overlays(ctx, W, H, P, t) {
  const s = Math.min(W, H);
  // Titel am Anfang
  const ie = P.introBars * P.bar;
  if (t < ie + 0.3) {
    ctx.save(); ctx.globalAlpha = clamp01((ie + 0.3 - t) / 0.4) * 0.5;
    const gr = ctx.createLinearGradient(0, H * 0.25, 0, H * 0.7); gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(0.5, 'rgba(0,0,0,.5)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = gr; ctx.fillRect(0, 0, W, H); ctx.restore();
    const yb = drawTitle(ctx, W, H * 0.44, P.title, Math.round(s * 0.17), t - 0.25, { out: ie });
    if (P.sub) kinetic(ctx, P.sub.toUpperCase(), W / 2, yb + s * 0.06, Math.round(s * 0.045), t - 0.8, { weight: 600, spacing: s * 0.012, stagger: 0.02, out: ie });
  }
  // Datums-Sticker
  for (const st of P.stickers) {
    if (t < st.t0 || t > st.t1) continue;
    const a = clamp01((t - st.t0) / 0.18) * clamp01((st.t1 - t) / 0.15), pop = 1 + 0.25 * Math.exp(-(t - st.t0) / 0.08) * Math.sin((t - st.t0) * 30);
    const fs = Math.round(s * 0.042);
    ctx.save(); ctx.font = `700 ${fs}px ${FONT}`;
    const tw = ctx.measureText(st.text).width + fs * 0.12 * st.text.length, ph = fs * 1.9, pw = tw + fs * 1.6, x = W * 0.07, y = H * 0.12;
    ctx.globalAlpha = a; ctx.translate(x + pw / 2, y + ph / 2); ctx.scale(pop, pop); ctx.rotate(-0.04);
    ctx.fillStyle = 'rgba(255,255,255,.92)'; ctx.beginPath();
    const r = ph / 2; ctx.moveTo(-pw / 2 + r, -ph / 2); ctx.arcTo(pw / 2, -ph / 2, pw / 2, ph / 2, r); ctx.arcTo(pw / 2, ph / 2, -pw / 2, ph / 2, r);
    ctx.arcTo(-pw / 2, ph / 2, -pw / 2, -ph / 2, r); ctx.arcTo(-pw / 2, -ph / 2, pw / 2, -ph / 2, r); ctx.fill();
    ctx.fillStyle = '#111'; ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
    let cx = -tw / 2; for (const c of st.text) { ctx.fillText(c, cx, 1); cx += ctx.measureText(c).width + fs * 0.12; }
    ctx.restore();
  }
  // Schluss: Titel noch einmal klein und ein Herz
  const os = P.mainEnd + P.beat;
  if (t > os) {
    const lt = t - os, fade = clamp01((P.T - t) / 0.6);
    ctx.save(); ctx.globalAlpha = clamp01(lt / 0.6) * 0.45 * fade; ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H); ctx.restore();
    ctx.save(); ctx.globalAlpha = fade; const yb = drawTitle(ctx, W, H * 0.45, P.title, Math.round(s * 0.13), lt); ctx.restore();
    const hb = 1 + 0.12 * Math.exp(-((lt % P.beat) / 0.12));
    ctx.save(); ctx.globalAlpha = clamp01((lt - 0.5) / 0.3) * fade; ctx.translate(W / 2, yb + s * 0.09); ctx.scale(hb, hb);
    ctx.font = `${Math.round(s * 0.1)}px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#ff3b5c'; ctx.fillText('♥', 0, 0); ctx.restore();
  }
}

/* Ein Bild des Reels zum Zeitpunkt t (Sekunden). img(i) liefert {img,w,h} des Fotos i oder null (noch nicht geladen). */
export function drawReel(ctx, W, H, P, t, img, idOf) {
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
  const n = P.shots.length;
  let k = 0; while (k < n - 1 && P.shots[k + 1].t0 <= t) k++;
  const s = P.shots[k], TR = Math.min(0.42, P.beat * 0.8);
  const nb = k < n - 1 ? P.shots[k + 1] : null, pv = k > 0 ? P.shots[k - 1] : null;
  const win = (b) => (b.trans === 'fade' || b.trans === 'drift' ? TR * 1.6 : b.trans === 'cut' ? 0.0001 : TR) * Math.min(1, (b.t1 - b.t0) / TR, 1);
  if (nb && t > nb.t0 - win(nb) / 2) {
    const w = Math.min(win(nb), (s.t1 - s.t0)), p = clamp01((t - (nb.t0 - w / 2)) / w);
    drawTransition(ctx, W, H, P, s, nb, t, p, img(s.i), img(nb.i), idOf(s.i), idOf(nb.i));
  } else if (pv && t < s.t0 + win(s) / 2) {
    const w = Math.min(win(s), (pv.t1 - pv.t0)), p = clamp01((t - (s.t0 - w / 2)) / w);
    drawTransition(ctx, W, H, P, pv, s, t, p, img(pv.i), img(s.i), idOf(pv.i), idOf(s.i));
  } else drawShot(ctx, W, H, P, s, t, img(s.i), idOf(s.i));
  grade(ctx, W, H, P, t);
  overlays(ctx, W, H, P, t);
  // sanft ein- und ausblenden
  const fi = clamp01(t / 0.25), fo = clamp01((P.T - t) / 0.35);
  if (fi < 1 || fo < 1) { ctx.fillStyle = `rgba(0,0,0,${1 - Math.min(fi, fo)})`; ctx.fillRect(0, 0, W, H); }
}
// Welche Fotos werden um den Zeitpunkt t gebraucht (zum Vorladen)
export function neededAt(P, t, ahead = 3) {
  const out = []; let k = 0; while (k < P.shots.length - 1 && P.shots[k + 1].t0 <= t) k++;
  for (let j = Math.max(0, k - 1); j < Math.min(P.shots.length, k + 1 + ahead); j++) out.push(P.shots[j].i);
  return out;
}

/* ── Musik: rein synthetisch, im Takt des Schnittplans ── */
const NOTE = (n) => 440 * Math.pow(2, (n - 69) / 12);
const PROG = {
  pop: { chords: [[60, 64, 67], [55, 59, 62], [57, 60, 64], [53, 57, 60]], bass: [36, 31, 33, 29] },          // C G Am F
  chill: { chords: [[53, 57, 60, 64], [52, 55, 59, 62], [50, 53, 57, 60], [48, 52, 55, 59]], bass: [29, 28, 26, 24] }, // Fmaj7 Em7 Dm7 Cmaj7
  party: { chords: [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]], bass: [33, 29, 36, 31] },         // Am F C G
};
export async function renderMusic(P, sr = 44100) {
  const len = Math.ceil((P.T + 0.8) * sr), ac = new OfflineAudioContext(2, len, sr);
  const style = P.style, pr = PROG[style], beat = P.beat, bar = P.bar, r = E.rng(7);
  const noise = ac.createBuffer(1, sr * 2, sr); { const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = r() * 2 - 1; }
  const master = ac.createGain(); master.gain.value = 0.9;
  const comp = ac.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 4; comp.attack.value = 0.005; comp.release.value = 0.15;
  master.connect(comp); comp.connect(ac.destination);
  master.gain.setValueAtTime(0.9, Math.max(0, P.T - 1.4)); master.gain.linearRampToValueAtTime(0.0001, P.T + 0.3);
  const music = ac.createGain(); music.connect(master);      // Flächen und Bass, werden vom Kick „gepumpt“
  const drums = ac.createGain(); drums.connect(master);
  const pan = (node, v) => { if (ac.createStereoPanner) { const p = ac.createStereoPanner(); p.pan.value = v; node.connect(p); return p; } return node; };
  const intro = P.introBars * bar, outro = P.mainEnd, end = P.T;
  const inDrop = (t) => P.dropAt >= 0 && t >= P.dropAt && t < P.dropAt + P.dropLen;
  const noiseHit = (t, dur, type, f, q, gain, dest, pv = 0) => {
    const s = ac.createBufferSource(); s.buffer = noise; const fl = ac.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q;
    const g = ac.createGain(); g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(fl); fl.connect(g); pan(g, pv).connect(dest); s.start(t, r() * 1.5); s.stop(t + dur + 0.02);
  };
  const kick = (t, gain = 1) => {
    const o = ac.createOscillator(), g = ac.createGain();
    o.frequency.setValueAtTime(155, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.12);
    g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.38);
    o.connect(g); g.connect(drums); o.start(t); o.stop(t + 0.4);
    noiseHit(t, 0.012, 'highpass', 3000, 0.7, 0.25 * gain, drums);
    if (style !== 'chill') { music.gain.setValueAtTime(0.35, t); music.gain.linearRampToValueAtTime(1, t + beat * 0.6); }
  };
  const snare = (t, gain = 1) => {
    if (style === 'chill') { noiseHit(t, 0.12, 'bandpass', 1800, 0.8, 0.35 * gain, drums); return; }
    for (const [dt, a] of [[0, 1], [0.011, 0.8], [0.022, 0.9]]) noiseHit(t + dt, 0.13, 'bandpass', 1500, 0.9, 0.5 * a * gain, drums);
    const o = ac.createOscillator(), g = ac.createGain(); o.type = 'triangle'; o.frequency.setValueAtTime(220, t); o.frequency.exponentialRampToValueAtTime(140, t + 0.08);
    g.gain.setValueAtTime(0.25 * gain, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.12); o.connect(g); g.connect(drums); o.start(t); o.stop(t + 0.14);
  };
  const hat = (t, open, gain = 1) => noiseHit(t, open ? 0.2 : 0.035, 'highpass', 7500, 0.7, (open ? 0.14 : 0.1) * gain, drums, 0.25);
  const crash = (t) => noiseHit(t, 1.6, 'highpass', 5000, 0.5, 0.22, drums, -0.15);
  const voice = (t, dur, freq, type, gain, cutoff, dest, attack = 0.01, detune = 0, pv = 0) => {
    const o = ac.createOscillator(), f = ac.createBiquadFilter(), g = ac.createGain();
    o.type = type; o.frequency.value = freq; o.detune.value = detune; f.type = 'lowpass'; f.frequency.value = cutoff; f.Q.value = 0.7;
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(gain, t + attack); g.gain.setTargetAtTime(gain * 0.6, t + attack, dur * 0.4);
    g.gain.setTargetAtTime(0.0001, t + dur, 0.08);
    o.connect(f); f.connect(g); pan(g, pv).connect(dest); o.start(t); o.stop(t + dur + 0.5);
    return f;
  };
  const nBars = Math.ceil(end / bar);
  for (let b = 0; b < nBars; b++) {
    const t0 = b * bar, ci = b % 4, ch = pr.chords[ci], isIntro = t0 < intro - 1e-6, isOutro = t0 >= outro - 1e-6;
    // Flächen
    for (const [j, nn] of ch.entries()) {
      if (style === 'chill') {          // E-Piano-artig: zwei Anschläge pro Takt
        for (const off of [0, 2.5]) voice(t0 + off * beat, beat * 1.4, NOTE(nn), 'sine', 0.06, 2500, music, 0.005, (j - 1) * 4, (j - 1.5) * 0.3);
      } else {
        for (const det of [-9, 9]) {
          const f = voice(t0, bar, NOTE(nn), 'sawtooth', 0.028, isIntro ? 700 : 1600, music, 0.12, det, det > 0 ? 0.35 : -0.35);
          if (isIntro) { f.frequency.setValueAtTime(500, t0); f.frequency.linearRampToValueAtTime(1600, t0 + bar); }
        }
      }
    }
    if (isOutro && t0 >= end - bar * 0.5) continue;
    for (let q = 0; q < 8; q++) {                     // Achtel
      const t = t0 + q * beat / 2; if (t >= end - 0.05) break;
      const drop = inDrop(t), onBeat = q % 2 === 0, bt = q >> 1;
      // Bass
      if (!isIntro) {
        const bn = NOTE(pr.bass[ci] + (style === 'party' ? 12 : 0));
        if (style === 'party' && !onBeat) voice(t, beat * 0.4, bn, 'sawtooth', 0.16, drop ? 1400 : 700, music, 0.005);
        else if (style === 'pop') voice(t, beat * 0.42, bn * (q === 7 ? 1.5 : 1), 'triangle', 0.22, 900, music, 0.005);
        else if (style === 'chill' && q === 0) voice(t, bar * 0.9, bn, 'sine', 0.22, 600, music, 0.03);
      }
      // Arpeggio (Pop) / Akkord-Stabs (Party) im Hauptteil
      if (!isIntro && !isOutro) {
        if (style === 'pop') { const nn = ch[[0, 1, 2, 1][q % 4]] + 12 + (q >= 4 ? 12 : 0); voice(t, beat * 0.3, NOTE(nn), 'square', 0.035, 2600, music, 0.003, 0, q % 2 ? 0.4 : -0.4); }
        if (style === 'party' && (drop || q % 4 === 3)) for (const nn of ch) voice(t, beat * 0.25, NOTE(nn + 12), 'sawtooth', 0.03, 3000, music, 0.003, 7);
      }
      // Schlagzeug
      if (isIntro) { if (style !== 'chill') hat(t, false, 0.5 + 0.5 * (t0 / intro)); continue; }
      if (onBeat && (style !== 'chill' || bt === 0 || bt === 2)) kick(t, drop ? 1.1 : 1);
      if (style === 'chill' && q === 5) kick(t, 0.7);
      if (onBeat && (bt === 1 || bt === 3)) snare(t);
      if (style === 'party') hat(t, !onBeat); else if (style === 'pop') hat(t, false, onBeat ? 0.7 : 1); else if (q % 2 === 1) hat(t, false, 0.6);
      if (drop && style !== 'chill') hat(t + beat / 4, false, 0.7);
    }
  }
  // Effekte an den Übergängen: Riser vor dem Hauptteil und dem Schnellfeuer, Crash beim Einsatz
  const riser = (t1, dur) => {
    const s = ac.createBufferSource(); s.buffer = noise; s.loop = true; const f = ac.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 2;
    const g = ac.createGain(); const t0 = Math.max(0, t1 - dur);
    f.frequency.setValueAtTime(400, t0); f.frequency.exponentialRampToValueAtTime(7000, t1);
    g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.16, t1 - 0.02); g.gain.linearRampToValueAtTime(0.0001, t1 + 0.03);
    s.connect(f); f.connect(g); g.connect(master); s.start(t0); s.stop(t1 + 0.1);
  };
  if (style !== 'chill') { riser(intro, bar); crash(intro); if (P.dropAt >= 0) { riser(P.dropAt, bar * 0.5); crash(P.dropAt); } }
  else crash(intro);
  if (style === 'chill') {                // Knistern wie von Vinyl
    for (let t = 0; t < end; t += 0.05 + r() * 0.25) noiseHit(t, 0.004, 'highpass', 2500, 0.5, 0.05 + r() * 0.05, master, r() - 0.5);
  }
  // Schlussakkord mit Kick und Crash
  if (style !== 'chill') { kick(outro + 0.001, 1); crash(outro); }
  return ac.startRendering();
}

/* ── Aufnahme in Echtzeit ──────────────────────────────
   getSrc(i) → Promise<{img,w,h,close?}>; Bilder werden vorausgeladen. Fehlt eins, pausieren Bild und Ton gemeinsam. */
export async function recordReel({ W, H, P, music, getSrc, idOf, onProgress, isCancelled }) {
  let actx = null, dest = null;
  if (music) {
    try { actx = new (window.AudioContext || window.webkitAudioContext)(); await actx.resume(); dest = actx.createMediaStreamDestination(); }
    catch (e) { actx = null; dest = null; }
  }
  const mime = videoMime(!!dest) || videoMime(false);
  if (!mime) throw new Error('Dieser Browser kann keine Videos aufnehmen.');
  const cv = E.canvas(W, H), x = cv.getContext('2d');
  cv.style.cssText = 'position:fixed;left:0;top:0;width:2px;height:2px;opacity:0.01;pointer-events:none;z-index:-1';
  document.body.append(cv);
  const vstream = cv.captureStream(30);
  const stream = new MediaStream([...vstream.getVideoTracks(), ...(dest ? dest.stream.getAudioTracks() : [])]);
  const bps = Math.round(Math.min(14e6, Math.max(4e6, W * H * 5)));
  let rec;
  try { rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: bps }); }
  catch (e) { rec = new MediaRecorder(new MediaStream(vstream.getVideoTracks()), { mimeType: videoMime(false), videoBitsPerSecond: bps }); if (actx) actx.close(); actx = null; }
  const chunks = []; rec.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
  const stopped = new Promise((r) => { rec.onstop = r; });
  const cache = new Map();
  const want = (i) => { if (!cache.has(i)) { const e = { v: null }; e.p = getSrc(i).then((v) => (e.v = v)); cache.set(i, e); } return cache.get(i); };
  const img = (i) => { const e = cache.get(i); return e ? e.v : null; };
  const sleep = (ms) => new Promise((r) => setTimeout(r, Math.max(0, ms)));
  let src = null;
  try {
    await Promise.all(neededAt(P, 0, 3).map((i) => want(i).p));
    drawReel(x, W, H, P, 0, img, idOf);
    rec.start(1000); await sleep(80);
    let clock;
    if (actx) {
      src = actx.createBufferSource(); src.buffer = music; src.connect(dest);
      const t0 = actx.currentTime + 0.05; src.start(t0); clock = () => actx.currentTime - t0;
    } else { const t0 = performance.now() + 50; clock = () => (performance.now() - t0) / 1000; }
    let pausedFor = 0, lastKeep = -1;
    for (;;) {
      if (isCancelled()) throw new Error('abort');
      const t = Math.max(0, clock() - pausedFor);
      if (t >= P.T) break;
      const need = neededAt(P, t, 3);
      need.forEach(want);
      const missing = neededAt(P, t, 0).map((i) => cache.get(i)).filter((e) => !e.v);
      if (missing.length) {            // Bild fehlt noch: Ton und Aufnahme anhalten
        const p0 = performance.now();
        if (actx) await actx.suspend();
        if (rec.state === 'recording' && rec.pause) rec.pause();
        await Promise.all(missing.map((e) => e.p));
        if (rec.state === 'paused') rec.resume();
        if (actx) await actx.resume(); else pausedFor += (performance.now() - p0) / 1000;
        continue;
      }
      drawReel(x, W, H, P, t, img, idOf);
      onProgress(t / P.T);
      const k = need[0];
      if (k !== lastKeep) {            // weit zurückliegende Bilder freigeben
        lastKeep = k; const keep = new Set(neededAt(P, t, 5));
        for (const [i, e] of cache) if (!keep.has(i) && e.v) { if (e.v.close) e.v.close(); cache.delete(i); }
      }
      await sleep(12);
    }
    drawReel(x, W, H, P, P.T - 0.001, img, idOf); await sleep(200);
    rec.stop(); await stopped;
  } catch (err) {
    if (rec.state !== 'inactive') { rec.stop(); await stopped; }
    throw err;
  } finally {
    try { if (src) src.stop(); } catch (e) {}
    stream.getTracks().forEach((t) => t.stop()); vstream.getTracks().forEach((t) => t.stop());
    if (actx) actx.close().catch(() => {});
    cv.remove(); E.free(cv);
    for (const e of cache.values()) if (e.v && e.v.close) e.v.close();
  }
  const type = rec.mimeType || mime;
  return { blob: new Blob(chunks, { type: type.split(';')[0] }), mime: type };
}
