// The Infinite invasion entrance, as the game plays it: WBP_BrightCalm_Entrance_Winner and its Intro_Frontend_Anim.
// Every layer is the game's own material, translated node for node from the game files (tools/mapmine/mat2glsl.cjs ->
// lib/shaders/): back to front the shadow and the glow (M_UI_BrightCalm_Glow), the painterly infinity sign
// (M_UI_BrightCalm_Infill_InfiniteShape_V2), the pulse ring (M_UI_BrightCalm_Infill_Pulse) and the dark patch under the
// words, then INFINITE and INVASION. Sizes, order, the -3 degree turn and every keyframe are the widget's own.
// After the intro the sign keeps flowing, at most 30 frames a second, and only while on screen, the window is visible
// and Fortnite isn't running. Reduced motion: the finished frame, no intro.
import { ueScene } from './ue-material.js';
import SHAPE from './shaders/infinite-shape.js';
import GLOW from './shaders/infinite-glow.js';
import PULSE from './shaders/infinite-pulse.js';

// ---- the timeline: [seconds, value] keyframes of Intro_Frontend_Anim (its intro part)
const TL = {
  shadowO: [[0, 0], [0.5, 1]],
  glowOpacity: [[0, 0], [0.35, 0.8]], glowX: [[0.15, 0], [0.35, 4.5], [0.55, 3]], glowY: [[0.15, 0], [0.35, 2], [0.55, 3]],
  shapeScale: [[0, 3], [0.7, 1]],
  reveal: [[0, 0], [0.8, 1]],
  persp: [[0, 0.92], [0.7, 0]],
  perspRot: [[0, 0.17], [0.35, -0.231], [0.45, -0.551]],
  sideDodge: [[0, 0], [0.75, 1.1]],
  sideGlow: [[0.25, 0], [0.7, 0.6], [1.3, 0.3]],
  whisp: [[0.25, 0], [1.15, 1]],
  pulseO: [[0.3, 0], [0.45, 0.4], [3.35, 0]],
  pulseSize: [[0.4, 0.1], [0.95, 0.839], [3.9, 1]], pulseAngle: [[0.3, 0.762], [3.6, 0.9]], pulseThick: [[0.3, 0.8], [3.9, 0.6]],
  pulseColor: [[0.25, 0], [1.1, 1]], pulseOpacity: [[0.3, 0], [0.45, 1], [3.35, 0]],
  infO: [[0.25, 0], [0.55, 1]], infY: [[0.35, 12], [0.75, 0]], infSX: [[0.35, 0.8], [0.6, 1]], infSY: [[0.35, 0.4], [0.6, 1]], infShX: [[0.4, -21.09], [0.65, 0]], infShY: [[0.4, -8.62], [0.65, 0]], infSmooth: [[0.45, 1], [0.85, 0]],
  invO: [[0.25, 0], [0.55, 1]], invY: [[0.4, -36], [0.75, -20]], invSX: [[0.4, 0.8], [0.6, 1]], invSY: [[0.4, 0.4], [0.6, 1]], invShX: [[0.45, -28.07], [0.65, 0]], invShY: [[0.45, 5.85], [0.65, 0]], invSmooth: [[0.5, 1], [0.9, 0]],
};
const INTRO = 3.9; // the pulse ring is the last thing still moving
const ease = (x) => x * x * (3 - 2 * x); // the keys' flat tangents settle like this
function at(keys, t) {
  if (t <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) if (t <= keys[i][0]) { const [t0, v0] = keys[i - 1], [t1, v1] = keys[i]; return v0 + (v1 - v0) * ease((t - t0) / (t1 - t0)); }
  return keys[keys.length - 1][1];
}
// MI_UI_BrightCalm_Infill_Shadow: M_UI_BrightCalm_Glow in the dark navy / indigo of the instance
const SHADOW = { Color_1: [0.000037, 0.003392, 0.041667, 1], Color_2: [0.013323, 0, 0.307292, 1] };
const ANGLE = -3; // Overlay_52's render transform
// measured against the HUD in play: the sign there is 1.6x as wide as INFINITE; at the widget's own sizes it comes
// out 1.3x too small here (with the words narrowed to Burbank's width, see .ixi-words), so the sign's brush is scaled up
const FIT = 1.3;

// builds the entrance inside `host` (the stage's logo box) and plays it; returns a stop function.
// k: widget units -> CSS pixels (the words are 54 and 36 point Burbank; Slate sets type at 72 DPI, so 54 and 36 units)
export function startInfiniteIntro(host, base, { k = 1.4, fps = 30, CW = 1000, CH = 560 } = {}) {
  host.classList.add('ixi');
  host.style.setProperty('--k', k);
  host.innerHTML = `<canvas class="ixi-fx" aria-hidden="true"></canvas>
    <h1 class="ixi-words" aria-label="Infinite invasion"><b class="ixi-inf">Infinite</b><span class="ixi-inv">Invasion</span></h1>`;
  const canvas = host.querySelector('.ixi-fx'), infEl = host.querySelector('.ixi-inf'), invEl = host.querySelector('.ixi-inv');
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let t0 = performance.now(), stopped = false, raf = 0, last = 0, visible = true, scene = null;
  const dpr = Math.min(1.25, devicePixelRatio || 1), s = k * dpr;
  canvas.style.width = CW + 'px'; canvas.style.height = CH + 'px';
  canvas.width = Math.round(CW * dpr); canvas.height = Math.round(CH * dpr);
  const cx = canvas.width / 2, cy = canvas.height / 2;

  // the words: render transforms as the timeline sets them (UMG shear is in degrees; Smoothing 1 = the soft glow)
  const words = (t) => {
    infEl.style.opacity = at(TL.infO, t); infEl.style.setProperty('--soft', at(TL.infSmooth, t));
    infEl.style.transform = `translateY(${at(TL.infY, t) * k}px) scale(${at(TL.infSX, t)}, ${at(TL.infSY, t)}) skew(${at(TL.infShX, t)}deg, ${at(TL.infShY, t)}deg) skewX(-11.31deg)`;
    invEl.style.opacity = at(TL.invO, t); invEl.style.setProperty('--soft', at(TL.invSmooth, t));
    invEl.style.transform = `translateY(${at(TL.invY, t) * k}px) scale(${at(TL.invSX, t)}, ${at(TL.invSY, t)}) skew(${at(TL.invShX, t)}deg, ${at(TL.invShY, t)}deg) skewX(-11.31deg)`;
  };
  const draw = (t, clock) => {
    if (!scene) return;
    const c = { x: cx, y: cy, angle: ANGLE };
    scene.clear();
    scene.draw(clock, { ...c, mat: 'glow', w: 420 * s, h: 180 * s, sx: 4, sy: 4, params: SHADOW, opacity: at(TL.shadowO, t) });
    scene.draw(clock, { ...c, mat: 'glow', w: 420 * s, h: 180 * s, sx: at(TL.glowX, t), sy: at(TL.glowY, t), params: { Opacity: at(TL.glowOpacity, t) } });
    const sc = at(TL.shapeScale, t) * FIT;
    scene.draw(clock, { ...c, mat: 'shape', w: 460 * s, h: 460 * s, sx: sc, sy: sc, rect: [0.05, 0.2, 0.95, 0.8], params: {
      RevealAmount: at(TL.reveal, t), PerspectiveAmount: at(TL.persp, t), PerspectiveRotation: at(TL.perspRot, t),
      SideGlow_ColorDodge: at(TL.sideDodge, t), SideGlow_Opacity: at(TL.sideGlow, t), Whisp_Opacity: at(TL.whisp, t) } });
    scene.draw(clock, { ...c, mat: 'pulse', w: 164 * s, h: 164 * s, sx: 10, sy: 10, opacity: at(TL.pulseO, t), params: {
      Size: at(TL.pulseSize, t), Angle: at(TL.pulseAngle, t), Thickness: at(TL.pulseThick, t), ColorTransition: at(TL.pulseColor, t), Opacity: at(TL.pulseOpacity, t) } });
    scene.draw(clock, { ...c, mat: 'glow', w: 210 * s, h: 90 * s, sx: 4, sy: 4, params: SHADOW, tint: [0, 0, 0, 0.3], opacity: Math.min(at(TL.infO, t), 1) });
  };
  const paused = () => document.hidden || !visible || document.body.classList.contains('fx-hold');
  const frame = (now) => {
    raf = 0;
    if (stopped || !host.isConnected) { stop(); return; }
    const t = (now - t0) / 1000;
    if (t < INTRO) { if (now - last >= 1000 / 60 - 2) { last = now; words(t); draw(t, t); } raf = requestAnimationFrame(frame); return; }   // the intro at up to 60
    if (paused()) return;
    if (now - last >= 1000 / fps - 2) { last = now; words(INTRO); draw(INTRO, t); }
    raf = requestAnimationFrame(frame);
  };
  const kick = () => { if (!raf && !stopped) raf = requestAnimationFrame(frame); };
  const io = new IntersectionObserver((es) => { visible = es.some((e) => e.isIntersecting); if (visible) kick(); });
  const mo = new MutationObserver(() => kick());
  const onVis = () => kick();
  const replay = () => { if (still) return; t0 = performance.now(); kick(); };
  host.addEventListener('click', replay);
  function stop() { stopped = true; if (raf) cancelAnimationFrame(raf); raf = 0; io.disconnect(); mo.disconnect(); document.removeEventListener('visibilitychange', onVis); host.removeEventListener('click', replay); scene?.destroy(); }

  const files = { T_SwirlNoise_H2: 'bg-swirl.png', T_Curie_NoisePack: 'bg-curie.png' };
  ueScene(canvas, { mats: { shape: SHAPE, glow: GLOW, pulse: PULSE }, base, files })
    .then((sc) => { scene = sc; })
    .catch((e) => { console.error('infinite intro', e.message || e); host.classList.add('nogl'); })
    .then(() => {
      if (stopped) return;
      if (still) { words(INTRO); draw(INTRO, 0); return; }
      t0 = performance.now(); io.observe(host); mo.observe(document.body, { attributes: true, attributeFilter: ['class'] }); document.addEventListener('visibilitychange', onVis); kick();
    });
  words(0);
  return stop;
}
