#!/usr/bin/env python3
"""
Cutest Cat Photo Contest — entry program (make.fun, program/v1).

DRAW BRIEF (as given): A tiny orange tabby kitten with huge round amber
eyes peeking over a soft cream knitted blanket, one small paw raised, in a
warm sunlit windowsill with a small butterfly hovering just out of reach;
flat soft vector illustration with gentle gradients and soft shadows; soft
directional key light from upper left; straight-on close portrait; smooth
matte texture, warm cream/amber/honey palette. The cat fills 40-60% of the
canvas, centred in the middle square, and reads clearly at 343 px thumbnail
width. NO text in the image at all.

RUN:  python3 main.py [--seed N]
Writes entry.png (1024x1024, < 1 MiB) into $MAKEFUN_OUTPUT_DIR (default
/output). Python 3.13 stdlib + Pillow only, no network, deterministic:
a fixed seed gives byte-identical output.
"""

import argparse
import math
import os
import random
import sys

from PIL import Image, ImageDraw, ImageFilter

W = H = 1024
SS = 2  # supersampling factor: draw at 2048, downscale for smooth edges


# ---------------------------------------------------------------- helpers
def _layer(size=W * SS):
    return Image.new("RGBA", (size, size), (0, 0, 0, 0))


def _soft_ellipse(img, box, fill, blur):
    """Draw an ellipse on its own layer, blur it, composite back (soft shadow/glow)."""
    lay = _layer()
    d = ImageDraw.Draw(lay)
    d.ellipse(box, fill=fill)
    lay = lay.filter(ImageFilter.GaussianBlur(blur))
    img.alpha_composite(lay)


def _vgrad(img, top, bottom):
    """Vertical gradient background, drawn line by line (deterministic)."""
    d = ImageDraw.Draw(img)
    n = H * SS
    for y in range(n):
        t = y / (n - 1)
        c = tuple(int(top[i] + (bottom[i] - top[i]) * t) for i in range(3))
        d.line([(0, y), (W * SS, y)], fill=c + (255,))


def _poly(img, pts, fill):
    ImageDraw.Draw(img).polygon([(x * SS, y * SS) for x, y in pts], fill=fill)


def _ell(img, cx, cy, rx, ry, fill, outline=None, width=1):
    d = ImageDraw.Draw(img)
    d.ellipse([(cx - rx) * SS, (cy - ry) * SS, (cx + rx) * SS, (cy + ry) * SS],
              fill=fill, outline=outline, width=width * SS)


def _arc(img, box, start, end, fill, width=1):
    d = ImageDraw.Draw(img)
    d.arc([v * SS for v in box], start, end, fill=fill, width=width * SS)


def _line(img, pts, fill, width=1):
    d = ImageDraw.Draw(img)
    d.line([(x * SS, y * SS) for x, y in pts], fill=fill, width=width * SS)


def _rr(img, box, radius, fill, outline=None, width=1):
    d = ImageDraw.Draw(img)
    d.rounded_rectangle([v * SS for v in box], radius=radius * SS,
                        fill=fill, outline=outline, width=width * SS)


# ---------------------------------------------------------------- scene
def draw(seed):
    rnd = random.Random(seed)
    # Per-seed charm variation: butterfly hover spot + head tilt + paw lift.
    tilt = rnd.uniform(-3.0, 3.0)          # degrees, head + ears
    bfly = (770 + rnd.uniform(-40, 40), 285 + rnd.uniform(-35, 35))
    paw_lift = rnd.uniform(-14, 6)         # px, raised paw height
    yarn_roll = rnd.uniform(-6, 6)

    img = Image.new("RGBA", (W * SS, H * SS), (0, 0, 0, 0))
    _vgrad(img, (255, 246, 227), (247, 214, 158))  # cream -> honey wall

    # --- sun glow, upper left -------------------------------------------------
    glow = _layer()
    ImageDraw.Draw(glow).ellipse([(-260) * SS, (-260) * SS, 620 * SS, 620 * SS],
                                 fill=(255, 244, 190, 150))
    img.alpha_composite(glow.filter(ImageFilter.GaussianBlur(140 * SS)))

    # --- soft light rays from upper left --------------------------------------
    rays = _layer()
    rd = ImageDraw.Draw(rays)
    for (x0, x1, a) in ((60, 200, 26), (330, 430, 18), (560, 640, 12)):
        rd.polygon([(x0 * SS, 0), (x1 * SS, 0), ((x1 + 260) * SS, H * SS),
                    ((x0 + 260) * SS, H * SS)], fill=(255, 252, 235, a))
    img.alpha_composite(rays.filter(ImageFilter.GaussianBlur(18 * SS)))

    # --- dust motes drifting in the light --------------------------------------
    for _ in range(14):
        x = rnd.uniform(80, 620)
        y = rnd.uniform(120, 640)
        r = rnd.uniform(2.0, 4.5)
        _ell(img, x, y, r, r, (255, 250, 225, 110))

    # --- windowsill (warm wood ledge, bottom band) -----------------------------
    _poly(img, [(0, 838), (1024, 838), (1024, 1024), (0, 1024)],
          (232, 178, 105, 255))
    _poly(img, [(0, 838), (1024, 838), (1024, 862), (0, 862)], (214, 158, 88, 255))
    _line(img, [(0, 838), (1024, 838)], (190, 132, 66, 255), 4)
    # soft shadow where the blanket meets the sill
    _soft_ellipse(img, (120 * SS, 880 * SS, 904 * SS, 1000 * SS),
                  (120, 70, 20, 70), 26 * SS)

    # --- butterfly (small, upper right, just out of reach) ----------------------
    bx, by = bfly
    wing = (255, 158, 61, 255)
    wing2 = (255, 196, 110, 255)
    for sgn in (-1, 1):
        _ell(img, bx + sgn * 26, by - 12, 30, 20, wing)
        _ell(img, bx + sgn * 22, by + 16, 22, 15, wing2)
        _ell(img, bx + sgn * 14, by - 8, 12, 8, (255, 226, 160, 255))
    _ell(img, bx, by, 6, 20, (96, 58, 32, 255))
    _line(img, [(bx - 3, by - 18), (bx - 14, by - 38)], (96, 58, 32, 255), 3)
    _line(img, [(bx + 3, by - 18), (bx + 14, by - 38)], (96, 58, 32, 255), 3)
    _ell(img, bx - 14, by - 38, 3, 3, (96, 58, 32, 255))
    _ell(img, bx + 14, by - 38, 3, 3, (96, 58, 32, 255))

    # --- kitten: build head + ears on a layer so the whole head can tilt -------
    head = _layer()
    cx, cy = 512, 468          # head centre
    ORANGE = (245, 165, 74, 255)
    ORANGE_D = (222, 128, 43, 255)
    ORANGE_L = (252, 196, 120, 255)
    CREAM = (255, 244, 222, 255)
    PINK = (247, 178, 160, 255)

    # ears (pointed triangles, pink inner)
    _poly(head, [(cx - 168, cy - 108), (cx - 196, cy - 268), (cx - 52, cy - 168)],
          ORANGE)
    _poly(head, [(cx + 168, cy - 108), (cx + 196, cy - 268), (cx + 52, cy - 168)],
          ORANGE)
    _poly(head, [(cx - 146, cy - 128), (cx - 162, cy - 228), (cx - 78, cy - 160)],
          PINK)
    _poly(head, [(cx + 146, cy - 128), (cx + 162, cy - 228), (cx + 78, cy - 160)],
          PINK)
    # (ear tips stay clean orange — no tuft marks, they read as white flags)

    # head: wide cheeks, slightly flattened top
    _ell(head, cx, cy, 218, 196, ORANGE)
    _ell(head, cx - 150, cy + 40, 62, 78, ORANGE)   # cheek tufts
    _ell(head, cx + 150, cy + 40, 62, 78, ORANGE)
    # forehead tabby stripes (sit ON the forehead, below the head's top edge)
    for dx, ln in ((-78, 40), (0, 50), (78, 40)):
        _arc(head, (cx + dx - 24, cy - 178, cx + dx + 24, cy - 178 + ln * 2),
             200, 340, ORANGE_D, 7)
    # cheek stripes
    for sgn in (-1, 1):
        _line(head, [(cx + sgn * 178, cy + 6), (cx + sgn * 214, cy + 22)],
              ORANGE_D, 7)
        _line(head, [(cx + sgn * 182, cy + 44), (cx + sgn * 216, cy + 58)],
              ORANGE_D, 7)

    # muzzle: pale cream patch
    _ell(head, cx, cy + 92, 118, 74, CREAM)
    _ell(head, cx - 62, cy + 96, 46, 40, CREAM)
    _ell(head, cx + 62, cy + 96, 46, 40, CREAM)

    # --- huge round amber eyes (the cuteness hinge) -----------------------------
    for sgn in (-1, 1):
        ex, ey = cx + sgn * 96, cy - 6
        _ell(head, ex, ey, 56, 58, (255, 255, 255, 255))          # eye white rim
        _ell(head, ex, ey, 50, 52, (232, 134, 46, 255))           # amber iris
        _ell(head, ex, ey, 50, 52, None, (176, 96, 26, 255), 4)   # iris rim
        _ell(head, ex, ey - 6, 34, 36, (244, 164, 62, 255))       # iris glow
        _ell(head, ex, ey + 2, 21, 30, (43, 26, 18, 255))         # pupil
        _ell(head, ex - 16, ey - 20, 15, 15, (255, 255, 255, 255))  # big highlight
        _ell(head, ex + 14, ey + 18, 6, 6, (255, 255, 255, 255))    # sparkle
        # upper lash line
        _arc(head, (ex - 52, ey - 58, ex + 52, ey + 46), 200, 340, (120, 66, 30, 255), 6)

    # nose: tiny pink rounded triangle
    _poly(head, [(cx - 24, cy + 62), (cx + 24, cy + 62), (cx, cy + 92)],
          (240, 130, 130, 255))
    _ell(head, cx, cy + 64, 24, 10, (240, 130, 130, 255))
    # mouth: small "w"
    _arc(head, (cx - 34, cy + 88, cx, cy + 122), 20, 160, (150, 84, 44, 255), 5)
    _arc(head, (cx, cy + 88, cx + 34, cy + 122), 20, 160, (150, 84, 44, 255), 5)
    # whiskers
    for sgn in (-1, 1):
        for k, (dy, drop) in enumerate(((66, 6), (88, 26), (108, 48))):
            _line(head, [(cx + sgn * 96, cy + dy),
                         (cx + sgn * 208, cy + dy + drop)],
                  (255, 246, 228, 210), 4)

    head = head.rotate(tilt, resample=Image.BICUBIC, center=(cx * SS, cy * SS))
    img.alpha_composite(head)

    # --- chest fur peeking over the blanket --------------------------------------
    _ell(img, 512, 700, 150, 90, ORANGE)
    _ell(img, 512, 690, 120, 62, ORANGE_L)
    for dx in (-64, 0, 64):
        _arc(img, (512 + dx - 18, 668, 512 + dx + 18, 704), 200, 340, ORANGE_D, 6)

    # --- cream knitted blanket, draped over the sill ------------------------------
    bl = _layer()
    top = [(x, 716 + 14 * math.sin(x / 150.0)) for x in range(0, 1025, 32)]
    pts = top + [(1024, 1024), (0, 1024)]
    _poly(bl, pts, (255, 253, 246, 255))
    # fold shadows: soft arcs following the drape
    for fx, fw in ((180, 260), (512, 320), (830, 260)):
        _soft_ellipse(bl, ((fx - fw // 2) * SS, 760 * SS,
                           (fx + fw // 2) * SS, 900 * SS),
                      (214, 178, 130, 90), 22 * SS)
    # knit texture: rows of tiny "v" stitches, sparse and low contrast
    kd = ImageDraw.Draw(bl)
    for row, y in enumerate(range(792, 1010, 46)):
        for x in range(30 + (row % 2) * 23, 1000, 46):
            kd.arc([(x - 8) * SS, (y - 8) * SS, (x + 8) * SS, (y + 8) * SS],
                   20, 160, fill=(238, 214, 178, 80), width=3 * SS)
    # blanket top edge highlight
    _line(bl, [(x, 716 + 14 * math.sin(x / 150.0)) for x in range(0, 1025, 16)],
          (255, 255, 255, 255), 6)
    img.alpha_composite(bl.filter(ImageFilter.GaussianBlur(0.6 * SS)))

    # --- one small paw raised over the blanket edge --------------------------------
    paw = _layer()
    px, py = 716, 700 + paw_lift
    _ell(paw, px, py, 66, 52, ORANGE)
    _ell(paw, px, py - 6, 54, 40, ORANGE_L)
    for dx in (-30, 0, 30):  # toe bumps
        _ell(paw, px + dx, py - 44, 20, 16, ORANGE)
    for dx in (-26, 0, 26):  # pink toe beans
        _ell(paw, px + dx, py - 34, 9, 12, (247, 178, 160, 255))
    _ell(paw, px, py + 6, 22, 14, (247, 178, 160, 255))  # main pad
    paw = paw.rotate(-14, resample=Image.BICUBIC, center=(px * SS, py * SS))
    img.alpha_composite(paw)

    # soft shadow under the raised paw on the blanket
    _soft_ellipse(img, (640 * SS, 742 * SS, 800 * SS, 800 * SS),
                  (150, 100, 50, 70), 12 * SS)

    # --- tiny yarn ball on the sill, bottom left (warmth prop) ---------------------
    yx, yy = 176 + yarn_roll, 928
    _ell(img, yx, yy, 52, 52, (214, 92, 74, 255))
    # wrap lines clipped to the ball's circle so none stick out like legs
    yl = _layer()
    yd = ImageDraw.Draw(yl)
    for k in range(-2, 3):
        yd.arc([(yx - 52) * SS, (yy - 52 + k * 20) * SS,
                (yx + 52) * SS, (yy + 52 + k * 20) * SS],
               300, 420, fill=(176, 66, 52, 255), width=5 * SS)
    ymask = Image.new("L", (W * SS, H * SS), 0)
    ImageDraw.Draw(ymask).ellipse([(yx - 52) * SS, (yy - 52) * SS,
                                   (yx + 52) * SS, (yy + 52) * SS], fill=255)
    img.alpha_composite(Image.composite(yl, _layer(), ymask))
    _line(img, [(yx + 40, yy - 20), (yx + 96, yy - 52)], (214, 92, 74, 255), 5)
    _ell(img, yx + 96, yy - 52, 6, 6, (214, 92, 74, 255))

    # --- gentle warm vignette to hold the centre -----------------------------------
    vg = _layer()
    ImageDraw.Draw(vg).rectangle([0, 0, W * SS, H * SS], fill=(120, 70, 20, 0))
    mask = Image.new("L", (W * SS, H * SS), 0)
    ImageDraw.Draw(mask).ellipse([(-140) * SS, (-140) * SS,
                                  (W + 140) * SS, (H + 140) * SS], fill=255)
    mask = mask.filter(ImageFilter.GaussianBlur(160 * SS))
    warm = Image.new("RGBA", (W * SS, H * SS), (122, 72, 22, 46))
    img.alpha_composite(Image.composite(Image.new("RGBA", (W * SS, H * SS), (0, 0, 0, 0)),
                                        warm, mask))

    return img.convert("RGB").resize((W, H), Image.LANCZOS)


def main(argv=None):
    ap = argparse.ArgumentParser(description="Draw the cutest cat (1024x1024 PNG).")
    ap.add_argument("--seed", type=int, default=2,
                    help="deterministic seed (default 2: seed-sweep winner — "
                         "slight head tilt, butterfly clear of the ear)")
    args = ap.parse_args(argv)

    out_dir = os.environ.get("MAKEFUN_OUTPUT_DIR", "/output")
    os.makedirs(out_dir, exist_ok=True)
    out_path = os.path.join(out_dir, "entry.png")

    img = draw(args.seed)
    img.save(out_path, format="PNG", optimize=True)
    print(f"wrote {out_path} {img.size[0]}x{img.size[1]} "
          f"seed={args.seed} bytes={os.path.getsize(out_path)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
