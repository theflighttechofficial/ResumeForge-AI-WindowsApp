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
