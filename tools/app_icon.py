#!/usr/bin/env python3
"""Liquid Stats workflow helper: your picture in app-logo-pic/ becomes the launcher icon (rounded square, all sizes).
Runs only inside the GitHub build; the repo keeps the default icon files."""
import json, os, sys
from PIL import Image, ImageDraw

d = "app-logo-pic"
try: name = json.load(open(os.path.join(d, "latest.json"), encoding="utf-8"))["file"]
except Exception: print("no app logo uploaded: default icon"); sys.exit(0)
src = Image.open(os.path.join(d, name)); src.seek(0); src = src.convert("RGBA")
s = min(src.size); src = src.crop(((src.width - s) // 2, (src.height - s) // 2, (src.width - s) // 2 + s, (src.height - s) // 2 + s))
res = "app/src/main/res"
for folder, px in {"mipmap-mdpi": 48, "mipmap-hdpi": 72, "mipmap-xhdpi": 96, "mipmap-xxhdpi": 144, "mipmap-xxxhdpi": 192}.items():
    big = src.resize((px * 4, px * 4), Image.LANCZOS)
    mask = Image.new("L", big.size, 0); ImageDraw.Draw(mask).rounded_rectangle([0, 0, big.width - 1, big.height - 1], radius=int(big.width * 0.23), fill=255)
    out = Image.new("RGBA", big.size, (0, 0, 0, 0)); out.paste(big, (0, 0), mask)
    os.makedirs(os.path.join(res, folder), exist_ok=True)
    out.resize((px, px), Image.LANCZOS).save(os.path.join(res, folder, "ic_launcher.png"))
ad = os.path.join(res, "mipmap-anydpi-v26", "ic_launcher.xml")
if os.path.exists(ad): os.remove(ad)
print("launcher icon made from", name)
