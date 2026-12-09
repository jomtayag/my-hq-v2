"""Generates original, royalty-free background tracks for product ads (no downloads).

Usage: python src/make_music.py [--out music] [--seconds 36] [--only upbeat-pop]
Every track is synthesized here from code, so there is no license to check.
"""
import argparse
import subprocess
from pathlib import Path

import numpy as np
from scipy.signal import butter, sosfilt, fftconvolve

SR = 44100
rng = np.random.default_rng(7)

NOTE = {n: i for i, n in enumerate(['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'])}


def hz(name, octave):
    return 440.0 * 2 ** ((NOTE[name] + 12 * (octave + 1) - 69) / 12)


def chord(root, quality, octave=4):
    steps = {'maj': [0, 4, 7], 'min': [0, 3, 7], 'maj7': [0, 4, 7, 11], 'min7': [0, 3, 7, 10]}[quality]
    base = NOTE[root] + 12 * (octave + 1)
    return [440.0 * 2 ** ((base + s - 69) / 12) for s in steps]


def lp(x, cutoff, order=2):
    return sosfilt(butter(order, cutoff, 'low', fs=SR, output='sos'), x)


def hp(x, cutoff, order=2):
    return sosfilt(butter(order, cutoff, 'high', fs=SR, output='sos'), x)


def env(n, a=0.01, r=0.2, sustain=True):
    t = np.arange(n) / SR
    e = np.minimum(1, t / max(a, 1e-4))
    if sustain:
        rel = int(r * SR)
        if rel and rel < n:
            e[-rel:] *= np.linspace(1, 0, rel)
    else:
        e *= np.exp(-t / max(r, 1e-3))
    return e


def saw(f, n, detune=0.0):
    t = np.arange(n) / SR
    out = np.zeros(n)
    for d in (-detune, 0, detune):
        ph = (t * f * (1 + d)) % 1.0
        out += 2 * ph - 1
    return out / 3


def tone(f, n, harmonics=(1, 0.5, 0.25)):
    t = np.arange(n) / SR
    return sum(a * np.sin(2 * np.pi * f * (k + 1) * t) for k, a in enumerate(harmonics))


def pluck(f, n, decay=0.35, bright=4000):
    return lp(tone(f, n, (1, 0.6, 0.35, 0.2)) * env(n, 0.002, decay, sustain=False), bright)


def kick(n):
    t = np.arange(n) / SR
    f = 45 + 110 * np.exp(-t * 28)
    return np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t * 7)


def snare(n):
    t = np.arange(n) / SR
    noise = hp(rng.standard_normal(n), 1500) * np.exp(-t * 18)
    body = np.sin(2 * np.pi * 190 * t) * np.exp(-t * 25)
    return 0.6 * noise + 0.4 * body


def hat(n, open_=False):
    t = np.arange(n) / SR
    return hp(rng.standard_normal(n), 7000) * np.exp(-t * (12 if open_ else 60))


def place(buf, sig, at):
    i = int(at * SR)
    if i >= len(buf):
        return
    j = min(len(buf), i + len(sig))
    buf[i:j] += sig[: j - i]


def reverb(x, seconds=1.6, mix=0.18):
    n = int(seconds * SR)
    ir = rng.standard_normal(n) * np.exp(-np.arange(n) / SR * 4.5)
    ir = lp(ir, 6000)
    wet = fftconvolve(x, ir)[: len(x)]
    wet *= np.max(np.abs(x)) / (np.max(np.abs(wet)) + 1e-9)
    return (1 - mix) * x + mix * wet


def pump(length, bpm, depth=0.5):
    beat = 60 / bpm
    t = np.arange(length) / SR
    ph = (t % beat) / beat
    return 1 - depth * np.exp(-ph * 8)


STYLES = {
    # name: bpm, progression, flavour
    'upbeat-pop': dict(bpm=118, prog=[('C', 'maj'), ('G', 'maj'), ('A', 'min'), ('F', 'maj')], kind='pop'),
    'chill-lofi': dict(bpm=84, prog=[('F', 'maj7'), ('E', 'min7'), ('D', 'min7'), ('C', 'maj7')], kind='lofi'),
    'bright-corporate': dict(bpm=108, prog=[('D', 'maj'), ('A', 'maj'), ('B', 'min'), ('G', 'maj')], kind='corp'),
    'tropical-house': dict(bpm=112, prog=[('A', 'min'), ('F', 'maj'), ('C', 'maj'), ('G', 'maj')], kind='house'),
}


def render(style, seconds):
    s = STYLES[style]
    bpm, kind = s['bpm'], s['kind']
    beat = 60 / bpm
    bar = 4 * beat
    total = int(seconds * SR)
    drums, bass, pad, lead = (np.zeros(total) for _ in range(4))
    bars = int(np.ceil(seconds / bar))

    for b in range(bars):
        t0 = b * bar
        root, q = s['prog'][b % len(s['prog'])]
        notes = chord(root, q, 4 if kind != 'lofi' else 3)
        nbar = int(bar * SR)
        # Pad / keys
        if kind == 'lofi':
            chunk = sum(tone(f, nbar, (1, 0.3, 0.1)) for f in notes) * env(nbar, 0.05, 0.4)
            place(pad, lp(chunk, 1800) * 0.22, t0)
        else:
            chunk = sum(saw(f, nbar, 0.004) for f in notes) * env(nbar, 0.25, 0.3)
            place(pad, lp(chunk, 2200 if kind == 'pop' else 3000) * 0.16, t0)
        # Bass
        bf = hz(root, 2)
        for k in range(4 if kind != 'house' else 8):
            step = beat if kind != 'house' else beat / 2
            if kind == 'house' and k % 2 == 0:
                continue  # off-beat bass
            n = int(step * 0.9 * SR)
            place(bass, lp(tone(bf, n, (1, 0.4)), 600) * env(n, 0.005, 0.08) * 0.5, t0 + k * step)
        # Lead / arpeggio
        if kind in ('corp', 'house', 'pop'):
            arp = notes + [notes[0] * 2]
            div = 8 if kind != 'pop' else 4
            for k in range(div * 2 if kind == 'corp' else div):
                step = bar / (div * 2 if kind == 'corp' else div)
                f = arp[k % len(arp)] * (2 if kind == 'house' else 1)
                n = int(0.5 * SR)
                if kind == 'house' and k % 2 == 0:
                    continue
                place(lead, pluck(f, n, 0.18 if kind == 'house' else 0.25, 3500) * 0.18, t0 + k * step)
        # Drums
        for k in range(4):
            tb = t0 + k * beat
            if kind == 'lofi':
                if k in (0, 2):
                    place(drums, kick(int(0.4 * SR)) * 0.7, tb)
                if k in (1, 3):
                    place(drums, lp(snare(int(0.3 * SR)), 5000) * 0.35, tb)
                for h in (0, 0.58):  # swung eighths
                    place(drums, lp(hat(int(0.06 * SR)), 9000) * 0.12, tb + h * beat)
            else:
                place(drums, kick(int(0.4 * SR)) * 0.8, tb)
                if k in (1, 3):
                    place(drums, snare(int(0.3 * SR)) * 0.4, tb)
                place(drums, hat(int(0.05 * SR)) * 0.12, tb + beat / 2)
                if kind == 'house':
                    place(drums, hat(int(0.2 * SR), True) * 0.08, tb + beat / 2)

    if kind in ('pop', 'house', 'corp'):
        p = pump(total, bpm, 0.45 if kind == 'house' else 0.3)
        pad *= p
        bass *= p
    mix = drums + bass + reverb(pad, 2.0, 0.25) + reverb(lead, 1.2, 0.2)
    if kind == 'lofi':
        mix = lp(mix, 6500) + hp(rng.standard_normal(total), 3000) * 0.004  # vinyl hiss
    # 2s intro fade and 2s outro fade so loops and cuts never click.
    f = int(2 * SR)
    mix[:f] *= np.linspace(0, 1, f)
    mix[-f:] *= np.linspace(1, 0, f)
    mix /= np.max(np.abs(mix)) + 1e-9
    # Gentle stereo: delay the pad side a few ms.
    right = np.roll(mix, int(0.012 * SR)) * 0.5 + mix * 0.5
    return np.stack([mix, right], axis=1) * 0.89


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--out', default=str(Path(__file__).resolve().parent.parent / 'music'))
    ap.add_argument('--seconds', type=float, default=36)
    ap.add_argument('--only')
    a = ap.parse_args()
    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    for style in STYLES:
        if a.only and style != a.only:
            continue
        audio = render(style, a.seconds)
        pcm = (np.clip(audio, -1, 1) * 32767).astype('<i2').tobytes()
        dst = out / f'{style}.mp3'
        subprocess.run(['ffmpeg', '-y', '-v', 'error', '-f', 's16le', '-ar', str(SR), '-ac', '2', '-i', '-',
                        '-af', 'loudnorm=I=-16:TP=-1.5:LRA=11', '-c:a', 'libmp3lame', '-b:a', '192k', str(dst)],
                       input=pcm, check=True)
        print(f'{dst} ({a.seconds:.0f}s, {STYLES[style]["bpm"]} bpm)')


if __name__ == '__main__':
    main()
