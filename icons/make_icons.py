#!/usr/bin/env python3
"""PWAアイコン（PNG）とSVGを外部素材なしで生成する。
   使い方: python3 icons/make_icons.py  （このファイルのあるディレクトリ基準で出力）
"""
import math
import os
from PIL import Image, ImageDraw, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
S = 4  # スーパーサンプリング倍率


def lerp(a, b, t):
    return tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(3))


def draw_icon(size, maskable=False):
    W = size * S
    img = Image.new("RGBA", (W, W), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    inset = 0
    if maskable:
        inset = int(W * 0.09)
    # 背景（角丸＋放射グラデーション）
    r = int(W * 0.22)
    bg = Image.new("RGBA", (W, W), (0, 0, 0, 0))
    bd = ImageDraw.Draw(bg)
    bd.rounded_rectangle([inset, inset, W - 1 - inset, W - 1 - inset], radius=r, fill=(11, 14, 22, 255))
    glow = Image.new("RGBA", (W, W), (0, 0, 0, 0))
    gd = ImageDraw.Draw(glow)
    cx = cy = W // 2
    maxr = int(W * 0.55)
    for i in range(maxr, 0, -1):
        t = 1 - i / maxr
        col = lerp((16, 26, 52), (34, 96, 170), t ** 1.6)
        a = int(120 * (t ** 2))
        gd.ellipse([cx - i, cy - i, cx + i, cy + i], fill=col + (a,))
    glow = glow.filter(ImageFilter.GaussianBlur(W * 0.02))
    mask = Image.new("L", (W, W), 0)
    ImageDraw.Draw(mask).rounded_rectangle([inset, inset, W - 1 - inset, W - 1 - inset], radius=r, fill=255)
    bg.paste(glow, (0, 0), mask)
    img.alpha_composite(bg)
    d = ImageDraw.Draw(img)

    c = W / 2
    # 六角形の隊章フレーム
    hx = W * 0.33
    pts = []
    for i in range(6):
        a = math.radians(-90 + i * 60)
        pts.append((c + math.cos(a) * hx, c + math.sin(a) * hx))
    d.line(pts + [pts[0]], fill=(150, 220, 255, 235), width=int(W * 0.026), joint="curve")

    # 交差する2本の刃（トリガー）
    blade = (34, 234, 255, 255)
    for sgn in (-1, 1):
        x0, y0 = c - sgn * W * 0.20, c + W * 0.20
        x1, y1 = c + sgn * W * 0.20, c - W * 0.20
        d.line([(x0, y0), (x1, y1)], fill=blade, width=int(W * 0.045))
        # 刃先の光
        d.ellipse([x1 - W * 0.03, y1 - W * 0.03, x1 + W * 0.03, y1 + W * 0.03], fill=(235, 255, 255, 255))

    # 中央のキューブ（トリガー・キューブ）
    cs = W * 0.075
    d.polygon([(c, c - cs), (c + cs, c), (c, c + cs), (c - cs, c)], fill=(11, 14, 22, 255), outline=(190, 245, 255, 255), width=int(W * 0.012))

    # 3on3 の3点
    for i, dx in enumerate((-1, 0, 1)):
        x = c + dx * W * 0.145
        y = c + W * 0.395
        rad = W * 0.019 if i != 1 else W * 0.026
        d.ellipse([x - rad, y - rad, x + rad, y + rad], fill=(255, 255, 255, 240) if i != 1 else (120, 230, 255, 255))

    return img.resize((size, size), Image.LANCZOS)


def main():
    draw_icon(512).save(os.path.join(HERE, "icon-512.png"))
    draw_icon(192).save(os.path.join(HERE, "icon-192.png"))
    draw_icon(512, maskable=True).save(os.path.join(HERE, "icon-maskable-512.png"))
    draw_icon(180).save(os.path.join(HERE, "apple-touch-icon.png"))
    svg = """<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">
  <defs>
    <radialGradient id="g" cx="50%" cy="50%" r="55%">
      <stop offset="0" stop-color="#2260aa"/>
      <stop offset="1" stop-color="#0b0e16"/>
    </radialGradient>
  </defs>
  <rect x="0" y="0" width="512" height="512" rx="112" fill="#0b0e16"/>
  <rect x="0" y="0" width="512" height="512" rx="112" fill="url(#g)"/>
  <polygon points="256,87 403,172 403,341 256,425 109,341 109,172" fill="none" stroke="#96dcff" stroke-width="13"/>
  <line x1="154" y1="358" x2="358" y2="154" stroke="#22eaff" stroke-width="23" stroke-linecap="round"/>
  <line x1="358" y1="358" x2="154" y2="154" stroke="#22eaff" stroke-width="23" stroke-linecap="round"/>
  <circle cx="154" cy="154" r="15" fill="#ebffff"/>
  <circle cx="358" cy="154" r="15" fill="#ebffff"/>
  <polygon points="256,217 295,256 256,295 217,256" fill="#0b0e16" stroke="#bef5ff" stroke-width="6"/>
  <circle cx="182" cy="458" r="10" fill="#ffffff"/>
  <circle cx="256" cy="458" r="13" fill="#78e6ff"/>
  <circle cx="330" cy="458" r="10" fill="#ffffff"/>
</svg>
"""
    with open(os.path.join(HERE, "icon.svg"), "w", encoding="utf-8") as f:
        f.write(svg)
    print("icons written to", HERE)


if __name__ == "__main__":
    main()
