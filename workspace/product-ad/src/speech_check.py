"""Free local check of a clip's spoken line (faster-whisper on CPU).

Usage: python src/speech_check.py <clip.mp4> <expected line> [--lang tl] [--model small]
Prints JSON: transcript, end time, repeated words, similarity to the expected line, ok flag.
"""
import argparse
import difflib
import json
import re
import subprocess
import sys

import numpy as np

sys.stdout.reconfigure(encoding='utf-8')


def norm_words(text):
    t = text.lower().replace('-', '').replace("'", '')
    return re.findall(r'[a-zñ0-9]+', t)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('video')
    ap.add_argument('expected')
    ap.add_argument('--lang', default='tl')
    ap.add_argument('--model', default='small')
    ap.add_argument('--max-end', type=float, default=9.8)
    a = ap.parse_args()

    from faster_whisper import WhisperModel
    pcm = subprocess.run(['ffmpeg', '-v', 'error', '-i', a.video, '-vn', '-ac', '1', '-ar', '16000', '-f', 's16le', '-'],
                         capture_output=True, check=True).stdout
    audio = np.frombuffer(pcm, np.int16).astype(np.float32) / 32768.0
    model = WhisperModel(a.model, device='cpu', compute_type='int8')
    segs, _ = model.transcribe(audio, language=a.lang, word_timestamps=True, vad_filter=True)
    words, text = [], []
    for s in segs:
        text.append(s.text.strip())
        words += [{'w': w.word.strip(), 's': round(w.start, 2), 'e': round(w.end, 2)} for w in (s.words or [])]
    heard = ' '.join(text)
    hw, ew = norm_words(heard), norm_words(a.expected)

    # Timed tokens: each heard word with its time, so every stumble found below also gets a
    # cut range [start, end] that removes it in the edit (no paid redo).
    script_raw = a.expected.lower()
    script_text = ' '.join(ew)
    merged = []  # Whisper may split "para-spara" into "para" + "-spara": join them back
    for w in words:
        if w['w'].startswith('-') and merged:
            merged[-1] = {**merged[-1], 'w': merged[-1]['w'] + w['w'], 'e': w['e']}
        else:
            merged.append(dict(w))
    tw = []  # (token, start, end, raw word)
    for w in merged:
        for t in norm_words(w['w']):
            tw.append((t, w['s'], w['e'], w['w']))
    toks = [t[0] for t in tw]
    repeats, cuts = [], []
    # A word (or 2-word phrase) said twice in a row that the script does not repeat: cut the first.
    for n in (1, 2):
        for i in range(len(toks) - 2 * n + 1):
            if toks[i:i + n] == toks[i + n:i + 2 * n]:
                phrase = ' '.join(toks[i:i + n])
                if f'{phrase} {phrase}' not in script_text:
                    repeats.append(phrase)
                    cuts.append([tw[i][1], tw[i + n][1]])
    # Stutter written by Whisper as a hyphenated echo ("para-spara"): cut the first part.
    for w in merged:
        raw = w['w'].lower().strip('.,!?')
        parts = raw.split('-')
        if len(parts) == 2 and parts[0] and parts[1] and raw not in script_raw:
            p0, p1 = parts
            if len(p0) >= 3 and (p1.endswith(p0) or difflib.SequenceMatcher(None, p0, p1).ratio() >= 0.75):
                repeats.append(f'stutter "{w["w"]}"')
                cuts.append([w['s'], round(w['s'] + (w['e'] - w['s']) * len(p0) / len(p0 + p1), 2)])
    # Self-correction: the same word again within the next 2 words ("anak natang anak natin"):
    # cut from the first try to the restart.
    for i in range(len(toks)):
        for j in (i + 2, i + 3):
            if j < len(toks) and len(toks[i]) >= 3 and toks[i] == toks[j]:
                window = ' '.join(toks[i:j + 1])
                if toks[i] + ' ' not in script_text.replace(toks[i] + ' ', '', 1) and window not in script_text:
                    repeats.append(f'restart "{window}"')
                    cuts.append([tw[i][1], tw[j][1]])
    # Repeated sentence: a 4-word phrase heard twice that the script says once: keep the last take.
    seen = {}
    for i in range(len(toks) - 3):
        g = ' '.join(toks[i:i + 4])
        if g in seen and script_text.count(g) < 2:
            repeats.append(g)
            f = seen[g]
            if 0 < tw[i][1] - tw[f][1] <= 5:
                cuts.append([tw[f][1], tw[i][1]])
        seen.setdefault(g, i)
    # Merge overlapping cut ranges.
    cuts.sort()
    merged_cuts = []
    for c0, c1 in cuts:
        if merged_cuts and c0 <= merged_cuts[-1][1]:
            merged_cuts[-1][1] = max(merged_cuts[-1][1], c1)
        else:
            merged_cuts.append([round(c0, 2), round(c1, 2)])
    # Joined-letter similarity tolerates Whisper's word splits ("buhoko" vs "buhok ko").
    sim = difflib.SequenceMatcher(None, ''.join(ew), ''.join(hw)).ratio()
    end = words[-1]['e'] if words else 0.0
    # Unclear words: a script word (3+ letters) that is neither inside the joined transcript
    # (handles Whisper's merges like "buhoko") nor close to any heard word.
    joined = ''.join(hw)
    unclear = []
    number_words = {'zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten',
                    'hundred', 'thousand', 'percent', 'point', 'kilo', 'kilos', 'isa', 'dalawa', 'tatlo'}
    heard_has_digits = any(ch.isdigit() for ch in heard) or '%' in heard
    for w in ew:
        if len(w) < 3 or w in joined:
            continue
        if w in number_words and heard_has_digits:  # Whisper writes "ten percent" as "10%"
            continue
        best = max((difflib.SequenceMatcher(None, w, h).ratio() for h in hw), default=0)
        # Same consonant sounds = same word spelled differently ("mommies" / "mamis").
        skel = lambda s: re.sub(r'(.)\1+', r'\1', re.sub(r'[aeiouy]', '', s))
        if best < 0.75 and any(skel(w) == skel(h) and len(skel(w)) >= 2 for h in hw):
            best = 1
        if best < 0.75:
            unclear.append(w)
    problems = []
    if unclear:
        problems.append('unclear: ' + ', '.join(unclear))
    if repeats:
        problems.append('repeated: ' + ', '.join(sorted(set(repeats))))
    if sim < 0.75:
        problems.append(f'line differs from the script (similarity {sim:.2f})')
    if end > a.max_end:
        problems.append(f'speech ends at {end:.1f}s (cut off risk)')
    if not words:
        problems.append('no speech detected')
    print(json.dumps({'heard': heard, 'start': words[0]['s'] if words else 0.0, 'end': end,
                      'repeats': sorted(set(repeats)), 'unclear': unclear, 'similarity': round(sim, 2),
                      'ok': not problems, 'problems': problems, 'cuts': merged_cuts,
                      # Stumbles are the only problem: the edit can cut them out (no redo needed).
                      'fixableByCut': bool(repeats and not unclear and merged_cuts and float(end) <= a.max_end),
                      'words': words}, ensure_ascii=False))


if __name__ == '__main__':
    main()
