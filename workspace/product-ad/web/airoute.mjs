// Backup AI (user, 2026-11-27): when Claude's usage limit is reached, the same Claude Code run goes
// through the local OmniRoute gateway (http://localhost:20128) with another model, right away.
// Claude Code is pointed at OmniRoute with ANTHROPIC_BASE_URL / ANTHROPIC_AUTH_TOKEN /
// ANTHROPIC_MODEL (OmniRoute speaks the Anthropic Messages API), so the tools work the same.
//
// The OmniRoute key lives in this app's own .env (git-ignored), never in config.json:
//   OMNIROUTE_API_KEY=...  OMNIROUTE_MODEL=coding  OMNIROUTE_FAST_MODEL=fast  OMNIROUTE_BASE_URL=...
import fs from 'node:fs';
import path from 'node:path';

const LIMIT_RE = /usage limit|limit reached|limit will reset|hit your (?:[\w-]+ )?limit|out of (?:extra )?usage|rate[_ ]limit|credit balance is too low|\b429\b|overloaded_error|quota exceeded/i;

export function makeAiRoute(root, cfg) {
  const o = cfg.omniroute || {};
  const envBase = (() => { try { return (fs.readFileSync(path.join(root, '.env'), 'utf8').match(/^OMNIROUTE_BASE_URL=(.+)$/m) || [])[1]?.trim(); } catch { return ''; } })();
  const baseUrl = String(process.env.OMNIROUTE_BASE_URL || envBase || o.baseUrl || 'http://localhost:20128').replace(/\/+$/, '').replace(/\/v1$/, '');
  const keyFile = path.join(root, o.keyFile || '.omniroute.local.json');
  const stickyMs = (o.stickyMinutes ?? 60) * 60 * 1000;
  let backupUntil = 0; // after a limit, use OmniRoute first until then, then try Claude again
  const modeFile = path.join(root, 'web', 'ai-mode.json');
  const mode = () => { try { return JSON.parse(fs.readFileSync(modeFile, 'utf8')).mode || 'auto'; } catch { return 'auto'; } };

  const local = () => { try { return JSON.parse(fs.readFileSync(keyFile, 'utf8')); } catch { return {}; } };
  // Own .env of this app (OMNIROUTE_BASE_URL, OMNIROUTE_API_KEY, OMNIROUTE_MODEL, OMNIROUTE_FAST_MODEL),
  // read at run time; git-ignored. Env vars and .omniroute.local.json still win when set.
  const dotenv = () => {
    try {
      return Object.fromEntries(fs.readFileSync(path.join(root, '.env'), 'utf8').split(/\r?\n/)
        .filter((l) => /^OMNIROUTE_[A-Z_]+=/.test(l)).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).trim().replace(/^["']|["']$/g, '')]));
    } catch { return {}; }
  };
  const settings = () => {
    const l = local(), e = { ...dotenv(), ...Object.fromEntries(Object.entries(process.env).filter(([k]) => k.startsWith('OMNIROUTE_'))) };
    return { key: l.apiKey || e.OMNIROUTE_API_KEY || '', model: l.model || e.OMNIROUTE_MODEL || o.model || '', fast: l.fastModel || e.OMNIROUTE_FAST_MODEL || o.fastModel || '' };
  };
  const ready = () => { const s = settings(); return o.enabled !== false && !!s.key && !!s.model; };

  // Environment for a Claude Code run through OmniRoute. Every model slot (main, sonnet, haiku,
  // opus aliases) maps to the backup model, so "--model sonnet" never reaches Claude itself.
  function env() {
    const s = settings();
    return {
      ANTHROPIC_BASE_URL: baseUrl,
      ANTHROPIC_AUTH_TOKEN: s.key,
      ANTHROPIC_MODEL: s.model,
      ANTHROPIC_SMALL_FAST_MODEL: s.fast || s.model,
      ANTHROPIC_DEFAULT_SONNET_MODEL: s.model,
      ANTHROPIC_DEFAULT_OPUS_MODEL: s.model,
      ANTHROPIC_DEFAULT_HAIKU_MODEL: s.fast || s.model,
      CLAUDE_CODE_SUBAGENT_MODEL: s.model,
      // The backup model's real window (2026-12-06: glm-4.7-flash behind claude-free is 131k; Claude Code
      // assumed 1M for the unknown ID, never compacted, and OmniRoute refused the request with a 503).
      CLAUDE_CODE_MAX_CONTEXT_TOKENS: String(o.contextTokens || 128000),
      CLAUDE_CODE_AUTO_COMPACT_WINDOW: String(Math.max(100000, Math.min(o.compactTokens || 100000, (o.contextTokens || 128000) - 8000))),
    };
  }

  async function reachable() {
    try {
      const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 4000);
      const r = await fetch(`${baseUrl}/v1/models`, { headers: { authorization: `Bearer ${settings().key}` }, signal: ctl.signal });
      clearTimeout(t);
      return r.ok;
    } catch { return false; }
  }

  return {
    // A failed run: any limit wording. A run that exited 0: only Claude's own limit notice, and only
    // when it is most of what came back (a normal answer can mention "rate limit").
    isLimit: (out, code) => {
      const tail = String(out || '').slice(-4000);
      if (code !== 0) return LIMIT_RE.test(tail);
      return /hit your (?:[\w-]+ )?limit|usage limit reached|limit will reset/i.test(tail) && tail.trim().length < 600;
    },
    useBackupFirst: () => ready() && (mode() === 'omniroute' || (mode() === 'auto' && Date.now() < backupUntil)),
    markLimited: () => { backupUntil = Date.now() + stickyMs; },
    ready, reachable, env,
    // Manual switch (user, 2026-11-27): "auto" (Claude, OmniRoute after a limit), "omniroute" (always),
    // "claude" (never the backup). Kept in web/ai-mode.json so a restart keeps the choice.
    setMode: (m) => {
      if (!['auto', 'omniroute', 'claude'].includes(m)) throw new Error('mode is auto, omniroute or claude');
      if (m === 'omniroute' && !ready()) throw new Error('OmniRoute is not set up: add OMNIROUTE_API_KEY and OMNIROUTE_MODEL to .env');
      fs.writeFileSync(modeFile, JSON.stringify({ mode: m, at: new Date().toISOString() }) + '\n');
      if (m !== 'auto') backupUntil = 0;
    },
    status: () => {
      const m = mode(), onBackup = ready() && (m === 'omniroute' || (m === 'auto' && Date.now() < backupUntil));
      return { mode: m, backup: ready(), model: settings().model || null, baseUrl, onBackup, until: m === 'auto' && backupUntil > Date.now() ? new Date(backupUntil).toISOString() : null };
    },
  };
}
