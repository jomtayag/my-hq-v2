"""Moving watermark that never sits on her head or face.

Usage: python src/watermark.py <in.mp4> <out.mp4> '<json settings>'
Settings (config.json "watermark"): lines, opacity, blur, sizeDiv, speedX, speedY.

The text block drifts over the whole frame like a bouncing screensaver (user, 2026-11-26). Faces
are found with OpenCV YuNet (models/, local and free) every other frame and grown into a head box
(hair above, a bit of neck below); the watermark bounces off a head box like off a frame edge, and
when a head moves onto it, it glides out of the way. The block is drawn once with PIL: white
text, a soft dark edge, faded to `opacity` and Gaussian-blurred by `blur`. Audio is copied.
"""
import json
import os
import random
import subprocess
import sys

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DET = os.path.join(ROOT, "models", "face_detection_yunet_2023mar.onnx")
FONT = "C:/Windows/Fonts/segoeuib.ttf"


def block(lines, size, opacity, blur):
    """RGBA numpy image of the watermark text (centered lines), faded and blurred."""
    font = ImageFont.truetype(FONT, size)
    stroke = max(2, size // 22)
    probe = ImageDraw.Draw(Image.new("RGBA", (10, 10)))
    boxes = [probe.textbbox((0, 0), l, font=font, stroke_width=stroke) for l in lines]
    gap = int(size * 0.22)
    tw = max(b[2] - b[0] for b in boxes)
    th = sum(b[3] - b[1] for b in boxes) + gap * (len(lines) - 1)
    pad = int(blur * 3) + stroke + 4
    img = Image.new("RGBA", (tw + pad * 2, th + pad * 2), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    y = pad
    for l, b in zip(lines, boxes):
        w = b[2] - b[0]
        d.text((pad + (tw - w) / 2 - b[0], y - b[1]), l, font=font, fill=(255, 255, 255, 255), stroke_width=stroke, stroke_fill=(0, 0, 0, 120))
        y += (b[3] - b[1]) + gap
    if blur > 0:
        img = img.filter(ImageFilter.GaussianBlur(blur))
    a = np.array(img).astype(np.float32)
    a[..., 3] *= opacity
    return a  # RGBA float


def main():
    src, out, cfg = sys.argv[1], sys.argv[2], json.loads(sys.argv[3])
    lines = [str(l).strip() for l in cfg.get("lines", []) if str(l).strip()]
    cap = cv2.VideoCapture(src)
    fps = cap.get(cv2.CAP_PROP_FPS) or 30
    W, H = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH)), int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
    wm = block(lines, round(H / float(cfg.get("sizeDiv", 44))), float(cfg.get("opacity", 0.38)), float(cfg.get("blur", 2.4)))
    bh, bw = wm.shape[:2]
    rgb, alpha = wm[..., 2::-1][..., :3], wm[..., 3:4] / 255.0  # BGR order for OpenCV frames
    sx = W / 1080.0
    vx, vy = float(cfg.get("speedX", 110)) * sx, float(cfg.get("speedY", 45)) * sx
    m = int(W * 0.03)
    # Vertical range (user, 2026-11-26: "a little bit under the middle"): the block's top moves
    # between bandTop and bandBottom of the height; sideways it still crosses the whole width.
    ytop = max(m, int(H * float(cfg.get("bandTop", 0.45))))
    ybot = min(H - m - bh, int(H * float(cfg.get("bandBottom", 0.56))))
    if ybot <= ytop:
        ybot = ytop + 1
    dt = 1.0 / fps

    dw = 360  # face detection on a small copy
    dh = int(round(H * dw / W))
    det = cv2.FaceDetectorYN.create(DET, "", (dw, dh), 0.6, 0.3, 5000)
    heads, seen_at = [], -99.0

    def find_heads(frame, t):
        nonlocal heads, seen_at
        small = cv2.resize(frame, (dw, dh))
        _, faces = det.detect(small)
        k = W / dw
        found = []
        for f in faces if faces is not None else []:
            x, y, w, h = [float(v) * k for v in f[:4]]
            # Head: hair above and around the face, a little neck below, plus a margin.
            found.append((x - 0.55 * w - 20 * sx, y - 0.85 * h - 20 * sx, x + 1.55 * w + 20 * sx, y + 1.45 * h + 20 * sx))
        if found:
            heads, seen_at = found, t
        elif t - seen_at > 0.6:  # keep the last heads through short misses
            heads = []

    def hits(x, y):
        return [b for b in heads if x < b[2] and x + bw > b[0] and y < b[3] and y + bh > b[1]]

    ok, frame = cap.read()
    if not ok:
        sys.exit("no frames")
    find_heads(frame, 0.0)
    # Start on a free spot: try spots over the frame in a fixed shuffled order.
    rnd = random.Random(os.path.basename(src))
    spots = [(m + (W - bw - 2 * m) * i / 4, ytop + (ybot - ytop) * j / 3) for i in range(5) for j in range(4)]
    rnd.shuffle(spots)
    x, y = next((p for p in spots if not hits(*p)), spots[0])
    if rnd.random() < 0.5:
        vx = -vx
    if rnd.random() < 0.5:
        vy = -vy

    enc = subprocess.Popen([
        "ffmpeg", "-y", "-v", "error",
        "-f", "rawvideo", "-pix_fmt", "bgr24", "-s", f"{W}x{H}", "-r", f"{fps}", "-i", "-",
        "-i", src, "-map", "0:v", "-map", "1:a?", "-c:v", "libx264", "-preset", "medium", "-crf", "17",
        "-pix_fmt", "yuv420p", "-c:a", "copy", "-shortest", "-movflags", "+faststart", out,
    ], stdin=subprocess.PIPE)
    i = 0
    while ok:
        t = i * dt
        if i % 2 == 0:
            find_heads(frame, t)
        # Move one step; bounce off the frame edges.
        nx, ny = x + vx * dt, y + vy * dt
        if nx < m or nx + bw > W - m:
            vx = -vx
            nx = min(max(nx, m), W - m - bw)
        if ny < ytop or ny > ybot:
            vy = -vy
            ny = min(max(ny, ytop), ybot)
        if hits(nx, ny):
            # Bounce off the head: flip the direction that gets clear.
            for fx, fy in ((-1, 1), (1, -1), (-1, -1)):
                cx, cy = x + fx * vx * dt, y + fy * vy * dt
                if not hits(cx, cy) and m <= cx <= W - m - bw and ytop <= cy <= ybot:
                    vx, vy, nx, ny = fx * vx, fy * vy, cx, cy
                    break
            else:
                # A head moved onto it: glide out the shortest way, fast.
                b = hits(x, y)[0] if hits(x, y) else hits(nx, ny)[0]
                opts = [(b[0] - bw - 2 - x, 0), (b[2] + 2 - x, 0), (0, b[1] - bh - 2 - y), (0, b[3] + 2 - y)]
                opts = [o for o in opts if m <= x + o[0] <= W - m - bw and ytop <= y + o[1] <= ybot] or opts
                ox, oy = min(opts, key=lambda o: abs(o[0]) + abs(o[1]))
                step = 45 * sx
                nx = x + max(-step, min(step, ox))
                ny = y + max(-step, min(step, oy))
                if ox:
                    vx = abs(vx) * (1 if ox > 0 else -1)
                if oy:
                    vy = abs(vy) * (1 if oy > 0 else -1)
                nx = min(max(nx, m), W - m - bw)
                ny = min(max(ny, ytop), ybot)
        x, y = nx, ny
        ix, iy = int(round(x)), int(round(y))
        roi = frame[iy:iy + bh, ix:ix + bw].astype(np.float32)
        frame[iy:iy + bh, ix:ix + bw] = (roi * (1 - alpha) + rgb * alpha).astype(np.uint8)
        enc.stdin.write(frame.tobytes())
        i += 1
        ok, frame = cap.read()
    cap.release()
    enc.stdin.close()
    sys.exit(enc.wait())


if __name__ == "__main__":
    main()
