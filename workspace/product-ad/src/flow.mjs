// Drives Google Flow (flow.google.com) in the user's signed-in Chrome.
// Selectors were calibrated on the live UI on 2026-11-17 (see calib/).
import fs from 'node:fs';
import path from 'node:path';

export class CreditError extends Error {}
export class FlowError extends Error {}
// The account has Flow's new agent-only UI (2026-11-22, rolled out per account: project opens on
// "All media" with an agent chat panel; no "Settings trigger", no 10s / Ingredients settings).
// The tool cannot drive it yet, so the account is skipped like an empty one.
export class NewUiError extends Error {}

// Waits for the project editor. Old UI: the prompt bar with "Settings trigger". New UI: the
// "Agent settings" button of the agent panel (its chat box has the same "What do you want to
// create?" name, so the textbox alone cannot tell them apart).
async function waitEditor(page, timeout = 30000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    if (await page.getByRole('button', { name: 'Settings trigger' }).isVisible().catch(() => false)) return 'old';
    if (await page.getByRole('button', { name: 'Agent settings' }).isVisible().catch(() => false)) {
      throw new NewUiError('this account has the new agent-only Flow UI, which the tool cannot use yet');
    }
    await sleep(1000);
  }
  return null;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const humanPause = () => sleep(600 + Math.random() * 900);

const CREDIT_ERRORS = ['not enough credits', 'out of credits', 'insufficient credits', 'need more credits', 'get more credits'];
const GEN_ERRORS = ["couldn't generate", 'generation failed', 'something went wrong', 'violates', 'unable to generate', 'try a different prompt'];

async function bodyText(page) {
  return (await page.evaluate(() => document.body.innerText).catch(() => '')).toLowerCase();
}

export async function openFlow(context, cfg) {
  const page = context.pages().find((p) => p.url().includes('flow.google.com')) || await context.newPage();
  await page.bringToFront();
  await page.goto(cfg.flowUrl, { waitUntil: 'domcontentloaded' });
  await sleep(4000);
  if (/accounts\.google\.com|flow\.google\.com\/about/.test(page.url())) {
    throw new FlowError('This Chrome profile is not signed in. Run: node src/cli.mjs login <account>');
  }
  return page;
}

// Closes "what's new" announcement popups. Consent / opt-in dialogs are left for the user.
async function dismissAnnouncements(page) {
  const text = await bodyText(page);
  if (text.includes('opt in to') || text.includes('terms of service')) {
    throw new FlowError('Flow is showing a sign-up / consent dialog in this account. Finish it by hand in that Chrome window, then run again.');
  }
  for (const name of ['Get started', 'Got it', 'Dismiss banner', 'Close']) {
    const b = page.getByRole('button', { name, exact: true });
    if (await b.first().isVisible().catch(() => false)) { await b.first().click().catch(() => {}); await humanPause(); }
  }
  await closeOtherDialogs(page);
}

// 2026-12-05, user: "check if google flow had an extra pop up or dialog prompt which is not recorded
// in our flow. we need to click that". Runs stopped waiting for "New project" / "Start generation"
// with no known popup named. Any other open Flow dialog is logged (so its text is on record) and
// closed with a harmless button only (close / ok / not now ...). Buttons that could buy, upgrade,
// subscribe, generate or agree to terms are never clicked; then Escape is tried.
// "get started" (2026-12-06): Flow's changelog popup ("View all changelogs / Get started") did not close with Escape on acc8.
const SAFE_DIALOG_BUTTONS = /^(close|ok|okay|got it|get started|dismiss|not now|no thanks|no, thanks|maybe later|skip|later|done|continue|next|cancel|x|×)$/i;
const UNSAFE_DIALOG_BUTTONS = /credit|buy|upgrade|subscribe|purchase|pay|plan|generate|create|agree|accept|opt in|sign up|delete|remove/i;
async function closeOtherDialogs(page) {
  for (let round = 0; round < 3; round++) {
    const dlg = page.locator('[role=dialog]:visible, [role=alertdialog]:visible').first();
    if (!(await dlg.isVisible().catch(() => false))) return;
    // Never touch a dialog that holds the prompt bar itself.
    if (await dlg.getByRole('button', { name: 'Start generation' }).count().catch(() => 0)) return;
    const text = ((await dlg.innerText().catch(() => '')) || '').replace(/\s+/g, ' ').trim().slice(0, 200);
    const btns = dlg.locator('button:visible, [role=button]:visible, a:visible'); // a: the changelog's "Get started" is a link (2026-12-06)
    let clicked = '';
    for (let i = 0, n = await btns.count().catch(() => 0); i < n && !clicked; i++) {
      const b = btns.nth(i);
      const name = ((await b.getAttribute('aria-label').catch(() => '')) || (await b.innerText().catch(() => '')) || '').replace(/\s+/g, ' ').trim();
      if (SAFE_DIALOG_BUTTONS.test(name) && !UNSAFE_DIALOG_BUTTONS.test(name)) {
        await b.click({ timeout: 3000 }).then(() => { clicked = name; }).catch(() => {});
      }
    }
    if (!clicked) { await page.keyboard.press('Escape').catch(() => {}); clicked = 'Escape key'; }
    console.log(`[${new Date().toLocaleTimeString()}] Flow popup closed (${clicked}): "${text}"`);
    await humanPause();
  }
}

// Real credit balance from the account menu ("20 Google Flow credits"). null if not shown.
export async function readBalance(page) {
  await ensureGrid(page);
  // Flow's header changed on 2026-12-03 (Flow Music / Flow TV): the account button is now the
  // Google Account avatar link; its card still says "N Google Flow credits".
  let btn = page.locator('[aria-label="Account details"]').first();
  if (!(await btn.isVisible().catch(() => false))) btn = page.locator('a[aria-label^="Google Account"]').first();
  if (!(await btn.isVisible().catch(() => false))) return null;
  // The avatar sits under an overlay that blocks a normal click: click its spot with the mouse.
  await btn.click({ timeout: 5000 }).catch(async () => {
    const r = await btn.boundingBox();
    if (r) await page.mouse.click(r.x + r.width / 2, r.y + r.height / 2);
  });
  await sleep(2000);
  const m = (await page.evaluate(() => document.body.innerText)).match(/([\d,]+)\s+Google Flow credits/i);
  await page.keyboard.press('Escape');
  return m ? Number(m[1].replace(/,/g, '')) : null;
}

export async function newProject(page) {
  await dismissAnnouncements(page);
  // A popup that opens late can cover the button (2026-12-05/06: clips failed here and needed a manual
  // Resume): on a miss, close popups and try once more before giving up.
  const btn = page.getByRole('button', { name: /New project/ }).first();
  await btn.click({ timeout: 20000 }).catch(async () => { await dismissAnnouncements(page); await btn.click({ timeout: 20000 }); });
  await page.waitForURL(/\/project\//, { timeout: 20000 });
  await sleep(4000);
  await dismissAnnouncements(page);
  // A popup that came back after the first close (2026-12-06, acc8 changelog): close it again and wait once more.
  if (!(await waitEditor(page))) { await dismissAnnouncements(page); if (!(await waitEditor(page))) throw new FlowError('the new project did not show the prompt bar'); }
}

// Opens this ad's existing project. Returns false if it is gone (deleted or other account).
export async function openProject(page, url) {
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await sleep(4000);
  if (!page.url().includes('/project/')) return false;
  await dismissAnnouncements(page);
  return (await waitEditor(page)) === 'old';
}

// Sets the project title (top-left). Returns true if it changed it; never fails the run.
export async function renameProject(page, title) {
  try {
    // The title is an always-present input (aria-label "Editable text") at the top left.
    const input = page.getByLabel('Editable text').first();
    await input.waitFor({ timeout: 10000 });
    if ((await input.inputValue()).trim() === title) return false;
    await input.click();
    await input.fill(title);
    await input.press('Enter');
    await sleep(1500);
    await input.blur().catch(() => {});
    return (await input.inputValue()).trim() === title;
  } catch {
    return false;
  }
}

async function radio(page, label) {
  const loc = page.getByRole('radio', { name: label, exact: true });
  // 2026-12-05 (user: "what is the error on the washing the dishes?"): after switching to Image the
  // "9:16" option was checked before Flow had drawn it; wait up to 5 s before calling it missing.
  await loc.first().waitFor({ state: 'attached', timeout: 5000 }).catch(() => {});
  // 2026-12-05 (user: "what is wrong with the daily post at 12-08"): the 5 s wait did not help, all
  // daily photo sets still said "9:16" not found, so Flow likely renamed it (e.g. "Portrait 9:16").
  // Fall back to a radio whose name contains the label, and log the options Flow does show.
  if (!(await loc.count())) {
    const loose = page.getByRole('radio', { name: label });
    if (await loose.count()) {
      if ((await loose.first().getAttribute('aria-checked')) !== 'true') { await loose.first().click(); await humanPause(); }
      return;
    }
    const shown = await page.getByRole('radio').evaluateAll((els) => els.map((e) => (e.getAttribute('aria-label') || e.innerText || '').trim().replace(/\s+/g, ' ')).filter(Boolean)).catch(() => []);
    throw new FlowError(`Setting "${label}" not found${shown.length ? ` (Flow shows: ${shown.join(' | ')})` : ' (no options open)'}`);
  }
  if ((await loc.first().getAttribute('aria-checked')) !== 'true') {
    await loc.first().click();
    await humanPause();
  }
}

// 2026-12-06 (user: "i dont see the images are being generated?"): Flow moved the ratio out of the
// radios into a dropdown button "Aspect ratio: 9:16" (Image mode). Radio first, else that dropdown.
async function pickAspect(page, aspect) {
  if (await page.getByRole('radio', { name: aspect }).count()) return radio(page, aspect);
  const btn = page.getByRole('button', { name: /^Aspect ratio/ }).first();
  if (!(await btn.count())) return radio(page, aspect); // throws with the options Flow shows
  if (((await btn.getAttribute('aria-label')) || '').includes(aspect)) return;
  await btn.click();
  await humanPause();
  const opt = page.locator('[role=menuitem],[role=option],[role=menuitemradio],[role=radio]').filter({ hasText: aspect }).first();
  if (!(await opt.count())) throw new FlowError(`Aspect ratio "${aspect}" not offered`);
  await opt.click();
  await humanPause();
}

// mode: "Ingredients" or "Frames"
// 2026-12-05, user: "send a screenshot of what the google flow settings looks like now, so i can check
// which ratio": `shot` = file path; the open settings panel is saved there (also when a setting fails).
export async function applySettings(page, cfg, mode, shot = null) {
  const s = cfg.flowSettings;
  // New accounts start in Agent mode (shows "Agent instructions", hides the settings chip): turn it off.
  if (await page.getByRole('button', { name: 'Agent instructions' }).isVisible().catch(() => false)) {
    await page.getByRole('button', { name: 'Agent', exact: true }).click();
    await humanPause();
    if (await page.getByRole('button', { name: 'Agent instructions' }).isVisible().catch(() => false)) {
      throw new FlowError('Could not switch Flow out of Agent mode');
    }
  }
  await page.getByRole('button', { name: 'Settings trigger' }).click();
  await humanPause();
  try {
  await radio(page, s.type);
  await radio(page, mode);
  await pickAspect(page, s.aspect);
  const modelBtn = page.getByRole('button', { name: 'Select model family' });
  if (!((await modelBtn.innerText()).includes(s.model))) {
    await modelBtn.click();
    await humanPause();
    const item = page.getByRole('menuitem', { name: s.model });
    if (!(await item.count())) throw new FlowError(`Model "${s.model}" is not offered by Flow anymore`);
    await item.first().click();
    await humanPause();
  }
  await radio(page, s.resolution);
  await radio(page, s.duration);
  await radio(page, s.count);
  } finally {
    // 2026-12-05, user: see the Flow settings (ratio). A failed screenshot never stops the clip.
    if (shot) await page.screenshot({ path: shot, fullPage: false }).catch(() => {});
  }
  await page.keyboard.press('Escape');
  await humanPause();
  const summary = await page.getByRole('button', { name: 'Settings trigger' }).innerText();
  if (!summary.includes(s.duration) || !summary.includes(s.count)) {
    throw new FlowError(`Settings did not stick (shows "${summary.replace(/\s+/g, ' ')}")`);
  }
}

export async function readCost(page) {
  // The cost line only shows while the settings panel is open.
  await page.getByRole('button', { name: 'Settings trigger' }).click();
  await humanPause();
  const m = (await bodyText(page)).match(/generating will use\s+(\d+)\s+credits?/);
  await page.keyboard.press('Escape');
  await humanPause();
  return m ? Number(m[1]) : null;
}

async function composerImages(page) {
  return page.evaluate(() => {
    let r = document.querySelector('[role=textbox]');
    for (let i = 0; i < 5 && r?.parentElement; i++) r = r.parentElement;
    return r ? r.querySelectorAll('img').length : 0;
  });
}

// Uploads one file through the asset dialog opened by `opener`, then attaches it.
async function uploadAndAttach(page, opener, file) {
  const before = await composerImages(page);
  const name = path.basename(file);
  const stem = name.replace(/\.[a-z0-9]+$/i, '');
  const optionFor = () => page.getByRole('option', { name: assetRegex(stem) });
  await opener.click();
  await humanPause();
  // Already uploaded to this project earlier? Pick it instead of uploading again.
  const search = page.getByPlaceholder('Search assets');
  if (await search.isVisible().catch(() => false)) {
    await search.fill(stem);
    await sleep(1500);
  }
  if (await optionFor().first().isVisible().catch(() => false)) {
    await optionFor().first().click();
    await humanPause();
    const add = page.getByRole('button', { name: 'Add to prompt' });
    if (await add.isVisible().catch(() => false)) await add.click();
    await sleep(1500);
    if ((await composerImages(page)) > before) return 'reused';
  }
  const chooser = page.waitForEvent('filechooser', { timeout: 15000 });
  await page.getByRole('button', { name: /Upload media/ }).click();
  await (await chooser).setFiles(file);

  const end = Date.now() + 90000;
  while (Date.now() < end) {
    await sleep(1500);
    if ((await composerImages(page)) > before) { await renameTile(page, name, stem); return 'uploaded'; } // attached on its own
    const opt = optionFor();
    if (await opt.first().isVisible().catch(() => false)) {
      await opt.first().click();                                   // picking it attaches and closes the dialog
      await humanPause();
      const add = page.getByRole('button', { name: 'Add to prompt' });
      if (await add.isVisible().catch(() => false)) await add.click();
      await sleep(1500);
      if ((await composerImages(page)) > before) { await renameTile(page, name, stem); return 'uploaded'; }
    }
  }
  throw new FlowError(`Upload of ${name} did not attach to the prompt`);
}

const esc = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// Matches "char-1" or "char-1.jpg" (plus Flow's " Image" suffix) but not "char-10" or "char-1-lf".
export const assetRegex = (stem) => new RegExp(`^${esc(stem)}(\\.[a-z0-9]+)?(\\s|$)`, 'i');

// Renames a project tile (video or image) via ⋮ More options > Rename. If another tile already
// has the target name (an earlier take), that one becomes "<name>-old-<k>" first.
// Best effort: returns false instead of failing the run.
export async function renameTile(page, from, to) {
  try {
    if (from === to) return true;
    await ensureGrid(page);
    const sel = (n) => page.locator(`flow-grid-tile-container[aria-label=${JSON.stringify(n)}]`).first();
    if (await sel(to).count()) {
      let k = 1;
      while (await sel(`${to}-old-${k}`).count()) k++;
      await renameTile(page, to, `${to}-old-${k}`);
    }
    const tile = sel(from);
    // Short timeouts: renaming is cosmetic, so a changed Flow menu must not cost half a minute.
    await tile.waitFor({ state: 'visible', timeout: 8000 });
    await tile.scrollIntoViewIfNeeded({ timeout: 3000 }).catch(() => {});
    await tile.hover({ timeout: 5000 });
    await humanPause();
    await tile.getByRole('button', { name: 'More options' }).click({ timeout: 5000 });
    await humanPause();
    await page.getByRole('menuitem', { name: /Rename/ }).click({ timeout: 5000 });
    await sleep(800);
    await page.locator(':focus').fill(to, { timeout: 5000 });
    await page.getByRole('button', { name: 'Done' }).last().click({ timeout: 5000 });
    await sleep(1500);
    return (await sel(to).count()) > 0;
  } catch {
    await page.keyboard.press('Escape').catch(() => {});
    return false;
  }
}

// Image already in the project grid: hover its tile, ⋮ More options, "Add to prompt".
// Nothing is uploaded and no copy is made.
async function attachFromGrid(page, name) {
  const before = await composerImages(page);
  const stem = name.replace(/\.[a-z0-9]+$/i, '');
  const tile = page.locator(`flow-grid-tile-container[aria-label="${stem}"], flow-grid-tile-container[aria-label="${name}"]`).first();
  if (!(await tile.count())) return false;
  // The ⋮ button only shows while the tile is hovered; a missed hover used to fail the whole
  // clip. Retry the hover a few times, then force the click (never re-upload instead).
  const more = tile.getByRole('button', { name: 'More options' });
  let opened = false;
  for (let i = 0; i < 4 && !opened; i++) {
    await tile.scrollIntoViewIfNeeded().catch(() => {});
    await page.mouse.move(5, 5).catch(() => {});
    await tile.hover({ force: i > 1 }).catch(() => {});
    await humanPause();
    opened = await more.click({ timeout: 8000, force: i > 1 }).then(() => true).catch(() => false);
  }
  if (!opened) throw new FlowError(`Could not open the menu of "${stem}" in the project (not re-uploading it)`);
  await humanPause();
  const item = page.getByRole('menuitem', { name: /Add to prompt/ }).first();
  if (!(await item.isVisible().catch(() => false))) { await page.keyboard.press('Escape'); return false; }
  await item.click();
  await sleep(1500);
  return (await composerImages(page)) > before;
}

// Returns e.g. ["character-a595d46b.jpg: from project", ...] so the log shows what was uploaded.
export async function attachIngredients(page, files) {
  const out = [];
  for (const f of files) {
    const name = path.basename(f);
    if (await attachFromGrid(page, name)) { out.push(`${name}: from project`); continue; }
    // The asset is already in the project but could not be attached: stop, never upload a duplicate.
    const stem = name.replace(/\.[a-z0-9]+$/i, '');
    if (await page.locator(`flow-grid-tile-container[aria-label="${stem}"], flow-grid-tile-container[aria-label="${name}"]`).count()) {
      throw new FlowError(`"${stem}" is in the project but "Add to prompt" did not attach it; not uploading a duplicate`);
    }
    out.push(`${name}: ${await uploadAndAttach(page, page.getByRole('button', { name: 'Add ingredients to the prompt box' }), f)}`);
  }
  return out;
}

// Attaches a voice from Flow's voice library (same names in every account), so every clip of
// an ad speaks with the same voice. Ingredients mode only.
export async function attachVoice(page, voiceName) {
  const composerText = () => page.evaluate(() => {
    let r = document.querySelector('[role=textbox]');
    for (let i = 0; i < 5 && r?.parentElement; i++) r = r.parentElement;
    return r ? r.innerText : '';
  });
  if ((await composerText()).includes(voiceName)) return 'already attached';
  await page.getByRole('button', { name: 'Add ingredients to the prompt box' }).click();
  await humanPause();
  await page.getByRole('tab', { name: /Voices/ }).click();
  await sleep(2000);
  const opt = page.getByRole('option', { name: new RegExp(`\\b${esc(voiceName)}\\b`) }).first();
  // The list is long and virtual: search for the name, else scroll until it shows.
  const search = page.getByPlaceholder(/Search/).last();
  if (!(await opt.isVisible().catch(() => false)) && await search.isVisible().catch(() => false)) {
    await search.fill(voiceName);
    await sleep(1500);
  }
  for (let i = 0; i < 25 && !(await opt.isVisible().catch(() => false)); i++) {
    await page.getByRole('listbox').last().hover().catch(() => {});
    await page.mouse.wheel(0, 400);
    await sleep(400);
  }
  if (!(await opt.isVisible().catch(() => false))) {
    await page.keyboard.press('Escape');
    throw new FlowError(`Voice "${voiceName}" not found in Flow's voice library`);
  }
  await opt.click();
  await humanPause();
  const add = page.getByRole('button', { name: 'Add to prompt' });
  if (await add.isVisible().catch(() => false)) await add.click();
  await sleep(1500);
  return 'attached';
}

// Removes any library voice left in the prompt box (Flow can keep the last one attached), so the
// clip uses Flow's own default voice (user, 2026-11-26). Best effort: returns what it did.
export async function detachVoices(page, names) {
  const done = [];
  for (const name of names.filter(Boolean)) {
    for (let i = 0; i < 3; i++) {
      const removed = await page.evaluate((nm) => {
        const tb = document.querySelector('[role=textbox]');
        let r = tb;
        for (let k = 0; k < 5 && r?.parentElement; k++) r = r.parentElement;
        // Only chips count, never the typed prompt (old prompts named the voice).
        if (!r || !r.innerText.replace(tb.innerText, '').includes(nm)) return 'absent';
        const chip = [...r.querySelectorAll('*')].find((el) => !tb.contains(el) && !el.contains(tb) && el.children.length < 6 && el.innerText?.trim().startsWith(nm) && el.querySelector('button'));
        const btn = chip && [...chip.querySelectorAll('button')].find((b) => /remove|close|delete|clear|cancel/i.test(`${b.getAttribute('aria-label') || ''} ${b.innerText}`)) || chip?.querySelector('button');
        if (!btn) return 'no button';
        btn.click(); return 'clicked';
      }, name).catch((e) => `error ${e.message}`);
      if (removed === 'absent') { if (i) done.push(`${name} removed`); break; }
      if (removed !== 'clicked') { done.push(`${name} STILL ATTACHED (${removed})`); break; }
      await sleep(800);
    }
  }
  return done.join(', ') || 'none attached';
}

export async function attachStartFrame(page, file) {
  return [`${path.basename(file)}: ${await uploadAndAttach(page, page.getByRole('button', { name: 'Start', exact: true }), file)}`];
}

export async function typePrompt(page, text, shot = null) {
  const box = page.getByRole('textbox', { name: 'What do you want to create?' });
  await box.click();
  await page.keyboard.press('Control+A');
  await page.keyboard.press('Delete');
  await page.keyboard.insertText(text);
  await humanPause();
  // 2026-12-05, user: "screenshot the google flow prompt" (to see what Flow really got before Generate).
  // Taken before the paste check so a bad paste is captured too; a failed screenshot never stops the clip.
  if (shot) await page.screenshot({ path: shot, fullPage: false }).catch(() => {});
  const got = (await box.innerText()).trim();
  if (got.length < text.length * 0.9) throw new FlowError('Prompt text did not paste fully');
}

async function videoTiles(page) {
  return page.evaluate(() => [...document.querySelectorAll('flow-grid-tile-container')]
    .map((t) => ({ label: t.getAttribute('aria-label') || '', text: (t.innerText || '').trim() })));
}

// Name of the newest finished video in the open project; waits (up to the generation timeout)
// while a video is still rendering, so a clip generated just before a crash is fetched once done.
export async function waitNewestVideo(page, minutes = 10) {
  const deadline = Date.now() + minutes * 60000;
  for (;;) {
    await ensureGrid(page);
    const tiles = await videoTiles(page);
    const busy = tiles.some((t) => /\d+%/.test(t.text));
    // Parallel ads share a product's Flow project (xixi, 2026-12-01: ad 1 fetched ad 2's clip):
    // skip videos already named as another clip ("xxx-prodN-vidN"); a video just made is unnamed.
    // Character clips too ("mizuhara-v28-c1", and "-old-N" copies): 2026-12-05, daily v30 timed out,
    // then fetched v28's sweeping clip from the shared "Mizuhara" project and posted it a second time.
    const named = (l) => /-(prod\d+-)?vid\d+$|-v\d+-c\d+$|-old-\d+$/i.test(String(l || ''));
    const done = tiles.find((t) => t.text.includes('play_circle') && !named(t.label));
    if (done && !busy) return done.label;
    if (Date.now() > deadline) throw new FlowError(busy ? 'The video is still rendering in Flow; try again in a minute' : 'No finished video in this project');
    await sleep(5000);
  }
}

// How many failure messages the page shows. An old failed tile keeps its message in the grid,
// so a generation only counts as failed when the count goes UP after its click.
async function genErrorCount(page) {
  const text = await bodyText(page);
  return GEN_ERRORS.reduce((n, t) => n + text.split(t).length - 1, 0);
}

// During a running generation: only NEW failure messages, never credit notices.
async function checkGenErrors(page, baseline = 0) {
  if ((await genErrorCount(page)) <= baseline) return null;
  const text = await bodyText(page);
  return GEN_ERRORS.find((t) => text.includes(t)) || 'failed';
}

async function checkErrors(page) {
  const text = await bodyText(page);
  for (const t of CREDIT_ERRORS) if (text.includes(t)) throw new CreditError(t);
  for (const t of GEN_ERRORS) if (text.includes(t)) return t;
  return null;
}

export async function generateAndDownload(page, cfg, outFile, { dryRun = false } = {}) {
  const cost = await readCost(page);
  if (cost !== cfg.creditsPerClip) {
    throw new FlowError(`Flow says this will use ${cost ?? 'unknown'} credits, expected ${cfg.creditsPerClip}. Not generating.`);
  }
  if (dryRun) return null;

  // A credit problem only counts BEFORE clicking Generate. After the click, Flow shows
  // "not enough credits" for the NEXT generation once the balance drops below 15; that must
  // never make us switch accounts while this video is still being made (it would be made twice).
  await checkErrors(page); // throws CreditError if this account cannot pay now
  const before = (await videoTiles(page)).filter((t) => t.text.includes('play_circle')).length;
  const tileCount = (await videoTiles(page)).length;
  // The newest finished video before the click: a big project shows only part of its videos, so
  // the count of finished tiles may not grow (mizuhara-v15, 2026-12-01); a new newest one counts too.
  const firstBefore = (await videoTiles(page)).find((t) => t.text.includes('play_circle'))?.label || '';
  const errBase = await genErrorCount(page);
  await closeOtherDialogs(page); // 2026-12-05, user: click away an unrecorded Flow popup first
  await page.getByRole('button', { name: 'Start generation' }).click();
  // From here on the credits may be spent. Any failure that is not a Flow-side generation error
  // (window closed, download stuck, timeout) is marked afterClick, so the caller keeps the video
  // to fetch later instead of generating it again.
  try {
    return await waitAndDownload(page, cfg, outFile, before, tileCount, errBase, firstBefore);
  } catch (e) {
    if (!/^Flow error:/.test(e.message)) e.afterClick = true;
    throw e;
  }
}

async function waitAndDownload(page, cfg, outFile, before, tileCount, errBase, firstBefore = '') {
  // Wait until the generation has visibly started (a new tile or a progress %).
  let started = false;
  for (let i = 0; i < 24 && !started; i++) {
    await sleep(2500);
    await ensureGrid(page);
    const tiles = await videoTiles(page);
    started = tiles.length > tileCount || tiles.some((t) => /\d+%/.test(t.text));
  }
  if (!started) throw new FlowError('Generation did not start (no new video tile after 60s). Not switching accounts; check Flow.');

  const deadline = Date.now() + cfg.generationTimeoutMinutes * 60000;
  let ready = false;
  while (Date.now() < deadline) {
    await sleep(5000);
    await ensureGrid(page);
    const err = await checkGenErrors(page, errBase);
    if (err) throw new FlowError(`Flow error: ${err}`);
    const tiles = await videoTiles(page);
    const busy = tiles.some((t) => /\d+%/.test(t.text));
    const done = tiles.filter((t) => t.text.includes('play_circle')).length;
    const first = tiles.find((t) => t.text.includes('play_circle'))?.label || '';
    if ((done > before || (first && first !== firstBefore)) && !busy) { ready = true; break; }
  }
  if (!ready) throw new FlowError('Timed out waiting for the video');
  await sleep(3000);
  // Newest tile is first in the grid (leave the editor view if Flow opened the video).
  await ensureGrid(page);
  const label = await page.locator('flow-grid-tile-container').filter({ hasText: 'play_circle' }).first()
    .getAttribute('aria-label').catch(() => null);
  await downloadTile(page, null, outFile);
  return { tile: label, file: outFile };
}

// Flow sometimes opens a finished video in its editor (/project/<id>/edit/<id>), which hides
// the project grid. Go back to the grid before working with tiles.
export async function ensureGrid(page) {
  const m = page.url().match(/^(.*\/project\/[^/?#]+)\/edit\//);
  if (!m) return;
  await page.goto(m[1], { waitUntil: 'domcontentloaded' });
  await sleep(4000);
}

// Downloads a video tile as "720p Original size" (free). label null = newest video.
export async function downloadTile(page, label, outFile) {
  // Another script attaching to the same Chrome can reset where downloads land (ENOENT on saveAs,
  // mizuhara-v15, 2026-12-01): try again, up to 3 times.
  for (let k = 1; ; k++) {
    try { return await downloadTileOnce(page, label, outFile); }
    catch (e) {
      if (!/ENOENT|canceled|Download/i.test(String(e.message))) throw e;
      await page.keyboard.press('Escape').catch(() => {});
      // Parallel ads (xixi, 2026-12-01): the other script's Chrome connection takes the download
      // over, so every retry fails the same way. Last try: fetch the tile's video file directly.
      if (k >= 2) { const ok = await fetchTileVideo(page, label, outFile).catch(() => false); if (ok) return outFile; }
      if (k >= 3) throw e;
      await sleep(5000);
    }
  }
}
// Reads the tile's <video> source inside the page (same cookies) and writes it to outFile.
async function fetchTileVideo(page, label, outFile) {
  await ensureGrid(page);
  const tile = label ? page.locator(`flow-grid-tile-container[aria-label=${JSON.stringify(label)}]`).first() : page.locator('flow-grid-tile-container').filter({ hasText: 'play_circle' }).first();
  await tile.scrollIntoViewIfNeeded().catch(() => {});
  await tile.hover({ force: true }).catch(() => {});
  await sleep(2500);
  const b64 = await tile.evaluate(async (el) => {
    const v = el.querySelector('video');
    const src = v?.currentSrc || v?.src || v?.querySelector('source')?.src;
    if (!src) return null;
    const buf = await (await fetch(src, { credentials: 'include' })).arrayBuffer();
    let s = ''; const u = new Uint8Array(buf);
    for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
    return btoa(s);
  });
  if (!b64) return false;
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  fs.writeFileSync(outFile, Buffer.from(b64, 'base64'));
  return fs.statSync(outFile).size >= 10000;
}
async function downloadTileOnce(page, label, outFile) {
  await ensureGrid(page);
  const videos = page.locator('flow-grid-tile-container').filter({ hasText: 'play_circle' });
  const tile = label ? page.locator(`flow-grid-tile-container[aria-label=${JSON.stringify(label)}]`).first() : videos.first();
  try {
    await tile.waitFor({ state: 'visible', timeout: 30000 });
  } catch {
    throw new FlowError(`Video "${label || 'newest'}" not found in the project`);
  }
  // The ⋮ button only shows while the tile is hovered; a missed hover failed the fetch.
  // Retry the hover a few times, then force the click.
  const more = tile.getByRole('button', { name: 'More options' });
  let opened = false;
  for (let i = 0; i < 4 && !opened; i++) {
    await tile.scrollIntoViewIfNeeded().catch(() => {});
    await page.mouse.move(5, 5).catch(() => {});
    await tile.hover({ force: i > 1 }).catch(() => {});
    await humanPause();
    opened = await more.click({ timeout: 8000, force: i > 1 }).then(() => true).catch(() => false);
  }
  if (!opened) throw new FlowError(`Could not open the menu of video "${label || 'newest'}" to download it`);
  await humanPause();
  const dl = page.waitForEvent('download', { timeout: 120000 });
  await page.getByRole('menuitem', { name: /Download/ }).click();
  await humanPause();
  // Videos show a size menu ("720p Original size"); images may download at once or offer sizes.
  const sizeItem = page.getByRole('menuitem', { name: /Original size|^1K|1K / }).first();
  if (await sizeItem.isVisible().catch(() => false)) await sizeItem.click();
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  await (await dl).saveAs(outFile);
  if (fs.statSync(outFile).size < 10000) throw new FlowError('Downloaded file is too small');
  return outFile;
}

// Image (thumbnail) generation: Image mode, given model and aspect, x1. Refuses unless Flow
// shows 0 credits. Returns the new image tile's name.
export async function generateImage(page, { model, aspect }) {
  await ensureGrid(page);
  if (await page.getByRole('button', { name: 'Agent instructions' }).isVisible().catch(() => false)) {
    await page.getByRole('button', { name: 'Agent', exact: true }).click();
    await humanPause();
  }
  await page.getByRole('button', { name: 'Settings trigger' }).click();
  await humanPause();
  await radio(page, 'Image');
  await pickAspect(page, aspect);
  const modelBtn = page.getByRole('button', { name: 'Select model family' });
  if (!(await modelBtn.innerText()).includes(model)) {
    await modelBtn.click();
    await humanPause();
    const item = page.getByRole('menuitem', { name: new RegExp(esc(model)) });
    if (!(await item.count())) throw new FlowError(`Image model "${model}" not offered`);
    await item.first().click();
    await humanPause();
  }
  await radio(page, 'x1');
  const m = (await bodyText(page)).match(/generating will use\s+(\d+)\s+credits?/);
  await page.keyboard.press('Escape');
  await humanPause();
  if (!m || Number(m[1]) !== 0) throw new FlowError(`Image would use ${m ? m[1] : 'unknown'} credits, expected 0. Not generating.`);
  return { before: await imageTileNames(page) };
}

async function imageTileNames(page) {
  return page.evaluate(() => [...document.querySelectorAll('flow-grid-tile-container')]
    .filter((t) => !(t.innerText || '').includes('play_circle')).map((t) => t.getAttribute('aria-label')));
}

export async function startAndWaitImage(page, before, timeoutMs = 180000) {
  const errBase = await genErrorCount(page);
  await closeOtherDialogs(page); // 2026-12-05, user: click away an unrecorded Flow popup first
  await page.getByRole('button', { name: 'Start generation' }).click();
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    await sleep(4000);
    await ensureGrid(page);
    const err = await checkGenErrors(page, errBase);
    if (err) throw new FlowError(`Flow error: ${err}`);
    const busy = await page.evaluate(() => [...document.querySelectorAll('flow-grid-tile-container')].some((t) => /\d+%/.test(t.innerText || '')));
    const now = await imageTileNames(page);
    // Flow often gives new images the same name as older ones ("Woman holding mystery product"),
    // so a new image is detected by the image count going up; the newest tile is first.
    const fresh = now.filter((n) => !before.includes(n));
    if (!busy && (fresh.length || now.length > before.length)) { await sleep(2000); return fresh[0] || now[0]; }
  }
  throw new FlowError('Timed out waiting for the image');
}
