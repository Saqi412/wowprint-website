# -*- coding: utf-8 -*-
"""Erzeugt kleinere WebP-Fassungen aller Fotos für schnelleres Laden auf dem Handy.

    python3 tools/images.py

Legt sie in site/assets/img/r/ ab (z. B. hero-car-800.webp). Die Original-JPGs bleiben
unverändert und dienen als Rückfall für alte Browser und als Vorschaubild (og:image).
Wird automatisch von build.py aufgerufen. Neues Foto? Einfach in site/assets/img/ legen
und build.py laufen lassen.
"""
import os

IMG = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "site", "assets", "img")
OUT = os.path.join(IMG, "r")
WIDTHS = [480, 800, 1200, 1600, 2000]
QUALITY = 80


def widths_for(w):
    """Breiten für ein Bild mit Originalbreite w (nie hochskalieren)."""
    ws = [x for x in WIDTHS if x < w]
    if w <= WIDTHS[-1]:
        ws.append(w)
    return ws


def generate():
    from PIL import Image
    os.makedirs(OUT, exist_ok=True)
    made = 0
    for f in sorted(os.listdir(IMG)):
        if not f.lower().endswith((".jpg", ".jpeg", ".png")):
            continue
        src = os.path.join(IMG, f)
        stem = os.path.splitext(f)[0]
        with Image.open(src) as im:
            im.load()
            w, h = im.size
            if im.mode not in ("RGB", "RGBA"):
                im = im.convert("RGB")
            for tw in widths_for(w):
                dst = os.path.join(OUT, f"{stem}-{tw}.webp")
                if os.path.exists(dst) and os.path.getmtime(dst) >= os.path.getmtime(src):
                    continue
                th = round(h * tw / w)
                (im if tw == w else im.resize((tw, th), Image.LANCZOS)).save(dst, "WEBP", quality=QUALITY, method=6)
                made += 1
    return made


if __name__ == "__main__":
    print(f"{generate()} Bildfassungen erzeugt in {OUT}")
