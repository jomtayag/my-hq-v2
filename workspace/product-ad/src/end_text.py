"""Big text BEHIND the person at the end of a video (the "text behind the subject" look).

Usage: python src/end_text.py <in.mp4> <out.mp4> <start seconds> <line> [line...]
From <start> to the end, each frame gets the text drawn into the background and the person
(cut out with OpenCV's PP-HumanSeg model, models/) drawn back on top, so the text sits behind
her. The text fades and scales in over 0.35s. Audio is copied unchanged. Local and free.
"""
import os
import subprocess
import sys

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SEG = os.path.join(ROOT, "models", "human_segmentation_pphumanseg_2023mar.onnx")
FONT = "C:/Windows/Fonts/impact.ttf" if os.path.exists("C:/Windows/Fonts/impact.ttf") else "C:/Windows/Fonts/segoeuib.ttf"
FADE = 0.35
POS_Y = float(os.environ.get("END_Y") or 0.30)  # center of the text block, 0-1 from the top
SCALE = float(os.environ.get("END_SCALE") or 1.0)

net = cv2.dnn.readNet(SEG)


def person_mask(img):
    """Soft 0..1 mask of the person, same size as img."""
    h, w = img.shape[:2]
    x = cv2.resize(cv2.cvtColor(img, cv2.COLOR_BGR2RGB), (192, 192)).astype(np.float32) / 255.0
    x = (x - 0.5) / 0.5
    net.setInput(cv2.dnn.blobFromImage(x))
    out = net.forward()[0]  # 2 x 192 x 192 logits
    e = np.exp(out - out.max(axis=0, keepdims=True))
    p = (e[1] / e.sum(axis=0)).astype(np.float32)
    p = cv2.resize(p, (w, h), interpolation=cv2.INTER_LINEAR)
    p = cv2.GaussianBlur(p, (0, 0), sigmaX=max(2, w / 300))
    return np.clip((p - 0.35) / 0.3, 0, 1)[..., None]


def text_layer(w, h, lines, k):
    """RGBA text image; k 0..1 = entrance progress."""
    layer = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    scale = 0.85 + 0.15 * k
    longest = max(len(l) for l in lines)
    size = int(min(h / 5.2, w * 0.95 / (longest * 0.55)) * scale * SCALE)
    font = ImageFont.truetype(FONT, size)
    gap = int(size * 0.02)
    heights = [d.textbbox((0, 0), l, font=font)[3] for l in lines]
    total = sum(heights) + gap * (len(lines) - 1)
    y = int(h * POS_Y - total / 2)  # upper part of the frame, behind the head and shoulders
    alpha = int(255 * k)
    for l, lh in zip(lines, heights):
        tw = d.textlength(l, font=font)
        x = (w - tw) / 2
        d.text((x, y), l, font=font, fill=(255, 255, 255, alpha), stroke_width=max(2, size // 28), stroke_fill=(0, 0, 0, int(alpha * 0.55)))
        y += lh + gap
    return np.array(layer)


def main():
    src, out, start, lines = sys.argv[1], sys.argv[2], float(sys.argv[3]), [l.upper() for l in sys.argv[4:]]
    cap = cv2.VideoCapture(src)
    fps = cap.get(cv2.CAP_PROP_FPS) or 30
    w, h = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH)), int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
    enc = subprocess.Popen([
        "ffmpeg", "-y", "-v", "error",
        "-f", "rawvideo", "-pix_fmt", "bgr24", "-s", f"{w}x{h}", "-r", f"{fps}", "-i", "-",
        "-i", src, "-map", "0:v", "-map", "1:a?", "-c:v", "libx264", "-preset", "medium", "-crf", "18",
        "-pix_fmt", "yuv420p", "-c:a", "copy", "-shortest", "-movflags", "+faststart", out,
    ], stdin=subprocess.PIPE)
    cache = {}
    i = 0
    while True:
        ok, frame = cap.read()
        if not ok:
            break
        t = i / fps
        if t >= start:
            k = min(1.0, (t - start) / FADE)
            key = round(k, 2)
            if key not in cache:
                cache[key] = text_layer(w, h, lines, k)
            txt = cache[key]
            a = txt[..., 3:4].astype(np.float32) / 255.0
            bg = frame.astype(np.float32) * (1 - a) + txt[..., 2::-1][..., :3].astype(np.float32) * a
            m = person_mask(frame)
            frame = (frame.astype(np.float32) * m + bg * (1 - m)).astype(np.uint8)
        enc.stdin.write(frame.tobytes())
        i += 1
    cap.release()
    enc.stdin.close()
    sys.exit(enc.wait())


if __name__ == "__main__":
    main()
