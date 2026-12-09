// Instagram Reels and YouTube Shorts posting through the web pages, like TikTok (user, 2026-12-03:
// "Like TikTok (browser)"). The same finished video the TikTok post uses (text overlay, no Flow
// sound effects). YouTube schedules natively (Studio > Visibility > Schedule); Instagram's website
// has no scheduling, so the studio calls postInstagram at the slot time itself.
import fs from 'node:fs';
import path from 'node:path';

export class SocialError extends Error {}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const human = (a = 900, b = 1600) => sleep(a + Math.random() * (b - a));

// The posted video: the text version with its own natural sounds (no music); the TikTok-only -silent
// file has no audio at all (TikTok adds a sound there), so it is the last choice (user, 2026-12-03).
export function postFile(jobDir) {
  const dir = path.join(jobDir, 'final');
  const all = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => /\.mp4$/.test(f) && !/-(raw|intro|capcut)\.mp4$/.test(f)) : [];
  const newest = (re) => all.filter((f) => re.test(f)).map((f) => path.join(dir, f)).sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0];
  return newest(/-text\.mp4$/) || newest(/^(?!.*-silent\.mp4$).*\.mp4$/) || newest(/-silent\.mp4$/) || null;
}

// The TikTok caption talks about the yellow basket and the product link: neither exists on Instagram
// or YouTube, so those lines are swapped for an honest pointer to the TikTok Shop.
export function platformCaption(caption, cta) {
  const lines = String(caption || '').split('\n').filter((l) => !/yellow basket|basket|link sa taas|tap mo (yung|ang) link|bili na dito|check price/i.test(l));
  return [...lines.map((l) => l.trimEnd()), cta].filter(Boolean).join('\n').trim();
}

async function clickText(page, re, opts = {}) {
  const el = page.getByText(re).first();
  await el.click({ timeout: opts.timeout || 15000 });
  await human();
}

// ---------- YouTube Shorts ----------
// How many Shorts in YouTube Studio > Content > Shorts are "Scheduled" with a title starting `head`,
// read in a separate tab.
async function scheduledRows(page, channelUrl, head) {
  const list = await page.context().newPage();
  try {
    await list.goto(`${channelUrl || 'https://studio.youtube.com'}/videos/short`, { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => {});
    await human(8000, 10000);
    const rows = await list.evaluate(() => [...document.querySelectorAll('ytcp-video-row')].map((r) => r.innerText.replace(/\s+/g, ' '))).catch(() => []);
    return rows.filter((r) => r.includes(head) && /Scheduled/.test(r)).length;
  } finally { await list.close().catch(() => {}); }
}
// Studio > Create > Upload videos; title, description, not made for kids, altered/synthetic content
// = yes (the video is AI-made), then Visibility > Schedule at date/time.
export async function postYouTube(page, { file, title, description, date, time }) {
  await page.goto('https://studio.youtube.com/', { waitUntil: 'domcontentloaded' });
  await human(5000, 7000);
  if (/accounts\.google\.com/.test(page.url())) throw new SocialError('YouTube is not signed in: run node src/cli.mjs login youtube');
  if (/create_channel|channel_creation/.test(page.url())) throw new SocialError('this Google account has no YouTube channel yet: create one first');
  const channelUrl = (/^(https:\/\/studio\.youtube\.com\/channel\/[^/?#]+)/.exec(page.url()) || [])[1] || '';
  const head = String(title).replace(/\s*#Shorts$/, '').slice(0, 30);
  const before = await scheduledRows(page, channelUrl, head);
  // A welcome pop-up can cover the page.
  await page.getByRole('button', { name: /^Close$/ }).first().click({ timeout: 2500 }).catch(() => {});
  // The dashboard has its own upload button; else Create > Upload videos.
  const up = page.locator('#upload-icon, [aria-label="Upload videos"]').first();
  if (await up.isVisible().catch(() => false)) await up.click();
  else {
    await page.locator('[aria-label="Create"]').first().click({ timeout: 20000 });
    await human();
    await clickText(page, /^Upload videos$/);
  }
  await human(2000, 3000);
  await page.locator('input[type=file]').first().setInputFiles(file, { timeout: 180000 });
  // The details form appears while the file uploads.
  const titleBox = page.locator('#title-textarea #textbox, ytcp-social-suggestions-textbox#title-textarea #textbox').first();
  await titleBox.waitFor({ timeout: 90000 });
  // A new channel gets a small daily upload limit (2026-12-03: hit after ~10 uploads). The form then
  // stays greyed out; the runner waits 24 hours and tries again.
  await human(2500, 3500);
  if (await page.getByText(/Daily upload limit reached/i).first().isVisible().catch(() => false)) {
    await page.locator('ytcp-uploads-dialog #close-button, ytcp-uploads-dialog [aria-label="Close"]').first().click().catch(() => {});
    throw new SocialError('DAILY_LIMIT: YouTube daily upload limit reached (verify the channel once in YouTube Studio to raise it)');
  }
  await human(2000, 3000);
  await titleBox.click();
  await page.keyboard.press('Control+A');
  await page.keyboard.insertText(String(title).slice(0, 100));
  await human();
  const descBox = page.locator('#description-textarea #textbox').first();
  await descBox.click();
  await page.keyboard.insertText(String(description).slice(0, 4900));
  await human();
  await page.locator('tp-yt-paper-radio-button[name="VIDEO_MADE_FOR_KIDS_NOT_MFK"]').first().click({ timeout: 15000 });
  await human();
  // "Show more" holds "Altered content": an AI-made realistic video must say Yes.
  const more = page.locator('#toggle-button').filter({ hasText: /Show more/i }).first();
  if (await more.isVisible().catch(() => false)) { await more.click(); await human(1500, 2500); }
  const altered = page.locator('tp-yt-paper-radio-button[name="VIDEO_HAS_ALTERED_CONTENT_YES"]').first();
  let aiLabel = false;
  if (await altered.count()) { await altered.scrollIntoViewIfNeeded().catch(() => {}); await altered.click().catch(() => {}); aiLabel = (await altered.getAttribute('aria-checked').catch(() => '')) === 'true'; }
  // TikTok Shop commissions make it a paid promotion: YouTube asks creators to say so.
  const paid = page.locator('tp-yt-paper-radio-button[name="VIDEO_PAID_PRODUCT_PLACEMENT_NOTIFY"], ytcp-checkbox-lit#has-ppp').first();
  if (await paid.count()) { await paid.scrollIntoViewIfNeeded().catch(() => {}); if ((await paid.getAttribute('aria-checked').catch(() => '')) !== 'true') await paid.click().catch(() => {}); }
  await human();
  // Next x3: Video elements, Checks, Visibility.
  for (let i = 0; i < 3; i++) { await page.locator('#next-button').first().click({ timeout: 20000 }); await human(2000, 3000); }
  await page.locator('#second-container-expand-button').first().click({ timeout: 20000 });
  await human(1500, 2500);
  // Date: the picker's text input takes "Mon D, YYYY"; time: "h:mm AM".
  const d = new Date(`${date}T${time}:00`);
  const dateText = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  const timeText = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  await page.locator('#datepicker-trigger').first().click({ timeout: 10000 });
  await human();
  // The picker's date box is the visible input holding a "Mon D, YYYY" value (2026-12-03: the
  // first input was the time box, so the date stayed on YouTube's default, tomorrow).
  const inputs = page.locator('tp-yt-paper-input input');
  let di = -1;
  for (let i = 0, n = await inputs.count(); i < n; i++) {
    const v = await inputs.nth(i).inputValue().catch(() => '');
    if (/^[A-Z][a-z]{2} \d{1,2}, \d{4}$/.test(v) && (await inputs.nth(i).isVisible().catch(() => false))) di = i;
  }
  if (di < 0) throw new SocialError('the YouTube date box was not found');
  await inputs.nth(di).click();
  await inputs.nth(di).fill(dateText);
  await page.keyboard.press('Enter');
  await human(1200, 2000);
  const model = JSON.parse((await page.locator('ytcp-visibility-scheduler').first().getAttribute('model').catch(() => '')) || '{}');
  if (model.date && (model.date.year !== d.getFullYear() || model.date.month !== d.getMonth() || model.date.day !== d.getDate())) throw new SocialError(`YouTube kept the date ${model.date.month + 1}/${model.date.day}, not ${dateText}`);
  const timeInput = page.locator('#time-of-day-container input, ytcp-form-input-container#time-of-day-container input').first();
  await timeInput.click();
  await timeInput.fill(timeText);
  await page.keyboard.press('Enter');
  await human(1200, 2000);
  await page.locator('#done-button').first().click({ timeout: 20000 });
  // Success: the "Video scheduled" dialog (the upload may still be processing; that is fine).
  for (let i = 0; i < 20; i++) {
    const done = await page.getByText(/Video scheduled|Video published|scheduled for|Short scheduled/i).first().isVisible().catch(() => false)
      || await page.locator('ytcp-video-share-dialog, ytcp-uploads-still-processing-dialog').first().isVisible().catch(() => false);
    if (done) {
      const link = await page.locator('a.style-scope.ytcp-video-info, #share-url, a[href*="youtu"]').first().textContent().catch(() => '');
      await page.locator('#close-button, ytcp-button#close-button').first().click().catch(() => {});
      return { scheduled: true, aiLabel, link: (link || '').trim(), when: `${dateText} ${timeText}` };
    }
    await sleep(2000);
  }
  // No pop-up seen (2026-12-03 it was missed twice and the Short was uploaded twice): the Shorts list
  // is the proof. A row with this title marked "Scheduled" means it worked; never upload again here.
  // Checked in a second tab: leaving this one could stop an upload still sending. Similar captions
  // share a title start, so it must be one more "Scheduled" row than before the upload.
  let after = before;
  for (let i = 0; i < 6 && after <= before; i++) after = await scheduledRows(page, channelUrl, head);
  if (after > before) {
    // Let the upload finish sending before the window closes.
    for (let i = 0; i < 60 && (await page.getByText(/Uploading \d+%|Uploading\.\.\./i).first().isVisible().catch(() => false)); i++) await sleep(3000);
    return { scheduled: true, aiLabel, link: '', when: `${dateText} ${timeText}` };
  }
  throw new SocialError('YouTube did not confirm the schedule: check YouTube Studio > Content before trying again');
}

// ---------- Instagram Reels ----------
// instagram.com > New post > the video > Original crop > Next > Next > caption, AI label > Share.
export async function postInstagram(page, { file, caption }) {
  await page.goto('https://www.instagram.com/', { waitUntil: 'domcontentloaded' });
  await human(5000, 7000);
  if (await page.locator('input[name="password"]').first().isVisible().catch(() => false)) throw new SocialError('Instagram is not signed in: run node src/cli.mjs login instagram');
  // Pop-ups ("Turn on notifications", "Save login info").
  for (const t of [/^Not now$/i, /^Not Now$/]) await page.getByRole('button', { name: t }).first().click({ timeout: 2500 }).catch(() => {});
  await page.locator('svg[aria-label="New post"], svg[aria-label="Create"]').first().click({ timeout: 15000 });
  await human(1500, 2500);
  const postItem = page.locator('svg[aria-label="Post"]').first();
  if (await postItem.isVisible().catch(() => false)) { await postItem.click(); await human(1500, 2500); }
  await page.locator('input[type=file]').first().setInputFiles(file, { timeout: 180000 });
  await human(4000, 6000);
  // "Video posts are now shared as reels".
  await page.getByRole('button', { name: /^OK$/ }).first().click({ timeout: 5000 }).catch(() => {});
  // Crop: 9:16 (user, 2026-12-03: "make sure 9:16 is followed"); the videos are 1080x1920, so
  // "Original" is 9:16 too when the menu has no 9:16 entry.
  const crop = page.locator('svg[aria-label="Select crop"]').first();
  if (await crop.isVisible().catch(() => false)) {
    await crop.click(); await human();
    const nine = page.getByText(/^9:16$/).first();
    if (await nine.isVisible().catch(() => false)) await nine.click();
    else await page.getByText(/^Original$/).first().click({ timeout: 5000 }).catch(() => {});
    await human();
    await crop.click().catch(() => {}); // closes the crop menu
    await human();
  }
  for (let i = 0; i < 2; i++) { await page.getByRole('button', { name: /^Next$/ }).first().click({ timeout: 20000 }); await human(2500, 3500); }
  const box = page.locator('div[aria-label^="Write a caption"], div[aria-label^="Add a caption"], [contenteditable][aria-label*="caption" i]').first();
  await box.click({ timeout: 15000 });
  await page.keyboard.insertText(String(caption).slice(0, 2150));
  await human();
  // The hashtag suggestions list covers the panel: a click on the dialog title closes it.
  await page.locator('[role=dialog]').getByText(/^New reel$|^Create new reel$/).first().click({ timeout: 3000 }).catch(() => {});
  await human();
  // Advanced settings > "Add AI label" (an AI-made realistic video).
  // The dialog's switches, found by the text around them: "Add AI label" on; "Share to <name>
  // Facebook" ON: the reel also goes to the linked Facebook page (user, 2026-12-03: "in IG, it auto posts in my FB").
  const boxes = page.locator('[role=dialog] input[type=checkbox]');
  const switchAt = async (re) => {
    const texts = await page.evaluate(() => [...document.querySelectorAll('[role=dialog] input[type=checkbox]')]
      .map((e) => (e.parentElement?.parentElement?.parentElement?.parentElement?.innerText || '').replace(/\s+/g, ' ')));
    // The closest match: the switch whose own row text is the shortest one matching.
    let i = -1;
    texts.forEach((t, k) => { if (re.test(t) && (i < 0 || t.length < texts[i].length)) i = k; });
    return i < 0 ? null : boxes.nth(i);
  };
  const setSwitch = async (re, on) => {
    const sw = await switchAt(re);
    if (!sw) return null;
    if ((await sw.isChecked().catch(() => !on)) !== on) { await sw.click({ force: true }).catch(() => {}); await human(800, 1200); }
    return sw.isChecked().catch(() => null);
  };
  await setSwitch(/Facebook/, true);
  // "Add AI label" sits in the main panel now (2026-12-03); older layouts had it under Advanced settings.
  let aiLabel = (await setSwitch(/Add AI label/, true)) === true;
  if (!aiLabel) {
    await page.getByText(/^Advanced settings$/).first().click({ force: true, timeout: 5000 }).catch(() => {});
    await human();
    aiLabel = (await setSwitch(/Add AI label/, true)) === true;
  }
  const fb = await setSwitch(/Facebook/, true);
  if (fb !== true) throw new SocialError(fb === null ? "the Share to Facebook switch was not found" : "could not turn on Share to Facebook");
  // The header's "Share" (a div with role=button, not a <button>).
  const share = page.locator('[role=dialog] [role=button], [role=dialog] button').filter({ hasText: /^Share$/ }).first();
  await share.click({ timeout: 15000 }).catch(() => share.dispatchEvent('click'));
  for (let i = 0; i < 90; i++) {
    if (await page.getByText(/reel has been shared|post has been shared|Your reel has been shared/i).first().isVisible().catch(() => false)) {
      await page.keyboard.press('Escape').catch(() => {});
      return { posted: true, aiLabel };
    }
    if (await page.getByText(/couldn't be shared|could not be shared|Something went wrong/i).first().isVisible().catch(() => false)) throw new SocialError('Instagram said the reel could not be shared');
    await sleep(2000);
  }
  throw new SocialError('Instagram did not confirm the reel: check the profile before posting again');
}
