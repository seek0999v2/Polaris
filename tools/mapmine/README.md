# mapmine: the exporter and the data pipeline

`mapmine.exe` reads the installed Fortnite files with [CUE4Parse](https://github.com/FabianFG/CUE4Parse).
`pipeline.cjs` drives it and the `build-*.cjs` scripts to produce everything under `data/`: map markers and
icons, the Sprites dataset, the Infinite dataset and the Updates changelog. The app ships both under
`resources/mapmine` and runs the same pipeline against the player's own install.

## Build the exporter

Needs the .NET 10 SDK and a clone of CUE4Parse next to the project file. CUE4Parse is built from source
because the NuGet packages lag the game.

```powershell
git clone --depth 1 https://github.com/FabianFG/CUE4Parse tools/mapmine/CUE4Parse
dotnet publish tools/mapmine -c Release -r win-x64 --self-contained true -p:PublishSingleFile=false -p:DebugType=none -o tools/mapmine/publish
```

Copy `fortnite.usmap` (type mappings for the current build) into `tools/mapmine/publish`. The exporter
downloads the Oodle and zlib runtime DLLs into its own folder on first use if they are missing; copy
`oo2core_9_win64.dll` and `zlib-ng2.dll` there as well so a fresh install works offline.

## Run the pipeline

```powershell
node tools/mapmine/pipeline.cjs --game "C:\Program Files\Epic Games\Fortnite" --out data --work tools/mapmine/work
npm test
```

Steps, in order: AES keys from fortnite-api.com, mappings (download, else cached, else bundled), one index
pass over the game files, the island map (actors, icons, sprite-chest cells), game tables, sprites, Infinite,
updates. Every step is sanity-checked before its output is kept, and a failed step leaves the previous data
in place. Environment overrides: `POLARIS_OUT`, `POLARIS_WORK`, `POLARIS_AES`, `POLARIS_USMAP`,
`POLARIS_MM`, `POLARIS_POIS`, `POLARIS_BUNDLED`.

## Exporter modes

`mapmine <mode> <paks> <usmap> <aes.json> ...` with `UE_GAME=GAME_UE6_0`:

- `find <regex>`: list asset paths.
- `scan`: world-partition maps with their cell counts (the live island is the biggest).
- `extract <mapRegex> <out.jsonl>`: every actor of a map, including its external data layers.
- `json <pkg>...`: dump packages as JSON.
- `tex <regex> <outDir>`: export textures as PNG.
- `props <mapRegex> <classRegex>`: print an actor's properties and components.
- `parents <classes.txt>`: print each blueprint class's ancestry.

## What lives where

- `build-layers.cjs`: the marker catalog (actor class per layer, NPC spawn tags, icons, spawn chances) and the
  map projection `FRAME` that places world coordinates on `data/map/island.jpg`.
- `pois.json`: named locations and their world coordinates.
- `build-sprites.cjs`: sprite definitions, variants, rates and the season rotation dates.
- `build-infinite.cjs`: Infinite levels, loot odds, weapons, places and the rewards track.
- `build-updates.cjs`: patch and hotfix diffs from Epic's hotfix payloads and the game tables.
- `build-island.py`: rebuilds `island.jpg` from the exported minimap texture.
- `prep-icons.ps1`: turns exported textures into the 64 px marker icons.

Season-specific names (plugin codenames, table names, class names, NPC tags, rotation dates) are the parts
that need a new release when Epic changes them.
