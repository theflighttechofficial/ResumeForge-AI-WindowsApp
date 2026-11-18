"""Generates docs/social-preview.png (1280x640) for GitHub → Settings → Social preview:
the app mark, name and one-line pitch on the left, an ATS Analyzer screenshot on the right."""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
W, H = 1280, 640

def font(size: int, bold: bool = False) -> ImageFont.FreeTypeFont:
    for name in (["segoeuib.ttf", "arialbd.ttf", "DejaVuSans-Bold.ttf"] if bold else ["segoeui.ttf", "arial.ttf", "DejaVuSans.ttf"]):
        try:
            return ImageFont.truetype(name, size)
        except OSError:
            continue
    return ImageFont.load_default()

img = Image.new("RGB", (W, H), (10, 16, 38))
d = ImageDraw.Draw(img)
# soft accent glow
glow = Image.new("RGBA", (W, H), (0, 0, 0, 0))
ImageDraw.Draw(glow).ellipse([-200, -260, 700, 640], fill=(47, 91, 234, 70))
img.paste(glow, (0, 0), glow)

icon = Image.open(ROOT / "desktop" / "build" / "icon.png").convert("RGBA").resize((96, 96), Image.LANCZOS)
img.paste(icon, (72, 96), icon)
d.text((72, 224), "ResumeForge AI", font=font(64, True), fill=(255, 255, 255))
lines = ["Check and tailor your resume", "for ATS — on your own PC,", "with a private local AI."]
for i, line in enumerate(lines):
    d.text((72, 316 + i * 46), line, font=font(36), fill=(203, 213, 255))
d.text((72, 492), "Windows app  ·  Ollama  ·  MIT", font=font(26), fill=(148, 163, 214))

shot = Image.open(ROOT / "docs" / "screenshots" / "ats-analyzer.png").convert("RGB")
shot.thumbnail((560, 420), Image.LANCZOS)
x, y = W - shot.width - 64, (H - shot.height) // 2
d.rounded_rectangle([x - 6, y - 6, x + shot.width + 6, y + shot.height + 6], radius=14, fill=(30, 41, 82))
img.paste(shot, (x, y))

out = ROOT / "docs" / "social-preview.png"
img.save(out, optimize=True)
print("wrote", out)
