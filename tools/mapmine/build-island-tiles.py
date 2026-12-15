# data/map/tiles: the island map, upscaled 4x for zooming in, as 512 px JPEG tiles.
#
# Fortnite ships its map texture (Apollo_Terrain_Minimap) at 2048 px, DXT1-compressed (it was imported at 4096, but
# only 2048 is cooked), so there is no sharper map in the game files. This rebuilds a cleaner, bigger one from it with
# plain image processing (no AI model, nothing downloaded):
#   1. undo most of the DXT1 block artifacts: an edge-preserving smooth, strong on colour, light on brightness;
#   2. upscale 2x twice (Lanczos), each time smoothing flat areas while keeping edges (bilateral) and then sharpening
#      the edges gently, which keeps the map's painted look instead of stretching its pixels.
# Levels: 1 = 4096 px (8 x 8 tiles), 2 = 8192 px (16 x 16 tiles). Tiles that are only open sea are left out; the page
# draws the 2048 px map underneath, so missing tiles fall back to it. index.json (and index.js) list the tiles that exist.
#
#   python tools/mapmine/build-island-tiles.py [tools/mapmine/minimap/Apollo_Terrain_Minimap.png]
import sys, os, json
import numpy as np
import cv2

here = os.path.dirname(os.path.abspath(__file__))
src_path = sys.argv[1] if len(sys.argv) > 1 else os.path.join(here, 'minimap', 'Apollo_Terrain_Minimap.png')
out_dir = os.path.join(here, '..', '..', 'data', 'map', 'tiles')
TILE = 512

img = cv2.imread(src_path, cv2.IMREAD_COLOR)
assert img is not None and img.shape[0] == img.shape[1], 'expected a square map texture'

def ycc(bgr, fy=None, fc=None):
    x = cv2.cvtColor(bgr, cv2.COLOR_BGR2YCrCb).astype(np.float32)
    y, cr, cb = cv2.split(x)
    if fy: y = fy(y)
    if fc: cr, cb = fc(cr), fc(cb)
    return cv2.cvtColor(cv2.merge([y, cr, cb]).clip(0, 255).astype(np.uint8), cv2.COLOR_YCrCb2BGR)

def sharpen(bgr, amount, radius):
    # unsharp mask on brightness only
    return ycc(bgr, fy=lambda y: y + amount * (y - cv2.GaussianBlur(y, (0, 0), radius)))

def up2(bgr):
    return cv2.resize(bgr, (bgr.shape[1] * 2, bgr.shape[0] * 2), interpolation=cv2.INTER_LANCZOS4)

# colour carries most of DXT1's banding: smooth it hard but keep edges; brightness only lightly
x = ycc(img, fy=lambda y: cv2.bilateralFilter(y, 5, 6, 1.5), fc=lambda c: cv2.bilateralFilter(c, 7, 12, 3))
x = sharpen(cv2.bilateralFilter(up2(x), 7, 14, 2.5), 0.45, 1.2)   # 4096
level1 = x
x = sharpen(cv2.bilateralFilter(up2(x), 9, 16, 4), 0.5, 2.0)      # 8192
level2 = x

os.makedirs(out_dir, exist_ok=True)
index = {'tile': TILE, 'levels': {}}
ocean = img[2, 2].astype(np.int16)
total = 0
for lvl, im in ((1, level1), (2, level2)):
    n = im.shape[0] // TILE
    d = os.path.join(out_dir, str(lvl)); os.makedirs(d, exist_ok=True)
    have = []
    for ty in range(n):
        for tx in range(n):
            t = im[ty * TILE:(ty + 1) * TILE, tx * TILE:(tx + 1) * TILE]
            # open sea only: skip (the 2048 map underneath already shows it)
            if np.abs(t.astype(np.int16) - ocean).max(axis=2).mean() < 6:
                continue
            f = os.path.join(d, f'{tx}_{ty}.jpg')
            cv2.imwrite(f, t, [cv2.IMWRITE_JPEG_QUALITY, 84, cv2.IMWRITE_JPEG_OPTIMIZE, 1, cv2.IMWRITE_JPEG_PROGRESSIVE, 1])
            total += os.path.getsize(f); have.append(f'{tx}_{ty}')
    index['levels'][str(lvl)] = {'size': im.shape[0], 'n': n, 'tiles': have}
with open(os.path.join(out_dir, 'index.json'), 'w') as fh:
    json.dump(index, fh, separators=(',', ':'))
# the same, as a module: the app's pages load over file://, where modules load and fetch() does not
with open(os.path.join(out_dir, 'index.js'), 'w') as fh:
    fh.write('// written by tools/mapmine/build-island-tiles.py\nexport default ' + json.dumps(index, separators=(',', ':')) + ';\n')
print('tiles', {k: len(v['tiles']) for k, v in index['levels'].items()}, 'bytes', total)
