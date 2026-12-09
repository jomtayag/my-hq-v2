// Product Ad Studio: local website for the product-ad tool. Run: npm run web  (http://localhost:5190)
// Local only (binds 127.0.0.1). No extra dependencies.
import http from 'node:http';
import { execFileSync } from 'node:child_process';
import { isSensitive, validatePlan } from '../src/prompts.mjs';
import { browserStatus, setBrowserVisible } from '../src/window.mjs';
import { openSocial } from '../src/chrome.mjs';
import { planSlots, planDays, chooseContent, videoIdea, photoPrompts, caption as dailyCaption, danceIdea, danceVariant, danceCaption, chooseSong, chooseDancePlace, chooseExercise, exerciseIdea, exerciseCaption, chooseNature, natureIdea, natureCaption } from '../src/daily.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { pickOutfit, pickHair, ROOT, jobPath, webState, saveWeb, logLine, enqueue, act, busyJob, isRunning, runningJobs, queuePos, maxAds, resumeAll, STAGES, STAGE_LABEL, enqueueTikTok, enqueueSocial, tiktokDone, tiktokHold, C_LABEL, cStages, clipCount, adStages, adClipCount, setupCharacter, refreshIdeas, reedit, newHook, describeLook, reassemble, isReassembling, ideaImages, ideaSlug, ideaScenes, scenesBusy, removeJob, PETS, petPhotos, describePet, aiStatus, aiSelfTest, setAiMode, photoShoot, SHOOT_SLUG, outfitImages, sandwichPhotos, readProductShots, readColourLabels, dailyPhotos, whoLine, requestFix, fixList, photoFallback } from './runner.mjs';
import { cleanPost } from '../src/post.mjs';
// Caption shown/copied in the app: same clean-up as the TikTok fill (no spam tags, no follow lines).
const cleanCap = (c) => (c ? { ...c, ...cleanPost(c.caption, c.hashtags) } : c);
import { shootPrompts, FRAMINGS, POSES, SCENES, LIGHTS, HAIRS, ASPECTS } from '../src/shoot.mjs';

const PORT = Number(process.argv.includes('--port') ? process.argv[process.argv.indexOf('--port') + 1] : process.env.PORT || 5190);
const JOBS = path.join(ROOT, 'jobs');
const readJson = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const writeJson = (f, d) => fs.writeFileSync(f, JSON.stringify(d, null, 2));
const slug = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.mp4': 'video/mp4', '.txt': 'text/plain; charset=utf-8' };

// ---------- summaries for the page ----------
const rel = (job, abs) => abs ? '/files/' + job + '/' + path.relative(jobPath(job), abs).replace(/\\/g, '/') : null;
const findIn = (dir, re) => (fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => re.test(f)).sort() : []);

// Can clip n's dialogue still change? 'save' = not made yet; 'redo' = made, waiting for approval
// (the new line needs a redo); null = approved or being made (user, 2026-11-26).
function dialogueEdit(w, n) {
  const st = String(w.stage || ''), k = Number(st.replace(/\D+/g, ''));
  if (st === 'plan' || st === 'review-plan') return w.status === 'running' ? null : 'save';
  if (st.startsWith('review-clip')) return n > k ? 'save' : n === k && w.status !== 'running' ? 'redo' : null;
  if (/^clip\d$/.test(st)) return n > k ? 'save' : n === k && w.status === 'error' ? 'redo' : null;
  return null;
}
function jobSummary(job, full = false) {
  const st = readJson(jobPath(job, 'state.json'), null);
  if (!st) return null;
  if (st.kind === 'creator') return videoSummary(job, st, full);
  const w = webState(job) || { stage: st.final ? 'done' : 'unknown', status: st.final ? 'done' : 'manual' };
  const plan = readJson(jobPath(job, 'prompts.json'), {});
  const reg = readJson(path.join(ROOT, 'products.json'), {});
  const key = st.product || job;
  const cache = jobPath(job, 'cache');
  const clips = Array.from({ length: adClipCount(job) }, (_, i) => i + 1).map((n) => {
    const c = st.clips?.[n] || {};
    const vid = findIn(cache, new RegExp(`-vid${n}\\.mp4$`))[0];
    const qaFrames = findIn(jobPath(job, 'qa'), new RegExp(`-vid${n}-qa\\d\\.png$`)).map((f) => rel(job, jobPath(job, 'qa', f)));
    return {
      n, done: !!c.done, account: c.account, video: vid ? rel(job, path.join(cache, vid)) : (c.file ? rel(job, c.file) : null),
      speech: c.speech ? { ok: c.speech.ok, heard: c.speech.heard, problems: c.speech.problems || [], words: c.speech.words || [], cuts: c.speech.cuts || [] } : null,
      cutOut: c.cutOut || null, qaFrames, ai: readJson(jobPath(job, 'qa', `clip${n}.json`), null),
      dialogue: plan.clips?.[n - 1]?.dialogue || '', voice: plan.clips?.[n - 1]?.voice || 'lipsync', dialogueEdit: dialogueEdit(w, n)
    };
  });
  const finals = findIn(jobPath(job, 'final'), /\.mp4$/).filter((f) => !/-intro\.mp4$/.test(f));
  // Newest file wins (a re-edit with hand-made cuts replaces an older CapCut or -safe export).
  const final = finals.map((f) => [f, fs.statSync(jobPath(job, 'final', f)).mtimeMs]).sort((a, b) => b[1] - a[1])[0]?.[0];
  const thumbs = Object.entries(st.thumbs || {}).map(([k, t]) => ({ k: Number(k), title: t.title, img: rel(job, t.file) }));
  const uploaded = Object.entries(st.drive?.uploaded || {}).map(([title, u]) => ({ title, url: u.id && u.id !== 'web' ? `https://drive.google.com/file/d/${u.id}/view` : (u.folderId ? `https://drive.google.com/drive/folders/${u.folderId}` : null) }));
  const out = {
    job, productKey: key, title: plan.product?.title || w.title || key, createdAt: st.createdAt,
    stage: w.stage, stageLabel: STAGE_LABEL[w.stage] || w.stage, status: w.status, message: w.message || '',
    approval: w.approval !== false, running: isRunning(job), queuePos: queuePos(job),
    stageIndex: adStages(job).indexOf(w.stage), stages: adStages(job).map((s) => ({ id: s, label: STAGE_LABEL[s] })),
    product: rel(job, findIn(jobPath(job, 'input'), /^product\./).map((f) => jobPath(job, 'input', f))[0]),
    character: rel(job, findIn(jobPath(job, 'input'), /^character\./).map((f) => jobPath(job, 'input', f))[0]),
    variant: w.variant || '', sandwich: w.sandwich || null, swPhotos: swPhotos(w.sandwich?.id), clips, thumbs, thumb: w.thumb || st.thumbPick || null, noThumb: !!w.noThumb, final: final ? rel(job, jobPath(job, 'final', final)) : null, finalAt: final ? String(fs.statSync(jobPath(job, 'final', final)).mtimeMs | 0) : null,
    caption: cleanCap(readJson(jobPath(job, 'caption.json'), null)), drive: uploaded,
    sensitive: isSensitive(plan),
    tiktok: { ...(st.tiktok || {}), ...(w.tiktok || {}), scheduled: !!st.tiktok?.scheduled || w.tiktok?.status === 'scheduled' },
    driveFolder: reg[key]?.driveFolderId ? `https://drive.google.com/drive/folders/${reg[key].driveFolderId}` : null,
    edit: editState(job, w),
    picks: { voices: w.voices || null, cams: (w.cams || []).map((c) => String(c).replace(/ \(.*$/, '')), location: w.location || '', creator: w.creator ? `${w.creator.name} Â· ${w.creator.lookName} look` : '' }
  };
  if (full) {
    out.plan = plan;
    out.brief = fs.existsSync(jobPath(job, 'brief.md')) ? fs.readFileSync(jobPath(job, 'brief.md'), 'utf8') : '';
    const log = fs.existsSync(jobPath(job, 'web-log.txt')) ? fs.readFileSync(jobPath(job, 'web-log.txt'), 'utf8').split('\n') : [];
    out.log = log.slice(-120).join('\n');
  }
  return out;
}

// Manual cut edits: cutsChanged = saved cuts not yet in the final video; reassemble = last re-edit.
const editState = (job, w) => ({ cutsChanged: !!w.cutsChanged, running: isReassembling(job), last: w.reassemble || null });

// Saves clip N's cuts (seconds in the clip to remove), sorted and merged. Used by the edit when
// the speech check could not cut a stutter on its own.
function saveCuts(job, n, ranges) {
  const sf = jobPath(job, 'state.json');
  const st = readJson(sf, null);
  if (!st?.clips?.[n]?.done) throw new Error(`clip ${n} is not made yet`);
  if (!Array.isArray(ranges) || ranges.length > 20) throw new Error('send up to 20 cuts');
  const clean = ranges.map(([a, b]) => [Number(a), Number(b)])
    .filter(([a, b]) => Number.isFinite(a) && Number.isFinite(b) && a >= 0 && b > a + 0.02 && b <= 30)
    .map(([a, b]) => [Number(a.toFixed(3)), Number(b.toFixed(3))]).sort((x, y) => x[0] - y[0]);
  const merged = [];
  for (const r of clean) { const last = merged[merged.length - 1]; if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1]); else merged.push(r); }
  st.clips[n].cutOut = merged.length ? merged : undefined;
  st.clips[n].cutsManual = true;
  fs.writeFileSync(sf, JSON.stringify(st, null, 2));
  saveWeb(job, { cutsChanged: true });
  logLine(job, `Clip ${n} cuts set by hand: ${merged.map(([a, b]) => `${a}-${b}s`).join(', ') || 'none'}`);
  return merged;
}

const everyJob = () => (fs.existsSync(JOBS) ? fs.readdirSync(JOBS) : []).map((j) => jobSummary(j)).filter(Boolean)
  .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
const allJobs = () => everyJob().filter((j) => j.kind !== 'creator'); // product ads only
// Fully automatic videos (no approvals at all, user 2026-12-01) spend Flow credits without asking,
// so at most config autoDailyMax of them start per day (default 6 = two sandwiches).
function autoAllowed() {
  const max = Number(readJson(path.join(ROOT, 'config.json'), {}).autoDailyMax ?? 6);
  const today = new Date().toDateString();
  const n = fs.readdirSync(JOBS).filter((j) => { const w = webState(j); return w?.autoPlan && w.autoAt && new Date(w.autoAt).toDateString() === today; }).length;
  if (n >= max) throw new Error(`the daily limit of ${max} fully automatic videos is reached (config autoDailyMax); the next ones can start tomorrow`);
}
const autoFields = (body) => ({ ...(body.auto ? { approval: false, autoPlan: true, autoAt: new Date().toISOString() } : {}),
  ...(body.autoPost ? { autoPost: true } : {}),
  ...(body.sandwich?.id ? { sandwich: { id: String(body.sandwich.id).slice(0, 40), order: Number(body.sandwich.order) || 1 } } : {}),
  // /batch (user, 2026-12-02): ad 1 researches and plans; the others copy its plan, another colour.
  ...(body.variant ? { nameColour: String(body.variant).toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24) } : {}),
  ...(body.noLink ? { noLink: true } : {}),
  ...(body.engine === 'vidogrid' ? { engine: 'vidogrid' } : {}), // video source per ad (2026-12-09)
  ...(body.batch?.id ? { batch: { id: String(body.batch.id).slice(0, 40), order: Number(body.batch.order) || 1, leader: String(body.batch.leader || '').replace(/[^a-z0-9-]/g, '').slice(0, 80) } } : {}) });

// ---------- characters (creator-video agent) ----------
// characters/<id>/character.json + photo.*; each video is jobs/<id>-vN (state.kind "creator").
const CHARS = path.join(ROOT, 'characters');
const crel = (id, f) => `/cfiles/${id}/${f}`;
function videoSummary(job, st, full) {
  const w = webState(job) || { stage: 'done', status: 'done' };
  const plan = readJson(jobPath(job, 'prompts.json'), {});
  const stages = cStages(job);
  const clips = Array.from({ length: clipCount(job) }, (_, i) => {
    const n = i + 1, c = st.clips?.[n] || {};
    return { n, done: !!c.done, account: c.account, video: c.file && fs.existsSync(c.file) ? rel(job, c.file) : null,
      speech: c.speech ? { ok: c.speech.ok, heard: c.speech.heard, problems: c.speech.problems || [], words: c.speech.words || [], cuts: c.speech.cuts || [] } : null,
      face: c.face ? { ok: c.face.ok, avg: c.face.avg, score: c.face.score, problems: c.face.problems || [] } : null,
      cutOut: c.cutOut || null, ai: readJson(jobPath(job, 'qa', `clip${n}.json`), null), dialogue: plan.clips?.[i]?.dialogue || '' };
  });
  const final = st.final?.out && fs.existsSync(st.final.out) ? rel(job, st.final.out) : null;
  const out = {
    kind: 'creator', job, character: st.character, title: plan.title || w.title || 'New video', idea: w.idea || '', createdAt: st.createdAt,
    stage: w.stage, stageLabel: C_LABEL[w.stage] || w.stage, status: w.status, message: w.message || '',
    approval: w.approval !== false, running: isRunning(job), queuePos: queuePos(job), stageIndex: stages.indexOf(w.stage),
    stages: stages.map((s) => ({ id: s, label: C_LABEL[s] })), photo: rel(job, findIn(jobPath(job, 'input'), /^character\./).map((f) => jobPath(job, 'input', f))[0]),
    swPhotos: swPhotos(w.sandwich?.id), hookText: plan.hookText || [], clips, thumbs: [], final, finalAt: st.final?.out && fs.existsSync(st.final.out) ? String(fs.statSync(st.final.out).mtimeMs | 0) : null, seconds: st.final?.seconds || null, caption: cleanCap(readJson(jobPath(job, 'caption.json'), null)),
    posted: st.posted || null, edit: editState(job, w), look: st.look || 'original', lookName: w.lookName || 'Original',
    improved: w.improved || null, improving: !!w.improve, pet: st.pet ? { id: st.pet.id, name: st.pet.name, breed: st.pet.breed } : null, setting: plan.setting || '', thumbIntro: !!st.thumbIntro, cover: st.thumbIntro && st.final?.out && fs.existsSync(jobPath(job, 'final', `${job}-thumb.jpg`)) ? rel(job, jobPath(job, 'final', `${job}-thumb.jpg`)) : null
  };
  if (full) {
    out.plan = plan;
    const log = fs.existsSync(jobPath(job, 'web-log.txt')) ? fs.readFileSync(jobPath(job, 'web-log.txt'), 'utf8').split('\n') : [];
    out.log = log.slice(-120).join('\n');
  }
  return out;
}
// Images made for one idea (characters/<id>/images/<slug>/), newest first.
// ---------- sandwich photo set -> TikTok photo post ----------
// Short captions with a call to action (user, 2026-12-01).
const PHOTO_POSTS = [
  { title: 'Laundry day sa bundok', caption: 'Laundry day sa bundok ☀️ Follow for more probinsya days!' },
  { title: 'Sampay muna bago gala', caption: 'Sampay muna bago gumala 🧺 Ikaw, anong chore mo today? Comment mo 👇' },
  { title: 'Probinsya life', caption: 'Ganito ang umaga sa probinsya 🌿 Follow mo ako for more!' },
  { title: 'Chores with a view', caption: 'Chores with a view 🏔️ Save mo kung gusto mo rin ng ganitong buhay!' },
  { title: 'Umaga sa kubo', caption: 'Umaga sa kubo ☀️ Anong chore niyo today? Comment below 👇' },
];
const PHOTO_TAGS = ['laundryday', 'probinsyalife', 'simplelife', 'mountainlife', 'dailyroutine'];
const pad2 = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
const hm = (d) => `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
// The photo post goes between the two ads: 1 hour after ad 1, or 1 hour before ad 2, else the next free hour.
function photoSlot(swId) { return queueSlot(); }
function oldPhotoSlot(swId) {
  const ads = fs.readdirSync(JOBS).map((job) => ({ job, sandwich: webState(job)?.sandwich })).filter((j) => j.sandwich?.id === swId);
  const when = (j) => { const t = readJson(jobPath(j.job, 'state.json'), {}).tiktok; return t?.date && t?.time ? new Date(`${t.date}T${t.time}:00`) : null; };
  const ok = (d) => d && d - Date.now() > 25 * 60000;
  const a1 = ads.find((j) => j.sandwich.order === 1), a2 = ads.find((j) => j.sandwich.order === 3);
  let d = a1 && when(a1) ? new Date(when(a1).getTime() + 3600e3) : null;
  if (!ok(d) && a2 && when(a2)) d = new Date(when(a2).getTime() - 3600e3);
  if (!ok(d)) { d = new Date(Date.now() + 45 * 60000); d.setMinutes(0, 0, 0); d = new Date(d.getTime() + 3600e3); }
  return { date: ymd(d), time: hm(d) };
}
// A product ad's TikTok time (Telegram button, user 2026-12-01): ad 2 of a sandwich goes 1 hour after
// the photo post (or 2 hours after ad 1); other ads at the next free hour at least 45 minutes ahead.
function adSlot(job) { return queueSlot(); }
function oldAdSlot(job) {
  const ok = (d) => d && d - Date.now() > 25 * 60000;
  const at = (t) => (t?.date && t?.time ? new Date(`${t.date}T${t.time}:00`) : null);
  const sw = webState(job)?.sandwich;
  let d = null;
  if (sw?.order === 3) {
    const p = swPhotos(sw.id);
    const pt = p && at(p.tiktok);
    if (pt) d = new Date(pt.getTime() + 3600e3);
    if (!ok(d)) { const a1 = fs.readdirSync(JOBS).find((j) => webState(j)?.sandwich?.id === sw.id && webState(j)?.sandwich?.order === 1); const t1 = a1 && at(readJson(jobPath(a1, 'state.json'), {}).tiktok); if (t1) d = new Date(t1.getTime() + 2 * 3600e3); }
  }
  if (!ok(d)) { d = new Date(Date.now() + 45 * 60000); d.setMinutes(0, 0, 0); d = new Date(d.getTime() + 3600e3); }
  return { date: ymd(d), time: hm(d) };
}
let photoFill = null;
async function photosToTikTok(body) {
  const id = String(body.character || ''), slug = String(body.slug || '');
  if (!/^[a-z0-9-]+$/.test(id) || !/^(sandwich|daily|prod)-[a-z0-9-]+$/i.test(slug)) throw new Error('bad photo set');
  const dir = path.join(CHARS, id, 'images', slug);
  const stFile = path.join(dir, 'status.json');
  const st = readJson(stFile, null);
  if (!st || st.state !== 'done') throw new Error('the photos are not ready yet');
  if (photoFill) throw new Error('a TikTok photo post is being filled right now');
  if (runningJobs().some((j) => /tiktok/i.test(webState(j)?.stage || '')) || fs.readdirSync(JOBS).some((j) => ['queued', 'filling'].includes(webState(j)?.tiktok?.status))) throw new Error('a TikTok form is being filled; try again when it is done');
  const postFile = path.join(dir, 'post.json');
  if (!readJson(postFile, null)?.caption) { const pick = PHOTO_POSTS[Math.floor(Math.random() * PHOTO_POSTS.length)]; writeJson(postFile, { ...pick, hashtags: PHOTO_TAGS }); }
  const slot = /^\d{4}-\d{2}-\d{2}$/.test(body.date || '') && /^\d{2}:\d{2}$/.test(body.time || '') ? { date: body.date, time: body.time } : photoSlot(st.sandwich || slug.replace(/^sandwich-/, ''));
  writeJson(stFile, { ...st, tiktok: { status: 'filling', ...slot, at: new Date().toISOString() } });
  const { spawn } = await import('node:child_process');
  const logFile = path.join(CHARS, id, 'log.txt');
  const child = spawn(process.execPath, ['src/cli.mjs', 'tiktok-photos', id, slug, '--date', slot.date, '--time', slot.time, '--submit'], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
  photoFill = child;
  let out = '';
  const take = (b) => { out += b; try { fs.appendFileSync(logFile, String(b)); } catch {} };
  child.stdout.on('data', take); child.stderr.on('data', take);
  child.on('exit', (code) => {
    photoFill = null;
    const cur = readJson(stFile, {});
    if (code !== 0) writeJson(stFile, { ...cur, tiktok: { ...(cur.tiktok || {}), status: 'error', error: ((out.match(/ERROR: (.*)/) || [])[1] || 'see the character log').slice(0, 300) } });
  });
  return { ok: true, ...slot };
}
function photosScheduled(body) {
  const id = String(body.character || ''), slug = String(body.slug || '');
  if (!/^[a-z0-9-]+$/.test(id) || !/^sandwich-[a-z0-9-]+$/i.test(slug)) throw new Error('bad photo set');
  const stFile = path.join(CHARS, id, 'images', slug, 'status.json');
  const st = readJson(stFile, {});
  writeJson(stFile, { ...st, tiktok: { ...(st.tiktok || {}), status: 'scheduled', scheduledAt: new Date().toISOString() } });
  return { ok: true };
}

// The 5-photo set of a sandwich (user, 2026-12-01), shown on each ad of that sandwich.
function swPhotos(swId) {
  if (!swId) return null;
  for (const id of fs.readdirSync(CHARS)) {
    const slug = `sandwich-${swId}`, dir = path.join(CHARS, id, 'images', slug);
    if (!fs.existsSync(dir)) continue;
    const st = readJson(path.join(dir, 'status.json'), {});
    const items = (readJson(path.join(dir, 'images.json'), { items: [] }).items || []).filter((x) => fs.existsSync(path.join(dir, x.file))).slice(-5)
      .map((x) => ({ url: crel(id, `images/${slug}/${x.file}`), dl: x.wm && fs.existsSync(path.join(dir, x.wm)) ? crel(id, `images/${slug}/${x.wm}`) : null }));
    return { character: id, slug, state: st.state || 'none', error: st.error || '', outfit: String(st.outfit || '').split(';')[0], tiktok: st.tiktok || null, items };
  }
  return null;
}
function imagesFor(id, title) {
  const slug = ideaSlug(title), dir = path.join(CHARS, id, 'images', slug);
  const st = readJson(path.join(dir, 'status.json'), {});
  const items = (readJson(path.join(dir, 'images.json'), { items: [] }).items || [])
    .filter((x) => fs.existsSync(path.join(dir, x.file))).reverse()
    .map((x) => ({ file: x.file, url: crel(id, `images/${slug}/${x.file}`), prompt: x.prompt, aspect: x.aspect || '9:16', at: x.at, saved: !!x.saved, dl: x.wm && fs.existsSync(path.join(dir, x.wm)) ? crel(id, `images/${slug}/${x.wm}`) : null }));
  const scenes = readJson(path.join(dir, 'scenes.json'), { scenes: [] }).scenes || [];
  return { slug, state: st.state || 'none', error: st.error || '', note: st.note || '', waiting: st.waiting || '', items, scenes, scenesBusy: scenesBusy(id, slug) };
}
// One generated image of an idea: { idea: <index>, file }. Checks the file belongs to that idea.
function ideaImage(id, body) {
  const ideas = readJson(path.join(CHARS, id, 'ideas.json'), {})?.ideas || [];
  const it = ideas[Number(body.idea)];
  if (!it) throw new Error('that idea was not found');
  const slug = ideaSlug(it.title), dir = path.join(CHARS, id, 'images', slug);
  const index = readJson(path.join(dir, 'images.json'), { items: [] });
  const item = (index.items || []).find((x) => x.file === body.file);
  if (!item || !fs.existsSync(path.join(dir, item.file))) throw new Error('that image was not found');
  return { dir, index, item, file: path.join(dir, item.file) };
}
// One Instagram shoot image: { shoot: true, file }.
function shootImage(id, body) {
  const dir = path.join(CHARS, id, 'images', SHOOT_SLUG);
  const index = readJson(path.join(dir, 'images.json'), { items: [] });
  const item = (index.items || []).find((x) => x.file === body.file);
  if (!item || !fs.existsSync(path.join(dir, item.file))) throw new Error('that image was not found');
  return { dir, index, item, file: path.join(dir, item.file) };
}
// Save (or unsave) a picked image: a copy goes to characters/<id>/saved/.
function saveImage(id, body) {
  const { dir, index, item, file } = body.shoot ? shootImage(id, body) : ideaImage(id, body);
  const savedDir = path.join(CHARS, id, 'saved');
  const copy = path.join(savedDir, item.file);
  item.saved = body.saved !== false;
  // The watermarked copy is what gets saved, when there is one.
  const wm = item.wm && path.join(dir, item.wm);
  if (item.saved) { fs.mkdirSync(savedDir, { recursive: true }); fs.copyFileSync(wm && fs.existsSync(wm) ? wm : file, copy); }
  else fs.rmSync(copy, { force: true });
  fs.writeFileSync(path.join(dir, 'images.json'), JSON.stringify(index, null, 2));
  return { saved: item.saved, path: item.saved ? copy : null };
}
// Remove a whole character or pet (user, 2026-11-29): its folder moves to removed/<kind>/<id>-<time>,
// so it can be brought back by moving it into characters/ or pets/ again. Videos already made stay.
function removeFolder(base, id, kind) {
  const src = path.join(base, id);
  const dest = path.join(ROOT, 'removed', kind, `${id}-${new Date().toISOString().replace(/\D/g, '').slice(0, 14)}`);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.renameSync(src, dest);
  return path.relative(ROOT, dest).replace(/\\/g, '/');
}
// Remove an unwanted image (user, 2026-11-29): it leaves the grid and its files (original and
// watermarked copy) move to images/<slug>/removed/, so nothing is lost for good.
function removeImage(id, body) {
  const { dir, index, item, file } = body.shoot ? shootImage(id, body) : ideaImage(id, body);
  const bin = path.join(dir, 'removed');
  fs.mkdirSync(bin, { recursive: true });
  for (const f of [file, item.wm && path.join(dir, item.wm)]) if (f && fs.existsSync(f)) fs.renameSync(f, path.join(bin, path.basename(f)));
  index.items = index.items.filter((x) => x !== item);
  fs.writeFileSync(path.join(dir, 'images.json'), JSON.stringify(index, null, 2));
  return { removed: item.file };
}
// A picked outfit always stays a loose, plain, modest t-shirt look (the character's rule): a
// custom text without a t-shirt gets one, every outfit gets the "loose, not fitted" words, and
// revealing clothes are refused.
function looseOutfit(raw) {
  let o = String(raw || '').trim().slice(0, 300);
  if (!o) return '';
  if (/bikini|lingerie|bralette|corset|halter|tube top|off-shoulder|strapless|backless|crop ?top|cleavage|sheer|see-through|low-cut|v-neck|plunging|shirtless|tank top|\bbra\b|bodycon|tight|fitted|mini ?(skirt|dress)|short (skirt|dress)|short shorts|swimsuit|sexy/i.test(o.replace(/\b(not|never|no|non)[ -]\w+/gi, ''))) throw new Error('that outfit is not allowed: keep it modest (no cleavage, no short skirts, nothing fitted, tight or revealing)');
  // Date-style outfits (user, 2026-11-29: blouses, knits, long skirts, dresses) keep their own top;
  // anything else gets the usual loose t-shirt.
  const ownTop = /blouse|sweater|knit|cardigan|dress|coat|jacket|shirt|turtleneck|hoodie|top\b/i.test(o);
  if (!ownTop) o = `loose plain t-shirt, ${o}`;
  return /t-?shirt|\btee\b/i.test(o)
    ? `${o}; the t-shirt is loose and relaxed, not fitted, everything natural, everyday and modest, never revealing`
    : `${o}; modest: high neckline, no cleavage, any skirt or dress well below the knee, nothing tight, short or revealing`;
}
function charSummary(id, videos) {
  const c = readJson(path.join(CHARS, id, 'character.json'), null);
  if (!c) return null;
  const photo = findIn(path.join(CHARS, id), /^photo\./)[0];
  const ideas = readJson(path.join(CHARS, id, 'ideas.json'), {})?.ideas || [];
  const strategy = fs.existsSync(path.join(CHARS, id, 'strategy.md')) ? fs.readFileSync(path.join(CHARS, id, 'strategy.md'), 'utf8') : '';
  const mine = videos.filter((v) => v.character === id);
  return { id, name: c.name, handle: c.handle || '', niche: c.niche || '', audience: c.audience || '', persona: c.persona || '', language: c.language || '', gender: c.gender || '',
    notes: c.notes || '', createdAt: c.createdAt, photo: photo ? crel(id, photo) : null, profile: c.profile || null, setup: c.setup || { status: 'none' },
    looks: charLooks(id, c), activeLook: c.activeLook || 'original',
    ideas, ideaImages: ideas.map((it) => imagesFor(id, it.title)), shoot: imagesFor(id, SHOOT_SLUG), strategy, videos: mine, need: mine.filter((v) => v.status === 'waiting').length };
}
// Looks: "original" is photo.* + profile (never changed); extra looks live in looks/<lookId>.*.
function charLooks(id, c) {
  const photo = findIn(path.join(CHARS, id), /^photo\./)[0];
  const extra = (c.looks || []).map((l) => {
    const f = findIn(path.join(CHARS, id, 'looks'), new RegExp(`^${l.id}\\.(png|jpe?g|webp)$`))[0];
    return { id: l.id, name: l.name, status: l.status || 'done', profile: l.profile || null, createdAt: l.createdAt, photo: f ? crel(id, `looks/${f}`) : null };
  });
  return [{ id: 'original', name: 'Original', status: 'done', profile: c.profile || null, photo: photo ? crel(id, photo) : null }, ...extra];
}
function lookPhoto(id, lookId) {
  if (!lookId || lookId === 'original') { const f = findIn(path.join(CHARS, id), /^photo\./)[0]; return f && path.join(CHARS, id, f); }
  const f = findIn(path.join(CHARS, id, 'looks'), new RegExp(`^${lookId}\\.(png|jpe?g|webp)$`))[0];
  return f && path.join(CHARS, id, 'looks', f);
}
function addLook(id, body) {
  const file = path.join(CHARS, id, 'character.json');
  const c = readJson(file, {});
  const looks = c.looks || [];
  let n = looks.length + 2, lookId;
  do lookId = `look${n++}`; while (looks.some((l) => l.id === lookId));
  fs.mkdirSync(path.join(CHARS, id, 'looks'), { recursive: true });
  saveDataUrl(body.photo, path.join(CHARS, id, 'looks', lookId));
  const name = String(body.name || '').trim().slice(0, 40) || `Look ${looks.length + 2}`;
  const look = String(body.look || '').trim().slice(0, 1500), outfit = String(body.outfit || '').trim().slice(0, 1500);
  const entry = { id: lookId, name, createdAt: new Date().toISOString(), status: look ? 'done' : 'running', ...(look ? { profile: { look, outfit } } : {}) };
  c.looks = [...looks, entry];
  if (body.use) c.activeLook = lookId;
  fs.writeFileSync(file, JSON.stringify(c, null, 2) + '\n');
  if (!look) describeLook(id, lookId);
  return lookId;
}
function creatorChars() {
  if (!fs.existsSync(CHARS)) return [];
  const videos = everyJob().filter((j) => j.kind === 'creator');
  return fs.readdirSync(CHARS).map((id) => charSummary(id, videos)).filter(Boolean).sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
}
const FIELDS = ['name', 'handle', 'niche', 'audience', 'persona', 'language', 'gender', 'notes'];
const clean = (b) => Object.fromEntries(FIELDS.filter((k) => typeof b[k] === 'string').map((k) => [k, b[k].trim().slice(0, k === 'notes' || k === 'persona' ? 1500 : 200)]));
function createCharacter(body) {
  const f = clean(body);
  if (!f.name) throw new Error('give the character a name');
  if (f.gender && !['male', 'female'].includes(f.gender)) throw new Error('gender must be male or female');
  const base = slug(f.name).slice(0, 24) || 'char';
  let id = base;
  for (let i = 2; fs.existsSync(path.join(CHARS, id)); i++) id = `${base}-${i}`;
  const dir = path.join(CHARS, id);
  fs.mkdirSync(dir, { recursive: true });
  try {
    if (body.photo) saveDataUrl(body.photo, path.join(dir, 'photo'));
    else {
      const from = body.photoFrom && findIn(jobPath(body.photoFrom, 'input'), /^character\./)[0];
      if (!from) throw new Error('add a photo of the character');
      fs.copyFileSync(jobPath(body.photoFrom, 'input', from), path.join(dir, 'photo' + path.extname(from)));
    }
  } catch (e) { fs.rmSync(dir, { recursive: true, force: true }); throw e; }
  fs.writeFileSync(path.join(dir, 'character.json'), JSON.stringify({ id, ...f, language: f.language || 'Filipino (Taglish)', createdAt: new Date().toISOString(), projects: {} }, null, 2) + '\n');
  setupCharacter(id);
  return id;
}
// Master prompt: the default brief for every character video. {placeholders} are filled in the
// page from the picks (idea, look, outfit, image, camera, location, style, length); the user can
// edit the filled text per video, and save their own default template (web/master-prompt.txt).
const MASTER_FILE = path.join(ROOT, 'web', 'master-prompt.txt');
const MASTER_DEFAULT = [
  'Character: {name}, "{look}" look. She must look exactly like the look photo, the same real person in every frame: {lookDescription}',
  'Make her a realistic real human (real skin texture, natural proportions, never a doll, cartoon or CGI look), in a real place with natural light. Realistic light sweat whenever she is working or moving, matched to the effort, never oily or dripping.',
  'Outfit: {outfit}. Always loose and natural: a loose t-shirt, never fitted, tight, sexy or revealing.',
  'Video idea: {idea}',
  'Opening: {hook}',
  'Text on screen: {onScreenText}',
  'Framing: keep her face large and clear for most of the video (a selfie or close handheld shot from the chest up), like real phone footage; wide shots only for a short ending reveal.',
  'Light: soft natural light from one side, even on her face, never flat or harsh.',
  'Camera angles, in this order across the video: {camera}',
  'Location: {location}',
  'Opening shot: {image}',
  'Style: {style}',
  'Sound: {sound}',
  'Length: {length}',
  'Expressions: natural and cute, even when disappointed or annoyed; small, soft real reactions, never ugly or exaggerated.',
].join(String.fromCharCode(10));
const masterTemplate = () => { try { const t = fs.readFileSync(MASTER_FILE, 'utf8').trim(); if (t) return t; } catch {} return MASTER_DEFAULT; };

// Sound modes picked in the page, in order, mapped to clips (user, 2026-11-26: mix voice-over,
// modelling and lip-sync). More picks than clips: the last clip takes lip-sync when picked
// (a lip-sync clip is silent action with one short line at the end). Fewer: the last pick repeats.
const VOICES = ['silent', 'model', 'modelvo', 'voiceover', 'lipsync'];
function clipVoices(picks, n) {
  const p = (Array.isArray(picks) ? picks : []).filter((v, i, a) => VOICES.includes(v) && a.indexOf(v) === i);
  if (!p.length) return Array(n).fill('silent');
  if (p.length <= n) return Array.from({ length: n }, (_, i) => p[Math.min(i, p.length - 1)]);
  const out = p.slice(0, n - 1);
  out.push(p.includes('lipsync') && !out.includes('lipsync') ? 'lipsync' : p[p.length - 1]);
  return out;
}

// ---------- pets ----------
// A pet character: one purebred domestic animal (pets/<id>/pet.json + photo.*). Made from an
// uploaded photo, or from photos Flow makes from the breed (Image mode, 0 credits).
const prel = (id, f) => `/pfiles/${id}/${f}`;
const SPECIES = ['dog', 'cat', 'rabbit', 'horse', 'bird'];
const PET_FIELDS = ['name', 'species', 'breed', 'sex', 'age', 'coat', 'personality', 'notes'];
const writeJsonFile = (f, d) => fs.writeFileSync(f, JSON.stringify(d, null, 2) + '\n');
function petSummary(id) {
  const p = readJson(path.join(PETS, id, 'pet.json'), null);
  if (!p) return null;
  const photo = findIn(path.join(PETS, id), /^photo\./)[0];
  const opts = (readJson(path.join(PETS, id, 'options.json'), { items: [] }).items || []).filter((x) => fs.existsSync(path.join(PETS, id, 'options', x.file)));
  return { id, ...Object.fromEntries(PET_FIELDS.map((k) => [k, p[k] || ''])), look: p.look || '', createdAt: p.createdAt,
    photo: photo ? `${prel(id, photo)}?v=${fs.statSync(path.join(PETS, id, photo)).mtimeMs | 0}` : null,
    options: opts.reverse().map((x) => ({ file: x.file, url: prel(id, `options/${x.file}`) })),
    photos: p.photos || { state: 'none' }, setup: p.setup || { status: 'none' } };
}
function allPets() {
  if (!fs.existsSync(PETS)) return [];
  return fs.readdirSync(PETS).map(petSummary).filter(Boolean).sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
}
function petFields(b) {
  const f = Object.fromEntries(PET_FIELDS.filter((k) => typeof b[k] === 'string').map((k) => [k, b[k].trim().slice(0, k === 'notes' || k === 'personality' ? 600 : 80)]));
  if ('species' in f) { f.species = f.species.toLowerCase(); if (!f.species) throw new Error('pick the kind of animal'); }
  if ('breed' in f && !f.breed) throw new Error('give the pure breed (e.g. Shiba Inu, Persian, Holland Lop)');
  if ('breed' in f && /\b(mix(ed)?|cross|mutt|aspin|puspin|half)\b/i.test(f.breed)) throw new Error('a pet character is one pure breed, not a mix');
  if ('sex' in f && f.sex && !['male', 'female'].includes(f.sex)) throw new Error('sex must be male or female');
  return f;
}
function createPet(body) {
  const f = petFields(body);
  if (!f.name) throw new Error('give the pet a name');
  if (!f.species || !f.breed) throw new Error('pick the animal and its breed');
  const base = slug(f.name).slice(0, 24) || 'pet';
  let id = base;
  for (let i = 2; fs.existsSync(path.join(PETS, id)); i++) id = `${base}-${i}`;
  const dir = path.join(PETS, id);
  fs.mkdirSync(dir, { recursive: true });
  try { if (body.photo) saveDataUrl(body.photo, path.join(dir, 'photo')); } catch (e) { fs.rmSync(dir, { recursive: true, force: true }); throw e; }
  writeJsonFile(path.join(dir, 'pet.json'), { id, ...f, createdAt: new Date().toISOString() });
  if (body.photo) describePet(id); else petPhotos(id, 2);
  return id;
}
// Use one of the Flow-made photos as the pet's photo (the look text is written again).
function usePetPhoto(id, file) {
  const src = path.join(PETS, id, 'options', path.basename(String(file || '')));
  if (!fs.existsSync(src)) throw new Error('that photo was not found');
  for (const f of findIn(path.join(PETS, id), /^photo\./)) fs.rmSync(path.join(PETS, id, f), { force: true });
  fs.copyFileSync(src, path.join(PETS, id, 'photo' + path.extname(src)));
  describePet(id);
}

function createVideo(id, body) {
  if (body.auto) autoAllowed();
  const c = readJson(path.join(CHARS, id, 'character.json'), null);
  if (!c) throw new Error('character not found');
  if (c.setup?.status !== 'done') throw new Error('wait until the character setup is done');
  const lookId = c.forceLook || body.look || c.activeLook || 'original';
  const lk = lookId === 'original' ? null : (c.looks || []).find((l) => l.id === lookId);
  if (lookId !== 'original' && !lk) throw new Error('that look was not found');
  if (lk && !lk.profile?.look) throw new Error('wait until the look is described');
  const photo = lookPhoto(id, lookId);
  if (!photo) throw new Error('the photo of this look is missing');
  // Video from a picked image: that image is the opening shot of clip 1.
  // startFile: a still made by the studio itself (outfit-change parts, 2026-12-07) opens clip 1.
  const start = body.startFile ? { file: body.startFile, item: { file: path.basename(body.startFile), prompt: String(body.startPrompt || '') } } : body.image ? ideaImage(id, body.image) : null;
  // A pet character added to this video: its photo goes in as one more Flow ingredient.
  const pet = body.pet ? petSummary(String(body.pet)) : null;
  if (body.pet && !pet) throw new Error('that pet was not found');
  if (pet && (!pet.photo || pet.setup.status !== 'done' || !pet.look)) throw new Error('wait until the pet photo and look are ready');
  const petPhoto = pet && path.join(PETS, pet.id, findIn(path.join(PETS, pet.id), /^photo\./)[0]);
  const petInfo = pet && { id: pet.id, name: pet.name, species: pet.species, breed: pet.breed, sex: pet.sex, personality: pet.personality, look: pet.look };
  const past = fs.readdirSync(JOBS).filter((j) => readJson(jobPath(j, 'state.json'), {})?.kind === 'creator' && readJson(jobPath(j, 'state.json'), {}).character === id);
  let n = 1, job;
  do job = `${id}-v${n++}`; while (fs.existsSync(jobPath(job)));
  fs.mkdirSync(jobPath(job, 'input'), { recursive: true });
  fs.copyFileSync(photo, jobPath(job, 'input', 'character' + path.extname(photo)));
  if (start) fs.copyFileSync(start.file, jobPath(job, 'input', 'start' + path.extname(start.file)));
  if (pet) fs.copyFileSync(petPhoto, jobPath(job, 'input', 'pet' + path.extname(petPhoto)));
  fs.writeFileSync(jobPath(job, 'state.json'), JSON.stringify({ createdAt: new Date().toISOString(), kind: 'creator', character: id, look: lookId, ...(pet ? { pet: petInfo } : {}), ...(body.thumbIntro ? { thumbIntro: true } : {}), clips: {} }, null, 2));
  const clips = Number(body.clips) === 1 ? 1 : 2;
  saveWeb(job, { kind: 'creator', character: id, title: String(body.idea || '').trim().slice(0, 60) || 'New video', idea: String(body.idea || '').trim().slice(0, 2000),
    ...(String(body.outfit || '').trim() ? { outfit: looseOutfit(body.outfit) } : {}),
    ...(String(body.hair || '').trim() ? { hair: String(body.hair).trim().slice(0, 200) } : {}),
    ...(start ? { startImage: start.item.file, startScene: String(start.item.prompt || '').slice(0, 1000) } : {}),
    ...(pet ? { pet: petInfo } : {}), thumbIntro: !!body.thumbIntro,
    ...(String(body.master || '').trim() ? { master: String(body.master).trim().slice(0, 8000) } : {}),
    clips, onScreenText: body.onScreenText === true, style: body.style === 'talk' ? 'talk' : 'action', ...(body.style === 'talk' ? {} : { voices: clipVoices(body.voices, clips) }), approval: body.approval !== false, pastVideos: past, ...autoFields(body), look: lookId, lookName: lk?.name || 'Original', lookProfile: lk?.profile || null, stage: 'plan', status: 'queued', message: 'Queued' });
  logLine(job, `New ${clips * 10}s video for ${c.name}`);
  enqueue(job);
  return job;
}

// More product photos on a redo (user, 2026-12-04: "when I click redo there is an option to upload
// another photo", e.g. the front of a hoodie when only the back was given). Flow gets one product
// image, so the original photo and the new ones (up to 3) are put side by side in input/product.jpg;
// the original is kept as input/product-orig.*. Returns a note for the redo so the plan is updated.
function addProductPhotos(job, photos) {
  const dir = jobPath(job, 'input');
  const files = fs.readdirSync(dir);
  let orig = files.find((f) => /^product-orig\./.test(f));
  const cur = files.find((f) => /^product\./.test(f));
  if (!orig) {
    if (!cur) throw new Error('this ad has no product photo');
    orig = `product-orig${path.extname(cur)}`;
    fs.copyFileSync(path.join(dir, cur), path.join(dir, orig));
  }
  const stamp = Date.now();
  photos.slice(0, 3).forEach((d, k) => {
    const m = /^data:image\/(png|jpe?g|webp);base64,(.+)$/s.exec(String(d || ''));
    if (!m) throw new Error('a photo could not be read (use JPG, PNG or WEBP)');
    fs.writeFileSync(path.join(dir, `extra-${stamp}-${k + 1}.${m[1] === 'jpeg' ? 'jpg' : m[1]}`), Buffer.from(m[2], 'base64'));
  });
  const extras = fs.readdirSync(dir).filter((f) => /^extra-\d+-\d\.(png|jpe?g|webp)$/.test(f)).sort().slice(-3);
  const all = [orig, ...extras].map((f) => path.join(dir, f));
  const tmp = path.join(dir, 'product-new.jpg');
  const scale = all.map((_, i) => `[${i}:v]scale=-2:900,setsar=1[v${i}]`).join(';');
  const filter = `${scale};${all.map((_, i) => `[v${i}]`).join('')}hstack=inputs=${all.length}`;
  execFileSync('ffmpeg', ['-v', 'error', '-y', ...all.flatMap((f) => ['-i', f]), '-filter_complex', filter, '-frames:v', '1', '-q:v', '2', tmp]);
  for (const f of fs.readdirSync(dir)) if (/^product\./.test(f)) fs.rmSync(path.join(dir, f));
  fs.renameSync(tmp, path.join(dir, 'product.jpg'));
  logLine(job, `Product photo: added ${photos.length} more photo(s); the product image now shows ${all.length} views side by side`);
  return `PRODUCT PHOTOS: the user added ${photos.length} more product photo(s). input/product.jpg now shows ${all.length} views of the SAME product side by side (left: the first photo; right: the new one${photos.length > 1 ? 's' : ''}, e.g. the front). Look at input/product.jpg again and update the product description (promptName, usage / garment details, character.outfit, shots) from ALL views: every print, logo and detail on each side. Plan the moves so each side shows clearly (a spin that shows the front and the back).`;
}

function credits() {
  const cfg = readJson(path.join(ROOT, 'config.json'), {});
  const ledger = readJson(path.join(ROOT, 'accounts.json'), {});
  return (cfg.accounts || []).map((a) => ({ id: a.id, credits: ledger[a.id]?.remaining ?? null,
    newUi: !!ledger[a.id]?.newUi && Date.now() - Date.parse(ledger[a.id].newUi) < 24 * 3600e3 }));
}

// Characters used before (newest first), so a new ad can reuse one without uploading it again.
function characters() {
  const seen = new Map();
  for (const j of allJobs()) {
    const f = findIn(jobPath(j.job, 'input'), /^character\./)[0];
    if (!f) continue;
    const size = fs.statSync(jobPath(j.job, 'input', f)).size;
    if (![...seen.values()].some((c) => c.size === size)) seen.set(j.job, { job: j.job, url: rel(j.job, jobPath(j.job, 'input', f)), size });
  }
  return [...seen.values()];
}

// Next free daily TikTok slot: the day after the latest scheduled or filled post (at least tomorrow).
// Fully automatic posting (user, 2026-12-01): a finished automatic video schedules itself on
// TikTok. A sandwich (ad, content video, ad) waits until all its videos are done, then they go out
// in that order on one day at tiktok.sandwichTimes; a single video takes the next free day.
// A sandwich goes out as soon as it is ready (user, 2026-12-01: "do not make the sandwiches static
// schedules ... 1 hour apart, any time of the day"): ad, content video, ad, one hour apart, from the
// first free time at least 45 minutes ahead (TikTok needs 20 minutes; the three forms take time).
// Free = no other planned post closer than one hour to any of the three.
function sandwichSlot() {
  const H = 3600e3, STEP = 5 * 60e3, taken = [];
  for (const j of fs.readdirSync(JOBS)) {
    const w = webState(j) || {}, st = readJson(jobPath(j, 'state.json'), {});
    const t = w.tiktok?.date ? w.tiktok : st.tiktok;
    if (t?.date && t?.time && (st.tiktok?.scheduled || ['queued', 'filling', 'filled', 'scheduled'].includes(w.tiktok?.status))) taken.push(new Date(`${t.date}T${t.time}:00`).getTime());
  }
  let start = Math.ceil((Date.now() + 45 * 60e3) / STEP) * STEP;
  for (let k = 0; k < 500; k++) {
    const clash = taken.filter((t) => t > start - H && t < start + 3 * H).sort((x, y) => y - x)[0];
    if (!clash) break;
    start = Math.ceil((clash + H) / STEP) * STEP;
  }
  const pad = (n) => String(n).padStart(2, '0');
  return [0, 1, 2].map((i) => { const d = new Date(start + i * H); return { date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, time: `${pad(d.getHours())}:${pad(d.getMinutes())}` }; });
}
// The name searched in the TikTok Showcase: the shop's own product name (page or screenshot) finds it
// far better than the short ad name (2026-12-03: Zanzea 2PCS set not linked).
function shopName(job) {
  const n = String(webState(job)?.productLink?.name || '').replace(/\s*(\.\.\.|…)\s*$/, '').trim();
  return n && !/^(Log in|Sign in|Security Check)/i.test(n) ? n : (readJson(jobPath(job, 'prompts.json'), {}).product?.title || '');
}
// Instagram Reels and YouTube Shorts at the same slot as TikTok (user, 2026-12-03), when turned on in
// config (instagram.enabled / youtube.enabled). YouTube is scheduled right away in YouTube Studio;
// Instagram's website cannot schedule, so it waits and the tick below posts it at the slot time.
// Instagram and YouTube keep their own line, 3 hours apart with the same quiet hours (user,
// 2026-12-03: "schedule all from the start of tiktok's - 3 hrs apart"): a post goes at its TikTok
// time, or 3 hours after the last Instagram/YouTube post, whichever is later.
function socialSlot(slot) {
  const at = (t) => (t?.date && t?.time ? Date.parse(`${t.date}T${t.time}:00`) : NaN);
  let last = 0;
  for (const j of fs.readdirSync(JOBS)) {
    for (const t of Object.values(webState(j)?.social || {})) {
      if (t && t.status !== 'error') { const x = at(t); if (x > last) last = x; }
    }
  }
  const cfg = readJson(path.join(ROOT, 'config.json'), {}).tiktok || {};
  const gap = (Number(cfg.gapHours) || 3) * 3600e3, STEP = 5 * 60e3;
  const [qFrom, qTo] = Array.isArray(cfg.quietHours) ? cfg.quietHours : [0, 7];
  let when = Math.ceil(Math.max(Date.now() + 30 * 60e3, at(slot) || 0, last ? last + gap : 0) / STEP) * STEP;
  const h = new Date(when).getHours();
  if (qFrom < qTo && h >= qFrom && h < qTo) { const q = new Date(when); q.setHours(qTo, 0, 0, 0); when = q.getTime(); }
  const d = new Date(when), pad = (n) => String(n).padStart(2, '0');
  return { date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, time: `${pad(d.getHours())}:${pad(d.getMinutes())}` };
}
// The Schedule tab (user, 2026-12-03: "the list and order of the videos to be scheduled in the 3 soc
// med"): every video with an upcoming TikTok post or an Instagram/YouTube entry, in posting order.
function scheduleList() {
  const at = (t) => (t?.date && t?.time ? Date.parse(`${t.date}T${t.time}:00`) : NaN);
  const rows = [];
  for (const j of fs.readdirSync(JOBS)) {
    const st = readJson(jobPath(j, 'state.json'), null);
    if (!st) continue;
    const w = webState(j) || {}, s = w.social || {};
    const tt = st.tiktok || w.tiktok || {};
    const ttWhen = at(tt);
    const ttLive = tt.scheduled || ['queued', 'filling', 'checking', 'scheduled'].includes(w.tiktok?.status);
    const upcoming = ttLive && ttWhen > Date.now();
    const onSocial = !!(s.youtube || s.instagram);
    if (!upcoming && !onSocial) continue;
    const plan = readJson(jobPath(j, 'prompts.json'), {});
    const cap = readJson(jobPath(j, 'caption.json'), {});
    const cover = [jobPath(j, 'final', `${j}-thumb.jpg`), ...findIn(jobPath(j, 'input'), /^product\./).map((f) => jobPath(j, 'input', f)),
      ...findIn(jobPath(j, 'frames'), /\.(png|jpe?g)$/i).map((f) => jobPath(j, 'frames', f))].find((f) => fs.existsSync(f));
    const plat = (t, posted) => (t ? { date: t.date || '', time: t.time || '', status: t.status || '', note: t.summary || '' } : null);
    // Every video on Instagram/YouTube is already on the Mizuhara TikTok (some posted by hand there,
    // so the studio has no TikTok time for them).
    const ttStatus = onSocial && (!ttLive || ttWhen <= Date.now()) ? 'posted' : !ttLive ? (w.tiktok?.status || '') : ttWhen <= Date.now() ? 'posted' : 'scheduled';
    rows.push({
      job: j, kind: st.kind === 'creator' ? 'creator' : 'ad',
      // A creator video is named by its caption (its plan title is a long internal note).
      title: (st.kind === 'creator' ? '' : plan.product?.title || w.title) || String(cap.caption || j).split('\n')[0].slice(0, 70),
      colour: w.variant || '', linked: !!st.tiktok?.productLinked, cover: rel(j, cover),
      // Order: the Instagram/YouTube line (3 hours apart); a TikTok-only video by its TikTok time.
      when: at(s.slot) > 0 ? at(s.slot) : at(s.instagram) > 0 ? at(s.instagram) : ttWhen > 0 ? ttWhen : Infinity,
      tiktok: tt.date ? { date: tt.date, time: tt.time, status: ttStatus } : onSocial ? { date: '', time: '', status: 'posted' } : null,
      instagram: plat(s.instagram), youtube: plat(s.youtube),
    });
  }
  return rows.sort((a, b) => a.when - b.when);
}
// The given jobs, in the given order (oldest TikTok post first), go to Instagram/YouTube. Only posts
// that are on the Mizuhara TikTok account, with or without a product link (user, 2026-12-03); the
// caller passes that list, read from TikTok Studio's Posts page.
function socialBackfill(list) {
  const out = [];
  for (const j of Array.isArray(list) ? list : []) {
    if (!fs.existsSync(path.join(JOBS, j)) || webState(j)?.social) continue;
    const s = scheduleSocial(j, { date: '', time: '' }, { any: true });
    if (s) out.push({ job: j, ...s });
  }
  return out;
}
function scheduleSocial(job, tiktokSlot, { any = false } = {}) {
  const cfg = readJson(path.join(ROOT, 'config.json'), {});
  if (!any && webState(job)?.kind === 'creator') return null;
  if (!cfg.youtube?.enabled && !cfg.instagram?.enabled) return null;
  const slot = socialSlot(tiktokSlot);
  // Holds the slot before YouTube's task starts, so the next post counts from it.
  saveWeb(job, { social: { ...(webState(job)?.social || {}), slot: { ...slot, status: 'slot' } } });
  // YouTube: planned now, uploaded on the day (youtubeTick) to stay under its daily upload limit.
  if (cfg.youtube?.enabled) {
    const w = webState(job) || {};
    saveWeb(job, { social: { ...(w.social || {}), youtube: { date: slot.date, time: slot.time, status: 'planned' } } });
  }
  if (cfg.instagram?.enabled) {
    const w = webState(job) || {};
    saveWeb(job, { social: { ...(w.social || {}), instagram: { date: slot.date, time: slot.time, status: 'waiting' } } });
    logLine(job, `Instagram reel: posts at ${slot.date} ${slot.time}`);
  }
  return slot;
}
function socialTick() {
  // instagram.enabled false stops the posting too, not only new schedules (user, 2026-12-04).
  if (readJson(path.join(ROOT, 'config.json'), {}).instagram?.enabled)
  for (const j of fs.readdirSync(JOBS)) {
    const ig = webState(j)?.social?.instagram;
    if (ig?.status === 'waiting' && Date.parse(`${ig.date}T${ig.time}:00`) <= Date.now()) enqueueSocial(j, 'instagram', { date: ig.date, time: ig.time });
  }
  youtubeTick();
}
// YouTube follows its daily upload limit (user, 2026-12-03): a Short is uploaded (and scheduled) only
// when its time is under youtube.uploadAheadHours (default 20) away, at most youtube.dailyUploads
// (default 6) uploads in any 24 hours. When YouTube still says "Daily upload limit reached", every
// Short not uploaded yet gets new times, in the same order, 3 hours apart, starting after the limit
// clears (24 hours later).
const ytAt = (t) => Date.parse(`${t.date}T${t.time}:00`) || 0;
function youtubeEntries() {
  return fs.readdirSync(JOBS).map((j) => ({ j, yt: webState(j)?.social?.youtube })).filter(({ yt }) => yt);
}
function youtubeRetime(startAt) {
  const cfg = readJson(path.join(ROOT, 'config.json'), {}).tiktok || {};
  const gap = (Number(cfg.gapHours) || 3) * 3600e3;
  const [qFrom, qTo] = Array.isArray(cfg.quietHours) ? cfg.quietHours : [0, 7];
  const all = youtubeEntries();
  const lastUp = Math.max(0, ...all.filter(({ yt }) => ['scheduled', 'posting', 'queued'].includes(yt.status)).map(({ yt }) => ytAt(yt)));
  let next = Math.max(startAt, lastUp ? lastUp + gap : 0);
  const pad = (n) => String(n).padStart(2, '0');
  const out = [];
  for (const { j, yt } of all.filter(({ yt }) => ['limit', 'planned'].includes(yt.status)).sort((a, b) => ytAt(a.yt) - ytAt(b.yt))) {
    let when = Math.ceil(next / 300e3) * 300e3;
    const h = new Date(when).getHours();
    if (qFrom < qTo && h >= qFrom && h < qTo) { const q = new Date(when); q.setHours(qTo, 0, 0, 0); when = q.getTime(); }
    const d = new Date(when);
    const date = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, time = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
    const w = webState(j) || {};
    saveWeb(j, { social: { ...(w.social || {}), youtube: { ...yt, date, time, status: 'planned', summary: `YouTube: uploads on the day, publishes ${date} ${time}` } } });
    out.push({ job: j, date, time });
    next = when + gap;
  }
  return out;
}
function youtubeTick() {
  const cfg = readJson(path.join(ROOT, 'config.json'), {}).youtube || {};
  if (!cfg.enabled) return;
  const all = youtubeEntries();
  // The limit was hit: wait 24 hours from then, re-time everything not uploaded yet.
  const limits = all.filter(({ yt }) => yt.status === 'limit').map(({ yt }) => Date.parse(yt.limitAt || 0) || Date.now());
  if (limits.length) { youtubeRetime(Math.max(...limits) + 24 * 3600e3 + 2 * 3600e3); return; }
  const lastLimit = Math.max(0, ...all.map(({ yt }) => Date.parse(yt.limitAt || 0) || 0));
  if (Date.now() - lastLimit < 24 * 3600e3) return;
  const cap = Number(cfg.dailyUploads) || 6, ahead = (Number(cfg.uploadAheadHours) || 20) * 3600e3;
  let used = all.filter(({ yt }) => Date.now() - (Date.parse(yt.uploadedAt || 0) || 0) < 24 * 3600e3).length
    + all.filter(({ yt }) => ['queued', 'posting'].includes(yt.status)).length;
  for (const { j, yt } of all.filter(({ yt }) => yt.status === 'planned').sort((a, b) => ytAt(a.yt) - ytAt(b.yt))) {
    if (used >= cap || ytAt(yt) - Date.now() > ahead) break;
    if (ytAt(yt) < Date.now() + 25 * 60e3) { youtubeRetime(Date.now() + 60 * 60e3); return; } // a missed time: re-time the rest
    enqueueSocial(j, 'youtube', { date: yt.date, time: yt.time });
    used++;
  }
}
setInterval(() => { try { socialTick(); } catch (e) { console.log('social:', e.message); } }, 60000);
function autoPostTick() {
  // No approval needed (user, 2026-12-02: "yes no need for my approval"): every finished auto ad made
  // after tiktok.autoSince goes into the posting queue (30 min after it is done, then 1 hour apart),
  // filled with sound, link and AI label, and scheduled when every check passes.
  const cfg = readJson(path.join(ROOT, 'config.json'), {});
  if (cfg.tiktok?.autoSchedule === false) return;
  const since = Date.parse(cfg.tiktok?.autoSince || 0) || 0;
  for (const j of fs.readdirSync(JOBS)) {
    const w = webState(j) || {}, st = readJson(jobPath(j, 'state.json'), {});
    if (!w.autoPost || w.kind === 'creator') continue;
    if (!w.postApproved) continue; // back to approval first (user, 2026-12-02: a wrong dress almost went out)
    if (!(w.stage === 'done' && w.status === 'done')) continue;
    if (w.tiktok?.status || st.tiktok?.scheduled || st.tiktok?.manual) continue;
    if ((Date.parse(st.createdAt || 0) || 0) < since) continue; // older ads are not posted by themselves
    try { enqueueTikTok(j, { ...(swSlotFor(j) || queueSlot()), product: shopName(j), submit: true }); logLine(j, 'Auto post: queued for TikTok'); }
    catch (e) { logLine(j, `auto post: ${e.message}`); }
    return; // one per minute: the next one gets the next slot
  }
}
// /delayed_ads (user, 2026-12-02): every 3 hours the views of TikTok posts are read; a no-link ad
// that reaches tiktok.linkAtViews (default 1000) is marked linkDue, and the bot tells the user to link it.
let viewsBusy = false;
async function viewsTick() {
  if (viewsBusy || runningJobs().length || fs.readdirSync(JOBS).some((j) => ['queued', 'filling'].includes(webState(j)?.tiktok?.status))) return;
  const waiting = fs.readdirSync(JOBS).filter((j) => { const w = webState(j) || {}; return w.noLink && !w.linkDue && readJson(jobPath(j, 'state.json'), {}).tiktok?.scheduled; });
  if (!waiting.length) return;
  viewsBusy = true;
  try {
    const { spawnSync } = await import('node:child_process');
    spawnSync(process.execPath, ['src/cli.mjs', 'tiktok-views'], { cwd: ROOT, timeout: 180000 });
    const posts = readJson(path.join(ROOT, 'tiktok-views.json'), { posts: [] }).posts || [];
    const min = Number(readJson(path.join(ROOT, 'config.json'), {}).tiktok?.linkAtViews || 1000);
    const norm = (t) => String(t || '').replace(/s+/g, ' ').trim().slice(0, 40).toLowerCase();
    for (const j of waiting) {
      const cap = norm(readJson(jobPath(j, 'caption.json'), {}).caption);
      const p = cap && posts.find((x) => norm(x.caption).startsWith(cap.slice(0, 30)));
      if (!p) continue;
      saveWeb(j, { views: p.views, viewsAt: new Date().toISOString(), ...(p.views >= min ? { linkDue: true } : {}) });
    }
  } catch (e) { console.log('views:', e.message); }
  viewsBusy = false;
}
setInterval(() => { viewsTick().catch(() => {}); }, 3 * 3600e3);
setTimeout(() => { viewsTick().catch(() => {}); }, 10 * 60e3);
setInterval(() => { try { autoPostTick(); } catch (e) { console.log('auto post:', e.message); } }, 60000);

// One posting queue (user, 2026-12-02): an approved video goes out 30 minutes after the approval,
// or 1 hour after the last post already scheduled or being filled, whichever is later. No fixed times.
// ---------- daily-life posts (user, 2026-12-04) ----------
// /daily or the studio button: plans the morning / afternoon / evening slots (src/daily.mjs), makes
// 3 photos or one 10-second video for each, and schedules each on TikTok at its slot time. Not
// product ads: no product link, no approval wait (the user can still delete a post before its time).
// Registry: characters/<id>/daily.json { items: [{ date, period, time, kind, activity, job|slug, status }] }.
const dailyFile = (id) => path.join(CHARS, id, 'daily.json');
// Daily posts and product ads stay at least this far apart, both ways (user, 2026-12-04).
// 2 hours at least between ANY two posts (user, 2026-12-06: "make sure the schedule of all will not conflict, 2-3 hrs apart"); config tiktok.minGapHours.
const gapMs = () => (Number(readJson(path.join(ROOT, 'config.json'), {}).tiktok?.minGapHours) || 2) * 3600e3;
// ---------- sandwich time slots (user, 2026-12-07) ----------
// "2 delayed prod ads (1st & 3rd) ... the 2nd can be any of the daily, exercise, dance or nature escapes;
// make sure their times are 2-3 hrs apart from each other ... it should still fill up today's schedule if it
// can still fit". When a sandwich starts, its 3 post times are reserved at once (sandwich-slots.json): the
// first free time at least sandwich.leadMinutes (default 90) ahead where ad 1, the middle post and ad 2 are
// each 2-3 hours after the one before (30-minute steps, random within that) and every one is at least
// tiktok.minGapHours (2) from every other planned post. Quiet hours do not apply to sandwiches (the user's
// own example: 11 PM, 2 AM, 5 AM). Reserved times count as busy for every other post.
const SW_FILE = path.join(ROOT, 'sandwich-slots.json');
const swRes = () => readJson(SW_FILE, { items: {} }).items || {};
function reservedTimes(except = '') {
  const out = [];
  for (const [id, r] of Object.entries(swRes())) if (id !== except) for (const t of r.slots || []) { const x = Date.parse(`${t.date}T${t.time}:00`); if (x > Date.now() - 3600e3) out.push(x); }
  return out;
}
// Every planned or scheduled post time (videos, photo sets, daily posts) except the reserved sandwich slots.
function plannedTimes() {
  const out = [];
  const at = (t) => (t?.date && t?.time ? Date.parse(`${t.date}T${t.time}:00`) : NaN);
  for (const j of fs.readdirSync(JOBS)) for (const t of [webState(j)?.tiktok, readJson(jobPath(j, 'state.json'), {}).tiktok]) if (t?.date && t?.time && (t.scheduled || ['queued', 'filling', 'filled', 'scheduled', 'checking'].includes(t.status))) out.push(at(t));
  for (const id of fs.existsSync(CHARS) ? fs.readdirSync(CHARS) : []) { const d = path.join(CHARS, id, 'images'); for (const sl of fs.existsSync(d) ? fs.readdirSync(d) : []) { const t = readJson(path.join(d, sl, 'status.json'), {}).tiktok; if (t && ['filling', 'filled', 'scheduled', 'checking'].includes(t.status)) out.push(at(t)); } }
  out.push(...dailyTimes({ noReserved: true }));
  return out.filter((x) => x > 0);
}
// Ad styles (user, 2026-12-08: "Yes, add styles", from the "Google Flow shortcut prompt" TikToks: /UGC ad,
// /cinematic ad, /problem solution ad...). Flow has no such commands; these are the same ideas written out
// for the planner. Each product ad gets one that fits the product, the ones used least lately first;
// body.adStyle picks one ("none" = off), config adStyles false turns them off. CGI, 3D, stop motion and
// surreal looks are left out: the ads must stay real phone video with her real face and the exact product.
const AD_STYLES = [
  { key: 'ugc', name: 'UGC review', for: /./, text: 'like a real customer filming herself: she unboxes or picks it up, tries it on or uses it, and shows her honest happy reaction; casual handheld phone feel' },
  { key: 'cinematic', name: 'Cinematic', for: /./, text: 'a cinematic commercial feel: smooth side-tracking and slow push-in camera moves, golden or soft dramatic natural light, shallow depth of field, slow-motion moments on the product' },
  { key: 'problem', name: 'Problem to solution', for: /./, text: 'shot 1 shows a small everyday problem the product solves (from its description, never invented), then she uses or wears it and the problem is gone; a relieved, happy ending' },
  { key: 'lifestyle', name: 'Lifestyle', for: /./, text: 'the product in her real day: she wears or uses it naturally while doing a pleasant everyday activity in the place, relaxed and unposed' },
  { key: 'reveal', name: 'Product reveal', for: /./, text: 'a reveal: the first shot hides the product (from behind, a turn, out of frame, a box), then a satisfying reveal moment shows it fully, then a confident close shot' },
  { key: 'luxury', name: 'Premium / luxury', for: /./, text: 'a premium brand look: clean elegant place, calm slow movement, soft even light, slow close-ups of the fabric, finish and details, minimal and classy' },
  { key: 'macro', name: 'Macro details', for: /./, text: 'one or two very close macro shots of the product details (fabric weave, stitching, zipper, texture, finish) in sharp focus between the wider shots' },
  { key: 'emotional', name: 'Emotional story', for: /./, text: 'a tiny warm story in 10 seconds: a moment of feeling (a gift, a surprise, a proud or happy moment) built around the product, a heartfelt smile at the end' },
  { key: 'sports', name: 'Sports / active', for: /sport|active|gym|run|jog|yoga|workout|training|sneaker|athlet|track|windbreaker|jacket/i, text: 'an active sports commercial feel: dynamic moves (brisk walk, a jog, a stretch), energetic quick camera moves, the product shown in motion' },
  { key: 'demo', name: 'Product demonstration', for: /^(?!.*\b(dress|gown|skirt|blouse)\b)/i, text: 'a clear demonstration: she shows how the product works or how it is worn step by step (open, adjust, zip, carry, use), each feature visible' },
  { key: 'beauty', name: 'Beauty commercial', for: /skin|serum|cream|lotion|makeup|lip|beauty|cosmetic|sunscreen|toner|soap/i, text: 'a beauty commercial: soft glowing light, close shots of the texture and of her fresh skin after use, gentle slow movement' },
  { key: 'food', name: 'Food commercial', for: /food|snack|drink|coffee|tea|juice|sauce|chips|candy|chocolate|noodle|beverage/i, text: 'a food commercial: appetizing close-ups, steam or condensation, a first bite or sip with a real happy reaction, crisp natural sounds' },
];
// A men's product (name or description): "men's", "for men", "for him", "male", "gents", "lalaki"...
// "women's" does not match (no word boundary inside it).
const isForMen = (t) => /\b(men'?s|mens|for men|for him|male|gents?|gentlemen|lalaki|panlalaki|boys?)\b/i.test(String(t || '')) && !/\b(women'?s|womens|ladies|female|unisex)\b/i.test(String(t || ''));
const MEN_NOTE = `MEN'S PRODUCT (user, 2026-12-08): she does NOT wear or put on the product (no belt on her waist, no men's watch on her wrist, no wallet in her pocket). She holds it in her hands and shows and explains it: what it is, its material and details, how it opens, fits or is used (demonstrated with her hands, never on her body), and why it is a great buy for men, or for a boyfriend, husband or dad. She talks to the camera in Taglish and convinces men to buy it. Her outfit is her own modest everyday outfit.`;
function pickAdStyle(want, { wearable, name }) {
  const cfg = readJson(path.join(ROOT, 'config.json'), {});
  if (cfg.adStyles === false || want === 'none') return null;
  if (want && want !== 'auto') return AD_STYLES.find((s) => s.key === want || s.name.toLowerCase() === String(want).toLowerCase()) || null;
  return rankAdStyles(name, wearable)[0] || null;
}
// The styles that fit a product, the ones used least lately first (also for the bot's /styleads: 5 at once).
function rankAdStyles(name, wearable) {
  const pool = AD_STYLES.filter((s) => s.for.test(String(name || '')) && !(wearable && s.key === 'food'));
  const recent = fs.readdirSync(JOBS).map((j) => ({ j, w: webState(j) || {} })).filter((x) => x.w.adStyle).sort((a, b) => String(b.w.updatedAt || '').localeCompare(String(a.w.updatedAt || ''))).slice(0, 20).map((x) => x.w.adStyle);
  const count = (k) => recent.filter((r) => r === k).length;
  return [...pool].sort(() => Math.random() - 0.5).sort((a, b) => count(a.key) - count(b.key));
}
const adStyleNote = (s) => `AD STYLE for this ad: "${s.name}": ${s.text}. Apply it within every other rule: still a real filmed phone video (never CGI, animation or 3D), her exact face, the exact product fully visible, modest, no music, no text on screen.`;
function planSandwichSlots() {
  const cfg = readJson(path.join(ROOT, 'config.json'), {});
  const lead = (Number(cfg.sandwich?.leadMinutes) || 90) * 60e3, STEP = 30 * 60e3, gap = gapMs();
  const busy = [...plannedTimes(), ...reservedTimes()];
  // 2026-12-07 (user: "why was the khaki jacket scheduled at 12-08 [4 AM] and why there was no video or
  // photo in their middle?"): sandwich times ignored the quiet hours, so a sandwich landed at 11 PM, 2 AM
  // and 4 AM. None of its three posts may fall in tiktok.quietHours now (default midnight to 7 AM).
  const [qFrom, qTo] = Array.isArray(cfg.tiktok?.quietHours) ? cfg.tiktok.quietHours : [0, 7];
  // Undone 2026-12-08: the user answered "oh? thats fine" (night times are OK) and their sandwich rule
  // is 11 PM, 2 AM, 5 AM; quiet hours apply only when config sandwich.quietHours is true.
  const quiet = (t) => { if (cfg.sandwich?.quietHours !== true) return false; const h = new Date(t).getHours(); return qFrom < qTo && h >= qFrom && h < qTo; };
  const free = (t) => !quiet(t) && busy.every((b) => Math.abs(b - t) >= gap);
  const gaps = [120, 150, 180].map((m) => m * 60e3);
  let t1 = Math.ceil((Date.now() + lead) / STEP) * STEP;
  for (let k = 0; k < 14 * 48; k++, t1 += STEP) {
    if (!free(t1)) continue;
    const combos = gaps.flatMap((a) => gaps.map((b) => [a, b])).sort(() => Math.random() - 0.5);
    for (const [a, b] of combos) {
      const t2 = t1 + a, t3 = t2 + b;
      if (free(t2) && free(t3)) {
        const pad = (n) => String(n).padStart(2, '0');
        return [t1, t2, t3].map((x) => { const d = new Date(x); return { date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, time: `${pad(d.getHours())}:${pad(d.getMinutes())}` }; });
      }
    }
  }
  throw new Error('no free time for a sandwich in the next 14 days');
}
function reserveSandwich(id) {
  if (!id) throw new Error('sandwich id missing');
  const all = readJson(SW_FILE, { items: {} });
  all.items ||= {};
  if (all.items[id]) return all.items[id].slots;
  const slots = planSandwichSlots();
  all.items[id] = { slots, at: new Date().toISOString() };
  // Old reservations (all three times past by a day) are dropped.
  for (const [k, r] of Object.entries(all.items)) if ((r.slots || []).every((t) => Date.parse(`${t.date}T${t.time}:00`) < Date.now() - 24 * 3600e3)) delete all.items[k];
  writeJson(SW_FILE, all);
  return slots;
}
// The reserved time of a sandwich ad (order 1 = first, 3 = last) if still at least 25 minutes away.
function swSlotFor(job) {
  const sw = webState(job)?.sandwich;
  const r = sw?.id && swRes()[sw.id];
  const t = r?.slots?.[sw.order === 3 ? 2 : 0];
  return t && Date.parse(`${t.date}T${t.time}:00`) - Date.now() >= 25 * 60e3 ? t : null;
}
// Post times of every daily post not failed: its TikTok time once queued, else its slot time.
// The reserved sandwich slots count too (unless noReserved), so no other post lands on them.
function dailyTimes({ noReserved = false } = {}) {
  const out = [];
  for (const id of fs.existsSync(CHARS) ? fs.readdirSync(CHARS) : []) for (const it of fs.existsSync(dailyFile(id)) ? dailyItems(id) : []) {
    if (it.status === 'error' || it.status === 'cancelled' || (it.sandwich && !it.postAt && !it.exact)) continue;
    const t = it.postAt || it;
    const x = Date.parse(`${t.date}T${t.time}:00`); if (x) out.push(x);
  }
  if (!noReserved) out.push(...reservedTimes());
  return out;
}
const dailyItems = (id) => readJson(dailyFile(id), { items: [] }).items || [];
function dailyCharacter(id) {
  const cfg = readJson(path.join(ROOT, 'config.json'), {});
  const ids = fs.existsSync(CHARS) ? fs.readdirSync(CHARS).filter((c) => readJson(path.join(CHARS, c, 'character.json'), null)) : [];
  const pick = id || cfg.daily?.character || (ids.length === 1 ? ids[0] : '');
  if (!pick || !ids.includes(pick)) throw new Error(ids.length ? `which character? ${ids.join(', ')}` : 'no character yet');
  return pick;
}
// Estimated minutes until a job's video is ready (user, 2026-12-05: "add an estimate minutes when the
// video will finish"). Typical time = median of the last 12 finished jobs of the same kind (creator
// video or product ad): first web-log line to the newest final mp4. Jobs waiting ahead in the queue
// add one typical time per round of maxAds() parallel jobs.
function typicalMinutes(creator) {
  const durs = [];
  const dirs = fs.readdirSync(path.join(ROOT, 'jobs')).map((j) => ({ j, t: fs.statSync(jobPath(j)).mtimeMs })).sort((a, b) => b.t - a.t).map((x) => x.j);
  for (const j of dirs) {
    if (durs.length >= 12) break;
    const st = readJson(jobPath(j, 'state.json'), {});
    if ((st.kind === 'creator') !== creator) continue;
    let finals = [];
    try { finals = fs.readdirSync(jobPath(j, 'final')).filter((f) => /\.mp4$/.test(f) && !/-(raw|intro|silent)\.mp4$/.test(f)).map((f) => fs.statSync(jobPath(j, 'final', f)).mtimeMs); } catch { continue; }
    if (!finals.length) continue;
    let first = '';
    try { first = fs.readFileSync(jobPath(j, 'web-log.txt'), 'utf8').split('\n')[0]; } catch { continue; }
    const m = /^\[(\d+):(\d+):(\d+) (AM|PM)\]/.exec(first);
    if (!m) continue;
    const end = Math.min(...finals);
    const d = new Date(end);
    d.setHours((Number(m[1]) % 12) + (m[4] === 'PM' ? 12 : 0), Number(m[2]), Number(m[3]), 0);
    if (d.getTime() > end) d.setDate(d.getDate() - 1);
    const mins = (end - d.getTime()) / 60e3;
    if (mins > 1 && mins < 180) durs.push(mins);
  }
  if (durs.length < 3) return creator ? 8 : 15;
  durs.sort((a, b) => a - b);
  return Math.round(durs[Math.floor(durs.length / 2)]);
}
function etaMinutes(job) {
  try {
    const creator = readJson(jobPath(job, 'state.json'), {}).kind === 'creator';
    const typ = typicalMinutes(creator);
    const pos = queuePos(job);
    const rounds = pos >= 0 ? Math.floor(pos / Math.max(1, maxAds())) + (runningJobs().length >= maxAds() ? 1 : 0) : 0;
    return Math.max(3, typ * (rounds + 1));
  } catch { return null; }
}
function startDaily(idIn, { dry = false, days = 7 } = {}) {
  const id = dailyCharacter(idIn);
  const cfg = readJson(path.join(ROOT, 'config.json'), {}).daily || {};
  const c = readJson(path.join(CHARS, id, 'character.json'), {});
  if (c.setup?.status !== 'done') throw new Error('wait until the character setup is done');
  const items = dailyItems(id);
  // A failed video keeps its day (it can be resumed); dances have their own days.
  const taken = new Set(items.filter((x) => !['dance', 'exercise', 'nature'].includes(x.period) && x.status !== 'cancelled' && (x.status !== 'error' || x.job)).map((x) => `${x.date}/${x.period}`));
  // 7 days by default (user, 2026-12-05); days 1 keeps the old today-or-tomorrow rule.
  // 2026-12-05 (user: "why did it say nothing to make"): "/daily 1" looked only at today's leftover slots, and
  // when today's evening was already taken it made nothing. Now 1 day also takes the next free day (planDays).
  const slots = planDays(new Date(), cfg, taken, days);
  if (!slots.length) return { character: id, made: [], note: `every slot of the next ${days} days already has a daily post` };
  if (dry) return { character: id, dry: true, plan: chooseContent(slots, items, !!cfg.photos).map((s) => ({ date: s.date, period: s.period, time: s.time, kind: s.kind, activity: s.activity, talk: !!s.act.talk, idea: s.kind === 'video' ? videoIdea(s) : photoPrompts(s, whoLine(id)) })) };
  const lookId = c.forceLook || c.activeLook || 'original';
  const photo = lookPhoto(id, lookId);
  const made = [];
  for (const s of chooseContent(slots, items, !!cfg.photos)) {
    const item = { date: s.date, period: s.period, time: s.time, kind: s.kind, activity: s.activity, talk: !!s.act.talk, status: 'making', createdAt: new Date().toISOString() };
    try {
      if (s.kind === 'photos') {
        const slug = `daily-${s.date}-${s.period}`;
        dailyPhotos(id, { slug, photo, look: lookId, prompts: (() => { const hair = pickHair(id); return photoPrompts(s, whoLine(id)).map((p) => `${p} Her hairstyle in this set: ${hair} (same hair colour and length as her photo).`); })(), title: `Daily ${s.period}: ${s.activity}`, meta: { activity: s.activity, daily: true } });
        writeJson(path.join(CHARS, id, 'images', slug, 'post.json'), dailyCaption(s, c.name));
        item.slug = slug;
      } else {
        const job = createVideo(id, { idea: videoIdea(s), outfit: pickOutfit(id, { activity: s.activity, daily: `${s.date}-${s.period}` }), hair: pickHair(id), clips: 1, style: s.act.talk ? 'talk' : 'action', voices: s.act.talk ? undefined : ['model'], approval: false, look: lookId });
        // autoPlan: the plan goes on without the "Approve the plan" stop (daily posts are automatic).
        saveWeb(job, { autoPlan: true, daily: { date: s.date, period: s.period, time: s.time, activity: s.activity }, title: `Daily ${s.period}: ${s.activity}`.slice(0, 60) });
        writeJson(jobPath(job, 'daily-caption.json'), dailyCaption(s, c.name));
        item.job = job;
      }
    } catch (e) { item.status = 'error'; item.error = e.message; }
    items.push(item); made.push(item);
  }
  writeJson(dailyFile(id), { items: items.slice(-90) });
  for (const x of made) if (x.job) x.eta = etaMinutes(x.job);
  return { character: id, made };
}
// /dance (user, 2026-12-04): one 10-second dance video, posted like a daily post (same registry, same
// 1-hour gap from product ads). The video is silent (state.json mute); at upload TikTok gets a song
// WITH vocals from its royalty-free library (web.json dance -> src/tiktok.mjs pool "dance").
// Time: config daily.danceTime (default 21:00) today if at least an hour away and no dance that day yet,
// else the next day without one.
// /dance for several days (user, 2026-12-05: "/dance creates 7 days of different dances"): one dance a
// day on the next free days; the time of day rotates morning / afternoon / evening (shuffled start), and
// song, place, outfit and hairstyle each avoid the recent ones (startDance reads the updated history).
const DANCE_BUCKETS = [['07:30', '09:30'], ['11:30', '14:30', '16:30'], ['18:00', '20:00', '21:30', '22:30']];
function startDanceDays(idIn, days = 7) {
  const fixed = /^\d\d:\d\d$/.test(readJson(path.join(ROOT, 'config.json'), {}).daily?.danceTime || '');
  const start = Math.floor(Math.random() * 3);
  const made = [];
  let character = '';
  for (let k = 0; k < days; k++) {
    const bucket = DANCE_BUCKETS[(start + k) % 3];
    // A day that cannot be made ends the run but keeps the ones made (2026-12-05: 5 dances were made,
    // the 6th found no free day and the bot said "Could not start the dance posts").
    let r;
    try { r = startDance(idIn, fixed ? undefined : [...bucket].sort(() => Math.random() - 0.5)); }
    catch (e) { if (!made.length) throw e; return { character, made, note: e.message }; }
    character = r.character;
    made.push(...r.made);
    if (r.made[0]?.status === 'error') break;
  }
  return { character, made };
}
function startDance(idIn, timesIn) {
  const id = dailyCharacter(idIn);
  const cfg = readJson(path.join(ROOT, 'config.json'), {}).daily || {};
  const c = readJson(path.join(CHARS, id, 'character.json'), {});
  if (c.setup?.status !== 'done') throw new Error('wait until the character setup is done');
  const items = dailyItems(id);
  // Any time of day (user, 2026-12-05: "can also dance in the night, anytime"): a random time from
  // DANCE_TIMES unless config daily.danceTime fixes one; the scene's light and skin follow it.
  const DANCE_TIMES = ['07:30', '09:30', '11:30', '14:30', '16:30', '18:00', '20:00', '21:30', '22:30'];
  const fixed = /^\d\d:\d\d$/.test(cfg.danceTime || '') ? cfg.danceTime : '';
  const times = fixed ? [fixed] : timesIn?.length ? timesIn : [...DANCE_TIMES].sort(() => Math.random() - 0.5);
  let time = '';
  const pad = (n) => String(n).padStart(2, '0');
  const taken = new Set(items.filter((x) => x.period === 'dance' && x.status !== 'error').map((x) => x.date));
  let date = '';
  for (let k = 0; k < 30 && !date; k++) { // 30 days (was 10: a second /dance found every day taken)
    const d = new Date(); d.setDate(d.getDate() + k);
    const ds = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    const t = times.find((x) => Date.parse(`${ds}T${x}:00`) - Date.now() >= 60 * 60e3);
    if (!taken.has(ds) && t) { date = ds; time = t; }
  }
  if (!date) throw new Error('every day in the next 30 days already has a dance post');
  const song = chooseSong(items);
  if (!song) throw new Error('the dance song list (dance-songs-trend.json) is empty');
  const place = chooseDancePlace(items);
  const songKey = `${song.title}|${song.artist}`;
  const lookId = c.forceLook || c.activeLook || 'original';
  // Part of the song and finish differ from earlier dances (user, 2026-12-06); kept in the registry for the next one.
  const variant = danceVariant(song, items);
  const item = { date, period: 'dance', time, kind: 'video', activity: `${song.title} · ${song.artist}`, song: songKey, place, section: variant.section, ending: variant.ending, talk: false, status: 'making', createdAt: new Date().toISOString() };
  try {
    const job = createVideo(id, { idea: danceIdea(song, place, items.filter((x) => x.period === 'dance').length, time, variant), outfit: pickOutfit(id, { activity: `dance: ${song.title}`, dance: date }), hair: pickHair(id), clips: 1, style: 'action', voices: ['silent'], approval: false, look: lookId });
    writeJson(jobPath(job, 'state.json'), { ...readJson(jobPath(job, 'state.json'), {}), mute: true });
    saveWeb(job, { autoPlan: true, dance: true, danceSong: { title: song.title, artist: song.artist }, daily: { date, period: 'dance', time, activity: `${song.title} · ${song.artist}` }, title: `Dance: ${song.title}` });
    writeJson(jobPath(job, 'daily-caption.json'), danceCaption(c.name, song));
    item.job = job;
  } catch (e) { item.status = 'error'; item.error = e.message; }
  items.push(item);
  writeJson(dailyFile(id), { items: items.slice(-90) });
  if (item.job) item.eta = etaMinutes(item.job);
  return { character: id, made: [item] };
}

// ---------- outfit-change videos (/outfits) ----------
// User, 2026-12-07: "they are changing outfits in one frame. i want something like these.. but the outfits
// will be based on my past videos the ones i used." One fixed room and camera; every few seconds a hard
// cut to another outfit. Outfits come from her posted wearable ads (one colour per product, a frame of that
// ad as the outfit reference). Steps (characters/<id>/images/outfits-<stamp>/set.json, restart-safe):
//   images  -> one still per outfit, same room/spot/framing (Flow images, 0 credits)
//   clips   -> one 10s clip per still (silent, camera fixed, one small pose); Flow credits
//   joining -> 3 seconds of each clip joined with hard cuts -> outfits.mp4 (no music, per the user)
//   done    -> the bot sends the video. Nothing is posted by itself.
const OUTFIT_POSES = [
  'sways gently from side to side and does a small half turn to show the side of the outfit, then faces the camera again',
  'puts one hand on her hip, tilts her head and smiles',
  'tucks her hair behind one ear and gives a small cute wave to the camera',
  'smooths the front of her outfit with both hands, looks down at it, then looks up with a happy smile',
  'does one slow full turn on the spot to show the whole outfit, then smiles',
  'shifts her weight to one leg, clasps her hands in front of her and gives a shy smile',
  'gives a small happy shoulder shrug and a soft laugh',
  'brushes her hair back over her shoulder with one hand and smiles',
];
const OUTFIT_ROOM = 'a bright, cosy bedroom in daylight: plain white wardrobe doors behind her, a small green plant on one side, a soft light-grey rug on a light wooden floor';
function outfitChoices(id, n) {
  const byProduct = new Map();
  for (const j of fs.readdirSync(JOBS)) {
    const w = readJson(jobPath(j, 'web.json'), null);
    if (!w?.wearable || !w.tiktok || (w.creator?.id && w.creator.id !== id)) continue;
    const outfit = String(readJson(jobPath(j, 'prompts.json'), {})?.character?.outfit || '').trim();
    // The product photo is the outfit reference (test 2026-12-07: a frame of the old ad made Flow copy
    // its beach instead of the room); the ad frame is only a fallback.
    const idir = jobPath(j, 'input'), fdir = jobPath(j, 'frames');
    const prod = fs.existsSync(idir) ? fs.readdirSync(idir).find((f) => /^product\.(png|jpe?g|webp)$/i.test(f)) : null;
    const ref = prod ? path.join(idir, prod) : fs.existsSync(fdir) ? fs.readdirSync(fdir).filter((f) => /\.(png|jpe?g)$/i.test(f)).map((f) => path.join(fdir, f))[0] : null;
    if (!outfit || !ref) continue;
    const key = w.productKey || j;
    (byProduct.get(key) || byProduct.set(key, []).get(key)).push({ job: j, product: w.title || key, variant: w.variant || '', outfit, ref });
  }
  const used = readJson(path.join(CHARS, id, 'outfit-sets-used.json'), { used: [] }).used;
  const recent = new Set(used.slice(-12));
  const pick = (list) => { const fresh = list.filter((x) => !recent.has(x.job)); const pool = fresh.length ? fresh : list; return pool[Math.floor(Math.random() * pool.length)]; };
  const out = [...byProduct.values()].map(pick).sort(() => Math.random() - 0.5).slice(0, n);
  writeJson(path.join(CHARS, id, 'outfit-sets-used.json'), { used: [...used, ...out.map((x) => x.job)].slice(-60) });
  return out;
}
function startOutfits(idIn, nIn = 6) {
  const id = dailyCharacter(idIn);
  const c = readJson(path.join(CHARS, id, 'character.json'), {});
  if (c.setup?.status !== 'done') throw new Error('wait until the character setup is done');
  const n = Math.max(3, Math.min(8, Number(nIn) || 6));
  const outfits = outfitChoices(id, n);
  if (outfits.length < 3) throw new Error('fewer than 3 posted outfit ads were found to take outfits from');
  const lookId = c.forceLook || c.activeLook || 'original';
  const photo = lookPhoto(id, lookId);
  if (!photo) throw new Error('the photo of her look is missing');
  const hair = pickHair(id);
  const stamp = new Date().toISOString().replace(/\D/g, '').slice(0, 12);
  const slug = `outfits-${stamp}`;
  const scene = `Full-body photo from head to toe: she stands in the middle of ${OUTFIT_ROOM}. The camera is fixed straight on at chest height about three metres away, her whole body in frame with a little space above her head and below her feet. She stands relaxed facing the camera with a small natural smile, arms relaxed. Simple flat shoes that match the outfit. Hair: ${hair} (same hair colour and length as her photo). ${whoLine(id)}`;
  const set = { id, slug, state: 'images', createdAt: new Date().toISOString(), hair, look: lookId, photo, outfits, prompts: outfits.map(() => scene),
    // Modest (her rule; test 2026-12-07: the maroon halter dress came out with bare shoulders): a plain
    // white t-shirt under anything sleeveless, strappy, halter or tube, as in her ads.
    outfitTexts: outfits.map((o) => `${o.outfit}${/sleeveless|strap|halter|tube|off-shoulder|strapless|spaghetti|cami/i.test(o.outfit) ? ', worn over a plain white short-sleeve t-shirt so her shoulders and chest are covered' : ''}, exactly the garment in the outfit reference image (same colour, pattern and cut)`), refsPer: outfits.map((o) => o.ref), parts: [] };
  const dir = path.join(CHARS, id, 'images', slug);
  fs.mkdirSync(dir, { recursive: true });
  writeJson(path.join(dir, 'set.json'), set);
  outfitImages(id, { slug, photo, look: lookId, prompts: set.prompts, outfits: set.outfitTexts, refsPer: set.refsPer, title: `Outfit change (${outfits.length} looks)` });
  outfitStarted.add(slug);
  return { character: id, slug, outfits: outfits.map((o) => ({ product: o.product, variant: o.variant })) };
}
const outfitStarted = new Set();
function outfitTick() {
  if (!fs.existsSync(CHARS)) return;
  for (const id of fs.readdirSync(CHARS)) {
    const imgs = path.join(CHARS, id, 'images');
    if (!fs.existsSync(imgs)) continue;
    for (const slug of fs.readdirSync(imgs).filter((x) => /^outfits-\d+$/.test(x))) {
      const dir = path.join(imgs, slug), file = path.join(dir, 'set.json');
      const set = readJson(file, null);
      if (!set || ['done', 'error', 'cancelled'].includes(set.state)) continue;
      const save = (p) => writeJson(file, { ...readJson(file, {}), ...p, at: new Date().toISOString() });
      try {
        if (set.state === 'images') {
          const st = readJson(path.join(dir, 'status.json'), {});
          // Lost from the in-memory image queue by a studio restart: put back in line once.
          if (['queued', 'making', 'writing'].includes(st.state) && !outfitStarted.has(slug)) {
            outfitStarted.add(slug);
            outfitImages(id, { slug, photo: set.photo, look: set.look, prompts: set.prompts, outfits: set.outfitTexts, refsPer: set.refsPer, title: st.title || 'Outfit change' });
            continue;
          }
          if (st.state === 'error') { save({ state: 'error', error: `the outfit images were not made: ${st.error || 'see the character log'}` }); continue; }
          if (st.state !== 'done') continue;
          const items = readJson(path.join(dir, 'images.json'), { items: [] }).items;
          // Image k is img-<stamp>-<k+1>; the newest run of each number wins.
          const parts = [];
          set.outfits.forEach((o, k) => {
            const it = [...items].reverse().find((x) => new RegExp(`-${k + 1}\\.(jpg|png|webp)$`).test(x.file));
            if (it && fs.existsSync(path.join(dir, it.file))) parts.push({ k, file: path.join(dir, it.file), ...o });
          });
          if (parts.length < 3) { save({ state: 'error', error: `only ${parts.length} outfit image(s) were made; at least 3 are needed` }); continue; }
          const made = [];
          parts.forEach((pt, i) => {
            const pose = OUTFIT_POSES[(i + Math.floor(Math.random() * OUTFIT_POSES.length)) % OUTFIT_POSES.length];
            const idea = `Outfit showcase, part ${i + 1} of ${parts.length} of an outfit-change video (hard cuts between outfits, the same room and camera in every part). The start image is the first frame: she stands on the same spot in ${OUTFIT_ROOM}, full body from head to toe. Her outfit: ${pt.outfit}, exactly as in the start image. The camera is fixed on a tripod: no zoom, no pan, no tilt, no camera movement at all, the framing never changes. She stays on the same spot the whole time and ${pose}. Calm, natural, cute; no words, no talking.`;
            const job = createVideo(id, { idea, hair: set.hair, clips: 1, style: 'action', voices: ['silent'], approval: false, look: set.look, startFile: pt.file, startPrompt: set.prompts[pt.k] });
            writeJson(jobPath(job, 'state.json'), { ...readJson(jobPath(job, 'state.json'), {}), mute: true });
            saveWeb(job, { autoPlan: true, outfitSet: { id, slug, part: i + 1, of: parts.length }, title: `Outfit ${i + 1}/${parts.length}: ${pt.product}${pt.variant ? ` (${pt.variant})` : ''}`.slice(0, 60) });
            made.push({ job, k: pt.k, product: pt.product, variant: pt.variant });
          });
          save({ state: 'clips', parts: made });
          continue;
        }
        if (set.state === 'clips') {
          const ws = set.parts.map((pt) => ({ pt, w: readJson(jobPath(pt.job, 'web.json'), {}) }));
          const bad = ws.find((x) => x.w.status === 'error' || x.w.status === 'failed');
          if (bad && !set.partError) save({ partError: `${bad.pt.job}: ${bad.w.message || 'stopped'}` });
          if (!ws.every((x) => (x.w.stage === 'done' || x.w.status === 'done'))) continue;
          save({ state: 'joining', partError: '' });
          const finals = set.parts.map((pt) => { const d = jobPath(pt.job, 'final'); const f = fs.existsSync(d) && fs.readdirSync(d).find((x) => /\.mp4$/i.test(x)); return f ? path.join(d, f) : readJson(jobPath(pt.job, 'state.json'), {}).clips?.[1]?.file; }).filter((f) => f && fs.existsSync(f));
          if (finals.length < 3) { save({ state: 'error', error: 'fewer than 3 outfit clips were found to join' }); continue; }
          const per = Number(readJson(path.join(ROOT, 'config.json'), {}).outfits?.seconds || 3);
          const out = path.join(dir, 'outfits.mp4');
          const filt = finals.map((_, i) => `[${i}:v]trim=start=0.6:duration=${per},setpts=PTS-STARTPTS,scale=1080:1920:force_original_aspect_ratio=decrease,pad=1080:1920:(ow-iw)/2:(oh-ih)/2,fps=30,setsar=1[v${i}]`).join(';')
            + ';' + finals.map((_, i) => `[v${i}]`).join('') + `concat=n=${finals.length}:v=1:a=0[v]`;
          execFileSync('ffmpeg', ['-v', 'error', '-y', ...finals.flatMap((f) => ['-i', f]), '-f', 'lavfi', '-t', String(per * finals.length), '-i', 'anullsrc=r=44100:cl=stereo', '-filter_complex', filt, '-map', '[v]', '-map', `${finals.length}:a`, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '20', '-c:a', 'aac', '-shortest', out]);
          save({ state: 'done', final: out, seconds: per * finals.length });
        }
      } catch (e) { save({ state: 'error', error: String(e.message || e).split('\n')[0].slice(0, 300) }); }
    }
  }
}
setInterval(() => { try { outfitTick(); } catch (e) { console.log('outfits:', e.message); } }, 30000);
// /exercise (2026-12-05, user: "add a command for exercise video"): one 10s workout video a day on the next
// days without one, like /dance (own days, period "exercise", same 1-hour gap from ads), but no song is
// added at upload and the video keeps only her natural sounds (no background music).
function startExerciseDays(idIn, days = 7) {
  const id = dailyCharacter(idIn);
  const c = readJson(path.join(CHARS, id, 'character.json'), {});
  if (c.setup?.status !== 'done') throw new Error('wait until the character setup is done');
  const items = dailyItems(id);
  const pad = (n) => String(n).padStart(2, '0');
  const taken = new Set(items.filter((x) => x.period === 'exercise' && x.status !== 'error').map((x) => x.date));
  const lookId = c.forceLook || c.activeLook || 'original';
  const start = Math.floor(Math.random() * 3);
  const made = [];
  let note = '';
  for (let n = 0, k = 0; n < days; n++) {
    const times = [...DANCE_BUCKETS[(start + n) % 3]].sort(() => Math.random() - 0.5);
    let date = '', time = '';
    for (; k < 30 && !date; k++) {
      const d = new Date(); d.setDate(d.getDate() + k);
      const ds = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
      const t = times.find((x) => Date.parse(`${ds}T${x}:00`) - Date.now() >= 60 * 60e3);
      if (!taken.has(ds) && t) { date = ds; time = t; }
    }
    if (!date) { note = 'every day in the next 30 days already has an exercise post'; break; }
    taken.add(date);
    const { ex, place } = chooseExercise(items);
    const item = { date, period: 'exercise', time, kind: 'video', activity: ex.name, place, talk: false, status: 'making', createdAt: new Date().toISOString() };
    try {
      const job = createVideo(id, { idea: exerciseIdea(ex, place, time), outfit: pickOutfit(id, { activity: `exercise: ${ex.name}`, exercise: date }), hair: pickHair(id), clips: 1, style: 'action', voices: ['silent'], approval: false, look: lookId });
      saveWeb(job, { autoPlan: true, daily: { date, period: 'exercise', time, activity: ex.name }, title: `Exercise: ${ex.name}`.slice(0, 60) });
      writeJson(jobPath(job, 'daily-caption.json'), exerciseCaption(c.name));
      item.job = job;
    } catch (e) { item.status = 'error'; item.error = e.message; }
    items.push(item); made.push(item);
    if (item.status === 'error') break;
  }
  if (!made.length) throw new Error(note || 'nothing to make');
  writeJson(dailyFile(id), { items: items.slice(-90) });
  for (const x of made) if (x.job) x.eta = etaMinutes(x.job);
  return { character: id, made, ...(note ? { note } : {}) };
}
// /nature (2026-12-06, user: "add a command - creating videos about nature escape or travelling to nature"):
// one 10s nature-escape video a day on the next days without one, same way as /exercise (own days, period
// "nature", no song, no background music).
function startNatureDays(idIn, days = 7) {
  const id = dailyCharacter(idIn);
  const c = readJson(path.join(CHARS, id, 'character.json'), {});
  if (c.setup?.status !== 'done') throw new Error('wait until the character setup is done');
  const items = dailyItems(id);
  const pad = (n) => String(n).padStart(2, '0');
  const taken = new Set(items.filter((x) => x.period === 'nature' && x.status !== 'error').map((x) => x.date));
  const lookId = c.forceLook || c.activeLook || 'original';
  const start = Math.floor(Math.random() * 3);
  const made = [];
  let note = '';
  for (let n = 0, k = 0; n < days; n++) {
    const times = [...DANCE_BUCKETS[(start + n) % 3]].sort(() => Math.random() - 0.5);
    let date = '', time = '';
    for (; k < 30 && !date; k++) {
      const d = new Date(); d.setDate(d.getDate() + k);
      const ds = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
      const t = times.find((x) => Date.parse(`${ds}T${x}:00`) - Date.now() >= 60 * 60e3);
      if (!taken.has(ds) && t) { date = ds; time = t; }
    }
    if (!date) { note = 'every day in the next 30 days already has a nature post'; break; }
    taken.add(date);
    const { ex, place } = chooseNature(items);
    const item = { date, period: 'nature', time, kind: 'video', activity: ex.name, place, talk: false, status: 'making', createdAt: new Date().toISOString() };
    try {
      const job = createVideo(id, { idea: natureIdea(ex, place, time), outfit: pickOutfit(id, { activity: `nature: ${ex.name}`, nature: date }), hair: pickHair(id), clips: 1, style: 'action', voices: ['silent'], approval: false, look: lookId });
      saveWeb(job, { autoPlan: true, daily: { date, period: 'nature', time, activity: ex.name }, title: `Nature: ${ex.name}`.slice(0, 60) });
      writeJson(jobPath(job, 'daily-caption.json'), natureCaption(c.name));
      item.job = job;
    } catch (e) { item.status = 'error'; item.error = e.message; }
    items.push(item); made.push(item);
    if (item.status === 'error') break;
  }
  if (!made.length) throw new Error(note || 'nothing to make');
  writeJson(dailyFile(id), { items: items.slice(-90) });
  for (const x of made) if (x.job) x.eta = etaMinutes(x.job);
  return { character: id, made, ...(note ? { note } : {}) };
}
// /brief (user, 2026-12-04, for TikTok One / brand campaign briefs): the user pastes the brand's
// requirements, optionally with photos (product, reference, mood). The brief becomes the video's
// master prompt and the photos its reference images (clip 1 gets them in Flow). Made without the
// plan stop, but NEVER posted automatically: the user submits it to the brand in TikTok One.
function startBrief(idIn, body = {}) {
  const id = dailyCharacter(idIn);
  const c = readJson(path.join(CHARS, id, 'character.json'), {});
  if (c.setup?.status !== 'done') throw new Error('wait until the character setup is done');
  const brief = String(body.brief || '').trim().slice(0, 7000);
  if (brief.length < 20) throw new Error('send the brief text (the brand requirements) first');
  const secs = [...brief.matchAll(/(\d{1,3})\s*(?:-|to)?\s*(?:\d{1,3}\s*)?(?:s\b|sec|seconds?)/gi)].map((m) => Number(m[1])).filter((n) => n > 0 && n <= 180);
  const clips = Number(body.clips) === 1 || (!body.clips && secs.length && Math.max(...secs) <= 12) ? 1 : 2;
  const talk = /\b(say|says|script|talk|voice.?over|mention|explain|review|testimonial|key message|call to action|CTA)\b/i.test(brief);
  const master = [
    'BRAND BRIEF (TikTok One campaign; the user pasted it word for word). Follow every requirement in it: key messages, must-say lines (word for word), product shots, do\'s and don\'ts, tone, length, setting.',
    'Where the brief and the defaults differ, the brief wins, except Flow\'s safety rules and the modest-outfit rule. If a requirement cannot be filmed, keep closest to it.',
    'caption.json: follow the brief\'s caption rules: its required hashtags, @mentions and disclosure (for example #ad or "Paid partnership"), and nothing it forbids.',
    '',
    brief,
  ].join('\n');
  const job = createVideo(id, { idea: brief.split('\n').find((l) => l.trim())?.slice(0, 200) || 'Brand brief', master, clips, style: talk ? 'talk' : 'action', voices: talk ? undefined : ['model'], approval: false, look: c.forceLook || c.activeLook || 'original' });
  const refs = [];
  for (const [k, img] of (Array.isArray(body.photos) ? body.photos : []).slice(0, 4).entries()) {
    try { const f = saveDataUrl(img, jobPath(job, 'input', `ref${k + 1}`)); refs.push({ file: path.basename(f), label: 'a photo from the brand brief (product or reference: use it for the real look and details)' }); } catch {}
  }
  if (refs.length) writeJson(jobPath(job, 'state.json'), { ...readJson(jobPath(job, 'state.json'), {}), refs });
  saveWeb(job, { autoPlan: true, brief: true, title: `Brief: ${brief.split('\n')[0]}`.slice(0, 60), ...(refs.length ? { refs } : {}) });
  logLine(job, `Brand brief video: ${clips * 10}s, ${talk ? 'talking' : 'action'}, ${refs.length} photo(s); not posted automatically`);
  return { job, clips, talk, photos: refs.length, eta: etaMinutes(job) };
}
// The middle of a sandwich (user, 2026-12-06: "in their middle - any of the daily/dance/exercise"): one
// daily, dance or exercise post (random kind), tagged with the sandwich id so dailyWhen posts it
// between the two ads.
function startSandwichMiddle(idIn, sw) {
  if (!sw) throw new Error('sandwich id missing');
  // Random kind (user, 2026-12-07: "any of the daily, exercise, dance or nature escapes"), at the sandwich's reserved middle time.
  const mid = swRes()[sw]?.slots?.[1];
  let r = null, kind = '', err = null;
  for (const k of ['daily', 'dance', 'exercise', 'nature'].sort(() => Math.random() - 0.5)) {
    try {
      r = k === 'daily' ? startDaily(idIn, { days: 1 }) : k === 'dance' ? startDance(idIn, mid ? [mid.time] : undefined) : k === 'exercise' ? startExerciseDays(idIn, 1) : startNatureDays(idIn, 1);
      if (r.made?.[0] && r.made[0].status !== 'error') { kind = k; break; }
    } catch (e) { err = e; }
  }
  if (!kind) throw err || new Error('could not make the middle post');
  const item = r.made[0];
  const items = dailyItems(r.character);
  const x = items.find((y) => (item.job && y.job === item.job) || (item.slug && y.slug === item.slug));
  if (x) { x.sandwich = sw; if (mid) { x.date = mid.date; x.time = mid.time; x.exact = true; } writeJson(dailyFile(r.character), { items }); }
  if (item.job) { saveWeb(item.job, { sandwichMiddle: sw, ...(mid ? { daily: { ...(webState(item.job)?.daily || {}), date: mid.date, time: mid.time } } : {}) }); }
  if (mid) { item.date = mid.date; item.time = mid.time; }
  return { character: r.character, kind, item: { ...item, sandwich: sw } };
}
// Cancel on a finished daily / dance / exercise video (user, 2026-12-06: buttons only where needed, and
// Cancel must really stop it): the item is not posted. Already on TikTok: the user deletes it there.
function cancelDaily(job) {
  for (const id of fs.existsSync(CHARS) ? fs.readdirSync(CHARS) : []) {
    if (!fs.existsSync(dailyFile(id))) continue;
    const items = dailyItems(id);
    const it = items.find((x) => x.job === job);
    if (!it) continue;
    const t = webState(job)?.tiktok;
    const posted = it.status === 'scheduling' || ['queued', 'filling', 'scheduled', 'checking'].includes(t?.status);
    if (!posted) { it.status = 'cancelled'; it.error = 'cancelled by the user'; writeJson(dailyFile(id), { items }); logLine(job, 'Daily post cancelled by the user: not posted'); }
    return { ok: true, daily: true, cancelled: !posted, when: posted ? `${(it.postAt || t || {}).date || ''} ${(it.postAt || t || {}).time || ''}`.trim() : '' };
  }
  return { ok: true, daily: false };
}
// The post time: the slot time, or (made late) the next 5 minutes at least 30 minutes away; moved
// 30 minutes later while another TikTok post is within 30 minutes of it.
function dailyWhen(item) {
  const STEP = 5 * 60e3, pad = (n) => String(n).padStart(2, '0');
  let when = Date.parse(`${item.date}T${item.time}:00`);
  // The middle post of a sandwich (user, 2026-12-06): posted after the sandwich's first ad is on TikTok,
  // gapMs() later; null = that ad is not scheduled yet, so it waits.
  if (item.sandwich && !item.exact) {
    const ads = [];
    for (const j of fs.readdirSync(JOBS)) if (webState(j)?.sandwich?.id === item.sandwich) for (const t of [webState(j)?.tiktok, readJson(jobPath(j, 'state.json'), {}).tiktok]) if (t?.date && t?.time && (t.scheduled || ['queued', 'filling', 'scheduled', 'checking'].includes(t.status))) ads.push(Date.parse(`${t.date}T${t.time}:00`));
    if (!ads.length) return null;
    when = Math.min(...ads) + gapMs();
  }
  // Made (or resumed) after its day: the same time on the next day that has no daily post yet,
  // so a day never gets two (user, 2026-12-05: one daily post a day).
  // Exercise posts (2026-12-05, user: "add a command for exercise video") keep their own days like dances.
  // Nature posts (2026-12-06, user: "add a command - creating videos about nature escape...") keep their own days too.
  if (!item.sandwich && item.period && !['dance', 'exercise', 'nature'].includes(item.period) && Date.now() - when > 2 * 3600e3) {
    const days = new Set();
    for (const id of fs.existsSync(CHARS) ? fs.readdirSync(CHARS) : []) for (const x of dailyItems(id)) if (x !== item && !['dance', 'exercise', 'nature'].includes(x.period) && x.status !== 'error' && !(x.job && x.job === item.job) && !(x.slug && x.slug === item.slug)) days.add(x.date);
    const t = new Date(); t.setDate(t.getDate() + 1);
    for (let k = 0; k < 60 && days.has(`${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())}`); k++) t.setDate(t.getDate() + 1);
    when = Date.parse(`${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())}T${item.time}:00`);
  }
  if (!(when - Date.now() >= 25 * 60e3)) when = Math.ceil((Date.now() + 30 * 60e3) / STEP) * STEP;
  // item.exact: the user picked this time (2026-12-06 test photo post "1 hr after 12pm"); no gap moves.
  if (item.exact && when === Date.parse(`${item.date}T${item.time}:00`)) return { date: item.date, time: item.time };
  const busy = []; // product ads, photo sets and other daily posts already on TikTok: { t, ad }
  for (const j of fs.readdirSync(JOBS)) if (j !== item.job) { const ad = !webState(j)?.daily && webState(j)?.kind !== 'creator'; for (const t of [webState(j)?.tiktok, readJson(jobPath(j, 'state.json'), {}).tiktok]) if (t?.date && t?.time && (t.scheduled || ['queued', 'filling', 'scheduled', 'checking'].includes(t.status))) busy.push({ t: Date.parse(`${t.date}T${t.time}:00`), ad }); }
  for (const id of fs.existsSync(CHARS) ? fs.readdirSync(CHARS) : []) { const d = path.join(CHARS, id, 'images'); for (const s of fs.existsSync(d) ? fs.readdirSync(d) : []) { if (s === item.slug) continue; const t = readJson(path.join(d, s, 'status.json'), {}).tiktok; if (t?.date && t?.time && ['filling', 'filled', 'scheduled', 'checking'].includes(t.status)) busy.push({ t: Date.parse(`${t.date}T${t.time}:00`), ad: false }); } }
  for (const x of reservedTimes(item.sandwich || '')) busy.push({ t: x, ad: true });
  // A character post may go 1 hour BEFORE a product ad, but stays gapMs() after one and from other
  // character posts (user, 2026-12-06: "daily, dance & exercise can be schedule 1 hr before the product ad").
  const clash = (b) => (b.ad && when < b.t ? b.t - when < 3600e3 : Math.abs(b.t - when) < gapMs());
  const tcfg = readJson(path.join(ROOT, 'config.json'), {}).tiktok || {};
  const [qFrom, qTo] = Array.isArray(tcfg.quietHours) ? tcfg.quietHours : [0, 7];
  const quiet = () => { const h = new Date(when).getHours(); if (qFrom < qTo && h >= qFrom && h < qTo) { const q = new Date(when); q.setHours(qTo, 0, 0, 0); when = q.getTime(); } };
  quiet();
  for (let k = 0; k < 96 && busy.some(clash); k++) { when += 30 * 60e3; quiet(); }
  const d = new Date(when);
  return { date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, time: `${pad(d.getHours())}:${pad(d.getMinutes())}` };
}
function dailyTick() {
  for (const id of fs.existsSync(CHARS) ? fs.readdirSync(CHARS) : []) {
    if (!fs.existsSync(dailyFile(id))) continue;
    const items = dailyItems(id);
    let changed = false;
    for (const it of items) {
      // A failed video the user resumed (Resume / Continue) is followed again and posted at its day
      // (user, 2026-12-05: "adjust their schedule time when i started to continue them").
      if (it.status === 'error' && it.job && !['error', 'failed'].includes(webState(it.job)?.status)) { it.status = 'making'; it.error = ''; changed = true; }
      if (it.status !== 'making' && it.status !== 'waiting-tiktok') continue;
      // Pause (user, 2026-12-05: "pause first the daily"): config daily.paused holds daily posts (not dances)
      // back from TikTok; they keep being made and are posted once it is false again.
      if (it.period !== 'dance' && readJson(path.join(ROOT, 'config.json'), {}).daily?.paused) continue;
      if (it.job) {
        const w = webState(it.job) || {};
        if (w.status === 'error' || w.status === 'failed') { it.status = 'error'; it.error = w.message || 'the video failed (see its log)'; changed = true; continue; }
        if (!(w.stage === 'done' && w.status === 'done')) continue;
        // A clip that failed the AI check is never posted by itself (2026-12-05: v30 got v28's sweeping
        // clip by mistake; the check said "fails" and it was scheduled anyway). The user decides.
        // Only the serious failures hold it (most clips "fail" on a strict face or hair score): a TikTok or
        // app logo / someone's handle in the frame, or a clip of another scene (the wrong video).
        const SERIOUS = /tiktok logo|^\s*watermark\s*:|^\s*wrong scene|wrong video|another job/i;
        // "no watermark, logo...", "not a wrong video fetched" do not count (2026-12-06: the remade v30 was
        // held by its own all-clear sentence).
        const NEGATED = /\b(no|not|without|never|nor)\b[^.;]{0,80}/gi;
        const qaBad = fs.existsSync(jobPath(it.job, 'qa')) ? fs.readdirSync(jobPath(it.job, 'qa')).filter((f) => /^clip\d+\.json$/.test(f)).flatMap((f) => { const q = readJson(jobPath(it.job, 'qa', f), {}); return q.ok === false ? (q.issues || []).map(String).filter((x) => SERIOUS.test(x.replace(NEGATED, ''))) : []; }) : [];
        if (qaBad.length) { it.status = 'held'; it.error = `not posted: ${qaBad[0].slice(0, 160)}`; logLine(it.job, `Daily post held back (${qaBad.length} serious issue(s) in the clip check): ${qaBad[0]}`); changed = true; continue; }
        const cap = readJson(jobPath(it.job, 'daily-caption.json'), null);
        // The video's own caption (written for this clip) wins; the activity caption is the fallback.
        if (cap && !readJson(jobPath(it.job, 'caption.json'), {}).caption) writeJson(jobPath(it.job, 'caption.json'), { ...readJson(jobPath(it.job, 'caption.json'), {}), caption: cap.caption, hashtags: cap.hashtags, daily: true });
        const when = dailyWhen(it);
        if (!when) continue; // a sandwich middle: waits for its first ad
        // TikTok schedules at most 10 days ahead (2026-12-06: v34 for Dec 16 failed): a finished video
        // further out waits here and is queued once its time is within 9.5 days.
        if (Date.parse(`${when.date}T${when.time}:00`) - Date.now() > 9.5 * 86400e3) continue;
        try { enqueueTikTok(it.job, { ...when, product: '', submit: true }); it.status = 'scheduling'; it.postAt = when; logLine(it.job, `Daily post: queued for TikTok at ${when.date} ${when.time}`); }
        catch (e) { it.status = 'waiting-tiktok'; it.error = e.message; }
        changed = true;
        return writeJson(dailyFile(id), { items }); // one TikTok form at a time
      }
      if (it.slug) {
        const st = readJson(path.join(CHARS, id, 'images', it.slug, 'status.json'), {});
        if (st.state === 'error') { it.status = 'error'; it.error = st.error || 'the photos failed'; changed = true; continue; }
        if (st.state !== 'done') continue;
        const when = dailyWhen(it);
        if (!when || Date.parse(`${when.date}T${when.time}:00`) - Date.now() > 9.5 * 86400e3) continue;
        photosToTikTok({ character: id, slug: it.slug, ...when })
          .then(() => { const all = dailyItems(id); const x = all.find((y) => y.slug === it.slug); if (x) { x.status = 'scheduling'; x.postAt = when; x.error = ''; writeJson(dailyFile(id), { items: all }); } })
          .catch((e) => { const all = dailyItems(id); const x = all.find((y) => y.slug === it.slug); if (x) { x.status = 'waiting-tiktok'; x.error = e.message; writeJson(dailyFile(id), { items: all }); } });
        it.status = 'waiting-tiktok';
        writeJson(dailyFile(id), { items });
        return;
      }
    }
    if (changed) writeJson(dailyFile(id), { items });
  }
}
setInterval(() => { try { dailyTick(); } catch (e) { console.log('daily:', e.message); } }, 60000);
// Free re-fetch (user, 2026-12-08: "fix the new prod ad red not made"; the sandwich middle v51 too): a clip
// Flow made but the studio could not download (ENOENT while other jobs shared Chrome) is fetched again by
// itself once no other clip is being made. Fetching spends no credits; up to 3 tries per job.
function refetchTick() {
  const jobs = fs.readdirSync(JOBS);
  if (jobs.some((j) => { const w = webState(j) || {}; return w.status === 'running' && /^clip\d|^redo/.test(w.stage || ''); })) return;
  for (const j of jobs) {
    const w = webState(j) || {};
    if (!['error', 'failed'].includes(w.status) || (w.autoRefetch || 0) >= 3) continue;
    let tail = ''; try { tail = fs.readFileSync(jobPath(j, 'web-log.txt'), 'utf8').slice(-6000); } catch { continue; }
    const last = tail.lastIndexOf('ERROR:');
    if (last < 0 || !/generated (in Flow )?but could not be fetched|made in Flow but not fetched/.test(tail.slice(last))) continue;
    saveWeb(j, { autoRefetch: (w.autoRefetch || 0) + 1 });
    logLine(j, `clip was made in Flow but not downloaded: fetching it again by itself (try ${(w.autoRefetch || 0) + 1} of 3, no credits)`);
    try { act(j, 'resume', {}); } catch (e) { console.log('refetch:', e.message); }
    return; // one at a time
  }
}
setInterval(() => { try { refetchTick(); } catch (e) { console.log('refetch:', e.message); } }, 90000);
// Status for the studio and the bot: the TikTok state of each daily post.
function dailyStatus(idIn) {
  const id = dailyCharacter(idIn);
  return { character: id, items: dailyItems(id).slice(-12).map((it) => {
    const t = it.job ? webState(it.job)?.tiktok : readJson(path.join(CHARS, id, 'images', it.slug || '_', 'status.json'), {}).tiktok;
    return { ...it, tiktok: t ? { status: t.status, date: t.date, time: t.time, summary: t.summary || t.error || '' } : null };
  }) };
}

function queueSlot() {
  const at = (t) => (t?.date && t?.time ? Date.parse(`${t.date}T${t.time}:00`) : NaN);
  let last = 0;
  for (const j of fs.readdirSync(JOBS)) {
    const w = webState(j) || {}, st = readJson(jobPath(j, 'state.json'), {});
    if (w.daily) continue; // daily-life posts keep their own times (morning, afternoon, evening)
    for (const t of [w.tiktok, st.tiktok]) {
      const live = t && (t.scheduled || ['queued', 'filling', 'scheduled', 'checking'].includes(t.status)) && !t.manual; // a form left filled but never scheduled does not hold the queue
      if (live) { const x = at(t); if (x > last) last = x; }
    }
  }
  for (const id of fs.existsSync(CHARS) ? fs.readdirSync(CHARS) : []) {
    const dir = path.join(CHARS, id, 'images');
    for (const slug of fs.existsSync(dir) ? fs.readdirSync(dir).filter((x) => /^(sandwich|prod)-/.test(x)) : []) {
      const t = readJson(path.join(dir, slug, 'status.json'), {}).tiktok;
      if (t && ['filling', 'filled', 'scheduled', 'checking'].includes(t.status)) { const x = at(t); if (x > last) last = x; }
    }
  }
  const STEP = 5 * 60e3;
  // Posts 3 hours apart (user, 2026-12-03: each post gets its own first hours of views before the
  // next one), config tiktok.gapHours. No post between midnight and 7 AM (tiktok.quietHours [from, to]):
  // a slot there moves to 7 AM.
  const cfg = readJson(path.join(ROOT, 'config.json'), {}).tiktok || {};
  const gap = (Number(cfg.gapHours) || 3) * 3600e3;
  const [qFrom, qTo] = Array.isArray(cfg.quietHours) ? cfg.quietHours : [0, 7];
  let when = Math.ceil(Math.max(Date.now() + 30 * 60e3, last ? last + gap : 0) / STEP) * STEP;
  const h = new Date(when).getHours();
  if (qFrom < qTo && h >= qFrom && h < qTo) { const q = new Date(when); q.setHours(qTo, 0, 0, 0); when = q.getTime(); }
  // Never on top of a daily-life post (user, 2026-12-04: "make sure it doesn't conflict with the
  // product ads"): an ad slot within gapMs() of a planned or scheduled daily post moves later.
  const daily = dailyTimes();
  // An ad may come 1 hour after a character post, and stays gapMs() before one (user, 2026-12-06).
  for (let k = 0; k < 200 && daily.some((t) => (t < when ? when - t < 3600e3 : t - when < gapMs())); k++) {
    when += STEP;
    const hh = new Date(when).getHours();
    if (qFrom < qTo && hh >= qFrom && hh < qTo) { const q = new Date(when); q.setHours(qTo, 0, 0, 0); when = q.getTime(); }
  }
  const d = new Date(when), pad = (n) => String(n).padStart(2, '0');
  return { date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, time: `${pad(d.getHours())}:${pad(d.getMinutes())}` };
}
function nextSlot() { return queueSlot(); }
function oldNextSlot() {
  const cfg = readJson(path.join(ROOT, 'config.json'), {});
  const pad = (n) => String(n).padStart(2, '0');
  const fmt = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const t = new Date(); t.setDate(t.getDate() + 1);
  let best = fmt(t);
  for (const j of allJobs()) {
    const d = j.tiktok?.date;
    if (d && (j.tiktok.scheduled || ['filled', 'queued', 'filling', 'scheduled'].includes(j.tiktok.status)) && d >= best) { const x = new Date(d + 'T12:00:00'); x.setDate(x.getDate() + 1); best = fmt(x); }
  }
  // A/B test of posting times (user, 2026-11-29: viewers are most active 6-7 AM): alternate the
  // test times by day, so a week of posts covers both; set tiktok.testTimes to [] to stop.
  const test = Array.isArray(cfg.tiktok?.testTimes) ? cfg.tiktok.testTimes : [];
  const time = test.length ? test[Math.floor(new Date(best + 'T12:00:00').getTime() / 86400000) % test.length] : (cfg.tiktok?.defaultTime || '18:00');
  return { date: best, time };
}

// ---------- new ad ----------
function saveDataUrl(dataUrl, dest) {
  const m = /^data:image\/(png|jpe?g|webp);base64,(.+)$/i.exec(dataUrl || '');
  if (!m) throw new Error('send a PNG, JPG or WEBP image');
  const ext = m[1].toLowerCase().replace('jpeg', 'jpg');
  const file = `${dest}.${ext}`;
  fs.writeFileSync(file, Buffer.from(m[2], 'base64'));
  return file;
}

// A still of the place in a character video (its picked start image, else a frame of clip 1),
// cached as jobs/<job>/final/place.jpg; used as the place reference of a UGC ad.
function placeFrame(job) {
  if (!/^[a-z0-9-]+$/.test(job)) return null;
  const out = jobPath(job, 'final', 'place.jpg');
  if (fs.existsSync(out)) return out;
  const st = readJson(jobPath(job, 'state.json'), null);
  if (!st) return null;
  const start = findIn(jobPath(job, 'input'), /^start\./)[0];
  const clip = st.clips?.[1]?.file;
  fs.mkdirSync(path.dirname(out), { recursive: true });
  try {
    if (start) execFileSync('ffmpeg', ['-y', '-v', 'error', '-i', jobPath(job, 'input', start), '-frames:v', '1', '-q:v', '2', out]);
    else if (clip && fs.existsSync(clip)) execFileSync('ffmpeg', ['-y', '-v', 'error', '-ss', '1.2', '-i', clip, '-frames:v', '1', '-q:v', '2', out]);
    else return null;
  } catch { return null; }
  return fs.existsSync(out) ? out : null;
}
function createAd(body) {
  // Another ad of a product made before (user, 2026-11-26: no duplicate products): same product
  // key, photo and Flow project; the ad gets the next number.
  const src = body.productFrom ? jobSummary(body.productFrom) : null;
  if (body.productFrom && !src) throw new Error('that product was not found');
  const name = String(body.productName || '').trim() || src?.title || '';
  if (!name) throw new Error('type the product name');
  const key = src?.productKey || slug(body.productKey || name);
  if (!key) throw new Error('product name needs letters or numbers');
  const reg = readJson(path.join(ROOT, 'products.json'), {});
  const pastAds = Object.keys(reg[key]?.ads || {});
  // The colour in the job name (user, 2026-12-02), e.g. doncher12-infinity-dress-tube-peach.
  const cs = String(body.variant || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24);
  const stem = cs ? `${key.slice(0, 48).replace(/-$/, '')}-${cs}` : key;
  let job = stem;
  for (let i = 2; fs.existsSync(jobPath(job)); i++) job = `${stem}-${i}`;
  const tmp = path.join(ROOT, 'web', 'tmp', job);
  fs.mkdirSync(tmp, { recursive: true });
  let product;
  const srcProduct = src && findIn(jobPath(body.productFrom, 'input'), /^product\./)[0];
  if (src && !body.productImage && !srcProduct) throw new Error('the photo of that product is missing; drop it again');
  if (src && !body.productImage) product = jobPath(body.productFrom, 'input', srcProduct);
  else try { product = saveDataUrl(body.productImage, path.join(tmp, 'product')); } catch (e) { fs.rmSync(tmp, { recursive: true, force: true }); throw e; }
  let character, creator = null;
  // A saved character from the Characters page (user, 2026-11-26): its look photo is the creator,
  // and its profile (face, outfit, voice) goes to the ad planner.
  if (body.characterId) {
    const c = readJson(path.join(CHARS, body.characterId, 'character.json'), null);
    if (!c) throw new Error('character not found');
    // forceLook (user, 2026-12-02: "always use the Chubby look"): every ad of this character uses it.
    const lookId = c.forceLook || body.look || c.activeLook || 'original';
    const lk = lookId === 'original' ? null : (c.looks || []).find((l) => l.id === lookId);
    if (lookId !== 'original' && !lk) throw new Error('that look was not found');
    const prof = { ...(c.profile || {}), ...(lk?.profile || {}) };
    if (!prof.look) throw new Error('wait until this character and look are described');
    character = lookPhoto(body.characterId, lookId);
    if (!character) throw new Error('the photo of this look is missing');
    const home = /(?:^|\n)\s*home:\s*([^\n]+)/i.exec(c.notes || '')?.[1]?.trim() || '';
    creator = { id: body.characterId, name: c.name, home, look: lookId, lookName: lk?.name || 'Original', gender: c.gender || prof.gender || '', language: c.language || '', persona: c.persona || '',
      profile: { look: prof.look, outfit: prof.outfit || '', voice: prof.voice || c.profile?.voice || '', flowVoice: prof.flowVoice || c.profile?.flowVoice || '' } };
  } else if (body.characterImage) character = saveDataUrl(body.characterImage, path.join(tmp, 'character'));
  else {
    const from = body.characterFrom || characters()[0]?.job;
    const f = from && findIn(jobPath(from, 'input'), /^character\./)[0];
    if (!f) throw new Error('send a character image (no earlier character to reuse)');
    character = jobPath(from, 'input', f);
  }
  return { job, key, name, product, character, tmp, pastAds, creator };
}

// ---------- http ----------
function send(res, code, body, type = 'application/json') {
  if (res.headersSent || res.writableEnded) return; // a late second reply used to crash the server (2026-11-26)
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(type === 'application/json' ? JSON.stringify(body) : body);
}
function readBody(req, limit = 40 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0; const parts = [];
    req.on('data', (d) => { size += d.length; if (size > limit) { reject(new Error('too large')); req.destroy(); } else parts.push(d); });
    req.on('end', () => { try { resolve(parts.length ? JSON.parse(Buffer.concat(parts).toString('utf8')) : {}); } catch { reject(new Error('bad JSON')); } });
  });
}

function serveFile(req, res, file) {
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) return send(res, 404, { error: 'not found' });
  const type = TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream';
  const size = fs.statSync(file).size;
  const range = /bytes=(\d*)-(\d*)/.exec(req.headers.range || '');
  if (range) { // videos need range requests to play and seek
    const start = range[1] ? Number(range[1]) : 0;
    const end = range[2] ? Number(range[2]) : size - 1;
    res.writeHead(206, { 'Content-Type': type, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Accept-Ranges': 'bytes', 'Content-Length': end - start + 1 });
    return fs.createReadStream(file, { start, end }).pipe(res);
  }
  res.writeHead(200, { 'Content-Type': type, 'Content-Length': size, 'Accept-Ranges': 'bytes' });
  fs.createReadStream(file).pipe(res);
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    const p = decodeURIComponent(url.pathname);
    if (req.method === 'GET' && (p === '/' || p === '/index.html')) return serveFile(req, res, path.join(ROOT, 'web', 'public', 'index.html'));
    if (req.method === 'GET' && p.startsWith('/files/')) {
      const file = path.resolve(JOBS, p.slice('/files/'.length));
      if (!file.startsWith(JOBS + path.sep)) return send(res, 403, { error: 'forbidden' });
      return serveFile(req, res, file);
    }
    if (req.method === 'GET' && p.startsWith('/cfiles/')) {
      const file = path.resolve(CHARS, p.slice('/cfiles/'.length));
      if (!file.startsWith(CHARS + path.sep)) return send(res, 403, { error: 'forbidden' });
      return serveFile(req, res, file);
    }
    if (req.method === 'GET' && p.startsWith('/pfiles/')) {
      const file = path.resolve(PETS, decodeURIComponent(p.slice('/pfiles/'.length)));
      if (!file.startsWith(PETS + path.sep)) return send(res, 403, { error: 'forbidden' });
      return serveFile(req, res, file);
    }
    if (req.method === 'GET' && p === '/api/schedule') return send(res, 200, { rows: scheduleList(), now: Date.now() });
    if (req.method === 'GET' && p === '/api/schedule') return send(res, 200, { rows: scheduleList(), now: Date.now() });
    if (req.method === 'POST' && p === '/api/social/backfill') return send(res, 200, { planned: socialBackfill((await readBody(req)).jobs) });
    if (req.method === 'GET' && p === '/api/pets') return send(res, 200, { pets: allPets(), species: SPECIES });
    if (req.method === 'POST' && p === '/api/pets') return send(res, 200, { id: createPet(await readBody(req)) });
    const pm = /^\/api\/pets\/([a-z0-9-]+)\/(photos|use-photo|update|photo|describe|remove)$/.exec(p);
    if (req.method === 'POST' && pm) {
      const [, id, action] = pm;
      const file = path.join(PETS, id, 'pet.json');
      if (!fs.existsSync(file)) return send(res, 404, { error: 'pet not found' });
      const body = await readBody(req);
      if (action === 'remove') return send(res, 200, { movedTo: removeFolder(PETS, id, 'pets') });
      if (action === 'photos') petPhotos(id, Number(body.count) || 2);
      if (action === 'use-photo') usePetPhoto(id, body.file);
      if (action === 'describe') describePet(id);
      if (action === 'photo') {
        for (const f of findIn(path.join(PETS, id), /^photo\./)) fs.rmSync(path.join(PETS, id, f), { force: true });
        saveDataUrl(body.photo, path.join(PETS, id, 'photo'));
        describePet(id);
      }
      if (action === 'update') {
        const f = petFields(body);
        if ('name' in f && !f.name) delete f.name;
        const cur = readJson(file, {});
        // A new animal, breed, coat or sex makes the old photos and look wrong (user, 2026-11-26):
        // they move to old/<stamp>/ (nothing deleted) and Flow makes 2 new photos (0 credits).
        const changed = ['species', 'breed', 'coat', 'sex'].some((k) => k in f && String(f[k]).toLowerCase() !== String(cur[k] || '').toLowerCase());
        if (changed) {
          const dir = path.join(PETS, id), old = path.join(dir, 'old', new Date().toISOString().replace(/\D/g, '').slice(0, 14));
          fs.mkdirSync(old, { recursive: true });
          for (const n of fs.readdirSync(dir)) if (/^(photo\.|options$|options\.json$|look\.json$)/.test(n)) fs.renameSync(path.join(dir, n), path.join(old, n));
          writeJsonFile(file, { ...cur, ...f, look: '', setup: { status: 'none' }, photos: { state: 'none' } });
          petPhotos(id, 2);
        } else writeJsonFile(file, { ...cur, ...f, ...(typeof body.look === 'string' && body.look.trim() ? { look: body.look.trim().slice(0, 800) } : {}) });
      }
      return send(res, 200, { pet: petSummary(id) });
    }
    if (req.method === 'GET' && p === '/api/master-prompt') return send(res, 200, { template: masterTemplate(), default: MASTER_DEFAULT });
    if (req.method === 'POST' && p === '/api/master-prompt') {
      const t = String((await readBody(req)).template || '').trim();
      if (!t || t === MASTER_DEFAULT) fs.rmSync(MASTER_FILE, { force: true }); else fs.writeFileSync(MASTER_FILE, t.slice(0, 8000));
      return send(res, 200, { template: masterTemplate() });
    }
    if (req.method === 'GET' && p === '/api/characters') return send(res, 200, { characters: creatorChars(), busy: busyJob() });
    if (req.method === 'POST' && p === '/api/characters') return send(res, 200, { id: createCharacter(await readBody(req)) });
    let cm = /^\/api\/characters\/([a-z0-9-]+)\/looks(?:\/(look\d+|original)\/(use|update|describe))?$/.exec(p);
    if (req.method === 'POST' && cm) {
      const [, id, lookId, action] = cm;
      const file = path.join(CHARS, id, 'character.json');
      if (!fs.existsSync(file)) return send(res, 404, { error: 'not found' });
      const body = await readBody(req);
      if (!lookId) return send(res, 200, { look: addLook(id, body) });
      const c = readJson(file, {});
      const lk = (c.looks || []).find((l) => l.id === lookId);
      if (lookId !== 'original' && !lk) return send(res, 404, { error: 'look not found' });
      if (action === 'use') c.activeLook = lookId;
      if (action === 'update') {
        if (lk) { lk.name = String(body.name ?? lk.name).trim().slice(0, 40) || lk.name;
          if (typeof body.look === 'string') lk.profile = { look: body.look.trim().slice(0, 1500), outfit: String(body.outfit ?? lk.profile?.outfit ?? '').trim().slice(0, 1500) }; }
      }
      fs.writeFileSync(file, JSON.stringify(c, null, 2) + '\n');
      if (action === 'describe' && lk) describeLook(id, lookId);
      return send(res, 200, { ok: true });
    }
    // Sandwich photo set to TikTok as one photo post (user, 2026-12-01): fills the form, the user clicks Schedule.
    if (req.method === 'POST' && p === '/api/sandwich-photos/tiktok') return send(res, 200, await photosToTikTok(await readBody(req)));
    // Product photo post made when Flow had no video credits (web/runner.mjs photoFallback). Bot buttons:
    // Approve schedules it as a TikTok photo post (next queue slot); Cancel posts nothing.
    { const pm = /^\/api\/jobs\/([a-z0-9-]+)\/photo-post\/(approve|cancel|make)$/.exec(p);
      if (req.method === 'POST' && pm) {
        const [, job, what] = pm;
        // make: a photo post for this ad by hand (0 credits), e.g. to test or when its video failed.
        if (what === 'make') {
          if (isRunning(job)) return send(res, 200, { ok: false, error: 'this ad is being worked on right now' });
          return send(res, 200, { ok: photoFallback(job, { again: true }) });
        }
        const pf = webState(job)?.photoFallback;
        if (!pf?.slug) return send(res, 404, { error: 'this ad has no photo post' });
        if (what === 'cancel') { saveWeb(job, { photoFallback: { ...pf, state: 'cancelled' }, status: 'error', message: 'Photo post cancelled. Resume makes the video when an account has Flow credits again.' }); logLine(job, 'Photo post cancelled by you'); return send(res, 200, { ok: true }); }
        if (pf.state !== 'ready') return send(res, 200, { ok: false, error: `the photos are not ready (${pf.state})` });
        const r = await photosToTikTok({ character: pf.id, slug: pf.slug });
        saveWeb(job, { photoFallback: { ...pf, state: 'posting', ...r }, message: `Photo post approved: TikTok at ${r.date} ${r.time}` });
        logLine(job, `You approved the photo post: TikTok at ${r.date} ${r.time}`);
        return send(res, 200, r);
      } }
    if (req.method === 'POST' && p === '/api/sandwich-photos/scheduled') return send(res, 200, photosScheduled(await readBody(req)));
    if (req.method === 'GET' && p === '/api/shoot-options') return send(res, 200, { framings: FRAMINGS.map((x) => x[0]), poses: POSES.map((x) => x[0]), scenes: SCENES.map((x) => x[0]), lights: LIGHTS.map((x) => x[0]), hairs: HAIRS.map((x) => x[0]), aspects: ASPECTS });
    cm = /^\/api\/characters\/([a-z0-9-]+)\/(update|setup|ideas|hook|images|shoot|sandwich-photos|scenes|save-image|remove-image|videos|open|remove)$/.exec(p);
    if (req.method === 'POST' && cm) {
      const [, id, action] = cm;
      const file = path.join(CHARS, id, 'character.json');
      if (!fs.existsSync(file)) return send(res, 404, { error: 'not found' });
      const body = await readBody(req);
      if (action === 'remove') {
        if (runningJobs().some((bj) => readJson(jobPath(bj, 'state.json'), {}).character === id)) throw new Error('a video of this character is being made; remove it when that is done');
        return send(res, 200, { movedTo: removeFolder(CHARS, id, 'characters') });
      }
      if (action === 'update') {
        const c = readJson(file, {});
        if (body.profile && typeof body.profile === 'object') c.profile = { ...(c.profile || {}), ...Object.fromEntries(['look', 'outfit', 'voice', 'flowVoice'].filter((k) => typeof body.profile[k] === 'string').map((k) => [k, body.profile[k].slice(0, 1500)])) };
        fs.writeFileSync(file, JSON.stringify({ ...c, ...clean(body) }, null, 2) + '\n');
        return send(res, 200, { ok: true });
      }
      if (action === 'setup') { setupCharacter(id); return send(res, 200, { ok: true }); }
      if (action === 'ideas') { refreshIdeas(id, String(body.note || '').trim().slice(0, 1500)); return send(res, 200, { ok: true }); }
      if (action === 'scenes') return send(res, 200, { slug: ideaScenes(id, Number(body.idea)) });
      if (action === 'images') {
        const c = readJson(file, {});
        const look = c.activeLook || 'original';
        return send(res, 200, { slug: ideaImages(id, Number(body.idea), { note: body.note, look, photo: lookPhoto(id, look) || lookPhoto(id, 'original'), count: body.count, outfit: looseOutfit(body.outfit) }) });
      }
      if (action === 'sandwich-photos') {
        // Sandwich photo set (user, 2026-12-01): 5 photos replace the content video between the two ads.
        const c = readJson(file, {});
        const look = String(c.photoLook || body.look || c.activeLook || 'original'); // photoLook: the look whose face the photo sets use
        // Her face as in the product ads of this sandwich: a QA frame of one of its ads (user, 2026-12-01).
        const swId = String(body.sandwich || '');
        const ads = fs.readdirSync(JOBS).filter((j) => webState(j)?.sandwich?.id === swId).sort((x, y) => (webState(x).sandwich.order || 9) - (webState(y).sandwich.order || 9));
        let faceRef = null;
        for (const j of ads) { const q = findIn(jobPath(j, 'qa'), /-qa1.png$/).map((f) => jobPath(j, 'qa', f)).sort((x, y) => fs.statSync(y).mtimeMs - fs.statSync(x).mtimeMs)[0]; if (q) { faceRef = q; break; } }
        return send(res, 200, sandwichPhotos(id, { swId, look, photo: lookPhoto(id, look) || lookPhoto(id, 'original'), outfit: body.outfit ? looseOutfit(body.outfit) : '', activity: String(body.activity || ''), faceRef: c.photoLook ? 'none' : faceRef }));
      }
      if (action === 'shoot') {
        const c = readJson(file, {});
        const look = c.activeLook || 'original';
        const picks = Object.fromEntries(['framing', 'pose', 'scene', 'sceneText', 'light', 'hair', 'note', 'count', 'aspect'].filter((k) => k in body).map((k) => [k, body[k]]));
        const prompts = shootPrompts({ ...picks, gender: c.gender || c.profile?.gender });
        const aspect = ASPECTS.some((a) => a[0] === body.aspect) ? body.aspect : '9:16';
        return send(res, 200, { slug: photoShoot(id, { prompts, look, photo: lookPhoto(id, look) || lookPhoto(id, 'original'), outfit: looseOutfit(body.outfit), outfits: (Array.isArray(body.outfits) ? body.outfits : []).slice(0, 4).map(looseOutfit), aspect, picks }) });
      }
      if (action === 'hook') return send(res, 200, { hook: await newHook(id, Number(body.idea), body.current) });
      if (action === 'save-image') return send(res, 200, saveImage(id, body));
      if (action === 'remove-image') return send(res, 200, removeImage(id, body));
      if (action === 'open') {
        const { spawn } = await import('node:child_process');
        spawn('explorer.exe', [path.join(CHARS, id)], { detached: true, stdio: 'ignore' }).unref();
        return send(res, 200, { ok: true });
      }
      return send(res, 200, { job: createVideo(id, body) });
    }
    // A character video was posted by hand: { platform: "tiktok"|"instagram", on: true|false }.
    cm = /^\/api\/jobs\/([a-z0-9-]+)\/posted$/.exec(p);
    if (req.method === 'POST' && cm) {
      const sf = jobPath(cm[1], 'state.json');
      const st = readJson(sf, null);
      if (!st) return send(res, 404, { error: 'not found' });
      const body = await readBody(req);
      if (!['tiktok', 'instagram'].includes(body.platform)) throw new Error('platform must be tiktok or instagram');
      st.posted = { ...(st.posted || {}), [body.platform]: body.on ? new Date().toISOString() : null };
      fs.writeFileSync(sf, JSON.stringify(st, null, 2));
      return send(res, 200, { ok: true });
    }
    if (req.method === 'GET' && p === '/api/overview') {
      const cfg = readJson(path.join(ROOT, 'config.json'), {});
      const creatorNeed = everyJob().filter((j) => j.kind === 'creator' && j.status === 'waiting').length;
      return send(res, 200, { jobs: allJobs(), credits: credits(), characters: characters(), creatorNeed, busy: busyJob(), runningAds: runningJobs(), maxAds: maxAds(), tiktokHold: tiktokHold(), nextSlot: nextSlot(),
        browser: { ...(await browserStatus().catch(() => ({ open: false }))), background: cfg.chromeBackground !== false } });
    }
    // The automation Chrome: { show: true|false } brings it on-screen or back off-screen;
    // { background: true|false } sets whether later runs start off-screen (config.chromeBackground).
    if (req.method === 'POST' && p === '/api/daily') { const b = await readBody(req); return send(res, 200, startDaily(String(b.character || ''), { dry: b.dry === true, days: Math.max(1, Math.min(14, Number(b.days) || 7)) })); }
    if (req.method === 'POST' && p === '/api/brief') { const b = await readBody(req); return send(res, 200, startBrief(String(b.character || ''), b)); }
    // /fix from Telegram (user, 2026-12-05): a change request for this app, made by Claude Code (runner.mjs requestFix).
    if (req.method === 'POST' && p === '/api/fix') { const b = await readBody(req); return send(res, 200, requestFix(b.text, b.from, b.convo)); }
    if (req.method === 'GET' && p === '/api/fix') return send(res, 200, { fixes: fixList().slice(-20) });
    if (req.method === 'GET' && p === '/api/ad-styles') {
      const q = new URL(req.url, 'http://x').searchParams;
      const list = q.has('for') ? rankAdStyles(q.get('for'), q.get('wearable') === '1') : AD_STYLES;
      return send(res, 200, { styles: list.map((s) => ({ key: s.key, name: s.name, text: s.text })) });
    }
    if (req.method === 'POST' && p === '/api/outfits') { const b = await readBody(req); return send(res, 200, startOutfits(String(b.character || ''), Number(b.n) || 6)); }
    if (req.method === 'POST' && p === '/api/dance') { const b = await readBody(req); return send(res, 200, startDanceDays(String(b.character || ''), Math.max(1, Math.min(14, Number(b.days) || 7)))); }
    // /exercise (2026-12-05, user: "add a command for exercise video").
    if (req.method === 'POST' && p === '/api/exercise') { const b = await readBody(req); return send(res, 200, startExerciseDays(String(b.character || ''), Math.max(1, Math.min(14, Number(b.days) || 7)))); }
    // /nature (2026-12-06, user: "add a command - creating videos about nature escape or travelling to nature").
    if (req.method === 'POST' && p === '/api/nature') { const b = await readBody(req); return send(res, 200, startNatureDays(String(b.character || ''), Math.max(1, Math.min(14, Number(b.days) || 7)))); }
    if (req.method === 'POST' && p === '/api/sandwich-slots') { const b = await readBody(req); return send(res, 200, { slots: reserveSandwich(String(b.sandwich || '').slice(0, 40)) }); }
    if (req.method === 'POST' && p === '/api/sandwich-middle') { const b = await readBody(req); return send(res, 200, startSandwichMiddle(String(b.character || ''), String(b.sandwich || '').slice(0, 40))); }
    if (req.method === 'POST' && p === '/api/daily/cancel') { const b = await readBody(req); return send(res, 200, cancelDaily(String(b.job || ''))); }
    if (req.method === 'GET' && p === '/api/daily') return send(res, 200, dailyStatus(url.searchParams.get('character') || ''));
    // Sidebar "Social browser": opens the posting profile with TikTok, Instagram, YouTube and Facebook.
    if (req.method === 'POST' && p === '/api/browser/social') {
      const cfg = readJson(path.join(ROOT, 'config.json'), {});
      try { return send(res, 200, { ok: true, ...(await openSocial(cfg)) }); }
      catch (e) { return send(res, 500, { error: e.message }); }
    }
    if (req.method === 'POST' && p === '/api/browser') {
      const body = await readBody(req);
      if (typeof body.background === 'boolean') {
        const file = path.join(ROOT, 'config.json');
        const cfg = readJson(file, {});
        cfg.chromeBackground = body.background;
        fs.writeFileSync(file, JSON.stringify(cfg, null, 2) + '\n');
      }
      let windows = 0;
      if (typeof body.show === 'boolean') windows = await setBrowserVisible(body.show);
      return send(res, 200, { ok: true, windows });
    }
    let m = /^\/api\/jobs\/([a-z0-9-]+)$/.exec(p);
    if (req.method === 'GET' && m) { const s = jobSummary(m[1], true); return s ? send(res, 200, s) : send(res, 404, { error: 'not found' }); }
    // Backup AI (OmniRoute) status and a one-step self-test through the real claude() path.
    if (req.method === 'GET' && p === '/api/ai') return send(res, 200, aiStatus());
    if (req.method === 'POST' && p === '/api/ai/test') return send(res, 200, await aiSelfTest());
    if (req.method === 'POST' && p === '/api/ai/mode') return send(res, 200, setAiMode(String((await readBody(req)).mode || '')));
    // Product from a link (user, 2026-11-27): name, description and 1-2 photos from the page.
    // Colours already used by the ads of a product: ?name=<product name> or ?from=<job of a saved product>.
    if (req.method === 'GET' && p === '/api/variants') {
      const q = new URL(req.url, 'http://x').searchParams;
      const key = q.get('from') ? webState(q.get('from'))?.productKey : slug(q.get('name') || '');
      const reg = readJson(path.join(ROOT, 'products.json'), {});
      return send(res, 200, { key: key || '', used: reg[key]?.variantsUsed || [] });
    }
    if (req.method === 'POST' && p === '/api/product-link') {
      const { fetchProductLink } = await import('../src/productlink.mjs');
      try { return send(res, 200, await fetchProductLink((await readBody(req)).url)); }
      catch (e) { if (e.blocked) return send(res, 200, { blocked: true, error: e.message }); throw e; }
    }
    // Screenshots of a product page the shop would not let us read (TikTok Shop, user 2026-12-01):
    // Claude reads name, options and price, and finds the product photo to crop.
    if (req.method === 'POST' && p === '/api/colour-labels') {
      const body = await readBody(req);
      const imgs = body.images;
      if (!Array.isArray(imgs) || !imgs.length) throw new Error('no photos');
      const dir = path.join(ROOT, 'web', 'tmp', `labels-${Date.now()}`);
      fs.mkdirSync(dir, { recursive: true });
      try {
        const files = imgs.slice(0, 12).map((d, i) => saveDataUrl(d, path.join(dir, `photo${i + 1}`)));
        return send(res, 200, { labels: await readColourLabels(dir, files, Array.isArray(body.values) ? body.values.map(String).slice(0, 30) : []) });
      } finally { fs.rmSync(dir, { recursive: true, force: true }); }
    }
    if (req.method === 'POST' && p === '/api/product-shots') {
      const imgs = (await readBody(req)).images;
      if (!Array.isArray(imgs) || !imgs.length) throw new Error('send at least one screenshot');
      const dir = path.join(ROOT, 'web', 'tmp', `shots-${Date.now()}`);
      fs.mkdirSync(dir, { recursive: true });
      try {
        const files = imgs.slice(0, 8).map((d, i) => saveDataUrl(d, path.join(dir, `shot${i + 1}`)));
        return send(res, 200, await readProductShots(dir, files));
      } finally { fs.rmSync(dir, { recursive: true, force: true }); }
    }
    if (req.method === 'POST' && p === '/api/jobs') {
      const body = await readBody(req);
      if (body.auto) autoAllowed();
      // Men's products (user, 2026-12-08: "for male products like belt or wallet or anything.. it should not
      // wear it aside from tshirts/jackets/etc. then she should only explain/demo what the product is and
      // convince men to buy"): never worn by her (a men's t-shirt or jacket she may still wear); she talks.
      const menText = `${body.productName || ''} ${body.productLink?.name || ''} ${body.productLink?.description || ''}`;
      if (body.forMen || isForMen(menText)) {
        body.forMen = true;
        if (!/\b(t-?shirts?|tees?|shirts?|jackets?|hoodies?|sweaters?|sweatshirts?|polos?)\b/i.test(`${body.productName || ''} ${body.productLink?.name || ''}`)) {
          body.wearable = false; body.overlay = []; body.danceAd = false;
          body.voices = (Array.isArray(body.voices) ? body.voices : []).map((v) => (['model', 'modelvo'].includes(v) ? 'lipsync' : v));
          if (!body.voices.length) body.voices = ['lipsync'];
        }
      }
      const ad = createAd(body);
      const { spawnSync } = await import('node:child_process');
      const r = spawnSync('node', ['src/cli.mjs', 'init', ad.job, ad.character, ad.product, '--product', ad.key], { cwd: ROOT, encoding: 'utf8' });
      fs.rmSync(ad.tmp, { recursive: true, force: true });
      if (r.status !== 0) throw new Error((r.stderr || r.stdout || 'init failed').trim().split('\n').pop());
      // A pet character in the ad (user, 2026-11-26): its photo is one more Flow ingredient.
      const pet = body.pet ? petSummary(String(body.pet)) : null;
      if (pet && pet.photo && pet.look) {
        const pf = findIn(path.join(PETS, pet.id), /^photo\./)[0];
        fs.copyFileSync(path.join(PETS, pet.id, pf), jobPath(ad.job, 'input', 'pet' + path.extname(pf)));
        const sf = jobPath(ad.job, 'state.json'), st = readJson(sf, {});
        st.pet = { id: pet.id, name: pet.name, species: pet.species, breed: pet.breed, sex: pet.sex, personality: pet.personality, look: pet.look };
        fs.writeFileSync(sf, JSON.stringify(st, null, 2));
        saveWeb(ad.job, { pet: st.pet });
      }
      // Reference images (user, 2026-11-26): the place of a character video and/or the user's own
      // images, saved as input/ref<N>.*; clip 1 gets them (merged with the pet into one image).
      const refs = [];
      for (const r of (Array.isArray(body.refs) ? body.refs : []).slice(0, 4)) {
        const label = String(r.label || 'reference').trim().slice(0, 80) || 'reference';
        const dest = jobPath(ad.job, 'input', `ref${refs.length + 1}`);
        if (r.image) { const f = saveDataUrl(r.image, dest); refs.push({ file: path.basename(f), label }); }
        else if (r.placeFrom) { const f = placeFrame(String(r.placeFrom)); if (f) { fs.copyFileSync(f, dest + '.jpg'); refs.push({ file: path.basename(dest) + '.jpg', label: label || 'the place' }); } }
      }
      if (refs.length) {
        const sf = jobPath(ad.job, 'state.json'), st = readJson(sf, {});
        st.refs = refs; fs.writeFileSync(sf, JSON.stringify(st, null, 2));
        saveWeb(ad.job, { refs });
      }
      // The product page the user linked: its text goes to the planner as the main research source.
      // A product from photos (url "photo:...", user 2026-12-03) keeps its description the same way.
      if (body.productLink?.url) {
        const pl = { url: String(body.productLink.url).slice(0, 1000), name: String(body.productLink.name || '').slice(0, 200), description: String(body.productLink.description || '').slice(0, 3000) };
        // Options on the page (sizes, colours), read by the link reader (user, 2026-12-01).
        const vars = (Array.isArray(body.productLink.variations) ? body.productLink.variations : []).slice(0, 6)
          .map((v) => `- ${String(v?.name || '').slice(0, 40)}: ${(Array.isArray(v?.values) ? v.values : []).slice(0, 25).map((x) => String(x).slice(0, 40)).join(', ')}`).filter((l) => !/^- :/.test(l));
        fs.writeFileSync(jobPath(ad.job, 'input', 'product-page.md'), /^photo:/.test(pl.url) ? `# Product details (from the user's photos and description, no link)\n\nName: ${pl.name}\n\nDescription:\n${pl.description}\n${vars.length ? `\nOptions:\n${vars.join('\n')}\n` : ''}` : `# Product page (from the link the user gave)\n\nLink: ${pl.url}\n\nName on the page: ${pl.name}\n\nDescription on the page:\n${pl.description}\n${vars.length ? `\nOptions on the page:\n${vars.join('\n')}\n` : ''}`);
        saveWeb(ad.job, { productLink: { ...pl, variations: (Array.isArray(body.productLink.variations) ? body.productLink.variations : []).slice(0, 6) } });
      }
      // Another ad of a saved product (bot, user 2026-12-01): it keeps that product's page text and
      // the user's own product photos (refs labelled "the product") from the earlier ad.
      if (body.productFrom && !body.productLink?.url) {
        const srcDir = jobPath(String(body.productFrom));
        const page = path.join(srcDir, 'input', 'product-page.md');
        if (fs.existsSync(page) && !/Name on the page: (Log in|Sign in|Security Check)/i.test(fs.readFileSync(page, 'utf8'))) fs.copyFileSync(path.join(srcDir, 'input', 'product-page.md'), jobPath(ad.job, 'input', 'product-page.md'));
        const sw = webState(String(body.productFrom)) || {};
        if (sw.productLink?.url && !/^(Log in|Sign in|Security Check)/i.test(sw.productLink.name || '')) saveWeb(ad.job, { productLink: sw.productLink });
        // The user's product photos show one colour: not carried over to an ad of another colour.
        const sameColour = !String(body.variant || '').trim() || String(body.variant).trim() === (sw.variant || '');
        if (!refs.length && sameColour) {
          const pr =(readJson(path.join(srcDir, 'state.json'), {}).refs || []).filter((r) => /the product/i.test(r.label || '') && fs.existsSync(path.join(srcDir, 'input', r.file)));
          for (const r of pr) fs.copyFileSync(path.join(srcDir, 'input', r.file), jobPath(ad.job, 'input', r.file));
          if (pr.length) { const sf = jobPath(ad.job, 'state.json'), st = readJson(sf, {}); st.refs = pr; fs.writeFileSync(sf, JSON.stringify(st, null, 2)); saveWeb(ad.job, { refs: pr }); }
        }
      }
      // One colour per ad (user, 2026-12-01: "even if same product, the colour or variation is unique
      // from others"). The colour photos travel with the product (input/variants/), the colour of
      // this ad is recorded in products.json "variantsUsed" so the next ad picks another one.
      const vdir = jobPath(ad.job, 'input', 'variants');
      const vmap = {};
      if (body.productFrom) {
        const sdir = jobPath(String(body.productFrom), 'input', 'variants');
        const smap = webState(String(body.productFrom))?.variantPhotos || {};
        for (const [name, file] of Object.entries(smap)) if (fs.existsSync(path.join(sdir, file))) { fs.mkdirSync(vdir, { recursive: true }); fs.copyFileSync(path.join(sdir, file), path.join(vdir, file)); vmap[name] = file; }
      }
      for (const [name, url] of Object.entries(body.variantImages && typeof body.variantImages === 'object' ? body.variantImages : {}).slice(0, 8)) {
        try { fs.mkdirSync(vdir, { recursive: true }); vmap[String(name).slice(0, 60)] = path.basename(saveDataUrl(url, path.join(vdir, slug(name) || 'option'))); } catch {}
      }
      if (Object.keys(vmap).length) saveWeb(ad.job, { variantPhotos: vmap });
      const variant = String(body.variant || '').trim().slice(0, 60);
      if (variant) {
        const rf = path.join(ROOT, 'products.json'), reg = readJson(rf, {});
        const e = reg[ad.key] = reg[ad.key] || { projects: {}, ads: {} };
        e.variantsUsed = [...new Set([...(e.variantsUsed || []), variant])];
        fs.writeFileSync(rf, JSON.stringify(reg, null, 2) + '\n');
        saveWeb(ad.job, { variant });
      }
      // Wearable product and its text overlay (user, 2026-12-01: a dress is modelled with no voice,
      // and a small text with its name and sizes is burned into the final video).
      const overlay = (Array.isArray(body.overlay) ? body.overlay : String(body.overlay || '').split('\n')).map((l) => String(l).trim().slice(0, 80)).filter(Boolean).slice(0, 5);
      if (overlay.length) { const sf = jobPath(ad.job, 'state.json'), st = readJson(sf, {}); st.overlay = overlay; fs.writeFileSync(sf, JSON.stringify(st, null, 2)); }
      if (body.wearable) saveWeb(ad.job, { wearable: true });
      if (body.forMen) { saveWeb(ad.job, { forMen: true }); logLine(ad.job, `Men's product: ${body.wearable ? 'a men\'s top she may wear' : 'she does not wear it; she shows and explains it to men'}`); }
      // Dance + product (user, 2026-12-05: "can we combine dance with modelling a product?"): she models
      // it by dancing (web/runner.mjs DANCE_AD_RULE). It is an ad, so TikTok adds a royalty-free song
      // WITH vocals (pool "dance"), never a commercial song, and it is not posted if none attaches.
      if (body.wearable && body.danceAd) saveWeb(ad.job, { danceAd: true, dance: true });
      // No speech at all (modelled): Flow's sound effects are removed in the final video (user, 2026-12-01).
      if (body.wearable && (Array.isArray(body.voices) ? body.voices : []).every((v) => v === 'model')) { const sf = jobPath(ad.job, 'state.json'), st = readJson(sf, {}); st.mute = true; fs.writeFileSync(sf, JSON.stringify(st, null, 2)); }
      if (body.noThumb) saveWeb(ad.job, { noThumb: true });
      const variantNote = variant ? `THIS AD'S COLOUR / OPTION: "${variant}". The product image shows this option; describe and show exactly this colour, never another option of the product.` : '';
      const style = body.danceAd ? null : pickAdStyle(body.adStyle, { wearable: !!body.wearable, name: `${ad.name} ${body.productLink?.description || ''}` });
      if (style) { saveWeb(ad.job, { adStyle: style.key, adStyleName: style.name, ...(body.styleSet ? { styleSet: true } : {}) }); logLine(ad.job, `Ad style: ${style.name}`); }
      saveWeb(ad.job, { title: ad.name, productKey: ad.key, notes: [String(body.notes || '').slice(0, 3000), variantNote, style ? adStyleNote(style) : '', body.forMen && !body.wearable ? MEN_NOTE : ''].filter(Boolean).join('\n'), approval: body.approval !== false, pastAds: ad.pastAds, ...autoFields(body), cams: (Array.isArray(body.cams) ? body.cams : []).map((x) => String(x).slice(0, 300)).slice(0, 8), location: String(body.location || '').slice(0, 300), clips: Number(body.clips) === 1 ? 1 : 2, voices: clipVoices(Array.isArray(body.voices) && body.voices.length ? body.voices : ['lipsync'], Number(body.clips) === 1 ? 1 : 2), ...(ad.creator ? { creator: ad.creator } : {}), stage: 'plan', status: 'queued', message: 'Queued' });
      logLine(ad.job, `New ad for "${ad.name}" (product key ${ad.key})${ad.creator ? `, creator ${ad.creator.name} (${ad.creator.lookName} look)` : ''}`);
      enqueue(ad.job);
      return send(res, 200, { job: ad.job, eta: etaMinutes(ad.job) });
    }
    // Change one clip's dialogue (user, 2026-11-26), only while that clip is not approved yet.
    m = /^\/api\/jobs\/([a-z0-9-]+)\/place\.jpg$/.exec(p);
    if (req.method === 'GET' && m) { const f = placeFrame(m[1]); return f ? serveFile(req, res, f) : send(res, 404, { error: 'no place image' }); }
    m = /^\/api\/jobs\/([a-z0-9-]+)\/engine$/.exec(p);
    if (req.method === 'POST' && m) {
      // Video source of this ad (2026-12-09): "flow" or "vidogrid". Clips already made stay as they are.
      const job = m[1], file = jobPath(job, 'state.json');
      if (!fs.existsSync(file)) return send(res, 404, { error: 'not found' });
      if (isRunning(job)) return send(res, 409, { error: 'this ad is running; change the video source when it stops' });
      const engine = (await readBody(req)).engine === 'vidogrid' ? 'vidogrid' : 'flow';
      const st = readJson(file, {});
      st.engine = engine; fs.writeFileSync(file, JSON.stringify(st, null, 2));
      saveWeb(job, { engine });
      return send(res, 200, { engine });
    }
    m = /^\/api\/jobs\/([a-z0-9-]+)\/thumb-intro$/.exec(p);
    if (req.method === 'POST' && m) {
      // Thumbnail at the start of a character video, on or off; a finished video is re-edited (no credits).
      const job = m[1], file = jobPath(job, 'state.json');
      if (!fs.existsSync(file)) return send(res, 404, { error: 'not found' });
      const on = !!(await readBody(req)).on;
      const st = readJson(file, {});
      if (st.kind !== 'creator') return send(res, 400, { error: 'only for character videos' });
      st.thumbIntro = on; fs.writeFileSync(file, JSON.stringify(st, null, 2));
      saveWeb(job, { thumbIntro: on });
      const redo = !!(st.final?.out && fs.existsSync(st.final.out)) && !isRunning(job);
      if (redo) reassemble(job);
      return send(res, 200, { on, reediting: redo });
    }
    m = /^\/api\/jobs\/([a-z0-9-]+)\/dialogue$/.exec(p);
    if (req.method === 'POST' && m) {
      const body = await readBody(req);
      const job = m[1], n = Number(body.n);
      const w = webState(job) || {};
      const how = dialogueEdit(w, n);
      if (!how) return send(res, 400, { error: `clip ${n} is approved or being made; its dialogue can no longer change` });
      const file = jobPath(job, 'prompts.json');
      const plan = readJson(file, null);
      if (!plan?.clips?.[n - 1]) return send(res, 400, { error: 'no plan for that clip' });
      if (['model', 'silent'].includes(plan.clips[n - 1].voice || 'lipsync')) return send(res, 400, { error: 'this clip has no words' });
      const text = String(body.dialogue || '').replace(/\s+/g, ' ').trim();
      if (!text) return send(res, 400, { error: 'type the dialogue' });
      const old = plan.clips[n - 1].dialogue;
      plan.clips[n - 1].dialogue = text;
      const cfg = readJson(path.join(ROOT, 'config.json'), {});
      const errs = validatePlan(plan, cfg).filter((e) => e.startsWith(`clip ${n}:`));
      if (errs.length) return send(res, 400, { error: errs.join('; ') });
      fs.writeFileSync(file, JSON.stringify(plan, null, 2));
      const { spawnSync } = await import('node:child_process');
      spawnSync('node', ['src/cli.mjs', 'prompts', job], { cwd: ROOT, encoding: 'utf8' });
      logLine(job, `Clip ${n} dialogue changed by you: "${old}" -> "${text}"`);
      if (how === 'redo' && body.redo) {
        const r = spawnSync('node', ['src/cli.mjs', 'redo', job, String(n)], { cwd: ROOT, encoding: 'utf8' });
        if (r.status !== 0) return send(res, 500, { error: (r.stderr || r.stdout || 'redo failed').trim().split('\n').pop() });
        saveWeb(job, { stage: `clip${n}`, status: 'queued', redo: null, improved: null, message: `Redo clip ${n} with the new dialogue` });
        enqueue(job);
      }
      return send(res, 200, { ok: true, how });
    }
    // Opens the ad's folder in Windows Explorer; with a file (e.g. "final"), selects that file.
    m = /^\/api\/jobs\/([a-z0-9-]+)\/open$/.exec(p);
    if (req.method === 'POST' && m) {
      const body = await readBody(req);
      const job = m[1];
      if (!fs.existsSync(jobPath(job))) return send(res, 404, { error: 'not found' });
      const sum = jobSummary(job);
      let target = jobPath(job);
      if (body.what === 'final' && sum?.final) target = path.join(JOBS, sum.final.slice('/files/'.length));
      else if (['final', 'thumbs', 'clips', 'input'].includes(body.what) && fs.existsSync(jobPath(job, body.what))) target = jobPath(job, body.what);
      target = path.resolve(target);
      if (!target.startsWith(JOBS + path.sep)) return send(res, 403, { error: 'forbidden' });
      const { spawn } = await import('node:child_process');
      const isFile = fs.statSync(target).isFile();
      spawn('explorer.exe', isFile ? [`/select,${target}`] : [target], { detached: true, stdio: 'ignore', windowsVerbatimArguments: true }).unref();
      return send(res, 200, { ok: true, path: target });
    }
    // TikTok: fill the form (then the user clicks Schedule in the TikTok window), or record done/cancel.
    m = /^\/api\/jobs\/([a-z0-9-]+)\/tiktok(-done|-cancel|-mark|-unmark)?$/.exec(p);
    if (req.method === 'POST' && m) {
      const body = await readBody(req);
      if (!fs.existsSync(jobPath(m[1], 'state.json'))) return send(res, 404, { error: 'not found' });
      // Already posted outside the tool: mark it so it is skipped (or undo the mark).
      if (m[2] === '-mark' || m[2] === '-unmark') {
        const sf = jobPath(m[1], 'state.json');
        const st = readJson(sf, {});
        st.tiktok = m[2] === '-mark' ? { ...(st.tiktok || {}), scheduled: true, manual: true, markedAt: new Date().toISOString() } : { manual: false, scheduled: false };
        fs.writeFileSync(sf, JSON.stringify(st, null, 2) + '\n');
        saveWeb(m[1], { tiktok: { status: m[2] === '-mark' ? 'posted' : '' } });
        logLine(m[1], m[2] === '-mark' ? 'TikTok: marked as already posted (skipped)' : 'TikTok: mark removed');
        return send(res, 200, { ok: true });
      }
      if (m[2] === '-done') { tiktokDone(m[1], true); return send(res, 200, { ok: true }); }
      if (m[2] === '-cancel') { tiktokDone(m[1], false); return send(res, 200, { ok: true }); }
      // From the Telegram button (auto: true): the time and product come from the studio.
      if (body.auto === true && !body.date) { Object.assign(body, adSlot(m[1])); body.product = body.product || readJson(jobPath(m[1], 'prompts.json'), {}).product?.title || ''; }
      const date = String(body.date || ''), time = String(body.time || '');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) throw new Error('pick a date and time');
      if (Number(time.slice(3)) % 5) throw new Error('TikTok schedules in 5-minute steps (18:00, 18:05 ...)');
      enqueueTikTok(m[1], { date, time, product: String(body.product || '').trim().slice(0, 120), linkText: readJson(path.join(ROOT, 'config.json'), {}).tiktok?.linkText || 'Bili na dito >>>', // Always scheduled by the studio after the checks (user, 2026-12-02: "the agent should schedule it, without my permission").
      ...(body.draft === true ? { draft: true } : body.submit === false ? {} : { submit: true }) });
      return send(res, 200, { ok: true });
    }
    // Manual cuts for one clip: { n, cuts: [[start, end], ...] }; then re-edit the final video.
    m = /^\/api\/jobs\/([a-z0-9-]+)\/(cuts|reassemble|reedit|caption-save)$/.exec(p);
    if (req.method === 'POST' && m) {
      const body = await readBody(req);
      if (!fs.existsSync(jobPath(m[1], 'state.json'))) return send(res, 404, { error: 'not found' });
      if (m[2] === 'cuts') return send(res, 200, { cuts: saveCuts(m[1], Number(body.n), body.cuts) });
      if (m[2] === 'reedit') { reedit(m[1], body.note); return send(res, 200, { ok: true }); }
      if (m[2] === 'caption-save') { // the user's own caption and hashtags
        const caption = String(body.caption ?? '').trim().slice(0, 2200);
        if (!caption) throw new Error('the caption is empty');
        const tags = (Array.isArray(body.hashtags) ? body.hashtags : String(body.hashtags || '').split(/[\s,]+/))
          .map((t) => String(t).trim()).filter(Boolean).map((t) => (t.startsWith('#') ? t : '#' + t)).slice(0, 4);
        const cf = jobPath(m[1], 'caption.json');
        fs.writeFileSync(cf, JSON.stringify({ ...readJson(cf, {}), caption, hashtags: tags }, null, 2) + '\n');
        return send(res, 200, { ok: true });
      }
      reassemble(m[1]);
      return send(res, 200, { ok: true });
    }
    m = /^\/api\/jobs\/([a-z0-9-]+)\/(approve|redo|resume|caption|approval|improve|apply-fix|remove|sandwich|redo-done|post-approve)$/.exec(p);
    if (req.method === 'POST' && m) {
      const body = await readBody(req);
      const [, job, action] = m;
      if (!webState(job) && !fs.existsSync(jobPath(job, 'state.json'))) return send(res, 404, { error: 'not found' });
      if (action === 'remove') return send(res, 200, { ok: true, movedTo: removeJob(job) });
      // A finished ad becomes part 1 of a sandwich (bot /continue, user 2026-12-01). posted: it is
      // already on TikTok, so only the content video and ad 2 get scheduled.
      // The user approved the finished video for posting (user, 2026-12-01: never post a video they have not approved).
      if (action === 'post-approve') {
        saveWeb(job, { postApproved: true });
        // Approved = scheduled (user, 2026-12-02): the next queue slot, filled and scheduled with a sound.
        // A daily or dance post keeps ITS own date and time (user, 2026-12-05: the Bebot dance was set
        // for Dec 9 but the Approve button posted it at the ad queue's next slot, today 7 PM).
        const dw = webState(job)?.daily;
        const mw = webState(job)?.sandwichMiddle;
        const slot = dw?.date && dw?.time ? dailyWhen({ date: dw.date, time: dw.time, job, sandwich: mw, exact: !!(mw && swRes()[mw]) }) : (swSlotFor(job) || queueSlot());
        if (!slot) return send(res, 200, { ok: true, queued: false, error: 'it posts by itself after the first ad of its sandwich is scheduled' });
        const product = webState(job)?.kind === 'creator' ? '' : shopName(job);
        // Never twice (user, 2026-12-05: "duplicate daily video scheduled in tiktok"; the Bebot dance was
        // approved again and went out at Dec 5 7 PM AND Dec 9 9 PM): a video already scheduled, or in line
        // for TikTok, is not queued again. A redo clears this; a post not seen in TikTok Studio does not count.
        const stT = readJson(jobPath(job, 'state.json'), {}).tiktok, wT = webState(job)?.tiktok;
        // 2026-12-05 (user: "fix exercise being scheduled twice in tiktok"): the jump-rope exercise (v38) was
        // clicked Schedule, the Studio check missed it (notListed), the user approved it and it went out twice.
        // Schedule already clicked counts too now; body.force re-posts one that is really missing in TikTok Studio.
        if (stT?.notListed && !body.force) {
          logLine(job, `approved again; not queued: Schedule was already clicked for ${stT.date || '?'} ${stT.time || ''} (check TikTok Studio > Posts)`);
          return send(res, 200, { ok: true, queued: false, error: `Schedule was already clicked for ${stT.date || '?'} ${stT.time || ''}; check TikTok Studio > Posts before posting it again (not scheduled twice)` });
        }
        if ((stT?.scheduled && !stT?.notListed) || ['queued', 'filling', 'scheduled'].includes(wT?.status)) {
          const at = wT?.date ? `${wT.date} ${wT.time}` : `${stT?.date || '?'} ${stT?.time || ''}`.trim();
          logLine(job, `approved again; not queued: already scheduled on TikTok for ${at}`);
          return send(res, 200, { ok: true, queued: false, error: `it is already scheduled on TikTok for ${at} (not scheduled twice)` });
        }
        scheduleSocial(job, slot);
        try { enqueueTikTok(job, { ...slot, product, submit: true }); logLine(job, `You approved this video: TikTok post at ${slot.date} ${slot.time}`); }
        catch (e) { logLine(job, `approved; TikTok not queued: ${e.message}`); return send(res, 200, { ok: true, queued: false, error: e.message }); }
        return send(res, 200, { ok: true, queued: true, ...slot });
      }
      if (action === 'sandwich') {
        const id = String(body.id || '').slice(0, 40);
        if (!id) throw new Error('sandwich id missing');
        saveWeb(job, { sandwich: { id, order: Number(body.order) || 1 }, autoPost: true });
        if (body.posted) {
          const sf = jobPath(job, 'state.json'), st = readJson(sf, {});
          st.tiktok = { ...(st.tiktok || {}), scheduled: true, manual: true, markedAt: new Date().toISOString() };
          fs.writeFileSync(sf, JSON.stringify(st, null, 2) + '\n');
          saveWeb(job, { tiktok: { status: 'posted' } });
        }
        if (body.variant && !webState(job).variant) {
          const key = webState(job).productKey, rf = path.join(ROOT, 'products.json'), reg = readJson(rf, {});
          if (key) { const e = reg[key] = reg[key] || { projects: {}, ads: {} }; e.variantsUsed = [...new Set([...(e.variantsUsed || []), String(body.variant).slice(0, 60)])]; fs.writeFileSync(rf, JSON.stringify(reg, null, 2) + '\n'); }
          saveWeb(job, { variant: String(body.variant).slice(0, 60) });
        }
        return send(res, 200, { ok: true });
      }
      if (action === 'approval') { saveWeb(job, { approval: !!body.on }); return send(res, 200, { ok: true }); }
      if (action === 'caption') { // caption for an ad made before the website existed
        if (busyJob()) throw new Error('another ad is running; try again when it is done');
        saveWeb(job, { stage: 'caption', status: 'queued' });
        enqueue(job);
        return send(res, 200, { ok: true });
      }
      if (['redo', 'redo-done', 'apply-fix'].includes(action) && Array.isArray(body.photos) && body.photos.length) {
        const extra = addProductPhotos(job, body.photos);
        body.note = `${String(body.note || '').trim() || 'Use the new product photos.'}\n${extra}`;
        delete body.photos;
      }
      const out = act(job, action, body);
      return send(res, 200, { ok: true, ...(out || {}) });
    }
    send(res, 404, { error: 'not found' });
  } catch (e) {
    send(res, 400, { error: e.message });
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Product Ad Studio: http://localhost:${PORT}`);
  // --no-resume: a second copy for testing must not pick up the main server's running ads.
  if (!process.argv.includes('--no-resume')) resumeAll();
  // Telegram bot (user, 2026-12-01): only the main copy, so a test copy never answers the same bot.
  if (!process.argv.includes('--no-resume')) import('./telegram.mjs').then((t) => t.startTelegram({ root: ROOT, port: PORT })).catch((e) => console.log('telegram bot failed to start:', e.message));
});
