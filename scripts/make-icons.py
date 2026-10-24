"""Generates the Windows app icon (desktop/build/icon.ico + icon.png) from the
ResumeForge mark: a white bolt on a rounded blue square (same as favicon.svg)."""
from pathlib import Path
from PIL import Image, ImageDraw

OUT = Path(__file__).resolve().parent.parent / "desktop" / "build"
OUT.mkdir(parents=True, exist_ok=True)

def mark(size: int) -> Image.Image:
    s = 4  # supersample for smooth edges
    W = size * s
    img = Image.new("RGBA", (W, W), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.rounded_rectangle([0, 0, W - 1, W - 1], radius=int(W * 0.25), fill=(47, 91, 234, 255))
    # bolt path from favicon.svg (32x32 grid)
    pts = [(10, 8), (20, 8), (17, 14), (22, 14), (12, 25), (15, 17), (10, 17)]
    d.polygon([(x / 32 * W, y / 32 * W) for x, y in pts], fill=(255, 255, 255, 255))
    return img.resize((size, size), Image.LANCZOS)

big = mark(512)
big.save(OUT / "icon.png")
big.save(OUT / "icon.ico", sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
print("wrote", OUT / "icon.ico", OUT / "icon.png")

# Microsoft Store (MSIX) tile assets, from icon.png, into desktop/build/appx/ (electron-builder's
# appx asset folder and file names). Transparent background with padding, like Windows 11 icons.
APPX = OUT / "appx"
APPX.mkdir(exist_ok=True)
source = Image.open(OUT / "icon.png").convert("RGBA")

def tile(w: int, h: int, fill: float) -> Image.Image:
    """The mark centred on a transparent w x h canvas, `fill` = mark size / shorter side."""
    side = max(1, round(min(w, h) * fill))
    img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    img.alpha_composite(source.resize((side, side), Image.LANCZOS), ((w - side) // 2, (h - side) // 2))
    return img

assets = {
    "StoreLogo.png": tile(50, 50, 0.875),
    "Square44x44Logo.png": tile(44, 44, 0.875),
    "SmallTile.png": tile(71, 71, 0.6),
    "Square150x150Logo.png": tile(150, 150, 0.5),
    "Wide310x150Logo.png": tile(310, 150, 0.5),
    "LargeTile.png": tile(310, 310, 0.4),
    "SplashScreen.png": tile(620, 300, 0.5),
}
# taskbar / Start / Explorer sizes; the unplated variants are drawn without a tile plate
for size in (16, 24, 32, 48, 256):
    assets[f"Square44x44Logo.targetsize-{size}.png"] = tile(size, size, 0.875)
    assets[f"Square44x44Logo.targetsize-{size}_altform-unplated.png"] = tile(size, size, 0.875)
for name, img in assets.items():
    img.save(APPX / name)
print("wrote", len(assets), "Store assets to", APPX)
