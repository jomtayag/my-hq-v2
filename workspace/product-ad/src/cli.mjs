#!/usr/bin/env node
// product-ad CLI. Run from workspace/product-ad:  node src/cli.mjs <command> ...
import fs from 'node:fs';
import os from 'node:os';
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import path from 'node:path';
import {
  ROOT, loadConfig, jobDir, loadJobState, saveJobState, loadLedger, saveLedger,
  pickAccount, spend, markExhausted, markNewUi, readJson, writeJson
} from './state.mjs';
import { validatePlan, buildPrompt, chooseMode, isSensitive, adVoice } from './prompts.mjs';
import { jobBuild, lockPlan, withBuild } from './build.mjs';
import { cleanPost, innerShirtCaption } from './post.mjs';
import { launchChrome, attach, showWindow } from './chrome.mjs';
import { fillTikTok, fillTikTokPhotos, submitSchedule, saveDraft, showcaseProducts } from './tiktok.mjs';
import { postYouTube, postInstagram, postFile, platformCaption } from './social.mjs';
import {
  openFlow, readBalance, newProject, openProject, attachVoice, detachVoices, renameProject, renameTile, generateImage, startAndWaitImage, applySettings, attachIngredients, attachStartFrame, typePrompt,
  generateAndDownload, downloadTile, waitNewestVideo, CreditError, FlowError, NewUiError
} from './flow.mjs';
import { extractLastFrame, extractQaFrames, pickMusic, assemble, probeDuration, stillClip, startCut, addDisclaimer, addTextOverlay, muteAudio, shiftDown, watermark, wmLines, handleFor } from './media.mjs';
import { keepRanges, keptSeconds } from './cuts.mjs';
import { uploadToFolder, ensureFolder } from './drive.mjs';
import { productTitle, baseName, assetName, adNumber } from './naming.mjs';

// True when TikTok Studio > Posts lists a post whose caption starts like this one; null if the page did not load.
async function listedInStudio(page, caption) {
  // 2026-12-05 (user: "exercise being scheduled twice in tiktok"): compare letters and digits only, so
  // emoji, punctuation or line breaks shown differently in Studio no longer hide a post that is there.
  const norm = (t) => String(t || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
  const want = norm(caption).slice(0, 24);
  if (!want) return null;
  for (let i = 0; i < 2; i++) {
    await page.goto('https://www.tiktok.com/tiktokstudio/content', { waitUntil: 'domcontentloaded' }).catch(() => {});
    await page.waitForTimeout(12000);
    let text = (await page.evaluate(() => document.body.innerText).catch(() => '')).replace(/\s+/g, ' ');
    if (!/Posts/.test(text)) continue;
    if (norm(text).includes(want)) return true;
    // 2026-12-06 (user: Nature beach escape "not in TikTok Studio" but it was): Posts lists the latest
    // schedule date first and loads ~8 rows; a post for an earlier day sits further down. Scroll the list.
    // Small steps: the list only keeps the rows on screen, so big jumps skip rows (Dec 10 -> Nov 26).
    for (let k = 0, same = 0; k < 80; k++) {
      await page.mouse.move(800, 600);
      await page.mouse.wheel(0, 700);
      await page.waitForTimeout(1200);
      const more = (await page.evaluate(() => document.body.innerText).catch(() => '')).replace(/\s+/g, ' ');
      if (norm(more).includes(want)) return true;
      if (more === text) { if (++same >= 3) break; } else same = 0; // 3 still steps: the end of the list
      text = more;
    }
    if (i === 1) return false;
  }
  return null;
}

const cfg = loadConfig();

// The video to publish: the CapCut export, else the ffmpeg MP4. Products about sensitive body
// conditions (acne, spots, whitening, hair loss...) get "Individual results may vary." burned
// into the last 3 seconds (<base>-safe.mp4, rebuilt when the source is newer).
function pickFinal(dir, base, plan) {
  // The newer of the two: a re-edit with hand-made cuts must win over an older CapCut export.
  const src = [path.join(dir, 'final', `${base}-capcut.mp4`), path.join(dir, 'final', `${base}.mp4`)].filter((f) => fs.existsSync(f))
    .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0];
  if (!src) return src;
  let out = src;
  if (isSensitive(plan)) {
    const safe = path.join(dir, 'final', `${base}-safe.mp4`);
    if (!fs.existsSync(safe) || fs.statSync(safe).mtimeMs < fs.statSync(src).mtimeMs) {
      log(`adding the "Individual results may vary." end card (${path.basename(src)} -> ${path.basename(safe)})`);
      addDisclaimer(src, safe);
    }
    out = safe;
  }
  // The user's product text (state.json "overlay": lines, user 2026-12-01) -> <base>-text.mp4.
  let lines = [];
  try { lines = JSON.parse(fs.readFileSync(path.join(dir, 'state.json'), 'utf8')).overlay || []; } catch {}
  // A t-shirt is added under the product for modesty, so the buyer must know it is not sold with it
  // (user, 2026-12-02: "add 'inner shirt not included'").
  // "Inner shirt not included" goes in the CAPTION only, never on the video (user, 2026-12-02).
  lines = lines.filter((l) => !/inner shirt/i.test(l));
  if (lines.length) {
    const txt = path.join(dir, 'final', `${base}-text.mp4`);
    // Remade when the video is newer or the text changed (the lines are kept next to it).
    const sig = path.join(dir, 'final', `${base}-text.json`), same = (() => { try { return fs.readFileSync(sig, 'utf8') === JSON.stringify(lines); } catch { return false; } })();
    if (!fs.existsSync(txt) || fs.statSync(txt).mtimeMs < fs.statSync(out).mtimeMs || !same) {
      fs.writeFileSync(sig, JSON.stringify(lines));
      log(`adding the product text overlay (${path.basename(out)} -> ${path.basename(txt)})`);
      addTextOverlay(out, txt, lines);
    }
    out = txt;
  }
  // No speech in the ad (state.json "mute", modelled clothes): Flow's sound effects removed.
  let mute = false;
  try { mute = JSON.parse(fs.readFileSync(path.join(dir, 'state.json'), 'utf8')).mute === true; } catch {}
  if (mute) {
    const m = path.join(dir, 'final', `${base}-silent.mp4`);
    if (!fs.existsSync(m) || fs.statSync(m).mtimeMs < fs.statSync(out).mtimeMs) {
      log(`removing Flow's sound effects (${path.basename(out)} -> ${path.basename(m)})`);
      muteAudio(out, m);
    }
    out = m;
  }
  return out;
}

function checkSpeech(file, expected) {
  if (!String(expected || '').trim()) return { ok: true, silent: true, words: [], problems: [] }; // a "model" clip has no words
  try {
    const out = execFileSync('python', [path.join(ROOT, 'src', 'speech_check.py'), file, expected], { encoding: 'utf8', timeout: 600000 });
    return JSON.parse(out.trim().split(/\r?\n/).pop());
  } catch (e) {
    return { ok: false, problems: [`speech check failed: ${e.message.split(/\r?\n/)[0]}`] };
  }
}
// Dead air: per clip, the ranges to keep (speech plus a short breath), from word timings.
// Word timings come from the speech check; clips checked before timings existed are
// transcribed again here (free, local). Off when config assembly.cutDeadAir is false.
function deadAirCuts(job, st, clips) {
  if (cfg.assembly.cutDeadAir === false) return null;
  const plan = loadPlan(job);
  const keep = clips.map((file, i) => {
    const c = st.clips[i + 1];
    if (!c.speech?.words) c.speech = checkSpeech(file, plan.clips[i].dialogue);
    // Only talking clips lose dead air; a voice-over or modelling clip is the scene itself, so cutting
    // pauses would make the picture jump. A voice-over clip ends a beat after the last word.
    const mode = adVoice(plan.clips[i]), dur = probeDuration(file), w = c.speech.words || [];
    // A demo clip (planned shots: her, the product in use, the pet) keeps its whole picture: cutting
    // its silent parts dropped the product shots (user, 2026-11-29: "make it complete in the final video").
    const demoClip = Array.isArray(plan.clips[i].shots) && plan.clips[i].shots.length > 0;
    const r = mode === 'lipsync' && !demoClip ? keepRanges(w, dur) : [[0, mode === 'voiceover' && w.length ? Math.min(dur, Number((w[w.length - 1].e + 1.2).toFixed(3))) : dur]];
    // Never show a reference-image flash at the start of a clip (see startCut).
    if (c.startCut > 0) r[0][0] = Math.max(r[0][0], Number((c.startCut + 0.05).toFixed(3)));
    // cutOut: stumbles to remove for free in the edit, e.g. [[3.90, 4.46]] (seconds in the clip).
    let out = r;
    for (const [a, b] of c.cutOut || []) {
      out = out.flatMap(([s, e]) => (b <= s || a >= e ? [[s, e]] : [...(a > s ? [[s, a]] : []), ...(b < e ? [[b, e]] : [])]));
    }
    return out;
  });
  saveJobState(job, st);
  keep.forEach((r, i) => log(`clip ${i + 1}: keeping ${keptSeconds(r).toFixed(1)}s of ${probeDuration(clips[i]).toFixed(1)}s (${r.map(([a, b]) => `${a}-${b}`).join(', ')})`));
  return keep;
}

// Thumbnail intro: the chosen thumbnail (st.thumbPick, default 1) as a silent still clip.
function thumbIntro(dir, st, base) {
  const seconds = cfg.assembly.thumbIntroSeconds ?? 1.5;
  const pick = st.thumbPick ?? 1;
  const img = st.thumbs?.[pick]?.file;
  if (!seconds || !pick || !img || !fs.existsSync(img)) return null;
  const file = stillClip(img, seconds, path.join(dir, 'final', `${base}-intro.mp4`), cfg.assembly);
  return { pick, seconds, file };
}

// Stumbles (repeated word, restart, stutter, repeated sentence) as the only problem are cut out
// in the edit (MP4 and CapCut) instead of paying for a redo.
function speechSummary(n, speech) {
  if (speech.ok) return `clip ${n} speech OK (ends ${speech.end}s)`;
  if (speech.fixableByCut) return `clip ${n}: stumble cut out in the edit, no redo needed (${speech.problems.join('; ')}; cut ${JSON.stringify(speech.cuts)})`;
  return `clip ${n} SPEECH PROBLEMS: ${speech.problems.join('; ')}`;
}

const [cmd, ...args] = process.argv.slice(2);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...m) => console.log(`[${new Date().toLocaleTimeString()}]`, ...m);
const die = (m) => { console.error(`ERROR: ${m}`); process.exit(1); };

// The product link for Instagram/YouTube captions, only for posts with a TikTok basket or a real
// product link: the link the user gave, else the Showcase product's public page (its ID from the
// TikTok post, else matched by name in showcase.json). null = no link (generic CTA).
function productLinkFor(job, st) {
  const web = readJson(path.join(jobDir(job), 'web.json'), {});
  const url = String(web.productLink?.url || '');
  // A long saved link (a login redirect or share link with tracking) becomes the short product page.
  const inUrl = /product(?:\/|%2F)(\d{15,20})/i.exec(url);
  if (inUrl && (url.length > 120 || /login/.test(url))) return `https://www.tiktok.com/view/product/${inUrl[1]}`;
  if (/^https?:\/\//.test(url)) return url;
  if (!st.tiktok?.productLinked) return null;
  let id = st.tiktok.productId || '';
  if (!id) {
    const rows = readJson(path.join(ROOT, 'showcase.json'), {}).products || [];
    const names = [st.tiktok.product, web.productLink?.name].filter(Boolean).map((n) => String(n).replace(/\s*(\.\.\.|…)\s*$/, '').toLowerCase());
    const hit = rows.find((r) => names.some((n) => r.name.toLowerCase() === n))
      || rows.find((r) => names.some((n) => r.name.toLowerCase().startsWith(n) || n.startsWith(r.name.toLowerCase())));
    id = hit?.id || '';
  }
  return id ? `https://www.tiktok.com/view/product/${id}` : null;
}

function needJob(job) {
  if (!job) die('job name required');
  if (!fs.existsSync(jobDir(job))) die(`job "${job}" not found in jobs/`);
  return jobDir(job);
}

// products.json: one entry per product key: Flow project per account + its ads.
const PRODUCTS = path.join(ROOT, 'products.json');
const loadProducts = () => readJson(PRODUCTS, {});
const saveProducts = (reg) => writeJson(PRODUCTS, reg);

// Names: see naming.mjs (bpmao-prod1-vid1, bpmao-prod1-vid1-lf, char-1, prod1).
function namesFor(plan, job, productKey) {
  const reg = loadProducts();
  const entry = reg[productKey] = reg[productKey] || { projects: {}, ads: {} };
  // The colour in the file names (user, 2026-12-02), for ads created from now on (web.json nameColour).
  const nc = readJson(path.join(jobDir(job), 'web.json'), {}).nameColour;
  const base = baseName(plan, entry, job) + (nc ? `-${nc}` : '');
  saveProducts(reg);
  return { base, vid: (n) => `${base}-vid${n}`, lf: (n) => `${base}-vid${n}-lf` };
}
function assetFor(productKey, kind, file) {
  const reg = loadProducts();
  const entry = reg[productKey] = reg[productKey] || { projects: {}, ads: {} };
  const name = assetName(entry, kind, file);
  saveProducts(reg);
  return name;
}

function loadPlan(job) {
  const plan = readJson(path.join(jobDir(job), 'prompts.json'), null);
  if (!plan) die('prompts.json missing or invalid JSON');
  const errors = validatePlan(plan, cfg);
  if (errors.length) die(`prompts.json is not valid:\n - ${errors.join('\n - ')}`);
  return lockPlan(plan, jobBuild(ROOT, job)); // the character's body build wins over the plan's wording
}

const commands = {
  // init <job> <character.png> <product.png> [--product <product-key>]
  // Ads for the same product share the product key, and with it the Flow project per account.
  init(job, character, product, ...rest) {
    if (!job || !character || !product) die('usage: init <job> <character-image> <product-image> [--product <product-key>]');
    const productKey = rest.includes('--product') ? rest[rest.indexOf('--product') + 1] : job;
    const reg = loadProducts();
    const past = Object.entries(reg[productKey]?.ads || {}).map(([j]) => j);
    const dir = jobDir(job);
    fs.mkdirSync(path.join(dir, 'input'), { recursive: true });
    const ext = (f) => path.extname(f).toLowerCase() || '.png';
    fs.copyFileSync(character, path.join(dir, 'input', `character${ext(character)}`));
    fs.copyFileSync(product, path.join(dir, 'input', `product${ext(product)}`));
    if (!fs.existsSync(path.join(dir, 'brief.md'))) {
      fs.writeFileSync(path.join(dir, 'brief.md'), '# Brief\n\nProduct name:\nProblem it solves:\nTop 3 benefits:\nPromo (price, discount, freebie, deadline):\nCTA (where to buy):\n');
    }
    saveJobState(job, { createdAt: new Date().toISOString(), product: productKey, promptsApproved: false, clips: {} });
    reg[productKey] = reg[productKey] || { projects: {}, ads: {} };
    const no = adNumber(reg[productKey], job);
    saveProducts(reg);
    log(`Job ready: ${dir} (product "${productKey}", ad ${no}: files will be named <initials>-prod${no}-vid1 ...)`);
    if (past.length) log(`Earlier ads for this product (use different scenes and dialogue): ${past.map((j) => `jobs/${j}/prompts.json`).join(', ')}`);
  },

  // login <account>: opens that account's Chrome so the user can sign in by hand.
  async login(account) {
    if (!['main', 'tiktok', 'instagram', 'youtube', 'vidogrid'].includes(account) && !cfg.accounts.some((a) => a.id === account)) die(`unknown account; use one of: ${cfg.accounts.map((a) => a.id).join(', ')}, vidogrid`);
    const port = await launchChrome(cfg, account, account === 'tiktok' ? cfg.tiktok.uploadUrl : account === 'instagram' ? 'https://www.instagram.com/' : account === 'youtube' ? 'https://studio.youtube.com/' : account === 'main' ? 'https://drive.google.com/' : account === 'vidogrid' ? 'https://vidogrid.ai/auth/login' : cfg.flowUrl);
    log(`Chrome for ${account} is open (port ${port}). Sign in to Google and open Flow once, then close the window or leave it open.`);
  },

  // prompts <job>: validate prompts.json and write the 3 final prompts.
  prompts(job) {
    const dir = needJob(job);
    const plan = loadPlan(job);
    const text = plan.clips.map((_, i) => `===== CLIP ${i + 1} (${plan.clips[i].beat}) =====\n${buildPrompt(plan, i, { frames: chooseMode(plan, i, cfg.chainMode) === 'Frames', pet: loadJobState(job).pet, full: cfg.promptStyle === 'full' })}` + `
(mode: ${chooseMode(plan, i, cfg.chainMode)}, product: ${plan.clips[i].product})`).join('\n\n');
    fs.writeFileSync(path.join(dir, 'prompts.txt'), text);
    console.log(text);
  },

  // approve <job>: user said yes to the prompts; credits may now be spent.
  approve(job) {
    needJob(job); loadPlan(job);
    const st = loadJobState(job);
    st.promptsApproved = true; st.approvedAt = new Date().toISOString();
    saveJobState(job, st);
    log('Prompts approved. Run: node src/cli.mjs generate ' + job);
  },

  // generate <job> [--only N]: makes the missing clips, chaining last frames.
  async generate(job, ...rest) {
    const dir = needJob(job);
    const plan = loadPlan(job);
    const st = loadJobState(job);
    const productKey = st.product || job;
    const dryRun = rest.includes('--dry-run');
    // --account accN: use this account (while it has credits); else stay on the ad's account.
    const forced = rest.includes('--account') ? rest[rest.indexOf('--account') + 1] : null;
    if (!st.promptsApproved && !dryRun) die('prompts not approved yet (run approve after the user says yes)');
    const only = rest.includes('--only') ? Number(rest[rest.indexOf('--only') + 1]) : null;
    const input = (name) => {
      const f = fs.readdirSync(path.join(dir, 'input')).find((x) => x.startsWith(name + '.'));
      if (!f) die(`input/${name}.* missing`);
      return path.join(dir, 'input', f);
    };
    const names = namesFor(plan, job, productKey);
    // A pet character in the ad (input/pet.*): the last ingredient.
    const petFile = st.pet && fs.readdirSync(path.join(dir, 'input')).find((f) => f.startsWith('pet.'));
    // Extra references for clip 1 (pet photo + place/user references): Flow gets at most 3 images
    // (character, product, one more), so several extras are merged side by side into one image.
    // Later clips start from the previous last frame, which already shows the place and the pet.
    const extras = [...(petFile ? [{ file: path.join(dir, 'input', petFile), label: `her pet ${st.pet.name}` }] : []),
      ...(st.refs || []).filter((r) => fs.existsSync(path.join(dir, 'input', r.file))).map((r) => ({ file: path.join(dir, 'input', r.file), label: r.label }))];
    let sceneRef = null;
    if (extras.length === 1) sceneRef = extras[0].file;
    if (extras.length > 1) {
      sceneRef = path.join(dir, 'input', 'scene-ref.jpg');
      const ins = extras.flatMap((x) => ['-i', x.file]);
      const fc = extras.map((_, k) => `[${k}:v]scale=-2:720,setsar=1[v${k}]`).join(';') + ';' + extras.map((_, k) => `[v${k}]`).join('') + `hstack=inputs=${extras.length}`;
      execFileSync('ffmpeg', ['-y', '-v', 'error', ...ins, '-filter_complex', fc, '-frames:v', '1', '-q:v', '2', sceneRef]);
    }
    const sceneLabels = extras.map((x) => x.label);
    // The place references alone (no pet: the pet photo is its own image now), merged if several.
    const places = (st.refs || []).filter((r) => fs.existsSync(path.join(dir, 'input', r.file))).map((r) => path.join(dir, 'input', r.file));
    let placeRef = places[0] || null;
    if (places.length > 1) {
      placeRef = path.join(dir, 'input', 'place-ref.jpg');
      const fc = places.map((_, k) => `[${k}:v]scale=-2:720,setsar=1[v${k}]`).join(';') + ';' + places.map((_, k) => `[v${k}]`).join('') + `hstack=inputs=${places.length}`;
      execFileSync('ffmpeg', ['-y', '-v', 'error', ...places.flatMap((f) => ['-i', f]), '-filter_complex', fc, '-frames:v', '1', '-q:v', '2', placeRef]);
    }
    const ledger = loadLedger(cfg);
    let session = null; // { account, browser, context }
    const tried = new Set(); // accounts that ran out of credits in this run
    let generatedThisRun = 0;
    // Video source (user, 2026-12-09): "flow" (Google Flow accounts) or "vidogrid" (VidoGrid Muse AI,
    // one account). Per ad: --engine vidogrid, or "engine" in the job state. With config
    // vidogrid.fallback (default on), a Flow ad whose accounts are all out of credits goes to VidoGrid.
    const engine = rest.includes('--engine') ? rest[rest.indexOf('--engine') + 1] : (st.engine || 'flow');
    if (!['flow', 'vidogrid'].includes(engine)) die(`unknown engine "${engine}" (use flow or vidogrid)`);
    if (rest.includes('--engine')) { st.engine = engine; saveJobState(job, st); }
    const vgFallback = cfg.vidogrid?.fallback !== false;
    // One clip on VidoGrid: Muse takes one image as the start frame (the previous clip's last frame,
    // else the character photo) and the frames-style prompt (it names "the start frame", no image numbers).
    const vgGenerate = async (n, i, prevFrame, shortPrompt, fallback = false) => {
      const { makeClip, fetchNewest, VidogridQuotaError } = await import('./vidogrid.mjs');
      const out = path.join(dir, 'cache', `${names.vid(n)}.mp4`);
      const image = prevFrame || input('character');
      const prompt = shortPrompt || buildPrompt(plan, i, { frames: true, pet: st.pet || null, full: cfg.promptStyle === 'full' });
      const pending = st.clips[n]?.vidogridPending;
      log(pending ? `clip ${n}: already generated on VidoGrid; fetching it (no new generation)` : `clip ${n}: VidoGrid (Muse AI) from ${prevFrame ? 'the last frame of clip ' + i : 'the character photo'}`);
      try {
        const r = pending ? await fetchNewest(cfg, { prompt: pending.prompt, outFile: out, log })
          : await makeClip(cfg, { image, prompt, outFile: out, aspect: cfg.flowSettings.aspect, shot: path.join(dir, 'prompt-shots', `${names.vid(n)}-vidogrid.png`), log });
        if (r.quota) log(`VidoGrid free quota before this clip: ${r.quota.left}/${r.quota.total}`);
        const lastFrame = extractLastFrame(out, path.join(dir, 'frames', `${names.lf(n)}.png`));
        const qa = extractQaFrames(out, path.join(dir, 'qa'), names.vid(n));
        const speech = checkSpeech(out, plan.clips[i].dialogue);
        const sc = startCut(out);
        log(speechSummary(n, speech));
        st.clips[n] = { done: true, engine: 'vidogrid', vidogridUuid: r.uuid, lastFrame, qa, speech, startCut: sc,
          cutOut: speech.fixableByCut ? speech.cuts : undefined, account: 'vidogrid', at: new Date().toISOString() };
        saveJobState(job, st);
        log(`clip ${n} done on VidoGrid (${r.uuid}), saved to cache/${names.vid(n)}.mp4`);
      } catch (e) {
        // Generate was clicked: the video is on VidoGrid. Resume fetches it instead of generating again.
        const keep = e.afterClick ? { vidogridPending: { prompt: prompt.slice(0, 200), at: new Date().toISOString() } } : {};
        st.clips[n] = { ...(st.clips[n] || {}), ...keep, error: e.message, at: new Date().toISOString() };
        saveJobState(job, st);
        // As a fallback, keep the Flow wording so the website still offers its photo post instead.
        if (e instanceof VidogridQuotaError && fallback) die(`no account has ${cfg.creditsPerClip} credits left, and ${e.message}. Clip ${n} is not done.`);
        if (e instanceof VidogridQuotaError) die(`clip ${n}: ${e.message}. Clip ${n} is not done; run generate again after the reset, or with --engine flow.`);
        die(`clip ${n} failed on VidoGrid: ${e.message}${e.afterClick ? ' (it was generated: Resume fetches it from VidoGrid History, no new generation)' : ''}`);
      }
    };
    if (engine === 'vidogrid') log('video source: VidoGrid (Muse AI)');

    for (let i = 0; i < plan.clips.length; i++) {
      const n = i + 1;
      if (only && only !== n) continue;
      if (st.clips[n]?.done && !only) { log(`clip ${n} already done, skipping`); continue; }
      if (st.clips[n]?.pendingFetch && engine === 'vidogrid' && !dryRun) die(`clip ${n} was already generated in Flow on ${st.clips[n].pendingFetch.account}; fetch it with --engine flow first`);
      // A clip generated earlier but never fetched (window closed, download failed): fetch it, never regenerate.
      if (st.clips[n]?.pendingFetch && !dryRun) {
        const pf = st.clips[n].pendingFetch;
        log(`clip ${n}: already generated in Flow on ${pf.account}; fetching it (no credits)`);
        await session?.browser.close().catch(() => {}); session = null;
        await commands.adopt(job, String(n), pf.account, 'newest');
        Object.assign(st, loadJobState(job));
        generatedThisRun++;
        continue;
      }

      // Upload copies carry the Flow names (char-1, prod1, bpmao-prod1-vid1-lf), so an image
      // already in the project is found by name and attached instead of uploaded again.
      const tmpDir = path.join(dir, 'upload');
      fs.mkdirSync(tmpDir, { recursive: true });
      const named = (src, name) => {
        const dst = path.join(tmpDir, `${name}${path.extname(src)}`);
        fs.copyFileSync(src, dst);
        return dst;
      };
      // A timeSkip clip starts later in time, so the previous last frame is not used.
      const prevFrame = i > 0 && !plan.clips[i].timeSkip ? st.clips[i]?.lastFrame : null;
      if (i > 0 && plan.clips[i].timeSkip && !st.clips[i]?.done && !dryRun) die(`clip ${i} must be done before clip ${n}`);
      if (i > 0 && !plan.clips[i].timeSkip && !prevFrame && !dryRun) die(`clip ${i} must be done before clip ${n} (needs its last frame)`);
      const useFrames = !!prevFrame && chooseMode(plan, i, cfg.chainMode) === 'Frames';
      const startFrame = useFrames ? named(prevFrame, names.lf(i)) : null;
      // The user's way (2026-11-27, from the prompt they wrote in Flow by hand): separate images in
      // this order: the last frame (later clips), the product, the pet photo, the place (clip 1),
      // the character last. The simple prompt names each one by its number ("Cali (3rd image)").
      const imgs = {};
      const ingredients = [];
      const addImg = (role, file) => { ingredients.push(file); imgs[role] = ingredients.length; };
      if (!useFrames) {
        if (prevFrame) addImg('last', named(prevFrame, names.lf(i)));
        if (plan.clips[i].product !== 'hidden') addImg('product', named(input('product'), assetFor(productKey, 'prod', input('product'))));
        if (petFile) addImg('pet', named(path.join(dir, 'input', petFile), `pet-${st.pet.id || 'pet'}`));
        if (i === 0 && placeRef) addImg('place', named(placeRef, `${names.base}-place`));
        addImg('character', named(input('character'), assetFor(productKey, 'char', input('character'))));
      }
      // Short slash prompt (user, 2026-12-08; web/runner.mjs writeShortPrompt): only her photo and the
      // product photo, in that order, and flow-short.txt as the whole prompt.
      const shortFile = path.join(dir, 'flow-short.txt');
      const shortPrompt = i === 0 && !useFrames && fs.existsSync(shortFile) ? fs.readFileSync(shortFile, 'utf8').trim() : '';
      if (shortPrompt) {
        const ch = ingredients[imgs.character - 1], pr = imgs.product ? ingredients[imgs.product - 1] : null;
        ingredients.length = 0; ingredients.push(ch, ...(pr ? [pr] : []));
        log('clip 1: short slash prompt (flow-short.txt) with only her photo and the product photo');
      }

      if (generatedThisRun > 0) {
        const wait = cfg.delayChoicesSeconds[Math.floor(Math.random() * cfg.delayChoicesSeconds.length)];
        log(`waiting ${wait}s before the next generation`);
        await sleep(wait * 1000);
      }

      if (engine === 'vidogrid') {
        if (dryRun) { log(`DRY RUN clip ${n}: would go to VidoGrid (Muse AI). Nothing generated.`); return; }
        await session?.browser.close().catch(() => {}); session = null;
        await vgGenerate(n, i, prevFrame, shortPrompt);
        generatedThisRun++;
        continue;
      }

      for (;;) {
        // One account at a time, starting with the last used one (user, 2026-11-25).
        let acc = null;
        if (session && !tried.has(session.account) && !ledger[session.account]?.exhausted && ledger[session.account]?.remaining >= cfg.creditsPerClip) acc = cfg.accounts.find((x) => x.id === session.account);
        else {
          if (session) { await session.browser.close().catch(() => {}); session = null; }
          const { findAccount } = await import('./sync.mjs');
          const got = await findAccount(cfg, ledger, log, { prefer: forced || null, skip: tried });
          if (got) ({ acc, session } = got);
        }
        if (!acc) {
          saveJobState(job, st);
          // Exit 75: the shared account is out of credits while other ads use it; the studio waits
          // for them to finish, then runs this again and the account switch can happen.
          if (process.env.PA_FLOW_PEERS === '1') { console.error(`WAIT-ACCOUNT: the shared account is out of credits; waiting for the other ads to finish before switching accounts`); process.exit(75); }
          // Every Flow account is out of credits: this clip goes to VidoGrid (user, 2026-12-09). When
          // VidoGrid's free quota is used up too, vgGenerate stops the run with its own message.
          if (vgFallback && !dryRun) {
            log(`no Flow account has ${cfg.creditsPerClip} credits left; clip ${n} goes to VidoGrid`);
            await vgGenerate(n, i, prevFrame, shortPrompt, true);
            generatedThisRun++;
            break;
          }
          die(`no account has ${cfg.creditsPerClip} credits left. Clip ${n} is not done. Add an account in config.json (then login), or reset credits, and run generate again; it continues from clip ${n}.`);
        }

        log(`clip ${n}: using ${acc.id} (${ledger[acc.id].remaining} credits left by ledger)`);
        // Clips stay in Flow until all 3 are good. A temporary copy is only used to take the
        // last frame and run the checks, then deleted. `download` fetches the finals.
        // The one fetch from Flow: kept in cache/ (last frame, checks, and later the final edit reuse it).
        const out = path.join(dir, 'cache', `${names.vid(n)}.mp4`);
        fs.mkdirSync(path.dirname(out), { recursive: true });
        try {
          // One Flow project per product per account, named after the product; every ad,
          // clip and redo for that product goes into it.
          const page = await openFlow(session.context, cfg);
          const reg = loadProducts();
          const entry = reg[productKey] = reg[productKey] || { projects: {}, ads: {} };
          const known = entry.projects[acc.id];
          if (known && await openProject(page, known)) {
            log(`clip ${n}: continuing in the "${productTitle(plan)}" Flow project`);
          } else {
            await newProject(page);
            entry.projects[acc.id] = page.url();
            saveProducts(reg);
            log(`clip ${n}: new Flow project for this product: ${page.url()}`);
          }
          if (await renameProject(page, productTitle(plan))) log(`project named "${productTitle(plan)}"`);
          await applySettings(page, cfg, useFrames ? 'Frames' : 'Ingredients', path.join(dir, 'prompt-shots', `${names.vid(n)}-settings.png`)); // 2026-12-05, user: screenshot the Flow settings (ratio)
          const attached = useFrames ? await attachStartFrame(page, startFrame) : await attachIngredients(page, ingredients);
          // Same Flow voice in every clip of the ad (any account), so the voice-over never changes.
          // Library voice only when config useLibraryVoice is true; default: Flow's own voice (user, 2026-11-26).
          const voice = cfg.useLibraryVoice ? (plan.character.flowVoice || cfg.voices?.[plan.character.gender]) : null;
          if (voice && !useFrames && !['model', 'silent'].includes(adVoice(plan.clips[i]))) log(`voice ${voice}: ${await attachVoice(page, voice)}`);
          if (!voice) log(`library voice off (Flow default voice): ${await detachVoices(page, [plan.character.flowVoice, ...Object.values(cfg.voices || {}).filter((v) => typeof v === 'string' && !/\s/.test(v))])}`);
          log(`images: ${attached.join(', ')}`);
          await typePrompt(page, shortPrompt || buildPrompt(plan, i, { frames: !!useFrames, voice: !useFrames && voice, pet: st.pet || null, scene: cfg.promptStyle === 'full' && i === 0 && sceneRef && !useFrames ? sceneLabels : null, imgs, full: cfg.promptStyle === 'full' }), path.join(dir, 'prompt-shots', `${names.vid(n)}.png`)); // 2026-12-05, user: screenshot the Flow prompt
          log(`prompt screenshot: prompt-shots/${names.vid(n)}.png`);
          var res = await generateAndDownload(page, cfg, out, { dryRun });
          if (dryRun) { log(`DRY RUN clip ${n}: settings, uploads, prompt and 15-credit check OK. Nothing generated.`); await session.browser.close().catch(() => {}); return; }
          if (await renameTile(page, res.tile, names.vid(n))) { log(`video named "${names.vid(n)}"`); res.tile = names.vid(n); }
          else log(`could not rename the video; it keeps Flow's name "${res.tile}"`);
        } catch (e) {
          if (e instanceof CreditError || e instanceof NewUiError) {
            log(`${acc.id}: ${e instanceof NewUiError ? e.message : `out of credits (${e.message})`}; switching account`);
            if (e instanceof NewUiError) markNewUi(ledger, acc.id); else markExhausted(ledger, acc.id, e.message); tried.add(acc.id);
            saveLedger(ledger);
            await session.browser.close().catch(() => {}); session = null;
            continue;
          }
          if (e.afterClick) {
            // Generate was clicked: the video is (or will be) in Flow and the credits are spent.
            // Never generate it again; Resume fetches it from this account's project.
            spend(ledger, acc.id, cfg.creditsPerClip, `${job} clip ${n}`); saveLedger(ledger);
            st.account = acc.id;
            st.clips[n] = { ...(st.clips[n] || {}), pendingFetch: { account: acc.id, project: loadProducts()[productKey]?.projects?.[acc.id] }, error: e.message, at: new Date().toISOString() };
            saveJobState(job, st);
            await session?.browser.close().catch(() => {});
            die(`clip ${n} was generated in Flow but could not be fetched (${e.message}). Resume fetches that video; no new generation, no credits.`);
          }
          st.clips[n] = { ...(st.clips[n] || {}), error: e.message, at: new Date().toISOString() };
          saveJobState(job, st);
          await session?.browser.close().catch(() => {});
          die(`clip ${n} failed: ${e.message}`);
        }
        spend(ledger, acc.id, cfg.creditsPerClip, `${job} clip ${n}`); saveLedger(ledger);
        const lastFrame = extractLastFrame(out, path.join(dir, 'frames', `${names.lf(n)}.png`));
        const qa = extractQaFrames(out, path.join(dir, 'qa'), names.vid(n));
        const speech = checkSpeech(out, plan.clips[i].dialogue);
        const sc = startCut(out);
        if (sc) log(`clip ${n}: Flow opened on a reference image for ${sc}s; the edit starts after it`);
        log(speechSummary(n, speech));
        st.account = acc.id;
        st.clips[n] = { done: true, inFlow: true, tile: res?.tile, project: loadProducts()[productKey].projects[acc.id],
          lastFrame, qa, speech, startCut: sc, cutOut: speech.fixableByCut ? speech.cuts : undefined, account: acc.id, at: new Date().toISOString() };
        saveJobState(job, st);
        generatedThisRun++;
        log(`clip ${n} done in Flow: "${res?.tile}" (not downloaded)`);
        break;
      }
    }
    await session?.browser.close().catch(() => {});
    log('generation finished');
  },

  // check <job> <N>: transcribe clip N and compare with its dialogue (free, local).
  check(job, nStr) {
    const dir = needJob(job);
    const plan = loadPlan(job);
    const n = Number(nStr);
    const st = loadJobState(job);
    const cached = path.join(dir, 'cache', `${namesFor(plan, job, st.product || job).vid(n)}.mp4`);
    const file = [st.clips[n]?.file, cached].find((f) => f && fs.existsSync(f));
    if (!fs.existsSync(file)) die(`clip ${n} not found`);
    const speech = checkSpeech(file, plan.clips[n - 1].dialogue);
    if (st.clips[n]) { st.clips[n].speech = speech; if (speech.fixableByCut) st.clips[n].cutOut = speech.cuts; saveJobState(job, st); }
    log(speechSummary(n, speech));
    console.log(JSON.stringify(speech, null, 2));
  },

  // adopt <job> <N> <account> "<tile name>" [--spent]: use a video already in the product's Flow
  // project as clip N (e.g. after a failed download step, or one the user picked). --spent
  // records the 15 credits the generation used.
  async adopt(job, nStr, account, tileName, ...rest) { // eslint-disable-line
    const dir = needJob(job);
    const plan = loadPlan(job);
    const st = loadJobState(job);
    const n = Number(nStr);
    const project = loadProducts()[st.product || job]?.projects?.[account];
    if (!project || !tileName) die('usage: adopt <job> <N> <account> "<tile name>" [--spent]');
    const tmp = path.join(dir, 'cache', `${namesFor(plan, job, st.product || job).vid(n)}.mp4`);
    fs.mkdirSync(path.dirname(tmp), { recursive: true });
    const { browser, context } = await attach(cfg, account);
    const page = await openFlow(context, cfg);
    if (!(await openProject(page, project))) die('Flow project not found');
    // "newest" = the latest finished video in the project (used to fetch a clip whose download failed).
    if (tileName === 'newest') {
      tileName = await waitNewestVideo(page);
      log(`clip ${n}: newest video in the project is "${tileName}"`);
    }
    await downloadTile(page, tileName, tmp);
    const names = namesFor(plan, job, st.product || job);
    if (await renameTile(page, tileName, names.vid(n))) tileName = names.vid(n);
    await browser.close().catch(() => {});
    if (rest.includes('--spent')) { const l = loadLedger(cfg); spend(l, account, cfg.creditsPerClip, `${job} clip ${n}`); saveLedger(l); }
    const lastFrame = extractLastFrame(tmp, path.join(dir, 'frames', `${names.lf(n)}.png`));
    const qa = extractQaFrames(tmp, path.join(dir, 'qa'), names.vid(n));
    const speech = checkSpeech(tmp, plan.clips[n - 1].dialogue);
    const sc = startCut(tmp);
    st.clips[n] = { done: true, inFlow: true, tile: tileName, project, lastFrame, qa, speech, startCut: sc, cutOut: speech.fixableByCut ? speech.cuts : undefined, account, at: new Date().toISOString() };
    saveJobState(job, st);
    log(speechSummary(n, speech));
    log(`clip ${n} adopted from Flow: "${tileName}"`);
  },

  // thumbs <job> [--only K]: thumbnail images from jobs/<job>/thumbnails.json, made in Flow's
  // Image mode (Nano Banana, 0 credits) in the product's project, saved to thumbs/<base>-thumbK.
  async thumbs(job, ...rest) {
    const dir = needJob(job);
    const plan = loadPlan(job);
    const st = loadJobState(job);
    const productKey = st.product || job;
    const spec = readJson(path.join(dir, 'thumbnails.json'), null);
    if (!spec?.items?.length) die('thumbnails.json with "items" is required');
    // Checked before anything is sent to Flow:
    // - illness/medical words got "This generation might violate our policies" (LAGING SAKITIN SI BUNSO?);
    // - "si" goes only before a name ("si Bunso"); before a common noun it is "ang" ("ang anak").
    const thumbProblems = spec.items.flatMap((it, k) => {
      const all = `${(it.text || []).join(' ')} ${it.prompt}`;
      const out = [];
      const bad = all.match(/\b(sakit\w*|resistensya|immun\w*|sick\w*|ill|illness|disease|medicine|gamot|cure|fever|lagnat|hospital|ospital)\b/i);
      if (bad) out.push(`thumb ${k + 1}: "${bad[0]}" is an illness/medical word (Flow refuses these); describe the everyday problem instead`);
      if (isSensitive(plan) && /\b(pimples?|acne|tigyawat|spots?|scars?|wrinkles?|blemish\w*|bald\w*)\b/i.test(it.prompt)) out.push(`thumb ${k + 1}: do not show or point at the skin/hair condition (TikTok health and beauty rules); show her face clear and the problem only in the headline`);
      const si = (it.text || []).join(' ').match(/\bsi\s+(anak|baby|bata|mommy|mami|kids?)\b/i);
      if (si) out.push(`thumb ${k + 1}: "${si[0]}" is wrong Tagalog; use "ang ${si[1]}"`);
      return out;
    });
    if (thumbProblems.length) die(thumbProblems.join('\n'));
    const only = rest.includes('--only') ? Number(rest[rest.indexOf('--only') + 1]) : null;
    const names = namesFor(plan, job, productKey);
    // Thumbnails are Flow images: a clip made on VidoGrid has no Flow project, so use the first Flow
    // account of the ad, else any account that has this product's Flow project (2026-12-09).
    const projects = loadProducts()[productKey]?.projects || {};
    const flowAcc = Object.values(st.clips || {}).map((c) => c?.account).find((a) => cfg.accounts.some((x) => x.id === a));
    const account = flowAcc || Object.keys(projects).find((a) => cfg.accounts.some((x) => x.id === a)) || cfg.accounts[0].id;
    const project = projects[account];
    if (!project) die(`no Flow project for this product in ${account}`);
    const input = (n) => path.join(dir, 'input', fs.readdirSync(path.join(dir, 'input')).find((x) => x.startsWith(n + '.')));
    const refFile = (r) => {
      if (r === 'char') return [input('character'), assetFor(productKey, 'char', input('character'))];
      if (r === 'prod') return [input('product'), assetFor(productKey, 'prod', input('product'))];
      const m = r.match(/^lf(\d)$/);
      if (m && st.clips[m[1]]?.lastFrame) return [st.clips[m[1]].lastFrame, names.lf(Number(m[1]))];
      die(`unknown ref "${r}" (use char, prod, lf1, lf2, lf3)`);
    };
    const tmpDir = path.join(dir, 'upload');
    fs.mkdirSync(tmpDir, { recursive: true });
    const { browser, context } = await attach(cfg, account);
    const page = await openFlow(context, cfg);
    if (!(await openProject(page, project))) die('Flow project not found');
    st.thumbs = st.thumbs || {};
    for (const [k, item] of spec.items.entries()) {
      const no = k + 1;
      if (only && only !== no) continue;
      const files = (item.refs || spec.refs || ['char']).map((r) => {
        const [src, name] = refFile(r);
        const dst = path.join(tmpDir, `${name}${path.extname(src)}`);
        fs.copyFileSync(src, dst);
        return dst;
      });
      // A refused prompt (Flow: "try a different prompt") skips this thumbnail, not the rest.
      let tile;
      try {
        const { before } = await generateImage(page, { model: spec.model || 'Nano Banana Pro', aspect: spec.aspect || '9:16' });
        const attached = await attachIngredients(page, files);
        log(`thumb ${no}: images ${attached.join(', ')}`);
        await typePrompt(page, withBuild(item.prompt, jobBuild(ROOT, job)));
        tile = await startAndWaitImage(page, before);
      } catch (e) {
        if (!(e instanceof FlowError)) throw e;
        log(`thumb ${no} skipped: ${e.message} (reword it and run thumbs ${job} --only ${no})`);
        await page.keyboard.press('Escape').catch(() => {});
        continue;
      }
      const name = `${names.base}-thumb${no}`;
      const final = (await renameTile(page, tile, name)) ? name : tile;
      const tmp = path.join(dir, 'thumbs', `${name}.img`);
      await downloadTile(page, final, tmp);
      const head = fs.readFileSync(tmp).subarray(0, 4).toString('hex');
      const ext = head.startsWith('ffd8') ? '.jpg' : head.startsWith('89504e47') ? '.png' : '.webp';
      const out = tmp.replace(/\.img$/, ext);
      fs.renameSync(tmp, out);
      // TikTok crops covers to the center 3:4: move the headline below the hidden top band.
      const orig = out.replace(/(.w+)$/, '.orig$1');
      fs.copyFileSync(out, orig);
      shiftDown(orig, out);
      st.thumbs[no] = { title: item.title, text: item.text, tile: final, file: out, safe: 0.11, at: new Date().toISOString() };
      saveJobState(job, st);
      log(`thumb ${no} "${item.title}": ${out}`);
    }
    await browser.close().catch(() => {});
  },

  // thumbsafe <job> [--only K] [--shift 0.11]: moves thumbnail K (default all) down so the
  // headline clears TikTok's 3:4 cover crop (top ~13% hidden). Free, local, keeps <name>.orig.*;
  // always shifts from the original, so running it twice does not stack.
  thumbsafe(job, ...rest) {
    needJob(job);
    const st = loadJobState(job);
    const only = rest.includes('--only') ? Number(rest[rest.indexOf('--only') + 1]) : null;
    const frac = rest.includes('--shift') ? Number(rest[rest.indexOf('--shift') + 1]) : 0.11;
    for (const [k, t] of Object.entries(st.thumbs || {})) {
      if (only && Number(k) !== only) continue;
      const orig = t.file.replace(/(\.\w+)$/, '.orig$1');
      if (orig === t.file) die(`cannot name a backup for ${t.file}`);
      if (!fs.existsSync(orig)) fs.copyFileSync(t.file, orig);
      shiftDown(orig, t.file, frac);
      t.safe = frac; t.at = new Date().toISOString();
      log(`thumb ${k}: moved down ${Math.round(frac * 100)}% for the TikTok cover crop`);
    }
    saveJobState(job, st);
  },

  // redo <job> <N>: clears clip N (and the clips after it, since they chain from it).
  redo(job, nStr) {
    needJob(job);
    const n = Number(nStr);
    const total = loadPlan(job).clips.length;
    if (!(n >= 1 && n <= total)) die(`usage: redo <job> <1..${total}>`);
    const st = loadJobState(job);
    for (let k = n; k <= total; k++) delete st.clips[k];
    saveJobState(job, st);
    log(`clips ${n}-${total} cleared; run generate again (costs ${cfg.creditsPerClip * (total + 1 - n)} credits)`);
  },

  // download <job>: once all 3 clips are good, fetch them from Flow into clips/ (720p original).
  async download(job) {
    const dir = needJob(job);
    const st = loadJobState(job);
    const nums = loadPlan(job).clips.map((_, i) => i + 1);
    for (const n of nums) if (!st.clips[n]?.done) die(`clip ${n} is not done yet`);
    const names = namesFor(loadPlan(job), job, st.product || job);
    for (const n of nums) {
      const c = st.clips[n];
      const out = path.join(dir, 'clips', `${names.vid(n)}.mp4`);
      if (c.file && fs.existsSync(c.file)) { log(`clip ${n} already in clips/`); continue; }
      const cached = path.join(dir, 'cache', `${names.vid(n)}.mp4`);
      if (fs.existsSync(cached)) { fs.mkdirSync(path.dirname(out), { recursive: true }); fs.copyFileSync(cached, out); c.file = out; saveJobState(job, st); log(`clip ${n}: copied from cache (no second fetch)`); continue; }
      const { browser, context } = await attach(cfg, c.account);
      const page = await openFlow(context, cfg);
      if (!(await openProject(page, c.project))) die(`clip ${n}: Flow project not found (${c.project})`);
      await downloadTile(page, c.tile, out);
      await browser.close().catch(() => {});
      c.file = out;
      saveJobState(job, st);
      log(`clip ${n} downloaded: ${out}`);
    }
  },

  // assemble <job> [--thumb K | --no-thumb]: final MP4 with transitions and music from music/,
  // opening on the chosen thumbnail for config assembly.thumbIntroSeconds.
  assemble(job, ...rest) {
    const dir = needJob(job);
    const st = loadJobState(job);
    if (rest.includes('--no-thumb')) st.thumbPick = 0;
    else if (rest.includes('--thumb')) st.thumbPick = Number(rest[rest.indexOf('--thumb') + 1]);
    const clips = loadPlan(job).clips.map((_, i) => st.clips[i + 1]?.file);
    if (clips.some((c) => !c || !fs.existsSync(c))) die('all clips must be done first');
    // prompts.json "music": a file name in music/ (e.g. "chill-lofi.mp3"); otherwise a random track.
    const wanted = readJson(path.join(dir, 'prompts.json'), {})?.music;
    // "music": false or "none" = no background music (user, 2026-11-26).
    // All videos have no background music (user, 2026-11-27); config assembly.backgroundMusic true brings it back.
    const noMusic = wanted === false || wanted === 'none' || cfg.assembly.backgroundMusic !== true;
    const wantedPath = wanted && !noMusic ? path.join(ROOT, 'music', wanted) : null;
    if (wantedPath && !fs.existsSync(wantedPath)) die(`music "${wanted}" not found in music/`);
    // A re-edit keeps the track of the earlier edit (a random pick would change the song).
    const music = noMusic ? null : wantedPath || (st.final?.music && fs.existsSync(st.final.music) ? st.final.music : pickMusic(path.join(ROOT, 'music')));
    if (!music) log('no music in music/ â€” exporting without background music');
    const { base } = namesFor(loadPlan(job), job, st.product || job);
    const keep = deadAirCuts(job, st, clips);
    const intro = thumbIntro(dir, st, base);
    const res = assemble({
      clips: intro ? [intro.file, ...clips] : clips,
      keep: intro && keep ? [[[0, intro.seconds]], ...keep] : keep,
      joins: [...(intro ? [cfg.assembly.joins?.intro] : []), ...(cfg.assembly.joins?.clips || [])], matchFrom: intro ? 1 : 0,
      music, out: path.join(dir, 'final', `${base}.mp4`), a: cfg.assembly
    });
    { const h = handleFor(ROOT, job); if (watermark(res.out, cfg.assembly, cfg.watermark, h)) log(`watermark: ${wmLines(cfg.watermark, h).join(' / ')}`); }
    st.final = { ...res, music, keep, intro, at: new Date().toISOString() };
    saveJobState(job, st);
    log(`final video: ${res.out} (${res.seconds.toFixed(1)}s)${intro ? `, opens on thumb ${intro.pick} for ${intro.seconds}s` : ''}${music ? `, music: ${path.basename(music)}` : ''}`);
  },

  // capcut <job>: CapCut draft (3 clips, dissolve transitions, music) and opens CapCut.
  capcut(job) {
    const dir = needJob(job);
    const st = loadJobState(job);
    const clips = loadPlan(job).clips.map((_, i) => st.clips[i + 1]?.file);
    if (clips.some((c) => !c || !fs.existsSync(c))) die('all clips must be done first');
    const cc = cfg.capcut;
    if (!fs.existsSync(cc.builder)) die(`CapCut builder not found: ${cc.builder}`);
    const T = cfg.assembly.transitionSeconds;
    const tr = (j) => ({ name: j?.capcut || cc.transition, duration: j?.seconds || T });
    const music = cfg.assembly.backgroundMusic === true ? (st.final?.music || pickMusic(path.join(ROOT, 'music'))) : null;
    const name = namesFor(loadPlan(job), job, st.product || job).base;
    const plan = {
      name,
      canvas: { width: cfg.assembly.width, height: cfg.assembly.height, fps: 30 },
      capcut: true,
      // Same dead-air cuts as the MP4: each kept range is a piece; the transition sits
      // only where one clip hands over to the next.
      clips: [
        // Thumbnail intro first (same still clip as the MP4), then the cut clips.
        ...(st.final?.intro?.file && fs.existsSync(st.final.intro.file)
          ? [{ src: path.resolve(st.final.intro.file), in: 0, out: st.final.intro.seconds, transition: tr(cfg.assembly.joins?.intro) }]
          : []),
        ...deadAirCuts(job, st, clips).flatMap((ranges, i) => ranges.map(([s, e], k) => ({
          src: path.resolve(clips[i]), in: s, out: e,
          ...(i < clips.length - 1 && k === ranges.length - 1 ? { transition: tr(cfg.assembly.joins?.clips?.[i]) } : {})
        })))
      ],
      audio: music ? [{ src: path.resolve(music), role: 'music', start: 0, volume: cfg.assembly.musicVolume,
        gap_volume: 0.3, fade_in: 0.5, fade_out: 1.5, loop: true, track: 'music', duck: true }] : []
    };
    const planFile = path.join(dir, 'capcut-plan.json');
    writeJson(planFile, plan);
    const out = execFileSync(cc.python, [cc.builder, 'build', planFile], { cwd: path.dirname(cc.builder), encoding: 'utf8' });
    const m = out.match(/CapCut project: (.+)/);
    if (!m) die(`CapCut build gave no project:
${out}`);
    st.capcut = { draft: m[1].trim(), name, at: new Date().toISOString() };
    saveJobState(job, st);
    log(`CapCut draft "${name}": ${m[1].trim()}`);
    if (cc.openAfterBuild && fs.existsSync(cc.exe)) {
      spawn(cc.exe, [], { detached: true, stdio: 'ignore' }).unref();
      log('CapCut opened; the draft is in its project list.');
    }
  },

  // credits [sync | set <acc> <n> | reset <acc>]   sync = read the real balances from Flow
  async credits(action, acc, n) {
    const ledger = loadLedger(cfg);
    if (action === 'sync') {
      for (const a of cfg.accounts) {
        const s = await attach(cfg, a.id);
        const page = await openFlow(s.context, cfg).catch(() => null);
        const bal = page ? await readBalance(page) : null;
        await s.browser.close();
        if (bal === null) { log(`${a.id}: balance not shown (signed in?)`); continue; }
        ledger[a.id].remaining = bal;
        ledger[a.id].exhausted = bal < cfg.creditsPerClip;
        ledger[a.id].log.push({ at: new Date().toISOString(), note: `synced from Flow: ${bal}` });
      }
      saveLedger(ledger);
    }
    if (action === 'set' || action === 'reset') {
      if (!ledger[acc]) die('unknown account');
      ledger[acc].remaining = action === 'reset' ? cfg.creditsPerAccount : Number(n);
      ledger[acc].exhausted = false;
      ledger[acc].log.push({ at: new Date().toISOString(), note: `${action} to ${ledger[acc].remaining}` });
      saveLedger(ledger);
    }
    for (const a of cfg.accounts) {
      const e = ledger[a.id];
      console.log(`${a.id.padEnd(6)} ${String(e.remaining).padStart(3)} credits${e.exhausted ? '  (exhausted)' : ''}  ${a.label}`);
    }
  },

  // drive [job]: what goes to Google Drive (main account), one folder per product:
  //   <config drive.rootFolder>/<product title>/<code>-prodN.mp4
  // The CapCut export is the final video (else the ffmpeg MP4). Prints a JSON plan with each
  // file's sha256 so the agent uploads it through the Google Drive connector (the user approves
  // each upload there). Already uploaded files are skipped; record one with drive-done.
  drive(job) {
    const jobs = job ? [job] : fs.readdirSync(path.join(ROOT, 'jobs')).filter((j) => fs.existsSync(path.join(ROOT, 'jobs', j, 'state.json')));
    const plan = { account: cfg.drive?.account, rootFolder: cfg.drive?.rootFolder || 'Product Ads', rootFolderId: cfg.drive?.rootFolderId || null, products: [] };
    for (const j of jobs) {
      const dir = needJob(j);
      const st = loadJobState(j);
      const p = readJson(path.join(dir, 'prompts.json'), {}); // finished ad: no re-validation
      const { base } = namesFor(p, j, st.product || j);
      const pick = pickFinal(dir, base, readJson(path.join(dir, 'prompts.json'), {}));
      if (!pick) { log(`${j}: no final video yet, skipped`); continue; }
      const key = st.product || j;
      const reg = readJson(PRODUCTS, {})[key] || {};
      const sha = createHash('sha256').update(fs.readFileSync(pick)).digest('hex');
      const done = st.drive?.uploaded?.[`${base}.mp4`];
      plan.products.push({
        job: j, product: productTitle(p), folderId: reg.driveFolderId || null,
        file: { title: `${base}.mp4`, path: pick.replace(/\\/g, '/'), sha256: sha, mb: +(fs.statSync(pick).size / 1048576).toFixed(1),
          ref: `sha256:${sha}:${pick.replace(/\\/g, '/')}`, uploaded: done ? (done.sha256 === sha ? done.id : `changed since upload (${done.id})`) : null }
      });
    }
    console.log(JSON.stringify(plan, null, 2));
  },

  // drive-done <job> <driveFileId> [folderId]: records the upload (and the product folder).
  'drive-done'(job, id, folderId) {
    if (!id) die('usage: drive-done <job> <driveFileId> [folderId]');
    const dir = needJob(job);
    const st = loadJobState(job);
    const { base } = namesFor(readJson(path.join(dir, 'prompts.json'), {}), job, st.product || job);
    const pick = pickFinal(dir, base, readJson(path.join(dir, 'prompts.json'), {}));
    st.drive = st.drive || { uploaded: {} };
    st.drive.uploaded[`${base}.mp4`] = { id, sha256: createHash('sha256').update(fs.readFileSync(pick)).digest('hex'), at: new Date().toISOString() };
    saveJobState(job, st);
    if (folderId) {
      const reg = readJson(PRODUCTS, {});
      const key = st.product || job;
      reg[key] = { ...(reg[key] || {}), driveFolderId: folderId };
      writeJson(PRODUCTS, reg);
    }
    log(`${job}: ${base}.mp4 recorded as uploaded (${id})`);
  },

  // drive-upload [job]: uploads each final video not yet in Drive, in the main-account Chrome
  // profile (login main), into the product folder recorded in products.json (driveFolderId).
  async 'drive-upload'(job) {
    const jobs = job ? [job] : fs.readdirSync(path.join(ROOT, 'jobs')).filter((j) => fs.existsSync(path.join(ROOT, 'jobs', j, 'state.json')));
    let session = null;
    for (const j of jobs) {
      const dir = needJob(j);
      const st = loadJobState(j);
      const key = st.product || j;
      const { base } = namesFor(readJson(path.join(dir, 'prompts.json'), {}), j, key);
      const file = pickFinal(dir, base, readJson(path.join(dir, 'prompts.json'), {}));
      if (!file) { log(`${j}: no final video yet`); continue; }
      const title = `${base}.mp4`;
      const sha = createHash('sha256').update(fs.readFileSync(file)).digest('hex');
      if (st.drive?.uploaded?.[title]?.sha256 === sha) { log(`${j}: ${title} already uploaded`); continue; }
      session = session || await attach(cfg, 'main');
      let folderId = readJson(PRODUCTS, {})[key]?.driveFolderId;
      if (!folderId) {
        // New product: create <rootFolder>/<product title> in Drive and remember it.
        if (!cfg.drive?.rootFolderId) die('config drive.rootFolderId is missing');
        const title = productTitle(readJson(path.join(dir, 'prompts.json'), {})) || key;
        folderId = await ensureFolder(session.page, cfg.drive.rootFolderId, title);
        const reg = readJson(PRODUCTS, {});
        reg[key] = { ...(reg[key] || {}), driveFolderId: folderId };
        writeJson(PRODUCTS, reg);
        log(`${j}: Drive folder "${title}" ready (${folderId})`);
      }
      const res = await uploadToFolder(session.page, folderId, file, title, path.join(dir, 'upload-drive'), { replace: !!st.drive?.uploaded?.[title] });
      st.drive = st.drive || { uploaded: {} };
      st.drive.uploaded = st.drive.uploaded || {};
      st.drive.uploaded[title] = { id: 'web', folderId, sha256: sha, at: new Date().toISOString() };
      saveJobState(j, st);
      log(`${j}: ${title} ${res} (Drive folder ${folderId})`);
    }
    if (session) await session.browser.close();
  },

  // tiktok <job> --date YYYY-MM-DD --time HH:MM [--product "showcase search words"]
  // Fills TikTok Studio (video, caption, up to 4 clean hashtags, product link, AI label, schedule) in the
  // tiktok profile and stops before the Schedule button: the user clicks it.
  async tiktok(job, ...rest) {
    const dir = needJob(job);
    const opt = (k) => (rest.includes(k) ? rest[rest.indexOf(k) + 1] : undefined);
    const st = loadJobState(job);
    const plan = readJson(path.join(dir, 'prompts.json'), {});
    // A content video of a creator (sandwich, 2026-12-01): its newest final mp4, no product link.
    const creatorJob = st.kind === 'creator';
    const newest = () => { try { return fs.readdirSync(path.join(dir, 'final')).filter((f) => /\.mp4$/.test(f) && !/-(raw|intro)\.mp4$/.test(f)).map((f) => path.join(dir, 'final', f)).sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0]; } catch { return null; } };
    let file = creatorJob ? newest() : pickFinal(dir, namesFor(plan, job, st.product || job).base, readJson(path.join(dir, 'prompts.json'), {}));
    if (!file) die('no final video yet');
    // A muted creator video (dance post, 2026-12-04): Flow's sound removed; TikTok adds the song.
    if (creatorJob && st.mute === true && !/-silent\.mp4$/.test(file)) {
      const m = file.replace(/\.mp4$/, '-silent.mp4');
      if (!fs.existsSync(m) || fs.statSync(m).mtimeMs < fs.statSync(file).mtimeMs) { log(`removing Flow's sound (${path.basename(file)} -> ${path.basename(m)})`); muteAudio(file, m); }
      file = m;
    }
    const cap = readJson(path.join(dir, 'caption.json'), null);
    if (!cap?.caption) die('no caption.json yet (write the caption first)');
    const date = opt('--date'), time = opt('--time');
    if (!date || !time) die('usage: tiktok <job> --date YYYY-MM-DD --time HH:MM [--product "name or ID"] [--link-text "Bili na dito"]');
    // The product link name is always "Bili na dito >>>" (user, 2026-12-01) unless --link-text says otherwise.
    const linkText = opt('--link-text') || cfg.tiktok?.linkText || 'Bili na dito >>>';
    // /delayed_ads (user, 2026-12-02): posted WITHOUT a product link; the user links it once it has views.
    const noLink = !!readJson(path.join(dir, 'web.json'), {}).noLink;
    // A dance post (user, 2026-12-04) gets a royalty-free song WITH vocals (src/tiktok.mjs, pool "dance").
    // A personal dance post (2026-12-05) gets exactly the song it was planned for (web.json danceSong, pool "song");
    // a dance WITH a product keeps the royalty-free library (it is an ad).
    const dance = !!readJson(path.join(dir, 'web.json'), {}).dance;
    const danceSong = readJson(path.join(dir, 'web.json'), {}).danceSong || null;
    const product = creatorJob || noLink ? '' : (opt('--product') ?? productTitle(plan));
    // She talks in it (any clip with dialogue, user 2026-12-05): the added song goes down to config
    // tiktok.talkSoundDb (default -16 dB) so it does not cover her voice.
    const talking = !st.mute && (plan.clips || []).some((c) => String(c.dialogue || '').trim());
    const s = await attach(cfg, 'tiktok');
    // A modesty t-shirt under the product: the caption always says it is not included (user, 2026-12-02).
    if (plan.product?.underLayer) cap.caption = innerShirtCaption(cap.caption, st.colour || '', plan.product.underLayer);
    const clean = cleanPost(cap.caption, cap.hashtags);
    let seconds = 10; try { seconds = probeDuration(file) || 10; } catch {}
    const res = await fillTikTok(s.page, cfg.tiktok.uploadUrl, { file, caption: clean.caption, hashtags: clean.hashtags, product, linkText, date, time, draft: rest.includes('--draft'), seconds, soundPool: danceSong ? 'song' : dance ? 'dance' : '', song: danceSong, soundDb: talking ? (Number(cfg.tiktok?.talkSoundDb) || -16) : 0 });
    st.tiktok = { ...(st.tiktok || {}), filledAt: new Date().toISOString(), date, time, product: res.product || null, productLinked: !!res.linked, productId: res.productId || null, linkText, aiLabel: res.aiLabel, scheduled: false };
    saveJobState(job, st);
    log(`TikTok form filled for ${date} ${time}: caption ${res.captionOk ? 'OK' : 'CHECK IT'}, product ${creatorJob ? 'none (content video)' : res.linked ? `linked (${res.product})` : `NOT linked: ${res.reason}`}, sound ${res.sound || 'NONE'}, AI label ${res.aiLabel ? 'on' : 'CHECK IT'}, reuse of content ${res.reuseOff ? 'off' : 'CHECK IT'}.`);
    // --draft (user, 2026-12-01): when every check passed, save it as a TikTok draft (the user adds
    // music and schedules it from Drafts); else leave the form for the user.
    if (rest.includes('--draft')) {
      const ok = res.captionOk && res.aiLabel && res.reuseOff && (creatorJob || noLink || res.linked);
      if (ok) {
        const done = await saveDraft(s.page).catch((e) => { log(`could not save the draft: ${e.message}`); return null; });
        if (done) { st.tiktok = { ...st.tiktok, drafted: true, draftedAt: new Date().toISOString() }; saveJobState(job, st); log('TikTok draft saved'); await s.browser.close(); return; }
        if (done === false) log('clicked Save draft but TikTok did not confirm: check TikTok Studio > Drafts');
      } else log('not saved as a draft: a check did not pass (see above)');
    }
    // --submit (fully automatic): click Schedule only when every check passed; else leave the form for the user.
    if (rest.includes('--submit')) {
      // Guideline guard (user, 2026-12-02): a caption with false urgency, price/promo, health or bait words is never scheduled by itself.
      const risky = /bago maubos|last stock|limited (stock|offer)|ubos na|free shipping|libreng shipping|sale|discount|\d+%|follow (for|back)|like if|share to win|pumapayat|slimming|cure|gamot/i.exec(clean.caption);
      if (risky) log(`not scheduled automatically: the caption says "${risky[0]}" (TikTok guideline risk); fix the caption`);
      // A /delayed_ads post has no product link on purpose (2026-12-03: Choco Brown waited for a click).
      // Not linked still posts (user, 2026-12-03): the bot warns that the shop product is missing.
      const ok = !risky && res.captionOk && res.aiLabel && res.reuseOff;
      if (dance && !res.sound) log(danceSong ? `not scheduled automatically: the song "${danceSong.title}" by ${danceSong.artist} was not found in TikTok's sounds (dance post)` : 'not scheduled automatically: no royalty-free song with vocals was attached (dance post)');
      const okSound = !dance || !!res.sound;
      if (ok && !creatorJob && !noLink && !res.linked) log(`WARNING: posting WITHOUT a shop product link (${res.reason}); add it in TikTok later`);
      if (ok && okSound) {
        const done = await submitSchedule(s.page).catch((e) => { log(`could not schedule: ${e.message}`); return null; });
        // Proof (user, 2026-12-05: the Bebot dance "was already scheduled" but was not in TikTok): the post
        // must show in TikTok Studio > Posts with its caption; leaving the upload page is not enough.
        let listed = null;
        if (done) listed = await listedInStudio(s.page, clean.caption).catch(() => null);
        if (done && listed === false) {
          st.tiktok = { ...st.tiktok, scheduled: false, notListed: true };
          saveJobState(job, st);
          log(`Schedule was clicked but the post is NOT listed in TikTok Studio > Posts (${date} ${time}); TikTok may have refused it`);
          await s.browser.close();
          return;
        }
        if (done) {
          st.tiktok = { ...st.tiktok, scheduled: true, scheduledAt: new Date().toISOString(), auto: true, verified: listed === true };
          saveJobState(job, st);
          log(`TikTok scheduled automatically for ${date} ${time}${listed ? ' (seen in TikTok Studio > Posts)' : ''}`);
          await s.browser.close();
          return;
        }
        if (done === false) log('clicked Schedule but TikTok did not confirm: check TikTok Studio > Posts before scheduling it again');
      } else log('not scheduled automatically: a check did not pass (see above)');
    }
    await showWindow(s.page);
    log('Review it in the TikTok window and click Schedule yourself. Then: node src/cli.mjs tiktok-done ' + job);
    await s.browser.close();
  },

  // tiktok-photos <characterId> <slug> --date YYYY-MM-DD --time HH:MM: a sandwich photo set as one
  // TikTok photo post (user, 2026-12-01). Stops before Schedule: the user clicks it.
  // social <instagram|youtube> <job> [--date YYYY-MM-DD --time HH:MM]: the same video on Instagram
  // Reels (posted now) or YouTube Shorts (scheduled at date/time) (user, 2026-12-03).
  async social(platform, job, ...rest) {
    if (!['instagram', 'youtube'].includes(platform)) die('usage: social <instagram|youtube> <job> [--date YYYY-MM-DD --time HH:MM]');
    const opt = (k) => (rest.includes(k) ? rest[rest.indexOf(k) + 1] : undefined);
    const dir = needJob(job);
    const st = loadJobState(job);
    const file = postFile(dir);
    if (!file) die('no final video yet');
    const cap = readJson(path.join(dir, 'caption.json'), null);
    if (!cap?.caption) die('no caption.json yet');
    let caption = cap.caption;
    const plan = readJson(path.join(dir, 'prompts.json'), {});
    if (plan.product?.underLayer) caption = innerShirtCaption(caption, st.colour || '', plan.product.underLayer);
    const clean = cleanPost(caption, cap.hashtags);
    const pc = cfg[platform] || {};
    // Posts with a TikTok basket or a product link carry that link in the caption (user, 2026-12-03).
    const link = productLinkFor(job, st);
    // A creator post (no product) gets no shop line at all.
    const creator = readJson(path.join(dir, 'web.json'), {}).kind === 'creator' || (!plan.product && !st.tiktok?.product);
    const text = platformCaption(clean.caption, link ? `🛒 Dito mo mabibili: ${link}` : creator ? '' : (pc.cta ?? 'Available sa TikTok Shop ko 🛒'));
    const tags = (clean.hashtags || []).join(' ');
    if (rest.includes('--dry')) { console.log(text + '\n\n' + tags); return; }
    const s = await attach(cfg, platform);
    try {
      let res;
      if (platform === 'youtube') {
        const date = opt('--date'), time = opt('--time');
        if (!date || !time) die('youtube needs --date and --time');
        const first = text.split('\n')[0].replace(/[^\p{L}\p{N}\s,.!?&'-]/gu, '').replace(/\s+/g, ' ').trim();
        const title = `${(first || plan.product?.title || 'New find').slice(0, 85)} #Shorts`;
        res = await postYouTube(s.page, { file, title, description: `${text}\n\n${tags} #Shorts`, date, time });
        log(`YouTube Short scheduled for ${date} ${time}${res.aiLabel ? ', altered-content label on' : ', altered-content label CHECK IT'}`);
      } else {
        res = await postInstagram(s.page, { file, caption: `${text}\n\n${tags}` });
        log(`Instagram reel shared${res.aiLabel ? ', AI label on' : ', AI label CHECK IT'}`);
      }
      st.social = { ...(st.social || {}), [platform]: { ...res, at: new Date().toISOString() } };
      saveJobState(job, st);
    } finally { await s.browser.close(); }
  },

  // showcase <job>: saves the TikTok Showcase (name, product ID) to showcase.json, using the job's
  // video only to open the upload form's "Add link" dialog. Nothing is posted.
  // Searches the product names of every linked TikTok post that has no link yet.
  async showcase(job) {
    const file = postFile(needJob(job));
    if (!file) die('no final video in that job');
    const queries = [...new Set(fs.readdirSync(path.join(ROOT, 'jobs')).map((j) => {
      try {
        const st = loadJobState(j);
        if (!st.tiktok?.productLinked || st.tiktok.productId || productLinkFor(j, st)) return null;
        return st.tiktok.product || readJson(path.join(jobDir(j), 'web.json'), {}).productLink?.name || null;
      } catch { return null; }
    }).filter(Boolean))];
    log(`Searching the Showcase for ${queries.length} products`);
    const s = await attach(cfg, 'tiktok');
    try {
      const found = await showcaseProducts(s.page, cfg.tiktok.uploadUrl, file, queries);
      const old = readJson(path.join(ROOT, 'showcase.json'), {}).products || [];
      const rows = [...new Map([...old, ...found].map((r) => [r.id, r])).values()];
      writeJson(path.join(ROOT, 'showcase.json'), { at: new Date().toISOString(), products: rows });
      log(`Showcase: ${rows.length} products saved to showcase.json`);
      for (const r of rows) console.log(`${r.id}  ${r.active ? 'Active  ' : 'Inactive'}  ${r.name}`);
    } finally { await s.browser.close(); }
  },

  async 'tiktok-photos'(charId, slug, ...rest) {
    const opt = (k) => (rest.includes(k) ? rest[rest.indexOf(k) + 1] : undefined);
    const dir = path.join(ROOT, 'characters', String(charId || ''), 'images', String(slug || ''));
    if (!/^(sandwich|daily|prod)-[a-z0-9-]+$/i.test(slug || '') || !fs.existsSync(dir)) die('usage: tiktok-photos <characterId> sandwich-<id>|daily-<date>-<period> --date YYYY-MM-DD --time HH:MM');
    const date = opt('--date'), time = opt('--time');
    if (!date || !time) die('usage: tiktok-photos <characterId> sandwich-<id> --date YYYY-MM-DD --time HH:MM');
    const files = (readJson(path.join(dir, 'images.json'), { items: [] }).items || []).slice(-5)
      .map((x) => path.join(dir, x.wm && fs.existsSync(path.join(dir, x.wm)) ? x.wm : x.file)).filter((f) => fs.existsSync(f));
    if (!files.length) die('no photos in this set');
    const post = readJson(path.join(dir, 'post.json'), null);
    if (!post?.caption) die('no post.json caption for this set');
    const stFile = path.join(dir, 'status.json');
    const s = await attach(cfg, 'tiktok');
    const res = await fillTikTokPhotos(s.page, cfg.tiktok.uploadUrl, { files, title: post.title, caption: post.caption, hashtags: post.hashtags || [], date, time, draft: rest.includes('--draft') });
    writeJson(stFile, { ...readJson(stFile, {}), tiktok: { status: rest.includes('--submit') || rest.includes('--draft') ? 'checking' : 'filled', date, time, filledAt: new Date().toISOString(), aiLabel: res.aiLabel, captionOk: res.captionOk } });
    log(`TikTok photo post filled for ${date} ${time}: ${res.photos} photos, caption ${res.captionOk ? 'OK' : 'CHECK IT'}, sound ${res.sound || 'NONE'}, AI label ${res.aiLabel ? 'on' : 'CHECK IT'}, reuse of content ${res.reuseOff ? 'off' : 'CHECK IT'}.`);
    // --draft: save it as a TikTok draft when every check passed (user, 2026-12-01: music is added by hand).
    if (rest.includes('--draft')) {
      if (res.captionOk && res.aiLabel && res.reuseOff) {
        const done = await saveDraft(s.page).catch((e) => { log(`could not save the draft: ${e.message}`); return null; });
        if (done) {
          writeJson(stFile, { ...readJson(stFile, {}), tiktok: { ...readJson(stFile, {}).tiktok, status: 'drafted', draftedAt: new Date().toISOString() } });
          log('TikTok photo post saved as a draft');
          await s.browser.close();
          return;
        }
      } else log('not saved as a draft: a check did not pass (see above)');
      writeJson(stFile, { ...readJson(stFile, {}), tiktok: { ...readJson(stFile, {}).tiktok, status: 'filled' } });
    }
    // --submit: click Schedule when every check passed (user, 2026-12-01); else the form waits for the user.
    if (rest.includes('--submit')) {
      if (res.captionOk && res.aiLabel && res.reuseOff) {
        const done = await submitSchedule(s.page).catch((e) => { log(`could not schedule: ${e.message}`); return null; });
        if (done) {
          writeJson(stFile, { ...readJson(stFile, {}), tiktok: { ...readJson(stFile, {}).tiktok, status: 'scheduled', scheduledAt: new Date().toISOString(), auto: true } });
          log(`TikTok photo post scheduled automatically for ${date} ${time}`);
          await s.browser.close();
          return;
        }
      } else log('not scheduled automatically: a check did not pass (see above)');
      writeJson(stFile, { ...readJson(stFile, {}), tiktok: { ...readJson(stFile, {}).tiktok, status: 'filled' } });
    }
    await showWindow(s.page);
    log('Review it in the TikTok window and click Schedule yourself.');
    await s.browser.close();
  },

  // tiktok-views: reads the Posts list of TikTok Studio (caption start + views per post) into
  // tiktok-views.json, for /delayed_ads (user, 2026-12-02: link the product once the ad has views).
  async 'tiktok-views'() {
    const s = await attach(cfg, 'tiktok');
    const page = s.page;
    await page.goto('https://www.tiktok.com/tiktokstudio/content', { waitUntil: 'domcontentloaded', timeout: 45000 });
    for (let i = 0; i < 20 && !(await page.evaluate(() => /Everyone|Only me|Friends/.test(document.body.innerText)).catch(() => false)); i++) await page.waitForTimeout(1500);
    await page.waitForTimeout(2000);
    for (let i = 0; i < 6; i++) { await page.mouse.wheel(0, 4000); await page.waitForTimeout(1500); }
    const lines = (await page.evaluate(() => document.body.innerText)).split('\n').map((l) => l.trim()).filter(Boolean);
    // Each post: caption line, (Pinned), date line, privacy, views, likes, comments.
    const posts = [];
    for (let i = 0; i < lines.length; i++) {
      if (!/^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s\d{1,2},\s\d{1,2}:\d\d\s(AM|PM)/.test(lines[i])) continue;
      let k = i - 1; while (k >= 0 && /^(Pinned|\d\d:\d\d)$/.test(lines[k])) k--;
      const caption = lines[k] || '';
      const nums = lines.slice(i + 1, i + 6).filter((x) => /^[\d,.]+[KM]?$/.test(x));
      const n = (x) => { const m = /^([\d,.]+)([KM]?)$/.exec(x || ''); if (!m) return 0; const v = Number(m[1].replace(/,/g, '')); return Math.round(m[2] === 'K' ? v * 1e3 : m[2] === 'M' ? v * 1e6 : v); };
      posts.push({ caption: caption.slice(0, 120), date: lines[i], views: n(nums[0]), likes: n(nums[1]), comments: n(nums[2]) });
    }
    fs.writeFileSync(path.join(ROOT, 'tiktok-views.json'), JSON.stringify({ readAt: new Date().toISOString(), posts }, null, 2));
    log(`read ${posts.length} posts from TikTok Studio`);
    await s.browser.close();
  },

  // tiktok-done <job>: the user clicked Schedule; record it.
  'tiktok-done'(job) {
    needJob(job);
    const st = loadJobState(job);
    st.tiktok = { ...(st.tiktok || {}), scheduled: true, scheduledAt: new Date().toISOString() };
    saveJobState(job, st);
    log(`${job}: TikTok post recorded as scheduled for ${st.tiktok.date} ${st.tiktok.time}`);
  },

  status(job) {
    needJob(job);
    console.log(JSON.stringify(loadJobState(job), null, 2));
  }
};

if (!commands[cmd]) {
  console.log('commands: init, login, prompts, approve, generate [--only N] [--dry-run], check, adopt, thumbs, redo, download, assemble, capcut, credits, drive, drive-upload, drive-done, tiktok, tiktok-done, status');
  process.exit(cmd ? 1 : 0);
}
await commands[cmd](...args);
