// Dead-air removal for the final edit. From word timings, keep only the spoken part of each
// clip (with a short breath before and after) and shorten long pauses inside it.

export const CUT_DEFAULTS = {
  padBefore: 0.15,   // seconds kept before the first word
  padAfter: 0.45,    // seconds kept after the last word (lets the expression land)
  maxPause: 0.9,     // pauses longer than this inside a line are cut down (shorter ones are natural)...
  keepPause: 0.25    // ...to this length
};

// words: [{ s, e }] in seconds; duration: clip length. Returns [[start, end], ...] to keep.
export function keepRanges(words, duration, opts = {}) {
  const o = { ...CUT_DEFAULTS, ...opts };
  const w = (words || []).filter((x) => Number.isFinite(x.s) && Number.isFinite(x.e) && x.e > x.s);
  if (!w.length) return [[0, duration]];
  const ranges = [];
  let start = Math.max(0, w[0].s - o.padBefore);
  for (let i = 1; i < w.length; i++) {
    const gap = w[i].s - w[i - 1].e;
    if (gap > o.maxPause) {
      ranges.push([start, w[i - 1].e + o.keepPause / 2]);
      start = w[i].s - o.keepPause / 2;
    }
  }
  ranges.push([start, Math.min(duration, w[w.length - 1].e + o.padAfter)]);
  return ranges.map(([a, b]) => [Number(a.toFixed(3)), Number(b.toFixed(3))]);
}

export const keptSeconds = (ranges) => ranges.reduce((s, [a, b]) => s + (b - a), 0);
