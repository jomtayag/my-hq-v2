// Drives VidoGrid's web studio (vidogrid.ai, Muse AI video) in the "vidogrid" Chrome profile.
// User, 2026-12-09: a second video source next to Google Flow, picked per ad or used when every
// Flow account is out of credits. ONE VidoGrid account only, never rotated: when its free daily
// quota is used up the clip stops with VidogridQuotaError (quota resets 00:00 UTC).
// Muse takes one image, which becomes the start frame; it always renders 10 s.
// Selectors were read from the live UI on 2026-12-09.
import fs from 'node:fs';
import path from 'node:path';
import { attach } from './chrome.mjs';
import { PROFILES_DIR } from './state.mjs';

export class VidogridError extends Error {}
export class VidogridQuotaError extends VidogridError {}

const STUDIO = 'https://vidogrid.ai/app/video-gen/muse';
const HISTORY = 'https://vidogrid.ai/history?filter_by=video';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const humanPause = () => sleep(600 + Math.random() * 900);
const FAIL_WORDS = /failed|violat|policy|rejected|error|not allowed|refund/i;

// Closes "what's new" popups (AI Canvas, Discord ...). Never clicks buy / upgrade / pay buttons.
// The "What's new" popup (AI Canvas / Discord) opens a few seconds after a page loads and hides the
// page from the script, so wait up to `waitMs` for it; "Don't show again" stops it for good.
async function closePopups(page, waitMs = 8000) {
  const end = Date.now() + waitMs;
  let closed = 0;
  while (closed < 3) {
    const dlg = page.locator('[role=dialog]:visible, [role=alertdialog]:visible').first();
    if (!(await dlg.isVisible().catch(() => false))) {
      if (Date.now() > end) return;
      await sleep(1000);
      continue;
    }
    const title = (await dlg.getAttribute('aria-label').catch(() => '')) || '';
    const heading = (await dlg.getByRole('heading').first().innerText({ timeout: 1000 }).catch(() => '')) || '';
    if (/prompt details|select image/i.test(`${title} ${heading}`)) return;
    let clicked = false;
    for (const name of [/^don't show again$/i, /^close$/i, /^(got it|ok|not now|maybe later)$/i]) {
      const btn = dlg.getByRole('button', { name }).first();
      if (await btn.isVisible().catch(() => false)) { clicked = await btn.click({ timeout: 3000 }).then(() => true).catch(() => false); if (clicked) break; }
    }
    if (!clicked) await page.keyboard.press('Escape').catch(() => {});
    closed++;
    await humanPause();
  }
}

async function openStudio(page) {
  await page.goto(STUDIO, { waitUntil: 'domcontentloaded' });
  await sleep(5000);
  if (/\/auth\/login/.test(page.url()) || await page.getByRole('button', { name: 'Log in' }).first().isVisible().catch(() => false)) {
    throw new VidogridError('The vidogrid Chrome profile is not signed in to VidoGrid. Run: node src/cli.mjs login vidogrid');
  }
  await closePopups(page);
  const muse = page.getByRole('radio', { name: /^Muse AI/ });
  if ((await muse.getAttribute('aria-checked').catch(() => null)) !== 'true' && (await muse.getAttribute('data-state').catch(() => null)) !== 'checked') {
    await muse.click(); await humanPause();
  }
}

// "48/50 free videos left today" -> { left: 48, total: 50 }, or null if not shown.
export async function readQuota(page) {
  const m = (await page.evaluate(() => document.body.innerText).catch(() => '')).match(/(\d+)\s*\/\s*(\d+)\s+free videos left today/i);
  return m ? { left: Number(m[1]), total: Number(m[2]) } : null;
}

// "Select Image" opens a picker dialog (Upload / URL / Image History tabs, "0 selected", Done).
async function attachImage(page, file) {
  await page.getByRole('button', { name: 'Select Image' }).click();
  const dlg = page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: 'Select Image' }) });
  await dlg.waitFor({ timeout: 10000 }).catch(() => { throw new VidogridError('"Select Image" did not open the image picker'); });
  await humanPause();
  const upTab = dlg.getByRole('tab', { name: 'Upload' });
  if (await upTab.isVisible().catch(() => false)) { await upTab.click(); await humanPause(); }
  await dlg.locator('input[type=file]').first().setInputFiles(file, { timeout: 15000 });
  // The picker either closes by itself once the image is uploaded (seen 2026-12-09), or waits with
  // "1 selected" and an enabled Done button.
  for (let i = 0; i < 60; i++) {
    await sleep(1000);
    if (!(await dlg.isVisible().catch(() => false))) break;
    const t = (await dlg.innerText({ timeout: 2000 }).catch(() => '')) || '';
    const done = dlg.getByRole('button', { name: 'Done' });
    if (/\b1 selected\b/i.test(t) && await done.isEnabled({ timeout: 2000 }).catch(() => false)) { await done.click({ timeout: 5000 }); break; }
  }
  // Attached when the reference shows a preview image instead of the "Select Image" placeholder.
  for (let i = 0; i < 20; i++) {
    await sleep(1000);
    const placeholder = await page.getByText('Select Image', { exact: true }).isVisible().catch(() => false);
    if (!placeholder) { await humanPause(); return; }
  }
  throw new VidogridError(`The image ${path.basename(file)} did not attach`);
}

async function newestItem(page) {
  await closePopups(page, 0);
  return page.getByRole('region', { name: 'History' }).getByRole('article').first().evaluate((el) => ({
    time: el.querySelector('time')?.getAttribute('datetime') || '',
    prompt: el.querySelector('p')?.getAttribute('title') || '',
    model: el.innerText
  })).catch(() => null);
}

// Opens the newest history item's details: { status, src, uuid }.
async function readNewestDetails(page) {
  await closePopups(page, 0);
  const item = page.getByRole('region', { name: 'History' }).getByRole('article').first();
  await item.getByRole('button', { name: 'Open details' }).click({ timeout: 10000 });
  await sleep(3000);
  const dlg = page.getByRole('dialog', { name: 'Prompt details' });
  const text = ((await dlg.innerText({ timeout: 10000 }).catch(() => '')) || '').replace(/\s+/g, ' ');
  const uuid = new URL(page.url()).searchParams.get('uuid') || '';
  // The player is not inside the dialog element: take the video whose file path holds this uuid.
  let src = '';
  for (let i = 0; i < 5 && !src; i++) {
    src = await page.evaluate((id) => {
      const all = [...document.querySelectorAll('video')].map((v) => v.currentSrc || v.src || v.querySelector('source')?.src || '').filter(Boolean);
      return all.find((s) => id && s.includes(id)) || all.find((s) => s.includes('generated_result')) || '';
    }, uuid).catch(() => '');
    if (!src) await sleep(1500);
  }
  await page.keyboard.press('Escape').catch(() => {});
  await sleep(800);
  // Status word right after the Inspector title ("INSPECTOR Prompt details COMPLETED 19 MIN. AGO");
  // the page shows it in capitals, and the prompt text must never count as a status.
  const word = ((text.match(/inspector\s+prompt details\s+([a-z ]{3,30}?)\s+(?:\d|a few|just|less|about|an? )/i) || [])[1] || '').trim();
  const status = /^completed?$|^done$|^success/i.test(word) ? 'completed' : FAIL_WORDS.test(word) ? 'failed' : 'running';
  return { status, src, uuid, text: text.slice(0, 300) };
}

// Makes one 10 s Muse clip from `image` (start frame) and `prompt`, saves it to outFile.
// Returns { uuid, file, quota }. Throws VidogridQuotaError when today's free quota is used up.
// Never spends paid credits: it refuses unless the Generate button says it costs 0.
async function save(src, outFile) {
  const r = await fetch(src);
  if (!r.ok) throw new VidogridError(`Download failed (HTTP ${r.status})`);
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  fs.writeFileSync(outFile, Buffer.from(await r.arrayBuffer()));
  if (fs.statSync(outFile).size < 10000) throw new VidogridError('Downloaded file is too small');
}

// Fetches a video already made (Generate was clicked, the download did not happen): the newest
// History video whose prompt starts like `prompt`. Waits while it still renders. No new generation.
export async function fetchNewest(cfg, { prompt, outFile, log = console.log, timeoutMinutes = 15 }) {
  const unlock = await lock(log);
  const s = await attach(cfg, 'vidogrid');
  const page = s.page;
  page.setDefaultTimeout(30000);
  const want = String(prompt || '').replace(/\s+/g, ' ').trim().slice(0, 60);
  try {
    const deadline = Date.now() + timeoutMinutes * 60000;
    for (;;) {
      await page.goto(HISTORY, { waitUntil: 'domcontentloaded' });
      await sleep(5000);
      await closePopups(page);
      const top = await newestItem(page);
      if (!top) throw new VidogridError('VidoGrid History is empty');
      if (want && !top.prompt.replace(/\s+/g, ' ').trim().startsWith(want)) throw new VidogridError('The newest VidoGrid video is not this clip (another prompt)');
      const d = await readNewestDetails(page);
      if (d.status === 'failed') throw new VidogridError(`VidoGrid generation failed: ${d.text}`);
      if (d.status === 'completed' && d.src) { await save(d.src, outFile); log(`VidoGrid: fetched ${d.uuid}`); return { uuid: d.uuid, file: outFile }; }
      if (Date.now() > deadline) throw new VidogridError('The VidoGrid video is still not finished');
      await sleep(15000);
    }
  } finally {
    await s.browser.close().catch(() => {});
    unlock();
  }
}

export async function makeClip(cfg, opts) {
  const unlock = await lock(opts.log || console.log);
  try { return await makeClipLocked(cfg, opts); } finally { unlock(); }
}

// One VidoGrid generation at a time across all running ads: the free plan renders one video at a
// time, and the new video is found as the newest History item. A lock held by a dead process is taken over.
const LOCK = () => path.join(PROFILES_DIR, 'vidogrid.lock');
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
async function lock(log) {
  let told = false;
  for (;;) {
    try {
      fs.mkdirSync(PROFILES_DIR, { recursive: true });
      fs.writeFileSync(LOCK(), String(process.pid), { flag: 'wx' });
      return () => { try { if (fs.readFileSync(LOCK(), 'utf8') === String(process.pid)) fs.unlinkSync(LOCK()); } catch {} };
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
      const pid = Number(fs.readFileSync(LOCK(), 'utf8').trim()) || 0;
      if (!pid || !alive(pid)) { try { fs.unlinkSync(LOCK()); } catch {} continue; }
      if (!told) { log(`waiting: another ad is making a VidoGrid video (process ${pid})`); told = true; }
      await sleep(10000);
    }
  }
}

async function makeClipLocked(cfg, { image, prompt, outFile, aspect = '9:16', shot = null, log = console.log, timeoutMinutes = 15 }) {
  const s = await attach(cfg, 'vidogrid');
  const page = s.page;
  page.setDefaultTimeout(30000); // a missing element fails the clip instead of hanging forever
  try {
    // The newest History item before generating, so the new one can be told apart.
    await page.goto(HISTORY, { waitUntil: 'domcontentloaded' });
    await sleep(5000);
    await closePopups(page);
    const before = await newestItem(page);
    await openStudio(page);
    const quota = await readQuota(page);
    if (quota && quota.left < 1) throw new VidogridQuotaError(`VidoGrid free Muse quota used up today (0/${quota.total}); it resets at 00:00 UTC`);
    if (quota) log(`VidoGrid: ${quota.left}/${quota.total} free Muse videos left today`);
    if (image) { await attachImage(page, image); log(`VidoGrid: image ${path.basename(image)} attached`); }
    const box = page.getByRole('textbox', { name: /Describe the video/ });
    if (prompt.length > 5000) throw new VidogridError(`Prompt is ${prompt.length} characters; Muse takes at most 5000`);
    await box.click();
    await box.fill(prompt);
    await humanPause();
    if ((await box.inputValue()).trim().length < prompt.trim().length * 0.9) throw new VidogridError('Prompt text did not paste fully');
    const ratio = page.getByRole('radio', { name: new RegExp(aspect.replace(':', '\\s*:\\s*')) }).first();
    if (await ratio.count()) { await ratio.click(); await humanPause(); }
    // With an image attached Muse hides Orientation: the video takes the image's shape (2026-12-09).
    else if (image) log(`VidoGrid: no orientation choice with an image; the video follows the image's shape`);
    else throw new VidogridError(`Orientation ${aspect} not offered`);
    if (shot) { fs.mkdirSync(path.dirname(shot), { recursive: true }); await page.screenshot({ path: shot }).catch(() => {}); }

    const gen = page.getByRole('button', { name: /Generate Video/ });
    const label = ((await gen.innerText().catch(() => '')) || '').replace(/\s+/g, ' ');
    const cost = Number((label.match(/(\d+)\s*$/) || [])[1] ?? NaN);
    if (cost !== 0 && !cfg.vidogrid?.allowCredits) throw new VidogridError(`VidoGrid says this costs ${Number.isNaN(cost) ? 'unknown' : cost} credits; only free generations are allowed. Not generating.`);
    if (await gen.isDisabled()) throw new VidogridError('The Generate Video button is disabled');

    const clickedAt = Date.now();
    await page.getByRole('button', { name: /Generate Video/ }).click();
    log(`VidoGrid: Generate clicked (Muse AI, ${aspect}, 10s)`);
    await sleep(6000);
    const toast = ((await page.getByRole('region', { name: /Notifications/ }).innerText().catch(() => '')) || '').trim();
    if (toast && /quota|limit/i.test(toast)) throw new VidogridQuotaError(`VidoGrid: ${toast}`);
    if (toast && FAIL_WORDS.test(toast)) throw new VidogridError(`VidoGrid: ${toast}`);

    // From here the generation exists on VidoGrid: wait for it in History and download it.
    try {
      const deadline = clickedAt + timeoutMinutes * 60000;
      let found = false;
      while (Date.now() < deadline) {
        await page.goto(HISTORY, { waitUntil: 'domcontentloaded' });
        await sleep(5000);
        await closePopups(page);
        const top = await newestItem(page);
        const isNew = top && top.time && top.time !== before?.time && Date.parse(top.time) >= clickedAt - 120000;
        if (isNew) {
          found = true;
          const d = await readNewestDetails(page);
          if (d.status === 'failed') throw new VidogridError(`VidoGrid generation failed: ${d.text}`);
          if (d.status === 'completed' && d.src) {
            await save(d.src, outFile);
            return { uuid: d.uuid, file: outFile, quota };
          }
        }
        await sleep(15000);
      }
      throw new VidogridError(found ? 'Timed out waiting for the VidoGrid video to finish' : 'The new video never showed up in VidoGrid History');
    } catch (e) { e.afterClick = true; throw e; }
  } finally {
    await s.browser.close().catch(() => {});
  }
}
