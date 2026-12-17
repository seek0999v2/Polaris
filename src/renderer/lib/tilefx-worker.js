// Shop tile backgrounds, drawn off the page's thread with WebGL2, in two kinds of picture:
//  - each tile's base: its gradient and the parts of its look that don't move, drawn once into the tile's own canvas
//  - the moving layers (rays, specks, stars, snow, embers...): drawn once per look and colour as small textures and
//    handed back as images, shared by every tile that uses them. The page only turns, slides and fades those images,
//    which the graphics card's compositor does on its own: no drawing here or on the page while they move.
// (Redrawing the canvases every frame instead made the page run a full style/layout/paint per frame: 220-390 ms/s.)
'use strict';

const VS = `#version 300 es
void main() { vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`;

const LIB = `
#define PI 3.14159265
float h11(float p) { p = fract(p * .1031); p *= p + 33.33; p *= p + p; return fract(p); }
float h21(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
vec2 h22(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973)); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.xx + p3.yz) * p3.zy); }
// value noise whose lattice wraps every N cells, so a texture of N cells tiles without a seam
float noiseT(vec2 p, vec2 N) { vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3. - 2. * f);
  return mix(mix(h21(mod(i, N)), h21(mod(i + vec2(1, 0), N)), u.x), mix(h21(mod(i + vec2(0, 1), N)), h21(mod(i + vec2(1, 1), N)), u.x), u.y); }
float fbmT(vec2 p, vec2 N) { float v = 0., a = .5; for (int i = 0; i < 4; i++) { v += a * noiseT(p, N); p *= 2.; N *= 2.; a *= .5; } return v; }
mat2 rot(float a) { float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }
vec3 screen(vec3 a, vec3 b) { return 1. - (1. - a) * (1. - b); }
// one soft dot in some cells of a grid that wraps every N cells
float dotsT(vec2 p, float cell, vec2 N, float rad, float density, float seed) {
  vec2 g = p / cell; vec2 id = mod(floor(g), N), f = fract(g) - .5;
  float lit = step(1. - density, h21(id + seed));
  vec2 j = (h22(id + seed * 1.7) - .5) * .6;
  float r = rad * (.55 + .9 * h21(id + seed + 4.2));
  return lit * smoothstep(r, r * .25, length(f - j) * cell);
}
float glint(vec2 d, float s) { d = abs(d); return exp(-d.x * d.y * 40. / (s * s)) * exp(-(d.x + d.y) / (s * 1.8)) + exp(-dot(d, d) / (s * s * .08)); }
`;

// The base of one tile: its own (Epic's) gradient plus whatever of its look stays still.
const FS_BASE = `#version 300 es
precision highp float;
uniform vec2 R; uniform vec2 O; uniform int FX; uniform vec3 C1; uniform vec3 C2; uniform vec3 C3; uniform float SEED; uniform float TIER;
out vec4 outc;
${LIB}
void main() {
  vec2 px = gl_FragCoord.xy - O;
  vec2 uv = vec2(px.x / R.x, 1. - px.y / R.y);
  vec2 p = vec2(px.x, R.y - px.y) / (R.y / 240.);   // tile pixels at the scale of a 240px-tall tile
  float asp = R.x / R.y;
  vec2 q = (uv - vec2(.5, .38)) * vec2(asp, 1.);
  float r = length(q), ang = atan(q.y, q.x);
  float gd = length((uv - vec2(.5, .22)) / vec2(1.2, .95));
  vec3 col = mix(mix(C1, C2, smoothstep(0., .62, gd)), C3, smoothstep(.62, 1., gd));
  float lum = dot(C1, vec3(.299, .587, .114)), lt = smoothstep(.42, .75, lum);
  vec3 ink = mix(screen(C1, vec3(.42)), C1 * vec3(.5, .56, .62), lt);
  float soft = 1. - lt * .55, tier = clamp(TIER, 1., 5.);
  vec2 W = vec2(64.);                                 // noise period for the still parts (they never move)

  if (FX == 1) col = mix(col, ink, exp(-r * r * 8.) * (.12 + tier * .03) * soft);
  else if (FX == 2) col = mix(col, ink, exp(-r * r * 9.) * .14 * soft);
  else if (FX == 3) {
    float lines = smoothstep(.9, 1., fract(ang / (2. * PI) * 30. + noiseT(vec2(ang * 9., 3.), W) * .6));
    col = mix(col, mix(vec3(1.), C1 * .45, lt), lines * smoothstep(.32, .9, r) * smoothstep(1.4, .8, r) * .12);
  } else if (FX == 4) col = mix(col, ink, exp(-r * r * 6.) * .12 * soft);
  else if (FX == 5) { col *= mix(.5, .8, lt); col = mix(col, screen(C1, vec3(.3)), pow(fbmT(p / 70., W), 2.2) * .5); }
  else if (FX == 6) { vec2 f = fract(p / 12.); col = mix(col, ink, (1. - step(.06, f.x) * step(.06, f.y)) * .04); }
  else if (FX == 7) {
    float edge = min(min(uv.x * asp, (1. - uv.x) * asp), min(uv.y, 1. - uv.y));
    col = mix(col, mix(vec3(.88, .96, 1.), C1 * .62, lt), smoothstep(.2, 0., edge + (fbmT(p / 18., W) - .5) * .14) * .5);
  } else if (FX == 8) {
    float below = smoothstep(.655, .665, uv.y);
    float caus = pow(abs(sin(fbmT(p / 26., W) * 9.)), 6.);
    col = mix(col, mix(ink, C1 * 1.1, .4) + caus * .12 * soft, below * .5);
  } else if (FX == 9) col = mix(col, vec3(.85, .3, .04), smoothstep(.45, 1., uv.y) * .38);
  else if (FX == 10) { col *= .72; col = mix(col, ink, exp(-r * r * 10.) * .16 * soft); }
  else if (FX == 11) col = mix(col, mix(vec3(1., .8, .4), vec3(.74, .5, .1), lt), exp(-r * r * 5.) * .14 * soft);
  else col = mix(col, ink, exp(-r * r * 7.) * .12);

  col *= 1. - smoothstep(.55, 1.25, length((uv - vec2(.5, .45)) * vec2(1., 1.1))) * .24;
  col += (h21(gl_FragCoord.xy) - .5) / 255.;          // no banding in the dark gradients
  outc = vec4(clamp(col, 0., 1.), 1.);
}`;

// The moving textures. Each is drawn in one colour (COL) with its shape in the alpha, so one picture serves every tile
// that wants that colour. Drifting ones tile seamlessly (their size is a whole number of cells), turning ones are
// square and centred. Output is premultiplied for the canvas.
const FS_TEX = `#version 300 es
precision highp float;
uniform vec2 R; uniform int K; uniform vec3 COL; uniform float SEED;
out vec4 outc;
${LIB}
void main() {
  vec2 p = vec2(gl_FragCoord.x, R.y - gl_FragCoord.y);
  vec2 uv = p / R;
  vec2 q = (uv - .5) * 2.;                             // square textures: -1..1, 1 at the middle of an edge
  float r = length(q), ang = atan(q.y, q.x);
  float a = 0.; vec3 c = COL;
  if (K == 1) a = pow(.5 + .5 * sin(ang * 12.), 5.) * smoothstep(1., .08, r) * smoothstep(0., .12, r);           // rays
  else if (K == 2) a = pow(.5 + .5 * sin(ang * 7. + 1.3), 3.) * smoothstep(1., .08, r) * smoothstep(0., .12, r) * .7;
  else if (K == 3) a = dotsT(p, 32., R / 32., 6.5, .34, SEED) * .8 + dotsT(p + 16., 32., R / 32., 3.5, .3, SEED + 9.) * .9; // specks
  else if (K == 4) a = exp(-pow((r - .78) * 13., 2.));                                                            // halo ring
  else if (K == 5) a = exp(-r * r * 3.2) * smoothstep(1., .6, r);                                                  // soft glow
  else if (K == 6) {                                                                                               // glints
    vec2 g = mod(floor(p / 32.), R / 32.), gp = (h22(g + SEED) - .5) * 18.;
    a = clamp(glint(p - (floor(p / 32.) + .5) * 32. - gp, 2.4 + h21(g + 4.) * 1.8) * step(.55, h21(g + SEED + 2.)), 0., 1.);
  } else if (K == 7) a = exp(-pow((r - .9) * 30., 2.)) + exp(-pow((r - .9) * 9., 2.)) * .35;                         // a thin ring (Icon)
  else if (K == 8) {                                                                                               // equalizer bars
    float bx = floor(p.x / 9.), lvl = .3 + .7 * h11(bx + SEED * 13.);
    float hgt = lvl * (R.y - 6.) + 6.;
    a = step(fract(p.x / 9.), .72) * step(R.y - p.y, hgt) * step(.35, fract((R.y - p.y) / 5.)) * smoothstep(0., 20., R.y - p.y + 14.);
  } else if (K == 9) { vec2 f = fract(p / 9.) - .5; a = smoothstep(.3, .22, length(f)); }                       // halftone
  else if (K == 10) {                                                                                              // streaks
    float lane = floor(p.y / 16.), x = mod(p.x + h11(lane + SEED) * R.x, R.x);
    float on = step(.45, h11(lane * 7.3 + SEED)), len = 90. + 80. * h11(lane * 2.1);
    float tail = smoothstep(0., len, x) * step(x, len);
    a = on * tail * tail * exp(-pow((fract(p.y / 16.) - .5) * 9., 2.));
  } else if (K == 11) {                                                                                            // stars
    a = dotsT(p, 24., R / 24., 1.6, .34, SEED) + dotsT(p + 12., 40., R / 40., 2.4, .22, SEED + 5.) * .9;
    vec2 g = mod(floor(p / 60.), R / 60.); a += clamp(glint(p - (floor(p / 60.) + .5) * 60. - (h22(g + SEED) - .5) * 30., 2.) * step(.7, h21(g + SEED)), 0., 1.) * .8;
  } else if (K == 12) {                                                                                            // lit pixels
    vec2 cc = floor(p / 12.), f = fract(p / 12.);
    a = step(.91, h21(mod(cc, R / 12.) + SEED)) * smoothstep(.06, .2, f.x) * smoothstep(.94, .8, f.x) * smoothstep(.06, .2, f.y) * smoothstep(.94, .8, f.y);
  } else if (K == 13) a = dotsT(p, 32., R / 32., 3.6, .5, SEED);                                                    // snow
  else if (K == 14) {                                                                                              // liquid surface
    float y = R.y * .45 + 4. * sin(uv.x * PI * 4.) + 2.5 * sin(uv.x * PI * 10. + 2.);
    a = exp(-pow((p.y - y) / 1.6, 2.)) + smoothstep(y, y + 2., p.y) * smoothstep(R.y, y, p.y) * .25;
  } else if (K == 15) { float b = dotsT(p, 34., R / 34., 5.5, .32, SEED), i = dotsT(p, 34., R / 34., 4., .32, SEED); a = clamp(b - i * .85, 0., 1.); } // bubbles
  else if (K == 16) {                                                                                              // molten flow
    vec2 cs = R / vec2(11., 3.); float n = fbmT(p / cs, vec2(11., 3.));   // 11 cells across: wraps left to right
    float heat = smoothstep(.15, 1., uv.y);
    a = (smoothstep(.04, 0., abs(n - .52)) * .95 + smoothstep(.5, .8, n) * .35) * heat;
    c = mix(vec3(1., .5, .12), vec3(1., .85, .4), smoothstep(.04, 0., abs(n - .52)));
  } else if (K == 17) a = dotsT(p, 32., R / 32., 2.8, .3, SEED);                                                    // embers
  else if (K == 18) {                                                                                              // smoke swirl
    vec2 w = rot(r * 1.6) * q * 2.2;
    float n = fbmT(w + 10. + fbmT(w * 1.3 + 4., vec2(64.)) * 1.6, vec2(64.));
    a = pow(n, 2.2) * 1.3 * smoothstep(1., .35, r);
  } else if (K == 19) {                                                                                            // iridescent ring
    c = .55 + .45 * cos(ang * 2. + vec3(0., 2.1, 4.2));
    a = exp(-pow((r - .72) * 12., 2.)) * .8;
  }
  a = clamp(a, 0., 1.);
  outc = vec4(c * a, a);
}`;

let gl = null, engine = null, prog = null, U = {}, paused = false, running = false;
let tgl = null, tcan = null, tprog = null, TU = {};
const tiles = new Map(); // id -> { canvas, ctx, fx, c, tier, seed, w, h, drawn }
const texQueue = [];
const DPR_CAP = 1.25;
const FXID = { plain: 0, rays: 1, icon: 2, marvel: 3, dc: 4, stars: 5, gaming: 6, frozen: 7, slurp: 8, lava: 9, dark: 10, gold: 11 };

function compile(g, fs) {
  const sh = (type, src) => { const s = g.createShader(type); g.shaderSource(s, src); g.compileShader(s); if (!g.getShaderParameter(s, g.COMPILE_STATUS)) throw new Error(g.getShaderInfoLog(s)); return s; };
  const pr = g.createProgram();
  g.attachShader(pr, sh(g.VERTEX_SHADER, VS)); g.attachShader(pr, sh(g.FRAGMENT_SHADER, fs)); g.linkProgram(pr);
  if (!g.getProgramParameter(pr, g.LINK_STATUS)) throw new Error(g.getProgramInfoLog(pr));
  g.useProgram(pr); g.bindVertexArray(g.createVertexArray());
  return pr;
}
function setup() {
  if (!engine) {
    engine = new OffscreenCanvas(512, 512);
    // the graphics card can drop a context (a game starting, sleep, a driver update): wait, build again, redraw
    engine.addEventListener('webglcontextlost', (e) => { e.preventDefault(); prog = null; });
    engine.addEventListener('webglcontextrestored', () => { try { build(); for (const tl of tiles.values()) tl.drawn = false; kick(); } catch (err) { postMessage({ failed: String(err.message || err) }); } });
    tcan = new OffscreenCanvas(256, 256);
    tcan.addEventListener('webglcontextlost', (e) => { e.preventDefault(); tprog = null; });
    tcan.addEventListener('webglcontextrestored', () => { try { buildTex(); kick(); } catch { /* the textures already made stay */ } });
  }
  gl = engine.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, preserveDrawingBuffer: false, powerPreference: 'low-power' });
  tgl = tcan.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, preserveDrawingBuffer: true, powerPreference: 'low-power' });
  if (!gl || !tgl) return false;
  build(); buildTex();
  return true;
}
function build() {
  prog = compile(gl, FS_BASE);
  for (const n of ['R', 'O', 'FX', 'C1', 'C2', 'C3', 'SEED', 'TIER']) U[n] = gl.getUniformLocation(prog, n);
}
function buildTex() {
  tprog = compile(tgl, FS_TEX);
  for (const n of ['R', 'K', 'COL', 'SEED']) TU[n] = tgl.getUniformLocation(tprog, n);
}

const raf = self.requestAnimationFrame ? (f) => self.requestAnimationFrame(f) : (f) => setTimeout(() => f(performance.now()), 16);
function kick() { if (!running) { running = true; raf(loop); } }
// draws only what is new: bases that haven't been drawn, and textures asked for. Then it sleeps until asked again.
async function loop() {
  const fresh = [...tiles.values()].filter((x) => !x.drawn && x.w > 0);
  if (fresh.length) draw(fresh);
  let made = 0;
  while (texQueue.length && made < 6 && tprog && !tgl.isContextLost()) { await makeTex(texQueue.shift()); made++; }
  if (texQueue.length || [...tiles.values()].some((x) => !x.drawn && x.w > 0)) raf(loop); else running = false;
}

// pack the new bases in rows on the engine canvas, draw each in its patch, then copy each patch to its tile
function draw(list) {
  if (!prog || gl.isContextLost()) return; // drawn again once the context is back
  let x = 0, y = 0, rowH = 0, W = 0; const MAXW = 4096;
  const place = [];
  for (const tl of list) {
    if (x + tl.w > MAXW) { x = 0; y += rowH; rowH = 0; }
    if (y + tl.h > 4096) break; // the rest next frame
    place.push([tl, x, y]); x += tl.w; rowH = Math.max(rowH, tl.h); W = Math.max(W, x);
  }
  const H = y + rowH;
  if (engine.width < W || engine.height < H) { engine.width = Math.max(engine.width, Math.ceil(W / 256) * 256); engine.height = Math.min(4096, Math.max(engine.height, Math.ceil(H / 256) * 256)); }
  for (const [tl, px, py] of place) {
    const gy = engine.height - py - tl.h; // GL's origin is bottom-left
    gl.viewport(px, gy, tl.w, tl.h);
    gl.uniform2f(U.R, tl.w, tl.h); gl.uniform2f(U.O, px, gy);
    gl.uniform1i(U.FX, tl.fx); gl.uniform3fv(U.C1, tl.c[0]); gl.uniform3fv(U.C2, tl.c[1]); gl.uniform3fv(U.C3, tl.c[2]);
    gl.uniform1f(U.SEED, tl.seed); gl.uniform1f(U.TIER, tl.tier);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  const ready = [];
  for (const [tl, px, py] of place) { tl.ctx.drawImage(engine, px, py, tl.w, tl.h, 0, 0, tl.w, tl.h); tl.drawn = true; ready.push(tl.id); }
  if (ready.length) postMessage({ ready });
}

// one texture: drawn, turned into a PNG data URL (the website allows data: images, not blob:), sent back by its key
async function makeTex(t) {
  try {
    tcan.width = t.w; tcan.height = t.h;
    tgl.viewport(0, 0, t.w, t.h); tgl.clearColor(0, 0, 0, 0); tgl.clear(tgl.COLOR_BUFFER_BIT);
    tgl.uniform2f(TU.R, t.w, t.h); tgl.uniform1i(TU.K, t.k); tgl.uniform3fv(TU.COL, t.col); tgl.uniform1f(TU.SEED, t.seed || 0);
    tgl.drawArrays(tgl.TRIANGLES, 0, 3);
    const blob = await tcan.convertToBlob({ type: 'image/png' });
    postMessage({ tex: t.key, url: new FileReaderSync().readAsDataURL(blob) });
  } catch (err) { postMessage({ tex: t.key, url: null, err: String(err.message || err) }); }
}

function size(tl, cssW, cssH, dpr) {
  const s = Math.min(dpr || 1, DPR_CAP);
  tl.w = Math.max(1, Math.round(cssW * s)); tl.h = Math.max(1, Math.round(cssH * s));
  if (tl.canvas.width !== tl.w || tl.canvas.height !== tl.h) { tl.canvas.width = tl.w; tl.canvas.height = tl.h; tl.drawn = false; }
}

onmessage = (e) => {
  const m = e.data;
  if (m.init) {
    try { if (!setup()) { postMessage({ failed: 'no webgl2' }); return; } } catch (err) { postMessage({ failed: String(err.message || err) }); return; }
    postMessage({ ok: true }); return;
  }
  if (!gl) return;
  for (const op of m.ops || []) {
    if (op.add) {
      const ctx = op.canvas.getContext('2d', { alpha: false });
      op.canvas.addEventListener?.('contextrestored', () => { const tl = tiles.get(op.id); if (tl) { tl.drawn = false; kick(); } });
      const tl = { id: op.id, canvas: op.canvas, ctx, fx: FXID[op.fx] ?? 0, tier: op.tier || 0, seed: op.seed, c: op.c, drawn: false, w: 0, h: 0 };
      tiles.set(op.id, tl); size(tl, op.w, op.h, op.dpr);
    } else if (op.drop) tiles.delete(op.id);
    else if (op.size) { const tl = tiles.get(op.id); if (tl) size(tl, op.w, op.h, op.dpr); }
    else if (op.tex) texQueue.push(op.tex);
    else if (op.pause != null) paused = op.pause;
    else if (op.lose) { const x = gl.getExtension('WEBGL_lose_context'); if (x) { x.loseContext(); setTimeout(() => x.restoreContext(), 600); } }
    else if (op.redraw) { const tl = tiles.get(op.id); if (tl) tl.drawn = false; }
  }
  kick();
};
