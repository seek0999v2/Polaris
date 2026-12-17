using CUE4Parse.UE4.Objects.GameplayTags;
using CUE4Parse.UE4.Assets.Objects.Properties;
// Polaris exporter: reads the installed Fortnite paks with CUE4Parse.
//   mapmine scan    <paks> <usmap> <aes.json>                        -> world-partition map folders by cell count
//   mapmine extract <paks> <usmap> <aes.json> <mapRegex> <out.jsonl>  -> every actor of the matching umaps
//   mapmine find    <paks> <usmap> <aes.json> <regex>                 -> matching file paths
//   mapmine json    <paks> <usmap> <aes.json> <pkg>...                -> package exports as JSON ("## path" sections)
//   mapmine tex     <paks> <usmap> <aes.json> <regex> <outDir>        -> matching textures as PNG
//   mapmine batch   <paks> <usmap> <aes.json>                         -> mounts once, then runs one command per JSON line on stdin:
//        {"id":1,"args":["find","<regex>"],"out":"<file for stdout>","env":{"TEX_SIZE":"144"}}  ->  {"id":1,"ok":true,"ms":123}
// aes.json is the body of https://fortnite-api.com/v2/aes. An argument of the form @file is replaced by that file's lines.
using System.Diagnostics;
using System.Text;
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

static string[] Expand(string[] a) => a.SelectMany(x => x.StartsWith('@') && File.Exists(x[1..]) ? File.ReadAllLines(x[1..]).Where(l => l.Trim().Length > 0).Select(l => l.Trim()).ToArray() : new[] { x }).ToArray();
args = Expand(args);
if (args.Length < 4) { Console.Error.WriteLine("usage: mapmine <mode> <paks> <usmap> <aes.json> [args]"); return 2; }
var (mode, paks, usmap, aesPath) = (args[0], args[1], args[2], args[3]);
var startedAt = Stopwatch.StartNew();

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
// Fortnite keeps part of its content in on-demand containers (IAS), including older seasons' sprite tables. Their TOCs are
// fetched from Epic's CDN once (about 500 MB, cached in IAS_CACHE); IAS_HOST=off skips them.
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
Console.Error.WriteLine($"mounted: {provider.MountedVfs.Count}  unloaded(encrypted/unknown key): {provider.UnloadedVfs.Count}  in {startedAt.ElapsedMilliseconds} ms");
foreach (var u in provider.UnloadedVfs) Console.Error.WriteLine($"  unloaded: {u.Name}  guid={u.EncryptionKeyGuid}  files={u.FileCount}");
Console.Error.WriteLine($"files: {provider.Files.Count}");
if (Environment.GetEnvironmentVariable("MM_MEMSTAT") == "1") {
    var me = Process.GetCurrentProcess(); var before = me.PrivateMemorySize64;
    GC.Collect(2, GCCollectionMode.Aggressive, true, true); GC.WaitForPendingFinalizers(); me.Refresh();
    Console.Error.WriteLine($"memstat: private {before / 1048576} MB -> {me.PrivateMemorySize64 / 1048576} MB after GC, managed heap {GC.GetTotalMemory(false) / 1048576} MB, ws {me.WorkingSet64 / 1048576} MB");
    foreach (var g in provider.MountedVfs.OrderByDescending(v => v.FileCount).Take(12)) Console.Error.WriteLine($"memstat: {g.FileCount,9} files  {g.Name}");
    Console.Error.WriteLine($"memstat: {provider.MountedVfs.Count} containers, ondemand={provider.MountedVfs.Count(v => v.Name.Contains("ondemand", StringComparison.OrdinalIgnoreCase))}");
}
// MM_THREADS caps the threads (Polaris's Ask uses 2, so a running game keeps the CPU)
var par = new ParallelOptions { MaxDegreeOfParallelism = int.TryParse(Environment.GetEnvironmentVariable("MM_THREADS"), out var mmt) && mmt > 0 ? mmt : Math.Max(2, Environment.ProcessorCount - 1) };

if (mode == "batch") {
    Console.WriteLine(JsonSerializer.Serialize(new { ready = true, files = provider.Files.Count, ms = startedAt.ElapsedMilliseconds })); Console.Out.Flush();
    string? line;
    while ((line = Console.ReadLine()) != null) {
        line = line.Trim(); if (line.Length == 0) continue; if (line == "exit") break;
        var sw = Stopwatch.StartNew(); int id = 0;
        try {
            using var req = JsonDocument.Parse(line); var root = req.RootElement;
            id = root.GetProperty("id").GetInt32();
            var cargs = Expand(root.GetProperty("args").EnumerateArray().Select(x => x.GetString()!).ToArray());
            var outFile = root.TryGetProperty("out", out var of) && of.ValueKind == JsonValueKind.String ? of.GetString() : null;
            if (outFile == null) throw new Exception("batch request needs \"out\"");
            if (root.TryGetProperty("env", out var env) && env.ValueKind == JsonValueKind.Object) foreach (var p in env.EnumerateObject()) Environment.SetEnvironmentVariable(p.Name, p.Value.ValueKind == JsonValueKind.Null ? null : p.Value.GetString());
            // a command can lower or raise the thread count (Polaris reads with 2 while Fortnite is open)
            par.MaxDegreeOfParallelism = int.TryParse(Environment.GetEnvironmentVariable("MM_THREADS"), out var ct) && ct > 0 ? ct : Math.Max(2, Environment.ProcessorCount - 1);
            int code;
            using (var w = new StreamWriter(outFile, false, new UTF8Encoding(false))) code = RunMode(cargs, w);
            Console.WriteLine(JsonSerializer.Serialize(new { id, ok = code == 0, code, ms = sw.ElapsedMilliseconds }));
        } catch (Exception e) { Console.WriteLine(JsonSerializer.Serialize(new { id, ok = false, error = e.Message.Split('\n')[0], ms = sw.ElapsedMilliseconds })); }
        Console.Out.Flush();
    }
    return 0;
}
return RunMode(new[] { mode }.Concat(args.Skip(4)).ToArray(), Console.Out);

// One command against the mounted provider. a[0] is the mode, the rest its arguments; o receives what used to be stdout.
int RunMode(string[] a, TextWriter o) {
    var m = a[0];
    if (m == "dump") {
        foreach (var p in a.Skip(1)) {
            try {
                var pkg = provider.LoadPackage(p);
                o.WriteLine($"## {p}  ({pkg.GetType().Name})");
                foreach (var exp in pkg.GetExports().Take(60)) o.WriteLine($"  {exp.ExportType}  {exp.Name}  props={exp.Properties.Count}  outer={exp.Outer?.Name}");
            } catch (Exception e) { o.WriteLine("## " + p + " FAIL " + e.GetType().Name + ": " + e.Message); o.WriteLine(string.Join(Environment.NewLine, (e.StackTrace ?? "").Split((char)10).Take(6))); }
        }
        return 0;
    }
    if (m == "props") {
        var mapRe2 = new Regex(a[1]); var clsRe = new Regex(a[2]); int lim = a.Length > 3 ? int.Parse(a[3]) : 3;
        var shown = new Dictionary<string, int>();
        foreach (var f in provider.Files.Keys.Where(k => k.EndsWith(".umap", StringComparison.OrdinalIgnoreCase) && mapRe2.IsMatch(k))) {
            CUE4Parse.UE4.Assets.IPackage pkg; try { pkg = provider.LoadPackage(f); } catch { continue; }
            var exports = pkg.GetExports().ToList();
            foreach (var exp in exports) {
                if (!clsRe.IsMatch(exp.ExportType)) continue;
                shown.TryGetValue(exp.ExportType, out var n); if (n >= lim) continue; shown[exp.ExportType] = n + 1;
                o.WriteLine($"## {exp.ExportType} {exp.Name} @ {f}");
                foreach (var pr in exp.Properties) o.WriteLine($"   {pr.Name} ({pr.PropertyType}) = {pr.Tag}");
                foreach (var comp in exports.Where(e => e.Outer?.Name == exp.Name)) {
                    o.WriteLine($"   > component {comp.ExportType} {comp.Name}");
                    foreach (var pr in comp.Properties) o.WriteLine($"       {pr.Name} ({pr.PropertyType}) = {pr.Tag}");
                }
            }
        }
        return 0;
    }
    if (m == "json") {
        // packages load in parallel, sections are written in the order asked
        var paths = a.Skip(1).ToArray();
        var texts = new string[paths.Length];
        Parallel.For(0, paths.Length, par, i => {
            var p = paths[i];
            try { var pkg = provider.LoadPackage(p); texts[i] = "## " + p + "\n" + Newtonsoft.Json.JsonConvert.SerializeObject(pkg.GetExports(), Newtonsoft.Json.Formatting.Indented); }
            catch (Exception e) { texts[i] = "## " + p + " FAIL " + e.Message.Split((char)10)[0]; }
        });
        foreach (var t in texts) o.WriteLine(t);
        return 0;
    }
    if (m == "parents") {
        var names = File.ReadAllLines(a[1]).Where(l => l.Length > 0).ToList();
        var byName = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        foreach (var k in provider.Files.Keys) { if (!k.EndsWith(".uasset", StringComparison.OrdinalIgnoreCase) || k.Contains("/L10N/")) continue; var fn = Path.GetFileNameWithoutExtension(k); if (!byName.ContainsKey(fn)) byName[fn] = k; }
        int n = 0;
        foreach (var cls in names) {
            var baseName = cls.EndsWith("_C") ? cls[..^2] : cls;
            if (!byName.TryGetValue(baseName, out var file)) { o.WriteLine(JsonSerializer.Serialize(new { cls, chain = new string[0] })); continue; }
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
            o.WriteLine(JsonSerializer.Serialize(new { cls, file, chain }));
            if (++n % 500 == 0) Console.Error.WriteLine($"parents {n}/{names.Count}");
        }
        return 0;
    }
    if (m == "outfit") {
        try { Directory.CreateDirectory(a[2]); var man = Outfit.Export(provider, a[1], a[2]).GetAwaiter().GetResult(); var js = JsonSerializer.Serialize(man); File.WriteAllText(Path.Combine(a[2], "manifest.json"), js); o.WriteLine(JsonSerializer.Serialize(new { ok = true, cid = a[1], manifest = Path.Combine(a[2], "manifest.json") })); }
        catch (Exception e) { o.WriteLine(JsonSerializer.Serialize(new { ok = false, cid = a[1], error = e.Message.Split((char)10)[0] })); }
        return 0;
    }
    if (m == "enum") {
        // an enum's values from the type mappings, e.g. EDeathCause (what killed a player, as replays store it)
        var maps = provider.MappingsContainer?.MappingsForGame;
        if (maps == null || !maps.Enums.TryGetValue(a[1], out var en)) { o.WriteLine("{\"none\":true}"); return 0; }
        foreach (var kv in en) o.WriteLine(JsonSerializer.Serialize(new { value = kv.Key, name = kv.Value }));
        return 0;
    }
    if (m == "audio") {
        // Sound for Polaris Studio: every sound wave in the given packages, written as stored (ogg, binka, rada, opus,
        // adpcm, wav...). a[1] = output folder, then package paths. One JSON line per wave.
        Directory.CreateDirectory(a[1]);
        foreach (var p in a.Skip(2)) {
            try {
                var pkg = provider.LoadPackage(p); var any = false;
                foreach (var exp in pkg.GetExports()) {
                    if (exp is not CUE4Parse.UE4.Assets.Exports.Sound.USoundWave sw) continue;
                    any = true;
                    CUE4Parse_Conversion.Sounds.SoundDecoder.Decode(sw, true, out var fmt, out var data);
                    if (data == null || data.Length == 0) { o.WriteLine(JsonSerializer.Serialize(new { path = p, name = sw.Name, format = fmt, error = "no data" })); continue; }
                    var f = Path.Combine(a[1], sw.Name + "." + (string.IsNullOrEmpty(fmt) ? "bin" : fmt.ToLowerInvariant()));
                    File.WriteAllBytes(f, data);
                    o.WriteLine(JsonSerializer.Serialize(new { path = p, name = sw.Name, format = fmt, bytes = data.Length, file = f }));
                }
                if (!any) o.WriteLine(JsonSerializer.Serialize(new { path = p, error = "no sound wave" }));
            } catch (Exception e) { o.WriteLine(JsonSerializer.Serialize(new { path = p, error = e.Message.Split((char)10)[0] })); }
        }
        return 0;
    }
    if (m == "strings") {
        // The game's English text (for Polaris's Ask): every string that contains all the words, with where it lives.
        // a[1] = the words, a[2] = how many at most. Loaded once per process, then kept.
        var words = a[1].ToLowerInvariant().Split(' ', StringSplitOptions.RemoveEmptyEntries);
        int max = a.Length > 2 && int.TryParse(a[2], out var mx) ? mx : 60, n = 0;
        var loc = ((IFileProvider)provider).LocalizedResources;
        if (loc.Count == 0) { provider.ChangeCulture("en"); loc = ((IFileProvider)provider).LocalizedResources; }
        foreach (var (ns, keys) in loc) {
            foreach (var (k, v) in keys) {
                if (string.IsNullOrEmpty(v)) continue;
                var lv = v.ToLowerInvariant();
                if (!words.All(w => lv.Contains(w))) continue;
                o.WriteLine(JsonSerializer.Serialize(new { ns, key = k, text = v.Length > 400 ? v[..400] + "…" : v }));
                if (++n >= max) return 0;
            }
        }
        if (n == 0) o.WriteLine("{\"none\":true}");
        return 0;
    }
    if (m == "find") {
        // a pattern can come from Polaris's Ask (written by the AI), so a runaway one gives up after 2 seconds per path
        var re = new Regex(a[1], RegexOptions.IgnoreCase | RegexOptions.Compiled, TimeSpan.FromSeconds(2));
        var max = int.TryParse(Environment.GetEnvironmentVariable("FIND_MAX"), out var fm) ? fm : 400;
        foreach (var f in provider.Files.Keys.AsParallel().WithDegreeOfParallelism(par.MaxDegreeOfParallelism).Where(k => re.IsMatch(k)).OrderBy(k => k).Take(max)) o.WriteLine(f);
        return 0;
    }
    if (m == "tex") {
        var re = new Regex(a[1], RegexOptions.IgnoreCase | RegexOptions.Compiled); Directory.CreateDirectory(a[2]); int n = 0;
        int.TryParse(Environment.GetEnvironmentVariable("TEX_SIZE"), out var ts);
        var hits = provider.Files.Where(kv => re.IsMatch(kv.Key) && kv.Key.EndsWith(".uasset", StringComparison.OrdinalIgnoreCase)).ToList();
        var olock = new object();
        Parallel.ForEach(hits, par, kv => {
            var (p, f) = (kv.Key, kv.Value);
            try {
                var pkg = provider.LoadPackage(f);
                foreach (var tex in pkg.GetExports().OfType<UTexture2D>()) {
                    var opts = new ExportOptions(); var ct = tex.Decode(opts); if (ct == null) continue;
                    var bytes = ct.Encode(opts, out var ext);
                    // TEX_SIZE=144 resizes every export to a square of that size (marker and sprite icons need no other tooling)
                    if (ts > 0) {
                        using var bmp = SKBitmap.Decode(bytes);
                        if (bmp != null && (bmp.Width != ts || bmp.Height != ts)) {
                            using var rs = bmp.Resize(new SKImageInfo(ts, ts, SKColorType.Rgba8888, SKAlphaType.Premul), SKFilterQuality.High);
                            if (rs != null) { using var img = SKImage.FromBitmap(rs); using var dat = img.Encode(SKEncodedImageFormat.Png, 100); bytes = dat.ToArray(); }
                        }
                    }
                    var outFile = Path.Combine(a[2], tex.Name + ".png"); File.WriteAllBytes(outFile, bytes);
                    lock (olock) { n++; o.WriteLine($"{ct.Width}x{ct.Height}  {outFile}  <- {p}"); }
                }
            } catch (Exception e) { lock (olock) Console.Error.WriteLine($"skip {p}: {e.Message.Split((char)10)[0]}"); }
        });
        Console.Error.WriteLine($"exported {n} textures"); return 0;
    }

    var umaps = provider.Files.Where(f => f.Key.EndsWith(".umap", StringComparison.OrdinalIgnoreCase)).ToList();
    if (m == "scan") {
        var groups = umaps.Where(f => f.Key.Contains("/_Generated_/")).GroupBy(f => f.Key[..f.Key.IndexOf("/_Generated_/", StringComparison.Ordinal)]).OrderByDescending(g => g.Count()).Take(40);
        foreach (var g in groups) o.WriteLine($"{g.Count(),6}  {g.Key}");
        return 0;
    }
    if (m != "extract") { Console.Error.WriteLine("unknown mode " + m); return 2; }

    var mapRe = new Regex(a[1], RegexOptions.IgnoreCase | RegexOptions.Compiled); var outPath = a[2];
    var targets = umaps.Where(f => mapRe.IsMatch(f.Key)).ToList();
    Console.Error.WriteLine($"umaps under prefix: {targets.Count}");
    using var w = new StreamWriter(outPath, false, new UTF8Encoding(false));
    int done = 0, actors = 0, noloc = 0; var classHist = new Dictionary<string, int>();
    var wlock = new object();
    var jsonOpts = new JsonSerializerOptions { DefaultIgnoreCondition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull };
    // MM_CELL_CACHE: a file of what each cell held last time, keyed by a hash of the cell's raw bytes (plus MM_CELL_SALT:
    // the mappings and exporter version). A patch changes a few hundred of the ~3,400 cells; only those are parsed again.
    // Hashing the stored bytes costs a fraction of parsing them, so an unchanged island reads in seconds.
    var cachePath = Environment.GetEnvironmentVariable("MM_CELL_CACHE"); var salt = Environment.GetEnvironmentVariable("MM_CELL_SALT") ?? "";
    var cache = new Dictionary<string, CellResult>(StringComparer.Ordinal);
    if (!string.IsNullOrEmpty(cachePath) && File.Exists(cachePath))
        foreach (var cl in File.ReadLines(cachePath)) { try { var c = JsonSerializer.Deserialize<CellResult>(cl); if (c?.p != null) cache[c.p] = c; } catch { } }
    var fresh = new System.Collections.Concurrent.ConcurrentBag<CellResult>(); int reused = 0;
    // cells load in parallel; each cell's lines are written together so the file stays grouped per map
    Parallel.ForEach(targets, par, kv => {
        var (path, file) = (kv.Key, kv.Value);
        var lines = new List<string>(); var hist = new Dictionary<string, int>(); int myActors = 0, myNoloc = 0;
        string? key = null;
        if (cachePath != null) { try { key = salt + "|" + Convert.ToHexString(System.Security.Cryptography.SHA1.HashData(file.Read())); } catch { } }
        if (key != null && cache.TryGetValue(path, out var hit) && hit.k == key) {
            lines = hit.lines; hist = hit.hist; myActors = hit.a; myNoloc = hit.nl; Interlocked.Increment(ref reused);
        } else try {
            // Only what Polaris uses: the actors on the level and their components. The export map says what each object
            // is without reading it, so island geometry (HLOD meshes, foliage, landscape: most of a cell's bytes, and the
            // part a new build is most likely to change in ways the reader misunderstands) is never parsed at all.
            var pkg = provider.LoadPackage(file);
            var lazy = pkg.ExportsLazy; var n = lazy.Length;
            var names = new string?[n]; var outers = new string?[n]; var classes = new string?[n];
            for (var i = 0; i < n; i++) { try { var r = pkg.ResolvePackageIndex(new FPackageIndex(pkg, i + 1)); names[i] = r?.Name.Text; outers[i] = r?.Outer?.Name.Text; classes[i] = r?.Class?.Name.Text; } catch { } }
            UObject? Get(int i) { try { return lazy[i]?.Value; } catch { return null; } }
            var byOuter = new Dictionary<string, List<int>>();
            // an actor's components only: actors also own the meshes generated for them, which are never needed here
            for (var i = 0; i < n; i++) { var on = outers[i]; if (on == null || on == "PersistentLevel" || classes[i]?.EndsWith("Component") != true) continue; if (!byOuter.TryGetValue(on, out var l)) byOuter[on] = l = new List<int>(); l.Add(i); }
            for (var ai = 0; ai < n; ai++) {
                if (outers[ai] != "PersistentLevel") continue;
                var ec = classes[ai] ?? "";
                if (ec is "Level" or "Model" or "FortWorldSettings" or "WorldPartitionMiniMap" or "WorldDataLayers" or "LevelInstanceEditorInstanceActor" or "InstancedFoliageActor" or "MeshPartition" || ec.Contains("HLOD") || ec.StartsWith("Landscape")) continue;
                var exp = Get(ai); if (exp == null) continue;
                FVector? loc = null; string how = "root";
                UObject? rootObj = null; try { rootObj = exp.GetOrDefault<FPackageIndex?>("RootComponent")?.Load(); } catch { }
                if (rootObj != null) loc = rootObj.GetOrDefault<FVector?>("RelativeLocation");
                byOuter.TryGetValue(names[ai] ?? exp.Name, out var compIdx);
                var comps = compIdx?.Select(Get).Where(c => c != null).Cast<UObject>().ToList();
                if (loc == null && comps != null) foreach (var c in comps) { var l = c.GetOrDefault<FVector?>("RelativeLocation"); if (l != null) { loc = l; how = "comp:" + c.Name; break; } }
                FVector? end = null; string? label = null; string? tags = null; Dictionary<string, double[]>? vecs = null;
                foreach (var pr in exp.Properties) {
                    var pn = pr.Name.Text;
                    if (pr.Tag is TextProperty tp) { label ??= tp.Value?.Text; }
                    else if (pr.Tag is StructProperty sp) {
                        if (sp.Value?.StructType is FGameplayTagContainer gtc) tags = string.Join(",", gtc.GameplayTags.Select(t => t.TagName.Text));
                        else if (sp.Value?.StructType is FVector v) { if (pn.EndsWith("EndLocation") && pn.StartsWith("Initial")) end = v; else if (loc == null && pn.Contains("Location")) { loc = v; how = "prop:" + pn; }
                            if (pn.Contains("Location")) { vecs ??= new Dictionary<string, double[]>(); vecs[pn] = new double[] { v.X, v.Y, v.Z }; } }
                    }
                }
                if (comps != null) foreach (var c in comps) { if (label != null) break; foreach (var pr in c.Properties) if (pr.Tag is TextProperty tp2 && pr.Name.Text == "PlayerFacingName") { label = tp2.Value?.Text; break; } }
                var cls = exp.ExportType;
                hist[cls] = hist.GetValueOrDefault(cls) + 1;
                if (loc == null) myNoloc++;
                lines.Add(JsonSerializer.Serialize(new { cls, name = exp.Name, path, x = loc?.X, y = loc?.Y, z = loc?.Z, how, ex = end?.X, ey = end?.Y, ez = end?.Z, label, tags, vecs }, jsonOpts));
                myActors++;
            }
            if (key != null) fresh.Add(new CellResult { p = path, k = key, lines = lines, hist = hist, a = myActors, nl = myNoloc });
        } catch (Exception e) { lock (wlock) Console.Error.WriteLine(Environment.GetEnvironmentVariable("MM_TRACE") == "1" ? $"skip {path}: {e}" : $"skip {path}: {e.Message.Split('\n')[0]}"); }
        if (key != null && cache.TryGetValue(path, out var kept) && kept.k == key) fresh.Add(kept);
        lock (wlock) {
            foreach (var l in lines) w.WriteLine(l);
            foreach (var kv2 in hist) classHist[kv2.Key] = classHist.GetValueOrDefault(kv2.Key) + kv2.Value;
            actors += myActors; noloc += myNoloc;
            if (++done % 200 == 0) Console.Error.WriteLine($"{done}/{targets.Count} maps, {actors} actors ({noloc} without location)");
        }
    });
    Console.Error.WriteLine($"done: {done} maps, {actors} actors ({noloc} without location), {reused} cells unchanged since the last read");
    if (!string.IsNullOrEmpty(cachePath)) {
        using (var cw = new StreamWriter(cachePath + ".tmp", false, new UTF8Encoding(false))) foreach (var c in fresh) cw.WriteLine(JsonSerializer.Serialize(c));
        File.Move(cachePath + ".tmp", cachePath, true);
    }
    foreach (var kv in classHist.OrderByDescending(k => k.Value).Take(150)) o.WriteLine($"{kv.Value,7}  {kv.Key}");
    return 0;
}

// one cell of the island as the extract step left it (MM_CELL_CACHE)
class CellResult { public string? p { get; set; } public string? k { get; set; } public List<string> lines { get; set; } = new(); public Dictionary<string, int> hist { get; set; } = new(); public int a { get; set; } public int nl { get; set; } }
