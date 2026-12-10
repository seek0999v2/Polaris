using CUE4Parse.UE4.Objects.GameplayTags;
using CUE4Parse.UE4.Assets.Objects.Properties;
// Polaris map miner: reads actor positions out of the installed Fortnite paks with CUE4Parse.
//   mapmine scan    <paks> <usmap> <aes.json>                  -> lists world-partition map folders by cell count
//   mapmine extract <paks> <usmap> <aes.json> <mapRegex> <out.jsonl>   (regex over umap paths, so EDL overlays of the map are included)
//   mapmine find    <paks> <usmap> <aes.json> <regex>              -> lists matching file paths
//   mapmine tex     <paks> <usmap> <aes.json> <regex> <outDir>     -> exports matching textures as PNG
// aes.json is the body of https://fortnite-api.com/v2/aes
using System.Text.Json;
using CUE4Parse.Compression;
using CUE4Parse.Encryption.Aes;
using CUE4Parse.FileProvider;
using CUE4Parse.FileProvider.Objects;
using CUE4Parse.MappingsProvider.Usmap;
using CUE4Parse_Conversion.Options;
using CUE4Parse.UE4.Assets.Exports;
using CUE4Parse.UE4.Objects.Core.Math;
using CUE4Parse.UE4.Objects.Core.Misc;
using CUE4Parse.UE4.Objects.UObject;
using CUE4Parse.UE4.Versions;
using CUE4Parse.UE4.Assets.Exports.Texture;
using CUE4Parse_Conversion.Textures;
using SkiaSharp;
using System.Text.RegularExpressions;

// an argument of the form @file is replaced by that file's non-empty lines (long path lists, long regexes)
args = args.SelectMany(a => a.StartsWith('@') && File.Exists(a[1..]) ? File.ReadAllLines(a[1..]).Where(l => l.Trim().Length > 0).Select(l => l.Trim()).ToArray() : new[] { a }).ToArray();
if (args.Length < 4) { Console.Error.WriteLine("usage: mapmine scan|extract <paks> <usmap> <aes.json> [mapPrefix out.jsonl]"); return 2; }
var (mode, paks, usmap, aesPath) = (args[0], args[1], args[2], args[3]);

try {
    var oo = Environment.GetEnvironmentVariable("OODLE_DLL");
    if (!string.IsNullOrEmpty(oo)) OodleHelper.Initialize(oo);
    else {
        var old = Path.Combine(AppContext.BaseDirectory, OodleHelper.OODLE_NAME_OLD);
        if (!File.Exists(old)) { using var http = new HttpClient(); await OodleHelper.DownloadOodleDllFromOodleUEAsync(http, old); }
        OodleHelper.Initialize(old);
    }
} catch (Exception e) { Console.Error.WriteLine("oodle: " + e.Message); }
try { if (ZlibHelper.DownloadDll()) ZlibHelper.Initialize(); } catch (Exception e) { Console.Error.WriteLine("zlib: " + e.Message); }

Serilog.Log.Logger = new Serilog.LoggerConfiguration().MinimumLevel.Warning().WriteTo.Sink(new StderrSink()).CreateLogger();
var provider = new DefaultFileProvider(paks, SearchOption.AllDirectories, new VersionContainer(Enum.Parse<EGame>(Environment.GetEnvironmentVariable("UE_GAME") ?? "GAME_UE5_LATEST")));
provider.MappingsContainer = new FileUsmapTypeMappingsProvider(usmap, StringComparer.OrdinalIgnoreCase);
Console.Error.WriteLine($"game: {provider.Versions.Game}  oodle: {(OodleHelper.Instance != null ? "ok" : "MISSING")}");
// Fortnite streams most cosmetic meshes on demand (IAS). Mount the .uondemandtoc files against Epic's CDN; chunks cache locally.
var iasHost = Environment.GetEnvironmentVariable("IAS_HOST") ?? "https://download.epicgames.com";
if (iasHost != "off") {
    var iasCache = Environment.GetEnvironmentVariable("IAS_CACHE") ?? Path.Combine(Path.GetTempPath(), "polaris-ias");
    Directory.CreateDirectory(iasCache);
    provider.OnDemandOptions = new CUE4Parse.UE4.IO.IoStoreOnDemandOptions { ChunkHostUri = new Uri(iasHost, UriKind.Absolute), ChunkCacheDirectory = new DirectoryInfo(iasCache), Timeout = TimeSpan.FromSeconds(60) };
}
provider.Initialize();

using (var doc = JsonDocument.Parse(File.ReadAllText(aesPath))) {
    var data = doc.RootElement.GetProperty("data");
    var keys = new List<KeyValuePair<FGuid, FAesKey>> { new(new FGuid(), new FAesKey(data.GetProperty("mainKey").GetString()!)) };
    if (data.TryGetProperty("dynamicKeys", out var dyn))
        foreach (var k in dyn.EnumerateArray())
            keys.Add(new(new FGuid(k.GetProperty("pakGuid").GetString()!), new FAesKey(k.GetProperty("key").GetString()!)));
    provider.SubmitKeys(keys);
}
try { provider.PostMount(); } catch (Exception e) { Console.Error.WriteLine("postmount: " + e.Message); }
Console.Error.WriteLine($"mounted: {provider.MountedVfs.Count}  unloaded(encrypted/unknown key): {provider.UnloadedVfs.Count}");
foreach (var u in provider.UnloadedVfs) Console.Error.WriteLine($"  unloaded: {u.Name}  guid={u.EncryptionKeyGuid}  files={u.FileCount}");
Console.Error.WriteLine($"files: {provider.Files.Count}");

if (mode == "dump") {
    foreach (var p in args.Skip(4)) {
        try {
            var pkg = provider.LoadPackage(p);
            Console.WriteLine($"## {p}  ({pkg.GetType().Name})");
            foreach (var exp in pkg.GetExports().Take(60)) Console.WriteLine($"  {exp.ExportType}  {exp.Name}  props={exp.Properties.Count}  outer={exp.Outer?.Name}");
        } catch (Exception e) { Console.WriteLine("## " + p + " FAIL " + e.GetType().Name + ": " + e.Message); Console.WriteLine(string.Join(Environment.NewLine, (e.StackTrace ?? "").Split((char)10).Take(6))); }
    }
    return 0;
}
if (mode == "props") {
    var mapRe2 = new Regex(args[4]); var clsRe = new Regex(args[5]); int lim = args.Length > 6 ? int.Parse(args[6]) : 3;
    var shown = new Dictionary<string, int>();
    foreach (var f in provider.Files.Keys.Where(k => k.EndsWith(".umap", StringComparison.OrdinalIgnoreCase) && mapRe2.IsMatch(k))) {
        CUE4Parse.UE4.Assets.IPackage pkg; try { pkg = provider.LoadPackage(f); } catch { continue; }
        var exports = pkg.GetExports().ToList();
        foreach (var exp in exports) {
            if (!clsRe.IsMatch(exp.ExportType)) continue;
            shown.TryGetValue(exp.ExportType, out var n); if (n >= lim) continue; shown[exp.ExportType] = n + 1;
            Console.WriteLine($"## {exp.ExportType} {exp.Name} @ {f}");
            foreach (var pr in exp.Properties) Console.WriteLine($"   {pr.Name} ({pr.PropertyType}) = {pr.Tag}");
            foreach (var comp in exports.Where(e => e.Outer?.Name == exp.Name)) {
                Console.WriteLine($"   > component {comp.ExportType} {comp.Name}");
                foreach (var pr in comp.Properties) Console.WriteLine($"       {pr.Name} ({pr.PropertyType}) = {pr.Tag}");
            }
        }
    }
    return 0;
}
if (mode == "json") {
    foreach (var p in args.Skip(4)) {
        try { var pkg = provider.LoadPackage(p); Console.WriteLine("## " + p); Console.WriteLine(Newtonsoft.Json.JsonConvert.SerializeObject(pkg.GetExports(), Newtonsoft.Json.Formatting.Indented)); }
        catch (Exception e) { Console.WriteLine("## " + p + " FAIL " + e.Message.Split((char)10)[0]); }
    }
    return 0;
}
if (mode == "parents") {
    var names = File.ReadAllLines(args[4]).Where(l => l.Length > 0).ToList();
    var byName = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
    foreach (var k in provider.Files.Keys) { if (!k.EndsWith(".uasset", StringComparison.OrdinalIgnoreCase) || k.Contains("/L10N/")) continue; var fn = Path.GetFileNameWithoutExtension(k); if (!byName.ContainsKey(fn)) byName[fn] = k; }
    int n = 0;
    foreach (var cls in names) {
        var baseName = cls.EndsWith("_C") ? cls[..^2] : cls;
        if (!byName.TryGetValue(baseName, out var file)) { Console.WriteLine(JsonSerializer.Serialize(new { cls, chain = new string[0] })); continue; }
        var chain = new List<string>();
        try {
            var pkg = provider.LoadPackage(file);
            var st = pkg.GetExports().OfType<UStruct>().FirstOrDefault(e => e.Name == cls) ?? pkg.GetExports().OfType<UStruct>().FirstOrDefault();
            int guard = 0;
            while (st != null && guard++ < 40) {
                var sup = st.SuperStruct; if (sup == null || sup.IsNull) break;
                chain.Add(sup.Name);
                UStruct? next = null; try { next = sup.Load() as UStruct; } catch { }
                st = next;
            }
        } catch (Exception e) { chain.Add("ERR:" + e.Message.Split((char)10)[0]); }
        Console.WriteLine(JsonSerializer.Serialize(new { cls, file, chain }));
        if (++n % 500 == 0) Console.Error.WriteLine($"parents {n}/{names.Count}");
    }
    return 0;
}
if (mode == "outfit" || mode == "serve") {
    // outfit <cid> <outDir>: one export. serve: JSON lines on stdin {"cid":"...","out":"..."} -> one JSON line per request on stdout.
    async Task<string> One(string cid, string outDir) {
        try { Directory.CreateDirectory(outDir); var m = await Outfit.Export(provider, cid, outDir); var js = JsonSerializer.Serialize(m); File.WriteAllText(Path.Combine(outDir, "manifest.json"), js); return JsonSerializer.Serialize(new { ok = true, cid, manifest = Path.Combine(outDir, "manifest.json") }); }
        catch (Exception e) { return JsonSerializer.Serialize(new { ok = false, cid, error = e.Message.Split((char)10)[0] }); }
    }
    if (mode == "outfit") { Console.WriteLine(await One(args[4], args[5])); return 0; }
    Console.WriteLine(JsonSerializer.Serialize(new { ready = true, files = provider.Files.Count }));
    string? line;
    while ((line = Console.ReadLine()) != null) {
        line = line.Trim(); if (line.Length == 0) continue; if (line == "quit") break;
        try { using var req = JsonDocument.Parse(line); Console.WriteLine(await One(req.RootElement.GetProperty("cid").GetString()!, req.RootElement.GetProperty("out").GetString()!)); }
        catch (Exception e) { Console.WriteLine(JsonSerializer.Serialize(new { ok = false, error = e.Message })); }
        Console.Out.Flush();
    }
    return 0;
}
if (mode == "find") {
    var re = new Regex(args[4], RegexOptions.IgnoreCase);
    foreach (var f in provider.Files.Keys.Where(k => re.IsMatch(k)).OrderBy(k => k).Take(int.TryParse(Environment.GetEnvironmentVariable("FIND_MAX"), out var fm) ? fm : 400)) Console.WriteLine(f);
    return 0;
}
if (mode == "tex") {
    var re = new Regex(args[4], RegexOptions.IgnoreCase); Directory.CreateDirectory(args[5]); int n = 0;
    foreach (var (p, f) in provider.Files.Where(kv => re.IsMatch(kv.Key) && kv.Key.EndsWith(".uasset", StringComparison.OrdinalIgnoreCase))) {
        try {
            var pkg = provider.LoadPackage(f);
            foreach (var tex in pkg.GetExports().OfType<UTexture2D>()) {
                var opts = new ExportOptions(); var ct = tex.Decode(opts); if (ct == null) continue;
                var bytes = ct.Encode(opts, out var ext);
                // TEX_SIZE=144 resizes every export to a square of that size (marker and sprite icons need no other tooling)
                if (int.TryParse(Environment.GetEnvironmentVariable("TEX_SIZE"), out var ts) && ts > 0) {
                    using var bmp = SKBitmap.Decode(bytes);
                    if (bmp != null && (bmp.Width != ts || bmp.Height != ts)) {
                        using var rs = bmp.Resize(new SKImageInfo(ts, ts, SKColorType.Rgba8888, SKAlphaType.Premul), SKFilterQuality.High);
                        if (rs != null) { using var img = SKImage.FromBitmap(rs); using var dat = img.Encode(SKEncodedImageFormat.Png, 100); bytes = dat.ToArray(); }
                    }
                }
                var outFile = Path.Combine(args[5], tex.Name + ".png"); File.WriteAllBytes(outFile, bytes); n++;
                Console.WriteLine($"{ct.Width}x{ct.Height}  {outFile}  <- {p}");
            }
        } catch (Exception e) { Console.Error.WriteLine($"skip {p}: {e.Message.Split((char)10)[0]}"); }
    }
    Console.Error.WriteLine($"exported {n} textures"); return 0;
}

var umaps = provider.Files.Where(f => f.Key.EndsWith(".umap", StringComparison.OrdinalIgnoreCase)).ToList();
if (mode == "scan") {
    var groups = umaps.Where(f => f.Key.Contains("/_Generated_/")).GroupBy(f => f.Key[..f.Key.IndexOf("/_Generated_/", StringComparison.Ordinal)]).OrderByDescending(g => g.Count()).Take(40);
    foreach (var g in groups) Console.WriteLine($"{g.Count(),6}  {g.Key}");
    return 0;
}

var mapRe = new Regex(args[4], RegexOptions.IgnoreCase); var outPath = args[5];
var targets = umaps.Where(f => mapRe.IsMatch(f.Key)).ToList();
Console.Error.WriteLine($"umaps under prefix: {targets.Count}");
using var w = new StreamWriter(outPath);
int done = 0, actors = 0, noloc = 0; var classHist = new Dictionary<string, int>();
foreach (var (path, file) in targets) {
    try {
        var pkg = provider.LoadPackage(file);
        var exports = pkg.GetExports().ToList();
        var byOuter = new Dictionary<string, List<UObject>>();
        foreach (var e in exports) { var on = e.Outer?.Name.Text; if (on == null) continue; if (!byOuter.TryGetValue(on, out var l)) byOuter[on] = l = new List<UObject>(); l.Add(e); }
        foreach (var exp in exports) {
            if (exp.Outer?.Name.Text != "PersistentLevel") continue;
            if (exp.ExportType is "Level" or "Model" or "FortWorldSettings" or "WorldPartitionMiniMap" or "WorldDataLayers" or "LevelInstanceEditorInstanceActor") continue;
            FVector? loc = null; string how = "root";
            UObject? rootObj = null; try { rootObj = exp.GetOrDefault<FPackageIndex?>("RootComponent")?.Load(); } catch { }
            if (rootObj != null) loc = rootObj.GetOrDefault<FVector?>("RelativeLocation");
            byOuter.TryGetValue(exp.Name, out var comps);
            if (loc == null && comps != null) foreach (var c in comps) { var l = c.GetOrDefault<FVector?>("RelativeLocation"); if (l != null) { loc = l; how = "comp:" + c.Name; break; } }
            FVector? end = null; string? label = null; string? tags = null; Dictionary<string, double[]>? vecs = null;
            foreach (var pr in exp.Properties) {
                var n = pr.Name.Text;
                if (pr.Tag is TextProperty tp) { label ??= tp.Value?.Text; }
                else if (pr.Tag is StructProperty sp) {
                    if (sp.Value?.StructType is FGameplayTagContainer gtc) tags = string.Join(",", gtc.GameplayTags.Select(t => t.TagName.Text));
                    else if (sp.Value?.StructType is FVector v) { if (n.EndsWith("EndLocation") && n.StartsWith("Initial")) end = v; else if (loc == null && n.Contains("Location")) { loc = v; how = "prop:" + n; }
                        if (n.Contains("Location")) { vecs ??= new Dictionary<string, double[]>(); vecs[n] = new double[] { v.X, v.Y, v.Z }; } }
                }
            }
            if (comps != null) foreach (var c in comps) { if (label != null) break; foreach (var pr in c.Properties) if (pr.Tag is TextProperty tp2 && pr.Name.Text == "PlayerFacingName") { label = tp2.Value?.Text; break; } }
            var cls = exp.ExportType;
            classHist[cls] = classHist.GetValueOrDefault(cls) + 1;
            if (loc == null) noloc++;
            w.WriteLine(JsonSerializer.Serialize(new { cls, name = exp.Name, path, x = loc?.X, y = loc?.Y, z = loc?.Z, how, ex = end?.X, ey = end?.Y, ez = end?.Z, label, tags, vecs }, new JsonSerializerOptions { DefaultIgnoreCondition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull }));
            actors++;
        }
    } catch (Exception e) { Console.Error.WriteLine($"skip {path}: {e.Message.Split('\n')[0]}"); }
    if (++done % 200 == 0) Console.Error.WriteLine($"{done}/{targets.Count} maps, {actors} actors ({noloc} without location)");
}
Console.Error.WriteLine($"done: {done} maps, {actors} actors ({noloc} without location)");
foreach (var kv in classHist.OrderByDescending(k => k.Value).Take(150)) Console.WriteLine($"{kv.Value,7}  {kv.Key}");
return 0;
