"""Watermark on a generated photo (user, 2026-11-29: "in all of my generated videos or photos").

Usage: python src/watermark_img.py <in.jpg|png|webp> <out.jpg> '<json settings>'
Same text block as the videos (src/watermark.py: white text, soft dark edge). It sits a little
under the middle like on the videos, and moves aside if that spot is on a face (OpenCV YuNet,
local and free). Photos use `photoOpacity` (default 0.3): the videos' faint 5% is invisible on a
still image.
"""
import json
import os
import sys

import cv2
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from watermark import block, DET  # noqa: E402


def main():
    src, out, cfg = sys.argv[1], sys.argv[2], json.loads(sys.argv[3])
    lines = [str(l).strip() for l in cfg.get("lines", []) if str(l).strip()]
    img = cv2.imdecode(np.fromfile(src, dtype=np.uint8), cv2.IMREAD_COLOR)
    if img is None:
        sys.exit("cannot read image")
    H, W = img.shape[:2]
    wm = block(lines, round(H / float(cfg.get("photoSizeDiv", cfg.get("sizeDiv", 44)))), float(cfg.get("photoOpacity", 0.3)), float(cfg.get("blur", 0)))
    bh, bw = wm.shape[:2]
    m = int(W * 0.04)
    heads = []
    if os.path.exists(DET):
        dw = 360
        dh = int(round(H * dw / W))
        det = cv2.FaceDetectorYN.create(DET, "", (dw, dh), 0.6, 0.3, 5000)
        _, faces = det.detect(cv2.resize(img, (dw, dh)))
        k = W / dw
        for f in faces if faces is not None else []:
            x, y, w, h = [float(v) * k for v in f[:4]]
            heads.append((x - w * 0.4, y - h * 0.8, x + w * 1.4, y + h * 1.4))  # hair above, neck below
    # Candidates: a little under the middle (center, then sides), then the bottom.
    ys = [int(H * float(cfg.get("bandTop", 0.45)) + H * 0.05), int(H * 0.72), H - m - bh]
    xs = [(W - bw) // 2, m, W - m - bw]
    pos = None
    for y in ys:
        for x in xs:
            y2 = min(max(m, y), H - m - bh)
            if not any(x < hx2 and x + bw > hx1 and y2 < hy2 and y2 + bh > hy1 for hx1, hy1, hx2, hy2 in heads):
                pos = (x, y2)
                break
        if pos:
            break
    x, y = pos or ((W - bw) // 2, H - m - bh)
    x, y = max(0, x), max(0, y)
    bw2, bh2 = min(bw, W - x), min(bh, H - y)
    part = wm[:bh2, :bw2]
    rgb, alpha = part[..., 2::-1][..., :3], part[..., 3:4] / 255.0
    roi = img[y:y + bh2, x:x + bw2].astype(np.float32)
    img[y:y + bh2, x:x + bw2] = (roi * (1 - alpha) + rgb * alpha).clip(0, 255).astype(np.uint8)
    ok, buf = cv2.imencode(".jpg", img, [cv2.IMWRITE_JPEG_QUALITY, 95])
    if not ok:
        sys.exit("cannot write image")
    buf.tofile(out)


if __name__ == "__main__":
    main()
