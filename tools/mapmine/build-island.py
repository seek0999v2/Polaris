# data/map/island.jpg: the game's Apollo_Terrain_Minimap texture (2048 px, `mapmine tex ... Apollo_Terrain_Minimap`)
# inside a 512 px deep-ocean margin, its outer 64 px faded into the ocean so the margin has no seam. 3072 px, matches
# markers.json.frame {size: 2048, margin: 512}.   python tools/mapmine/build-island.py [tools/mapmine/minimap/Apollo_Terrain_Minimap.png]
import sys, os
from PIL import Image, ImageFilter
here = os.path.dirname(os.path.abspath(__file__))
src = Image.open(sys.argv[1] if len(sys.argv) > 1 else os.path.join(here, 'minimap', 'Apollo_Terrain_Minimap.png')).convert('RGB')
ocean = src.getpixel((2, 2))
out = Image.new('RGB', (src.width + 1024, src.height + 1024), ocean)
mask = Image.new('L', src.size, 0); mask.paste(Image.new('L', (src.width - 128, src.height - 128), 255), (64, 64)); mask = mask.filter(ImageFilter.GaussianBlur(28))
out.paste(src, (512, 512), mask)
dst = os.path.join(here, '..', '..', 'data', 'map', 'island.jpg')
out.save(dst, quality=90, optimize=True)
print(dst, out.size, os.path.getsize(dst), 'ocean', ocean)
