// One Chrome instance (one debug port) with one Chrome profile per Google account:
//   acc1 -> "Default", acc2 -> "Profile 2", acc3 -> "Profile 3" (config.accounts[].profile overrides).
// The user signs in to each profile by hand once; the script only attaches. Each attach opens a
// window for that profile, and closing the session closes that window again.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { PROFILES_DIR } from './state.mjs';

const PORT = 9300;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function profileFor(cfg, accountId) {
  // 'main' = the user's main Google account (Drive uploads only, never used for Flow credits).
  if (accountId === 'main') return cfg.drive?.profile || 'Profile 9';
  // 'tiktok' = the TikTok posting account (TikTok Studio only).
  if (accountId === 'tiktok') return cfg.tiktok?.profile || 'Profile 10';
  // Instagram and YouTube posting (user, 2026-12-03): the same posting profile unless set apart.
  if (accountId === 'instagram') return cfg.instagram?.profile || cfg.tiktok?.profile || 'Profile 10';
  if (accountId === 'youtube') return cfg.youtube?.profile || cfg.tiktok?.profile || 'Profile 10';
  // 'vidogrid' = the one VidoGrid studio account (user, 2026-12-09: its own profile, never rotated).
  if (accountId === 'vidogrid') return cfg.vidogrid?.profile || 'Profile 11';
  const i = cfg.accounts.findIndex((a) => a.id === accountId);
  if (i < 0) throw new Error(`unknown account ${accountId}`);
  return cfg.accounts[i].profile || (i === 0 ? 'Default' : `Profile ${i + 1}`);
}

// All profiles live in one user-data folder (profiles/acc1 holds the original account 1 login).
export const userDataDir = () => path.join(PROFILES_DIR, 'acc1');

async function isUp() {
  try { return (await fetch(`http://127.0.0.1:${PORT}/json/version`)).ok; } catch { return false; }
}

function openWindow(cfg, accountId, url) {
  fs.mkdirSync(userDataDir(), { recursive: true });
  spawn(cfg.chromePath, [
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${userDataDir()}`,
    `--profile-directory=${profileFor(cfg, accountId)}`,
    '--no-first-run', '--no-default-browser-check',
    // Keep Flow running at full speed while the window is behind other windows, unfocused or
    // minimized (Chrome otherwise throttles timers and pauses rendering there).
    '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling',
    url
  ], { detached: true, stdio: 'ignore' }).unref();
}

// Opens (or starts Chrome with) a window for the account's profile, for the user to sign in.
export async function launchChrome(cfg, accountId, url) {
  openWindow(cfg, accountId, url || cfg.flowUrl);
  for (let i = 0; i < 40; i++) { if (await isUp()) return PORT; await sleep(500); }
  throw new Error(`Chrome did not open its debug port ${PORT}`);
}

// Windows in use by running scripts: { cdpTargetId: pid }.
const IN_USE = () => path.join(PROFILES_DIR, 'tabs-in-use.json');
function readInUse() {
  let m = {}; try { m = JSON.parse(fs.readFileSync(IN_USE(), 'utf8')); } catch {}
  for (const [k, pid] of Object.entries(m)) if (!alive(pid)) delete m[k];
  return m;
}
const writeInUse = (m) => { try { fs.writeFileSync(IN_USE(), JSON.stringify(m)); } catch {} };
function alive(pid) { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } }
async function targetId(page) {
  try { const s = await page.context().newCDPSession(page); const { targetInfo } = await s.send('Target.getTargetInfo'); await s.detach(); return targetInfo.targetId; }
  catch { return `x-${Math.random()}`; }
}

// Returns { browser, context, page } for one account. context.pages() only shows this account's
// window, and browser.close() closes that window and disconnects (Chrome keeps running).
export async function attach(cfg, accountId) {
  const marker = `pa-${accountId}-${Date.now()}`;
  const wasUp = await isUp();
  openWindow(cfg, accountId, `data:text/html,<title>${marker}</title>${marker}`);
  if (!wasUp) for (let i = 0; i < 40 && !(await isUp()); i++) await sleep(500);
  await sleep(2500); // let the new window finish opening before attaching
  let browser = null;
  for (let i = 0; i < 6 && !browser; i++) {
    browser = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`).catch(() => null);
    if (!browser) await sleep(1500);
  }
  if (!browser) throw new Error('Could not attach to Chrome');
  let page = null;
  for (let i = 0; i < 40 && !page; i++) {
    page = browser.contexts().flatMap((c) => c.pages()).find((p) => p.url().includes(marker)) || null;
    if (!page) await sleep(500);
  }
  if (!page) throw new Error(`Chrome window for ${accountId} (${profileFor(cfg, accountId)}) did not open`);
  // Close leftover windows (other profiles, finished steps), but never a window another running
  // script still uses (parallel ads, user 2026-12-01): those are listed in tabs-in-use.json with a
  // live process id. A window opened in the last 2 minutes and not yet listed is also kept.
  const myId = await targetId(page);
  const inUse = readInUse();
  inUse[myId] = process.pid; writeInUse(inUse);
  process.once('exit', () => { const u = readInUse(); if (u[myId] === process.pid) { delete u[myId]; writeInUse(u); } });
  for (const p of browser.contexts().flatMap((c) => c.pages())) {
    if (p === page) continue;
    const fresh = /pa-[\w-]+?-(\d{13})/.exec(p.url());
    if (fresh && Date.now() - Number(fresh[1]) < 120000) continue;
    const owner = inUse[await targetId(p)];
    if (owner && owner !== process.pid && alive(owner)) continue;
    await p.close().catch(() => {});
  }
  await page.bringToFront().catch(() => {});
  // Background mode (config chromeBackground, default on): the window is moved off-screen so
  // generation and account switching run without covering the user's screen. It stays a normal
  // (not minimized) window, so Flow keeps rendering and clicks still work.
  if (cfg.chromeBackground !== false) {
    try {
      const s = await page.context().newCDPSession(page);
      const { windowId } = await s.send('Browser.getWindowForTarget');
      await s.send('Browser.setWindowBounds', { windowId, bounds: { windowState: 'normal' } });
      await s.send('Browser.setWindowBounds', { windowId, bounds: { left: -3000, top: 0, width: 1600, height: 1000 } });
      await s.detach();
    } catch { /* stays visible; still works */ }
  } else {
    // On-screen mode: Chrome reopens windows where the last one was, which can be the old
    // off-screen spot. Pull it back if so.
    try {
      const s = await page.context().newCDPSession(page);
      const { windowId, bounds } = await s.send('Browser.getWindowForTarget');
      if ((bounds.left ?? 0) < -1000) {
        await s.send('Browser.setWindowBounds', { windowId, bounds: { windowState: 'normal' } });
        await s.send('Browser.setWindowBounds', { windowId, bounds: { left: 40, top: 20, width: 1500, height: 950 } });
      }
      await s.detach();
    } catch { /* ignore */ }
  }
  return {
    page,
    context: { pages: () => [page], newPage: async () => page },
    // Keeps this window open (it becomes the one window); only disconnects the script.
    browser: { close: async () => { await browser.close().catch(() => {}); } }
  };
}

export function portFor() { return PORT; }

// Brings an automation window back on-screen (after background work) so the user can act in it.
export async function showWindow(page) {
  try {
    const s = await page.context().newCDPSession(page);
    const { windowId } = await s.send('Browser.getWindowForTarget');
    await s.send('Browser.setWindowBounds', { windowId, bounds: { windowState: 'normal' } });
    await s.send('Browser.setWindowBounds', { windowId, bounds: { left: 0, top: 0, width: 1600, height: 1000 } });
    await s.send('Browser.setWindowBounds', { windowId, bounds: { windowState: 'maximized' } });
    await s.detach();
  } catch { /* ignore */ }
  await page.bringToFront().catch(() => {});
}

// Opens the posting profile (TikTok, Instagram, YouTube, Facebook are signed in there) in a new
// on-screen window for the user (sidebar link, user 2026-12-04). Its tabs are listed in
// tabs-in-use.json under the server's process id, so attach() does not close them while you use them.
export const SOCIAL_URLS = ['https://www.tiktok.com/tiktokstudio', 'https://www.instagram.com/', 'https://studio.youtube.com/', 'https://www.facebook.com/'];
export async function openSocial(cfg, ownerPid = process.pid) {
  const wasUp = await isUp();
  fs.mkdirSync(userDataDir(), { recursive: true });
  spawn(cfg.chromePath, [
    `--remote-debugging-port=${PORT}`, `--user-data-dir=${userDataDir()}`,
    `--profile-directory=${profileFor(cfg, 'tiktok')}`, '--no-first-run', '--no-default-browser-check',
    '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling',
    '--new-window', ...SOCIAL_URLS
  ], { detached: true, stdio: 'ignore' }).unref();
  if (!wasUp) for (let i = 0; i < 40 && !(await isUp()); i++) await sleep(500);
  let kept = 0;
  for (let i = 0; i < 10 && kept < SOCIAL_URLS.length; i++) {
    await sleep(1000);
    const list = await fetch(`http://127.0.0.1:${PORT}/json/list`).then((r) => r.json()).catch(() => []);
    const inUse = readInUse();
    const hosts = /tiktok\.com|instagram\.com|youtube\.com|facebook\.com|accounts\.google\.com/;
    kept = 0;
    for (const t of list) if (t.type === 'page' && hosts.test(t.url) && !inUse[t.id]) { inUse[t.id] = ownerPid; kept++; }
    writeInUse(inUse);
  }
  return { opened: SOCIAL_URLS.length };
}
