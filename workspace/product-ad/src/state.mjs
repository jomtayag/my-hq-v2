// Job state (which clips are done) and the per-account credit ledger.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const JOBS_DIR = path.join(ROOT, 'jobs');
export const PROFILES_DIR = path.join(ROOT, 'profiles');
const LEDGER = path.join(ROOT, 'accounts.json');

export function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}
export function writeJson(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(data, null, 2));
}

export function loadConfig() {
  return readJson(path.join(ROOT, 'config.json'), null) || (() => { throw new Error('config.json missing'); })();
}

export function jobDir(job) { return path.join(JOBS_DIR, job); }

export function loadJobState(job) {
  return readJson(path.join(jobDir(job), 'state.json'), { clips: {} });
}
export function saveJobState(job, state) {
  writeJson(path.join(jobDir(job), 'state.json'), state);
}

export function loadLedger(cfg) {
  const ledger = readJson(LEDGER, {});
  for (const a of cfg.accounts) {
    if (!ledger[a.id]) ledger[a.id] = { remaining: cfg.creditsPerAccount, exhausted: false, log: [] };
  }
  return ledger;
}
export function saveLedger(ledger) { writeJson(LEDGER, ledger); }

// First account that can still pay for one clip.
// prefer: stay on this account (same ad, same Flow project) while it can pay for a clip.
// Otherwise start on the account with the most credits (a full one first).
export function pickAccount(cfg, ledger, prefer = null) {
  // newUi: the account showed Flow's new agent-only UI (see flow.mjs NewUiError). Skipped for a
  // day, then tried again in case the tool learns it or Google rolls it back.
  const newUi = (e) => e.newUi && Date.now() - Date.parse(e.newUi) < 24 * 3600e3;
  const ok = (a) => !ledger[a.id].exhausted && !newUi(ledger[a.id]) && ledger[a.id].remaining >= cfg.creditsPerClip;
  const p = prefer && cfg.accounts.find((a) => a.id === prefer);
  if (p && ok(p)) return p;
  const usable = cfg.accounts.filter(ok);
  usable.sort((a, b) => ledger[b.id].remaining - ledger[a.id].remaining);
  return usable[0] || null;
}

export function spend(ledger, accountId, credits, note) {
  const e = ledger[accountId];
  e.remaining = Math.max(0, e.remaining - credits);
  e.log.push({ at: new Date().toISOString(), credits: -credits, note });
}

export function markNewUi(ledger, accountId) {
  const e = ledger[accountId];
  e.newUi = new Date().toISOString();
  e.log.push({ at: e.newUi, credits: 0, note: 'new agent-only Flow UI: skipped for a day' });
}

export function markExhausted(ledger, accountId, note) {
  const e = ledger[accountId];
  e.exhausted = true;
  e.log.push({ at: new Date().toISOString(), credits: 0, note: `exhausted: ${note}` });
}
