// Draws Fortnite's own UI materials with WebGL2, the way Slate draws a widget's material brushes. The materials are
// translated from the game files node for node by tools/mapmine/mat2glsl.cjs (lib/shaders/*.js); this binds their
// textures, sets their parameters (the material's defaults, then whatever the caller animates) and draws each one as
// an image brush: a quad of the brush's size, scaled and turned by its render transform, tinted, premultiplied over
// what's below. Nothing runs by itself: the caller says when to draw.
const VERT = `#version 300 es
in vec2 p;
uniform vec2 uCanvas, uCenter, uHalf;  // canvas size, quad centre and half size, in canvas pixels (y down)
uniform float uAngle;                  // radians, clockwise on screen (UMG's render transform angle)
uniform vec4 uRect;                    // the part of the brush's UV the quad shows
out vec2 vUv;
void main() {
  vec2 k = vec2(p.x * 0.5 + 0.5, 0.5 - p.y * 0.5);
  vUv = mix(uRect.xy, uRect.zw, k);
  vec2 q = vec2(p.x, -p.y) * uHalf, cs = vec2(cos(uAngle), sin(uAngle));
  vec2 at = uCenter + vec2(q.x * cs.x - q.y * cs.y, q.x * cs.y + q.y * cs.x);
  gl_Position = vec4(at.x / uCanvas.x * 2.0 - 1.0, 1.0 - at.y / uCanvas.y * 2.0, 0.0, 1.0);
}`;

// mats: name -> generated material module; files: texture name -> image file under `base`
export async function ueScene(canvas, { mats, base, files = {}, alpha = true }) {
  const gl = canvas.getContext('webgl2', { alpha, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, powerPreference: 'low-power' });
  if (!gl) throw new Error('no WebGL2');
  const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) || 'shader'); return s; };
  const vs = sh(gl.VERTEX_SHADER, VERT);
  const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);

  // textures as stored: no colour conversion, no premultiplying (the noise packs keep data in every channel)
  const texUnit = {}; let units = 0;
  const names = [...new Set(Object.values(mats).flatMap((m) => Object.values(m.textures).map((t) => t.name)))];
  await Promise.all(names.map(async (name) => {
    const file = files[name]; if (!file) throw new Error('no file for ' + name);
    const unit = texUnit[name] = units++;
    const bmp = await createImageBitmap(await (await fetch(base + file)).blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
    const tex = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, bmp); bmp.close?.();
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  }));

  const progs = {};
  for (const [key, mat] of Object.entries(mats)) {
    const prog = gl.createProgram(); gl.attachShader(prog, vs); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, mat.frag)); gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog) || 'link');
    gl.useProgram(prog);
    const loc = (n) => gl.getUniformLocation(prog, n);
    for (const [id, t] of Object.entries(mat.textures)) gl.uniform1i(loc(id), texUnit[t.name]);
    const params = {};
    for (const [id, p] of Object.entries(mat.params)) params[p.name] = { n: p.n, loc: loc(id), value: p.value };
    progs[key] = { prog, attr: gl.getAttribLocation(prog, 'p'), params, u: Object.fromEntries(['uCanvas', 'uCenter', 'uHalf', 'uAngle', 'uRect', 'uTime', 'uViewSize', 'uTint'].map((n) => [n, loc(n)])) };
  }
  const setParam = (pr, v) => { if (!pr.loc) return; if (pr.n === 1) gl.uniform1f(pr.loc, Number(v) || 0); else gl.uniform4fv(pr.loc, Array.isArray(v) ? [v[0] ?? 0, v[1] ?? 0, v[2] ?? 0, v[3] ?? 1] : [v, v, v, 1]); };
  gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  gl.clearColor(0, 0, 0, 0);

  return {
    clear() { gl.viewport(0, 0, canvas.width, canvas.height); gl.clear(gl.COLOR_BUFFER_BIT); },
    // one brush: mat (a key of mats); w, h its size; x, y its centre; sx, sy, angle (degrees) its render transform; all
    // in canvas pixels. params: material parameters by their name in the game (the rest keep the material's defaults);
    // tint [r, g, b, a] and opacity as the widget applies them. rect: the part of the brush to draw (UV).
    draw(t, { mat, w, h, x, y, sx = 1, sy = 1, angle = 0, params = {}, tint = [1, 1, 1, 1], opacity = 1, rect = [0, 0, 1, 1] }) {
      const P = progs[mat]; if (!P || opacity <= 0 || tint[3] <= 0) return;
      gl.useProgram(P.prog);
      gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.enableVertexAttribArray(P.attr); gl.vertexAttribPointer(P.attr, 2, gl.FLOAT, false, 0, 0);
      for (const [name, pr] of Object.entries(P.params)) setParam(pr, name in params ? params[name] : pr.value);
      const u = P.u;
      // a part of the brush keeps its place: the quad covers that part only
      const rw = rect[2] - rect[0], rh = rect[3] - rect[1], ox = (rect[0] + rect[2] - 1) / 2, oy = (rect[1] + rect[3] - 1) / 2;
      const a = angle * Math.PI / 180, dx = ox * w * sx, dy = oy * h * sy;
      gl.uniform2f(u.uCanvas, canvas.width, canvas.height);
      gl.uniform2f(u.uCenter, x + dx * Math.cos(a) - dy * Math.sin(a), y + dx * Math.sin(a) + dy * Math.cos(a));
      gl.uniform2f(u.uHalf, w * sx * rw / 2, h * sy * rh / 2); gl.uniform1f(u.uAngle, a);
      gl.uniform4fv(u.uRect, rect); gl.uniform1f(u.uTime, t); gl.uniform2f(u.uViewSize, w, h);
      gl.uniform4f(u.uTint, tint[0], tint[1], tint[2], tint[3] * opacity);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    },
    destroy() { gl.getExtension('WEBGL_lose_context')?.loseContext(); },
  };
}
