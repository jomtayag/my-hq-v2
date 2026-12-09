// Reads the real credit balance of every account from Flow into the ledger (accounts.json).
// Flow refills credits on its own, so the ledger can say "empty" while the accounts are full:
// the generators call this once before giving up with "no account has credits".
import { attach } from './chrome.mjs';
import { openFlow, readBalance } from './flow.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { saveLedger, ROOT } from './state.mjs';

export async function syncBalances(cfg, ledger, log = console.log) {
  for (const a of cfg.accounts) {
    let s = null;
    try {
      s = await attach(cfg, a.id);
      const page = await openFlow(s.context, cfg).catch(() => null);
      const bal = page ? await readBalance(page) : null;
      if (bal === null) { log(`${a.id}: balance not shown (signed in?)`); continue; }
      ledger[a.id].remaining = bal;
      ledger[a.id].exhausted = bal < cfg.creditsPerClip;
      ledger[a.id].log.push({ at: new Date().toISOString(), note: `synced from Flow: ${bal}` });
      log(`${a.id}: ${bal} credits`);
    } catch (e) {
      log(`${a.id}: could not read the balance (${e.message.split('\n')[0]})`);
    } finally {
      await s?.browser.close().catch(() => {});
    }
  }
  saveLedger(ledger);
  return ledger;
}

// One account at a time (user, 2026-11-25): start with the last used account, open it and read
// its real balance; enough credits = use it (the open browser is handed back), else close it and
// try the next account in config order. Never opens every account up front.
const LAST = path.join(ROOT, 'last-account.txt');
export const lastAccount = () => { try { return fs.readFileSync(LAST, 'utf8').trim() || null; } catch { return null; } };
export const setLastAccount = (id) => { try { fs.writeFileSync(LAST, id); } catch {} };

export async function findAccount(cfg, ledger, log = console.log, { prefer = null, skip = new Set() } = {}) {
  const ids = cfg.accounts.map((a) => a.id);
  const first = [prefer, lastAccount()].find((x) => x && ids.includes(x));
  const at = first ? ids.indexOf(first) : 0;
  // Parallel ads (user, 2026-12-01): while another ad is generating in Flow (PA_FLOW_PEERS=1 from
  // the studio), stay on the account in use; never switch accounts under a running ad.
  const peers = process.env.PA_FLOW_PEERS === '1' && lastAccount();
  const order = peers ? [peers] : [...ids.slice(at), ...ids.slice(0, at)];
  const newUi = (e) => e?.newUi && Date.now() - Date.parse(e.newUi) < 24 * 3600e3;
  // Maxed accounts are remembered (user, 2026-12-08: "it should remember which accounts has already maxed
  // so it wont open and check it again - so if all maxed - it will just automatically generate photos"):
  // an account last seen (checked or spent) below one clip's credits is not opened again for
  // cfg.recheckMaxedHours (default 3). Flow refills each account to 50 about once a day, so it is
  // checked again after that. All maxed: null right away, and the ad becomes a photo post.
  const recheckMs = (Number(cfg.recheckMaxedHours) || 3) * 3600e3;
  const lastSeen = (e) => Math.max(0, ...(e?.log || []).map((x) => Date.parse(x.at) || 0));
  const maxed = (e) => e && Number(e.remaining) < cfg.creditsPerClip && Date.now() - lastSeen(e) < recheckMs;
  const skipped = order.filter((id) => !skip.has(id) && !newUi(ledger[id]) && maxed(ledger[id]));
  if (skipped.length) log(`${skipped.join(', ')}: maxed (seen in the last ${Math.round(recheckMs / 3600e3)} h), not opened`);
  for (const id of order) {
    if (skip.has(id) || newUi(ledger[id]) || maxed(ledger[id])) continue;
    let s = null;
    try {
      log(`${id}: opening to check credits`);
      s = await attach(cfg, id);
      const page = await openFlow(s.context, cfg).catch(() => null);
      const bal = page ? await readBalance(page) : null;
      // Keep the Flow tab open: closing the only tab closes the window, and generation reuses it.
      if (bal === null) log(`${id}: balance not shown (signed in?), next account`);
      else {
        ledger[id].remaining = bal;
        ledger[id].exhausted = bal < cfg.creditsPerClip;
        ledger[id].log.push({ at: new Date().toISOString(), note: `checked in Flow: ${bal}` });
        saveLedger(ledger);
        if (bal >= cfg.creditsPerClip) {
          log(`${id}: ${bal} credits, generating here`);
          setLastAccount(id);
          return { acc: cfg.accounts.find((a) => a.id === id), session: { account: id, ...s } };
        }
        log(`${id}: only ${bal} credits, next account`);
      }
    } catch (e) {
      log(`${id}: could not check credits (${e.message.split('\n')[0]}), next account`);
    }
    await s?.browser.close().catch(() => {});
  }
  return null;
}
