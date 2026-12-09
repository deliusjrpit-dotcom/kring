#!/usr/bin/env python3
"""Make the picture and the short video for each entry in worker/updates.json.

Run after adding an entry:  python3 tools/make_update.py
Writes public/updates/<id>.jpg (post, 4:5), <id>.mp4 (spin, 9:16) and <id>-thumb.jpg.
The official @kring account posts them by itself after the next deploy.
"""
import json, os, subprocess, tempfile
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'public', 'updates')
FONT = '/usr/share/fonts/opentype/inter/Inter-{}.otf'
PINK, ORANGE, INK, WHITE = (255, 61, 90), (255, 176, 46), (16, 16, 20), (255, 255, 255)


def font(weight, size):
    return ImageFont.truetype(FONT.format(weight), size)


def gradient(w, h):
    img = Image.new('RGB', (w, h))
    px = img.load()
    for y in range(h):
        for x in range(0, w):
            t = (x / w * 0.55 + y / h * 0.45)
            px[x, y] = tuple(int(PINK[i] + (ORANGE[i] - PINK[i]) * t) for i in range(3))
    return img


def logo(d, x, y, s):
    # Kring's ring: a white circle with a hole, then the word
    d.ellipse((x, y, x + s, y + s), fill=WHITE)
    k = s * 0.32
    d.ellipse((x + k, y + k, x + s - k, y + s - k), fill=PINK)
    d.text((x + s + s * 0.28, y + s * 0.5), 'kring', font=font('ExtraBold', int(s * 0.95)), fill=WHITE, anchor='lm')


def wrap(d, text, f, width):
    words, lines, cur = text.split(), [], ''
    for w in words:
        test = (cur + ' ' + w).strip()
        if d.textlength(test, font=f) <= width:
            cur = test
        else:
            lines.append(cur); cur = w
    if cur: lines.append(cur)
    return lines


def card(u, w, h, items, lang, show=None, title_size=92):
    """One picture: gradient, logo, title, white card with numbered items."""
    img = gradient(w, h)
    d = ImageDraw.Draw(img)
    pad = int(w * 0.075)
    logo(d, pad, pad, int(w * 0.075))
    d.text((pad, pad + int(w * 0.16)), u['title'][lang], font=font('Black', title_size), fill=WHITE)
    d.text((pad, pad + int(w * 0.16) + title_size + 18), u['date'], font=font('SemiBold', 40), fill=(255, 255, 255, 220))
    top = pad + int(w * 0.16) + title_size + 100
    box = (pad, top, w - pad, h - pad)
    d.rounded_rectangle(box, radius=48, fill=WHITE)
    show = len(items) if show is None else show
    # Pick the biggest text size at which ALL items fit in the card (so the layout doesn't jump while it builds up).
    for size in range(48, 22, -2):
        f, lh, gap = font('Bold', size), int(size * 1.25), int(size * 0.95)
        total = sum(len(wrap(d, it[lang], f, box[2] - box[0] - 180)) * lh + gap for it in items)
        if total <= box[3] - top - 60: break
    y = top + 40
    for i, it in enumerate(items[:show]):
        lines = wrap(d, it[lang], f, box[2] - box[0] - 180)
        cy = y + lh // 2 + 4
        r = int(size * 0.75)
        d.ellipse((pad + 74 - r, cy - r, pad + 74 + r, cy + r), fill=PINK)
        d.text((pad + 74, cy), str(i + 1), font=font('ExtraBold', int(size * 0.85)), fill=WHITE, anchor='mm')
        for j, ln in enumerate(lines):
            d.text((pad + 136, y + 4 + j * lh), ln, font=f, fill=INK)
        y += len(lines) * lh + gap
    return img


def make(u):
    os.makedirs(OUT, exist_ok=True)
    items = u['items']
    # Post picture (4:5), English with Dutch underneath in the caption
    card(u, 1080, 1350, items, 'en').save(os.path.join(OUT, u['id'] + '.jpg'), quality=90)
    # Spin (9:16): the list builds up item by item, first in English, then in Dutch
    with tempfile.TemporaryDirectory() as tmp:
        frames, k = [], 0
        for lang in ('en', 'nl'):
            for show in range(0, len(items) + 1):
                p = os.path.join(tmp, f'f{k:03d}.jpg'); k += 1
                card(u, 1080, 1920, items, lang, show, 110).save(p, quality=90)
                frames.append((p, 0.9 if show < len(items) else 2.6))
        lst = os.path.join(tmp, 'list.txt')
        with open(lst, 'w') as fh:
            for p, dur in frames:
                fh.write(f"file '{p}'\nduration {dur}\n")
            fh.write(f"file '{frames[-1][0]}'\n")
        mp4 = os.path.join(OUT, u['id'] + '.mp4')
        subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', lst,
                        '-vf', 'fps=30,scale=720:1280,format=yuv420p', '-c:v', 'libx264', '-preset', 'veryfast',
                        '-profile:v', 'main', '-crf', '24', '-movflags', '+faststart', '-an', mp4], check=True)
        card(u, 1080, 1920, items, 'en', len(items), 110).resize((540, 960)).save(os.path.join(OUT, u['id'] + '-thumb.jpg'), quality=85)


if __name__ == '__main__':
    with open(os.path.join(ROOT, 'worker', 'updates.json')) as fh:
        for u in json.load(fh):
            if not os.path.exists(os.path.join(OUT, u['id'] + '.mp4')):
                make(u); print('made', u['id'])
