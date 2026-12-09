// Caption + hashtag clean-up before anything is filled into TikTok (user, 2026-11-29, from the
// account review: search brought 0.3% of views; spam tags and "follow me" lines do not help).
// - drops follow-bait / growth-hack hashtags, keeps at most 4 specific ones;
// - removes "Follow mo ako/ko..." sentences from the caption.
export const BANNED_TAGS = /^#?(follow\w*|fyp\w*|foryou\w*|viral\w*|getmoretiktokviews|creatorsearchinsights|musicandviralvideoclips|viralmaxtrendvideoclips|trending\w*|xyzbca|tiktokviral|likeforlike|f4f|l4l)$/i;
const FOLLOW_LINE = /[^.!?\n]*\b(i-?follow|follow)\s+(mo|nyo|niyo|ka|me|for|back)\b[^.!?\n]*[.!?]*[ \t]*/gi;

export function cleanTags(tags, max = 4) {
  const out = [];
  for (const raw of tags || []) {
    const t = `#${String(raw).trim().replace(/^#+/, '')}`;
    if (t.length < 3 || BANNED_TAGS.test(t) || out.some((x) => x.toLowerCase() === t.toLowerCase())) continue;
    out.push(t);
  }
  return out.slice(0, max);
}

export function cleanCaption(text) {
  return String(text || '').replace(FOLLOW_LINE, '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

export function cleanPost(caption, hashtags) {
  return { caption: cleanCaption(caption), hashtags: cleanTags(hashtags) };
}

// A modesty inner shirt is worn under the product in the video but is not sold with it. TikTok flagged
// an ad as "does not look exactly like the product" (2026-12-04), so the caption opens with a clear
// warning (user: "emphasize Inner Shirt NOT INCLUDED like some warning"), and the colour, no longer
// shown on the video, gets its own line. Any older inner-shirt line is replaced.
// The warning names what the video really shows (user, 2026-12-04: "warning depends on what is in
// the video"): the styling pieces from prompts.json product.underLayer, e.g. "a plain black
// crew-neck t-shirt tucked into black long straight pants" -> "black inner shirt at black pants".
const COLOURS = ['off-white', 'white', 'black', 'grey', 'gray', 'charcoal', 'beige', 'cream', 'ivory', 'nude', 'navy', 'blue', 'brown', 'tan', 'khaki', 'red', 'pink', 'green', 'olive', 'yellow', 'purple', 'lavender'];
const B = String.fromCharCode(92) + 'b'; // word boundary, written this way so shell tools keep it
const word = (alts) => new RegExp(B + '(' + alts + ')' + B, 'i');
const PIECES = [
  [word('t-shirts?|tees?|shirts?|tops?|camisoles?|camis?|tank tops?|blouses?|turtlenecks?'), 'inner shirt'],
  [word('pants|trousers|slacks'), 'pants'], [word('jeans'), 'jeans'], [word('skirts?'), 'skirt'],
  [word('shorts'), 'shorts'], [word('leggings'), 'leggings'], [word('cardigans?|jackets?|blazers?'), 'outer layer'],
];
export function stylingItems(underLayer = '') {
  const text = String(underLayer || '');
  const out = [];
  for (const [re, name] of PIECES) {
    const m = re.exec(text); if (!m) continue;
    const before = text.slice(Math.max(0, m.index - 60), m.index);
    let colour = '', best = -1;
    for (const c of COLOURS) { const r = new RegExp(B + c + B, 'gi'); let x; while ((x = r.exec(before))) if (x.index > best) { best = x.index; colour = c; } }
    out.push({ at: m.index, label: `${colour ? colour.replace('gray', 'grey') + ' ' : ''}${name}` });
  }
  return out.sort((a, b) => a.at - b.at).map((x) => x.label);
}
export const WARNING_RE = /PAALALA|inner shirt|not included|hindi kasama/i;
export function stylingWarning(underLayer = '') {
  const items = stylingItems(underLayer);
  const list = items.length ? (items.length === 1 ? items[0] : `${items.slice(0, -1).join(', ')} at ${items[items.length - 1]}`) : 'inner shirt';
  return `⚠️ PAALALA: NOT INCLUDED ang ${list}. Pang-styling lang sa video.`;
}
export const INNER_SHIRT_WARNING = '⚠️ PAALALA:';
const NL = String.fromCharCode(10);
const KULAY = /^\s*🎨?\s*kulay\s*:/i;
export function innerShirtCaption(caption, colour = '', underLayer = '') {
  const body = String(caption || '').split(NL).filter((l) => !WARNING_RE.test(l) && !KULAY.test(l)).join(NL).trim();
  // The warning is the last line, right before the hashtags (user, 2026-12-04).
  return [colour ? `🎨 Kulay: ${colour}` : '', body, stylingWarning(underLayer)].filter(Boolean).join(NL);
}
