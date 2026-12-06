#!/usr/bin/env python3
"""Generate Chesster's app icon, splash and favicon from one vector design.

A pearl pawn with a gold collar on a charcoal background with a royal-blue
glow: the Aquarius Solutions brand colors (Uranus pearl gray, gold, royal
blue). Writes SVG sources to assets/icon-src/ and rasterizes them with
rsvg-convert (`brew install librsvg`):

  assets/images/icon.png                    1024  full-bleed app icon (iOS, web)
  assets/images/android-icon-foreground.png 1024  adaptive icon pawn, inside the safe zone
  assets/images/android-icon-background.png 1024  adaptive icon background
  assets/images/android-icon-monochrome.png  432  themed icon / notification silhouette
  assets/images/splash-icon.png              512  splash pawn on transparent
  assets/images/favicon.png                   96  web favicon
  store/play/icon-512.png                    512  Play Store listing icon

Usage: python3 scripts/generate-icons.py
"""
import os
import subprocess

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "assets", "icon-src")
IMAGES = os.path.join(ROOT, "assets", "images")

NAVY = "#151b2e"  # charcoal with a royal-blue cast, top of the background
INK = "#0b0c0f"  # charcoal
PEARL = "#cfe1e3"
PEARL_LIGHT = "#f4f9fa"
PEARL_DEEP = "#a9c6ca"  # shading at the bottom of each pawn part
GOLD = "#d4a537"
GOLD_LIGHT = "#f0cf74"
ROYAL = "#2b5fd6"
S = 1024  # canvas

# Adaptive icons are cropped to a circle of 66/108 of the canvas.
ADAPTIVE_SCALE = 0.66


def background():
    # Faint board squares in two corners, like a glimpse of the chessboard.
    squares = "".join(
        f'<rect x="{x}" y="{y}" width="128" height="128" fill="{color}" opacity="{opacity}"/>'
        for x, y, color, opacity in (
            (0, 0, ROYAL, 0.18),
            (128, 128, ROYAL, 0.12),
            (896, 768, PEARL, 0.05),
            (768, 896, PEARL, 0.05),
        )
    )
    return (
        "<defs>"
        '<linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">'
        f'<stop offset="0" stop-color="{NAVY}"/><stop offset="1" stop-color="{INK}"/></linearGradient>'
        '<radialGradient id="glow" cx="0.5" cy="0.42" r="0.55">'
        f'<stop offset="0" stop-color="{ROYAL}" stop-opacity="0.5"/>'
        f'<stop offset="1" stop-color="{ROYAL}" stop-opacity="0"/></radialGradient>'
        "</defs>"
        f'<rect width="{S}" height="{S}" fill="url(#bg)"/>'
        f'<rect width="{S}" height="{S}" fill="url(#glow)"/>{squares}'
    )


def pawn(scale=1.0, mono=None, uid="p"):
    """The pawn. `mono` is a single flat color for silhouettes."""
    if mono:
        body = collar = mono
        defs = ""
        highlight = ""
    else:
        defs = (
            f'<linearGradient id="body{uid}" x1="0" y1="0" x2="0" y2="1">'
            f'<stop offset="0" stop-color="{PEARL_LIGHT}"/><stop offset="1" stop-color="{PEARL_DEEP}"/></linearGradient>'
            f'<linearGradient id="collar{uid}" x1="0" y1="0" x2="0" y2="1">'
            f'<stop offset="0" stop-color="{GOLD_LIGHT}"/><stop offset="1" stop-color="{GOLD}"/></linearGradient>'
            f'<filter id="shadow{uid}" x="-20%" y="-20%" width="140%" height="140%">'
            f'<feDropShadow dx="0" dy="10" stdDeviation="14" flood-color="#000" flood-opacity="0.45"/></filter>'
        )
        body = f"url(#body{uid})"
        collar = f"url(#collar{uid})"
        highlight = '<ellipse cx="470" cy="278" rx="46" ry="30" fill="#ffffff" opacity="0.55"/>'
    parts = (
        # Body: flares from the collar down to the base.
        f'<path d="M 450 452 L 574 452 C 590 560 622 640 662 724 L 362 724 C 402 640 434 560 450 452 Z" fill="{body}"/>'
        f'<rect x="338" y="712" width="348" height="150" rx="38" fill="{body}"/>'
        f'<circle cx="512" cy="322" r="128" fill="{body}"/>{highlight}'
        f'<ellipse cx="512" cy="452" rx="116" ry="34" fill="{collar}"/>'
    )
    group = parts if mono else f'<g filter="url(#shadow{uid})">{parts}</g>'
    t = f"translate({S/2} {S/2}) scale({scale}) translate({-S/2} {-S/2})"
    return f"<defs>{defs}</defs><g transform=\"{t}\">{group}</g>"


def svg(body):
    return f'<svg xmlns="http://www.w3.org/2000/svg" width="{S}" height="{S}" viewBox="0 0 {S} {S}">{body}</svg>'


OUTPUTS = {
    os.path.join(IMAGES, "icon.png"): (svg(background() + pawn()), 1024),
    os.path.join(IMAGES, "android-icon-foreground.png"): (svg(pawn(ADAPTIVE_SCALE)), 1024),
    os.path.join(IMAGES, "android-icon-background.png"): (svg(background()), 1024),
    os.path.join(IMAGES, "android-icon-monochrome.png"): (svg(pawn(ADAPTIVE_SCALE, mono="#ffffff")), 432),
    os.path.join(IMAGES, "splash-icon.png"): (svg(pawn()), 512),
    os.path.join(IMAGES, "favicon.png"): (svg(background() + pawn(1.12)), 96),
    os.path.join(ROOT, "store", "play", "icon-512.png"): (svg(background() + pawn()), 512),
}


def main():
    os.makedirs(SRC, exist_ok=True)
    for png_path, (source, size) in OUTPUTS.items():
        name = os.path.splitext(os.path.basename(png_path))[0]
        svg_path = os.path.join(SRC, f"{name}-{size}.svg")
        with open(svg_path, "w") as f:
            f.write(source)
        subprocess.run(["rsvg-convert", "-w", str(size), "-h", str(size), "-o", png_path, svg_path], check=True)
        print("wrote", os.path.relpath(png_path, ROOT), f"{size}x{size}")


if __name__ == "__main__":
    main()
