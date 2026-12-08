#!/usr/bin/env python3
"""Generate every Sumgrey Data brand asset from code.

Run from the repo root:  python scripts/brand/build_brand.py

Outputs
  design/logo/                 the logo: symbol and lockup (light/dark)
  apps/web/src/ui/assets/      app logo (sidebar), sign-in logos, sign-in backgrounds
  apps/web/dist/public/        favicon.svg, favicon.ico, os-favicon.ico

The wordmark is converted to vector paths with fontTools (Inter Bold), so the SVGs do not
depend on any installed font. Requires: fonttools, Pillow.
"""
from __future__ import annotations

import math
from pathlib import Path

from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parents[2]
FONT = ROOT / "design" / "fonts" / "Inter-Bold.ttf"
DESIGN = ROOT / "design" / "logo"
UI_ICONS = ROOT / "apps" / "web" / "src" / "ui" / "assets" / "icons"
UI_IMAGES = ROOT / "apps" / "web" / "src" / "ui" / "assets" / "images"
PUBLIC = ROOT / "apps" / "web" / "dist" / "public"

INK = "#141413"
LIME = "#C6FF33"  # logo lime, as in the Sumgrey favicon
LIME_UI = "#D5FF45"  # primary lime used for fills in the product
WHITE = "#FFFFFF"
DARK_BG = "#0A0A0A"

# ---------------------------------------------------------------- symbols (32x32)


def mark(bg: str = INK, fg: str = LIME) -> str:
    """Dot + ring: the Sumgrey dot inside a three-quarter donut ring (a chart share)."""
    return (
        f'<circle cx="16" cy="16" r="15" fill="{bg}"/>'
        f'<circle cx="16" cy="16" r="4" fill="{fg}"/>'
        f'<path d="M16 7.5 A8.5 8.5 0 1 1 7.5 16" fill="none" stroke="{fg}" '
        f'stroke-width="3" stroke-linecap="round"/>'
    )


# ---------------------------------------------------------------- text to paths

_font = TTFont(FONT)
_glyphs = _font.getGlyphSet()
_cmap = _font.getBestCmap()
_upm = _font["head"].unitsPerEm
_hmtx = _font["hmtx"]


def text_path(text: str, x: float, baseline: float, size: float, tracking: float = 0.0):
    """Return (svg path d, advance width) for text set in Inter Bold."""
    scale = size / _upm
    pen = SVGPathPen(_glyphs)
    cursor = x
    for ch in text:
        name = _cmap[ord(ch)]
        tpen = TransformPen(pen, (scale, 0, 0, -scale, cursor, baseline))
        _glyphs[name].draw(tpen)
        cursor += _hmtx[name][0] * scale + tracking * size
    return pen.getCommands(), cursor - x - tracking * size


# ---------------------------------------------------------------- lockups


def lockup(theme: str) -> str:
    """Horizontal logo: symbol + "sumgrey" + lime pill "data"."""
    word_color = INK if theme == "light" else "#F2F3F1"
    sym_bg = INK if theme == "light" else "#F2F3F1"
    sym_fg = LIME if theme == "light" else INK
    if theme == "dark":
        # On dark backgrounds the symbol is inverted (light disc, ink mark) to keep its silhouette.
        sym = mark(bg=sym_bg, fg=sym_fg)
    else:
        sym = mark()
    word_d, word_w = text_path("sumgrey", 42, 23, 21, tracking=-0.035)
    pill_x = 42 + word_w + 7
    data_d, data_w = text_path("data", 0, 0, 15, tracking=-0.02)
    pill_w = data_w + 18
    data_d, _ = text_path("data", pill_x + 9, 21.4, 15, tracking=-0.02)
    width = math.ceil(pill_x + pill_w + 1)
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{width}" height="32" viewBox="0 0 {width} 32" '
        f'fill="none" role="img" aria-label="Sumgrey Data">'
        f"{sym}"
        f'<path d="{word_d}" fill="{word_color}"/>'
        f'<rect x="{pill_x:.2f}" y="5" width="{pill_w:.2f}" height="22" rx="11" fill="{LIME_UI}"/>'
        f'<path d="{data_d}" fill="{INK}"/>'
        f"</svg>"
    )


def app_symbol_svg() -> str:
    """Symbol for the app header: the disc colour follows the theme (--sg-logo-bg, see theme.scss)."""
    return symbol_svg().replace(
        f'r="15" fill="{INK}"', f'r="15" style="fill:var(--sg-logo-bg, {INK})"', 1
    )


def symbol_svg(size: int = 32) -> str:
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{size}" height="{size}" viewBox="0 0 32 32" '
        f'fill="none" role="img" aria-label="Sumgrey Data">{mark()}</svg>'
    )


# ---------------------------------------------------------------- raster assets


def draw_symbol_png(size: int) -> Image.Image:
    s = size * 4  # supersample, then downscale for smooth edges
    k = s / 32
    im = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    d.ellipse([1 * k, 1 * k, 31 * k, 31 * k], fill=INK)
    d.ellipse([12 * k, 12 * k, 20 * k, 20 * k], fill=LIME)
    mid, w = 8.5 * k, 3 * k  # centre-line radius and stroke width, as in the SVG
    outer = mid + w / 2  # PIL draws the arc width inwards from its bounding box
    box = [16 * k - outer, 16 * k - outer, 16 * k + outer, 16 * k + outer]
    d.arc(box, start=-90, end=180, fill=LIME, width=round(w))
    for ang in (-90, 180):  # round caps
        cx = 16 * k + mid * math.cos(math.radians(ang))
        cy = 16 * k + mid * math.sin(math.radians(ang))
        d.ellipse([cx - w / 2, cy - w / 2, cx + w / 2, cy + w / 2], fill=LIME)
    return im.resize((size, size), Image.LANCZOS)


def write_ico(path: Path) -> None:
    base = draw_symbol_png(256)
    base.save(path, format="ICO", sizes=[(16, 16), (32, 32), (48, 48), (64, 64)])


def auth_background(theme: str, path: Path) -> None:
    """Calm abstract background: large soft discs and a lime dot, Sumgrey style."""
    w, h = 2560, 1440
    bg = (239, 242, 245) if theme == "light" else (10, 10, 10)
    disc = (20, 20, 19) if theme == "light" else (28, 29, 24)
    im = Image.new("RGB", (w, h), bg)
    layer = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    d.ellipse([w * 0.58, -h * 0.35, w * 1.25, h * 0.85], fill=disc + (235 if theme == "light" else 255,))
    d.ellipse([w * 0.82, h * 0.18, w * 0.98, h * 0.46], fill=(213, 255, 69, 255))
    d.ellipse([-w * 0.2, h * 0.62, w * 0.28, h * 1.45], fill=(213, 255, 69, 70 if theme == "light" else 40))
    # dotted grid accent
    for i in range(9):
        for j in range(5):
            x, y = w * 0.08 + i * 34, h * 0.12 + j * 34
            d.ellipse([x - 3, y - 3, x + 3, y + 3], fill=(20, 20, 19, 70) if theme == "light" else (242, 243, 241, 60))
    layer = layer.filter(ImageFilter.GaussianBlur(1.2))
    im.paste(layer, (0, 0), layer)
    im.save(path, format="JPEG", quality=85, optimize=True, progressive=True)


def main() -> None:
    DESIGN.mkdir(parents=True, exist_ok=True)
    (DESIGN / "symbol.svg").write_text(symbol_svg(), encoding="utf-8")
    for theme in ("light", "dark"):
        (DESIGN / f"logo-{theme}.svg").write_text(lockup(theme), encoding="utf-8")

    # Product assets
    (UI_ICONS / "os-logo.svg").write_text(app_symbol_svg(), encoding="utf-8")
    (UI_ICONS / "dl-auth-logo-light.svg").write_text(lockup("light"), encoding="utf-8")
    (UI_ICONS / "dl-auth-logo-dark.svg").write_text(lockup("dark"), encoding="utf-8")
    (PUBLIC / "favicon.svg").write_text(symbol_svg(), encoding="utf-8")
    write_ico(PUBLIC / "favicon.ico")
    write_ico(PUBLIC / "os-favicon.ico")
    auth_background("light", UI_IMAGES / "dl-auth-background-light.jpg")
    auth_background("dark", UI_IMAGES / "dl-auth-background-dark.jpg")
    print("Brand assets written.")


if __name__ == "__main__":
    main()
