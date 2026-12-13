// The Wrapped card: one 1080x1920 image (9:16, the story size every app shows whole), drawn on a canvas so what you
// see is exactly the file you save or copy, in the app and on the website alike. Same look as the story slides.
const W = 1080, H = 1920;
const INK = '#120d2b', SNOW = '#f7f5ff', GOLD = '#ffd23f', BLUE = '#2f55ff', CORAL = '#ff5a47', LIME = '#c4f23a', PINK = '#ff7ac0';

const images = new Map();
export function loadImage(src) {
  if (!src) return Promise.resolve(null);
  if (!images.has(src)) images.set(src, new Promise((res) => { const i = new Image(); i.crossOrigin = 'anonymous'; i.onload = () => res(i); i.onerror = () => res(null); i.src = src; }));
  return images.get(src);
}
const fmt = (n) => Math.round(n || 0).toLocaleString('en-US');
function rr(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.roundRect(x, y, w, h, r); }
function fit(ctx, text, max, size, family) { let s = size; ctx.font = `${s}px ${family}`; while (ctx.measureText(text).width > max && s > 12) { s -= 2; ctx.font = `${s}px ${family}`; } return s; }
// an image drawn to a height, anchored at its bottom centre, with the flat offset shadow the slides use
function cutout(ctx, img, cx, bottom, h, maxW) {
  let dh = h, dw = img.width * (h / img.height);
  if (maxW && dw > maxW) { dw = maxW; dh = img.height * (maxW / img.width); }
  const x = cx - dw / 2, y = bottom - dh;
  ctx.save(); ctx.filter = 'brightness(0)'; ctx.globalAlpha = 0.28; ctx.drawImage(img, x + 16, y + 16, dw, dh); ctx.restore();
  ctx.drawImage(img, x, y, dw, dh);
}
// an image cropped to fill a box, like CSS object-fit: cover
function coverImg(ctx, img, x, y, w, h) { const r = Math.max(w / img.width, h / img.height), sw = w / r, sh = h / r; ctx.drawImage(img, (img.width - sw) / 2, (img.height - sh) / 2, sw, sh, x, y, w, h); }
// a ribbon band with its two seams
function ribbon(ctx, x, y, w, h, color, vertical) {
  ctx.fillStyle = color; ctx.fillRect(x, y, w, h);
  ctx.fillStyle = 'rgba(0,0,0,.14)';
  if (vertical) { ctx.fillRect(x + w * 0.14, y, w * 0.04, h); ctx.fillRect(x + w * 0.82, y, w * 0.04, h); }
  else { ctx.fillRect(x, y + h * 0.14, w, h * 0.04); ctx.fillRect(x, y + h * 0.82, w, h * 0.04); }
}

// text with a hard drop shadow under it (no blur), the way Fortnite sets its own type
function shadowText(ctx, text, x, y, font, color, shadow, dy) {
  ctx.font = font; ctx.fillStyle = shadow; ctx.fillText(text, x, y + dy); ctx.fillStyle = color; ctx.fillText(text, x, y);
}
// the gift bow, from the same drawing the story uses, centred on (cx, cy) and w wide
const BOW = { a: ['M100 72C78 30 26 6 14 30 2 54 40 84 100 72z', 'M100 72c22-42 74-66 86-42 12 24-26 54-86 42z', 'M92 76l-28 62 24-9 10 17 6-66zM108 76l28 62-24-9-10 17-6-66z'], b: ['M100 72C80 46 42 32 34 46c-8 14 24 30 66 26zM100 72c20-26 58-40 66-26 8 14-24 30-66 26z'] };
function bow(ctx, cx, cy, w) {
  const k = w / 200; ctx.save(); ctx.translate(cx - 100 * k, cy - 72 * k); ctx.scale(k, k);
  ctx.save(); ctx.translate(0, 9); ctx.fillStyle = 'rgba(10,6,30,.5)'; for (const d of BOW.a) ctx.fill(new Path2D(d)); ctx.restore();
  ctx.fillStyle = GOLD; for (const d of BOW.a) ctx.fill(new Path2D(d));
  ctx.fillStyle = '#e0a91d'; for (const d of BOW.b) ctx.fill(new Path2D(d));
  rr(ctx, 85, 57, 30, 30, 10); ctx.fill();
  ctx.restore();
}
// printed grain over the whole card
let noise = null;
function grain(ctx) {
  if (!noise) {
    noise = document.createElement('canvas'); noise.width = noise.height = 256;
    const n = noise.getContext('2d'), d = n.createImageData(256, 256);
    for (let i = 0; i < d.data.length; i += 4) { const v = Math.random() * 255; d.data[i] = d.data[i + 1] = d.data[i + 2] = v; d.data[i + 3] = 34; }
    n.putImageData(d, 0, 0);
  }
  ctx.save(); ctx.globalCompositeOperation = 'overlay'; ctx.fillStyle = ctx.createPattern(noise, 'repeat'); ctx.fillRect(0, 0, W, H); ctx.restore();
}

// the six-armed flake that marks Wrapped everywhere in Polaris
export function flake(ctx, cx, cy, r, color, width) {
  ctx.save(); ctx.translate(cx, cy); ctx.strokeStyle = color; ctx.lineWidth = width; ctx.lineCap = 'round';
  for (let i = 0; i < 6; i++) {
    ctx.rotate(Math.PI / 3);
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, -r);
    ctx.moveTo(0, -r * 0.55); ctx.lineTo(-r * 0.24, -r * 0.78); ctx.moveTo(0, -r * 0.55); ctx.lineTo(r * 0.24, -r * 0.78);
    ctx.stroke();
  }
  ctx.restore();
}

// w: the year from wrapped-lib.wrap (+ modes); name: the player; hero: { img } favourite outfit; seasonImg(n): pass outfit
export async function drawCard(canvas, w, { name, hero, seasonImg }) {
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d');
  await Promise.all(['fn-title', 'fn', 'fn-normal'].map((f) => document.fonts.load(`40px ${f}`).catch(() => {})));
  const ranked = w.seasons.slice().sort((a, b) => (b.level || 0) - (a.level || 0) || (b.wins || 0) - (a.wins || 0));
  const top = ranked[0];
  const has = w.hasStats && !w.partial;
  const [heroImg, topImg] = await Promise.all([loadImage(hero?.img), loadImage(top && seasonImg(top.n))]);

  // background: deep ink with a purple glow low right, the storm's rings, and printed grain on top at the end
  const bg = ctx.createRadialGradient(860, 1500, 80, 860, 1500, 1500); bg.addColorStop(0, '#2a1c63'); bg.addColorStop(0.6, INK);
  ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = 'rgba(255,210,63,.07)'; ctx.lineWidth = 9;
  for (let r = 70; r < 1500; r += 82) { ctx.beginPath(); ctx.arc(888, 743, r, 0, Math.PI * 2); ctx.stroke(); }
  // the gift: a vertical and a horizontal ribbon crossing behind the outfit, with a bow on the knot
  ribbon(ctx, 820, 0, 136, 1010, GOLD, true);
  ribbon(ctx, 0, 700, W, 86, GOLD, false);
  if (heroImg) cutout(ctx, heroImg, 760, 1010, 720, 560);
  bow(ctx, 888, 743, 300);

  const X = 72;
  // name pill, tilted, with a gold hard shadow
  const label = name || 'Your year';
  ctx.save(); ctx.translate(X, 84); ctx.rotate(-0.05);
  ctx.font = '40px fn'; const pw = Math.min(560, ctx.measureText(label).width + 60);
  rr(ctx, 10, 10, pw, 72, 36); ctx.fillStyle = GOLD; ctx.fill();
  rr(ctx, 0, 0, pw, 72, 36); ctx.fillStyle = SNOW; ctx.fill();
  ctx.fillStyle = INK; fit(ctx, label, pw - 60, 40, 'fn'); ctx.textBaseline = 'middle'; ctx.fillText(label, 30, 38); ctx.textBaseline = 'alphabetic';
  ctx.restore();
  shadowText(ctx, 'FORTNITE', X, 270, '78px fn-title', SNOW, 'rgba(0,0,0,.45)', 8);
  shadowText(ctx, 'WRAPPED', X, 352, '78px fn-title', SNOW, 'rgba(0,0,0,.45)', 8);
  // the year: two outlined echoes stepping up behind it, then a hard shadow
  ctx.font = '250px fn-title'; ctx.lineWidth = 4; ctx.strokeStyle = GOLD;
  ctx.globalAlpha = 0.18; ctx.strokeText(String(w.year), X + 36, 600 - 60);
  ctx.globalAlpha = 0.38; ctx.strokeText(String(w.year), X + 18, 600 - 30); ctx.globalAlpha = 1;
  shadowText(ctx, String(w.year), X - 6, 600, '250px fn-title', GOLD, 'rgba(10,6,30,.85)', 16);
  flake(ctx, W - 112, 124, 38, SNOW, 7);

  // four colour blocks, each with an ink border and a hard shadow
  const blocks = has
    ? [[fmt(w.total.minutes / 60), 'hours played', BLUE, SNOW, 'rgba(10,20,90,.55)'], [fmt(w.total.wins), w.total.wins === 1 ? 'Victory Royale' : 'Victory Royales', GOLD, INK, 'rgba(150,90,0,.35)'], [fmt(w.total.kills), 'eliminations', CORAL, SNOW, 'rgba(90,10,0,.45)'], [fmt(w.total.matches), 'matches', LIME, INK, 'rgba(60,100,0,.35)']]
    : [[fmt(w.levels), 'season levels', BLUE, SNOW, 'rgba(10,20,90,.55)'], [String(w.seasons.length), w.seasons.length === 1 ? 'season played' : 'seasons played', GOLD, INK, 'rgba(150,90,0,.35)'], [fmt(w.locker.added), 'items added', CORAL, SNOW, 'rgba(90,10,0,.45)'], [String(w.passes), w.passes === 1 ? 'Battle Pass' : 'Battle Passes', LIME, INK, 'rgba(60,100,0,.35)']];
  const bw = (W - X * 2 - 30) / 2, bh = 262;
  blocks.forEach(([v, k, bg2, fg, sh], i) => {
    const bx = X + (i % 2) * (bw + 30), by = 1056 + Math.floor(i / 2) * (bh + 30);
    rr(ctx, bx + 14, by + 14, bw, bh, 36); ctx.fillStyle = '#07051a'; ctx.fill();
    rr(ctx, bx, by, bw, bh, 36); ctx.fillStyle = bg2; ctx.fill(); ctx.lineWidth = 6; ctx.strokeStyle = INK; ctx.stroke();
    const size = fit(ctx, v, bw - 72, 136, 'fn-title');
    shadowText(ctx, v, bx + 36, by + 162, size + 'px fn-title', fg, sh, 10);
    ctx.font = '40px fn'; ctx.fillStyle = fg; ctx.globalAlpha = 0.9; ctx.fillText(k, bx + 36, by + 224); ctx.globalAlpha = 1;
  });

  // top season and the mode played most
  const ry = 1650;
  if (top) {
    const tw = 260, th = 168;
    rr(ctx, X + 10, ry + 10, tw, th, 28); ctx.fillStyle = '#07051a'; ctx.fill();
    rr(ctx, X, ry, tw, th, 28); ctx.fillStyle = PINK; ctx.fill();
    if (topImg) { ctx.save(); rr(ctx, X, ry, tw, th, 28); ctx.clip(); coverImg(ctx, topImg, X, ry, tw, th); ctx.restore(); }
    rr(ctx, X, ry, tw, th, 28); ctx.lineWidth = 6; ctx.strokeStyle = INK; ctx.stroke();
    ctx.fillStyle = 'rgba(247,245,255,.62)'; ctx.font = '32px fn'; ctx.fillText('TOP SEASON', X + 292, ry + 46);
    const ts = fit(ctx, top.name || top.label, 330, 56, 'fn');
    shadowText(ctx, top.name || top.label, X + 292, ry + 108, ts + 'px fn', SNOW, 'rgba(0,0,0,.5)', 5);
    ctx.fillStyle = GOLD; ctx.font = '40px fn'; ctx.fillText(`Level ${fmt(top.level)}${top.wins != null ? ` · ${fmt(top.wins)} ${top.wins === 1 ? 'win' : 'wins'}` : ''}`, X + 292, ry + 160);
  }
  const lead = has ? (w.modes || []).find((m) => m.minutes >= 30) : null;
  if (lead) {
    ctx.textAlign = 'right';
    ctx.fillStyle = 'rgba(247,245,255,.62)'; ctx.font = '32px fn'; ctx.fillText('MOST PLAYED', W - X, ry + 46);
    const ms = fit(ctx, lead.mode, 300, 56, 'fn');
    shadowText(ctx, lead.mode, W - X, ry + 108, ms + 'px fn', SNOW, 'rgba(0,0,0,.5)', 5);
    ctx.fillStyle = GOLD; ctx.font = '40px fn'; ctx.fillText(`${fmt(lead.minutes / 60)} hours`, W - X, ry + 160);
    ctx.textAlign = 'left';
  }

  // footer
  ctx.fillStyle = 'rgba(247,245,255,.55)'; ctx.font = '30px fn-normal';
  ctx.fillText(w.partial ? `Most ${w.year} matches sit in Epic records that span New Year` : has ? (w.live ? `Epic’s match stats, as of ${new Date(w.built).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}` : 'From Epic’s match stats') : `Epic keeps no match records for ${w.year}`, X, H - 64);
  ctx.textAlign = 'right'; ctx.fillStyle = SNOW; ctx.font = '40px fn'; ctx.fillText('polaris.fm', W - X, H - 62); ctx.textAlign = 'left';
  grain(ctx);
  return canvas;
}

export const cardBlob = (canvas) => new Promise((res) => canvas.toBlob(res, 'image/png'));
