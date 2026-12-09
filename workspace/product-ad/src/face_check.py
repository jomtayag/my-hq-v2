"""Face match: is the person in a clip the same person as the reference photo?

Usage: python src/face_check.py <reference image> <video or image> [more videos/images...]
Prints one JSON line:
  {"ok": bool, "score": min similarity, "avg": mean, "frames": [{"t": s, "score": x|null}], "problems": [...]}

Local and free: OpenCV YuNet (face detection) + SFace (face recognition) from the official
opencv_zoo, models in models/. Score is cosine similarity of the face embeddings:
SFace's own "same person" threshold is 0.363. We are stricter (see PASS / WARN below), because
the goal is the exact face, not a look-alike.
"""
import json
import os
import sys

import cv2
import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DET = os.path.join(ROOT, "models", "face_detection_yunet_2023mar.onnx")
REC = os.path.join(ROOT, "models", "face_recognition_sface_2021dec.onnx")
# Calibrated 2026-11-22: a different person scores about 0.20; good Flow clips of the same
# person: best-half mean 0.76-0.79; a clip with visible drift: best-half mean about 0.63.
# Videos now turn the head (three-quarter views, glances away), which lowers single-frame scores
# without changing the person. So: identity is judged on the best half of the frames (the most
# frontal ones), and a single frame only fails when it is clearly another face.
PASS = float(os.environ.get("FACE_PASS", "0.45"))  # any frame below this: the face changed
AVG_PASS = float(os.environ.get("FACE_AVG_PASS", "0.68"))  # best-half mean below this: a look-alike
SAMPLES = 8  # frames per video, spread over the clip

detector = None
recognizer = cv2.FaceRecognizerSF.create(REC, "")


def embed(img):
    """Feature of the largest face in img, or None."""
    global detector
    h, w = img.shape[:2]
    if detector is None:
        detector = cv2.FaceDetectorYN.create(DET, "", (w, h), 0.8, 0.3, 5000)
    detector.setInputSize((w, h))
    _, faces = detector.detect(img)
    if faces is None or len(faces) == 0:
        return None
    face = max(faces, key=lambda f: f[2] * f[3])
    return recognizer.feature(recognizer.alignCrop(img, face))


def video_frames(file):
    cap = cv2.VideoCapture(file)
    n = int(cap.get(cv2.CAP_PROP_FRAME_COUNT)) or 1
    fps = cap.get(cv2.CAP_PROP_FPS) or 24
    out = []
    for k in range(SAMPLES):
        idx = int((k + 0.5) * n / SAMPLES)
        cap.set(cv2.CAP_PROP_POS_FRAMES, idx)
        ok, img = cap.read()
        if ok:
            out.append((round(idx / fps, 2), img))
    cap.release()
    return out


def main():
    ref_file, targets = sys.argv[1], sys.argv[2:]
    ref = embed(cv2.imread(ref_file))
    if ref is None:
        print(json.dumps({"ok": False, "score": None, "frames": [], "problems": ["no face found in the reference photo"]}))
        return
    frames = []
    for t in targets:
        items = video_frames(t) if t.lower().endswith((".mp4", ".mov", ".webm")) else [(None, cv2.imread(t))]
        for ts, img in items:
            f = embed(img) if img is not None else None
            s = None if f is None else float(recognizer.match(ref, f, cv2.FaceRecognizerSF_FR_COSINE))
            frames.append({"t": ts, "score": None if s is None else round(s, 3)})
    scores = [f["score"] for f in frames if f["score"] is not None]
    problems = []
    if not scores:
        problems.append("no face found in the clip")
    else:
        low = [f for f in frames if f["score"] is not None and f["score"] < PASS]
        if low:
            problems.append(f"face differs from the reference in {len(low)} of {len(frames)} frames (lowest {min(scores):.2f}, need {PASS:.2f})")
        best = float(np.mean(sorted(scores)[len(scores) // 2:]))
        if best < AVG_PASS:
            problems.append(f"overall the face looks like a look-alike, not the same person (match {best:.2f}, need {AVG_PASS:.2f})")
    missing = sum(1 for f in frames if f["score"] is None)
    if scores and missing > len(frames) // 2:
        problems.append(f"face not visible in {missing} of {len(frames)} frames")
    print(json.dumps({
        "ok": not problems,
        "score": round(min(scores), 3) if scores else None,
        "avg": round(float(np.mean(sorted(scores)[len(scores) // 2:])), 3) if scores else None,
        "pass": PASS,
        "avgPass": AVG_PASS,
        "frames": frames,
        "problems": problems,
    }))


if __name__ == "__main__":
    main()
