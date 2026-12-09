// ffmpeg steps: last frame for chaining, QA frames, and the final 30s assembly.
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const run = (bin, args) => execFileSync(bin, args, { stdio: ['ignore', 'pipe', 'pipe'] }).toString();

export function probeDuration(file) {
  return Number(run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]).trim());
}

export function hasAudio(file) {
  return run('ffprobe', ['-v', 'error', '-select_streams', 'a', '-show_entries', 'stream=index', '-of', 'csv=p=0', file]).trim() !== '';
}

// Exact last decoded frame, full quality PNG.
export function extractLastFrame(video, outPng) {
  fs.mkdirSync(path.dirname(outPng), { recursive: true });
  run('ffmpeg', ['-y', '-v', 'error', '-sseof', '-0.5', '-i', video, '-update', '1', '-q:v', '1', outPng]);
  if (!fs.existsSync(outPng)) throw new Error(`Last frame not written for ${video}`);
  return outPng;
}

// Flow sometimes opens a clip on a reference image for a few frames, then cuts to the scene.
// Returns the time of a hard cut in the first 1.5s (0 if none), so the edit can start after it.
export function startCut(video) {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-t', '1.5', '-i', video, '-vf', "select='gt(scene,0.35)',showinfo", '-f', 'null', '-'],
    { encoding: 'utf8' });
  const m = (r.stderr || '').match(/pts_time:([\d.]+)/);
  return m ? Number(m[1]) : 0;
}

// Frames at 20%, 50%, 80% so the product label and outfit can be checked.
export function extractQaFrames(video, outDir, tag) {
  fs.mkdirSync(outDir, { recursive: true });
  const d = probeDuration(video);
  return [0.2, 0.5, 0.8].map((f, i) => {
    const out = path.join(outDir, `${tag}-qa${i + 1}.png`);
    run('ffmpeg', ['-y', '-v', 'error', '-ss', (d * f).toFixed(2), '-i', video, '-frames:v', '1', out]);
    return out;
  });
}

export function pickMusic(musicDir) {
  if (!fs.existsSync(musicDir)) return null;
  const tracks = fs.readdirSync(musicDir).filter((f) => /\.(mp3|m4a|wav|aac|ogg)$/i.test(f));
  if (!tracks.length) return null;
  return path.join(musicDir, tracks[Math.floor(Math.random() * tracks.length)]);
}

// Still image -> short silent video clip (used to open the ad with its thumbnail).
export function stillClip(image, seconds, out, a) {
  fs.mkdirSync(path.dirname(out), { recursive: true });
  run('ffmpeg', ['-y', '-v', 'error', '-loop', '1', '-t', String(seconds), '-i', image,
    '-f', 'lavfi', '-t', String(seconds), '-i', 'anullsrc=r=48000:cl=stereo',
    '-vf', `scale=${a.width}:${a.height}:force_original_aspect_ratio=increase:flags=lanczos,crop=${a.width}:${a.height},fps=30,format=yuv420p`,
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-preset', 'medium', '-crf', '16', '-c:a', 'aac', '-shortest', out]);
  return out;
}

// 3 clips -> one vertical MP4 with short crossfades, music ducked under the dialogue.
// keep (optional): per clip, [[start, end], ...] ranges to keep (dead air removed).
// Mean and spread (std) of R, G, B (0-255) over the kept ranges of a clip (small frames, fast).
export function colorStats(file, ranges) {
  const sum = [0, 0, 0], sq = [0, 0, 0]; let n = 0;
  for (const [s, e] of ranges) {
    const buf = execFileSync('ffmpeg', ['-v', 'error', '-ss', s.toFixed(3), '-t', Math.max(0.2, e - s).toFixed(3), '-i', file,
      '-vf', 'fps=4,scale=48:-2,format=rgb24', '-f', 'rawvideo', '-'], { maxBuffer: 128 * 1024 * 1024 });
    for (let i = 0; i + 2 < buf.length; i += 3) for (let c = 0; c < 3; c++) { sum[c] += buf[i + c]; sq[c] += buf[i + c] ** 2; }
    n += buf.length / 3;
  }
  n = Math.max(1, n);
  return sum.map((x, c) => ({ mean: x / n, std: Math.sqrt(Math.max(1, sq[c] / n - (x / n) ** 2)) }));
}
// Light/colour match (user, 2026-11-26: "the lighting of both are a little bit different", fix it
// without redoing clips). All clips show the same place and light, so each clip's per-channel
// mean and contrast are matched to the first clip's: out = val * gain + offset (gentle clamps).
export function matchGrades(clips, ranges, from = 0) {
  const ref = colorStats(clips[from], ranges[from]);
  return clips.map((c, i) => {
    if (i <= from) return null;
    const st = colorStats(c, ranges[i]);
    return st.map((x, k) => {
      const gain = Math.min(1.15, Math.max(0.87, ref[k].std / x.std));
      const offset = Math.min(25, Math.max(-25, ref[k].mean - gain * x.mean));
      return { gain, offset };
    });
  });
}

export function assemble({ clips, music, out, a, keep = null, joins = null, matchFrom = 0 }) {
  const T = a.transitionSeconds;
  const full = clips.map(probeDuration);
  const ranges = clips.map((_, i) => (keep?.[i]?.length ? keep[i] : [[0, full[i]]]));
  const durs = ranges.map((r) => r.reduce((s, [x, y]) => s + (y - x), 0));
  const W = a.width, H = a.height;
  const inputs = clips.flatMap((c) => ['-i', c]);
  let grades = null;
  if (a.matchColor !== false && clips.length - matchFrom > 1) {
    try { grades = matchGrades(clips, ranges, matchFrom); } catch { grades = null; }
  }
  const grade = (i) => {
    const g = grades?.[i];
    if (!g || g.every((x) => Math.abs(x.gain - 1) < 0.01 && Math.abs(x.offset) < 1)) return '';
    const e = (x) => `'clip(val*${x.gain.toFixed(4)}+${x.offset.toFixed(2)},0,255)'`;
    return `format=rgb24,lutrgb=r=${e(g[0])}:g=${e(g[1])}:b=${e(g[2])},`;
  };
  if (music) inputs.push('-stream_loop', '-1', '-i', music);

  const f = [];
  clips.forEach((c, i) => {
    f.push(`[${i}:v]scale=${W}:${H}:force_original_aspect_ratio=increase:flags=lanczos,crop=${W}:${H},fps=30,${grade(i)}format=yuv420p,setsar=1[vs${i}]`);
    if (hasAudio(c)) f.push(`[${i}:a]aresample=48000,aformat=channel_layouts=stereo[as${i}]`);
    else f.push(`anullsrc=r=48000:cl=stereo,atrim=0:${full[i]}[as${i}]`);
    // Cut to the kept ranges and join them (tiny audio fades so cuts do not click).
    const r = ranges[i];
    const K = r.length;
    f.push(`[vs${i}]split=${K}${r.map((_, k) => `[vp${i}_${k}]`).join('')}`);
    f.push(`[as${i}]asplit=${K}${r.map((_, k) => `[ap${i}_${k}]`).join('')}`);
    r.forEach(([s, e], k) => {
      f.push(`[vp${i}_${k}]trim=start=${s}:end=${e},setpts=PTS-STARTPTS[vc${i}_${k}]`);
      f.push(`[ap${i}_${k}]atrim=start=${s}:end=${e},asetpts=PTS-STARTPTS,afade=t=in:d=0.01,afade=t=out:st=${Math.max(0, e - s - 0.01).toFixed(3)}:d=0.01[ac${i}_${k}]`);
    });
    f.push(`${r.map((_, k) => `[vc${i}_${k}][ac${i}_${k}]`).join('')}concat=n=${K}:v=1:a=1[v${i}][a${i}]`);
  });

  // Per-join transitions: joins[i-1] = { xfade, seconds } between clip i-1 and clip i.
  const join = (i) => ({ xfade: joins?.[i - 1]?.xfade || a.transition, seconds: joins?.[i - 1]?.seconds || T });
  // Video transitions.
  let vPrev = 'v0', offset = durs[0] - join(1).seconds;
  for (let i = 1; i < clips.length; i++) {
    const { xfade, seconds } = join(i);
    const tag = i === clips.length - 1 ? 'vout' : `vx${i}`;
    f.push(`[${vPrev}][v${i}]xfade=transition=${xfade}:duration=${seconds}:offset=${offset.toFixed(3)}[${tag}]`);
    vPrev = tag;
    if (i < clips.length - 1) offset += durs[i] - join(i + 1).seconds;
  }
  // Dialogue crossfades (same overlap so lips stay in sync).
  let aPrev = 'a0';
  for (let i = 1; i < clips.length; i++) {
    const tag = i === clips.length - 1 ? 'voice' : `ax${i}`;
    // Outgoing clip fades (its tail is the breath after the last word); incoming voice starts
    // at full volume so a first word right at the cut is never faded.
    f.push(`[${aPrev}][a${i}]acrossfade=d=${join(i).seconds}:c1=tri:c2=nofade[${tag}]`);
    aPrev = tag;
  }
  // One clip: nothing to join (character videos can be a single 10s clip).
  if (clips.length === 1) { f.push('[v0]null[vout]'); f.push('[a0]anull[voice]'); }
  let total = durs.reduce((s, d) => s + d, 0);
  for (let i = 1; i < clips.length; i++) total -= join(i).seconds;

  if (music) {
    const m = clips.length;
    f.push(`[${m}:a]aresample=48000,aformat=channel_layouts=stereo,atrim=0:${total.toFixed(3)},volume=${a.musicVolume},afade=t=in:d=0.5,afade=t=out:st=${(total - 1.5).toFixed(3)}:d=1.5[mus]`);
    if (a.duckMusicUnderVoice) {
      f.push('[voice]asplit=2[voice1][sc]');
      f.push('[mus][sc]sidechaincompress=threshold=0.03:ratio=8:attack=20:release=300[duck]');
      f.push('[voice1][duck]amix=inputs=2:duration=first:normalize=0[mix]');
    } else {
      f.push('[voice][mus]amix=inputs=2:duration=first:normalize=0[mix]');
    }
  } else {
    f.push('[voice]anull[mix]');
  }
  f.push(`[mix]loudnorm=I=${a.loudnessLUFS}:TP=-1.5:LRA=11[aout]`);

  fs.mkdirSync(path.dirname(out), { recursive: true });
  run('ffmpeg', ['-y', '-v', 'error', ...inputs, '-filter_complex', f.join(';'),
    '-map', '[vout]', '-map', '[aout]', '-t', total.toFixed(3),
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-preset', 'medium', '-crf', '18', '-c:a', 'aac', '-b:a', '192k',
    '-movflags', '+faststart', out]);
  return { out, seconds: total, colorMatch: grades?.map((g) => g && g.map((x) => ({ gain: Number(x.gain.toFixed(3)), offset: Number(x.offset.toFixed(1)) }))) || null };
}

// End card for products about sensitive body conditions (TikTok health/beauty claim rules):
// burns "text" over the last `seconds` of the video, bottom-centre, white with a dark box.
export function addDisclaimer(src, dst, text = 'Individual results may vary.', seconds = 3) {
  const dur = probeDuration(src);
  const from = Math.max(0, dur - seconds).toFixed(2);
  const font = 'C\\:/Windows/Fonts/segoeuib.ttf';
  const safe = text.replace(/[:'\\]/g, '');
  const vf = `drawtext=fontfile='${font}':text='${safe}':fontsize=h/30:fontcolor=white:box=1:boxcolor=black@0.55:boxborderw=18:x=(w-text_w)/2:y=h*0.86:enable='gte(t,${from})'`;
  run('ffmpeg', ['-y', '-v', 'error', '-i', src, '-vf', vf, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-preset', 'medium', '-crf', '18', '-c:a', 'copy', '-movflags', '+faststart', dst]);
  return dst;
}

// TikTok shows covers cropped to the center 3:4 (profile grid), which cuts ~13% off the top
// of a 9:16 image. Moves the whole picture down by `frac` of its height: the bottom strip is
// cropped off and the top gap is filled with the top few rows stretched and blurred (plain wall),
// so no headline text leaks into the fill.
export function shiftDown(image, out, frac = 0.11) {
  const [w, h] = run('ffprobe', ['-v', 'error', '-select_streams', 'v', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', image]).trim().split(',').map(Number);
  const s = Math.round((h * frac) / 2) * 2;
  run('ffmpeg', ['-y', '-v', 'error', '-i', image, '-filter_complex',
    `[0]split[a][b];[a]crop=${w}:12:0:0,scale=${w}:${s},boxblur=20[t];[b]crop=${w}:${h - s}:0:0[m];[t][m]vstack`,
    '-q:v', '1', out]);
  return out;
}

// Watermark on every final video (user, 2026-11-26): config watermark.lines, e.g.
// ["@mizuhr15", "Do not re-upload"]. It drifts over the whole frame like a bouncing screensaver
// (hits an edge, bounces back), soft and see-through: the text is drawn on a transparent layer,
// faded to watermark.opacity and lightly blurred (watermark.blur), then laid over the video.
// Rewrites `file` in place.
// "{handle}" in watermark.lines is the character's own @handle (user, 2026-11-29); a line whose
// handle is empty is left out.
export function wmLines(wm, handle) {
  const h = String(handle || '').trim().replace(/^@+/, '');
  return (wm?.lines || []).map((l) => String(l)).filter((l) => !l.includes('{handle}') || h)
    .map((l) => l.replace(/\{handle\}/g, '@' + h).trim()).filter(Boolean);
}
// The @handle for a job: a character video's character, or the saved character used in an ad.
export function handleFor(root, job) {
  const rd = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
  const st = rd(path.join(root, 'jobs', job, 'state.json')) || {};
  const id = st.character || rd(path.join(root, 'jobs', job, 'web.json'))?.creator?.id;
  return id ? rd(path.join(root, 'characters', id, 'character.json'))?.handle || '' : '';
}
// Watermark on a generated photo (src/watermark_img.py): writes `out` (jpg), keeps `src`.
export function watermarkPhoto(src, out, wm, handle) {
  const lines = wmLines(wm, handle);
  if (!lines.length || wm?.enabled === false) return false;
  execFileSync('python', [path.join(path.dirname(fileURLToPath(import.meta.url)), 'watermark_img.py'), src, out, JSON.stringify({ ...wm, lines })], { stdio: ['ignore', 'pipe', 'pipe'], timeout: 120000 });
  return true;
}
export function watermark(file, a, wm, handle) {
  const lines = wmLines(wm, handle);
  if (!lines.length || wm.enabled === false) return false;
  // Default: src/watermark.py moves it frame by frame and keeps it off her head and face
  // (user, 2026-11-26). wm.avoidFaces === false uses the plain ffmpeg bounce below.
  if (wm.avoidFaces !== false) {
    const tmp = file.replace(/\.mp4$/i, '') + '-wm.mp4';
    execFileSync('python', [path.join(path.dirname(fileURLToPath(import.meta.url)), 'watermark.py'), file, tmp, JSON.stringify({ ...wm, lines })], { stdio: ['ignore', 'pipe', 'pipe'], timeout: 1800000 });
    fs.rmSync(file, { force: true });
    fs.renameSync(tmp, file);
    return true;
  }
  const font = 'C\\:/Windows/Fonts/segoeuib.ttf';
  const size = Math.round(a.height / (wm.sizeDiv || 44));
  const alpha = wm.opacity ?? 0.45;
  const blur = wm.blur ?? 1.4;
  const [vx, vy] = [wm.speedX ?? 110, wm.speedY ?? 150]; // pixels per second; different, so the path keeps changing
  const m = Math.round(a.width * 0.03); // keep a small margin from the edges
  const txt = file.replace(/\.mp4$/i, '') + '-wm.txt';
  fs.writeFileSync(txt, lines.join('\n'));
  const tf = txt.replace(/\\/g, '/').replace(':', '\\:');
  // Triangle wave: m + |((t*v) mod 2R) - R| with R = free space, so it bounces between the edges.
  const bx = `${m}+abs(mod(t*${vx}\\,2*(w-text_w-${2 * m}))-(w-text_w-${2 * m}))`;
  const by = `${m}+abs(mod(t*${vy}\\,2*(h-text_h-${2 * m}))-(h-text_h-${2 * m}))`;
  const layer = `color=c=black@0.0:s=${a.width}x${a.height}:r=30,format=rgba,drawtext=fontfile='${font}':textfile='${tf}':fontsize=${size}:line_spacing=${Math.round(size * 0.2)}:text_align=C:fontcolor=white:borderw=2:bordercolor=black@0.5:x='${bx}':y='${by}',colorchannelmixer=aa=${alpha},gblur=sigma=${blur}[wm]`;
  const fc = `${layer};[0:v][wm]overlay=0:0:shortest=1:format=auto,format=yuv420p[v]`;
  const tmp = file.replace(/\.mp4$/i, '') + '-wm.mp4';
  run('ffmpeg', ['-y', '-v', 'error', '-i', file, '-filter_complex', fc, '-map', '[v]', '-map', '0:a?', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-preset', 'medium', '-crf', '17', '-c:a', 'copy', '-movflags', '+faststart', tmp]);
  fs.rmSync(txt, { force: true });
  fs.rmSync(file, { force: true });
  fs.renameSync(tmp, file);
  return true;
}

// Product text overlay (user, 2026-12-01: a dress ad has no voice, only "a small text overlay
// describing the product, what the dress is called, its size"). The first line is the name (bold),
// the rest are details. Small, top-left under TikTok's top bar, clear of the right-side buttons and
// the bottom caption area; shown from 0.4s to the end. Text goes through files, so any character works.
export function addTextOverlay(src, dst, lines) {
  const [title, ...rest] = lines.map((l) => String(l).trim()).filter(Boolean);
  if (!title) return null;
  const dir = path.dirname(dst);
  const tf = path.join(dir, '_ov-title.txt'), df = path.join(dir, '_ov-details.txt');
  // A narrow block in the top-left corner (user, 2026-12-01: "make sure it doesn't block the
  // character while modelling"): long lines wrap, so the text stays in the left third of the frame
  // while she walks in the middle.
  const wrap = (t, n) => { const out = []; let cur = ''; for (const w of String(t).split(/\s+/)) { if (cur && (cur + ' ' + w).length > n) { out.push(cur); cur = w; } else cur = cur ? cur + ' ' + w : w; } if (cur) out.push(cur); return out; };
  const titleLines = wrap(title.slice(0, 60), 16);
  fs.writeFileSync(tf, titleLines.join('\n'));
  fs.writeFileSync(df, rest.flatMap((l) => wrap(l, 20)).join('\n').slice(0, 300));
  const bold = 'C\\:/Windows/Fonts/segoeuib.ttf', reg = 'C\\:/Windows/Fonts/segoeui.ttf';
  const H = Number(run('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=height', '-of', 'csv=p=0', path.resolve(src)]).trim()) || 1920;
  // The colour is the big title now (user, 2026-12-02: no product name, a bigger colour).
  const big = Math.round(H / 30), small = Math.round(H / 50), pad = Math.round(H / 160);
  const box = `box=1:boxcolor=black@0.45:boxborderw=${pad}`;
  const tls = Math.round(big * 0.25), titleH = titleLines.length * big + (titleLines.length - 1) * tls;
  let vf = `drawtext=fontfile='${bold}':textfile='_ov-title.txt':fontsize=${big}:line_spacing=${tls}:fontcolor=white:${box}:x=w*0.04:y=h*0.13:enable='gte(t,0.4)'`;
  if (rest.length) vf += `,drawtext=fontfile='${reg}':textfile='_ov-details.txt':fontsize=${small}:line_spacing=${Math.round(small * 0.35)}:fontcolor=white:${box}:x=w*0.04:y=h*0.13+${titleH + pad * 3 + Math.round(H / 90)}:enable='gte(t,0.4)'`;
  // cwd = the output folder, so the text-file paths carry no drive colon to escape.
  execFileSync('ffmpeg', ['-y', '-v', 'error', '-i', path.resolve(src), '-vf', vf, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-preset', 'medium', '-crf', '18', '-c:a', 'copy', '-movflags', '+faststart', path.resolve(dst)], { cwd: dir, stdio: ['ignore', 'pipe', 'pipe'] });
  for (const f of [tf, df]) fs.rmSync(f, { force: true });
  return dst;
}

// Modelled ads with no speech (user, 2026-12-01): Flow's own sound effects (waves, footsteps) are
// replaced by silence; the sound is picked in TikTok. The video stream is copied as is.
export function muteAudio(src, dst) {
  execFileSync('ffmpeg', ['-y', '-v', 'error', '-i', path.resolve(src), '-f', 'lavfi', '-i', 'anullsrc=channel_layout=stereo:sample_rate=48000',
    '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'aac', '-shortest', '-movflags', '+faststart', path.resolve(dst)], { stdio: ['ignore', 'pipe', 'pipe'] });
  return dst;
}
