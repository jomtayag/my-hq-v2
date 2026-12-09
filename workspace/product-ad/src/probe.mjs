// Debug helper: opens an account's Flow, goes into its newest project (or a given project URL),
// and dumps the page's controls + screenshot to calib/<step>.*  Creates nothing, spends nothing.
// Usage: node src/probe.mjs <account> <step> [projectUrl]
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, loadConfig } from './state.mjs';
import { attach } from './chrome.mjs';
import { openFlow } from './flow.mjs';

const [account = 'acc1', step = 'probe', projectUrl] = process.argv.slice(2);
const cfg = loadConfig();
const s = await attach(cfg, account);
const page = await openFlow(s.context, cfg);
if (projectUrl) await page.goto(projectUrl, { waitUntil: 'domcontentloaded' });
else {
  const href = await page.evaluate(() => [...document.querySelectorAll('a[href*="/project/"]')].map((a) => a.href)[0]);
  if (href) await page.goto(href, { waitUntil: 'domcontentloaded' });
}
await page.waitForTimeout(6000);
const dir = path.join(ROOT, 'calib');
fs.mkdirSync(dir, { recursive: true });
const items = await page.evaluate(() => [...document.querySelectorAll('button, a, [role], textarea, input, select, [contenteditable]')]
  .filter((e) => e.getClientRects().length || e.tagName === 'INPUT')
  .map((e) => ({ tag: e.tagName.toLowerCase(), role: e.getAttribute('role'), aria: e.getAttribute('aria-label'), placeholder: e.getAttribute('placeholder'),
    ce: e.getAttribute('contenteditable'), text: (e.innerText || '').trim().replace(/\s+/g, ' ').slice(0, 70) })));
fs.writeFileSync(path.join(dir, `${step}.json`), JSON.stringify({ url: page.url(), items }, null, 1));
await page.screenshot({ path: path.join(dir, `${step}.png`) });
console.log(page.url(), items.length, 'elements');
await s.browser.close();
process.exit(0);
