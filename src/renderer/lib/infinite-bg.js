// The animated Infinite Royale background: Fortnite's own UI material M_BrightCalm_FullscreenBG (BrightCalmFrontendUI),
// translated node for node from the game files (tools/mapmine/mat2glsl.cjs -> lib/shaders/infinite-bg.js), with the
// game's noise textures (data/infinite/ui/bg-*.png). Painterly cyan and pink strokes swirl in from the edges over a
// deep night, a blue glow low on the left, a red one low on the right.
//
// Light by design: drawn at 3/4 of the panel's size, at most 30 frames a second, and only while the panel is on screen,
// the window is visible and Fortnite isn't running (body.fx-hold). With reduced motion it draws one still frame. If
// WebGL2 isn't there, nothing is drawn and the panel keeps its still image.
import { ueScene } from './ue-material.js';
import BG from './shaders/infinite-bg.js';

const FILES = { T_SwirlNoise_H2: 'bg-swirl.png', T_CloudNoise_01: 'bg-cloud.png', T_Curie_NoisePack: 'bg-curie.png' };

// draws into a canvas placed as host's first child; returns a stop function (also stops by itself once host leaves the page)
export function startInfiniteBg(host, base, { scale = .75, fps = 30 } = {}) {
  const canvas = document.createElement('canvas');
  canvas.className = 'ixs-bg'; canvas.setAttribute('aria-hidden', 'true');
  let stopped = false, raf = 0, visible = true, scene = null, last = 0, t0 = performance.now();
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const io = new IntersectionObserver((es) => { visible = es.some((e) => e.isIntersecting); if (visible) kick(); });
  const size = () => {
    const w = Math.max(2, Math.round(host.clientWidth * scale)), h = Math.max(2, Math.round(host.clientHeight * scale));
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  };
  const ro = new ResizeObserver(() => { size(); if (scene) draw(performance.now()); });
  // the material fills its widget, stretched to it as the game's full screen one is
  const draw = (now) => { scene.clear(); scene.draw((now - t0) / 1000, { mat: 'bg', w: canvas.width, h: canvas.height, x: canvas.width / 2, y: canvas.height / 2 }); };
  const paused = () => document.hidden || !visible || document.body.classList.contains('fx-hold');
  const frame = (now) => {
    raf = 0;
    if (stopped || !host.isConnected) { stop(); return; }
    if (paused()) return;                                                      // kick() starts it again
    if (now - last >= 1000 / fps - 2) { last = now; draw(now); }
    raf = requestAnimationFrame(frame);
  };
  function kick() { if (scene && !still && !raf && !stopped) raf = requestAnimationFrame(frame); }
  const onVis = () => kick();
  // the game closing lifts fx-hold: start again then
  const mo = new MutationObserver(() => kick());
  function stop() { stopped = true; if (raf) cancelAnimationFrame(raf); raf = 0; io.disconnect(); ro.disconnect(); mo.disconnect(); document.removeEventListener('visibilitychange', onVis); scene?.destroy(); canvas.remove(); }

  ueScene(canvas, { mats: { bg: BG }, base, files: FILES, alpha: false }).then((sc) => {
    if (stopped) { sc.destroy(); return; }
    scene = sc;
    host.prepend(canvas); size(); t0 -= 20000; draw(performance.now());       // a first frame at once (20 s in looks settled)
    host.classList.add('live');
    io.observe(host); ro.observe(host); mo.observe(document.body, { attributes: true, attributeFilter: ['class'] });
    document.addEventListener('visibilitychange', onVis); kick();
  }).catch((e) => { console.error('infinite background', e.message || e); /* the still image stays */ });
  return stop;
}
