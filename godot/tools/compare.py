"""Side-by-side sheet: PTR (three.js) left, Godot right, one row per view. Usage: python godot/tools/compare.py"""
from PIL import Image, ImageDraw, ImageFont
import os
d = os.path.join(os.path.dirname(__file__), '..', '..', 'godot-shots')
rows = [('default', 'night, start view'), ('street', 'night, down the street'), ('lamp', 'night, under the lamps'), ('dusk', 'dusk')]
W, H, PAD, LAB = 960, 540, 8, 34
sheet = Image.new('RGB', (W * 2 + PAD * 3, (H + LAB) * len(rows) + PAD * (len(rows) + 1) + LAB), (11, 20, 22))
dr = ImageDraw.Draw(sheet)
try: font = ImageFont.truetype('georgia.ttf', 22)
except OSError: font = ImageFont.load_default()
dr.text((PAD, 6), 'three.js PTR (left)  vs  Godot 4.8 Forward+ (right)  -  same Drowned Coast kit, same camera', fill=(255, 207, 122), font=font)
y = LAB + PAD
for key, label in rows:
    dr.text((PAD, y + 4), label, fill=(243, 227, 192), font=font)
    for i, f in enumerate([f'ptr_{key}.jpg', f'g_{key}.png']):
        im = Image.open(os.path.join(d, f)).convert('RGB').resize((W, H), Image.LANCZOS)
        sheet.paste(im, (PAD + i * (W + PAD), y + LAB))
    y += H + LAB + PAD
out = os.path.join(d, 'compare.jpg')
sheet.save(out, quality=88)
print(out)
