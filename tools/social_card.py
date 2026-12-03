"""Make the 1080x1080 image card for a Pesara social post.

Usage: python3 tools/social_card.py docs/social/queue/2026-12-04.md [...]
Writes web/social/<date>.jpg (served at https://pesara.ke/social/<date>.jpg).
Needs Pillow (pip install pillow).
"""
import re
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

DEEP = "#072B27"
EMERALD = "#0C3D38"
SAFFRON = "#FFB530"
CREAM = "#F8F5EA"
SIZE = 1080
ROOT = Path(__file__).resolve().parent.parent

SERIF = ["/usr/share/fonts/truetype/dejavu/DejaVuSerif-Bold.ttf", "/Library/Fonts/Georgia Bold.ttf", "C:/Windows/Fonts/georgiab.ttf"]
SANS = ["/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", "/Library/Fonts/Arial.ttf", "C:/Windows/Fonts/arial.ttf"]
SANS_B = ["/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", "/Library/Fonts/Arial Bold.ttf", "C:/Windows/Fonts/arialbd.ttf"]


def font(paths, size):
    for p in paths:
        if Path(p).exists():
            return ImageFont.truetype(p, size)
    return ImageFont.load_default(size)


def wrap(draw, text, f, width):
    lines, line = [], ""
    for word in text.split():
        test = f"{line} {word}".strip()
        if draw.textlength(test, font=f) <= width:
            line = test
        else:
            lines.append(line)
            line = word
    lines.append(line)
    return lines


def logo(draw, x, y, s):
    """The locked Pesara P: yellow ring behind a dark green rounded stem."""
    draw.rounded_rectangle([x, y, x + s, y + s], radius=s // 4, fill=CREAM)
    k = s / 160
    cx, cy, r_out, r_in = x + (8.5 + 74 * 1.1) * k, y + (14 + 46 * 1.1) * k, 34 * 1.1 * k, 14 * 1.1 * k
    draw.ellipse([cx - r_out, cy - r_out, cx + r_out, cy + r_out], fill=SAFFRON)
    draw.ellipse([cx - r_in, cy - r_in, cx + r_in, cy + r_in], fill=CREAM)
    gx0, gy0, gx1, gy1 = x + (8.5 + 18 * 1.1) * k, y + (14 + 8 * 1.1) * k, x + (8.5 + 50 * 1.1) * k, y + (14 + 112 * 1.1) * k
    draw.rounded_rectangle([gx0, gy0, gx1, gy1], radius=int(16 * 1.1 * k), fill=CREAM)
    sx0, sy0, sx1, sy1 = x + (8.5 + 22 * 1.1) * k, y + (14 + 12 * 1.1) * k, x + (8.5 + 46 * 1.1) * k, y + (14 + 108 * 1.1) * k
    draw.rounded_rectangle([sx0, sy0, sx1, sy1], radius=int(12 * 1.1 * k), fill=EMERALD)


def card(post: Path) -> Path:
    meta = dict(re.findall(r"^(\w+):\s*(.*?)\s*(?:#.*)?$", post.read_text(encoding="utf-8").split("---")[1], re.M))
    img = Image.new("RGB", (SIZE, SIZE), DEEP)
    d = ImageDraw.Draw(img)
    pad = 96
    logo(d, pad, pad, 120)
    d.text((pad + 150, pad + 36), "PESARA", font=font(SANS_B, 44), fill=CREAM)
    d.text((pad, pad + 190), meta.get("theme", "").upper(), font=font(SANS_B, 30), fill=SAFFRON)

    hf = font(SERIF, 86)
    lines = wrap(d, meta["card_headline"], hf, SIZE - 2 * pad)
    y = pad + 250
    for ln in lines:
        d.text((pad, y), ln, font=hf, fill=CREAM)
        y += 104
    sf = font(SANS, 42)
    for ln in wrap(d, meta["card_sub"], sf, SIZE - 2 * pad):
        y += 10
        d.text((pad, y + 20), ln, font=sf, fill=SAFFRON)
        y += 52

    d.rectangle([0, SIZE - 150, SIZE, SIZE], fill=EMERALD)
    ff = font(SANS_B, 34)
    d.text((pad, SIZE - 100), "pesara.ke", font=ff, fill=CREAM)
    right = "WhatsApp 0757 241 992"
    d.text((SIZE - pad - d.textlength(right, font=ff), SIZE - 100), right, font=ff, fill=SAFFRON)

    out = ROOT / "web" / "social" / f"{meta['date']}.jpg"
    out.parent.mkdir(parents=True, exist_ok=True)
    img.save(out, "JPEG", quality=88)
    return out


if __name__ == "__main__":
    for a in sys.argv[1:]:
        print(card(Path(a)))
