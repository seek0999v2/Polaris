// The material translator: a tiny graph in the shape `mapmine json` dumps, with a parameter, a named reroute and a
// material function call, comes out as the GLSL those nodes mean.
import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
const { loadDumps, translate } = createRequire(import.meta.url)('../tools/mapmine/mat2glsl.cjs');

const ref = (pkg, name, i) => ({ ObjectName: `X'${name}'`, ObjectPath: `${pkg}.${i}` });
const input = (pkg, name, i, extra = {}) => ({ Expression: ref(pkg, name, i), OutputIndex: 0, ...extra });

test('translates parameters, maths, named reroutes and inlined functions', () => {
  const M = '/Plug/Mats/M_Test', F = '/Plug/Mats/MF_Double';
  const mat = [
    { Type: 'Material', Name: 'M_Test', Properties: { BlendMode: 'EBlendMode::BLEND_AlphaComposite' } },
    { Type: 'MaterialEditorOnlyData', Name: 'ed', Properties: { EmissiveColor: input(M, 'Mul', 4), Opacity: input(M, 'Use', 5) } },
    { Type: 'MaterialExpressionScalarParameter', Name: 'P', Properties: { ParameterName: 'Glow', DefaultValue: 0.5 } },
    { Type: 'MaterialExpressionVectorParameter', Name: 'C', Properties: { ParameterName: 'Tint', DefaultValue: { R: 1, G: 0.5, B: 0.25, A: 1 } } },
    { Type: 'MaterialExpressionMultiply', Name: 'Mul', Properties: { A: input(M, 'C', 3), B: input(M, 'Call', 7) } },
    { Type: 'MaterialExpressionNamedRerouteUsage', Name: 'Use', Properties: { DeclarationGuid: 'G1' } },
    { Type: 'MaterialExpressionNamedRerouteDeclaration', Name: 'Decl', Properties: { VariableGuid: 'G1', Input: input(M, 'P', 2) } },
    { Type: 'MaterialExpressionMaterialFunctionCall', Name: 'Call', Properties: {
      MaterialFunction: { ObjectName: "MaterialFunction'MF_Double'", ObjectPath: F + '.0' },
      FunctionInputs: [{ ExpressionInputId: 'IN', Input: input(M, 'P', 2) }],
      FunctionOutputs: [{ ExpressionOutputId: 'OUT' }] } },
  ];
  const fn = [
    { Type: 'MaterialFunction', Name: 'MF_Double', Properties: {} },
    { Type: 'MaterialExpressionFunctionInput', Name: 'In', Properties: { Id: 'IN', InputType: 'EFunctionInputType::FunctionInput_Scalar' } },
    { Type: 'MaterialExpressionMultiply', Name: 'Twice', Properties: { A: input(F, 'In', 1), ConstB: 2 } },
    { Type: 'MaterialExpressionFunctionOutput', Name: 'Out', Properties: { Id: 'OUT', A: input(F, 'Twice', 2) } },
  ];
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'mat2glsl-')), 'dump.json');
  fs.writeFileSync(file, `## FortniteGame/Plugins/GameFeatures/Plug/Content/Mats/M_Test.uasset\n${JSON.stringify(mat)}\n## FortniteGame/Plugins/GameFeatures/Plug/Content/Mats/MF_Double.uasset\n${JSON.stringify(fn)}\n`);
  const pk = loadDumps([file]);
  assert.ok(pk.has(M) && pk.has(F), [...pk.keys()].join());
  const r = translate(pk, M);
  assert.deepStrictEqual(Object.values(r.params).map((p) => p.name).sort(), ['Glow', 'Tint']);
  assert.strictEqual(r.params.p_Glow.value, 0.5);
  assert.strictEqual(r.blend, 'BLEND_AlphaComposite');
  assert.match(r.frag, /uniform float p_Glow;/);
  assert.match(r.frag, /uniform vec4 p_Tint;/);
  // the function body is inlined: Glow * 2, then Tint.rgb times that
  assert.match(r.frag, /= v\d+ \* 2\.0;/);
  assert.match(r.frag, /p_Tint\.rgb/);
  // the named reroute resolves to the parameter: opacity is Glow
  assert.match(r.frag, /float opacity = clamp\(p_Glow, 0\.0, 1\.0\);/);
});
