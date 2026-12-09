// CTA text on the last photo of a product photo post (user, 2026-12-08: "if the accounts maxed their
// credits.. instead of a video lets generate photos instead and post them - atleast 5 .. add a cta text
// overlay at the end of the photos"; "No link, CTA only"). A dark rounded band in the lower part of the
// photo with 1-2 centred lines (e.g. "I-search sa TikTok Shop" / the product name). No emoji: the
// ffmpeg font cannot draw them.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const wrap = (t, n) => {
  const out = []; let cur = '';
  for (const w of String(t).split(/\s+/).filter(Boolean)) { if (cur && (cur + ' ' + w).length > n) { out.push(cur); cur = w; } else cur = cur ? `${cur} ${w}` : w; }
  if (cur) out.push(cur);
  return out;
};
const noEmoji = (t) => String(t || '').replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu, '').replace(/\s+/g, ' ').trim();

export function ctaPhoto(src, dst, lines) {
  const ls = lines.map(noEmoji).filter(Boolean).flatMap((l) => wrap(l, 24)).slice(0, 4);
  if (!ls.length) throw new Error('no CTA text');
  const dims = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', path.resolve(src)], { encoding: 'utf8' }).trim().split(',').map(Number);
  const [W, H] = [dims[0] || 1080, dims[1] || 1920];
  const size = Math.round(W / 15), gap = Math.round(size * 0.35);
  const block = ls.length * size + (ls.length - 1) * gap;
  const pad = Math.round(size * 0.6);
  // Low in the frame (user's test, 2026-12-08: at 78% the band covered the bag she held at her waist).
  const top = Math.round(H * 0.88) - Math.round(block / 2);
  const dir = path.dirname(dst);
  const font = 'C\\:/Windows/Fonts/segoeuib.ttf';
  const files = ls.map((l, i) => { const f = path.join(dir, `_cta-${i}.txt`); fs.writeFileSync(f, l); return f; });
  const esc = (f) => f.replace(/\\/g, '/').replace(/:/g, '\\:');
  const filters = [`drawbox=x=${Math.round(W * 0.06)}:y=${top - pad}:w=${Math.round(W * 0.88)}:h=${block + pad * 2}:color=black@0.55:t=fill`,
    ...files.map((f, i) => `drawtext=fontfile='${font}':textfile='${esc(f)}':fontsize=${size}:fontcolor=${i === 0 ? '#FFD400' : 'white'}:x=(w-text_w)/2:y=${top + i * (size + gap)}`)];
  try {
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', path.resolve(src), '-vf', filters.join(','), '-q:v', '2', path.resolve(dst)], { stdio: ['ignore', 'pipe', 'pipe'], timeout: 60000 });
  } finally { for (const f of files) fs.rmSync(f, { force: true }); }
  return dst;
}
