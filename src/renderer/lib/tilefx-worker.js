// Tile backgrounds, drawn off the page's thread. One WebGL2 context on an offscreen "engine" canvas draws every visible
// tile's background in one pass (each its own patch of the engine canvas), then copies each patch into that tile's own
// canvas. The page only says which tiles exist, which are on screen and their size; it does no drawing. 30 frames a
// second, only while something is on screen, and nothing at all when paused (window hidden, Fortnite running).
'use strict';

const VS = `#version 300 es
void main() { vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`;

// One shader, one look per kind. Everything is in tile pixels scaled to a 240px-tall tile (k), so a wide tile and a
// small one show the same sizes of things. Colours: c1 c2 c3 are the tile's own (Epic's) gradient.
const FS = `#version 300 es
precision highp float;
uniform vec2 R; uniform vec2 O; uniform float T; uniform int FX; uniform vec3 C1; uniform vec3 C2; uniform vec3 C3;
uniform float SEED; uniform float HOV; uniform float TIER;
out vec4 outc;
#define PI 3.14159265
float h11(float p) { p = fract(p * .1031); p *= p + 33.33; p *= p + p; return fract(p); }
float h21(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
vec2 h22(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973)); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.xx + p3.yz) * p3.zy); }
float noise(vec2 p) { vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3. - 2. * f);
  return mix(mix(h21(i), h21(i + vec2(1, 0)), u.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), u.x), u.y); }
float fbm(vec2 p) { float v = 0., a = .5; for (int i = 0; i < 4; i++) { v += a * noise(p); p = p * 2.03 + 17.1; a *= .5; } return v; }
mat2 rot(float a) { float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }
vec3 screen(vec3 a, vec3 b) { return 1. - (1. - a) * (1. - b); }

// particles in a grid of cells: one soft dot per lit cell; drift moves the grid, so they flow and never run out
float dots(vec2 p, float cell, vec2 drift, float rad, float density, float seed) {
  vec2 g = p / cell + drift; vec2 id = floor(g), f = fract(g) - .5;
  float lit = step(1. - density, h21(id + seed));
  vec2 j = (h22(id + seed * 1.7) - .5) * .7;
  float d = length(f - j) * cell;
  float r = rad * (.55 + .9 * h21(id + seed + 4.2));
  return lit * smoothstep(r, r * .25, d);
}
// a four-point glint (gold, frost): thin cross plus a soft core
float glint(vec2 d, float s) { d = abs(d); return exp(-d.x * d.y * 40. / (s * s)) * exp(-(d.x + d.y) / (s * 1.8)) + exp(-dot(d, d) / (s * s * .08)); }

void main() {
  vec2 px = gl_FragCoord.xy - O;                 // pixels in this tile, origin bottom-left
  vec2 uv = vec2(px.x / R.x, 1. - px.y / R.y);   // 0..1, top-left origin like CSS
  float k = R.y / 240.;                          // scale: a standard tile is 240 high
  vec2 p = vec2(px.x, R.y - px.y) / k;           // tile px at standard scale, y down
  float asp = R.x / R.y;
  vec2 fc = vec2(.5, .38);                       // where the item stands
  vec2 q = (uv - fc) * vec2(asp, 1.);            // around the item, square units
  float r = length(q), ang = atan(q.y, q.x);
  float t = T + SEED * 37.;
  float tier = clamp(TIER, 1., 5.);              // rarity: 1 uncommon .. 5 mythic (series default to epic)
  float amp = (.72 + tier * .1) * (1. + HOV * .45);

  // the tile's own gradient, as the shop draws it (ellipse 120% x 95% at 50% 22%; stops 0, 62, 100%)
  float gd = length((uv - vec2(.5, .22)) / vec2(1.2, .95));
  vec3 col = mix(mix(C1, C2, smoothstep(0., .62, gd)), C3, smoothstep(.62, 1., gd));
  // Light tiles (pale greens, ice blues) would wash out under added light: there every effect is drawn in a deeper
  // shade of the tile's own colour instead, so it reads as depth, not glare. "ink" is that accent colour.
  float lum = dot(C1, vec3(.299, .587, .114));
  float lt = smoothstep(.42, .75, lum);
  vec3 ink = mix(screen(C1, vec3(.42)), C1 * vec3(.5, .56, .62), lt);
  vec3 glow = mix(vec3(1.), C1 * .45, lt);       // white on dark tiles, deep tint on light ones
  float soft = 1. - lt * .55;                    // glows and big washes are gentler on light tiles

  if (FX == 1) {
    // rarity, in steps: uncommon a soft glow and faint rays; rare clearer rays and drifting light; epic adds a halo that
    // breathes; legendary turns gold with glints; mythic adds a slow iridescent shimmer around the item
    float gold = smoothstep(3.5, 4.2, tier);
    vec3 rayc = mix(glow, mix(vec3(1., .84, .5), vec3(.8, .53, .12), lt), gold);  // gold: pale on dark tiles, deep amber on light
    float a1 = pow(.5 + .5 * sin(ang * 12. + t * .2), 6. - tier * .5);
    float a2 = pow(.5 + .5 * sin(ang * 7. - t * .13 + 1.3), 3.);
    float fall = smoothstep(1.2, .06, r) * smoothstep(0., .1, r);
    col = mix(col, rayc, (a1 * .6 + a2 * .4) * fall * (.015 + tier * .048) * amp);
    col = mix(col, ink, exp(-r * r * 8.) * (.18 + .05 * sin(t * 1.1)) * soft * amp);
    float n = .14 + tier * .05;
    float b = dots(p + vec2(0., t * 9.), 46., vec2(0.), 7.5, n, SEED) * .45 + dots(p * 1.5 + vec2(0., t * 16.), 40., vec2(0.), 4.5, n, SEED + 9.) * .6;
    col = mix(col, rayc, b * smoothstep(1., .3, uv.y) * smoothstep(1.5, 2.5, tier + .6) * amp);
    float halo = exp(-pow((r - .42 - .02 * sin(t * 1.6)) * 18., 2.)) * (.45 + .3 * sin(t * 1.6));
    col = mix(col, rayc, halo * smoothstep(2.5, 3., tier) * .5 * amp);
    vec2 gc = floor(p / 26.); vec2 gp = (h22(gc + SEED) - .5) * 16.;
    float gt = pow(.5 + .5 * sin(t * (1.6 + h21(gc) * 1.8) + h21(gc + 1.) * 6.28), 16.);
    col = mix(col, rayc, clamp(glint(p - (gc + .5) * 26. - gp, 2.2) * gt * step(.62, h21(gc + 2.)), 0., 1.) * gold);
    vec3 iri = .55 + .45 * cos(ang * 2. + t * .5 + vec3(0., 2.1, 4.2));
    col = mix(col, mix(iri, C1 * .5, lt * .7), exp(-pow((r - .36) * 9., 2.)) * smoothstep(4.5, 5., tier) * .16 * amp);
  } else if (FX == 2) {
    // Icon Series: a beat. Rings sent out from the item on the pulse, and an equalizer along the bottom
    float beat = pow(.5 + .5 * cos(t * 7.85), 10.);
    float w = sin(r * 24. - t * 4.);
    col = mix(col, ink, smoothstep(.8, 1., w) * exp(-r * 2.6) * (.24 + beat * .22) * amp);
    col = mix(col, ink, exp(-r * r * 9.) * (.1 + beat * .14) * soft);
    float bw = 9., bx = floor(p.x / bw);
    float lvl = .25 + .75 * pow(noise(vec2(bx * .35, t * 2.6 + SEED)), 1.6) * (.6 + beat * .5);
    float hgt = lvl * 70. + 14.;
    float inbar = step(fract(p.x / bw), .72) * step(240. - p.y, hgt);
    float seg = step(.35, fract((240. - p.y) / 5.));
    col = mix(col, ink, inbar * seg * .32 * amp);
  } else if (FX == 3) {
    // Marvel: comic halftone that swells in a travelling wave, and action lines bursting out from the hero
    vec2 g = rot(.52) * p / 9.;
    vec2 cf = fract(g) - .5;
    float wave = .5 + .5 * sin((uv.x * 1.4 - uv.y) * 5. - t * 2.2);
    float dotr = .46 * clamp(wave * .55 + uv.y * .6 - .15, 0., 1.);
    col = mix(col, ink, smoothstep(dotr, dotr - .08, length(cf)) * .42 * amp);
    float lines = smoothstep(.9, 1., fract(ang / (2. * PI) * 30. + noise(vec2(ang * 9., t * .5)) * .6));
    col = mix(col, glow, lines * smoothstep(.32, .9, r) * smoothstep(1.4, .8, r) * (.1 + .06 * sin(t * 3.)) * amp);
  } else if (FX == 4) {
    // DC: energy streaks racing across on a diagonal, and a flicker of lightning now and then
    vec2 d = rot(-.6) * p;
    float lane = floor(d.y / 13.);
    float sp = 160. + 260. * h11(lane + SEED);
    float x = fract((d.x + t * sp + h11(lane * 3.1) * 900.) / 520.) * 520.;
    float trail = smoothstep(0., 150., x) * step(x, 150.) * step(.45, h11(lane * 7.3 + SEED));
    float core = exp(-pow((fract(d.y / 13.) - .5) * 9., 2.));
    col = mix(col, mix(vec3(.7, .9, 1.), ink, lt), trail * trail * core * .5 * amp);
    float fl = step(.965, h11(floor(t * 9.) + SEED)) * (.5 + .5 * h11(floor(t * 31.)));
    col = mix(col, glow, fl * .1 * smoothstep(1.2, 0., r) * soft);
  } else if (FX == 5) {
    // Star Wars: a nebula in the tile's colour, three layers of stars drifting at different speeds, a shooting star
    float neb = fbm(p / 70. + vec2(t * .02, -t * .01));
    col *= mix(.5, .8, lt);
    col = mix(col, screen(C1, vec3(.3)), pow(neb, 2.2) * .5);
    for (int i = 0; i < 3; i++) {
      float fi = float(i), sz = 1.6 + fi * .9, cl = 22. + fi * 14.;
      float s = dots(p, cl, vec2(t * (.03 + fi * .05), t * (.06 + fi * .09)), sz, .34, SEED + fi * 5.);
      float tw = .55 + .45 * sin(t * (2. + fi) + h21(floor(p / cl) + fi) * 6.28);
      col = mix(col, vec3(.95, .97, 1.), s * tw * (.5 + fi * .25) * min(amp, 1.));
    }
    float ss = fract(t / 7.3), sx = mix(-.2, 1.4, ss);
    vec2 sd = uv - vec2(sx, .15 + .3 * h11(floor(t / 7.3) + SEED) + (sx - .5) * .35);
    sd = rot(-.33) * (sd * vec2(asp, 1.));
    col = mix(col, vec3(1.), clamp(exp(-abs(sd.y) * 400.) * smoothstep(-.18, 0., sd.x) * step(sd.x, 0.) * step(ss, .25), 0., 1.));
  } else if (FX == 6) {
    // Gaming Legends: pixels lighting up and fading out across a grid, a scanline running down
    float cs = 12.; vec2 c = floor(p / cs), f = fract(p / cs);
    float ph = h21(c + SEED) * 10.;
    float life = fract(t * .45 + ph);
    float lit = step(.84, h21(c + floor(t * .45 + ph) * 1.37)) * smoothstep(0., .1, life) * smoothstep(1., .45, life);
    float sq = step(.1, f.x) * step(f.x, .9) * step(.1, f.y) * step(f.y, .9);
    col = mix(col, ink, lit * sq * .34 * amp);
    col = mix(col, ink, (1. - step(.06, f.x) * step(.06, f.y)) * .07);
    col = mix(col, ink, exp(-pow((uv.y - fract(t * .23 + SEED)) * 22., 2.)) * .2 * soft);
    col *= .95 + .05 * step(.5, fract(p.y / 3.));
  } else if (FX == 7) {
    // Frozen: snow falling in three depths, swaying, frost creeping in from the edges, glints
    for (int i = 0; i < 3; i++) {
      float fi = float(i), sz = 1.4 + fi * 1.2, cl = 30. + fi * 16.;
      vec2 sp = p + vec2(sin(t * .7 + p.y / 40. + fi) * (4. + fi * 3.), -t * (16. + fi * 13.));
      float flake = dots(sp, cl, vec2(0.), sz, .5, SEED + fi * 3.);
      float shade = dots(sp + vec2(-.8, -1.), cl, vec2(0.), sz * 1.5, .5, SEED + fi * 3.);
      col = mix(col, col * .7, shade * lt * .5);                   // a shadow so flakes show on pale ice
      col = mix(col, vec3(1.), flake * (.55 + fi * .2));
    }
    float edge = min(min(uv.x * asp, (1. - uv.x) * asp), min(uv.y, 1. - uv.y));
    float frost = smoothstep(.2, 0., edge + (fbm(p / 18.) - .5) * .14);
    col = mix(col, mix(vec3(.88, .96, 1.), C1 * .62, lt), frost * .5);
    vec2 gc = floor(p / 34.); vec2 gp = (h22(gc + SEED) - .5) * 24.;
    float gt = pow(.5 + .5 * sin(t * 2.1 + h21(gc) * 6.28), 12.);
    col = mix(col, vec3(1.), clamp(glint(p - (gc + .5) * 34. - gp, 3.) * gt * step(.6, h21(gc + 2.)) * .8, 0., 1.));
  } else if (FX == 8) {
    // Slurp: liquid filling the bottom with a moving surface and light beneath, bubbles rising through it
    float surf = .66 + .025 * sin(uv.x * asp * 7. + t * 1.9) + .018 * sin(uv.x * asp * 13. - t * 1.3 + 2.);
    float below = smoothstep(surf - .004, surf + .004, uv.y);
    float caus = pow(abs(sin(fbm(p / 26. + vec2(t * .25, t * .1)) * 9.)), 6.);
    col = mix(col, mix(ink, C1 * 1.1, .4) + caus * .14 * soft, below * .5);
    col = mix(col, glow, exp(-pow((uv.y - surf) * R.y / 2.2, 2.)) * .45);
    vec2 bp = p + vec2(sin(p.y / 20. + t) * 3., t * 26.);
    float b = dots(bp, 34., vec2(0.), 5.5, .3, SEED) - dots(bp, 34., vec2(0.), 4., .3, SEED) * .85;
    col = mix(col, glow, clamp(b, 0., 1.) * .6 * (below * .8 + .2) * amp);
  } else if (FX == 9) {
    // Lava: molten flow at the bottom with glowing cracks, heat shimmer, embers rising
    vec2 lp = p / 46. + vec2(t * .05, -t * .16);
    float n = fbm(lp + fbm(lp * 1.3 + t * .05));
    float hot = smoothstep(.45, 1., uv.y) * (.6 + .4 * n);
    float crack = smoothstep(.04, 0., abs(n - .52)) * smoothstep(.45, .9, uv.y);
    col = mix(col, vec3(.85, .3, .04), hot * .4);
    col = mix(col, vec3(1., .72, .3), crack * .85 * amp);
    float e = dots(p + vec2(sin(p.y / 18. + t * 2.) * 4., t * 38.), 32., vec2(0.), 2.8, .3, SEED);
    col = mix(col, vec3(1., .75, .3), clamp(e * (.6 + .4 * sin(t * 13. + p.x)) * smoothstep(.1, .8, uv.y) * amp, 0., 1.));
  } else if (FX == 10) {
    // Dark and Shadow: a slow swirl of dark matter around the item, with a rim of light
    vec2 w = rot(t * .06 + r * 1.4) * (q * 3.);
    float n = fbm(w + fbm(w + t * .08) * 1.8);
    col = mix(col * .55, mix(col, ink, .5), pow(n, 1.6));
    col = mix(col, mix(vec3(.78, .55, 1.), ink, lt), smoothstep(.05, 0., abs(n - .55)) * .32 * amp);
    col = mix(col, ink, exp(-r * r * 10.) * .16 * soft);
    col = mix(col, vec3(.7, .5, 1.), step(.985, h11(floor(t * 6.) + floor(uv.y * 40.) + SEED)) * .2);
  } else if (FX == 11) {
    // Golden and Crew: glitter twinkling all over, a warm glow, a gold light sweeping across
    vec3 gcol = mix(vec3(1., .9, .6), vec3(.74, .5, .1), lt);
    vec2 gc = floor(p / 18.); vec2 gp = (h22(gc + SEED) - .5) * 12.;
    float gt = pow(.5 + .5 * sin(t * (1.8 + h21(gc) * 2.) + h21(gc + 1.) * 6.28), 14.);
    col = mix(col, gcol, clamp(glint(p - (gc + .5) * 18. - gp, 2.2 + h21(gc + 4.) * 1.8) * gt * step(.45, h21(gc + 2.)) * amp, 0., 1.));
    col = mix(col, gcol, exp(-r * r * 5.) * .14 * soft);
    float sw = uv.x + uv.y * .4 - fract(t / 5.) * 2.6 + .6;
    col = mix(col, gcol, exp(-sw * sw * 60.) * .2);
  } else {
    // common: two soft lights drifting around the item
    vec2 l1 = (uv - fc - vec2(.22 * sin(t * .3), .12 * cos(t * .23))) * vec2(asp, 1.);
    vec2 l2 = (uv - fc - vec2(.25 * cos(t * .21 + 2.), .15 * sin(t * .27))) * vec2(asp, 1.);
    col = mix(col, ink, (exp(-dot(l1, l1) * 9.) + exp(-dot(l2, l2) * 11.)) * .14);
  }

  // every tile: a light passing across now and then (each tile at its own moment), and a soft vignette
  float per = 9.;
  float pos = fract((T + SEED * per) / per) * 3.2 - 1.;
  float sx = uv.x * asp / max(asp, 1.) + uv.y * .35;
  col = mix(col, glow, exp(-pow((sx - pos) * 6., 2.)) * (.07 + HOV * .07) * soft);
  col *= 1. - smoothstep(.55, 1.25, length((uv - vec2(.5, .45)) * vec2(1., 1.1))) * .24;
  col += (h21(gl_FragCoord.xy + fract(T)) - .5) / 255.;   // no banding in the dark gradients
  outc = vec4(clamp(col, 0., 1.), 1.);
}`;


let gl = null, engine = null, prog = null, U = {}, paused = false, still = false, running = false, frame = 0, t0 = 0;
const tiles = new Map(); // id -> { canvas, ctx, fx, c, tier, seed, w, h, cssW, cssH, vis, hov, hv, drawn }
const DPR_CAP = 1.25;
const FXID = { plain: 0, rays: 1, icon: 2, marvel: 3, dc: 4, stars: 5, gaming: 6, frozen: 7, slurp: 8, lava: 9, dark: 10, gold: 11 };

function setup() {
  if (!engine) {
    engine = new OffscreenCanvas(512, 512);
    // the graphics card can drop the context (a game starting, sleep, a driver update): wait for it, then build again
    // and redraw every tile, instead of going blank until Polaris restarts
    engine.addEventListener('webglcontextlost', (e) => { e.preventDefault(); prog = null; });
    engine.addEventListener('webglcontextrestored', () => { try { build(); for (const tl of tiles.values()) tl.drawn = false; kick(); } catch (err) { postMessage({ failed: String(err.message || err) }); } });
  }
  gl = engine.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, preserveDrawingBuffer: false, powerPreference: 'low-power' });
  if (!gl) return false;
  build();
  t0 = performance.now();
  return true;
}
function build() {
  const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
  prog = gl.createProgram();
  gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
  gl.useProgram(prog);
  for (const n of ['R', 'O', 'T', 'FX', 'C1', 'C2', 'C3', 'SEED', 'HOV', 'TIER']) U[n] = gl.getUniformLocation(prog, n);
  gl.bindVertexArray(gl.createVertexArray());
}

const raf = self.requestAnimationFrame ? (f) => self.requestAnimationFrame(f) : (f) => setTimeout(() => f(performance.now()), 16);
function kick() { if (!running) { running = true; raf(loop); } }
function loop() {
  // only the tile under the pointer moves (and settles back after): every frame a tile's canvas changes, the browser
  // redraws the page on its main thread, so all tiles moving at once cost as much as the slowdown 0.5.0 fixed.
  // Every other tile shows its still frame, drawn once.
  const live = [...tiles.values()].filter((x) => x.vis && x.w > 0 && (x.hov || x.hv > .02));
  // anything to draw: tiles on screen, or a tile that hasn't had its first frame
  const fresh = [...tiles.values()].filter((x) => !x.drawn && x.w > 0);
  if ((paused || !live.length) && !fresh.length) { running = false; return; }
  frame++;
  // paused (window hidden, Fortnite running) or reduced motion: new tiles get one still frame, nothing moves
  if (paused || still) { draw(fresh); running = false; return; }
  if (frame % 2 === 0 || fresh.length) draw(frame % 2 === 0 ? [...new Set([...live, ...fresh])] : fresh); // 30 a second
  raf(loop);
}

// pack the tiles in rows on the engine canvas, draw each in its patch, then copy each patch to its tile
function draw(list) {
  if (!list.length || !prog || gl.isContextLost()) return; // drawn again once the context is back
  let x = 0, y = 0, rowH = 0, W = 0; const MAXW = 4096;
  const place = [];
  for (const tl of list) {
    if (x + tl.w > MAXW) { x = 0; y += rowH; rowH = 0; }
    place.push([tl, x, y]); x += tl.w; rowH = Math.max(rowH, tl.h); W = Math.max(W, x);
  }
  const H = y + rowH;
  if (engine.width < W || engine.height < H) { engine.width = Math.max(engine.width, Math.ceil(W / 256) * 256); engine.height = Math.min(4096, Math.max(engine.height, Math.ceil(H / 256) * 256)); }
  const T = (performance.now() - t0) / 1000;
  gl.uniform1f(U.T, T);
  for (const [tl, px, py] of place) {
    tl.hv += (tl.hov - tl.hv) * .25;
    const gy = engine.height - py - tl.h; // GL's origin is bottom-left
    gl.viewport(px, gy, tl.w, tl.h);
    gl.uniform2f(U.R, tl.w, tl.h); gl.uniform2f(U.O, px, gy);
    gl.uniform1i(U.FX, tl.fx); gl.uniform3fv(U.C1, tl.c[0]); gl.uniform3fv(U.C2, tl.c[1]); gl.uniform3fv(U.C3, tl.c[2]);
    gl.uniform1f(U.SEED, tl.seed); gl.uniform1f(U.HOV, tl.hv); gl.uniform1f(U.TIER, tl.tier);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  const ready = [];
  for (const [tl, px, py] of place) {
    tl.ctx.drawImage(engine, px, py, tl.w, tl.h, 0, 0, tl.w, tl.h);
    if (!tl.drawn) { tl.drawn = true; ready.push(tl.id); }
  }
  if (ready.length) postMessage({ ready });
}

function size(tl, cssW, cssH, dpr) {
  const s = Math.min(dpr || 1, DPR_CAP);
  tl.cssW = cssW; tl.cssH = cssH;
  tl.w = Math.max(1, Math.round(cssW * s)); tl.h = Math.max(1, Math.round(cssH * s));
  if (tl.canvas.width !== tl.w || tl.canvas.height !== tl.h) { tl.canvas.width = tl.w; tl.canvas.height = tl.h; tl.drawn = false; }
}

onmessage = (e) => {
  const m = e.data;
  if (m.init) {
    try { if (!setup()) { postMessage({ failed: 'no webgl2' }); return; } } catch (err) { postMessage({ failed: String(err.message || err) }); return; }
    still = !!m.still; postMessage({ ok: true }); return;
  }
  if (!gl) return;
  for (const op of m.ops || []) {
    if (op.add) {
      const ctx = op.canvas.getContext('2d', { alpha: false });
      op.canvas.addEventListener?.('contextrestored', () => { const tl = tiles.get(op.id); if (tl) { tl.drawn = false; kick(); } });
      const tl = { id: op.id, canvas: op.canvas, ctx, fx: FXID[op.fx] ?? 0, tier: op.tier || 0, seed: op.seed, c: op.c, vis: !!op.vis, hov: 0, hv: 0, drawn: false, w: 0, h: 0 };
      tiles.set(op.id, tl); size(tl, op.w, op.h, op.dpr);
    } else if (op.drop) tiles.delete(op.id);
    else if (op.size) { const tl = tiles.get(op.id); if (tl) size(tl, op.w, op.h, op.dpr); }
    else if (op.vis != null) { const tl = tiles.get(op.id); if (tl) tl.vis = op.vis; }
    else if (op.hov != null) { const tl = tiles.get(op.id); if (tl) tl.hov = op.hov; }
    else if (op.pause != null) paused = op.pause;
    else if (op.lose) { const x = gl.getExtension('WEBGL_lose_context'); if (x) { x.loseContext(); setTimeout(() => x.restoreContext(), 600); } }
    else if (op.redraw) { const tl = tiles.get(op.id); if (tl) tl.drawn = false; }
  }
  kick();
};
