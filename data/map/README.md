markers.json is the Map page's layer file: actor placements read from the installed game's files.

Pipeline (see tools/mapmine/README.md):
  mapmine extract  -> tools/mapmine/actors3.jsonl   (every actor of Vega_Terrain and the data layers that overlay it)
  mapmine tex      -> tools/mapmine/icons-raw        (the in-game icon textures)
  prep-icons.ps1   -> data/map/icons/*.png           (64 px marker icons)
  mapmine json     -> tools/mapmine/spritechests.json (sprite chest overlay streaming object: cell bounds)
  build-layers.cjs -> data/map/markers.json          (categories, counts, icons as data URLs, zipline cables)

Each category carries spawn: guaranteed | chance. A point with a 4th number is an area (radius in cm) holding several items.

Positions are Unreal world units (1 unit = 1 cm); the map image spans ±135,000 on both axes.
  build-island.py  -> data/map/island.jpg           (Apollo_Terrain_Minimap texture + 512 px ocean margin, soft edge)
