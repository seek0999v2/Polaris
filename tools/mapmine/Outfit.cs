// Outfit export for the Polaris 3D locker: item definition -> character parts -> skeletal meshes (GLB, no materials)
// plus every material's textures (PNG, capped at 1024 px) and a manifest.json describing parts, materials and style options.
using System.Text.Json;
using System.Text.RegularExpressions;
using CUE4Parse.FileProvider;
using CUE4Parse.UE4.Assets.Exports;
using CUE4Parse.UE4.Assets.Exports.Material;
using CUE4Parse.UE4.Assets.Exports.SkeletalMesh;
using CUE4Parse.UE4.Assets.Exports.Texture;
using CUE4Parse.UE4.Assets.Objects;
using CUE4Parse.UE4.Objects.Core.i18N;
using CUE4Parse.UE4.Objects.Core.Math;
using CUE4Parse.UE4.Objects.GameplayTags;
using CUE4Parse.UE4.Objects.UObject;
using CUE4Parse_Conversion;
using CUE4Parse_Conversion.Options;
using CUE4Parse_Conversion.Textures;
using SkiaSharp;

public static class Outfit
{
    static readonly Regex ReDiffuse = new(CMaterialParams2.RegexDiffuse, RegexOptions.IgnoreCase);
    static readonly Regex ReNormals = new(CMaterialParams2.RegexNormals, RegexOptions.IgnoreCase);
    static readonly Regex ReSpec = new(CMaterialParams2.RegexSpecularMasks, RegexOptions.IgnoreCase);
    static readonly Regex ReEmissive = new(CMaterialParams2.RegexEmissive, RegexOptions.IgnoreCase);
    const int MaxTex = 1024;

    class Ctx
    {
        public required DefaultFileProvider Provider;
        public required string Out;
        public readonly Dictionary<string, object> Parts = new();      // part asset name -> manifest entry
        public readonly Dictionary<string, object> Materials = new();  // material asset name -> manifest entry
        public readonly Dictionary<string, string> Textures = new();   // texture asset name -> relative file
        public readonly Dictionary<string, string> Meshes = new();     // mesh asset name -> relative file
        public readonly List<string> Warnings = new();
    }

    public static async Task<object> Export(DefaultFileProvider provider, string cid, string outDir)
    {
        var ctx = new Ctx { Provider = provider, Out = outDir };
        Directory.CreateDirectory(Path.Combine(outDir, "mesh")); Directory.CreateDirectory(Path.Combine(outDir, "tex"));
        var re = new Regex("/" + Regex.Escape(cid) + "\\.uasset$", RegexOptions.IgnoreCase);
        var file = provider.Files.Keys.Where(k => re.IsMatch(k) && !k.Contains("/Juno/") && !k.Contains("JIDO_")).OrderBy(k => k.Length).FirstOrDefault()
            ?? throw new Exception("item definition not found in the game files: " + cid);
        var pkg = provider.LoadPackage(file);
        var exports = pkg.GetExports().ToList();
        var item = exports.FirstOrDefault(e => e.ExportType.EndsWith("CharacterItemDefinition")) ?? throw new Exception("no character item definition in " + file);

        // base parts: BaseCharacterParts, else the legacy HeroDefinition -> Specializations -> CharacterParts chain
        var baseParts = new List<string>();
        foreach (var sp in item.GetOrDefault<FSoftObjectPath[]>("BaseCharacterParts", Array.Empty<FSoftObjectPath>()))
            { var id = AddPart(ctx, sp); if (id != null) baseParts.Add(id); }
        if (baseParts.Count == 0)
        {
            try
            {
                var hero = item.GetOrDefault<FPackageIndex?>("HeroDefinition")?.Load() ?? item.GetOrDefault<FSoftObjectPath>("HeroDefinition").Load(provider);
                foreach (var spec in hero.GetOrDefault<FSoftObjectPath[]>("Specializations", Array.Empty<FSoftObjectPath>()).Take(1))
                {
                    var so = spec.Load(provider);
                    foreach (var sp in so.GetOrDefault<FSoftObjectPath[]>("CharacterParts", Array.Empty<FSoftObjectPath>()))
                        { var id = AddPart(ctx, sp); if (id != null) baseParts.Add(id); }
                }
            }
            catch (Exception e) { ctx.Warnings.Add("hero definition: " + e.Message); }
        }

        // style channels
        var variants = new List<object>();
        foreach (var v in exports.Where(e => e.ExportType.Contains("Variant")))
        {
            var optionsProp = v.Properties.FirstOrDefault(p => p.Name.Text.EndsWith("Options"));
            if (optionsProp == null) continue;
            var opts = v.GetOrDefault<FStructFallback[]>(optionsProp.Name.Text, Array.Empty<FStructFallback>());
            var options = new List<object>();
            foreach (var o in opts)
            {
                var parts = new List<string>();
                foreach (var sp in o.GetOrDefault<FSoftObjectPath[]>("VariantParts", Array.Empty<FSoftObjectPath>()))
                    { var id = AddPart(ctx, sp); if (id != null) parts.Add(id); }
                var swaps = new List<object>();
                foreach (var m in o.GetOrDefault<FStructFallback[]>("VariantMaterials", Array.Empty<FStructFallback>()))
                {
                    var from = AssetName(m.GetOrDefault<FSoftObjectPath>("MaterialToSwap"));
                    var to = AddMaterial(ctx, m.GetOrDefault<FSoftObjectPath>("OverrideMaterial"));
                    if (to != null) swaps.Add(new { from, to, index = m.GetOrDefault<int>("MaterialOverrideIndex") });
                }
                var prms = new List<object>();
                foreach (var m in o.GetOrDefault<FStructFallback[]>("VariantMaterialParams", Array.Empty<FStructFallback>()))
                {
                    var targets = m.GetOrDefault<FSoftObjectPath[]>("MaterialsToAlter", Array.Empty<FSoftObjectPath>()).Select(AssetName).ToList();
                    var textures = new Dictionary<string, string>();
                    foreach (var t in m.GetOrDefault<FStructFallback[]>("TextureParams", Array.Empty<FStructFallback>()))
                    {
                        var f = AddTexture(ctx, t.GetOrDefault<FSoftObjectPath>("Value"), t.GetOrDefault<FName>("ParamName").Text);
                        if (f != null) textures[t.GetOrDefault<FName>("ParamName").Text] = f;
                    }
                    var colors = new Dictionary<string, float[]>();
                    foreach (var c in m.GetOrDefault<FStructFallback[]>("ColorParams", Array.Empty<FStructFallback>()))
                    { var col = c.GetOrDefault<FLinearColor>("Value"); colors[c.GetOrDefault<FName>("ParamName").Text] = new[] { col.R, col.G, col.B, col.A }; }
                    var floats = new Dictionary<string, float>();
                    foreach (var c in m.GetOrDefault<FStructFallback[]>("FloatParams", Array.Empty<FStructFallback>()))
                        floats[c.GetOrDefault<FName>("ParamName").Text] = c.GetOrDefault<float>("Value");
                    prms.Add(new { materials = targets, textures, colors, floats });
                }
                options.Add(new
                {
                    name = o.GetOrDefault<FText>("VariantName")?.Text ?? "",
                    tag = o.GetOrDefault<FGameplayTag>("CustomizationVariantTag").TagName.Text,
                    isDefault = o.GetOrDefault<bool>("bIsDefault"),
                    parts, swaps, @params = prms,
                });
            }
            variants.Add(new
            {
                kind = v.ExportType,
                channel = v.GetOrDefault<FText>("VariantChannelName")?.Text ?? "",
                tag = v.GetOrDefault<FGameplayTag>("VariantChannelTag").TagName.Text,
                options,
            });
        }

        return new
        {
            id = cid, file,
            name = item.GetOrDefault<FText>("ItemName")?.Text ?? cid,
            gender = EnumName(item, "Gender", ""),
            baseParts, parts = ctx.Parts, materials = ctx.Materials, variants,
            warnings = ctx.Warnings,
        };
    }

    static string? EnumName(IPropertyHolder o, string name, string? dflt)
    {
        var v = o.Properties.FirstOrDefault(p => p.Name.Text == name)?.Tag?.GenericValue?.ToString();
        return v == null ? dflt : v.Split("::").Last();
    }

    static string AssetName(FSoftObjectPath p) { var t = p.AssetPathName.Text; var i = t.LastIndexOf('.'); return i >= 0 ? t[(i + 1)..] : t; }
    static bool IsNull(FSoftObjectPath p) => string.IsNullOrEmpty(p.AssetPathName.Text) || p.AssetPathName.Text == "None";

    static string? AddPart(Ctx ctx, FSoftObjectPath sp)
    {
        if (IsNull(sp)) return null;
        var id = AssetName(sp);
        if (ctx.Parts.ContainsKey(id)) return id;
        try
        {
            var part = sp.Load(ctx.Provider);
            var type = EnumName(part, "CharacterPartType", "Head"); // Head is enum value 0, so it is never written to the asset
            var meshPath = part.GetOrDefault<FSoftObjectPath>("SkeletalMesh");
            string? meshFile = null; var slots = new List<object>();
            if (!IsNull(meshPath) && meshPath.Load(ctx.Provider) is USkeletalMesh mesh)
            {
                meshFile = AddMesh(ctx, mesh);
                foreach (var sm in mesh.SkeletalMaterials)
                {
                    string? mat = null;
                    try { if (sm.MaterialInterface?.Load<UMaterialInterface>() is { } mi) mat = AddMaterial(ctx, mi); } catch (Exception e) { ctx.Warnings.Add($"{id} slot material: {e.Message}"); }
                    slots.Add(new { slot = (sm.MaterialSlotName?.Text ?? ""), material = mat });
                }
            }
            var overrides = new List<object>();
            foreach (var o in part.GetOrDefault<FStructFallback[]>("MaterialOverrides", Array.Empty<FStructFallback>()))
            {
                var m = AddMaterial(ctx, o.GetOrDefault<FSoftObjectPath>("OverrideMaterial"));
                if (m != null) overrides.Add(new { index = o.GetOrDefault<int>("MaterialOverrideIndex"), material = m });
            }
            string? hatType = null;
            try { var ad = part.GetOrDefault<FPackageIndex?>("AdditionalData")?.Load(); if (ad != null) hatType = EnumName(ad, "HatType", null); } catch { }
            ctx.Parts[id] = new { id, type, mesh = meshFile, slots, overrides, hatType };
            return id;
        }
        catch (Exception e) { ctx.Warnings.Add($"part {id}: {e.Message}"); return null; }
    }

    static string? AddMesh(Ctx ctx, USkeletalMesh mesh)
    {
        if (ctx.Meshes.TryGetValue(mesh.Name, out var f)) return f;
        var session = new ExportSession();
        session.Add(mesh);
        var results = session.RunAsync(Path.Combine(ctx.Out, "_export"), new ExportOptions(meshFormat: EMeshFormat.Gltf2, meshQuality: EMeshQuality.Highest, exportMaterials: false, exportMorphTargets: false, socketFormat: ESocketFormat.None)).GetAwaiter().GetResult();
        var r = results.FirstOrDefault();
        if (r == null || !r.Success || r.DiskFilePaths == null || r.DiskFilePaths.Count == 0) throw new Exception("mesh export failed: " + (r?.Error?.Message ?? "no result"));
        var src = r.DiskFilePaths.First(p => p.EndsWith(".glb", StringComparison.OrdinalIgnoreCase));
        var rel = "mesh/" + mesh.Name + ".glb";
        File.Copy(src, Path.Combine(ctx.Out, rel), true);
        try { Directory.Delete(Path.Combine(ctx.Out, "_export"), true); } catch { }
        ctx.Meshes[mesh.Name] = rel;
        return rel;
    }

    static string? AddMaterial(Ctx ctx, FSoftObjectPath sp)
    {
        if (IsNull(sp)) return null;
        try { return sp.Load(ctx.Provider) is UMaterialInterface mi ? AddMaterial(ctx, mi) : null; }
        catch (Exception e) { ctx.Warnings.Add($"material {AssetName(sp)}: {e.Message}"); return null; }
    }

    static string AddMaterial(Ctx ctx, UMaterialInterface mi)
    {
        if (ctx.Materials.ContainsKey(mi.Name)) return mi.Name;
        ctx.Materials[mi.Name] = new { }; // guard against recursion
        // walk the instance chain ourselves: the instance's own parameters win, parents fill in, the base UMaterial's defaults are ignored
        var texParams = new Dictionary<string, UTexture>(StringComparer.OrdinalIgnoreCase);
        var colors = new Dictionary<string, float[]>(StringComparer.OrdinalIgnoreCase);
        var scalars = new Dictionary<string, float>(StringComparer.OrdinalIgnoreCase);
        string? baseMaterial = null; var chain = new List<string>();
        UMaterialInterface? cur = mi; int guard = 0;
        while (cur != null && guard++ < 12)
        {
            if (cur is UMaterialInstanceConstant mic)
            {
                foreach (var t in mic.TextureParameterValues) { var n = t.Name; if (texParams.ContainsKey(n)) continue; try { if (t.ParameterValue?.Load<UTexture>() is { } tex) texParams[n] = tex; } catch { } }
                foreach (var v in mic.VectorParameterValues) { var n = v.Name; if (colors.ContainsKey(n)) continue; if (v.ParameterValue is not { } c) continue; colors[n] = new[] { c.R, c.G, c.B, c.A }; }
                foreach (var v in mic.ScalarParameterValues) { var n = v.Name; if (scalars.ContainsKey(n)) continue; scalars[n] = v.ParameterValue; }
                chain.Add(cur.Name);
                UMaterialInterface? parent = null; try { parent = mic.Parent?.Load<UMaterialInterface>(); } catch { }
                cur = parent;
            }
            else { baseMaterial = cur.Name; break; }
        }
        var textures = new Dictionary<string, string>();
        foreach (var (name, tex) in texParams)
        {
            if (!(ReDiffuse.IsMatch(name) || ReNormals.IsMatch(name) || ReSpec.IsMatch(name) || ReEmissive.IsMatch(name) || name is "M" or "Mask" or "Masks" or "SkinFX_Mask")) continue;
            try { var f = AddTexture(ctx, tex, name); if (f != null) textures[name] = f; }
            catch (Exception e) { ctx.Warnings.Add($"texture {name} of {mi.Name}: {e.Message}"); }
        }
        ctx.Materials[mi.Name] = new { name = mi.Name, baseMaterial, chain, textures, colors, scalars };
        return mi.Name;
    }

    static string? AddTexture(Ctx ctx, FSoftObjectPath sp, string paramName)
    {
        if (IsNull(sp)) return null;
        try { return sp.Load(ctx.Provider) is UTexture t ? AddTexture(ctx, t, paramName) : null; }
        catch (Exception e) { ctx.Warnings.Add($"texture {AssetName(sp)}: {e.Message}"); return null; }
    }

    static string? AddTexture(Ctx ctx, UTexture tex, string paramName)
    {
        if (ctx.Textures.TryGetValue(tex.Name, out var f)) return f;
        var opts = new ExportOptions();
        var ct = tex.Decode(MaxTex, opts); if (ct == null) return null;
        var bytes = ct.Encode(opts, out _);
        var rel = "tex/" + tex.Name + ".png";
        File.WriteAllBytes(Path.Combine(ctx.Out, rel), bytes);
        ctx.Textures[tex.Name] = rel;
        // Fortnite SpecularMasks: R specular, G metallic, B roughness -> glTF-style ORM (R unused, G roughness, B metallic)
        if (ReSpec.IsMatch(paramName) || tex.Name.EndsWith("_S", StringComparison.OrdinalIgnoreCase))
        {
            try
            {
                using var bmp = SKBitmap.Decode(bytes).Copy(SKColorType.Rgba8888);
                var span = bmp.GetPixelSpan();
                // roughness lifted a little: the game's own shading reads softer than a plain PBR view
                unsafe { fixed (byte* b0 = span) { for (int i = 0; i < span.Length; i += 4) { var g = b0[i + 1]; var r = b0[i + 2]; b0[i] = 255; b0[i + 1] = (byte)Math.Min(255, 56 + r * 0.8); b0[i + 2] = g; b0[i + 3] = 255; } } }
                using var img = SKImage.FromBitmap(bmp); using var data = img.Encode(SKEncodedImageFormat.Png, 90);
                File.WriteAllBytes(Path.Combine(ctx.Out, "tex/" + tex.Name + "_orm.png"), data.ToArray());
            }
            catch (Exception e) { ctx.Warnings.Add($"orm {tex.Name}: {e.Message}"); }
        }
        return rel;
    }
}

sealed class StderrSink : Serilog.Core.ILogEventSink
{
    public void Emit(Serilog.Events.LogEvent e) { Console.Error.WriteLine($"[{e.Level}] {e.RenderMessage()}{(e.Exception != null ? " :: " + e.Exception.Message : "")}"); }
}
