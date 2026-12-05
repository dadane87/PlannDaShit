// Daumenkino: Fotos schnell hintereinander. Vorschau, Video (MediaRecorder) und Druckbogen (PDF).
// Alles läuft lokal im Browser.
import * as E from './engine.js';

export const FLIP_FORMATS = [['4:5', 'Hoch 4:5'], ['1:1', 'Quadrat 1:1'], ['3:4', 'Hoch 3:4'], ['9:16', 'Hoch 9:16 (Story)'],
  ['4:3', 'Quer 4:3'], ['3:2', 'Quer 3:2'], ['16:9', 'Quer 16:9']];

export function orderFrames(list, mode, r) {
  const a = list.slice();
  if (mode === 'datum') a.sort((x, y) => (x.date || 0) - (y.date || 0) || x.order - y.order);
  else if (mode === 'farbe') {
    const key = (t) => (t.sat < 0.12 || t.lum < 0.1 || t.lum > 0.94 ? 1000 + (1 - t.light / 100) * 100 : t.hue);
    a.sort((x, y) => key(x) - key(y));
  } else if (mode === 'hell') a.sort((x, y) => y.light - x.light);
  else if (mode === 'zufall') E.shuffle(a, r);
  return a;
}

const DFMT = new Intl.DateTimeFormat('de-DE', { day: 'numeric', month: 'long', year: 'numeric' });

// Foto in das Feld (x,y,w,h) zeichnen. src = {img,w,h}. fit: 'fill' (Ausschnitt) oder 'ganz'
export function drawPhoto(ctx, src, x, y, w, h, fit) {
  const iw = src.w, ih = src.h;
  if (fit === 'ganz') {
    const k = Math.min(w / iw, h / ih), dw = iw * k, dh = ih * k;
    ctx.drawImage(src.img, 0, 0, iw, ih, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
  } else {
    const k = Math.max(w / iw, h / ih), sw = w / k, sh = h / k;
    const sx = (iw - sw) / 2, sy = ih > iw ? (ih - sh) * 0.38 : (ih - sh) / 2;
    ctx.drawImage(src.img, sx, sy, sw, sh, x, y, w, h);
  }
}
export function drawStamp(ctx, t, x, y, w, h) {
  if (!t.date) return;
  const fs = Math.max(9, Math.round(Math.min(w, h) * 0.045));
  ctx.save();
  ctx.font = `600 ${fs}px -apple-system, "Helvetica Neue", Arial, sans-serif`;
  ctx.textAlign = 'right'; ctx.textBaseline = 'bottom';
  ctx.shadowColor = 'rgba(0,0,0,.6)'; ctx.shadowBlur = fs * 0.4;
  ctx.fillStyle = '#fff';
  ctx.fillText(DFMT.format(t.date), x + w - fs * 0.8, y + h - fs * 0.6);
  ctx.restore();
}
export function composeFrame(ctx, W, H, src, t, o) {
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1;
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
  ctx.fillStyle = o.bg; ctx.fillRect(0, 0, W, H);
  drawPhoto(ctx, src, 0, 0, W, H, o.fit);
  if (o.date) drawStamp(ctx, t, 0, 0, W, H);
}

/* ── Video ─────────────────────────────────────────── */
export function videoMime(audio) {
  if (!window.MediaRecorder || !HTMLCanvasElement.prototype.captureStream) return null;
  // MP4 immer zuerst: nur MP4 lässt sich auf dem iPhone in der Fotos-App sichern
  const c = audio
    ? ['video/mp4;codecs=avc1,mp4a.40.2', 'video/mp4;codecs="avc1.640028,mp4a.40.2"', 'video/mp4;codecs=avc1,opus', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm']
    : ['video/mp4;codecs=avc1.640028', 'video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
  for (const m of c) { try { if (MediaRecorder.isTypeSupported(m)) return m; } catch (e) {} }
  return null;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, Math.max(0, ms)));

/* Nimmt das Daumenkino in Echtzeit auf.
   N Bilder insgesamt (mit Durchläufen), Bild k zeigt Eintrag k % count, dauert durs[k] ms.
   paint(ctx, k, u, d, img) zeichnet Bild k zum Zeitpunkt u (0…d); img(o) liefert das geladene Bild k+o oder null.
   sound(actx, dest, when, k): optionales Geräusch beim Bildwechsel. Fehlt ein Bild noch, pausiert die Aufnahme. */
export async function recordVideo({ W, H, N, count, durs, getFrame, paint, sound, soundAt, onProgress, isCancelled }) {
  let actx = null, dest = null;
  if (sound) {
    try { actx = new (window.AudioContext || window.webkitAudioContext)(); await actx.resume(); dest = actx.createMediaStreamDestination(); }
    catch (e) { actx = null; dest = null; }
  }
  const mime = videoMime(!!dest) || videoMime(false);
  if (!mime) throw new Error('Dieser Browser kann keine Videos aufnehmen.');
  const cv = E.canvas(W, H), x = cv.getContext('2d');
  // Safari nimmt nur Zeichenflächen zuverlässig auf, die im Dokument hängen
  cv.style.cssText = 'position:fixed;left:0;top:0;width:2px;height:2px;opacity:0.01;pointer-events:none;z-index:-1';
  document.body.append(cv);
  const vstream = cv.captureStream(30);
  const tracks = [...vstream.getVideoTracks(), ...(dest ? dest.stream.getAudioTracks() : [])];
  const stream = new MediaStream(tracks);
  const bps = Math.round(Math.min(16e6, Math.max(3e6, W * H * 4)));
  let rec;
  try { rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: bps }); }
  catch (e) { rec = new MediaRecorder(new MediaStream(vstream.getVideoTracks()), { mimeType: videoMime(false), videoBitsPerSecond: bps }); actx = null; }
  const chunks = [];
  rec.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
  const stopped = new Promise((r) => { rec.onstop = r; });

  const cache = new Map();
  const want = (k) => {
    const i = ((k % count) + count) % count;
    if (!cache.has(i)) { const e = { v: null }; e.p = getFrame(i).then((v) => (e.v = v)); cache.set(i, e); }
    return cache.get(i);
  };
  const evict = (k) => {
    if (count <= 10) return;
    const keep = new Set(); for (let j = -2; j <= 6; j++) keep.add((((k + j) % count) + count) % count);
    for (const [i, e] of cache) if (!keep.has(i)) { if (e.v && e.v.close) e.v.close(); cache.delete(i); }
  };
  const ready = async (k) => {             // Bilder k-1, k, k+1 müssen da sein
    const need = [k - 1, k, k + 1].filter((j) => j >= 0 && j < N).map(want).filter((e) => !e.v);
    if (!need.length) return 0;
    const w0 = performance.now();
    if (rec.state === 'recording' && rec.pause) rec.pause();
    await Promise.all(need.map((e) => e.p));
    if (rec.state === 'paused') rec.resume();
    return performance.now() - w0;
  };
  const img = (k) => (o) => { const j = k + o; if (j < 0 || j >= N) return null; const e = want(j); return e.v; };
  try {
    await ready(0);
    paint(x, 0, 0, durs[0], img(0));
    rec.start(1000);
    await sleep(60);
    let fs = performance.now();
    for (let k = 0; k < N; k++) {
      if (isCancelled()) throw new Error('abort');
      for (let j = 2; j <= 6 && k + j < N; j++) want(k + j);
      fs += await ready(k);
      const d = durs[k];
      let clicked = !actx || k === 0;
      for (;;) {
        const now = performance.now(), u = now - fs;
        if (u >= d) break;
        if (!clicked && u >= soundAt(d)) { clicked = true; sound(actx, dest, actx.currentTime, k); }
        paint(x, k, u, d, img(k));
        await sleep(Math.min(16, d - u));
      }
      fs += d;
      onProgress((k + 1) / N);
      evict(k + 1);
    }
    paint(x, N - 1, durs[N - 1], durs[N - 1], img(N - 1)); await sleep(150);
    rec.stop(); await stopped;
  } catch (err) {
    if (rec.state !== 'inactive') { rec.stop(); await stopped; }
    throw err;
  } finally {
    stream.getTracks().forEach((t) => t.stop()); vstream.getTracks().forEach((t) => t.stop());
    if (actx) actx.close().catch(() => {});
    cv.remove(); E.free(cv);
    for (const e of cache.values()) if (e.v && e.v.close) e.v.close();
  }
  const type = rec.mimeType || mime;
  return { blob: new Blob(chunks, { type: type.split(';')[0] }), mime: type };
}

/* ── „Echtes Daumenkino“: geklammerter Papierblock, Daumen an der Ecke, Blätter biegen sich hoch und schnellen weg ── */
export const PAPER = '#f7f4ee';
// Ungleichmäßiges Tempo: leichte Schwankung, ab und zu bleibt ein Blatt am Daumen hängen und die nächsten rutschen schneller
export function paperDurations(N, fps, life, seed) {
  const r = E.rng(seed), base = 1000 / fps, out = new Float64Array(N);
  let catchup = 0;
  for (let k = 0; k < N; k++) {
    let f = 1 + (r() - 0.5) * 0.55 * life;
    if (catchup > 0) { f *= 0.72; catchup--; } else if (r() < 0.07 * life) { f *= 1.9; catchup = 2; }
    out[k] = Math.max(base * 0.45, base * f);
  }
  return out;
}
export const flipMs = (d) => Math.min(d * 0.72, 140);   // Dauer, bis ein Blatt vom Daumen weggeschnellt ist
const SNAP_PRE = 0.04;                                   // s: Rascheln vor dem Klatschen im Geräusch
export const soundAt = (d) => Math.max(0, flipMs(d) - SNAP_PRE * 1000);

let GRAIN = null;
function grain(ctx) {
  if (!GRAIN) {
    const c = E.canvas(160, 160), x = c.getContext('2d'), id = x.createImageData(160, 160), r = E.rng(77);
    for (let i = 0; i < id.data.length; i += 4) { const v = 200 + r() * 55; id.data[i] = v; id.data[i + 1] = v * 0.985; id.data[i + 2] = v * 0.95; id.data[i + 3] = 255; }
    x.putImageData(id, 0, 0); GRAIN = c;
  }
  return ctx.createPattern(GRAIN, 'repeat');
}
export function paperGeom(W, H) {
  const s = Math.min(W, H), st = Math.max(4, Math.round(s * 0.03));
  const mx = Math.round(s * 0.075), my = Math.round(s * 0.06);
  const card = { x: mx, y: my, w: W - mx - Math.round(s * 0.085) - st, h: H - 2 * my - st };
  const bw = Math.round(card.w * 0.12), pad = Math.round(s * 0.024);   // Bindestreifen links wie auf dem Druckbogen
  return { s, st, bw, card, ph: { x: card.x + bw + Math.round(pad * 0.5), y: card.y + pad, w: card.w - bw - Math.round(pad * 1.5), h: card.h - 2 * pad } };
}
function photoInto(ctx, g, im) {
  const { ph } = g;
  ctx.save(); ctx.beginPath(); ctx.rect(ph.x, ph.y, ph.w, ph.h); ctx.clip();
  drawPhoto(ctx, { img: im, w: im.width, h: im.height }, ph.x, ph.y, ph.w, ph.h, 'fill'); ctx.restore();
}
function drawCard(ctx, g, im, o = {}) {
  const { card, bw, s } = g;
  ctx.fillStyle = PAPER; ctx.fillRect(card.x, card.y, card.w, card.h);
  ctx.fillStyle = 'rgba(120,110,95,.07)'; ctx.fillRect(card.x, card.y, bw, card.h);
  if (o.no != null) {
    const fs = Math.max(8, Math.round(s * 0.032));
    ctx.save(); ctx.font = `700 ${fs}px -apple-system, "Helvetica Neue", Arial, sans-serif`;
    ctx.fillStyle = 'rgba(90,84,74,.5)'; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
    ctx.fillText(String(o.no), card.x + bw / 2, card.y + card.h - s * 0.04); ctx.restore();
  }
  if (im) photoInto(ctx, g, im);
  if (o.ghost && o.ghostA > 0) { ctx.save(); ctx.globalAlpha = o.ghostA; photoInto(ctx, g, o.ghost); ctx.restore(); }
  ctx.save(); ctx.globalCompositeOperation = 'multiply'; ctx.globalAlpha = 0.5;
  ctx.fillStyle = grain(ctx); ctx.fillRect(card.x, card.y, card.w, card.h); ctx.restore();
  ctx.strokeStyle = 'rgba(70,60,45,.13)'; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(card.x + bw + 0.5, card.y); ctx.lineTo(card.x + bw + 0.5, card.y + card.h); ctx.stroke();
  ctx.strokeStyle = 'rgba(70,60,45,.22)'; ctx.strokeRect(card.x + 0.5, card.y + 0.5, card.w - 1, card.h - 1);
}
// Polygon an einer Geraden (Punkt M, Normale n) abschneiden; pos: Seite, in die n zeigt
function halfPoly(pts, M, n, pos) {
  const out = [], side = (p) => ((p[0] - M[0]) * n[0] + (p[1] - M[1]) * n[1]) * (pos ? 1 : -1);
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length], sa = side(a), sb = side(b);
    if (sa >= 0) out.push(a);
    if ((sa >= 0) !== (sb >= 0)) { const t = sa / (sa - sb); out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); }
  }
  return out;
}
function pathPoly(ctx, P) { ctx.beginPath(); P.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]))); ctx.closePath(); }
function rrect(ctx, x, y, w, h, r) {
  ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
/* Blatt „top“ biegt sich an der Ecke unten rechts (unter dem Daumen) hoch, darunter liegt „under“.
   P = wohin die Ecke gerade gewandert ist. Der umgeschlagene Teil zeigt die Rückseite mit durchscheinendem Motiv. */
function drawCurl(ctx, g, top, under, P, o) {
  const { card, s } = g, C = [card.x + card.w, card.y + card.h];
  const dx = C[0] - P[0], dy = C[1] - P[1], L = Math.hypot(dx, dy);
  if (L < 1) { drawCard(ctx, g, top, { no: o.noTop }); return; }
  const n = [dx / L, dy / L], M = [(C[0] + P[0]) / 2, (C[1] + P[1]) / 2], a = o.a;
  const rect = [[card.x, card.y], [C[0], card.y], C, [card.x, C[1]]];
  const flat = halfPoly(rect, M, n, false), lifted = halfPoly(rect, M, n, true);
  const dm = M[0] * n[0] + M[1] * n[1];
  const refl = (p) => { const k = 2 * (p[0] * n[0] + p[1] * n[1] - dm); return [p[0] - k * n[0], p[1] - k * n[1]]; };
  const flap = lifted.map(refl);
  // 1) darunterliegendes Blatt, mit Schatten des hochstehenden Blatts
  drawCard(ctx, g, under, { no: o.noUnder, ghost: o.ghost, ghostA: o.ghostA });
  if (lifted.length > 2) {
    ctx.save(); pathPoly(ctx, lifted); ctx.clip();
    const sd = s * 0.1, gr = ctx.createLinearGradient(M[0], M[1], M[0] + n[0] * sd, M[1] + n[1] * sd);
    gr.addColorStop(0, `rgba(0,0,0,${0.4 * a})`); gr.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = gr; ctx.fillRect(card.x, card.y, card.w, card.h); ctx.restore();
  }
  // 2) flach liegender Teil des oberen Blatts, am Knick leicht gewölbt
  if (flat.length > 2) {
    ctx.save(); pathPoly(ctx, flat); ctx.clip(); drawCard(ctx, g, top, { no: o.noTop });
    const sd = s * 0.045, gr = ctx.createLinearGradient(M[0], M[1], M[0] - n[0] * sd, M[1] - n[1] * sd);
    gr.addColorStop(0, 'rgba(0,0,0,.2)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = gr; ctx.fillRect(card.x, card.y, card.w, card.h); ctx.restore();
  }
  // 3) hochgebogener Teil: Rückseite des Blatts
  if (flap.length > 2 && a > 0.01) {
    let dmax = 1; for (const p of flap) dmax = Math.max(dmax, dm - (p[0] * n[0] + p[1] * n[1]));
    // das Blatt hebt sich zum Betrachter, statt über die Klammer zu rutschen
    ctx.save(); ctx.beginPath(); ctx.rect(card.x + g.bw * 0.5, -W_BIG, W_BIG, 2 * W_BIG); ctx.clip();
    ctx.save(); ctx.globalAlpha = a;
    ctx.shadowColor = `rgba(0,0,0,${0.35 * a})`; ctx.shadowBlur = s * 0.035; ctx.shadowOffsetX = -s * 0.008; ctx.shadowOffsetY = s * 0.012;
    pathPoly(ctx, flap); ctx.fillStyle = '#eee8dd'; ctx.fill();
    ctx.shadowColor = 'transparent'; ctx.clip();
    if (top) {        // Motiv scheint spiegelverkehrt durch das Papier
      ctx.save(); ctx.transform(1 - 2 * n[0] * n[0], -2 * n[0] * n[1], -2 * n[0] * n[1], 1 - 2 * n[1] * n[1], 2 * dm * n[0], 2 * dm * n[1]);
      ctx.globalAlpha = a * 0.13; photoInto(ctx, g, top); ctx.restore();
    }
    const gr = ctx.createLinearGradient(M[0], M[1], M[0] - n[0] * dmax, M[1] - n[1] * dmax);
    gr.addColorStop(0, 'rgba(0,0,0,.26)'); gr.addColorStop(0.3, 'rgba(255,255,255,.2)'); gr.addColorStop(1, 'rgba(0,0,0,.07)');
    ctx.fillStyle = gr; ctx.fillRect(-W_BIG, -W_BIG, 2 * W_BIG, 2 * W_BIG);
    ctx.restore();
    ctx.globalAlpha = a; pathPoly(ctx, flap); ctx.strokeStyle = 'rgba(70,60,45,.28)'; ctx.lineWidth = 1; ctx.stroke(); ctx.restore();
  }
}
const W_BIG = 1e5;
// Foldback-Klammer links über dem Bindestreifen
function drawClip(ctx, g) {
  const { card, bw, s } = g, cw = Math.max(bw * 0.9, s * 0.05), ch = Math.min(card.h * 0.42, s * 0.32);
  const x = card.x - s * 0.012, y = card.y + card.h / 2 - ch / 2, wx = card.x - s * 0.055;
  ctx.save();
  ctx.lineWidth = Math.max(1.5, s * 0.008); ctx.strokeStyle = '#c3c6cc'; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.shadowColor = 'rgba(0,0,0,.3)'; ctx.shadowBlur = s * 0.01; ctx.shadowOffsetY = s * 0.004;
  ctx.beginPath(); ctx.moveTo(x + cw * 0.3, y + ch * 0.18); ctx.lineTo(wx, y + ch * 0.3); ctx.lineTo(wx, y + ch * 0.7); ctx.lineTo(x + cw * 0.3, y + ch * 0.82); ctx.stroke();
  ctx.shadowColor = 'rgba(0,0,0,.45)'; ctx.shadowBlur = s * 0.025; ctx.shadowOffsetX = s * 0.004; ctx.shadowOffsetY = s * 0.008;
  const gr = ctx.createLinearGradient(x, 0, x + cw, 0); gr.addColorStop(0, '#3a3c41'); gr.addColorStop(0.55, '#1d1e22'); gr.addColorStop(1, '#2c2e33');
  rrect(ctx, x, y, cw, ch, s * 0.012); ctx.fillStyle = gr; ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.strokeStyle = 'rgba(255,255,255,.16)'; ctx.lineWidth = Math.max(1, s * 0.003);
  ctx.beginPath(); ctx.moveTo(x + cw * 0.78, y + s * 0.015); ctx.lineTo(x + cw * 0.78, y + ch - s * 0.015); ctx.stroke();
  ctx.restore();
}
// Angedeuteter Daumen an der Ecke unten rechts: hält den Stapel gespannt
function drawThumb(ctx, g, press, lift) {
  const { card, s } = g, wd = s * 0.19, len = s * 0.6;
  const tx = card.x + card.w - s * 0.07 - s * 0.006 * press + s * 0.012 * lift, ty = card.y + card.h - s * 0.075 + s * 0.005 * press;
  ctx.save(); ctx.translate(tx, ty); ctx.rotate(0.68);
  const shape = () => {
    ctx.beginPath(); ctx.moveTo(len, -wd * 0.5); ctx.lineTo(wd * 0.55, -wd * 0.46);
    ctx.bezierCurveTo(wd * 0.12, -wd * 0.44, 0, -wd * 0.2, 0, 0);
    ctx.bezierCurveTo(0, wd * 0.22, wd * 0.14, wd * 0.48, wd * 0.6, wd * 0.5);
    ctx.lineTo(len, wd * 0.56); ctx.closePath();
  };
  ctx.shadowColor = 'rgba(0,0,0,.38)'; ctx.shadowBlur = s * 0.04; ctx.shadowOffsetX = -s * 0.012; ctx.shadowOffsetY = s * 0.016;
  const sk = ctx.createLinearGradient(0, -wd * 0.5, 0, wd * 0.56);
  sk.addColorStop(0, '#f2c9ad'); sk.addColorStop(0.45, '#e4ad8e'); sk.addColorStop(1, '#bf7f62');
  shape(); ctx.fillStyle = sk; ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.strokeStyle = 'rgba(120,64,44,.35)'; ctx.lineWidth = Math.max(1, s * 0.003); ctx.stroke();
  // Nagel
  const nx = wd * 0.1, nl = wd * 0.62, nw = wd * 0.58;
  const ng = ctx.createLinearGradient(0, -nw / 2, 0, nw / 2); ng.addColorStop(0, '#fbe6dc'); ng.addColorStop(1, '#ecc3b2');
  ctx.beginPath(); ctx.moveTo(nx + nl, -nw / 2); ctx.lineTo(nx + nw * 0.45, -nw / 2);
  ctx.bezierCurveTo(nx, -nw / 2, nx, nw / 2, nx + nw * 0.45, nw / 2); ctx.lineTo(nx + nl, nw / 2);
  ctx.quadraticCurveTo(nx + nl + nw * 0.18, 0, nx + nl, -nw / 2); ctx.closePath();
  ctx.fillStyle = ng; ctx.fill(); ctx.strokeStyle = 'rgba(150,86,66,.4)'; ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,.55)'; ctx.lineWidth = Math.max(1, s * 0.004);
  ctx.beginPath(); ctx.moveTo(nx + nw * 0.35, -nw * 0.3); ctx.lineTo(nx + nl * 0.8, -nw * 0.3); ctx.stroke();
  // Gelenkfalten
  ctx.strokeStyle = 'rgba(130,70,50,.28)'; ctx.lineWidth = Math.max(1, s * 0.003);
  for (const f of [1.75, 1.9]) { ctx.beginPath(); ctx.moveTo(wd * f, -wd * 0.3); ctx.quadraticCurveTo(wd * (f - 0.08), 0, wd * f, wd * 0.3); ctx.stroke(); }
  ctx.restore();
}
/* Ein Bild des Papier-Daumenkinos. o = {cur, prev, next, u, d, k, total, life, bg, thumb} */
export function drawPaper(ctx, W, H, o) {
  const g = paperGeom(W, H), { card, st, s } = g, life = o.life, C = [card.x + card.w, card.y + card.h];
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
  ctx.fillStyle = o.bg; ctx.fillRect(0, 0, W, H);
  // Blattstapel unter dem obersten Blatt: wird beim Durchblättern dünner
  const rem = Math.max(0.3, 1 - o.k / Math.max(1, o.total)), sd = st * rem, L = Math.max(2, Math.round(7 * rem));
  ctx.save(); ctx.shadowColor = 'rgba(0,0,0,.4)'; ctx.shadowBlur = s * 0.035; ctx.shadowOffsetY = s * 0.01;
  ctx.fillStyle = '#d9d2c4'; ctx.fillRect(card.x + sd, card.y + sd, card.w, card.h); ctx.restore();
  for (let i = L; i >= 1; i--) {
    const off = sd * i / L;
    ctx.fillStyle = i % 2 ? '#ebe6dc' : '#ded7c9'; ctx.fillRect(card.x + off, card.y + off, card.w, card.h);
    ctx.strokeStyle = 'rgba(70,60,45,.22)'; ctx.lineWidth = 1; ctx.strokeRect(card.x + off + 0.5, card.y + off + 0.5, card.w - 1, card.h - 1);
  }
  const f = flipMs(o.d), no = o.k + 1;
  let press = 0, lift = 0;
  if (o.prev && o.u < f) {
    // Blatt entwischt dem Daumen: Ecke schnellt nach oben links, Rückseite wird sichtbar, dann ist es weg
    const t = o.u / f, e = 1 - Math.pow(1 - t, 1.35);
    const xe = 2 * card.x - C[0] - s * 0.06;   // Knick wandert bis über die Bindung, dann ist das Blatt ganz weg
    const P = [C[0] + (xe - C[0]) * e, C[1] - card.h * ((0.12 + 0.3 * life) * Math.sin(Math.PI * e) + 0.08 * e)];
    const a = e < 0.62 ? 1 : Math.max(0, 1 - (e - 0.62) / 0.33);
    drawCurl(ctx, g, o.prev, o.cur, P, { a, noTop: no - 1, noUnder: no, ghost: o.next, ghostA: 0.1 * life * (1 - t) });
    press = Math.sin(Math.PI * t);
  } else {
    // Blatt schlägt auf und federt kurz nach
    const q = (o.u - f) / 80;
    const ty = o.prev && q >= 0 && q < 1 ? s * 0.006 * life * Math.sin(q * Math.PI) * (1 - q) : 0;
    // Spannung: kurz bevor das Blatt entwischt, biegt der Daumen die Ecke hoch, das nächste Bild blitzt darunter auf
    const ps = Math.max(f + 15, o.d * 0.75), pre = o.next && ps < o.d - 5 ? (o.u - ps) / (o.d - ps) : -1;
    ctx.save(); ctx.translate(0, ty);
    if (pre > 0) {
      const pe = pre * pre, P = [C[0] - s * (0.06 + 0.08 * life) * pe, C[1] - s * (0.09 + 0.12 * life) * pe];
      drawCurl(ctx, g, o.cur, o.next, P, { a: 1, noTop: no, noUnder: no + 1 });
      lift = pe;
    } else drawCard(ctx, g, o.cur, { no });
    ctx.restore();
  }
  drawClip(ctx, g);
  if (o.thumb !== false) drawThumb(ctx, g, press, lift);
}

/* Blättergeräusch: leises Rascheln, während das Blatt vom Daumen rutscht, dann ein trockenes, helles Klatschen.
   Rein synthetisch (WebAudio). when = Start des Geräuschs, das Klatschen folgt nach SNAP_PRE. */
let FLAPS = null;
export function paperClick(actx, dest, when, k) {
  if (!FLAPS || FLAPS.sr !== actx.sampleRate) {
    const sr = actx.sampleRate, r = E.rng(5); FLAPS = { sr, bufs: [] };
    for (let v = 0; v < 8; v++) {
      const len = Math.round(sr * (SNAP_PRE + 0.07)), buf = actx.createBuffer(1, len, sr), d = buf.getChannelData(0);
      const s0 = Math.round(sr * (SNAP_PRE + (r() - 0.5) * 0.006)), snapK = 260 + r() * 140, amp = 0.75 + r() * 0.25;
      let lp = 0, hpPrev = 0, hpOut = 0;
      for (let i = 0; i < len; i++) {
        const wn = r() * 2 - 1;
        // Rascheln: gefiltertes Rauschen, schwillt an, flattert (Papierkante streift am Daumen)
        lp += 0.35 * (wn - lp);
        const rustleEnv = i < s0 ? Math.pow(i / s0, 1.6) * (0.75 + 0.25 * Math.sin(i / sr * 2 * Math.PI * (180 + v * 23))) : Math.exp(-(i - s0) / sr * 90);
        let x = lp * rustleEnv * 0.22;
        // Klatschen: sehr kurzer, breitbandiger Knack mit etwas Körper
        if (i >= s0) { const t = (i - s0) / sr; x += wn * Math.exp(-t * snapK) * amp + (r() * 2 - 1) * Math.exp(-t * 60) * 0.08; }
        // tiefe Anteile weg (sonst klingt es nach Klopfen)
        hpOut = 0.97 * (hpOut + x - hpPrev); hpPrev = x;
        d[i] = hpOut;
      }
      FLAPS.bufs.push(buf);
    }
  }
  const src = actx.createBufferSource(); src.buffer = FLAPS.bufs[k % FLAPS.bufs.length];
  src.playbackRate.value = 0.94 + ((k * 13) % 7) * 0.02;
  const hp = actx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 650;
  const pk = actx.createBiquadFilter(); pk.type = 'peaking'; pk.frequency.value = 3200 + (k % 5) * 260; pk.gain.value = 5; pk.Q.value = 0.8;
  const lp = actx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 9500;
  const g = actx.createGain(); g.gain.value = 0.3 + ((k * 7) % 5) * 0.03;
  src.connect(hp); hp.connect(pk); pk.connect(lp); lp.connect(g); g.connect(dest);
  const now = actx.currentTime;
  if (when >= now) src.start(when); else src.start(now, Math.min(now - when, SNAP_PRE));
}

/* ── Druckbogen: A4, 2 × 6 Karten mit Bindestreifen ── */
export const CARD = { cols: 2, rows: 6, w: 100, h: 46, mx: 5, my: 10.5, bind: 24 };
export const PER_PAGE = CARD.cols * CARD.rows;

export function drawPrintPage(ctx, dpi, items, pageNo, pages, o) {
  const mm = dpi / 25.4, W = Math.round(210 * mm), H = Math.round(297 * mm);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H);
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
  const C = CARD;
  items.forEach((it, idx) => {
    const col = idx % C.cols, row = (idx / C.cols) | 0;
    const x = (C.mx + col * C.w) * mm, y = (C.my + row * C.h) * mm;
    // Bindestreifen mit Nummer
    ctx.fillStyle = '#f1f1f3'; ctx.fillRect(x, y, C.bind * mm, C.h * mm);
    ctx.fillStyle = '#8e8e93';
    ctx.font = `700 ${Math.round(4.2 * mm)}px -apple-system, "Helvetica Neue", Arial, sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(String(it.no), x + C.bind * mm / 2, y + C.h * mm / 2);
    // Foto
    const ix = x + (C.bind + 1.5) * mm, iy = y + 2 * mm, iw = (C.w - C.bind - 3.5) * mm, ih = (C.h - 4) * mm;
    ctx.save(); ctx.beginPath(); ctx.rect(ix, iy, iw, ih); ctx.clip();
    ctx.fillStyle = o.bg; ctx.fillRect(ix, iy, iw, ih);
    drawPhoto(ctx, it.src, ix, iy, iw, ih, o.fit);
    if (o.date) drawStamp(ctx, it.t, ix, iy, iw, ih);
    ctx.restore();
  });
  // Schnittlinien
  ctx.strokeStyle = '#b8b8bd'; ctx.lineWidth = Math.max(1, 0.2 * mm); ctx.setLineDash([]);
  const rows = Math.ceil(items.length / C.cols);
  for (let r = 0; r <= rows; r++) {
    const y = (C.my + r * C.h) * mm; ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
  }
  for (let c = 0; c <= C.cols; c++) {
    const x = (C.mx + c * C.w) * mm; ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, (C.my + rows * C.h) * mm + 5 * mm); ctx.stroke();
  }
  ctx.fillStyle = '#8e8e93'; ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  ctx.font = `500 ${Math.round(2.8 * mm)}px -apple-system, "Helvetica Neue", Arial, sans-serif`;
  ctx.fillText(`Daumenkino · Seite ${pageNo} von ${pages} · In Originalgröße (100 %) drucken, an den grauen Linien ausschneiden,`, 5 * mm, 291 * mm);
  ctx.fillText('nach Nummern stapeln (Nr. 1 oben) und am grauen Streifen links fest klammern oder kleben.', 5 * mm, 295 * mm);
  return { W, H };
}

/* Minimaler PDF-Schreiber: je Seite ein ganzseitiges JPEG (A4). pages = [{bytes, w, h}] */
export function makePdf(pages) {
  const enc = new TextEncoder(), parts = [], offs = [];
  let pos = 0;
  const push = (x) => { const b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); pos += b.length; };
  const obj = (id, body) => { offs[id] = pos; push(`${id} 0 obj\n`); body(); push('\nendobj\n'); };
  push('%PDF-1.4\n%âãÏÓ\n');
  const n = pages.length, PW = 595.28, PH = 841.89;
  obj(1, () => push('<< /Type /Catalog /Pages 2 0 R >>'));
  obj(2, () => push(`<< /Type /Pages /Kids [${pages.map((_, i) => `${3 + 3 * i} 0 R`).join(' ')}] /Count ${n} >>`));
  pages.forEach((p, i) => {
    const id = 3 + 3 * i, cs = `q ${PW} 0 0 ${PH} 0 0 cm /Im0 Do Q`;
    obj(id, () => push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PW} ${PH}] /Resources << /XObject << /Im0 ${id + 2} 0 R >> >> /Contents ${id + 1} 0 R >>`));
    obj(id + 1, () => push(`<< /Length ${cs.length} >>\nstream\n${cs}\nendstream`));
    obj(id + 2, () => {
      push(`<< /Type /XObject /Subtype /Image /Width ${p.w} /Height ${p.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.bytes.length} >>\nstream\n`);
      push(p.bytes); push('\nendstream');
    });
  });
  const xref = pos, size = 3 + 3 * n;
  let x = `xref\n0 ${size}\n0000000000 65535 f \n`;
  for (let id = 1; id < size; id++) x += String(offs[id]).padStart(10, '0') + ' 00000 n \n';
  push(x);
  push(`trailer\n<< /Size ${size} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(parts, { type: 'application/pdf' });
}

/* ── Video / Live Photo in Einzelbilder zerlegen ─────────
   Gibt [{blob, w, h}] zurück (JPEG je Bild, spart Speicher). */
// onFrame(canvas, t): statt JPEGs zu sammeln, bekommt der Aufrufer jedes Bild als Zeichenfläche (für „Bilder aus Videos“).
// onRestart(): das Video wird ab vorne neu gelesen, bisher gelieferte Bilder verwerfen.
export async function extractVideoFrames(file, { perSec = 12, maxFrames = 180, maxSide = 1440, onProgress, onStatus, onFrame, onRestart, isCancelled }) {
  const url = URL.createObjectURL(file), v = document.createElement('video');
  v.muted = true; v.defaultMuted = true; v.playsInline = true; v.preload = 'auto';
  v.setAttribute('muted', ''); v.setAttribute('playsinline', ''); v.setAttribute('webkit-playsinline', '');
  // iOS Safari lädt und dekodiert Videos zuverlässig nur, wenn sie im Dokument hängen (unsichtbar)
  v.style.cssText = 'position:fixed;left:0;top:0;width:2px;height:2px;opacity:0.01;pointer-events:none;z-index:-1';
  document.body.appendChild(v);
  const cancelled = () => isCancelled && isCancelled();
  const wait = (evs, ms, msg) => new Promise((res, rej) => {
    const list = [].concat(evs);
    const t = setTimeout(() => { cleanup(); rej(new Error(msg)); }, ms);
    const ok = () => { cleanup(); res(true); };
    const bad = () => { cleanup(); rej(new Error(videoError(v))); };
    const cleanup = () => { clearTimeout(t); list.forEach((e) => v.removeEventListener(e, ok)); v.removeEventListener('error', bad); };
    list.forEach((e) => v.addEventListener(e, ok)); v.addEventListener('error', bad);
  });
  // Wartet, bis das Bild nach einem Sprung wirklich angezeigt wird (sonst zeichnet Safari teils das alte Bild)
  const presented = (ms) => new Promise((res) => {
    if (!v.requestVideoFrameCallback) { requestAnimationFrame(() => requestAnimationFrame(res)); return; }
    let done = false; const fin = () => { if (!done) { done = true; res(); } };
    v.requestVideoFrameCallback(fin); setTimeout(fin, ms);
  });
  try {
    v.src = url; v.load();
    if (v.readyState < 1) await wait('loadedmetadata', 30000, 'Das Video lädt nicht (Format wird evtl. nicht unterstützt)');
    // Kurz stumm abspielen: iOS dekodiert erst danach Bilder
    if (v.readyState < 2) {
      try { const p = v.play(); if (p && p.catch) await Promise.race([p.catch(() => {}), new Promise((r) => setTimeout(r, 3000))]); } catch (e) {}
      if (v.readyState < 2) await wait(['loadeddata', 'canplay', 'playing', 'timeupdate'], 20000, 'Das Video liefert keine Bilder');
    }
    v.pause();
    let dur = v.duration;
    if (!isFinite(dur) || dur <= 0) {       // manche Videos melden ihre Länge erst nach einem Sprung ans Ende
      try { const p = wait(['durationchange', 'seeked'], 5000, 'x'); v.currentTime = 1e7; await p; } catch (e) {}
      dur = v.duration;
      if (!isFinite(dur) || dur <= 0) dur = v.currentTime;
      if (!isFinite(dur) || dur <= 0) throw new Error('Videolänge unbekannt');
    }
    const vw = v.videoWidth, vh = v.videoHeight;
    if (!vw || !vh) throw new Error('Das Video hat kein Bild');
    const n = Math.max(2, Math.min(maxFrames, Math.round(dur * perSec)));
    const k = Math.min(1, maxSide / Math.max(vw, vh));
    const W = Math.round(vw * k), H = Math.round(vh * k);
    const c = E.canvas(W, H), x = E.ctx2d(c), out = [];
    let got = 0;
    const grab = async () => {
      x.drawImage(v, 0, 0, W, H);
      if (onFrame) await onFrame(c, v.currentTime);
      else out.push({ blob: await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.9)), w: W, h: H });
      got++;
      if (onProgress) onProgress(got / n);
    };
    const times = Array.from({ length: n }, (_, i) => Math.min(dur - 0.001, (i + 0.5) * dur / n));
    // 1. Weg: gezielt zu jedem Zeitpunkt springen
    let seekOk = true;
    for (let i = 0; i < n; i++) {
      if (cancelled()) throw new Error('abort');
      const t = times[i];
      if (Math.abs(v.currentTime - t) > 0.0005) {
        try { const p = wait('seeked', i === 0 ? 10000 : 6000, 'seek'); v.currentTime = t; await p; }
        catch (e) { if (e.message !== 'seek') throw e; seekOk = false; break; }
      }
      await presented(250);
      await grab();
    }
    // 2. Weg (falls Springen hängt, z. B. bei manchen iPhone-Videos): Video abspielen und unterwegs Bilder greifen
    if (!seekOk) {
      if (onStatus) onStatus('Video wird abgespielt und dabei zerlegt …');
      try { v.currentTime = 0; } catch (e) {}
      out.length = 0; got = 0; if (onRestart) onRestart();
      await new Promise((res, rej) => {
        let idx = 0, busy = false, stop = false;
        const fin = (err) => { if (stop) return; stop = true; clearInterval(iv); v.pause(); err ? rej(err) : res(); };
        const tick = async () => {
          if (stop || busy) return;
          if (cancelled()) return fin(new Error('abort'));
          busy = true;
          try {
            const now = v.currentTime;
            if (idx < n && now >= times[idx] - 0.5 / perSec) {
              while (idx < n && times[idx] <= now + 0.5 / perSec) idx++;
              await grab();
            }
            if (idx >= n || v.ended) fin();
          } catch (e) { fin(e); }
          busy = false;
          if (!stop && v.requestVideoFrameCallback) v.requestVideoFrameCallback(tick);
        };
        const iv = setInterval(() => { if (!v.requestVideoFrameCallback) tick(); }, 15);
        v.addEventListener('ended', () => setTimeout(() => fin(), 50), { once: true });
        v.addEventListener('error', () => fin(new Error(videoError(v))), { once: true });
        if (v.requestVideoFrameCallback) v.requestVideoFrameCallback(tick);
        const p = v.play(); if (p && p.catch) p.catch((e) => fin(new Error('Abspielen nicht möglich: ' + e.message)));
      });
      if (got < 2) throw new Error('Aus dem Video konnten keine Bilder gelesen werden');
    }
    E.free(c);
    return { frames: out, duration: dur, width: W, height: H };
  } finally {
    try { v.pause(); } catch (e) {}
    v.removeAttribute('src'); v.load(); v.remove(); URL.revokeObjectURL(url);
  }
}
function videoError(v) {
  const c = v.error && v.error.code;
  return c === 4 ? 'Dieses Videoformat wird vom Browser nicht unterstützt' : c === 3 ? 'Das Video ist beschädigt oder kann nicht dekodiert werden'
    : c === 2 ? 'Lesefehler' : 'Video nicht lesbar';
}
