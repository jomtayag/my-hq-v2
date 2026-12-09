// Uploads final videos to Google Drive through drive.google.com in the main-account Chrome
// profile (the Drive connector refuses files over 10 MB; ad videos are ~30 MB).
import fs from 'node:fs';
import path from 'node:path';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class DriveError extends Error {}

// Opens a folder; throws when the profile is not signed in.
async function openFolder(page, folderId) {
  await page.goto(`https://drive.google.com/drive/folders/${folderId}`, { waitUntil: 'domcontentloaded' });
  await sleep(5000);
  if (/accounts\.google\.com|ServiceLogin/.test(page.url())) throw new DriveError('The main Chrome profile is not signed in. Run: node src/cli.mjs login main');
}

async function listed(page, title) {
  return page.getByText(title, { exact: true }).first().isVisible().catch(() => false);
}

// Returns the id of the folder `name` inside `parentId`, creating it when missing.
export async function ensureFolder(page, parentId, name) {
  await openFolder(page, parentId);
  const open = async () => {
    const item = page.getByText(name, { exact: true }).first();
    if (!(await item.isVisible().catch(() => false))) return null;
    await item.dblclick();
    for (let i = 0; i < 20; i++) {
      await sleep(500);
      const m = /\/folders\/([\w-]+)/.exec(page.url());
      if (m && m[1] !== parentId) return m[1];
    }
    return null;
  };
  const found = await open();
  if (found) return found;
  await page.getByRole('button', { name: /^New$/ }).first().click();
  await sleep(1200);
  await page.getByRole('menuitem', { name: /New folder/ }).first().click();
  await sleep(1200);
  await page.keyboard.press('Control+A');
  await page.keyboard.insertText(name);
  await page.keyboard.press('Enter');
  await sleep(3500);
  const id = await open();
  if (!id) throw new DriveError(`Could not create the Drive folder "${name}"`);
  return id;
}

// Uploads `file` into the folder as `title`. Returns "uploaded" or "already there".
// replace: a re-edited final (user, 2026-11-26): the old copy goes to Drive's trash (it can be
// restored from there for 30 days), then the new one is uploaded under the same name.
export async function uploadToFolder(page, folderId, file, title, tmpDir, { replace = false } = {}) {
  await openFolder(page, folderId);
  let trashed = false;
  if (await listed(page, title)) {
    if (!replace) return 'already there';
    await page.getByText(title, { exact: true }).first().click();
    await sleep(800);
    await page.keyboard.press('Delete');
    for (let i = 0; i < 20 && await listed(page, title); i++) await sleep(750);
    if (await listed(page, title)) throw new DriveError(`Could not move the old ${title} to the trash`);
    trashed = true;
  }
  // Drive names the file after the local name, so upload a copy named `title`.
  fs.mkdirSync(tmpDir, { recursive: true });
  const named = path.join(tmpDir, title);
  fs.copyFileSync(file, named);
  // New > File upload opens a file chooser; if it does not come up, give the file straight to
  // Drive's hidden upload input instead.
  let sent = false;
  for (let i = 0; i < 2 && !sent; i++) {
    await page.keyboard.press('Escape').catch(() => {});
    await page.getByRole('button', { name: /^New$/ }).first().click();
    await sleep(1500);
    const chooser = page.waitForEvent('filechooser', { timeout: 10000 }).catch(() => null);
    await page.getByRole('menuitem', { name: /File upload/ }).first().click({ timeout: 8000 }).catch(() => {});
    const fc = await chooser;
    if (fc) { await fc.setFiles(named); sent = true; }
  }
  if (!sent) {
    const input = page.locator('input[type=file]:not([webkitdirectory])').last();
    if (!(await input.count())) throw new DriveError('Drive upload button did not open a file chooser');
    await input.setInputFiles(named);
  }
  // Wait for Drive's "upload complete" notice, then for the file in the folder list.
  const end = Date.now() + 10 * 60000;
  while (Date.now() < end) {
    await sleep(4000);
    const text = (await page.evaluate(() => document.body.innerText).catch(() => '')).toLowerCase();
    if (/upload failed|couldn.t upload|can.t upload/.test(text)) throw new DriveError(`Drive upload failed for ${title}`);
    if (/\b\d+ uploads? complete/.test(text) && await listed(page, title)) {
      fs.rmSync(named, { force: true });
      return trashed ? 'replaced (old copy in Drive trash)' : 'uploaded';
    }
  }
  throw new DriveError(`Timed out uploading ${title}`);
}
