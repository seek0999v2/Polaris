// Translates a cooked Unreal material (its expression graph, as `mapmine json` dumps it) into a WebGL2 fragment shader,
// node for node: every material function it calls is inlined from its own dump, parameters become uniforms (with
// their defaults), textures become samplers. So Polaris can draw Fortnite's own UI materials exactly as they're built.
//   node tools/mapmine/mat2glsl.cjs <out.js> <material package path> <dump.json>...
// <out.js> is an ES module: export default { frag, params: { name: { n, value } }, textures: [names], blend }.
// Supported: the node types Fortnite's UI materials use (maths, masks, panners, texture samples, UI coordinates,
// named reroutes, function calls, static switches, Convert). Anything else stops with its name.
const fs = require('fs');

// ---- the dumps: package object path ("/Plugin/Path/Name") -> its exports
function objectPath(file) {
  let m;
  if ((m = /^(?:FortniteGame|Engine)\/Plugins\/(?:.*\/)?([^/]+)\/Content\/(.+)$/.exec(file))) return `/${m[1]}/${m[2]}`;
  if ((m = /^Engine\/Content\/(.+)$/.exec(file))) return `/Engine/${m[1]}`;
  if ((m = /^FortniteGame\/Content\/(.+)$/.exec(file))) return `/Game/${m[1]}`;
  return '/' + file;
}
function loadDumps(files) {
  const pk = new Map();
  for (const f of files) for (const part of fs.readFileSync(f, 'utf8').split(/^## /m).filter(Boolean)) {
    const head = part.slice(0, part.indexOf('\n')).trim().replace(/\.uasset$/, '');
    try { pk.set(objectPath(head), JSON.parse(part.slice(part.indexOf('\n')))); } catch { /* not JSON */ }
  }
  return pk;
}

// ---- values: a GLSL expression and its component count
const T = { 1: 'float', 2: 'vec2', 3: 'vec3', 4: 'vec4' };
const fmt = (x) => { const v = Number(x) || 0; return Number.isInteger(v) ? v.toFixed(1) : String(+v.toPrecision(9)); };
const vec = (n, xs) => n === 1 ? fmt(xs[0]) : `${T[n]}(${xs.slice(0, n).map(fmt).join(', ')})`;
function cast(v, n) {
  if (v.n === n) return v.e;
  if (v.n === 1) return `${T[n]}(${v.e})`;
  if (v.n > n) return n === 1 ? `(${v.e}).x` : `(${v.e}).${'xyzw'.slice(0, n)}`;
  return `${T[n]}(${v.e}${', 0.0'.repeat(n - v.n)})`;
}

function translate(pk, rootPath) {
  const root = pk.get(rootPath); if (!root) throw new Error('no dump for ' + rootPath);
  const lines = [], params = new Map(), textures = new Map(), uvs = new Set();
  let nv = 0, nscope = 0;
  const cache = new Map();
  const emit = (n, code) => { const name = `v${nv++}`; lines.push(`  ${T[n]} ${name} = ${code};`); return { e: name, n }; };
  const S = (e) => ({ e, n: 1 });
  const P = (props, k) => props?.[k];
  const ref = (o) => { // {ObjectName, ObjectPath: "/pkg/path.N"} -> [pkgPath, exports, index]
    const m = /^(.*)\.(\d+)$/.exec(o?.ObjectPath || ''); if (!m) return null;
    const ex = pk.get(m[1]); if (!ex) throw new Error('missing package ' + m[1] + ' (' + o.ObjectName + ')');
    return [m[1], ex, +m[2]];
  };
  const maskOf = (inp) => inp && inp.Mask ? 'rgba'.split('').filter((c) => inp['Mask' + c.toUpperCase()]).map((c) => 'xyzw'['rgba'.indexOf(c)]).join('') : '';
  function applyMask(v, inp) {
    const m = maskOf(inp); if (!m) return v;
    if (v.n === 1) return v;
    return emit(m.length, `${v.e}.${m}`);
  }

  // a node's input: connected expression (with output index and mask) or the node's constant / the class default
  function input(scope, props, key, fallback, n0) {
    const inp = props?.[key];
    if (inp && inp.Expression) {
      const r = ref(inp.Expression); if (!r) throw new Error('bad reference ' + JSON.stringify(inp.Expression));
      return applyMask(node(scope, r[0], r[1], r[2], inp.OutputIndex || 0), inp);
    }
    if (typeof fallback === 'object' && fallback) return fallback;
    return n0 ? { e: vec(n0, fallback), n: n0 } : S(fmt(fallback ?? 0));
  }

  function param(kind, name, value) {
    const id = 'p_' + String(name).replace(/[^A-Za-z0-9]/g, '_');
    if (!params.has(id)) params.set(id, kind === 'scalar' ? { n: 1, value: Number(value) || 0, name } : { n: 4, value: [value?.R ?? 0, value?.G ?? 0, value?.B ?? 0, value?.A ?? 1], name });
    return id;
  }
  function texture(props) {
    const name = String(props?.Texture?.ObjectName || '').replace(/^.*'([^']+)'$/, '$1') || 'none';
    const id = 't_' + name.replace(/[^A-Za-z0-9]/g, '_');
    textures.set(id, { name, srgb: /SAMPLERTYPE_(Color|Grayscale|Alpha)"?$/.test(String(props?.SamplerType || 'EMaterialSamplerType::SAMPLERTYPE_Color')) && !/Linear/.test(String(props?.SamplerType || '')) });
    return id;
  }
  // UI coordinates (GetUserInterfaceUV): 0 the element's UV, 1 the 9-slice UV, 4 the normalized UV (all the element's
  // 0..1 here), 2 the tiling (1, 1), 3 the element's size in pixels
  const uv = (k) => { uvs.add(k); return { e: k === 2 ? 'vec2(1.0)' : k === 3 ? 'uViewSize' : 'vUv', n: 2 }; };

  // scope: { id, path, inputs: Map(guid -> value) } (function bodies are inlined, one scope per call)
  function node(scope, path, ex, idx, out) {
    const key = `${scope.id}|${path}|${idx}|${out}`;
    if (cache.has(key)) return cache.get(key);
    const v = build(scope, path, ex, idx, out);
    cache.set(key, v);
    return v;
  }
  function build(scope, path, ex, idx, out) {
    const nd = ex[idx]; const t = nd.Type.replace(/^MaterialExpression/, ''); const p = nd.Properties || {};
    const A = (d = 0) => input(scope, p, 'A', S(fmt(p.ConstA ?? d))), B = (d = 1) => input(scope, p, 'B', S(fmt(p.ConstB ?? d)));
    const In = () => input(scope, p, 'Input', S('0.0'));
    const bin = (op, a, b) => { const n = Math.max(a.n, b.n); return emit(n, `${cast(a, n)} ${op} ${cast(b, n)}`); };
    const fn1 = (f, x) => emit(x.n, `${f}(${x.e})`);
    switch (t) {
      case 'Reroute': return In();
      case 'NamedRerouteUsage': {
        const g = p.DeclarationGuid; const di = ex.findIndex((e) => e.Type === 'MaterialExpressionNamedRerouteDeclaration' && e.Properties?.VariableGuid === g);
        if (di < 0) throw new Error('named reroute without declaration in ' + path);
        return node(scope, path, ex, di, 0);
      }
      case 'NamedRerouteDeclaration': return In();
      case 'Constant': return S(fmt(p.R ?? 0));
      case 'Constant2Vector': return { e: vec(2, [p.R ?? 0, p.G ?? 0]), n: 2 };
      case 'Constant3Vector': { const c = p.Constant || {}; return { e: vec(3, [c.R ?? 0, c.G ?? 0, c.B ?? 0]), n: 3 }; }
      case 'Constant4Vector': { const c = p.Constant || {}; return { e: vec(4, [c.R ?? 0, c.G ?? 0, c.B ?? 0, c.A ?? 0]), n: 4 }; }
      case 'StaticBool': return S(p.Value ? '1.0' : '0.0');
      case 'StaticSwitch': {
        let on = !!p.DefaultValue;
        if (p.Value?.Expression) { const r = ref(p.Value.Expression); const sb = r[1][r[2]]; on = !!(sb.Properties?.Value); }
        return on ? input(scope, p, 'A', S('0.0')) : input(scope, p, 'B', S('0.0'));
      }
      case 'ScalarParameter': return S(param('scalar', p.ParameterName, p.DefaultValue ?? 0));
      case 'VectorParameter': {
        const id = param('vector', p.ParameterName, p.DefaultValue);
        return [{ e: `${id}.rgb`, n: 3 }, S(`${id}.r`), S(`${id}.g`), S(`${id}.b`), S(`${id}.a`), { e: id, n: 4 }][out] || { e: `${id}.rgb`, n: 3 };
      }
      case 'Time': {
        let e = 'uTime';
        if (p.bOverride_Period && p.Period) e = `mod(uTime, ${fmt(p.Period)})`;
        return S(e);
      }
      case 'TextureCoordinate': {
        const c = uv(p.CoordinateIndex || 0); const ut = p.UTiling ?? 1, vt = p.VTiling ?? 1;
        return ut === 1 && vt === 1 ? c : emit(2, `${c.e} * vec2(${fmt(ut)}, ${fmt(vt)})`);
      }
      case 'ScreenPosition': return out === 1 ? emit(2, 'vUv * uViewSize') : { e: 'vUv', n: 2 };
      case 'ViewSize': return { e: 'uViewSize', n: 2 };
      case 'Custom': {
        if (/ViewportScaleUI/.test(p.Code || '')) return S('1.0');
        throw new Error('custom code node not handled: ' + JSON.stringify(p.Code));
      }
      case 'Add': return bin('+', A(0), B(1));
      case 'Subtract': return bin('-', A(1), B(1));
      case 'Multiply': return bin('*', A(0), B(1));
      case 'Divide': return bin('/', A(1), B(2));
      case 'Min': { const a = A(0), b = B(1), n = Math.max(a.n, b.n); return emit(n, `min(${cast(a, n)}, ${cast(b, n)})`); }
      case 'Max': { const a = A(0), b = B(1), n = Math.max(a.n, b.n); return emit(n, `max(${cast(a, n)}, ${cast(b, n)})`); }
      case 'Abs': return fn1('abs', In());
      case 'Sign': return fn1('sign', In());
      case 'Floor': return fn1('floor', In());
      case 'Ceil': return fn1('ceil', In());
      case 'Round': return fn1('floor', emit(In().n, `${In().e} + 0.5`));
      case 'Frac': return fn1('fract', In());
      case 'OneMinus': { const x = In(); return emit(x.n, `1.0 - ${x.e}`); }
      case 'Saturate': { const x = In(); return emit(x.n, `clamp(${x.e}, 0.0, 1.0)`); }
      case 'SquareRoot': return fn1('sqrt', In());
      case 'Sine': case 'Cosine': case 'Tangent': {
        const x = In(); const per = p.Period ?? 1; const f = { Sine: 'sin', Cosine: 'cos', Tangent: 'tan' }[t];
        return emit(x.n, per > 0 ? `${f}(${x.e} * ${fmt(6.283185307 / per)})` : `${f}(${x.e})`);
      }
      case 'Power': { const b = input(scope, p, 'Base', S('0.0')), e = input(scope, p, 'Exponent', S(fmt(p.ConstExponent ?? 2))); return emit(b.n, `pow(max(abs(${b.e}), ${cast(S('0.000001'), b.n)}), ${cast(e, b.n)})`); }
      case 'Arctangent2': { const y = input(scope, p, 'Y', S('0.0')), x = input(scope, p, 'X', S('1.0')); return emit(y.n, `atan(${y.e}, ${cast(x, y.n)})`); }
      case 'DotProduct': { const a = A(0), b = B(0), n = Math.max(a.n, b.n); return emit(1, `dot(${cast(a, n)}, ${cast(b, n)})`); }
      case 'Distance': { const a = A(0), b = B(0), n = Math.max(a.n, b.n); return emit(1, `distance(${cast(a, n)}, ${cast(b, n)})`); }
      case 'Length': return emit(1, `length(${In().e})`);
      case 'DDX': return fn1('dFdx', input(scope, p, 'Value', S('0.0')));
      case 'DDY': return fn1('dFdy', input(scope, p, 'Value', S('0.0')));
      case 'ConstantBiasScale': { const x = In(); return emit(x.n, `(${x.e} + ${fmt(p.Bias ?? 1)}) * ${fmt(p.Scale ?? 0.5)}`); }
      case 'LinearInterpolate': {
        const a = A(0), b = B(1), al = input(scope, p, 'Alpha', S(fmt(p.ConstAlpha ?? 0.5)));
        const n = Math.max(a.n, b.n, al.n === 1 ? 1 : al.n);
        return emit(n, `mix(${cast(a, n)}, ${cast(b, n)}, ${al.n === 1 ? al.e : cast(al, n)})`);
      }
      case 'InverseLinearInterpolate': {
        const a = A(0), b = B(1), v = input(scope, p, 'Value', S(fmt(p.ConstValue ?? 0))), n = Math.max(a.n, b.n, v.n);
        const r = emit(n, `(${cast(v, n)} - ${cast(a, n)}) / (${cast(b, n)} - ${cast(a, n)})`);
        return p.bClampResult ? emit(n, `clamp(${r.e}, 0.0, 1.0)`) : r;
      }
      case 'SmoothStep': {
        const mn = input(scope, p, 'Min', S(fmt(p.ConstMin ?? 0))), mx = input(scope, p, 'Max', S(fmt(p.ConstMax ?? 1))), v = input(scope, p, 'Value', S(fmt(p.ConstValue ?? 0)));
        const n = Math.max(mn.n, mx.n, v.n); return emit(n, `smoothstep(${cast(mn, n)}, ${cast(mx, n)}, ${cast(v, n)})`);
      }
      case 'SphereMask': {
        const a = A(0), b = B(0), n = Math.max(a.n, b.n);
        const r = input(scope, p, 'Radius', S(fmt(p.AttenuationRadius ?? 256))), h = input(scope, p, 'Hardness', S(fmt((p.HardnessPercent ?? 100) / 100)));
        return emit(1, `clamp((1.0 - distance(${cast(a, n)}, ${cast(b, n)}) / ${r.e}) / max(1.0 - ${h.e}, 0.0001), 0.0, 1.0)`);
      }
      case 'Desaturation': {
        const x = In(); const lf = p.LuminanceFactors || { R: 0.3, G: 0.59, B: 0.11 }; const fr = input(scope, p, 'Fraction', S('1.0'));
        const c = cast(x, 3); return emit(3, `mix(${c}, vec3(dot(${c}, ${vec(3, [lf.R, lf.G, lf.B])})), ${fr.e})`);
      }
      case 'ComponentMask': { const x = In(); const m = ['R', 'G', 'B', 'A'].filter((c) => p[c]).map((c) => 'xyzw'['RGBA'.indexOf(c)]).join(''); return x.n === 1 ? x : emit(m.length, `${x.e}.${m}`); }
      case 'AppendVector': { const a = A(0), b = B(0); return emit(a.n + b.n, `${T[a.n + b.n]}(${a.e}, ${b.e})`); }
      case 'Panner': {
        const c = p.Coordinate?.Expression ? input(scope, p, 'Coordinate', uv(0)) : uv(p.ConstCoordinate || 0);
        const tm = input(scope, p, 'Time', S('uTime'));
        const sp = p.Speed?.Expression ? input(scope, p, 'Speed', S('0.0')) : { e: vec(2, [p.SpeedX ?? 0, p.SpeedY ?? 0]), n: 2 };
        const r = emit(2, `${cast(c, 2)} + ${cast(sp, 2)} * ${tm.e}`);
        return p.bFractionalPart ? emit(2, `fract(${r.e})`) : r;
      }
      case 'Rotator': {
        const c = p.Coordinate?.Expression ? input(scope, p, 'Coordinate', uv(0)) : uv(p.ConstCoordinate || 0);
        const tm = input(scope, p, 'Time', S('uTime'));
        const cx = fmt(p.CenterX ?? 0.5), cy = fmt(p.CenterY ?? 0.5), sp = fmt(p.Speed ?? 0.25);
        const a = emit(1, `${tm.e} * ${sp}`);
        const d = emit(2, `${cast(c, 2)} - vec2(${cx}, ${cy})`);
        return emit(2, `vec2(cos(${a.e}) * ${d.e}.x - sin(${a.e}) * ${d.e}.y, sin(${a.e}) * ${d.e}.x + cos(${a.e}) * ${d.e}.y) + vec2(${cx}, ${cy})`);
      }
      case 'TextureObject': return { e: texture(p), n: 0, sampler: true };
      case 'TextureSample': {
        const smp = p.TextureObject?.Expression ? input(scope, p, 'TextureObject', null) : { e: texture(p), sampler: true };
        if (!p.TextureObject?.Expression) void 0; else { // a texture handed in: keep its sRGB-ness from the object
          const r = ref(p.TextureObject.Expression); const to = r[1][r[2]]; if (to.Type === 'MaterialExpressionTextureObject') texture({ ...to.Properties, SamplerType: to.Properties?.SamplerType || p.SamplerType });
        }
        const co = p.Coordinates?.Expression ? input(scope, p, 'Coordinates', uv(p.ConstCoordinate || 0)) : uv(p.ConstCoordinate || 0);
        let s;
        if (p.CoordinatesDX?.Expression && p.CoordinatesDY?.Expression) { const dx = input(scope, p, 'CoordinatesDX', S('0.0')), dy = input(scope, p, 'CoordinatesDY', S('0.0')); s = emit(4, `textureGrad(${smp.e}, ${cast(co, 2)}, ${cast(dx, 2)}, ${cast(dy, 2)})`); }
        else s = emit(4, `texture(${smp.e}, ${cast(co, 2)})`);
        return [{ e: `${s.e}.rgb`, n: 3 }, S(`${s.e}.r`), S(`${s.e}.g`), S(`${s.e}.b`), S(`${s.e}.a`), s][out] || { e: `${s.e}.rgb`, n: 3 };
      }
      case 'Convert': {
        const ins = (p.ConvertInputs || []).map((ci) => ci.ExpressionInput?.Expression ? input(scope, { x: ci.ExpressionInput }, 'x', null) : { e: vec(4, [ci.DefaultValue?.R, ci.DefaultValue?.G, ci.DefaultValue?.B, ci.DefaultValue?.A]), n: 4 });
        const o = (p.ConvertOutputs || [])[out] || { Type: 'Scalar' };
        const n = { Scalar: 1, Vector2: 2, Vector3: 3, Vector4: 4 }[String(o.Type).split('::').pop()] || 1;
        const comps = Array.from({ length: n }, (_, i) => fmt([o.DefaultValue?.R, o.DefaultValue?.G, o.DefaultValue?.B, o.DefaultValue?.A][i] ?? 0));
        for (const m of p.ConvertMappings || []) if ((m.OutputIndex || 0) === out) { const v = ins[m.InputIndex || 0]; comps[m.OutputComponentIndex || 0] = v.n === 1 ? v.e : `${v.e}.${'xyzw'[m.InputComponentIndex || 0]}`; }
        return n === 1 ? emit(1, comps[0]) : emit(n, `${T[n]}(${comps.join(', ')})`);
      }
      case 'FunctionInput': {
        const bound = scope.inputs.get(p.Id); if (bound) return bound;
        const n = { FunctionInput_Scalar: 1, FunctionInput_Vector2: 2, FunctionInput_Vector3: 3, FunctionInput_Vector4: 4 }[String(p.InputType || 'EFunctionInputType::FunctionInput_Vector3').split('::').pop()] || 3;
        if (p.bUsePreviewValueAsDefault || !p.Preview?.Expression) { const pv = p.PreviewValue || {}; return { e: vec(n, [pv.X ?? 0, pv.Y ?? 0, pv.Z ?? 0, pv.W ?? 0]), n }; }
        const v = input(scope, p, 'Preview', S('0.0')); return { e: cast(v, n), n };
      }
      case 'FunctionOutput': return input(scope, p, 'A', S('0.0'));
      case 'MaterialFunctionCall': {
        const fpath = String(p.MaterialFunction?.ObjectPath || '').replace(/\.\d+$/, '');
        const fex = pk.get(fpath); if (!fex) throw new Error('missing function ' + fpath);
        const inner = { id: ++nscope, path: fpath, inputs: new Map() };
        for (const fi of p.FunctionInputs || []) if (fi.Input?.Expression) inner.inputs.set(fi.ExpressionInputId, input(scope, { x: fi.Input }, 'x', null));
        const outId = (p.FunctionOutputs || [])[out]?.ExpressionOutputId;
        const oi = fex.findIndex((e) => e.Type === 'MaterialExpressionFunctionOutput' && e.Properties?.Id === outId);
        if (oi < 0) throw new Error(`function ${fpath} has no output ${out}`);
        // an inlined body's inputs are values of the caller: freeze them so the body can use them freely
        for (const [g, v] of inner.inputs) if (!/^v\d+$|^[\d.]+$/.test(v.e)) inner.inputs.set(g, emit(v.n, v.e));
        return node(inner, fpath, fex, oi, 0);
      }
      case 'WorldPosition': return { e: 'vec3(0.0)', n: 3 };
      case 'FontSignedDistance': return S('0.0');
      default: throw new Error(`node type ${t} not supported (in ${path})`);
    }
  }

  const ed = root.find((e) => e.Type === 'MaterialEditorOnlyData')?.Properties || {};
  const mat = root.find((e) => e.Type === 'Material')?.Properties || {};
  const scope0 = { id: 0, path: rootPath, inputs: new Map() };
  const outIn = (k, d, n) => ed[k]?.Expression ? applyMask(node(scope0, rootPath, root, ref(ed[k].Expression)[2], ed[k].OutputIndex || 0), ed[k]) : { e: vec(n, d), n };
  const emissive = outIn('EmissiveColor', [0, 0, 0], 3);
  const opacity = outIn('Opacity', [1], 1);
  const blend = String(mat.BlendMode || 'EBlendMode::BLEND_Opaque').split('::').pop();
  // uTint: the widget's tint and render opacity (rgb x colour, a x opacity), as Slate applies them to a material brush
  const head = ['#version 300 es', 'precision highp float;', 'in vec2 vUv;', 'out vec4 outColor;', 'uniform float uTime;', 'uniform vec2 uViewSize;', 'uniform vec4 uTint;'];
  for (const [id, pr] of params) head.push(`uniform ${T[pr.n]} ${id}; // ${pr.name}`);
  for (const [id] of textures) head.push(`uniform sampler2D ${id};`);
  const body = [...lines,
    `  vec3 emissive = max(${cast(emissive, 3)}, vec3(0.0));`,
    `  float opacity = clamp(${cast(opacity, 1)}, 0.0, 1.0);`,
    // UI materials write linear colour to an sRGB target
    // UI materials work in linear colour; the page blends in sRGB. Alpha composite colour is premultiplied: the part
    // covered by its opacity converts as a colour (un-premultiplied), any light beyond it as added light
    blend === 'BLEND_AlphaComposite'
      ? `  float a_ = max(opacity, 0.001); vec3 c = (pow(min(emissive / a_, vec3(1.0)), vec3(1.0 / 2.2)) * a_ + pow(max(emissive - a_, vec3(0.0)), vec3(1.0 / 2.2))) * uTint.rgb;`
      : `  vec3 c = pow(emissive, vec3(1.0 / 2.2)) * uTint.rgb;`,
    // the canvas is premultiplied: alpha composite already is; translucent gets multiplied here
    blend === 'BLEND_AlphaComposite' ? '  outColor = vec4(c, opacity) * uTint.a;'
      : blend === 'BLEND_Additive' ? '  outColor = vec4(c, 0.0) * uTint.a;'
      : /^BLEND_Translucent/.test(blend) ? '  outColor = vec4(c * opacity, opacity) * uTint.a;' : '  outColor = vec4(c, 1.0) * uTint.a;'];
  return {
    frag: head.join('\n') + '\nvoid main() {\n' + body.join('\n') + '\n}\n',
    params: Object.fromEntries([...params].map(([id, pr]) => [id, { name: pr.name, n: pr.n, value: pr.value }])),
    textures: Object.fromEntries([...textures].map(([id, t]) => [id, t])),
    uvs: [...uvs].sort(), blend,
  };
}

module.exports = { loadDumps, translate, objectPath };
if (require.main === module) {
  const [out, path, ...dumps] = process.argv.slice(2);
  const r = translate(loadDumps(dumps), path);
  fs.writeFileSync(out, `// generated by tools/mapmine/mat2glsl.cjs from Fortnite's ${path.split('/').pop()} (do not edit by hand)\nexport default ${JSON.stringify(r, null, 1)};\n`);
  console.log(`${path}: ${r.frag.split('\n').length} lines, ${Object.keys(r.params).length} parameters, textures ${Object.values(r.textures).map((t) => t.name).join(', ')}, uvs ${r.uvs.join(',')}, blend ${r.blend}`);
}
