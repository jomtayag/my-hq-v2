// Calibration helper: attaches to the open automation Chrome (does not close it), runs simple
// steps, and dumps controls + screenshot to calib/<step>.*
// Usage: node src/explore.mjs <step> "key:Escape" "click:Agent settings" "text:Video" "wait:3000"
//   click:<name>  clicks a button/menuitem/tab/radio with that accessible name (or exact text)
//   text:<text>   clicks the first element with that visible text
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { ROOT, loadConfig } from './state.mjs';
import { portFor } from './chrome.mjs';

const [step = 'explore', ...actions] = process.argv.slice(2);
const cfg = loadConfig();
const browser = await chromium.connectOverCDP(`http://127.0.0.1:${portFor(cfg)}`);
const page = browser.contexts().flatMap((c) => c.pages()).find((p) => p.url().includes('flow.google')) || browser.contexts()[0].pages()[0];
for (const a of actions) {
  const [kind, ...rest] = a.split(':');
  const arg = rest.join(':');
  if (kind === 'key') await page.keyboard.press(arg);
  else if (kind === 'wait') await page.waitForTimeout(Number(arg));
  else if (kind === 'click') {
    const loc = ['button', 'menuitem', 'tab', 'radio', 'option', 'link'].map((r) => page.getByRole(r, { name: arg, exact: true }))
      .reduce((x, y) => x.or(y)).or(page.getByText(arg, { exact: true }));
    await loc.first().click({ timeout: 8000 });
  } else if (kind === 'text') await page.getByText(arg).first().click({ timeout: 8000 });
  await page.waitForTimeout(1500);
}
const dir = path.join(ROOT, 'calib');
fs.mkdirSync(dir, { recursive: true });
const items = await page.evaluate(() => [...document.querySelectorAll('button, a, [role], textarea, input, select, [contenteditable]')]
  .filter((e) => e.getClientRects().length)
  .map((e) => ({ tag: e.tagName.toLowerCase(), role: e.getAttribute('role'), aria: e.getAttribute('aria-label'), checked: e.getAttribute('aria-checked') || e.getAttribute('aria-selected'),
    text: (e.innerText || '').trim().replace(/\s+/g, ' ').slice(0, 80) })));
fs.writeFileSync(path.join(dir, `${step}.json`), JSON.stringify({ url: page.url(), items }, null, 1));
await page.screenshot({ path: path.join(dir, `${step}.png`) });
for (const i of items) if (!/^(mat-icon|mat-divider)$/.test(i.tag) && i.role !== 'tooltip') console.log([i.tag, i.role, i.aria, i.checked, i.text].filter(Boolean).join(' | '));
process.exit(0);
