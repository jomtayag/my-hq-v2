// Niche video watcher (user, 2026-12-06: "agent watches and saves the niche video, suggests a comment and
// wait for my approval, or can also automatically but only a few likes per day at random times ... the
// comment is not always the same, it depends on what the video is about, 150 characters, Taglish or only
// Tagalog, can be a question about the video").
// Usage: node src/niche.mjs scan <n> [--auto]   watch the For You page, keep up to n niche videos,
//                                               write one suggested comment each (nothing is posted)
//        node src/niche.mjs post <id>           post the approved comment on that saved video
// Saved videos live in characters/<id>/niche.json. Likes: at most niche.likesPerDay (default 3) a day, only
// on some videos, never in a row. Comments are posted only after approval, unless config niche.autoComment
// is true (then at most niche.commentsPerDay, default 2). Prints one "RESULT: {json}" line at the end.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { ROOT, loadConfig, readJson, writeJson } from './state.mjs';
import { attach } from './chrome.mjs';

const log = (...m) => console.log(`[${new Date().toLocaleTimeString()}]`, ...m);
const die = (m) => { console.error(`ERROR: ${m}`); process.exit(1); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rand = (a, b) => a + Math.random() * (b - a);

const [cmd, arg, ...rest] = process.argv.slice(2);
if (!['scan', 'post'].includes(cmd)) die('usage: node src/niche.mjs scan <n> | post <id>');
const cfg = loadConfig();
const nc = cfg.niche || {};
const chars = fs.readdirSync(path.join(ROOT, 'characters')).filter((c) => readJson(path.join(ROOT, 'characters', c, 'character.json'), null));
const charId = cfg.daily?.character || chars[0];
const ch = readJson(path.join(ROOT, 'characters', charId, 'character.json'), {});
const file = path.join(ROOT, 'characters', charId, 'niche.json');
const db = readJson(file, { items: [], likes: {}, comments: {} });
db.likes ||= {}; db.comments ||= {};
const save = () => writeJson(file, { ...db, items: db.items.slice(-300) });
const today = () => { const d = new Date(), p = (x) => String(x).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };

// One Claude call: a different comment for each video, based on what the video is about.
// Gen-Z voice for her comments (off with config commentVoice "plain").
const GENZ = "- VOICE (user, 2026-12-07: \"use gen-z taglish - but make sure she is still polite.. and is still understood for those who are not gen-z nor gen-alpha\"): friendly Gen-Z Taglish, but POLITE and clear to every age. Use at most ONE light Gen-Z word per comment, and only in some comments, never forced; the sentence must still make full sense to an older person who does not know the word. Use only common, easy ones: slay, it's giving, lowkey, bestie, sis, sana all, charot, bet, solid, iconic, kinilig ako, grabe, real talk. Never Gen-Alpha or meme slang (skibidi, sigma, rizz, gyatt, Ohio, cooked, aura...), never rude or teasing words. Keep 'po' / 'opo' with people who use it or seem older, say thank you, light emoji (1-2).\n";
function writeComments(list) {
  const prompt = `You are ${ch.name}, a TikTok creator (@${ch.handle}), an adult woman. About you: ${ch.niche}. Personality: ${ch.persona}
You are leaving a comment on other creators' videos in your niche. For each video below write ONE comment:
- First look at the video's screenshot (Read the "screenshot" file) and read its caption. The comment must be about THAT video:
  name something you really see or that the caption says (the outfit piece, its colour or style, the place, what they do).
  Never a generic line that could fit any video. Never talk mostly about yourself or your own life.
- If you cannot tell what the video shows, set "comment" to "" (no comment) rather than guess.
- Never the same line twice, no copy-paste feel.
${cfg.commentVoice === 'plain' ? '' : GENZ}- Taglish or only Tagalog, casual, like a real person typing on her phone. It can be a question about the video.
- HARD LIMIT: 150 characters or fewer. Count carefully.
- No hashtags, no links, no selling, no asking for follows, no flirting, nothing romantic or sexual.
Videos (JSON): ${JSON.stringify(list.map((v, i) => ({ i, by: v.author, caption: v.caption.slice(0, 300), searched_for: v.search || '', screenshot: v.shot || '' })))}
Answer with ONLY a JSON array: [{"i":0,"comment":"..."}]`;
  return new Promise((resolve) => {
    const p = spawn('claude', ['-p', '--model', cfg.replyModel || 'sonnet', '--strict-mcp-config', '--mcp-config', 'web/no-mcp.json', '--tools', 'Read', '--allowedTools', 'Read'], { cwd: ROOT, shell: true, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    p.stdout.on('data', (b) => { out += b; });
    p.stderr.on('data', () => {});
    p.on('exit', () => { try { resolve(JSON.parse(out.match(/\[[\s\S]*\]/)[0])); } catch { resolve([]); } });
    p.stdin.end(prompt);
  });
}
const fit = (t) => { t = String(t || '').replace(/\s+/g, ' ').trim(); return Array.from(t).length > 150 ? Array.from(t).slice(0, 140).join('').replace(/\s+\S*$/, '') : t; };

async function typeComment(page, text) {
  const box = page.locator('[data-e2e="comment-input"] [contenteditable], [data-e2e="comment-input"]').first();
  // The video page (2026-12-07 layout) hides the comment box until the on-screen comment icon is clicked.
  if (!(await box.isVisible().catch(() => false))) {
    await page.evaluate(() => {
      const b = [...document.querySelectorAll('[data-e2e="comment-icon"]')].find((x) => { const r = x.getBoundingClientRect(); return r.height > 0 && r.top >= 0 && r.bottom <= innerHeight; });
      (b?.closest('button') || b)?.click();
    }).catch(() => {});
    await box.waitFor({ state: 'visible', timeout: 15000 });
    await sleep(rand(1000, 2500));
  }
  await box.click();
  await page.keyboard.type(text, { delay: rand(45, 110) });
  await sleep(rand(800, 2000));
  await page.locator('[data-e2e="comment-post"]').first().click();
  await sleep(3000);
}

// Watches the open video to the end (user, 2026-12-06: "before liking/commenting/saving the video - the
// video must be watched fully"). TikTok loops videos: the end is the time reaching the duration or jumping
// back to the start after most of it played. Takes the screenshot halfway. Videos longer than
// niche.maxWatchSeconds (default 180) are not watched and not saved. Returns true when watched fully.
async function watchFully(page, shot) {
  const maxSec = Number(nc.maxWatchSeconds ?? 180);
  const info = () => page.evaluate(() => {
    const v = [...document.querySelectorAll('video')].find((x) => x.duration > 0 && x.getBoundingClientRect().height > 100) || document.querySelector('video');
    if (!v) return null;
    if (v.paused) v.play().catch(() => {});
    return { t: v.currentTime, d: v.duration };
  }).catch(() => null);
  let st = null;
  for (let i = 0; i < 20 && !(st?.d > 0); i++) { await sleep(500); st = await info(); }
  if (!(st?.d > 0)) { log('no playing video found; not saved'); return false; }
  if (st.d > maxSec) { log(`video is ${Math.round(st.d)}s, longer than ${maxSec}s; not saved`); return false; }
  const end = Date.now() + (st.d + 40) * 1000;
  let maxT = st.t, last = st.t, shotDone = !shot;
  while (Date.now() < end) {
    await sleep(1000);
    const now = await info();
    if (!now) continue;
    if (!shotDone && now.t >= now.d / 2) { await page.screenshot({ path: shot, type: 'jpeg', quality: 60 }).catch(() => {}); shotDone = true; }
    if (now.t >= now.d - 0.4 || (now.t < last - 1 && maxT >= now.d * 0.8)) { log(`watched fully (${Math.round(now.d)}s)`); return true; }
    maxT = Math.max(maxT, now.t); last = now.t;
  }
  log('the video did not finish playing; not saved');
  return false;
}

// Likes the video on screen only: a video page holds several like buttons (the next videos' too), so
// the one inside the window is clicked, and only if it is not liked yet.
async function likeCurrent(page) {
  const idx = await page.evaluate(() => {
    const btns = [...document.querySelectorAll('[data-e2e="like-icon"], [data-e2e="browse-like-icon"]')];
    const vis = btns.map((b, i) => { const r = b.getBoundingClientRect(); return { i, ok: r.height > 0 && r.top >= 0 && r.bottom <= innerHeight, pressed: b.getAttribute('aria-pressed') === 'true' }; }).filter((x) => x.ok);
    return vis.length === 1 && !vis[0].pressed ? vis[0].i : -1;
  }).catch(() => -1);
  if (idx < 0) return false;
  await page.locator('[data-e2e="like-icon"], [data-e2e="browse-like-icon"]').nth(idx).click({ timeout: 5000 });
  return true;
}

// Her own posts are never watched, liked, commented or saved (user, 2026-12-06: "if the post/video is from
// my profile, do not react or comment or save it"). Search shows her posts under a number instead of
// @handle, so a numeric author is skipped, and so is any caption that starts like one of her own
// captions (jobs/*/caption.json).
const ownCaps = (() => {
  const norm = (t) => String(t || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim().slice(0, 30);
  const out = new Set();
  try {
    for (const j of fs.readdirSync(path.join(ROOT, 'jobs'))) {
      const c = readJson(path.join(ROOT, 'jobs', j, 'caption.json'), null);
      const t = norm(c?.caption || c?.text || '');
      if (t.length >= 12) out.add(t);
    }
  } catch {}
  return { has: (cap) => { const t = norm(cap); return t.length >= 12 && [...out].some((o) => t.startsWith(o) || o.startsWith(t)); } };
})();
const isOwn = (author, caption) => !author || author === ch.handle || author === String(ch.handle || '').replace(/^@/, '') || /^\d+$/.test(author) || ownCaps.has(caption);

// TikTok's puzzle check (2026-12-06, after several test searches in a row): never solved by the bot.
// Stop at once and ask the user to solve it in the TikTok Chrome window; keep searches few.
async function stopOnCaptcha(page) {
  const hit = await page.evaluate(() => /drag the slider|fit the puzzle|verify to continue|select 2 objects/i.test(document.body.innerText || '')
    || !!document.querySelector('#captcha-verify-container, .captcha_verify_container, [id*="captcha" i]')).catch(() => false);
  if (hit) die('TikTok is asking for a puzzle check (captcha). Solve it yourself in the TikTok Chrome window, then try /niche again later. Nothing was liked or commented.');
}

const s = await attach(cfg, 'tiktok');
const page = s.page || (await s.context.newPage());

if (cmd === 'post') {
  const it = db.items.find((x) => x.id === arg);
  if (!it) die('that saved video was not found');
  if (it.status === 'posted') { console.log(`RESULT: ${JSON.stringify({ ok: true, note: 'already posted', item: it })}`); process.exit(0); }
  if (!it.url) die('this saved video has no link, so I cannot open it');
  if (isOwn(it.author, it.caption)) die('this is your own video, so no comment is posted');
  await page.goto(it.url, { waitUntil: 'domcontentloaded' });
  await sleep(rand(2000, 4000));
  await stopOnCaptcha(page);
  if (!(await watchFully(page))) die('the video did not play to the end, so no comment was posted');
  try { await typeComment(page, it.comment); } catch (e) { die(`could not post the comment: ${e.message}`); }
  it.status = 'posted'; it.postedAt = new Date().toISOString();
  db.comments[today()] = (db.comments[today()] || 0) + 1;
  save();
  console.log(`RESULT: ${JSON.stringify({ ok: true, item: it })}`);
  process.exit(0);
}

// scan
const want = Math.max(1, Math.min(5, Number(arg) || 2));
const auto = rest.includes('--auto');
const words = new RegExp(nc.keywords || 'outfit|ootd|dress|fashion|style|modest|ukay|fit check|dance|daily|vlog|get ready|grwm', 'i');
const found = [];
// Search mode (user, 2026-12-06: "nothing in my niche was showing [on For You] ... lets try to search
// anything about outfits"): search TikTok for an outfit term (the one typed after /niche N, else a random
// one from niche.searches), open a few results, watch each, then write the comments. For You is used
// only with niche.mode = "foryou".
const qi = rest.indexOf('--q');
const typed = qi >= 0 ? String(rest[qi + 1] || '').trim() : '';
const searches = nc.searches || ['ootd pinay', 'outfit ideas', 'modest outfit', 'ukay finds', 'fit check pinay', 'grwm outfit', 'simple outfit ideas', 'casual outfit pinay'];
// One search, then scroll (user, 2026-12-07: "why is it always searching? search only at the start - then
// scroll down, after every video"): search once, open one of the first results, then watch each video
// fully and press Down to go to the next result, like a person scrolling. Manual runs save up to n videos
// with a suggested comment. Auto runs watch niche.sessionVideos (default 6-10) videos and like + comment
// on only a few of them (niche.perSession, default 2-3, never two in a row), with no approval asked
// (user: "auto liking and commenting only a few - no need for my approval").
if (typed || nc.mode !== 'foryou') {
  const q = typed || searches[Math.floor(Math.random() * searches.length)];
  log(`searching TikTok for "${q}"`);
  await page.goto(`https://www.tiktok.com/search/video?q=${encodeURIComponent(q)}`, { waitUntil: 'domcontentloaded' });
  await page.locator('[data-e2e="search_video-item"]').first().waitFor({ timeout: 25000 }).catch(() => {});
  await stopOnCaptcha(page);
  await sleep(rand(2500, 4500));
  const items = page.locator('[data-e2e="search_video-item"]');
  const nItems = await items.count().catch(() => 0);
  if (!nItems) die('TikTok showed no search results');
  // Open one of the first results in TikTok's player (not always the top one); wait until the player's
  // link shows, and try the next result if the click did not open it.
  const opened = async () => { for (let i = 0; i < 15; i++) { if (/\/video\//.test(page.url())) return true; await sleep(1000); } return false; };
  let pickIdx = Math.floor(Math.random() * Math.min(4, nItems)), isOpen = false;
  for (let tries = 0; tries < 3 && !isOpen; tries++, pickIdx = (pickIdx + 1) % nItems) {
    const card = items.nth(pickIdx);
    await card.scrollIntoViewIfNeeded().catch(() => {});
    await card.locator('a[href*="/video/"]').first().click({ timeout: 10000 }).catch(() => card.click({ timeout: 10000 }).catch(() => {}));
    isOpen = await opened();
  }
  if (!isOpen) die('could not open a video from the search results');
  await sleep(rand(2000, 4000));
  const maxVideos = auto ? Number(nc.sessionVideos ?? 6 + Math.floor(Math.random() * 5)) : want + 6;
  const perSession = auto ? Number(nc.perSession ?? 2 + Math.floor(Math.random() * 2)) : 0;
  let engaged = 0, lastEngaged = -2, prevUrl = '';
  const next = async () => {
    await page.evaluate(() => document.activeElement?.blur?.()).catch(() => {});
    await page.keyboard.press('ArrowDown');
    await sleep(rand(2500, 5000));
  };
  for (let k = 0; k < maxVideos && (auto ? engaged < perSession : found.length < want); k++) {
    await stopOnCaptcha(page);
    const url = page.url().split('?')[0];
    if (!/\/video\//.test(url) || url === prevUrl) { log('no next video; stopped scrolling'); break; }
    prevUrl = url;
    const author = (url.match(/@([^/]+)\/video/) || [])[1] || '';
    const caption = (await page.locator('[data-e2e="browse-video-desc"], [data-e2e="video-desc"]').first().innerText().catch(() => '')).trim();
    if (isOwn(author, caption)) { log('her own video; scrolled past'); await sleep(rand(1500, 3000)); await next(); continue; }
    if (db.items.some((x) => x.url === url && x.status !== 'watched')) { log(`${author}: seen before; scrolled past`); await sleep(rand(1500, 3000)); await next(); continue; }
    const shotDir = path.join(ROOT, 'characters', charId, 'niche-shots'); fs.mkdirSync(shotDir, { recursive: true });
    const shotFile = path.join(shotDir, `${Date.now().toString(36)}${k}.jpg`);
    if (!(await watchFully(page, shotFile))) { await next(); continue; }
    const it = { id: `${Date.now().toString(36)}${k}`, author, caption, url, search: q, status: 'new', liked: false, at: new Date().toISOString() };
    if (fs.existsSync(shotFile)) it.shot = shotFile;
    if (!auto) {
      // Manual: a few likes, then saved for a suggested comment and approval.
      if ((db.likes[today()] || 0) < Number(nc.likesPerDay ?? 3) && Math.random() < 0.35) {
        try { if (await likeCurrent(page)) { it.liked = true; db.likes[today()] = (db.likes[today()] || 0) + 1; await sleep(rand(1500, 4000)); } } catch {}
      }
      found.push(it);
      log(`saved ${author}: ${caption.slice(0, 60)}`);
    } else {
      // Auto: engage only a few, spread out, never two in a row, within the daily caps.
      const left = maxVideos - k, need = perSession - engaged;
      const capOk = (db.comments[today()] || 0) < Number(nc.commentsPerDay ?? 9);
      const pick = capOk && k - lastEngaged > 1 && (need >= left - 1 || Math.random() < need / left);
      if (!pick) {
        db.items.push({ ...it, status: 'watched' }); log(`watched ${author}`);
      } else {
        lastEngaged = k; engaged++;
        try { if (await likeCurrent(page)) { it.liked = true; db.likes[today()] = (db.likes[today()] || 0) + 1; await sleep(rand(1500, 4000)); } } catch {}
        const cs = await writeComments([it]).catch(() => []);
        it.comment = fit(cs.find((c) => Number(c.i) === 0)?.comment);
        it.status = it.comment ? 'pending' : 'nocomment';
        if (it.comment && nc.autoComment !== false) {
          try { await sleep(rand(2000, 5000)); await typeComment(page, it.comment); it.status = 'posted'; it.postedAt = new Date().toISOString(); db.comments[today()] = (db.comments[today()] || 0) + 1; }
          catch (e) { it.error = e.message; }
        }
        it.handled = true;
        found.push(it);
        log(`${it.liked ? 'liked' : 'not liked'}${it.status === 'posted' ? ' + commented' : ''}: ${author}`);
      }
      save();
    }
    await sleep(rand(1500, 4000));
    await next();
  }
}
await (found.length || typed || nc.mode !== 'foryou' ? Promise.resolve() : page.goto('https://www.tiktok.com/foryou', { waitUntil: 'domcontentloaded' }).then(() => sleep(9000)));
for (let k = 0; nc.mode === 'foryou' && !typed && k < 30 && found.length < want; k++) {
  const v = await page.evaluate(() => {
    const t = (sel) => document.querySelector(sel)?.innerText?.trim() || '';
    const a = document.querySelector('a[href*="/video/"]');
    return { author: t('[data-e2e="video-author-uniqueid"]') || t('[data-e2e="browse-username"]'), caption: t('[data-e2e="video-desc"]') || t('[data-e2e="browse-video-desc"]'), href: a?.href || '' };
  }).catch(() => ({ author: '', caption: '', href: '' }));
  const url = (v.href || page.url()).split('?')[0];
  const isNiche = v.caption && words.test(`${v.caption} ${v.author}`);
  if (isNiche && !isOwn(v.author, v.caption) && /\/video\//.test(url) && !db.items.some((x) => x.url === url) && !found.some((x) => x.url === url)) {
    if (!(await watchFully(page))) { await page.keyboard.press('ArrowDown'); await sleep(rand(2500, 5000)); continue; }
    const it = { id: `${Date.now().toString(36)}${k}`, author: v.author, caption: v.caption, url, status: 'new', liked: false, at: new Date().toISOString() };
    // Likes: a few a day, only some videos, never in a row (user: few per day at random times).
    // Auto runs (user, 2026-12-07) like every video they fully watched, up to niche.autoPerDay (default 9).
    const cap = auto ? Number(nc.autoPerDay ?? 9) : Number(nc.likesPerDay ?? 3);
    if ((db.likes[today()] || 0) < cap && Math.random() < (auto ? 1 : 0.35)) {
      try { if (!(await likeCurrent(page))) throw new Error('no single like button on screen'); it.liked = true; db.likes[today()] = (db.likes[today()] || 0) + 1; await sleep(rand(1500, 4000)); } catch {}
    }
    found.push(it);
    log(`saved ${v.author}: ${v.caption.slice(0, 60)}`);
  } else await sleep(rand(3000, 8000)); // skipped quickly, like a real scroll
  await page.keyboard.press('ArrowDown');
  await sleep(rand(2500, 5000));
}
// Items handled during an auto scroll already have their comment; the rest get suggested comments now.
const todo = found.filter((x) => !x.handled);
const cs = todo.length ? await writeComments(todo) : [];
todo.forEach((it, i) => { it.comment = fit(cs.find((c) => Number(c.i) === i)?.comment); it.status = it.comment ? 'pending' : 'nocomment'; });
found.forEach((it) => { delete it.handled; });
db.items.push(...found);
save();
// Auto mode (user, 2026-12-07: comments need no approval "as long as [it] finishes the video first"):
// posts without asking, at most niche.commentsPerDay (default 9) a day. The video still open was just
// watched fully, so it is commented on at once; any other one is opened and watched fully again first.
if (auto && nc.autoComment !== false) {
  for (const it of found.filter((x) => x.status === 'pending')) {
    if ((db.comments[today()] || 0) >= Number(nc.commentsPerDay ?? 9)) break;
    try {
      if (page.url().split('?')[0] !== it.url) { await page.goto(it.url, { waitUntil: 'domcontentloaded' }); await sleep(rand(2000, 4000)); if (!(await watchFully(page))) throw new Error('video did not play to the end'); }
      await sleep(rand(2000, 5000)); await typeComment(page, it.comment); it.status = 'posted'; it.postedAt = new Date().toISOString(); db.comments[today()] = (db.comments[today()] || 0) + 1; save(); } catch (e) { it.error = e.message; }
    await sleep(rand(30000, 90000));
  }
  save();
}
console.log(`RESULT: ${JSON.stringify({ ok: true, found })}`);
process.exit(0);
