#!/usr/bin/env python3
"""Make the fact cards for @weetjes from worker/facts.json -> public/facts/<n>.jpg (1080x1350)."""
import json, os
from PIL import Image, ImageDraw, ImageFont
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'public', 'facts'); os.makedirs(OUT, exist_ok=True)
FONT = '/usr/share/fonts/opentype/inter/Inter-{}.otf'
EMOJI = '/usr/share/fonts/truetype/noto/NotoColorEmoji.ttf'
PAL = [((99, 102, 241), (236, 72, 153)), ((14, 165, 233), (34, 197, 94)), ((249, 115, 22), (236, 72, 153)), ((124, 58, 237), (14, 165, 233)),
       ((16, 185, 129), (59, 130, 246)), ((239, 68, 68), (245, 158, 11)), ((30, 41, 59), (99, 102, 241)), ((219, 39, 119), (124, 58, 237))]
W, H = 1080, 1350
def font(w, s): return ImageFont.truetype(FONT.format(w), s)
def grad(a, b):
    img = Image.new('RGB', (W, H)); px = img.load()
    for y in range(H):
        for x in range(0, W, 2):
            t = x / W * 0.4 + y / H * 0.6
            c = tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(3)); px[x, y] = c
            if x + 1 < W: px[x + 1, y] = c
    return img
def emoji(ch, size):
    f = ImageFont.truetype(EMOJI, 109, layout_engine=ImageFont.Layout.RAQM) if hasattr(ImageFont, 'Layout') else ImageFont.truetype(EMOJI, 109)
    im = Image.new('RGBA', (200, 160), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    d.text((100, 80), ch, font=f, embedded_color=True, anchor='mm')
    bb = im.getbbox() or (0, 0, 200, 160); im = im.crop(bb)
    r = size / max(im.size); return im.resize((int(im.size[0] * r), int(im.size[1] * r)), Image.LANCZOS)
def wrap(d, text, f, width):
    out, cur = [], ''
    for w in text.split():
        t = (cur + ' ' + w).strip()
        if d.textlength(t, font=f) <= width: cur = t
        else: out.append(cur); cur = w
    if cur: out.append(cur)
    return out
facts = json.load(open(os.path.join(ROOT, 'worker', 'facts.json')))
for i, fa in enumerate(facts):
    a, b = PAL[i % len(PAL)]
    img = grad(a, b).convert('RGBA'); d = ImageDraw.Draw(img)
    # soft circles for depth
    ov = Image.new('RGBA', (W, H), (0, 0, 0, 0)); od = ImageDraw.Draw(ov)
    od.ellipse((W - 420, -180, W + 220, 460), fill=(255, 255, 255, 28)); od.ellipse((-260, H - 420, 380, H + 220), fill=(255, 255, 255, 22))
    img = Image.alpha_composite(img, ov); d = ImageDraw.Draw(img)
    pill = font('ExtraBold', 44); label = 'WIST JE DAT?'
    tw = d.textlength(label, font=pill)
    d.rounded_rectangle((80, 100, 80 + tw + 64, 176), radius=38, fill=(255, 255, 255, 235))
    d.text((80 + 32, 138), label, font=pill, fill=a, anchor='lm')
    d.text((W - 80, 138), f'#{i + 1}', font=font('Bold', 44), fill=(255, 255, 255, 200), anchor='rm')
    em = emoji(fa['e'], 230); img.alpha_composite(em, (80, 250))
    size = 92
    while True:
        f = font('ExtraBold', size); lines = wrap(d, fa['nl'], f, W - 160)
        if len(lines) * size * 1.18 <= 640 or size < 52: break
        size -= 4
    y = 540
    for ln in lines: d.text((80, y), ln, font=f, fill=(255, 255, 255)); y += int(size * 1.18)
    d.text((80, H - 110), '@weetjes', font=font('Bold', 40), fill=(255, 255, 255, 230), anchor='lm')
    d.text((W - 80, H - 110), 'kring', font=font('ExtraBold', 44), fill=(255, 255, 255, 230), anchor='rm')
    img.convert('RGB').save(os.path.join(OUT, f'{i}.jpg'), quality=86)
# avatar
av = grad(PAL[0][0], PAL[0][1]).resize((400, 400)).convert('RGBA'); e = emoji('🧠', 250); av.alpha_composite(e, ((400 - e.size[0]) // 2, (400 - e.size[1]) // 2))
av.convert('RGB').save(os.path.join(OUT, 'avatar.jpg'), quality=88)
print(len(facts), 'cards')
