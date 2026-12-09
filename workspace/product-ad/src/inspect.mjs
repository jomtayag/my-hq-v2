// Calibration helper: attaches to an account's Chrome (does not close it),
// dumps the current Flow page's controls and a screenshot to calib/<step>.*
// Usage: node src/inspect.mjs <account> <step> [click-text]
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { ROOT, loadConfig } from './state.mjs';
import { portFor } from './chrome.mjs';

const [account = 'acc1', step = 'home', clickText] = process.argv.slice(2);
const cfg = loadConfig();
const browser = await chromium.connectOverCDP(`http://127.0.0.1:${portFor(cfg, account)}`);
const ctx = browser.contexts()[0];
const page = ctx.pages().find((p) => p.url().includes('labs.google')) || ctx.pages()[0];

if (clickText) {
  const loc = page.getByRole('button', { name: clickText }).or(page.getByText(clickText, { exact: true })).first();
  await loc.click({ timeout: 10000 });
  await page.waitForTimeout(4000);
}

const dir = path.join(ROOT, 'calib');
fs.mkdirSync(dir, { recursive: true });
const items = await page.evaluate(() => {
  const els = [...document.querySelectorAll('button, a, [role], textarea, input, select, [contenteditable=true], video')];
  return els.filter((e) => e.getClientRects().length || e.tagName === 'INPUT').map((e) => ({
    tag: e.tagName.toLowerCase(),
    role: e.getAttribute('role'),
    aria: e.getAttribute('aria-label'),
    type: e.getAttribute('type'),
    accept: e.getAttribute('accept'),
    placeholder: e.getAttribute('placeholder'),
    text: (e.innerText || '').trim().replace(/\s+/g, ' ').slice(0, 70)
  }));
});
fs.writeFileSync(path.join(dir, `${step}.json`), JSON.stringify({ url: page.url(), items }, null, 1));
await page.screenshot({ path: path.join(dir, `${step}.png`) });
console.log(page.url(), items.length, 'elements');
process.exit(0);
