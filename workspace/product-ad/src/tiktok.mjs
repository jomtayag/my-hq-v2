// Fills TikTok Studio's upload form for one ad: video, caption + hashtags, product link from the
// Showcase, AI-generated content label, schedule date and time. It NEVER clicks Post or Schedule:
// the user reviews the filled form and clicks Schedule. Human pace on purpose.
import fs from 'node:fs';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const human = (a = 600, b = 1400) => sleep(a + Math.random() * (b - a));

export class TikTokError extends Error {}

// Link text shown on the video: max 30 characters, no emoji.
export function cleanLinkText(s) {
  return [...String(s || '').replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu, '').replace(/\s+/g, ' ').trim()].slice(0, 30).join('').trim();
}

async function waitUploaded(page) {
  // The file row shows a "Replace" button once the video is in; the description box appears too.
  const end = Date.now() + 5 * 60000;
  while (Date.now() < end) {
    if (await page.getByRole('button', { name: 'Replace' }).first().isVisible().catch(() => false) &&
        await page.locator('div[contenteditable=true]').first().isVisible().catch(() => false)) {
      // still uploading? TikTok shows a % while sending the file
      const pct = await page.evaluate(() => /\b\d{1,3}%/.test(document.body.innerText.split('Description')[0] || '')).catch(() => false);
      if (!pct) return;
    }
    await sleep(2000);
  }
  throw new TikTokError('The video did not finish uploading to TikTok Studio');
}

// Hashtags (user, 2026-12-01): typed one by one; when TikTok's suggestion list shows the same tag,
// click it (so it becomes a real hashtag), else a space ends the tag as typed.
export async function typeHashtags(page, hashtags) {
  for (const raw of hashtags) {
    const tag = '#' + String(raw).replace(/^#/, '').replace(/\s+/g, '');
    await page.keyboard.type(tag, { delay: 70 + Math.random() * 60 });
    await human(1800, 2600); // TikTok opens a hashtag suggestion list
    const find = () => page.evaluateHandle((t) => {
      const leaf = [...document.querySelectorAll('*')].find((e) => e.children.length === 0 && e.textContent.trim().toLowerCase() === t.toLowerCase() && !e.closest('[contenteditable=true]') && e.getBoundingClientRect().height > 0);
      if (!leaf) return null;
      let r = leaf;
      for (let i = 0; i < 3 && r.parentElement; i++) { if (/posts/.test(r.parentElement.innerText) && r.parentElement.innerText.length < 80) r = r.parentElement; }
      return r;
    }, tag);
    let el = (await find()).asElement();
    for (let k = 0; k < 3 && !el; k++) { await human(1200, 1600); el = (await find()).asElement(); } // the first list can be slow
    if (el) { await el.click().catch(() => {}); await human(500, 900); }
    else { await page.keyboard.type(' '); await human(300, 700); }
  }
}

async function fillCaption(page, caption, hashtags) {
  const box = page.locator('div[contenteditable=true]').first();
  await box.click();
  await page.keyboard.press('Control+A');
  await page.keyboard.press('Delete');
  await human();
  await page.keyboard.insertText(caption.trim());
  await page.keyboard.press('Enter');
  await typeHashtags(page, hashtags);
  await page.keyboard.press('Escape').catch(() => {});
  const text = (await box.innerText()).replace(/\s+/g, ' ');
  return hashtags.every((h) => text.includes(String(h).replace(/^#/, '')));
}

// Picks the showcase product whose name shares the most words with `query`.
async function linkProduct(page, query, linkText) {
  const addBtn = page.locator('div', { hasText: /^Add link$/ }).locator('xpath=..').getByRole('button', { name: /Add/ }).first();
  if (!(await addBtn.isVisible().catch(() => false))) return { linked: false, reason: 'this account has no "Add link" (TikTok Shop access needed)' };
  await addBtn.click();
  await human();
  const next = () => page.getByRole('button', { name: /^Next$/ }).last();
  await next().click(); // link type defaults to Products
  await human(2000, 3000);
  const search = page.getByPlaceholder('Search products').first();
  query = String(query).replace(/\s*(\.\.\.|…)\s*$/, '').trim(); // a name read from a screenshot can end in "..."
  const byId = /^\d{15,20}$/.test(query.trim());
  const words = query.toLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, ' ').split(/\s+/).filter((w) => w.length > 2);
  // TikTok's search wants a close name (2026-12-03: "Zanzea O-Neck Tops & Wide-Leg Pants" found
  // nothing): try the full name, then its first words, then the whole Showcase, and score the rows.
  const tries = byId ? [query] : [...new Set([query, words.slice(0, 4).join(' '), words.slice(0, 2).join(' '), ''])];
  let scored = [];
  for (const q of tries) {
    await search.fill(q);
    await page.keyboard.press('Enter');
    await human(2500, 3500);
    // Rows: name, product ID, status. Only "Active" products can be linked.
    const rows = await page.evaluate(() => [...document.querySelectorAll('input.TUXRadioStandalone-input')].map((r, i) => {
      const tr = r.closest('tr') || r.parentElement?.parentElement?.parentElement;
      const text = (tr?.innerText || '').trim();
      return { i, name: text.split('\n')[0].trim(), text, id: (text.match(/\b\d{15,20}\b/) || [''])[0], active: /\bActive\b/.test(text) };
    }));
    scored = rows.filter((r) => r.active)
      .map((r) => ({ ...r, score: byId ? (r.id === query.trim() ? 99 : 0) : words.filter((w) => r.text.toLowerCase().includes(w)).length }))
      .sort((a, b) => b.score - a.score);
    if (scored.length && scored[0].score >= (byId ? 99 : Math.min(3, words.length))) break;
  }
  if (!scored.length || scored[0].score < (byId ? 99 : Math.min(2, words.length))) {
    await page.getByRole('button', { name: /^Cancel$/ }).last().click().catch(() => {});
    return { linked: false, reason: `no ACTIVE product matching "${query}" in your Showcase` };
  }
  // The radio input is hidden behind a drawn circle: click the circle, then check it took.
  const radio = page.locator('input.TUXRadioStandalone-input').nth(scored[0].i);
  const circle = radio.locator('xpath=..');
  await circle.click().catch(() => {});
  await human();
  if (!(await radio.isChecked().catch(() => false))) {
    const box = await circle.boundingBox();
    if (box) await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await human();
  }
  if (!(await radio.isChecked().catch(() => false))) {
    await page.getByRole('button', { name: /^Cancel$/ }).last().click().catch(() => {});
    return { linked: false, reason: 'could not select the product row' };
  }
  await next().click();
  await human(1500, 2500);
  // Last step: "Product name" (shown on the video, max 30 chars), prefilled with the product's
  // real name. Check it is the product we picked, then replace it with the hook text.
  const nameInput = page.locator('input[maxlength="30"]').last();
  const fallback = page.getByText(/^Product name$/).last().locator('xpath=following::input[1]');
  const field = (await nameInput.isVisible().catch(() => false)) ? nameInput : fallback;
  if (await field.isVisible().catch(() => false)) {
    const pre = (await field.inputValue()).trim().toLowerCase();
    const picked = scored[0].name.toLowerCase();
    if (pre && !picked.startsWith(pre.slice(0, 12))) {
      await page.getByRole('button', { name: /^Cancel$/ }).last().click().catch(() => {});
      return { linked: false, reason: `TikTok selected "${pre}" instead of "${scored[0].name}"` };
    }
    if (linkText) {
      // TikTok refuses emoji and some symbols here ("Remove invalid characters: 👉"): drop
      // emoji first, then drop whatever TikTok still names as invalid, and retype.
      let text = cleanLinkText(linkText);
      for (let k = 0; k < 3 && text; k++) {
        await field.click();
        await page.keyboard.press('Control+A');
        await page.keyboard.press('Delete');
        await page.keyboard.type(text, { delay: 60 });
        await human();
        const err = await page.getByText(/Remove invalid characters/).first().innerText().catch(() => '');
        if (!err) break;
        const bad = [...err.replace(/.*characters:\s*/i, '').replace(/\s/g, '')];
        text = bad.length
          ? cleanLinkText([...text].filter((ch) => !bad.includes(ch)).join(''))
          : text.replace(/[^\p{L}\p{N} ]/gu, '').trim(); // unknown culprit: keep letters, digits, spaces
      }
    }
  }
  const add = page.getByRole('button', { name: /^Add$/ }).last();
  if (await add.isVisible().catch(() => false)) { await add.click(); await human(1500, 2500); }
  // TikTok keeps the "Add product links" box open with a spinner for a while after Add; it covered the
  // Schedule button (Doncher12, 2026-12-02). Wait until it is gone (up to 90 s) before going on.
  for (let i = 0; i < 45 && await page.getByText(/^Add product links$/).first().isVisible().catch(() => false); i++) await sleep(2000);
  // The chip under "Add link" shows the link text (or the product name when none was set).
  const chip = linkText ? cleanLinkText(linkText).slice(0, 10) : scored[0].name.slice(0, 20);
  const shown = await page.evaluate((n) => {
    const h = [...document.querySelectorAll('div,span')].find((e) => e.innerText?.trim() === 'Add link');
    const box = h?.parentElement?.parentElement || document.body;
    return box.innerText.includes(n);
  }, chip);
  return { linked: shown, product: scored[0].name, productId: scored[0].id || '', reason: shown ? '' : 'the product did not show under Add link' };
}

async function aiLabel(page) {
  // The label lives under the collapsed "Show more" settings.
  const label = page.locator('span', { hasText: /^AI-generated content$/ }).first();
  if (!(await label.isVisible().catch(() => false))) {
    const more = page.getByText(/^Show more$/).first();
    if (await more.isVisible().catch(() => false)) { await more.click(); await human(); }
  }
  const row = page.locator('span', { hasText: /^AI-generated content$/ }).first().locator('xpath=ancestor::div[.//input[@type="checkbox"]][1]');
  const sw = row.locator('input[type=checkbox]').first();
  if (!(await sw.count())) return false;
  if (!(await sw.isChecked())) {
    await sw.click({ force: true });
    await human();
    const ok = page.getByRole('button', { name: /^(Turn on|Confirm|OK)$/ }).last();
    if (await ok.isVisible().catch(() => false)) await ok.click();
  }
  return sw.isChecked();
}

// "Reuse of content" (duet/stitch) always off (user, 2026-12-01). Returns true when it is off.
async function reuseOff(page) {
  const box = () => page.locator('label', { hasText: /^Reuse of content$/ }).first().locator('xpath=ancestor-or-self::*[.//input[@type="checkbox"]][1]').locator('input[type=checkbox]').first();
  let cb = box();
  if (!(await cb.count())) {
    const more = page.getByText(/^Show more$/).first();
    if (await more.isVisible().catch(() => false)) { await more.click(); await human(); }
    cb = box();
  }
  if (!(await cb.count())) cb = page.locator('xpath=//*[normalize-space(text())="Reuse of content"]/ancestor::*[.//input[@type="checkbox"]][1]//input[@type="checkbox"]').first();
  if (!(await cb.count())) return false;
  if (await cb.isChecked()) { await cb.click({ force: true }); await human(); }
  return !(await cb.isChecked());
}

// The sound editor (music panel, timeline) can stay open over the form and block every click
// (2026-12-02, Emerald: the Schedule click timed out). Save it again, else press Escape.
async function closeSoundEditor(page) {
  const panel = page.locator('.MusicPanelContainer__root, .Console__root, .Timeline__movArea').first();
  for (let i = 0; i < 3 && await panel.isVisible().catch(() => false); i++) {
    const save = page.getByRole('button', { name: /^Save$/ }).first();
    if (await save.isVisible().catch(() => false)) await save.click({ timeout: 5000 }).catch(() => {});
    else await page.keyboard.press('Escape').catch(() => {});
    await human(3000, 4500);
  }
}

export async function schedule(page, date, time) {
  await closeSoundEditor(page);
  const radio = page.locator('label', { hasText: /^Schedule$/ }).first();
  await radio.click({ timeout: 15000 }).catch(async () => { await closeSoundEditor(page); await radio.click({ force: true }); });
  await human(1200, 2000);
  if (await page.getByText('Allow your video to be saved for scheduled posting?').isVisible().catch(() => false)) {
    throw new TikTokError('TikTok asks to allow scheduled posting: click Allow in the TikTok window once, then fill again');
  }
  const inputs = page.locator('input.TUXTextInputCore-input');
  let ti = -1, di = -1;
  for (let i = 0; i < await inputs.count(); i++) {
    const v = await inputs.nth(i).inputValue();
    if (/^\d{2}:\d{2}$/.test(v)) ti = i;
    if (/^\d{4}-\d{2}-\d{2}$/.test(v)) di = i;
  }
  if (ti < 0 || di < 0) {
    // TikTok's new picker has no text inputs (2026-12-04).
    if (await page.locator('.schedule-picker [role=combobox]').count()) return schedulePicker(page, date, time);
    throw new TikTokError('Schedule date/time fields not found');
  }
  // Date: move the calendar to the month, click the day.
  const [y, mo, d] = date.split('-').map(Number);
  await inputs.nth(di).click();
  await human();
  const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  for (let k = 0; k < 3; k++) {
    const title = await page.locator('.month-title').first().innerText().catch(() => '');
    const year = await page.locator('.year-title').first().innerText().catch(() => '');
    if (title === months[mo - 1] && Number(year) === y) break;
    await page.locator('.month-title').first().locator('xpath=ancestor::div[1]/following-sibling::*[1] | ancestor::div[2]//*[contains(@class,"arrow")][last()]').last().click().catch(() => {});
    await human();
  }
  await page.locator('span.day', { hasText: new RegExp(`^${d}$`) }).first().click();
  await human();
  // Time: hour on the left list, minutes (5-minute steps) on the right.
  const [hh, mm] = time.split(':');
  await inputs.nth(ti).click();
  await human();
  const hour = page.locator('.tiktok-timepicker-left', { hasText: new RegExp(`^${hh}$`) }).first();
  await hour.scrollIntoViewIfNeeded(); await hour.click();
  await human(400, 800);
  const min = page.locator('.tiktok-timepicker-right', { hasText: new RegExp(`^${mm}$`) }).first();
  await min.scrollIntoViewIfNeeded(); await min.click();
  await human();
  // Close the picker by clicking a plain heading.
  await page.getByText(/^Who can see this post$/).first().click().catch(() => {});
  await human(400, 800);
  const got = { date: await inputs.nth(di).inputValue(), time: await inputs.nth(ti).inputValue() };
  if (got.date !== date || got.time !== time) throw new TikTokError(`Schedule shows ${got.date} ${got.time}, expected ${date} ${time}`);
  return got;
}

// TikTok's new date/time picker (seen 2026-12-04): two combobox triggers ("Dec 4, 2026", "17:40")
// in .schedule-picker; a calendar with Previous/Next month buttons and day buttons; an hour and a
// minute list with aria-labels "Hours 19" and "Minutes 00".
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
async function schedulePicker(page, date, time) {
  const [y, mo, d] = date.split('-').map(Number);
  const [hh, mm] = time.split(':');
  const triggers = page.locator('.schedule-picker [role=combobox]');
  const DATE_RE = /^[A-Z][a-z]{2} \d{1,2}, \d{4}$/, TIME_RE = /^\d{2}:\d{2}$/;
  const values = async () => {
    const v = (await page.locator('.schedule-picker .Picker__value').allInnerTexts()).map((x) => x.trim());
    const m = /^([A-Z][a-z]{2}) (\d{1,2}), (\d{4})$/.exec(v.find((x) => DATE_RE.test(x)) || '');
    const iso = m ? `${m[3]}-${String(MONTHS.findIndex((n) => n.startsWith(m[1])) + 1).padStart(2, '0')}-${m[2].padStart(2, '0')}` : '';
    return { date: iso, time: v.find((x) => TIME_RE.test(x)) || '' };
  };
  const idx = async (re) => { for (let i = 0; i < await triggers.count(); i++) if (re.test((await triggers.nth(i).innerText()).trim())) return i; return -1; };
  const di = await idx(DATE_RE), ti = await idx(TIME_RE);
  if (di < 0 || ti < 0) throw new TikTokError('Schedule date/time fields not found (new picker)');
  // Date: move the calendar to the month, click the day.
  await triggers.nth(di).click();
  await human();
  // The calendar can open late (mizuhara-v21, 2026-12-05: its month title was not read yet, so the
  // loop clicked "Next month" that was not there and timed out): wait for it, reopen once if needed.
  const title = page.locator('.DatePicker__titleMonth').first();
  if (!(await title.isVisible().catch(() => false))) {
    await title.waitFor({ state: 'visible', timeout: 8000 }).catch(async () => { await triggers.nth(di).click().catch(() => {}); await title.waitFor({ state: 'visible', timeout: 8000 }).catch(() => {}); });
  }
  if (!(await title.isVisible().catch(() => false))) throw new TikTokError('the schedule calendar did not open');
  for (let k = 0; k < 4; k++) {
    const mt = await title.innerText().catch(() => '');
    const yt = await page.locator('.DatePicker__titleYear').first().innerText().catch(() => '');
    if (mt.trim() === MONTHS[mo - 1] && Number(yt) === y) break;
    await page.getByRole('button', { name: 'Next month' }).first().click({ timeout: 8000 });
    await human(500, 900);
  }
  await page.locator('button.DatePicker__day:not([data-outside="true"])', { hasText: new RegExp('^' + d + '$') }).first().click();
  await human();
  // Time: hour and minute lists.
  await triggers.nth(ti).click();
  await human();
  for (const [name, v] of [['Hours', hh], ['Minutes', mm]]) {
    const opt = page.locator(`.TimePicker__item[aria-label="${name} ${v}"]`).first();
    if (!(await opt.count())) throw new TikTokError(`TikTok time picker has no ${name} ${v}`);
    await opt.scrollIntoViewIfNeeded().catch(() => {});
    await opt.click();
    await human(400, 800);
  }
  await page.keyboard.press('Escape').catch(() => {});
  await page.getByText(/^Who can see this post$/).first().click().catch(() => {});
  await human(400, 800);
  const got = await values();
  if (got.date !== date || got.time !== time) throw new TikTokError(`Schedule shows ${got.date} ${got.time}, expected ${date} ${time}`);
  return got;
}

// Clicks the final Schedule button (fully automatic posting, user 2026-12-01) and waits for TikTok
// to confirm. Only called after every check of the filled form passed. Returns true when TikTok
// left the upload form or showed a "scheduled" message.
export async function submitSchedule(page) {
  // A click can time out AFTER TikTok already scheduled it and left the form (Peach, 2026-12-02):
  // then it counts as scheduled.
  try { return await submitScheduleOnce(page); }
  catch (e) { await sleep(3000); if (!page.url().includes('/upload')) return true; throw e; }
}
async function submitScheduleOnce(page) {
  const btn = page.getByRole('button', { name: /^Schedule$/ }).last();
  if (!(await btn.isVisible().catch(() => false))) throw new TikTokError('the Schedule button was not found');
  if (await btn.isDisabled().catch(() => false)) throw new TikTokError('the Schedule button is disabled (a field is missing)');
  // "Something went wrong. Try again later." came once right after the click (mizuhara-v15,
  // 2026-12-01): wait a bit and click once more; a second refusal is left to the user.
  for (let i = 0; i < 45 && await page.getByText(/^Add product links$/).first().isVisible().catch(() => false); i++) await sleep(2000);
  for (let attempt = 1; attempt <= 2; attempt++) {
    await human(1200, 2200);
    await btn.click({ timeout: 15000 }).catch(() => btn.click({ force: true }));
    await human(1500, 2500);
    // TikTok's "Content check lite" takes ~10 minutes; scheduling before it ends asks "Continue to
    // post?". The user said not to wait for it (2026-12-01): confirm with its "Post now" button; the
    // post still goes out at the scheduled time.
    const confirm = async () => { if (await page.getByText(/^Continue to post\?$/).first().isVisible().catch(() => false)) { await page.getByRole('button', { name: /^Post now$/ }).last().click().catch(() => {}); await human(1500, 2500); } };
    await confirm();
    let err = '';
    for (let i = 0; i < 40 && !err; i++) {
      await human(1400, 1600);
      await confirm(); // the box can come a few seconds after the click
      if (!/\/upload/.test(page.url())) return true;
      if (await page.getByText(/has been scheduled|Manage posts|Your video (is|has been) scheduled/i).first().isVisible().catch(() => false)) return true;
      err = await page.getByText(/something went wrong|couldn.t|failed|try again/i).first().innerText().catch(() => '');
    }
    if (!err) return false;
    if (attempt === 2) throw new TikTokError(`TikTok said: ${err.slice(0, 120)}`);
    await page.keyboard.press('Escape').catch(() => {});
    await human(25000, 35000);
  }
  return false;
}

// Reads the whole TikTok Showcase (name, product ID, status) through the upload form's "Add link"
// dialog, then leaves the form without posting. The IDs give each product a public link for
// Instagram and YouTube captions (user, 2026-12-03).
export async function showcaseProducts(page, uploadUrl, file, queries = []) {
  page.on('dialog', (d) => d.accept().catch(() => {}));
  await page.goto(uploadUrl, { waitUntil: 'domcontentloaded' });
  await human(5000, 7000);
  if (/login/.test(page.url())) throw new TikTokError('TikTok is not signed in: run login tiktok');
  await page.locator('input[type=file]').first().setInputFiles(file);
  await waitUploaded(page);
  await human(1500, 2500);
  const addBtn = page.locator('div', { hasText: /^Add link$/ }).locator('xpath=..').getByRole('button', { name: /Add/ }).first();
  await addBtn.click({ timeout: 15000 });
  await human();
  await page.getByRole('button', { name: /^Next$/ }).last().click();
  await human(3000, 4000);
  const all = new Map();
  const read = () => page.evaluate(() => [...document.querySelectorAll('input.TUXRadioStandalone-input')].map((r) => {
    const tr = r.closest('tr') || r.parentElement?.parentElement?.parentElement;
    const text = (tr?.innerText || '').trim();
    return { name: text.split('\n')[0].trim(), id: (text.match(/\b\d{15,20}\b/) || [''])[0], active: /\bActive\b/.test(text) };
  }));
  // Named products: search each one (the list only loads a few rows without a search).
  const search = page.getByPlaceholder('Search products').first();
  for (const q of queries) {
    await search.fill(String(q).replace(/\s*(\.\.\.|…)\s*$/, '').slice(0, 120));
    await page.keyboard.press('Enter');
    await human(2500, 3500);
    for (const r of await read()) if (r.id) all.set(r.id, { ...r, query: q });
  }
  for (let i = 0; i < (queries.length ? 0 : 12); i++) {
    const rows = await page.evaluate(() => [...document.querySelectorAll('input.TUXRadioStandalone-input')].map((r) => {
      const tr = r.closest('tr') || r.parentElement?.parentElement?.parentElement;
      const text = (tr?.innerText || '').trim();
      return { name: text.split('\n')[0].trim(), id: (text.match(/\b\d{15,20}\b/) || [''])[0], active: /\bActive\b/.test(text) };
    }));
    const before = all.size;
    for (const r of rows) if (r.id) all.set(r.id, r);
    // The list loads more rows on scroll.
    await page.evaluate(() => { const el = document.querySelector('input.TUXRadioStandalone-input')?.closest('tbody, [class*="scroll"], [class*="Table"]'); (el?.parentElement || el)?.scrollBy?.(0, 3000); document.querySelectorAll('[class*="scroll"]').forEach((e) => e.scrollBy(0, 3000)); });
    await human(1500, 2200);
    if (all.size === before && i > 1) break;
  }
  await page.keyboard.press('Escape').catch(() => {});
  await page.goto('about:blank').catch(() => {});
  return [...all.values()];
}

// Fills everything; returns a summary. Leaves the page open for the user to click Schedule.
export async function fillTikTok(page, uploadUrl, { file, caption, hashtags, product, linkText, date, time, draft = false, seconds = 10, soundPool = '', song = null, soundDb = 0 }) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) throw new TikTokError('date must be YYYY-MM-DD and time HH:MM');
  const mm = Number(time.slice(3));
  if (mm % 5) throw new TikTokError('TikTok schedules in 5-minute steps (e.g. 18:00, 18:05)');
  const when = new Date(`${date}T${time}:00`);
  const mins = (when - Date.now()) / 60000;
  if (!draft && (mins < 20 || mins > 10 * 24 * 60)) throw new TikTokError('TikTok can schedule from 20 minutes to 10 days ahead');
  await page.goto(uploadUrl, { waitUntil: 'domcontentloaded' });
  await human(5000, 7000);
  if (/login/.test(page.url())) throw new TikTokError('TikTok is not signed in: run login tiktok');
  await page.locator('input[type=file]').first().setInputFiles(file);
  await waitUploaded(page);
  await human(1500, 2500);
  const captionOk = await fillCaption(page, caption, hashtags);
  const link = product ? await linkProduct(page, product, linkText) : { linked: false, reason: 'no product name given' };
  const sound = await addSound(page, Math.ceil(seconds) + 2, soundPool, song, soundDb).catch(() => null);
  const ai = await aiLabel(page).catch(() => false);
  const reuse = await reuseOff(page).catch(() => false);
  // A draft keeps no schedule (TikTok drops it), so the time is only set when scheduling.
  const when2 = draft ? { date, time } : await schedule(page, date, time);
  return { captionOk, ...link, sound, aiLabel: ai, reuseOff: reuse, ...when2 };
}

// Photo post (sandwich photo set, user 2026-12-01): TikTok Studio's "Photos" tab takes up to 35
// images. Fills the title, description + hashtags, AI label and schedule, then stops before the
// Schedule button: the user checks it and clicks Schedule.
export async function fillTikTokPhotos(page, uploadUrl, { files, title, caption, hashtags, date, time, draft = false }) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) throw new TikTokError('date must be YYYY-MM-DD and time HH:MM');
  if (Number(time.slice(3)) % 5) throw new TikTokError('TikTok schedules in 5-minute steps (e.g. 18:00, 18:05)');
  const mins = (new Date(`${date}T${time}:00`) - Date.now()) / 60000;
  if (!draft && (mins < 20 || mins > 10 * 24 * 60)) throw new TikTokError('TikTok can schedule from 20 minutes to 10 days ahead');
  if (!files?.length) throw new TikTokError('no photos');
  await page.goto(uploadUrl, { waitUntil: 'domcontentloaded' });
  await human(5000, 7000);
  if (/login/.test(page.url())) throw new TikTokError('TikTok is not signed in: sign in in the TikTok window');
  await page.getByText(/^Photos$/).first().click();
  await human(1500, 2500);
  const input = page.locator('input[type=file][accept*="image"]').first();
  if (!(await input.count())) throw new TikTokError('the Photos upload was not found in TikTok Studio');
  await input.setInputFiles(files);
  const end = Date.now() + 3 * 60000;
  for (;;) {
    if (await page.getByText(new RegExp(`${files.length} photos? uploaded`)).first().isVisible().catch(() => false)) break;
    if (Date.now() > end) throw new TikTokError('the photos did not finish uploading to TikTok Studio');
    await sleep(2000);
  }
  await human(1500, 2500);
  if (title) {
    const t = page.locator('input[placeholder="Add a catchy title"]').first();
    if (await t.isVisible().catch(() => false)) { await t.click(); await t.fill(''); await page.keyboard.type(title.slice(0, 90), { delay: 60 + Math.random() * 50 }); await human(); }
  }
  const captionOk = await fillCaption(page, caption, hashtags);
  const sound = await addSound(page, 12).catch(() => null);
  const ai = await aiLabel(page).catch(() => false);
  const reuse = await reuseOff(page).catch(() => false);
  const when = draft ? { date, time } : await schedule(page, date, time);
  return { captionOk, sound, aiLabel: ai, reuseOff: reuse, photos: files.length, ...when };
}

// Saves the filled form as a TikTok draft instead of scheduling it (user, 2026-12-01: "save it as
// draft, I still need to edit the music"). A draft has no schedule: the user opens it in TikTok
// Studio > Drafts, adds the music and schedules it. Returns true when TikTok confirmed the draft.
export async function saveDraft(page) {
  const btn = page.getByRole('button', { name: /^Save draft$/ }).last();
  if (!(await btn.isVisible().catch(() => false))) throw new TikTokError('the Save draft button was not found');
  await human(1200, 2200);
  await btn.click();
  for (let i = 0; i < 30; i++) {
    await human(900, 1100);
    const confirm = page.getByRole('button', { name: /^(Save|Save draft|Continue|OK)$/ }).last();
    if (await page.getByRole('dialog').first().isVisible().catch(() => false) && await confirm.isVisible().catch(() => false)) await confirm.click().catch(() => {});
    if (!/\/upload/.test(page.url())) return true;
    if (await page.getByText(/saved (as|to) drafts?|draft saved/i).first().isVisible().catch(() => false)) return true;
  }
  return false;
}

// Adds a sound (user, 2026-12-01): opens Sounds (video: the editor under the preview; photos: "Add
// sound"), picks one of the first five usable sounds at least `minSecs` long from For You, and
// saves the editor. The editor trims it to the video length, so it plays over the whole video.
// soundDb (user, 2026-12-05: "when the character is talking, the sound must be low so it does not
// cover her voice"): the added song's Volume in the editor's Audio panel, e.g. -16 dB.
async function setAddedVolume(page, db) {
  if (!db) return true;
  const inp = page.locator('.PropSettingAudioVolume__wrap input').last();
  if (!(await inp.isVisible().catch(() => false))) return false;
  await inp.click({ clickCount: 3 }); await inp.fill(String(db)); await page.keyboard.press('Enter');
  await human(800, 1400);
  return Number(await inp.inputValue().catch(() => '0')) === Number(db);
}
export async function addSound(page, minSecs = 12, pool = '', song = null, soundDb = 0) {
  const open = page.getByText(/^(Sounds|Add sound)$/).last();
  if (!(await open.isVisible().catch(() => false))) return null;
  await open.click();
  await human(5000, 7000);
  if (pool === 'dance') return addPoolSound(page, minSecs, null, soundDb);
  if (pool === 'song' && song) return addPoolSound(page, minSecs, song, soundDb);
  // Trending sounds (user, 2026-12-02): the list is read ONCE from TikTok's own suggestions (For You
  // and Unlimited) and saved in sounds.json; after that each video searches one name from it.
  const listFile = new URL('../sounds.json', import.meta.url);
  let saved = [];
  try { saved = JSON.parse(fs.readFileSync(listFile, 'utf8')).sounds || []; } catch {}
  const names = () => page.evaluate(() => [...document.querySelectorAll('*')].filter((e) => e.children.length === 0 && /^\d\d:\d\d · /.test(e.textContent.trim()))
    .map((d) => { let r = d; for (let i = 0; i < 6 && r; i++) { r = r.parentElement; if (r?.querySelector('button')) break; } return r ? r.innerText.split('\n')[0].trim() : ''; }).filter(Boolean));
  if (!saved.length) {
    const found = new Set(await names().catch(() => []));
    const tab = page.getByText(/^Unlimited$/).first();
    if (await tab.isVisible().catch(() => false)) {
      await tab.click(); await human(3000, 4000);
      (await names().catch(() => [])).forEach((n) => found.add(n));
      await page.getByText(/^For You$/).first().click().catch(() => {}); await human(2000, 3000);
    }
    saved = [...found].filter((n) => !/^original sound/i.test(n)).slice(0, 60);
    if (saved.length) fs.writeFileSync(listFile, JSON.stringify({ readAt: new Date().toISOString(), sounds: saved }, null, 2));
  } else {
    const box = page.getByPlaceholder(/Search sounds/i).first();
    if (await box.isVisible().catch(() => false)) {
      await box.click(); await box.fill(saved[Math.floor(Math.random() * saved.length)]);
      await page.keyboard.press('Enter'); await human(3000, 4500);
    }
  }
  const picked = await page.evaluate((min) => {
    const rowOf = (d) => { let r = d; for (let i = 0; i < 6 && r; i++) { r = r.parentElement; if (r?.querySelector('button')) break; } return r; };
    const rows = [...document.querySelectorAll('*')].filter((e) => e.children.length === 0 && /^\d\d:\d\d · /.test(e.textContent.trim()))
      .map((d) => { const [m, s] = d.textContent.trim().slice(0, 5).split(':').map(Number); const r = rowOf(d); const bs = r ? [...r.querySelectorAll('button')] : []; return { secs: m * 60 + s, r, btn: bs[bs.length - 1] }; })
      .filter((x) => x.btn && x.btn.getAttribute('aria-disabled') !== 'true' && x.secs >= min && x.secs <= 180);
    const pick = rows[Math.floor(Math.random() * Math.min(5, rows.length))];
    if (!pick) return null;
    pick.btn.setAttribute('data-pa-sound', '1');
    return pick.r.innerText.split('\n')[0];
  }, minSecs);
  if (!picked) { await page.keyboard.press('Escape').catch(() => {}); return null; }
  await page.locator('[data-pa-sound="1"]').click();
  await human(3000, 4500);
  if (soundDb && !(await setAddedVolume(page, soundDb).catch(() => false))) { await page.keyboard.press('Escape').catch(() => {}); await closeSoundEditor(page).catch(() => {}); return null; }
  const save = page.getByRole('button', { name: /^Save$/ }).first();
  if (await save.isVisible().catch(() => false)) { await save.click(); await human(6000, 8000); }
  await closeSoundEditor(page);
  return picked;
}

// Dance posts (user, 2026-12-04: "the sound is not instrumental - it should be one of the
// royalty-free music"): the song comes from dance-sounds.json, a list read from TikTok Studio >
// Royalty-free sounds (Theme: Dance) keeping only tracks whose Language is not "non_vocal". The
// least recently used track is searched by title in the sound editor and the row with the same
// title AND artist is picked; another track is tried if it is not found. Returns "title · artist"
// or null (nothing picked: the caller must not post it automatically).
const DANCE_LIST = new URL('../dance-sounds.json', import.meta.url);
// With `only` (a personal dance post, 2026-12-05): exactly that song from dance-songs-trend.json, the
// one the dance was planned for; nothing else is tried. Its title must match exactly or as the start of
// a version name ("Dynamite" also matches "Dynamite (Tropical Remix)"), never an instrumental,
// karaoke, slowed or sped-up version, and the artist must match.
const TREND_LIST = new URL('../dance-songs-trend.json', import.meta.url);
async function addPoolSound(page, minSecs, only = null, soundDb = 0) {
  const LIST = only ? TREND_LIST : DANCE_LIST;
  let list = {}; try { list = JSON.parse(fs.readFileSync(LIST, 'utf8')); } catch {}
  const used = list.used || {};
  const sounds = only ? [{ ...only, secs: 60 }] : (list.sounds || []).filter((s) => s.secs >= minSecs).sort((a, b) => (used[`${a.title}|${a.artist}`] || 0) - (used[`${b.title}|${b.artist}`] || 0) || Math.random() - 0.5);
  const box = page.getByPlaceholder(/Search sounds/i).first();
  if (!(await box.isVisible().catch(() => false))) { await page.keyboard.press('Escape').catch(() => {}); return null; }
  for (const s of sounds.slice(0, 4)) {
    await box.click(); await box.fill(only ? `${s.title} ${s.artist.split(/ & |, /)[0]}` : s.title);
    await page.keyboard.press('Enter'); await human(3500, 5000);
    const ok = await page.evaluate(({ title, artist, loose }) => {
      document.querySelectorAll('[data-pa-sound]').forEach((e) => e.removeAttribute('data-pa-sound'));
      const norm = (x) => String(x).trim().toLowerCase();
      let alt = null; // a version of the song ("Dynamite (Tropical Remix)") if the exact title is not listed
      for (const d of [...document.querySelectorAll('*')].filter((e) => e.children.length === 0 && /^\d\d:\d\d · /.test(e.textContent.trim()))) {
        let r = d; for (let i = 0; i < 6 && r; i++) { r = r.parentElement; if (r?.querySelector('button')) break; }
        if (!r) continue;
        const name = r.innerText.split('\n')[0];
        const by = d.textContent.trim().replace(/^\d\d:\d\d · /, '');
        const bs = [...r.querySelectorAll('button')]; const btn = bs[bs.length - 1];
        if (norm(by) !== norm(artist) || !btn || btn.getAttribute('aria-disabled') === 'true') continue;
        if (norm(name) === norm(title)) { btn.setAttribute('data-pa-sound', '1'); return true; }
        if (!alt && loose && norm(name).startsWith(norm(title)) && !/instrumental|karaoke|slowed|sped|reverb|acapella/i.test(name)) alt = btn;
      }
      if (alt) { alt.setAttribute('data-pa-sound', '1'); return true; }
      return false;
    }, { title: s.title, artist: s.artist, loose: !!only });
    if (!ok) continue;
    await page.locator('[data-pa-sound="1"]').click();
    await human(3000, 4500);
    if (soundDb && !(await setAddedVolume(page, soundDb).catch(() => false))) break;
    const save = page.getByRole('button', { name: /^Save$/ }).first();
    if (await save.isVisible().catch(() => false)) { await save.click(); await human(6000, 8000); }
    await closeSoundEditor(page);
    used[`${s.title}|${s.artist}`] = Date.now();
    try { fs.writeFileSync(LIST, JSON.stringify({ ...list, used }, null, 2)); } catch {}
    return `${s.title} · ${s.artist}`;
  }
  await page.keyboard.press('Escape').catch(() => {});
  await closeSoundEditor(page).catch(() => {});
  return null;
}
