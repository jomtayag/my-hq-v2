// Runs one product ad end to end in the background, step by step, and stops at approval points.
// Up to 3 ads run at once (config parallelAds), each in its own Chrome window in Flow. Progress lives in jobs/<job>/web.json and
// jobs/<job>/web-log.txt so the page can show it and a restart can resume.
//
// Thinking steps (research, prompts, QA, thumbnails text, captions, redo fixes) run through
// Claude Code on this PC (`claude -p`), following agents/product-ad.md. Everything else is the
// existing CLI (node src/cli.mjs ...).
import fs from 'node:fs';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { setBrowserVisible } from '../src/window.mjs';
import { innerShirtCaption, INNER_SHIRT_WARNING } from '../src/post.mjs';
import { BUILDS, buildOf, lockBuild } from '../src/build.mjs';
import { ACTIVITIES as DAILY_ACTIVITIES, photoPrompts as dailyPhotoPrompts } from '../src/daily.mjs'; // 2026-12-05: resume lost daily photo sets
// The character's fixed body build (characters/<id>/character.json "build"), told to every plan
// writer (user, 2026-11-29: Mizuhara stays slim in every character and product video and image).
const ROOT_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const buildRule = (id) => {
  const b = buildOf(ROOT_DIR, id);
  return b ? ` BODY BUILD (fixed, the user's rule): ${BUILDS[b] || b}. character.look must say this build (e.g. "slim, healthy build, not skinny"); never write fuller, plump, chubby, heavy, baby fat or a round/full/wide face, even when shortening.` : '';
};
import { makeAiRoute } from './airoute.mjs';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const AGENT = path.resolve(ROOT, '..', '..', 'agents', 'product-ad.md').replace(/\\/g, '/');
export const CREATOR_AGENT = path.resolve(ROOT, '..', '..', 'agents', 'creator-video.md').replace(/\\/g, '/');
const CHARS = path.join(ROOT, 'characters');
const JOBS = path.join(ROOT, 'jobs');

export const jobPath = (job, ...p) => path.join(JOBS, job, ...p);
const readJson = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const writeJson = (f, v) => fs.writeFileSync(f, JSON.stringify(v, null, 2) + '\n');

export const webState = (job) => readJson(jobPath(job, 'web.json'), null);
export function saveWeb(job, patch) {
  const cur = webState(job) || {};
  const next = { ...cur, ...patch, updatedAt: new Date().toISOString() };
  writeJson(jobPath(job, 'web.json'), next);
  return next;
}
export function logLine(job, line) {
  logTo(jobPath(job, 'web-log.txt'), line);
}
const logTo = (file, line) => fs.appendFileSync(file, `[${new Date().toLocaleTimeString()}] ${line}\n`);
const isCreator = (job) => webState(job)?.kind === 'creator';

// Stages in order. "wait" stages stop for the user when approval is on.
export const STAGES = ['plan', 'review-plan', 'clip1', 'review-clip1', 'clip2', 'review-clip2', 'clip3', 'review-clip3',
  'thumbs', 'pick-thumb', 'assemble', 'caption', 'drive', 'done'];
// An ad has 1-3 clips (demo ads 1 or 2, user 2026-11-27): stages for clips it does not have are skipped.
export const adClipCount = (job) => readJson(jobPath(job, 'prompts.json'), {})?.clips?.length || webState(job)?.clips || 3;
export const adStages = (job) => STAGES.filter((s) => { const m = /^(?:review-)?clip(\d)$/.exec(s); return !m || Number(m[1]) <= adClipCount(job); });
const WAITS = { 'review-plan': 'Approve the plan', 'review-clip1': 'Approve clip 1', 'review-clip2': 'Approve clip 2', 'review-clip3': 'Approve clip 3', 'pick-thumb': 'Pick a thumbnail' };
export const STAGE_LABEL = {
  plan: 'Researching the product and writing the prompts', 'review-plan': 'Waiting: approve the plan',
  clip1: 'Generating clip 1 in Google Flow', 'review-clip1': 'Waiting: approve clip 1',
  clip2: 'Generating clip 2 in Google Flow', 'review-clip2': 'Waiting: approve clip 2',
  clip3: 'Generating clip 3 in Google Flow', 'review-clip3': 'Waiting: approve clip 3',
  thumbs: 'Making 3 thumbnails (0 credits)', 'pick-thumb': 'Waiting: pick a thumbnail',
  assemble: 'Editing the final video', caption: 'Writing the caption and hashtags', drive: 'Uploading to Google Drive', done: 'Done'
};

// ---------- child processes ----------
// logFile: write the output there instead of the job's log (character setup has no job).
function run(job, cmd, args, { input, label, side = false, logFile, env } = {}) {
  const logLine = (_, l) => logTo(logFile || jobPath(job, 'web-log.txt'), l);
  return new Promise((resolve) => {
    logLine(job, `â–¶ ${label || [cmd, ...args].join(' ')}`);
    const child = spawn(cmd, args, { cwd: ROOT, shell: process.platform === 'win32', windowsHide: true, ...(env ? { env: { ...process.env, ...env } } : {}) });
    // side = a helper running next to the main step (never the one Stop/kill tracks).
    let out = '';
    const onData = (d) => {
      const s = d.toString();
      out += s;
      for (let l of s.split(/\r?\n/)) {
        l = l.replace(/\x1b\[[0-9;]*m/g, '').replace(/^\[\d+:\d+:\d+ [AP]M\] /, '');
        if (!l.trim() || /^Permission allow rule/.test(l)) continue; // Claude Code settings warnings
        logLine(job, l.slice(0, 400));
      }
    };
    child.stdout.on('data', onData);
    child.stderr.on('data', onData);
    if (input) { child.stdin.write(input); }
    child.stdin.end();
    child.on('close', (code) => resolve({ code, out }));
  });
}

const cli = (job, ...args) => run(job, 'node', ['src/cli.mjs', ...args], { label: `cli ${args.join(' ')}` });
const ai = makeAiRoute(ROOT, JSON.parse(fs.readFileSync(path.join(ROOT, 'config.json'), 'utf8')));

// Claude Code, headless, with only the tools these steps need. Nothing that spends credits.
// opts.model: a faster model for narrow, checklist-style steps (AI check, caption).
// opts.side: runs next to the main step (see prepAhead).
// creator: the creator-video agent (character videos) instead of product-ad.
// Endings vary from video to video (user, 2026-12-06: "make sure this also applies with other commands -
// they should not always look the same ending"). Daily, dance, exercise and nature ideas carry their own.
const AD_ENDINGS = [
  'she holds the product up beside her face and smiles warmly at the viewer',
  'she points down toward the bottom of the screen with a playful wink',
  'she gives a happy thumbs up while showing the product',
  'she looks down at the product, then back at the viewer with a satisfied nod',
  'she laughs softly and gives a small wave to the viewer',
  'she strikes a relaxed, natural pose and tilts her head with a smile',
  'she hugs the product lightly and grins',
  'she does a tiny happy shoulder shimmy, still showing the product',
];
const VIDEO_ENDINGS = [
  'she gives the viewer a proud little grin and a thumbs up',
  'she laughs at something off camera and shakes her head',
  'she gives a small happy wave to the viewer',
  'she tilts her head and smiles warmly',
  'she gives a playful wink and a peace sign',
  'she breathes in the fresh air and smiles at the view',
  'she turns toward the viewer mid-task and laughs softly',
];
function endingLine(ad) {
  const pool = ad ? AD_ENDINGS : VIDEO_ENDINGS;
  return `ENDING FOR THIS VIDEO (endings must differ from video to video): the last clip's endPose: ${pool[Math.floor(Math.random() * pool.length)]}${ad ? ' (adapt it to the product and the dialogue; a wearable stays worn)' : ''}. Never end on her looking tired or exhausted unless the idea asks for it.
`;
}

function claude(job, task, { model, side, creator = !!job && isCreator(job), logFile, where, forceBackup } = {}) {
  const prompt = `You are the ${creator ? 'creator-video' : 'product-ad'} agent. Read and follow ${creator ? CREATOR_AGENT : AGENT} (all rules and every lesson in "Lessons from review").
Work only in C:/laragon/www/my-hq-v2/workspace/product-ad on ${where || `job "${job}" (folder jobs/${job})`}.
NEVER run generate, redo, thumbs, download, assemble, capcut, drive-upload or anything that spends Google Flow credits; the website runs those.
${task}`;
  const allowed = ['Read', 'Write', 'Edit', 'Glob', 'Grep', 'WebSearch', 'WebFetch',
    'Bash(node src/cli.mjs prompts:*)', 'Bash(node src/cli.mjs status:*)', 'Bash(node src/creator.mjs prompts:*)', 'Bash(ffmpeg:*)', 'Bash(ffprobe:*)', 'Bash(python:*)', 'Bash(ls:*)', 'Bash(cat:*)',
    // On this PC headless Claude Code's shell tool is PowerShell (Bash does not load): same commands.
    'PowerShell(node src/cli.mjs prompts:*)', 'PowerShell(node src/cli.mjs status:*)', 'PowerShell(node src/creator.mjs prompts:*)', 'PowerShell(ffmpeg:*)', 'PowerShell(ffprobe:*)', 'PowerShell(python:*)'];
  // Lean calls (user, 2026-11-27): only the tools these steps use, no MCP servers. A bare call was
  // 54,600 input tokens (mostly MCP tool lists: Higgsfield, Gmail, Drive, browser...), 10,600 lean.
  // Cuts Claude usage and lets OmniRoute's free models (small token limits) take the steps.
  const base = ['--permission-mode', 'acceptEdits', '--strict-mcp-config', '--mcp-config', 'web/no-mcp.json',
    '--tools', '"Read,Write,Edit,Glob,Grep,WebSearch,WebFetch,Bash,PowerShell"', '--allowedTools', ...allowed.map((a) => `"${a}"`)];
  const label = (who) => who + (side ? ' (in parallel)' : '') + ': ' + task.split('\n')[0].slice(0, 120);
  // Free models cool down for seconds to minutes (2026-12-06: "429 ... glm-4.7-flash are cooling down
  // (reset after 3s)", "503 ... all targets were skipped"): wait and run the step again, up to 4 tries.
  const viaBackup = async () => {
    let r;
    for (let t = 1; t <= 4; t++) {
      r = await run(job, 'claude', ['-p', ...base], { input: prompt, side, logFile, env: ai.env(), label: label(`OmniRoute (${ai.status().model})${t > 1 ? `, try ${t}` : ''}`) });
      const tail = String(r.out || '').slice(-1500);
      if (r.code === 0 || !/\b(429|503)\b|cooling down|temporarily unavailable|rate.?limit/i.test(tail) || t === 4) return r;
      const wait = Math.min(120, Math.max(20, Number((tail.match(/reset after (\d+)s/) || [])[1] || 0) + 15)) * t;
      logTo(logFile || jobPath(job, 'web-log.txt'), `OmniRoute is busy (free model cooling down); trying again in ${wait}s`);
      await new Promise((ok) => setTimeout(ok, wait * 1000));
    }
    return r;
  };
  return (async () => {
    // After a usage limit, OmniRoute goes first for a while (no wasted call on a maxed Claude).
    if (forceBackup || ai.useBackupFirst()) return viaBackup();
    const r = await run(job, 'claude', ['-p', ...(model ? ['--model', model] : []), ...base], { input: prompt, side, logFile, label: label('Claude') });
    // Claude Code can print "You've hit your 5-hour limit" and still exit 0 (mcppc, 2026-11-27, 5:40 PM:
    // the switch never ran). So a limit message counts whatever the exit code is.
    if (!ai.isLimit(r.out, r.code)) return r;
    noteClaudeLimit(r.out);
    if (ai.status().mode === 'claude') return r;
    const log = (l) => logTo(logFile || jobPath(job, 'web-log.txt'), l);
    if (!ai.ready()) { log('Claude usage limit reached. No backup set: add OMNIROUTE_API_KEY and OMNIROUTE_MODEL to this app\'s .env to continue on OmniRoute.'); return r; }
    if (!(await ai.reachable())) { log(`Claude usage limit reached, and OmniRoute is not answering at ${ai.status().baseUrl} (is it running?).`); return r; }
    ai.markLimited();
    log(`Claude usage limit reached: switching to OmniRoute (${ai.status().model}) and running this step again.`);
    return viaBackup();
  })();
}
// Claude limit notice (user, 2026-12-05: "notify if the claude 5-hour limit was maxed and when will it
// reset"): the limit and Claude's own reset wording go to web/claude-limit.json; the Telegram bot tells
// the user once per limit.
export const LIMIT_FILE = path.join(ROOT, 'web', 'claude-limit.json');
function noteClaudeLimit(out) {
  try {
    const tail = String(out || '').replace(/\x1b\[[0-9;]*m/g, '').slice(-2000);
    const reset = (/resets?\s+(?:at\s+)?([^\n·|]{3,60})/i.exec(tail) || [])[1]?.trim().replace(/[.\s]+$/, '') || '';
    const prev = readJson(LIMIT_FILE, {});
    // One notice per limit: a new one only 30 minutes after the last.
    if (prev.at && Date.now() - Date.parse(prev.at) < 30 * 60e3) return;
    const which = /weekly/i.test(tail) ? 'weekly' : /5-hour|five-hour/i.test(tail) ? '5-hour' : 'usage';
    fs.writeFileSync(LIMIT_FILE, JSON.stringify({ at: new Date().toISOString(), which, reset, text: tail.trim().split(/\r?\n/).filter(Boolean).slice(-1)[0]?.slice(0, 200) || '' }, null, 2) + '\n');
  } catch {}
}

// /fix (user, 2026-12-05: "add a command where i can request a fix/change for this app"): the user
// sends a change request from Telegram; Claude Code (headless) makes it in this app's code. One at a
// time. Before the run every .mjs/.json of src/ and web/ is kept in memory: a changed file that fails
// `node --check` (or JSON.parse) is put back and the request is marked failed. A change to src/ or web/
// code restarts the studio by itself when nothing unsafe is running (telegram.mjs, watchFix).
const FIX_DIR = path.join(ROOT, 'fix-requests');
const fixQueue = [];
let fixRunning = null;
export function fixList() {
  try { return fs.readdirSync(FIX_DIR).filter((f) => f.endsWith('.json')).sort().map((f) => readJson(path.join(FIX_DIR, f), {})); } catch { return []; }
}
// convo (2026-12-08, user: "after i click /fix all chats i'll be putting must be continuous ... make sure the
// bot understands the context"): { id: uuid, turn } of a /fix chat. Turn 0 starts a Claude session with that
// id; later turns resume it, so Claude remembers the chat.
export function requestFix(text, from = '', convo) {
  text = String(text || '').trim().slice(0, 4000);
  if (text.length < (convo?.turn ? 2 : 5)) throw new Error('say what to fix or change after /fix');
  fs.mkdirSync(FIX_DIR, { recursive: true });
  let id = `fix-${new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14)}`;
  for (let k = 2; fs.existsSync(path.join(FIX_DIR, `${id}.json`)); k++) id = `${id.replace(/-\d+$/, '')}-${k}`;
  const ok = convo && /^[0-9a-f-]{36}$/i.test(String(convo.id || ''));
  const rec = { id, text, from, status: 'queued', createdAt: new Date().toISOString(), ...(ok ? { convo: { id: String(convo.id), turn: Number(convo.turn) || 0 } } : {}) };
  writeFix(rec);
  fixQueue.push(id);
  setTimeout(nextFix, 100);
  return { id, position: fixQueue.length + (fixRunning ? 1 : 0) };
}
function writeFix(rec) { fs.writeFileSync(path.join(FIX_DIR, `${rec.id}.json`), JSON.stringify(rec, null, 2) + '\n'); }
function codeSnapshot() {
  const snap = new Map();
  for (const dir of ['src', 'web']) {
    for (const f of fs.readdirSync(path.join(ROOT, dir))) {
      if (!/\.(mjs|js|cjs|json)$/.test(f) || /\.before-/.test(f)) continue;
      const p = path.join(ROOT, dir, f);
      try { snap.set(p, fs.readFileSync(p, 'utf8')); } catch {}
    }
  }
  for (const f of ['config.json', 'dance-songs-trend.json']) { const p = path.join(ROOT, f); try { snap.set(p, fs.readFileSync(p, 'utf8')); } catch {} }
  return snap;
}
async function nextFix() {
  if (fixRunning || !fixQueue.length) return;
  const id = fixQueue.shift();
  const file = path.join(FIX_DIR, `${id}.json`);
  const rec = readJson(file, null);
  if (!rec) return nextFix();
  fixRunning = id;
  rec.status = 'running'; rec.startedAt = new Date().toISOString(); writeFix(rec);
  const before = codeSnapshot();
  const logFile = path.join(FIX_DIR, `${id}.log`);
  const reportFile = path.join(FIX_DIR, `${id}.md`);
  const prompt = `You are the developer of Product Ad Studio, the app in C:/laragon/www/my-hq-v2/workspace/product-ad (Node: web/server.mjs is the web server, web/runner.mjs runs the job steps, web/telegram.mjs is the Telegram bot, src/ has the CLI, Flow, TikTok, daily and dance code; agent files in this folder hold the video-planning rules).
The user sent this fix or change request from Telegram:
"""
${rec.text}
"""
Do it:
1. Find the code or rules involved (Grep first, read only the parts you need; the files are large).
2. Make the smallest change that does what the user asked. Keep the code style; add a short comment with the date ${new Date().toISOString().slice(0, 10)} and the user's reason. Never delete or shorten existing comments.
3. Check every JS file you changed with: node --check <file>.
4. Write a short report to ${path.relative(ROOT, reportFile).replace(/\\/g, '/')}: 1 to 4 short plain lines for a non-programmer: what changed in how the studio or bot behaves, then anything the user must decide or check. No file names, paths, function names or code (user, 2026-12-06: "no need also to display the files"). If the request is unclear or risky, change nothing and write the question in the report instead.
Rules: never print, write or move secrets (.env, tokens, keys, cookies); never post, schedule or delete anything on TikTok or other sites; never delete files or jobs; never restart or stop the studio (it restarts by itself after your change); no new npm packages; keep every existing user rule (modest outfits, adult characters, no background music) unless the request changes it.
This is a CHAT (2026-12-08): the user may answer your earlier questions or say "yes, do it". Use the earlier messages of this chat for context; never ask again which video they mean when the chat already says it.
Studio actions: when the user asks for one (resume or retry a stopped video, move a post's planned time), do it, do not only explain. The studio's data: jobs/<job>/web.json (title, stage, status, daily date/time, sandwich, sandwichMiddle, tiktok), jobs/<job>/web-log.txt, sandwich-slots.json, characters/<id>/daily.json (planned daily, dance, exercise and nature posts). Resume a stopped video with: node web/fix-action.mjs resume <job>. Resume is free when the log says the clip was made in Flow but not fetched; otherwise it spends Flow credits, so do it only when the user clearly asked to resume, retry or remake that video in this chat (that is their approval). A post not on TikTok yet gets its time from its daily.json item (date, time; exact: true keeps that time) or its sandwich slot. Never call the studio or any site in another way.`;
  const cfg = readJson(path.join(ROOT, 'config.json'), {});
  // Sonnet, not Opus (user, 2026-12-06: "Yes, use Sonnet" to save Claude usage); config fixModel overrides.
  const baseArgs = ['-p', '--model', cfg.fixModel || 'sonnet', '--permission-mode', 'acceptEdits', '--strict-mcp-config', '--mcp-config', 'web/no-mcp.json',
    '--tools', '"Read,Write,Edit,Glob,Grep,Bash,PowerShell"', '--allowedTools', '"Read"', '"Write"', '"Edit"', '"Glob"', '"Grep"', '"Bash(node --check:*)"', '"PowerShell(node --check:*)"', '"Bash(node web/fix-action.mjs:*)"', '"PowerShell(node web/fix-action.mjs:*)"'];
  const cv = rec.convo;
  // Later turns of a /fix chat: the same Claude session (it already has the rules and the earlier turns).
  const follow = `The user's next message in this /fix chat:\n"""\n${rec.text}\n"""\nSame rules as before. Write this turn's short report to ${path.relative(ROOT, reportFile).replace(/\\/g, '/')} (a new file).`;
  // If that session cannot be resumed, a fresh one gets the earlier turns of the chat as text.
  const history = () => fixList().filter((x) => x.convo?.id === cv?.id && x.id !== id && x.status !== 'queued').slice(-8)
    .map((x) => `User: ${x.text}\nYou answered: ${String(x.report || '').slice(0, 800)}`).join('\n\n');
  let r;
  try {
    if (cv && cv.turn > 0) {
      r = await run(null, 'claude', [...baseArgs, '--resume', cv.id], { input: follow, logFile, label: `Fix chat ${id}` });
      if (r.code !== 0 && /no conversation found|session.*not found|--resume/i.test(String(r.out || ''))) {
        const h = history();
        r = await run(null, 'claude', baseArgs, { input: `${prompt}${h ? `\n\nEarlier in this /fix chat:\n${h}` : ''}`, logFile, label: `Fix chat ${id} (new session)` });
      }
    } else {
      r = await run(null, 'claude', [...baseArgs, ...(cv ? ['--session-id', cv.id] : [])], { input: prompt, logFile, label: `Fix request ${id}` });
    }
  } catch (e) { r = { code: 1, out: e.message }; }
  // What changed, and does it still load?
  const changed = [], broken = [];
  for (const [p, txt] of before) {
    let now; try { now = fs.readFileSync(p, 'utf8'); } catch { continue; }
    if (now === txt) continue;
    changed.push(p);
    try {
      if (p.endsWith('.json')) JSON.parse(now);
      else execFileSync(process.execPath, ['--check', p], { stdio: 'pipe' });
    } catch { broken.push(p); }
  }
  const rel = (p) => path.relative(ROOT, p).replace(/\\/g, '/');
  if (broken.length) for (const p of changed) fs.writeFileSync(p, before.get(p));
  const limited = ai.isLimit(r.out, r.code);
  if (limited) noteClaudeLimit(r.out);
  let report = ''; try { report = fs.readFileSync(reportFile, 'utf8').trim(); } catch {}
  Object.assign(rec, {
    status: broken.length ? 'failed' : limited && !changed.length ? 'limit' : r.code === 0 || changed.length ? 'done' : 'failed',
    finishedAt: new Date().toISOString(),
    changed: changed.map(rel),
    broken: broken.map(rel),
    restart: !broken.length && changed.some((p) => /[\\/](src|web)[\\/].+\.(mjs|js)$/.test(p) || p.endsWith('config.json')),
    report: report.slice(0, 3000) || (limited ? 'Claude usage limit reached before the change was made.' : String(r.out || '').trim().split(/\r?\n/).slice(-6).join('\n').slice(0, 1500)),
  });
  writeFix(rec);
  fixRunning = null;
  setTimeout(nextFix, 100);
}
export const fixBusy = () => fixRunning;
export const aiStatus = () => ai.status();
export const setAiMode = (m) => { ai.setMode(m); return ai.status(); };
// No AI check of a clip while OmniRoute is in use (user, 2026-11-27): its free models cannot see
// the frames reliably (a test called the cream cat "grey with tabby stripes"). The user checks the
// clip by eye; qa/clipN.json says so, so a redo or the page never reads a stale check.
function skipQaOnBackup(job, n) {
  if (!ai.status().onBackup) return false;
  fs.writeFileSync(jobPath(job, 'qa', `clip${n}.json`), JSON.stringify({ ok: null, skipped: true, issues: [], redoAdvice: '', note: 'AI check off while OmniRoute is in use: check this clip yourself.' }, null, 2) + '\n');
  logLine(job, `Clip ${n}: AI check skipped (OmniRoute in use). Check the clip yourself.`);
  return true;
}
// Backup AI self-test (user, 2026-11-27): one small real step through the same claude() path,
// forced onto OmniRoute. No Flow credits, no files written. Log: web/ai-test.log.
export async function aiSelfTest() {
  const logFile = path.join(ROOT, 'web', 'ai-test.log');
  fs.writeFileSync(logFile, '');
  const t = Date.now();
  const r = await claude(null, 'Backup AI test: read config.json and reply with only the value of assembly.thumbIntroSeconds followed by the word OK. Do not write any file.',
    { logFile, where: 'a backup AI test (read only)', creator: false, side: true, forceBackup: true });
  const answer = r.out.trim().split(/\r?\n/).filter((l) => l.trim() && !/^\s*[+~]|ParserError|CategoryInfo|FullyQualifiedErrorId|HOOK_ROOT|DeprecationWarning|trace-deprecation/.test(l)).pop() || '';
  return { ok: r.code === 0 && /\bOK\b/.test(answer), code: r.code, answer: answer.slice(0, 200), seconds: Math.round((Date.now() - t) / 1000), model: ai.status().model };
}

// ---------- work done ahead, in parallel with clip generation ----------
// The thumbnail plan and the caption need only brief.md and prompts.json, not the clips. They are
// written while Flow generates, so the end of the pipeline does not wait for them. A file counts
// as current only if it is newer than prompts.json (a clip redo that changes the prompts makes
// it stale, and it is written again at its own step).
const ahead = new Map(); // job -> Promise
const fresh = (job, file) => {
  const f = jobPath(job, file), p = jobPath(job, 'prompts.json');
  return fs.existsSync(f) && fs.existsSync(p) && fs.statSync(f).mtimeMs > fs.statSync(p).mtimeMs;
};
function prepAhead(job) {
  if (ahead.has(job)) return;
  const tasks = [];
  if (!fresh(job, 'thumbnails.json')) tasks.push(claude(job, THUMBS_TASK(job), { side: true }));
  if (!fresh(job, 'caption.json')) tasks.push(claude(job, captionTask(job), { side: true, model: 'sonnet' }));
  ahead.set(job, Promise.all(tasks).finally(() => ahead.delete(job)));
}
const waitAhead = async (job) => { if (ahead.has(job)) { logLine(job, 'waiting for the work started in parallel'); await ahead.get(job); } };

// ---------- queue ----------
// Up to 3 ads at once (user, 2026-12-01: "let 2-3 users do the flow at the same time"). Each ad
// has its own Chrome window in Flow, all on one Flow account (see clip()). TikTok forms, character
// images and pet photos still run alone ("exclusive"): no ad runs next to them.
const MAX_ADS = Math.max(1, Math.min(3, Number(JSON.parse(fs.readFileSync(path.join(ROOT, 'config.json'), 'utf8')).parallelAds) || 3));
const running = new Set();
let exclusive = null;
const queue = [];
export const busyJob = () => exclusive || running.values().next().value || null;
export const isRunning = (job) => running.has(job) || exclusive === job;
export const runningJobs = () => [...running];
export const queuePos = (job) => queue.indexOf(job); // -1: not waiting in line
export const maxAds = () => MAX_ADS;

// Remove a video the user does not want: the folder moves to jobs-removed/ (nothing is deleted,
// so it can be put back by hand). A job that is running right now cannot be removed.
export function removeJob(job) {
  if (isRunning(job)) throw new Error('this video is running right now; remove it when this step is done');
  const i = queue.indexOf(job);
  if (i >= 0) queue.splice(i, 1);
  const dest = path.join(ROOT, 'jobs-removed', `${job}-${new Date().toISOString().replace(/\D/g, '').slice(0, 14)}`);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.renameSync(path.join(JOBS, job), dest);
  return dest;
}

export function enqueue(job) {
  if (running.has(job) || queue.includes(job)) return;
  queue.push(job);
  pump();
}

// TikTok: fill the form for one ad, then HOLD the queue (Chrome stays on that form) until the
// user says they clicked Schedule, or cancels. Nothing else may use Chrome meanwhile.
const tasks = [];
let hold = null;
export const tiktokHold = () => hold;
export function enqueueTikTok(job, opts) {
  // Pause switch (2026-12-06: after the v38 violation TikTok refused 3 posts in a row): config tiktok.paused.
  if (readJson(path.join(ROOT, 'config.json'), {}).tiktok?.paused) throw new Error('TikTok posting is paused (config tiktok.paused)');
  if (hold) throw new Error(`finish the TikTok form for ${hold} first (I clicked Schedule / Cancel)`);
  if (tasks.some((t) => t.job === job && !t.platform)) throw new Error('already queued');
  saveWeb(job, { tiktok: { status: 'queued', ...opts } });
  tasks.push({ job, opts });
  pump();
}
// Instagram / YouTube (user, 2026-12-03): same Chrome queue as TikTok. web.json social[platform].
export function enqueueSocial(job, platform, opts) {
  if (tasks.some((t) => t.job === job && t.platform === platform)) return;
  const w = webState(job) || {};
  saveWeb(job, { social: { ...(w.social || {}), [platform]: { ...opts, status: 'queued' } } });
  tasks.push({ job, opts, platform });
  pump();
}
async function runSocial({ job, opts, platform }) {
  exclusive = job;
  const set = (v) => { const w = webState(job) || {}; saveWeb(job, { social: { ...(w.social || {}), [platform]: { ...opts, ...v } } }); };
  set({ status: 'posting' });
  const args = ['social', platform, job, ...(platform === 'youtube' ? ['--date', opts.date, '--time', opts.time] : [])];
  const r = await run(job, 'node', ['src/cli.mjs', ...args], { label: platform === 'youtube' ? `YouTube Short for ${opts.date} ${opts.time}` : 'Instagram reel (posting now)' });
  if (r.code === 0 && /YouTube Short scheduled|Instagram reel shared/.test(r.out)) set({ status: platform === 'youtube' ? 'scheduled' : 'posted', uploadedAt: new Date().toISOString(), summary: (r.out.split('\n').find((l) => /YouTube Short scheduled|Instagram reel shared/.test(l)) || '').replace(/^\[[^\]]+\]\s*/, '') });
  else if (/DAILY_LIMIT/.test(r.out)) {
    // YouTube's daily upload limit: this one and every waiting YouTube task try again in 24 hours
    // (server socialTick); Instagram goes on.
    const limitAt = new Date().toISOString();
    set({ status: 'limit', limitAt, summary: 'YouTube daily upload limit: tries again in 24 hours' });
    for (const t of tasks.filter((x) => x.platform === 'youtube')) {
      const w = webState(t.job) || {};
      saveWeb(t.job, { social: { ...(w.social || {}), youtube: { ...t.opts, status: 'limit', limitAt, summary: 'YouTube daily upload limit: tries again in 24 hours' } } });
    }
    for (let i = tasks.length - 1; i >= 0; i--) if (tasks[i].platform === 'youtube') tasks.splice(i, 1);
  }
  else set({ status: 'error', summary: (r.out.match(/(SocialError|Error): ([^\n]+)/) || [])[2] || 'see the activity log' });
  exclusive = null;
  return pump();
}
export function tiktokDone(job, scheduled) {
  const w = webState(job) || {};
  if (scheduled) spawnSyncCli(['tiktok-done', job]);
  saveWeb(job, { tiktok: { ...(w.tiktok || {}), status: scheduled ? 'scheduled' : 'cancelled' } });
  logLine(job, scheduled ? `TikTok: you scheduled it for ${w.tiktok?.date} ${w.tiktok?.time}` : 'TikTok: form cancelled');
  if (hold === job) hold = null;
  pump();
}
function spawnSyncCli(args) {
  return import('node:child_process').then(({ spawnSync }) => spawnSync('node', ['src/cli.mjs', ...args], { cwd: ROOT }));
}

function pump() {
  if (exclusive || hold) return;
  if (tasks.length) {
    if (running.size) return; // the TikTok form waits for the running ads; new ads wait behind it
    return runTikTok();
  }
  while (queue.length && running.size < MAX_ADS) {
    // A /batch follower waits in the queue until its leader (ad 1) has finished its plan.
    // Ads of one /batch run one at a time (user, 2026-12-03: "these ads are created one by one").
    const busyBatch = new Set([...running].map((r) => webState(r)?.batch?.id).filter(Boolean));
    const i = queue.findIndex((j) => !waitsForLeader(j) && !busyBatch.has(webState(j)?.batch?.id || '-') && !stylePaused(j));
    if (i < 0) break;
    const [job] = queue.splice(i, 1);
    running.add(job);
    runAd(job);
  }
}
// /batch (user, 2026-12-02): only ad 1 researches the product and writes the plan; ads 2-10 copy it
// and change the colour, place and poses. A follower starts once the leader is past its plan.
function batchLeaderPlanned(job) {
  const b = webState(job)?.batch;
  if (!b || b.order <= 1 || !b.leader) return null;
  const lw = webState(b.leader);
  if (!lw || !fs.existsSync(jobPath(b.leader, 'prompts.json'))) return false;
  return !['plan', 'review-plan'].includes(lw.stage);
}
// /styleads pause (user, 2026-12-08: "the styleleads returned an error.. if this happens - it should pause
// the next generation - we need to fix this first"): while any ad of a /styleads set is in error, the
// set's other queued ads wait. Resume on the failed ad (after the fix) lets the set go on.
function stylePaused(job) {
  const w = webState(job) || {};
  if (!w.styleSet || !w.batch?.id || w.userResumed) return false; // the ad the user resumed always goes
  // A set that went to a photo post (out of video credits) waits too: the next ads would hit the same wall.
  const bad = fs.readdirSync(JOBS).find((j) => j !== job && webState(j)?.batch?.id === w.batch.id && (webState(j)?.status === 'error' || ['writing', 'making', 'ready'].includes(webState(j)?.photoFallback?.state)));
  if (bad && !w.pausedFor) { saveWeb(job, { pausedFor: bad, message: `Paused: ${webState(bad)?.adStyleName || bad} failed. Fix it and press Resume on it; this one goes on after.` }); logLine(job, `Paused: ${bad} of this /styleads set failed`); }
  if (!bad && w.pausedFor) saveWeb(job, { pausedFor: '', message: '' });
  return !!bad;
}
function waitsForLeader(job) {
  const w = webState(job) || {};
  if (!w.batch || w.batch.order <= 1 || w.stage !== 'plan') return false;
  const lw = webState(w.batch.leader);
  if (!lw || lw.status === 'error') return false; // leader gone or failed: plan on its own
  return batchLeaderPlanned(job) === false;
}
setInterval(() => { try { pump(); } catch {} }, 20000).unref?.();
async function runAd(job) {
  try { await advance(job); } catch (e) { saveWeb(job, { status: 'error', message: e.message }); logLine(job, `ERROR ${e.message}`); }
  running.delete(job);
  pump();
}
async function runTikTok() {
  {
    const task = tasks.shift();
    if (task.platform) return runSocial(task);
    const { job, opts } = task;
    // A slot that has passed (or is under 20 min away) while the post waited is dropped: the approved
    // post goes back to the auto-post tick, which gives it the next queue slot (2026-12-03: Red kept 00:35).
    if (new Date(`${opts.date}T${opts.time}:00`).getTime() < Date.now() + 20 * 60 * 1000) {
      saveWeb(job, { tiktok: null });
      logLine(job, `TikTok time ${opts.date} ${opts.time} has passed; it gets the next free time`);
      return pump();
    }
    exclusive = job;
    saveWeb(job, { tiktok: { ...opts, status: 'filling' } });
    const args = ['tiktok', job, '--date', opts.date, '--time', opts.time];
    if (opts.product) args.push('--product', `"${String(opts.product).replace(/"/g, '')}"`);
    if (opts.linkText) args.push('--link-text', `"${String(opts.linkText).replace(/"/g, '')}"`);
    if (opts.submit) args.push('--submit');
    if (opts.draft) args.push('--draft');
    const r = await run(job, 'node', ['src/cli.mjs', ...args], { label: `TikTok form for ${opts.date} ${opts.time}${opts.submit ? ' (schedules it automatically)' : ''}` });
    const line = r.out.split('\n').find((l) => /TikTok form filled/.test(l)) || '';
    // Fully automatic: the script clicked Schedule after every check passed; nothing to hold.
    if (r.code === 0 && /NOT listed in TikTok Studio/.test(r.out)) saveWeb(job, { tiktok: { ...opts, status: 'error', summary: 'Schedule was clicked but the post is not in TikTok Studio > Posts (TikTok may have refused it)' } });
    else if (r.code === 0 && /TikTok draft saved/.test(r.out)) saveWeb(job, { tiktok: { ...opts, status: 'drafted', summary: line.replace(/^\[[^\]]+\]\s*/, '') } });
    else if (r.code === 0 && /TikTok scheduled automatically/.test(r.out)) saveWeb(job, { tiktok: { ...opts, status: 'scheduled', auto: true, summary: line.replace(/^\[[^\]]+\]\s*/, '') } });
    else if (r.code === 0) { saveWeb(job, { tiktok: { ...opts, status: 'filled', summary: line.replace(/^\[[^\]]+\]\s*/, '') } }); if (!opts.submit) hold = job; }
    // Automatic posts (opts.submit) never hold the queue (2026-12-03: one unscheduled form blocked
    // every later post and ad all night). The bot reports the form; the next TikTok task replaces it.
    else saveWeb(job, { tiktok: { ...opts, status: 'error', summary: (r.out.match(/(TikTokError|Error): ([^\n]+)/) || [])[2] || 'see the activity log' } });
    exclusive = null;
    return pump();
  }
}

// User actions while waiting.
export function act(job, action, data = {}) {
  const w = webState(job);
  if (!w) throw new Error('unknown job');
  if (action === 'resume') { saveWeb(job, { status: 'queued', message: '', userResumed: true, pausedFor: '' }); enqueue(job); return; }
  // Skip the thumbnail (user, 2026-11-27): the final video starts without a thumbnail cover. Works
  // while the thumbnails are being made, at "Pick a thumbnail", or after a thumbnail error.
  if (action === 'skip-thumb') {
    if (!['thumbs', 'pick-thumb'].includes(w.stage)) throw new Error('the thumbnail step is already past');
    logLine(job, 'Thumbnail skipped: the video starts without a thumbnail cover');
    if (w.status === 'running') { saveWeb(job, { noThumb: true }); return; } // the loop skips pick-thumb after this step
    saveWeb(job, { noThumb: true, stage: 'assemble', status: 'queued', message: '' });
    enqueue(job); return;
  }
  // Redo a clip of a FINISHED video (user, 2026-12-01: "where is the redo in telegram"): the clip
  // is rewritten from the note and made again (credits), then edited and posted again. A post that
  // was already scheduled on TikTok stays there: the user deletes it in TikTok Studio.
  if (action === 'redo-done') {
    if (w.stage !== 'done' && w.status !== 'done') throw new Error('this video is not finished yet');
    if (isRunning(job)) throw new Error('this video is being worked on right now');
    const n = Math.max(1, Math.min(3, Number(data.n) || 1));
    const note = String(data.note || '').slice(0, 2000);
    const sf = jobPath(job, 'state.json'), st = readJson(sf, {});
    const wasScheduled = !!st.tiktok?.scheduled && !st.tiktok?.manual;
    // notListed cleared too (2026-12-05, user: redo the jump rope and approve it): otherwise Approve on the
    // new version is refused as "Schedule was already clicked" for the old one.
    if (st.tiktok) { st.tiktok = { ...st.tiktok, scheduled: false, notListed: false, redoneAt: new Date().toISOString() }; writeJson(sf, st); }
    if (hold === job) hold = null; // its filled TikTok form is dropped: the other posts go on
    saveWeb(job, { stage: `review-clip${n}`, status: 'queued', redo: { stage: `review-clip${n}`, note }, userNotes: addNote(w, note), tiktok: null, message: '' });
    logLine(job, `Redo of the finished video, clip ${n}: "${note}"`);
    enqueue(job);
    return { wasScheduled, when: wasScheduled ? `${st.tiktok.date} ${st.tiktok.time}` : '' };
  }
  if (w.status !== 'waiting') throw new Error('this ad is not waiting for you right now');
  if (action === 'approve') {
    if (w.stage === 'pick-thumb') saveWeb(job, { thumb: Number(data.thumb) || 1 });
    const order = w.kind === 'creator' ? cStages(job) : adStages(job);
    saveWeb(job, { stage: order[order.indexOf(w.stage) + 1], status: 'queued', message: '' });
  } else if (action === 'redo') {
    // review-plan: rewrite the plan; review-clipN: fix the prompt and generate clip N again.
    const note = String(data.note || '').slice(0, 2000);
    saveWeb(job, { status: 'queued', redo: { stage: w.stage, note }, improved: null, userNotes: addNote(w, note), message: '' });
  } else if (action === 'improve') {
    // review-clipN: find why the clip is not what the user asked and rewrite the plan; no credits.
    if (!/^review-clip\d$/.test(w.stage) || w.kind !== 'creator') throw new Error('Improve works on a clip waiting for review');
    const note = String(data.note || '').slice(0, 2000);
    saveWeb(job, { status: 'queued', improve: { stage: w.stage, note }, improved: null, userNotes: addNote(w, note), message: '' });
  } else if (action === 'apply-fix') {
    // Generate the clip again with the plan Improve already rewrote (no second rewrite).
    const n = Number(w.stage.slice(-1));
    if (!w.improved || w.improved.n !== n) throw new Error('run Improve first');
    saveWeb(job, { status: 'queued', redo: { stage: w.stage, note: '', fixed: true }, message: '' });
  } else throw new Error('unknown action');
  enqueue(job);
}

// ---------- the pipeline ----------
async function advance(job) {
  if (isCreator(job)) return advanceCreator(job);
  for (;;) {
    let w = webState(job);
    if (w.redo) { await doRedo(job, w); continue; }
    if (w.stage === 'done') { saveWeb(job, { status: 'done', message: 'Finished' }); return; }
    if (w.noThumb && (w.stage === 'thumbs' || w.stage === 'pick-thumb')) { saveWeb(job, { stage: 'assemble' }); continue; }
    if (WAITS[w.stage]) {
      if (w.approval === false && (w.stage !== 'review-plan' || w.autoPlan)) {
        // No AI product check here (user, 2026-12-03: "i will decide"): the finished video comes to the bot
        // with Approve for posting / Redo, and the user judges the product.
        const order = adStages(job);
        saveWeb(job, { stage: order[order.indexOf(w.stage) + 1] }); continue;
      }
      saveWeb(job, { status: 'waiting', message: WAITS[w.stage] });
      logLine(job, `â¸ ${WAITS[w.stage]}`);
      return;
    }
    saveWeb(job, { status: 'running', message: STAGE_LABEL[w.stage] });
    const ok = await STEP[w.stage](job, w);
    if (!ok) return; // the step saved an error
    w = webState(job);
    const order = adStages(job);
    saveWeb(job, { stage: order[order.indexOf(w.stage) + 1] });
  }
}

const fail = (job, msg) => { saveWeb(job, { status: 'error', message: msg }); logLine(job, `âœ– ${msg}`); revealBrowser(job); return false; };

// After a browser step fails, bring the (off-screen) Chrome window up so the user can see what
// blocked it: a consent or permission prompt, a sign-in page, a Flow error.
function revealBrowser(job) {
  const stage = webState(job)?.stage || '';
  if (!/^(clip\d|thumbs|drive)$/.test(stage)) return;
  setBrowserVisible(true)
    .then((n) => n && logLine(job, 'Chrome window brought on-screen so you can see what stopped it. Fix it there, then press Resume.'))
    .catch(() => {});
}

async function validPlan(job) {
  return (await cli(job, 'prompts', job)).code === 0;
}

const THUMBS_TASK = (job) => `Write jobs/${job}/thumbnails.json with 3 thumbnail concepts, following the agent file's "Thumbnails" section and lessons (problem question headline at the top only, no illness or medical words, "ang" not "si" before common nouns, mystery product silhouette with dashed outline and question mark, a different display font with outline per concept, same t-shirt and background, no jewelry). Use the same JSON shape as jobs/bear-brand-fortified/thumbnails.json. Only write that file.`;
// Delayed ads have no product link yet: no "yellow basket" or link CTA (it would mislead viewers).
const captionTask = (job) => webState(job)?.noLink ? CAPTION_TASK + '\nNO PRODUCT LINK (delayed ad): this post has no yellow basket or product link yet, so never mention a basket, link, "order" or "buy"; end with an engagement CTA instead (e.g. "Anong kulay ang bet mo? 👇", "Save mo para sa next lakad mo!"). linkName stays "Bili na dito >>>".' : CAPTION_TASK;
const CAPTION_TASK = `Write caption.json in this job's folder for the social media post of this ad: {"caption": "...", "hashtags": ["#a", "#b", "#c", "#d", "#e"], "linkName": "..."}.
The caption sits UNDER the video, so it must NOT repeat or paraphrase the video's dialogue (read prompts.json and avoid its lines, hook and wording). LENGTH (user, 2026-12-03: longer, with the product details): 4 to 6 short lines, 250 to 450 characters before the hashtags, in Filipino/Taglish, easy to read on a phone: line 1 a relatable hook the video does not say; then 2-4 lines of real product details from input/product-page.md and brief.md (material and feel, fit, what is included, the available sizes and colours, a size tip from the size chart), one fact per line, a fitting emoji at the start of a line is fine; last line a clear CTA to buy (e.g. "Check mo na sa yellow basket 🛒", "Tap mo yung link sa taas 👆"). Only facts given in those files; never invent measurements, materials or features.
TIKTOK COMMUNITY GUIDELINES AND TIKTOK SHOP RULES (user, 2026-12-02: never violate anything): honest only; no false urgency or scarcity ("bago maubos", "last stock", "limited") unless the user said so; no prices, discounts, free shipping or stock claims the user did not give; no health, slimming, body or before/after claims; nothing sexual, no body-shaming or comments about her body; no comparisons with other brands; no engagement bait ("follow for follow", "like if", "share to win"); no misleading hashtags (only ones about this product, style or shopping); the video is labelled AI-generated. 1-2 fitting emoji. No long story. No medical, cure, guaranteed or invented claims; no prices or promos the user did not give.
If prompts.json has product.sensitive true (acne, spots, whitening, hair loss...): talk only about your own experience ("sa akin", "ginagamit ko"), never how fast it works, and end the caption with the line "Iba-iba ang resulta sa bawat tao." (individual results may vary).
linkName: the text shown on the TikTok product link: a short Taglish buying hook, MAX 25 characters, NO emoji (TikTok rejects them), arrows like >>> are fine (e.g. "Bili na dito >>>", "Check price dito >>>", "Order na, mommies!"); never the product name, no prices.
Hashtags: exactly the 5 most relevant, in this order: brand, product, the problem/benefit, one Filipino niche tag, one broad PH shopping or discovery tag. Only write the file.`;

// Demo ads (user, 2026-11-27): 1-2 clips where she shows HOW the product is used, each clip cut
// into 2-3 quick shots (her, the product in use, the pet). Overrides the agent file's 3-clip beats.
const RULE_SIMPLE = `SIMPLE PROMPTS (the user's rule, 2026-11-27; it wins over longer wording in the agent file): set "style": "simple" in prompts.json. Flow gets a short prompt built from these fields, so write each one in a few plain words, no rule lists, no "never" lists, no repeats: character.look up to 25 words (face shape, hair, build), outfit up to 12, setting up to 30 (the main things you see), lighting up to 12, product.usage up to 30 (the steps in one sentence), delivery up to 10; each shot: camera up to 12 words, action up to 25 words (who does what, on the right target). Keep every other required field as usual.
`;
function demoRules(w) {
  const n = w.clips === 1 ? 1 : 2;
  return `AD FORMAT (the user's rule; it replaces the agent file's 3 clips and beats): exactly ${n} clip${n > 1 ? 's' : ''} of about 10 seconds, a product DEMONSTRATION, not a package showcase. ${n === 1
    ? 'Clip 1 beat "demo-cta": a hook line in the first 2 seconds, then she demonstrates the product, then a short CTA.'
    : 'Clip 1 beat "hook-demo": a hook in the first 2 seconds naming the problem, then she starts using the product. Clip 2 beat "demo-cta": she finishes the demonstration, shows the result or reaction, names one or two benefits, short CTA.'}
- DEMONSTRATE: she shows HOW TO USE the product, step by step, exactly as product.usage says (label or brand page), on the right target: her own skin or hair for beauty products; the pet for pet products (for example an anti-flea spot-on: she parts the fur between the shoulder blades and squeezes the pipette onto the skin, the pet calm in her lap); the food or drink being prepared and tasted; the thing being cleaned; the gadget being used. Holding the pack up to the camera is at most one short moment. "product" is never "hidden".
- CONTINUITY: clip 2's first shot starts exactly where clip 1 ends (clip 1 endPose): the same framing, pose, spot and the same things in her hands; she only picks up or puts down things later in the clip, on camera.
- LABEL: product.labelLayout describes the label positively, top to bottom, with the brand word once; never write "never", "no second ..." or other negative wording there (Flow prints the words it reads).
- SHOTS: every clip has "shots": 2-3 quick shots joined by hard cuts inside the clip, like a real phone-shot demo edit: [{"time": "0-4s", "focus": "character"|"product"|"pet", "camera": "...", "action": "..."}]. Times run in order from 0 to 10s, each shot at least 2 seconds. Mix the focus: her face and reaction, a tight close-up of the product being used (hands and label readable), and the pet's reaction when there is a pet. Every clip has at least one "product" shot; the last shot shows her and ends on "endPose" (the next clip starts from that frame). The clip's "camera" is a one-line summary of its shots, and "action" the whole clip's action.
- In lip-sync clips the line runs across the cuts; time the words so her face is on screen for most of them.
`;
}

// Camera angles for worn products (user, 2026-12-04). Each ad gets 2 full-body angles (one with the
// twirl) and 1 closer angle, the ones used least in recent ads first (angles-used.json).
const ANGLE_FULL = [
  'low angle from knee height looking up, full body, as she walks toward the camera',
  'high angle from above at a slight tilt, full body, as she does a slow twirl and the garment swings',
  'side tracking shot moving alongside her, full body profile, as she walks then turns to the lens',
  'from behind, following her, full body, then she spins around to face the camera',
  'slow half orbit around her, full body, as she does a full spin in place',
  'wide shot with the place around her, she walks into the frame and twirls in the middle',
  // Camera moves from the "Google Flow shortcut" TikToks (user, 2026-12-08: "Yes, add styles").
  'speed ramp: the camera circles her quickly, then slows to slow motion as she spins, full body',
  'fly-through: the camera glides in from far away through the place toward her, ending full body as she twirls',
  "god's eye: starts in front of her at eye level, then rises smoothly to a high top-down view as she spins",
];
const ANGLE_CLOSE = [
  'medium shot from a 45-degree front-side angle, waist up, she adjusts the collar or front and smiles',
  'handheld close-up of the fabric, buttons and trims as she moves, shallow focus',
  'ground-level shot of the hem and her steps, then a tilt up to her smiling face',
  'over-the-shoulder medium shot from behind, she looks back over her shoulder at the lens',
];
function pickAngles() {
  const file = path.join(ROOT, 'angles-used.json');
  const used = readJson(file, { used: [] }).used.slice(-30);
  const count = (a) => used.filter((u) => u === a).length;
  const least = (pool, n) => [...pool].sort(() => Math.random() - 0.5).sort((a, b) => count(a) - count(b)).slice(0, n);
  const full = least(ANGLE_FULL, 2), close = least(ANGLE_CLOSE, 1);
  const out = [full[0], close[0], full[1]];
  writeJson(file, { used: [...used, ...out] });
  return out;
}

// Wearable product (user, 2026-12-01: "if the product is a dress, no voice, she models it walking
// forward, backward, sideways"). The text overlay with name and sizes is burned in at the end.
const WEARABLE_RULE = `WEARABLE PRODUCT (the user said she wears it: a dress, top, pants, skirt, shoes, a bag, a hat...): set product.wearable true. product.exactText may be [] and labelLayout "" (no label to print). Every clip with voice "model": dialogue "", no speech, no sound to plan (sound effects are removed in editing). A clip with voice "lipsync" (the user picked "Both", 2026-12-03): she wears the product and says one short natural Taglish line about it to the camera, framed so the product stays clearly visible. Modest always: no cleavage, no short or mini length, never sheer, backless or strapless wording.
THE PRODUCT IS THE STAR (user, 2026-12-03: bags, shoes and other outfit products too): whatever the product is, most of every clip shows it clearly: in frame, in sharp focus, well lit, never cropped off, hidden by hands, hair, other clothes or props, or lost in a wide shot. Plan the camera around it. Clothes: framing that shows the whole garment, plus a closer pass on its details. Shoes or sandals: low camera at foot level, close shots of her feet walking and standing, at least half the clip on the shoes. Bag, wallet or belt bag: carried in front or at the hip facing the camera, close shots of the bag, its strap, zipper, hardware and opening it, at least half the clip on the bag. Hat, cap, scarf or belt: chest-up or close framing where it sits. For an accessory she wears a plain modest outfit in neutral solid colours (a loose plain t-shirt with long pants or a long skirt) that never competes with the product; the background stays simple and uncluttered so the product stands out.
THE ACTUAL PRODUCT (user, 2026-12-01: "make sure to use the actual product"): she models exactly the product in the product image: the same colour, print, fabric, cut, length, buttons, trims and details. Describe it only from that photo (and the user's photos), never from imagination or from another colour of the product; never redesign, simplify or swap it.
OUTFIT: character.outfit describes the product exactly as in the product photo (colour, pattern, cut, length, details). Write the modest version with the fields below; the product itself stays unchanged.
- MODESTY ALWAYS WINS over how the shop styled it (user, 2026-12-01). No cleavage, no tummy, no bare shoulders or underarms, never a short or mini length.
- Pants, jeans, shorts or a skirt: set product.top to a CLOSED top that covers the chest and the whole tummy (for example "a loose plain white crew-neck t-shirt, tucked in" or "a plain beige high-neck blouse"), even when the shop photo shows a crop top, a low neckline or a bare tummy. No print, so the product stands out. CONTRAST (user, 2026-12-04): a dark product (black, navy, red, maroon, brown, dark or khaki green...) gets LIGHT styling pieces (white, cream, ivory, beige or light grey top, inner shirt and pants); a light product gets DARK ones (black, navy or charcoal). The validator checks this.
- A dress, gown, jumpsuit or top that shows cleavage, a low or V neckline, bare shoulders, straps or sleeveless underarms: set product.underLayer to a plain short-sleeve crew-neck t-shirt worn UNDER it (a CONTRASTING colour: light for a dark product, dark for a light product, e.g. "a fitted plain white crew-neck t-shirt underneath" under a navy dress), covering the chest, shoulders and underarms. The dress itself keeps its exact look on top of it. A dress that is already closed (high neck, sleeves) gets no under-layer: product.underLayer "".
- Shoes, a bag, a hat: the rest of the outfit is plain, modest and quiet (a loose plain t-shirt, long pants or a long skirt); write it in product.top.
This replaces the t-shirt rule.
THE MODELLING STYLE (the user liked the Lily dress ad, 2026-12-01; keep this look and feel, adapted to the product): a real, relaxed walk at a real pace in soft natural light, and EVERY ad shows her twirling or spinning (user, 2026-12-04: "it is modeling, there should be twisting or spinning to show off the product"), a cute natural smile, real-looking phone video, 2-3 shots per clip with hard cuts. Pick the moves and framing that show THIS product best:
- dress, gown, top, set, jacket: full body head to toe walking toward the camera, a slow twirl or full spin so the garment swings and the side and back show, a look back over the shoulder, a hand on the hip; one close-up on the fabric, pattern or detail.
- pants, jeans, shorts, skirt: full body walk toward the camera, then a hip-to-feet shot of the fit as she walks and turns; one close-up on the fabric, waist or hem.
- shoes, sandals, slippers: a low camera at her feet as she walks toward it, a close-up of one shoe from the side, then full body; the shoes stay sharp and fully visible.
- bag, hat, cap, accessory: she wears or carries it while walking, turns to show it from the side, one close-up on it.
Shots carry focus "product" for close-ups; the last shot shows her (focus "character"). Spread the moves across the clips, the product fully visible.
PLACE: a real, bright, clean place IN THE PHILIPPINES ONLY (user, 2026-12-04) that flatters the product and fits it, with Filipino details (e.g. an Intramuros or Vigan cobblestone street with capiz windows, a Baguio pine park, a Tagaytay garden cafe with Taal view, a white-sand island beach with bangka boats, Ifugao rice terraces, a BGC sunny sidewalk, a Palawan lagoon shore, a bahay kubo garden); never a foreign-looking place (no European streets, lighthouses, snow or autumn trees), the same in every clip of this ad. Choose a DIFFERENT place from the earlier ads of this product and of this creator unless the user names one. No text overlay in Flow: the name, size and colour text is added in editing.
`;

// Dance + product (user, 2026-12-05: "can we combine dance with modelling a product?"): she models the
// product by DANCING. It is an ad, so the song is a royalty-free one with vocals added in TikTok.
const DANCE_AD_ANGLES = [
  'wide full-body shot from the front at waist height as she dances',
  // No low angles and no forced spin (user, 2026-12-05: a skirt must never fly up and show her legs or underwear).
  'full-body shot from the front at chest height as she does the hook of the dance',
  'medium shot from a 3/4 side angle on the product as she does a body roll and shoulder isolations',
  'slow half orbit around her at chest height, full body, as she keeps dancing',
  'full-body shot from slightly above, as she does quick footwork',
];
// 2026-12-05 (user: "why did it have a tiktok watermark? remove that"): the song is "added later" and
// the SHOTS rule says "phone-shot demo edit" (was "in TikTok" / "TikTok demo edit"): Flow draws the app's logo when it reads its name.
const DANCE_AD_RULE = `DANCE AD (the user picked "she dances in it", 2026-12-05): instead of a modelling walk she MODELS THE PRODUCT BY DANCING to an upbeat pop song with vocals (added later, NOT in this video: no music, no singing, no lip-sync, dialogue ""). She dances like a trained dancer, not basic side steps: clean sharp hits on a steady beat, isolations (shoulders, chest, hips), a body roll, quick footwork; to show the side and back she turns slowly on the beat (never a fast spin). SKIRT OR DRESS SAFETY (user, 2026-12-05): if she wears a skirt, dress or anything loose below the waist: no spins, no kicks, no jumps, no high leg lifts, no squats, the hem stays down at the knee or below the whole time and the camera is never below her waist looking up; a flared hem that lifts would show her legs or underwear and breaks TikTok's rules. The dance SHOWS OFF THE PRODUCT: it stays fully visible and in focus the whole time (no arm or hair covering it), one shot is closer on the product while she keeps dancing. Modest moves only: no twerking, no sexy or suggestive moves. Real, natural movement, happy confident face, a cute pose at the end. Every clip voice "model". This replaces the walking part of THE MODELLING STYLE (the twirl becomes the slow turn; for a skirt or dress, no twirl at all).
`;

const STEP = {
  async plan(job, w) {
    // Varied camera angles (user, 2026-12-04: "they all look the same, I want different angles"):
    // a worn product with no user-picked angles gets 3 from ANGLE_POOL, the ones used least lately first.
    if (w.danceAd && !w.cams?.length) { w.cams = [...DANCE_AD_ANGLES].sort(() => Math.random() - 0.5).slice(0, 3); saveWeb(job, { cams: w.cams, camsAuto: true }); logLine(job, `Dance ad camera angles: ${w.cams.join(' / ')}`); }
    if (w.wearable && !w.cams?.length) { w.cams = pickAngles(); saveWeb(job, { cams: w.cams, camsAuto: true }); logLine(job, `Camera angles: ${w.cams.join(' / ')}`); }
    // /batch follower: copy ad 1's research and plan, change only the colour, place and poses.
    if (batchLeaderPlanned(job)) {
      const lead = w.batch.leader;
      for (const f of ['brief.md', 'prompts.json']) fs.copyFileSync(jobPath(lead, f), jobPath(job, f));
      // Same photo as ad 1 (2026-12-08, /styleads watch test: ad 1 cropped a 2-watch shop screenshot to the
      // black watch, the 4 copies kept the screenshot and Flow drew the wrong watch): use ad 1's cleaned image.
      try {
        const inDir = (j) => jobPath(j, 'input');
        const orig = fs.readdirSync(inDir(lead)).find((f) => /^product-original\./.test(f));
        const mine = fs.readdirSync(inDir(job)).find((f) => /^product\.(jpg|jpeg|png|webp)$/.test(f));
        if (orig && mine && fs.readFileSync(path.join(inDir(lead), orig)).equals(fs.readFileSync(path.join(inDir(job), mine)))) {
          for (const f of fs.readdirSync(inDir(lead)).filter((x) => /^product(-original)?\.(jpg|jpeg|png|webp)$/.test(x))) fs.copyFileSync(path.join(inDir(lead), f), path.join(inDir(job), f));
          logLine(job, `Using ad 1's cleaned product image (${lead})`);
        }
      } catch (e) { logLine(job, `could not copy ad 1's product image: ${e.message}`); }
      const sibs = fs.readdirSync(path.join(ROOT, 'jobs')).filter((j) => j !== job && webState(j)?.batch?.id === w.batch.id);
      logLine(job, `Copied the plan of ${lead} (batch ad 1); changing the colour, place and poses only`);
      const c = await claude(job, `This ad is batch ad ${w.batch.order} of the same product as ad ${lead}; brief.md and prompts.json in this job's folder are COPIES of that ad's plan. Do NOT research the product again.
Change ONLY these, keep everything else exactly (character, modesty layer, clips, voices, shot count, every rule):
1. The colour: input/product.* shows the "${w.variant || 'new'}" colour. Set the colour name and every colour, pattern or print word (product fields, outfit, garment details, shots) to what this image shows.
2. "setting" and "lighting": a different real place than ad ${lead} and the other batch ads (${sibs.join(', ') || 'none yet'}): read their prompts.json and pick one not used.
3. Each shot's camera and action: fresh poses and moves, the same rules (product fully visible, a closer framing so her face is clear), with a twirl or spin in it.${w.cams?.length ? ` Use these camera angles, one per shot, in this order: ${w.cams.join('; then ')}.` : ''}
4. Contrast styling: if the validator says the inner shirt or pants must be light (dark product) or dark (light product), change product.underLayer / product.top to a contrasting plain colour (and the shot words that name them).
5. The place must be in the Philippines (see the PLACE rule).
${/AD STYLE for this ad/.test(w.notes || '') ? `6. ${(w.notes.match(/AD STYLE for this ad:[^\n]*/) || [''])[0]} Rewrite the shots' camera and action in this style (it may differ from ad ${lead}'s style).\n` : ''}${w.styleSet ? `7. SOUND for this ad (overrides "keep voices"): set the clip voices to ${(w.voices || []).map((v) => `"${v}"`).join(', ')}. "lipsync": she says one short natural Taglish line to the camera about the product, fitting the style (agent file dialogue rules: no numbers, sayAs). "modelvo": she models it while a 5-18 word voice-over in her own voice talks about it, lips closed on screen. Write a NEW line, not ad ${lead}'s.\n` : ''}Then run node src/cli.mjs prompts ${job} until it validates. Only edit prompts.json and brief.md.`, { model: 'sonnet' });
      if (c.code === 0 && (await validPlan(job))) return true;
      logLine(job, 'The copied plan could not be adapted; planning this ad on its own');
    }
    const r = await claude(job, `Do steps 1 to 3 of the agent file for this job: init is ALREADY done (input/character.* and input/product.* exist; product key "${w.productKey}").
Clean up the product image if needed, research the product and write brief.md, look at both images, then write prompts.json (follow every rule: labelLayout, sayAs, no numbers in dialogue, t-shirt, no jewelry, product visibility per line, delivery, flowVoice).
${/^photo:/.test(w.productLink?.url || '') ? `PRODUCT DETAILS: the user gave no link, only the product photos and its description, in jobs/${job}/input/product-page.md. Base the research, product.usage, benefits and the dialogue on it and the photos; never claim anything they do not support.\n` : w.productLink?.url ? `PRODUCT PAGE: the user gave the product's own page (${w.productLink.url}); its name and description are in jobs/${job}/input/product-page.md. Base the research, product.usage, benefits and the dialogue on it first (open the link for more if needed); never claim anything it does not support.\n` : ''}${w.notes ? `The user's notes (these win over research): ${w.notes}` : 'The user gave no notes: no promo, plain CTA.'}
${w.pastAds?.length ? `Earlier ads of this product (write a DIFFERENT hook, angle and dialogue; read their prompts.json): ${w.pastAds.join(', ')}. Reuse the research in their brief.md instead of researching again (only check anything missing).` : ''}
${RULE_SIMPLE}${w.wearable ? WEARABLE_RULE : ''}${w.danceAd ? DANCE_AD_RULE : ''}${w.clips ? demoRules(w) : ''}${w.cams?.length ? (w.clips ? `CAMERA ANGLES (the user picked these; use every one, in this order, as the "camera" of the shots, spread across the clips): ${w.cams.join('; then ')}.
` : `CAMERA ANGLES (the user picked these; use every one, in this order, spread across the 3 clips' "camera" fields; one framing per clip, never a switch inside a clip): ${w.cams.join('; then ')}.
`) : ''}${w.location ? `LOCATION (the user picked it; "setting" must be this place, the same in every clip): ${w.location}.
` : ''}SOUND MODE PER CLIP (the user picked these; set each clip's "voice" exactly): ${(w.voices || ['lipsync', 'lipsync', 'lipsync']).map((v, i) => `clip ${i + 1} "${v}"`).join(', ')}.
- "lipsync": she talks to the camera (the normal dialogue rules).
- "voiceover": dialogue is a 5-18 word voice-over in her own voice over the scene; she does not talk on screen, she keeps doing the action (showing, using the product).
- "silent": No voice. dialogue "", no speech or voice-over at all, only her natural reaction sounds (a small laugh, a gasp, a soft "mm"); she keeps using or showing the product in the action, no modelling walk.
- "modelvo": Modelling + voice-over: she models the product exactly like "model" (an easy walk toward the camera or one slow spin, product fully visible, cute smile at the end) while a 5-18 word voice-over in her own voice talks about it; her lips stay closed on screen.
- "model": dialogue "", no words: she MODELS the product like a real person showing off a new item for a phone video (user, 2026-11-26): she walks toward the camera with an easy, confident step, or does one slow spin/turn to show it from the side, then faces the lens with a cute natural smile. One simple move per clip, timed at a real pace; the product stays worn or held and fully visible. No small fiddly hand tasks in a modelling clip.
At least one clip must still name the product's benefit in words (lip-sync or voice-over), unless every clip is "model" or "silent".
${endingLine(true)}${w.refs?.length ? `REFERENCE IMAGES (the user added them; look at each): ${w.refs.map((r) => `jobs/${job}/input/${r.file} (${r.label})`).join(', ')}. Clip 1 gets them in Flow. A reference of a place: write "setting" and "lighting" to match it exactly. A reference labelled "the product" is the user's own photo of the product: use it for the product's real look and details only, not for the place.
` : ''}${w.pet ? `PET IN THIS AD (the user added it): ${w.pet.name}, her purebred ${w.pet.breed} ${w.pet.species}${w.pet.personality ? ` (${w.pet.personality})` : ''}; jobs/${job}/input/pet.* is attached in Flow as an ingredient and the code adds its look text to every clip prompt. Put the pet by name into each clip's "action" with calm, real things the breed does (sitting beside her, being petted, sniffing the product), never tricks, never dressed up; the product stays the star.
` : ''}${w.creator ? `CREATOR: the user picked the saved character "${w.creator.name}" (${w.creator.lookName} look); input/character.* is that look's photo.${buildRule(w.creator.id)} In prompts.json set character from this profile (word for word, shorten only if a validator limit needs it): gender "${w.creator.gender || 'female'}", look: ${w.creator.profile.look}
outfit: ${w.wearable ? '(NOT her usual outfit: she wears the product itself; for an accessory such as a bag or shoes, a plain neutral modest outfit with it; see WEARABLE PRODUCT and THE PRODUCT IS THE STAR)' : `${w.creator.profile.outfit || '(keep a loose plain t-shirt)'} (the user's notes may change the outfit; it always stays a loose, modest t-shirt look)`}
voice: ${w.creator.profile.voice || '(as fits her)'}${w.creator.profile.flowVoice ? `
flowVoice: "${w.creator.profile.flowVoice}" (set character.flowVoice to it)` : ''}
${w.creator.home ? `HER HOME (user, 2026-11-26): ${w.creator.home} Any home place in this ad (house, outside the house, yard, porch, living room, bedroom, kitchen) is THIS home: her small wooden cabin in the mountains, described concretely (wood walls, plain wooden door and window, mountain greenery), never a city, subdivision or concrete house.
` : ''}She speaks ${w.creator.language || 'Filipino (Taglish)'}${w.creator.persona ? `; her personality: ${w.creator.persona}` : ''}. Keep her face, build and hair exactly as in the photo and look text.` : ''}
Then run: node src/cli.mjs prompts ${job}  and fix prompts.json until it validates. Finish with a 3-line summary.`);
    if (r.code !== 0) return fail(job, 'Claude could not write the plan (see log)');
    if (!(await validPlan(job))) return fail(job, 'prompts.json does not pass the checks (see log)');
    return true;
  },
  clip1: (job) => clip(job, 1),
  clip2: (job) => clip(job, 2),
  clip3: (job) => clip(job, 3),
  async thumbs(job) {
    await waitAhead(job);
    if (!fresh(job, 'thumbnails.json')) {
      const r = await claude(job, THUMBS_TASK(job));
      if (r.code !== 0) return fail(job, 'Claude could not write the thumbnails plan');
    } else logLine(job, 'thumbnails.json already written in parallel');
    const t = await cli(job, 'thumbs', job);
    if (t.code !== 0) return fail(job, 'Thumbnail generation failed (see log)');
    return true;
  },
  async assemble(job, w) {
    if ((await cli(job, 'download', job)).code !== 0) return fail(job, 'Could not get the clips');
    if ((await cli(job, 'assemble', job, ...(w.noThumb ? ['--no-thumb'] : ['--thumb', String(w.thumb || 1)]))).code !== 0) return fail(job, 'Editing failed (see log)');
    return true;
  },
  async caption(job) {
    await waitAhead(job);
    let code = 0;
    if (!fresh(job, 'caption.json')) code = (await claude(job, captionTask(job), { model: 'sonnet' })).code;
    else logLine(job, 'caption.json already written in parallel');
    const cap = readJson(jobPath(job, 'caption.json'), null);
    if (code !== 0 || !cap) return fail(job, 'Claude could not write the caption');
    const plan = readJson(jobPath(job, 'prompts.json'), {});
    if (plan.product?.sensitive && !/resulta/i.test(cap.caption)) { cap.caption = cap.caption.trim() + '\nIba-iba ang resulta sa bawat tao.'; fs.writeFileSync(jobPath(job, 'caption.json'), JSON.stringify(cap, null, 2) + '\n'); }
    // Modesty t-shirt under the product: say it is not sold with it (user, 2026-12-02).
    if (plan.product?.underLayer && !cap.caption.includes(INNER_SHIRT_WARNING)) { cap.caption = innerShirtCaption(cap.caption, readJson(jobPath(job, 'state.json'), {}).colour || '', plan.product.underLayer); fs.writeFileSync(jobPath(job, 'caption.json'), JSON.stringify(cap, null, 2) + '\n'); }
    if (cap.hashtags?.length > 4) { cap.hashtags = cap.hashtags.slice(0, 4); fs.writeFileSync(jobPath(job, 'caption.json'), JSON.stringify(cap, null, 2) + '\n'); }
    return true;
  },
  async drive(job) {
    // Off since posting goes to TikTok (user, 2026-12-01): config drive.enabled false skips the upload.
    if (readJson(path.join(ROOT, 'config.json'), {}).drive?.enabled === false) { logLine(job, 'Google Drive upload skipped (turned off)'); return true; }
    const r = await cli(job, 'drive-upload', job);
    if (r.code !== 0) return fail(job, 'Drive upload failed (is the main Chrome profile signed in?)');
    return true;
  }
};

// Clip generation with other ads in Flow at the same time (user, 2026-12-01). Starts are at least
// 45 s apart, so each ad reads Flow's credit balance after the previous one clicked Generate.
// While another ad is in Flow, the new one stays on that ad's account (PA_FLOW_PEERS); when that
// account is out of credits the script exits 75 and this ad waits until no other ad is in Flow,
// then runs again alone and may switch to the next account (still one account at a time).
const inFlow = new Set();
let lastFlowStart = 0;
const flowLine = [];
const sleepMs = (ms) => new Promise((ok) => setTimeout(ok, ms));
async function flowGenerate(job, script, n) {
  for (;;) {
    // First come, first served (a later ad never jumps ahead at the 45 s gap).
    flowLine.push(job);
    // Two ads of the SAME product share one Flow project, and a clip fetched as "the newest video"
    // could be the other ad's colour (Doncher12 Burnt Orange / Peach swapped, 2026-12-02). So an ad
    // waits while another ad of its product is generating; ads of other products still run together.
    const sameProduct = () => [...inFlow].some((j) => j !== job && webState(j)?.productKey === webState(job)?.productKey);
    while (flowLine[0] !== job || Date.now() - lastFlowStart < 45000 || sameProduct()) await sleepMs(2000);
    flowLine.shift();
    lastFlowStart = Date.now();
    const peers = inFlow.size > 0;
    inFlow.add(job);
    let r;
    // Video source picked for this ad (user, 2026-12-09): VidoGrid instead of Flow.
    const eng = webState(job)?.engine === 'vidogrid' ? ['--engine', 'vidogrid'] : [];
    try { r = await run(job, 'node', [script, 'generate', job, '--only', String(n), ...eng], { label: `${script === 'src/cli.mjs' ? 'cli' : 'creator'} generate ${job} --only ${n}${peers ? ' (next to other ads)' : ''}`, ...(peers ? { env: { PA_FLOW_PEERS: '1' } } : {}) }); }
    finally { inFlow.delete(job); }
    // Made in Flow but not fetched (mizuhara-v15, 2026-12-01: the wait timed out while the video
    // was ready): fetch it right away, once. The script only downloads it: no new generation, no credits.
    if (r.code !== 0 && r.code !== 75 && readJson(jobPath(job, 'state.json'), {}).clips?.[n]?.pendingFetch && !r.fetchRetried) {
      logLine(job, `clip ${n} was made in Flow but not fetched; fetching it now (no credits)`);
      const again = await run(job, 'node', [script, 'generate', job, '--only', String(n)], { label: `fetch clip ${n} from Flow` });
      if (again.code === 0) return again;
      return { ...again, fetchRetried: true };
    }
    if (r.code !== 75) return r;
    saveWeb(job, { message: `Waiting: the Flow account is out of credits; switching after the other ads finish their clips` });
    logLine(job, 'waiting for the other ads to leave Flow before switching accounts');
    while (inFlow.size) await sleepMs(5000);
    saveWeb(job, { message: STAGE_LABEL[webState(job)?.stage] || `Generating clip ${n}` });
  }
}

// Short slash prompt (user, 2026-12-08, Flow tests 1-10 with the Palluvion watch): a long prompt made Flow
// redraw the product; the slash words first + a short product lock with its exact details + her look,
// outfit, place and Taglish kept the product exact ("yes lets try it. test it with premium style").
// /styleads ads (styleSet) send flow-short.txt to Flow with only her photo and the product photo.
const STYLE_SLASH = { ugc: '/UGC ad /product demonstration ad', cinematic: '/cinematic ad', problem: '/problem solution ad', lifestyle: '/lifestyle ad', reveal: '/product reveal ad', luxury: '/luxury ad /macro ad', macro: '/macro ad', emotional: '/emotional ad /cinematic ad', sports: '/sports ad', demo: '/product demonstration ad', beauty: '/beauty commercial /macro ad', food: '/food commercial /ASMR ad' };
async function writeShortPrompt(job, w) {
  const f = jobPath(job, 'flow-short.txt');
  if (fs.existsSync(f)) return true;
  const slash = STYLE_SLASH[w.adStyle] || '/UGC ad /product demonstration ad';
  const talk = (w.voices || [])[0] === 'lipsync';
  // 2026-12-08 (user: "combine or use our original prompts to the /styleads or combine with the pdf's next
  // winning business prompt"): line 1 stays the slash words; the rest is the PDF's JSON layout (character,
  // environment, action, dialogue, audio, visual_direction, negative_prompt) with our product lock first.
  // The PDF JSON + lock kept the Palluvion watch exact (tests/slash/pdf-ugc-lock.mp4).
  const r = await claude(job, `Write jobs/${job}/flow-short.txt: a Google Flow video prompt. Line 1 is exactly: ${slash}
Then ONE JSON object (valid JSON, 2-space indent, no other text, no comments) with exactly these keys in this order:
{
  "video_type": "<the ad style in a few words, e.g. ${JSON.stringify(w.adStyleName || w.adStyle || 'UGC')} product advertisement>",
  "style": "<one short line for this style's look; realistic, never cartoon>",
  "product_lock": "Lock in the product: it must be exactly as is in the product image, every detail unchanged. <1-2 short sentences with the product's KEY details exactly as the product photo shows them: what is printed or placed WHERE, and what is NOT there (example for a watch: The Roman numerals are ONLY on the gold bezel frame. The white dial has ONLY the brand name Palluvion, the words QUARTZ WATERRESIST and the two gold hands: no numbers on the dial.)> Same in EVERY shot, near or far, also when the product is small or out of focus. It is brand new and spotless: copy its design, never the flaws of the photo (no dust, lint, specks, stains, smudges, scratches, glare spots or blur marks); <name its main colour areas, e.g. the black velvet is clean, even solid black>. Show only the product itself: no box, packaging, tag or any other item.",
  "duration": "8 seconds",
  "aspect_ratio": "9:16",
  "language": "Taglish",
  "character": { "appearance": "Exactly the woman in her photo. <short look from jobs/${job}/prompts.json character.look: face shape, hair worn down over both ears, slim healthy build>", "age": "adult in her mid twenties", "outfit": "<${w.wearable ? 'the product itself plus the modest pieces from prompts.json product.top / product.underLayer / character.outfit' : 'her outfit from prompts.json character.outfit'}; modest, no cleavage, no short or tight clothes; no jewelry other than the product; name each piece and its colour so nothing changes, max 30 words>", "expression": "<fits the style; genuine, natural>" },
  "environment": { "location": "<prompts.json setting, a place in the Philippines>", "lighting": "<fits the place and style>", "camera": "<the camera for THIS style: e.g. handheld phone front camera for UGC, smooth gimbal or slider for lifestyle or cinematic, macro lens close-ups for luxury or macro>", "framing": "<shot sizes for this style; at least one clear close-up of the product>", "movement": "<camera movement for this style>" },
  "action": "<what she does with the product in this style, one or two short sentences${w.wearable ? '; how she wears it, e.g. her wrists are bare until she puts the watch on' : ''}${w.forMen && !w.wearable ? `; MEN'S PRODUCT: she never wears or puts it on her body; she holds it in her hands, shows its details and demonstrates how it opens, fits or is used, with her hands only` : ''}>",
  "dialogue": "<${talk ? 'what she says to the camera' : 'her voice-over'}: casual Taglish (Filipino mixed with English), 12-18 words, warm and natural, about this product${w.forMen && !w.wearable ? '; she explains what it is and convinces men to buy it (for themselves, or as a gift for a boyfriend, husband or dad)' : ''}>",
  "audio": { "voice": "Natural Filipino Taglish, her own voice", "delivery": "<fits the style>", "lip_sync": "${talk ? 'Accurate' : 'None: her lips stay closed, the words are a voice-over'}", "background": "Subtle natural ambience only, no music" },
  "visual_direction": { "realism": "Photorealistic", "skin_texture": "Natural skin pores and imperfections", "camera_quality": "<fits the style>", "editing": "<fits the style>" },
  "negative_prompt": ["AI-looking face", "Robotic voice", "Unnatural hand movements", "Distorted or changed product", "Product details moved or added", "Overacting", "Incorrect lip sync", "Artificial skin smoothing", "Background music", "Text on screen"]
}
Look at jobs/${job}/input/product.* yourself for the product lock; describe only what you see. Colour: ${w.variant || 'as in the photo'}. Keep every value short. Write only that file.`, { model: 'sonnet' });
  if (r.code !== 0 || !fs.existsSync(f)) { logLine(job, 'Could not write the short Flow prompt; using the normal prompt'); return false; }
  const t = fs.readFileSync(f, 'utf8').trim();
  if (!t.startsWith(slash.split(' ')[0])) fs.writeFileSync(f, `${slash}\n${t}\n`);
  logLine(job, `Short Flow prompt (${w.adStyleName || w.adStyle}):\n${fs.readFileSync(f, 'utf8').trim()}`);
  return true;
}
// ---------- out of Flow video credits: a photo post instead ----------
// User, 2026-12-08: "if the accounts maxed their credits.. instead of a video lets generate photos instead
// and post them - atleast 5.. since we aren't able to add a yellow basket, lets just paste the link in the
// caption and add a cta text overlay at the end of the photos", then "No link, CTA only" (TikTok Studio's
// web photo form has no Add link, and an off-platform link risks the account). Product ads only. Images
// cost 0 credits. One photo post per /styleads set; the set's other ads wait (stylePaused).
// The bot sends the 5 photos with Approve / Cancel; Approve schedules the TikTok photo post.
function outOfCredits(job, g) {
  if (/no account has \d+ credits left/i.test(String(g?.out || ''))) return true;
  try { return /no account has \d+ credits left/i.test(fs.readFileSync(jobPath(job, 'web-log.txt'), 'utf8').split('\n').slice(-8).join('\n')); } catch { return false; }
}
const inputFile = (job, re) => { const d = jobPath(job, 'input'); try { const f = fs.readdirSync(d).find((x) => re.test(x)); return f ? path.join(d, f) : null; } catch { return null; } };
export function photoFallback(job, { again = false } = {}) {
  const w = webState(job) || {};
  if (w.kind === 'creator' || w.daily || w.dance || w.sandwichMiddle) return false; // product ads only
  const id = w.creator?.id, photo = inputFile(job, /^character\./), product = inputFile(job, /^product\./);
  if (!id || !photo || !product) return false;
  if (!again && w.batch?.id) {
    const sib = fs.readdirSync(JOBS).find((j) => j !== job && webState(j)?.batch?.id === w.batch.id && webState(j)?.photoFallback);
    if (sib) { fail(job, `Out of Flow video credits. This set's photo post is made from ${webState(sib)?.adStyleName || sib}. Resume makes this video when an account has credits again.`); return true; }
  }
  const slug = `prod-${job}`.slice(0, 60).replace(/-+$/, '');
  const dir = path.join(CHARS, id, 'images', slug);
  fs.mkdirSync(dir, { recursive: true });
  const stFile = path.join(dir, 'status.json');
  const set = (p) => writeJson(stFile, { ...readJson(stFile, {}), ...p, at: new Date().toISOString() });
  set({ state: 'writing', title: `Photos: ${w.title || job}`, job, error: '', tiktok: null });
  saveWeb(job, { status: 'photos', photoFallback: { id, slug, state: 'writing', at: new Date().toISOString() }, message: 'Out of Flow video credits: making 5 photos instead (images cost 0 credits)' });
  logLine(job, 'Out of Flow video credits: making a 5-photo post instead (0 credits)');
  const planFile = path.join(dir, 'photo-plan.json');
  const name = String(w.productLink?.name || '').replace(/\s*(\.\.\.|…)\s*$/, '').trim() || readJson(jobPath(job, 'prompts.json'), {}).product?.title || w.title || '';
  (async () => {
    fs.rmSync(planFile, { force: true });
    const short = fs.existsSync(jobPath(job, 'flow-short.txt')) ? `jobs/${job}/flow-short.txt (the product lock, her look, outfit and place), ` : '';
    const r = await claude(job, `Out of Flow video credits: this product ad becomes a TikTok PHOTO post of 5 photos (Nano Banana Pro images, vertical 9:16). Read ${short}jobs/${job}/prompts.json, jobs/${job}/caption.json and look at jobs/${job}/input/product.* yourself.
Write only the file ${planFile.split(path.sep).join('/')} as JSON:
{"outfit": "<her modest outfit for all 5 photos, each piece and its colour, max 30 words; ${w.wearable && !w.forMen ? 'she wears the product itself plus modest pieces' : 'her own everyday modest outfit (loose t-shirt look)'}; no cleavage, no short or tight clothes; no jewelry other than the product>",
 "prompts": ["<5 prompts, 30-60 words each>"],
 "cta": "<the product's short search name, max 5 words, e.g. Palluvion Leather Strap Watch>",
 "title": "<post title, max 60 characters, Taglish>",
 "caption": "<the post caption in casual Taglish, 3-5 short lines>",
 "hashtags": ["#a", "#b", "#c", "#d"]}
Prompt rules: each prompt starts with the product lock: "The product is exactly the one in the second reference image, every detail unchanged:" then its KEY details exactly as the product photo shows them (what is printed or placed WHERE, and what is NOT there), then "It is brand new and spotless: no dust, lint, specks, stains, smudges or scratches" and its main colour areas as clean even colours (e.g. "the black velvet is clean solid black"); the product photo is a low-quality shop photo, so never copy its dust, marks, glare or blur (user, 2026-12-08: the Macro ad "exaggeratedly copied the dust and some like stain ... which must be all black"). Then the shot. The 5 shots are clearly different, and photo 1 MUST show her whole face clearly (it is the face reference for photos 2-5): 1) medium shot of her face and upper body, smiling at the camera, ${w.wearable && !w.forMen ? 'wearing the product' : 'holding the product'}, 2) close-up of the product in her hands, 3) a macro detail of the product, 4) a wider lifestyle shot at the place with her face visible, 5) her smiling with the product, face clearly visible, with calm empty space in the lower third of the frame (text is added there later). Same place in all 5 (from the plan: a place in the Philippines), daylight, realistic photo. ${w.forMen && !w.wearable ? "MEN'S PRODUCT: she never wears it or puts it on her body; she holds it and shows it with her hands only. " : ''}She is an adult woman in her mid twenties. No text, logos or watermarks drawn in the image other than what is printed on the product itself. No box or packaging. Never describe her face, hair or body (the reference photo gives her look).
Caption rules: no link, no URL, never "yellow basket", "link", "basket" or "bio"; end with one line telling viewers to search for it in TikTok Shop by its name (the cta). Hashtags: 3-4, about the product, no spam tags.`, { model: 'sonnet' });
    const plan = readJson(planFile, null);
    if (r.code !== 0 || !Array.isArray(plan?.prompts) || plan.prompts.length < 5) throw new Error('could not write the photo prompts');
    // The same woman in all 5 (user, 2026-12-08: "the character is not the same all through out the photos"):
    // every prompt names her look photo as her face, and a frame of her newest product ad (her adult face as in
    // her videos) goes in as the third reference, like the daily and sandwich photo sets.
    const who = 'She is exactly the woman in the first reference image (and the third): the same face, eyes, nose, lips, face shape, skin tone and hair in every photo, an adult woman in her mid twenties; never a different person, never younger.';
    const prompts = plan.prompts.slice(0, 5).map((p) => `${String(p).trim()} ${who}`);
    // Her character text from this ad's video prompt (user, 2026-12-08: "copy the prompt for the character like
    // in the video"): flow-short.txt character, else prompts.json character.look. Clear skin, like her videos.
    let ch = null;
    try { const t = fs.readFileSync(jobPath(job, 'flow-short.txt'), 'utf8'); ch = JSON.parse(t.slice(t.indexOf('{'))).character; } catch {}
    const look = ch ? [ch.appearance, ch.age, ch.expression].filter(Boolean).join('. ') : `Exactly the woman in her photo. ${readJson(jobPath(job, 'prompts.json'), {}).character?.look || ''}. Adult in her mid twenties`;
    const charLine = `${String(look).trim().replace(/\.?$/, '.')} Clear, smooth, even, healthy skin exactly as in her photo, natural no-makeup look: no acne, pimples, blemishes, spots or marks on her face.`;
    const faceRef = fs.readdirSync(JOBS).filter((j) => webState(j)?.creator?.id === id).flatMap((j) => { const d = jobPath(j, 'qa'); return fs.existsSync(d) ? fs.readdirSync(d).filter((f) => /-qa1\.png$/.test(f)).map((f) => path.join(d, f)) : []; })
      .sort((x, y) => fs.statSync(y).mtimeMs - fs.statSync(x).mtimeMs)[0] || null;
    writeJson(path.join(dir, 'post.json'), { title: String(plan.title || name).slice(0, 90), caption: String(plan.caption || '').replace(/https?:\/\/\S+/g, '').trim(), hashtags: (plan.hashtags || []).slice(0, 4) });
    const after = async () => {
      const idx = readJson(path.join(dir, 'images.json'), { items: [] });
      const mine = idx.items.slice(-5);
      if (mine.length < 5) throw new Error(`only ${mine.length} of 5 photos were made`);
      const last = mine[mine.length - 1];
      const src = path.join(dir, last.wm || last.file);
      const out = path.join(dir, path.basename(last.file).replace(/\.\w+$/, '-cta.jpg'));
      const { ctaPhoto } = await import('../src/cta_photo.mjs');
      ctaPhoto(src, out, ['I-search sa TikTok Shop', String(plan.cta || name).slice(0, 60)]);
      last.wm = path.basename(out);
      writeJson(path.join(dir, 'images.json'), idx);
      saveWeb(job, { photoFallback: { ...(webState(job)?.photoFallback || {}), state: 'ready', readyAt: new Date().toISOString() }, message: '5 photos ready (out of video credits): approve them in the bot to post' });
      logLine(job, `Photo post ready: ${mine.map((x) => x.wm || x.file).join(', ')}`);
    };
    saveWeb(job, { photoFallback: { ...(webState(job)?.photoFallback || {}), state: 'making' } });
    imgQueue.push({ id, slug, idea: { title: `Photos: ${w.title || job}` }, dir, look: w.creator?.look || null, photo, prompts, outfits: prompts.map(() => String(plan.outfit || '')), aspect: "9:16", chain: true, refs: [product, ...(faceRef ? [faceRef] : [])], charLine, count: 5, set, after,
      fail: (e) => { saveWeb(job, { status: 'error', photoFallback: { ...(webState(job)?.photoFallback || {}), state: 'error', error: e.message }, message: `Out of Flow video credits, and the photo post failed: ${e.message}` }); logLine(job, `Photo post failed: ${e.message}`); } });
    pumpImages();
  })().catch((e) => {
    set({ state: 'error', error: e.message });
    saveWeb(job, { status: 'error', photoFallback: { ...(webState(job)?.photoFallback || {}), state: 'error', error: e.message }, message: `Out of Flow video credits, and the photo post failed: ${e.message}` });
    logLine(job, `Photo post failed: ${e.message}`);
  });
  return true;
}
async function clip(job, n) {
  if (!readJson(jobPath(job, 'state.json'), {}).promptsApproved) await cli(job, 'approve', job);
  { const w = webState(job) || {}; if (n === 1 && w.styleSet && w.shortPrompt !== false) await writeShortPrompt(job, w); }
  prepAhead(job); // thumbnail plan + caption, written by Claude while Flow works (no credits)
  // A clip already made (e.g. the server restarted during its AI check) is never made again:
  // a redo clears "done" first (2026-11-26: a restart re-ran a finished clip).
  const made = readJson(jobPath(job, 'state.json'), {}).clips?.[n]?.done;
  if (made) logLine(job, `Clip ${n} is already made; going on to its check`);
  const g = made ? { code: 0 } : await flowGenerate(job, 'src/cli.mjs', n);
  const st = readJson(jobPath(job, 'state.json'), {});
  if ((g.code !== 0 || !st.clips?.[n]?.done) && outOfCredits(job, g)) { if (photoFallback(job)) return false; }
  if (g.code !== 0 || !st.clips?.[n]?.done) return fail(job, `Clip ${n} was not made (see log). No credits are spent twice: Resume continues from clip ${n}.`);
  // AI check of the clip (free): frames + speech result against the plan.
  // Ads without clip approvals skip the AI check: the user judges the finished video (2026-12-03).
  if (webState(job)?.approval !== false) await qaClip(job, n);
  return true;
}

// The AI check of clip n writes qa/clipN.json. An old result is removed first, so a failed check
// (usage limit) leaves no file and the auto gate stops instead of trusting a stale or missing result.
async function qaClip(job, n) {
  try { fs.rmSync(jobPath(job, 'qa', `clip${n}.json`), { force: true }); } catch {}
  if (!skipQaOnBackup(job, n)) await claude(job, `Do step 7 (QA) of the agent file for clip ${n} only. Read jobs/${job}/state.json (clips.${n}.speech, cutOut, startCut), the QA frames for clip ${n} in jobs/${job}/qa/ and the input images. Check every lesson that applies (for a demo clip with "shots": the product is really being used as in product.usage, and the planned shots and cuts appear; label text exactly as exactText and labelLayout, same face, ${webState(job)?.wearable ? 'the worn product is the ACTUAL product exactly as in the product photo (colour, pattern, cut, length), modest: no cleavage, tummy, bare shoulders or underarms (a closed top with pants or skirts, a t-shirt under a low-cut or sleeveless dress)' : 't-shirt'}, background and lighting, no jewelry, ears covered, product only where the dialogue says, correct product use, natural hair, no floating product, speech problems; a stumble with fixableByCut is fine).
Write jobs/${job}/qa/clip${n}.json: {"ok": true|false, "issues": ["short plain sentences"], "redoAdvice": "what to change in the prompt if a redo is needed, else empty"}. Only write that file.`, { model: 'sonnet' });
}

async function doRedo(job, w) {
  const { stage, note } = w.redo;
  saveWeb(job, { status: 'running', message: stage === 'review-plan' ? 'Rewriting the plan' : 'Fixing the prompt for a redo' });
  if (stage === 'review-plan') {
    const r = await claude(job, `The user wants changes to the plan before any clip is made: "${note}". ${w.creator?.home ? `The creator is ${w.creator.name}; any home place must be her home: ${w.creator.home} ` : ''}Update brief.md / prompts.json accordingly (keep every rule), run node src/cli.mjs prompts ${job} until it validates.`);
    saveWeb(job, { redo: null, stage: r.code === 0 && await validPlan(job) ? 'review-plan' : 'review-plan' });
    return;
  }
  const n = Number(stage.replace('review-clip', ''));
  const qa = readJson(jobPath(job, 'qa', `clip${n}.json`), {});
  const r = await claude(job, `The user rejected clip ${n} and wants it redone. Their words: "${note || '(no note)'}". AI check notes: ${JSON.stringify(qa.issues || [])} ${qa.redoAdvice || ''}
${w.creator?.home ? `The creator is ${w.creator.name}; her home: ${w.creator.home} Any home place (house, outside the house, yard, rooms) must be THAT home, never a city or concrete house.
` : ''}${(w.voices || []).length ? `Keep each clip's "voice" (${w.voices.join(', ')}); a "model" clip is walking toward the camera or one slow spin showing the product, no fiddly hand tasks.
` : ''}Change prompts.json so this mistake cannot happen again (clip ${n}, and shared fields if needed), keep every rule, and run node src/cli.mjs prompts ${job} until it validates.
If this is a new kind of mistake, add it as a new numbered item to "Lessons from review" in ${AGENT} (one short paragraph, with the fix).`);
  // A failed fix (e.g. usage limit) does not use up the automatic product redo: Retry tries it again.
  if (r.code !== 0 || !(await validPlan(job))) { saveWeb(job, { redo: null, ...(w.productRedo ? { productRedo: { ...w.productRedo, [n]: 0 } } : {}) }); fail(job, 'Could not fix the prompt (see log). Tap Retry later.'); return; }
  await cli(job, 'redo', job, String(n));
  saveWeb(job, { redo: null, stage: `clip${n}` });
}

// ---------- character videos (creator-video agent) ----------
// 1 or 2 clips (10-20s), no product, no thumbnails. Stages after the plan depend on the clip count.
export const C_STAGES = ['plan', 'review-plan', 'clip1', 'review-clip1', 'clip2', 'review-clip2', 'assemble', 'caption', 'done'];
export const C_LABEL = {
  plan: 'Writing the hook and the clip prompts', 'review-plan': 'Waiting: approve the plan',
  clip1: 'Generating clip 1 in Google Flow', 'review-clip1': 'Waiting: approve clip 1',
  clip2: 'Generating clip 2 in Google Flow', 'review-clip2': 'Waiting: approve clip 2',
  assemble: 'Editing: cuts, hook text, music', caption: 'Writing the caption and hashtags', done: 'Done'
};
export const clipCount = (job) => readJson(jobPath(job, 'prompts.json'), {})?.clips?.length || webState(job)?.clips || 2;
export const cStages = (job) => (clipCount(job) === 1 ? C_STAGES.filter((s) => !/2$/.test(s)) : C_STAGES);
const ccli = (job, ...args) => run(job, 'node', ['src/creator.mjs', ...args], { label: `creator ${args.join(' ')}` });
const validCreator = async (job) => (await ccli(job, 'prompts', job)).code === 0;

async function advanceCreator(job) {
  for (;;) {
    const w = webState(job);
    const next = () => { const s = cStages(job); return s[s.indexOf(webState(job).stage) + 1]; };
    if (w.redo) { await creatorRedo(job, w); continue; }
    if (w.improve) { await creatorImprove(job, w); continue; }
    if (w.stage === 'done') { saveWeb(job, { status: 'done', message: 'Finished' }); return; }
    if (/^review-/.test(w.stage)) {
      if (w.approval === false && (w.stage !== 'review-plan' || w.autoPlan)) { saveWeb(job, { stage: next() }); continue; }
      const msg = w.stage === 'review-plan' ? 'Approve the plan' : `Approve clip ${w.stage.slice(-1)}`;
      saveWeb(job, { status: 'waiting', message: msg });
      logLine(job, `â¸ ${msg}`);
      return;
    }
    saveWeb(job, { status: 'running', message: C_LABEL[w.stage] });
    const ok = await C_STEP[w.stage.replace(/\d$/, '')](job, w);
    if (!ok) return;
    saveWeb(job, { stage: next() });
  }
}

const C_CAPTION = `Write caption.json in this job's folder following step 4 of the agent file (read prompts.json and the character's strategy.md; do not repeat the dialogue). Only write that file.`;
const C_STEP = {
  async plan(job, w) {
    const ch = w.character;
    const r = await claude(job, `Do step 2 of the agent file: write jobs/${job}/prompts.json for a new video of character "${ch}" (read characters/${ch}/character.json, strategy.md and ideas.json; look at jobs/${job}/input/character.*).
${buildRule(ch).trim()}
Length: ${w.clips === 1 ? '1 clip (about 10 seconds, beat hook-cta)' : '2 clips (about 20 seconds, beats hook and payoff-cta)'}.
${w.onScreenText ? 'TEXT ON SCREEN: on (write "hookText" as usual).' : 'TEXT ON SCREEN: off (the user\'s choice; it wins over the agent file): set "hookText": [] so the video has no text overlay; ignore any "On screen: ..." part of the idea. The first second of the action carries the hook.'}
Style: ${w.style === 'talk' ? '"talk" (she talks to the camera; follow the hook and dialogue rules).' : `"action" (set "style": "action"; follow the "Action style" and "Sound modes" sections of the agent file: she is doing something real, no follow line, no wink unless the user asks).
SOUND MODE PER CLIP (the user picked these; set each clip's "voice" exactly): ${(w.voices || ['model']).map((v, i) => `clip ${i + 1} "${v}"`).join(', ')}.
- "silent": No voice. dialogue "", no speech or voice-over at all, only her natural reaction sounds (a laugh, a gasp, a sigh) while she does the action.
- "model": dialogue "", no words: she shows herself off like a model for a phone video (an easy, confident walk toward the camera or one slow spin, then a cute natural smile into the lens), only natural expression sounds.
- "voiceover": dialogue is a short calm Taglish voice-over of 3-14 words, her own thoughts about what she is doing (never a sales pitch, never "follow"); she does not talk on screen.
- "lipsync": dialogue is one short line of 1-8 words she says to the lens near the end of the clip; silent action before it.
If the user gave exact words, use them word for word in the clip whose mode speaks.`}
${w.lookProfile ? `This video uses the character's look "${w.lookName || w.look}", not the original: set character.look and character.outfit to exactly these (word for word) instead of profile.look and profile.outfit; keep profile's gender, voice and flowVoice.
look: ${w.lookProfile.look}
outfit: ${w.lookProfile.outfit}` : ''}
${w.pet ? `PET IN THIS VIDEO (the user added it): ${w.pet.name}, her purebred ${w.pet.breed} ${w.pet.species}${w.pet.personality ? ` (${w.pet.personality})` : ''}. Look at jobs/${job}/input/pet.* (it is attached in Flow as an ingredient; the code adds its look text to every clip prompt). The pet is with her in every clip: write it into each clip's "action" by its name doing calm, real things a ${w.pet.breed} does (walking beside her, sitting at her feet or on her lap, sniffing, wagging, being petted, looking at the camera), never tricks, stunts or anything unsafe for the animal, never dressed up. Keep the pet's part simple (one or two things per clip) so it stays the same animal.
` : ''}${w.outfit ? `OUTFIT FOR THIS VIDEO (the user chose it; this wins over any profile or look outfit): set character.outfit to a modest, non-revealing description of: ${w.outfit}. Keep the face${w.hair ? '' : ', hair'} and look exactly as before; only the clothes change.` : ''}${w.hair ? `
HAIRSTYLE FOR THIS VIDEO (user, 2026-12-05: a different hairstyle in every video): in character.look change ONLY the hairstyle words to: ${w.hair}. Same hair colour and length as her look; if her hair is too short for it, the closest style her length allows. Face and everything else stay word for word.` : ''}
${w.daily ? '' : endingLine(false)}${w.refs?.length ? `REFERENCE IMAGES (the user added them; look at each): ${w.refs.map((r) => `jobs/${job}/input/${r.file} (${r.label})`).join(', ')}. Clip 1 gets them in Flow. A product in them: show it exactly as it looks (shape, colour, label) and write it into the clips' "action"; a place in them: match "setting" and "lighting" to it.
` : ''}${w.master ? `MASTER PROMPT (the user's full brief for this video, built from every choice they made in the page and maybe edited by hand; follow every line of it in prompts.json, it wins over the defaults above where they differ; never break Flow's safety rules, the loose modest outfit rule or, in action style, the sound mode per clip above):
${w.master}
` : ''}${w.idea ? `The user's idea for this video (this wins): ${w.idea}
If the user gave the exact words to say, use them word for word and set "userLine": true in prompts.json (a short user line is allowed; actions fill the rest of the clip).
If the idea has a "Camera (...)" line, every listed angle must appear in the clips' "camera" fields, in that order, spread across the clips. If it has a "Location:" line, "setting" must be that place (in that order across the clips when there are several).` :'No idea given: use the first idea in ideas.json not used yet by an earlier video.'}
${w.startImage ? `The user picked a still image as the OPENING SHOT of clip 1: look at jobs/${job}/input/start.* (it is attached in Flow as the first ingredient of clip 1). Write "setting", "lighting" and clip 1's "action" and "camera" so the video starts from exactly that place, pose, framing and light and continues from it naturally; describe that place concretely as it looks in the image. The scene the image was made from: ${w.startScene || '(not recorded)'}` : ''}
${w.pastVideos?.length ? `Earlier videos of this character (do not repeat their hook or angle): ${w.pastVideos.map((j) => `jobs/${j}/prompts.json`).join(', ')}.` : 'This is the first video of this account.'}
Then run: node src/creator.mjs prompts ${job}  and fix prompts.json until it validates. Finish with a 2-line summary.`, { model: (readJson(path.join(ROOT, "config.json"), {}).creatorPlanModel) || "sonnet" }); // Sonnet (user, 2026-12-05: 7 days of /daily + /dance on Opus maxed the 5-hour limit)
    if (r.code !== 0) return fail(job, 'Claude could not write the plan (see log)');
    if (!(await validCreator(job))) return fail(job, 'prompts.json does not pass the checks (see log)');
    return true;
  },
  async clip(job, w) {
    const n = Number(w.stage.slice(-1));
    const g = await flowGenerate(job, 'src/creator.mjs', n);
    const st = readJson(jobPath(job, 'state.json'), {});
    if (g.code !== 0 || !st.clips?.[n]?.done) return fail(job, `Clip ${n} was not made (see log). Credits are never spent twice: Resume continues from clip ${n}.`);
    if (n === clipCount(job) && !fresh(job, 'caption.json') && !ahead.has(job)) { // written while you review
      ahead.set(job, claude(job, C_CAPTION, { side: true, model: 'sonnet' }).finally(() => ahead.delete(job)));
    }
    if (!skipQaOnBackup(job, n)) await claude(job, `Do step 3 (clip check) of the agent file for clip ${n} only. Read jobs/${job}/state.json, the QA frames for clip ${n} in jobs/${job}/qa/ and jobs/${job}/input/character.*. Write jobs/${job}/qa/clip${n}.json. Only write that file.`, { model: 'sonnet' });
    return true;
  },
  async assemble(job) {
    if ((await ccli(job, 'assemble', job)).code !== 0) return fail(job, 'Editing failed (see log)');
    return true;
  },
  async caption(job) {
    await waitAhead(job);
    if (!fresh(job, 'caption.json')) {
      const r = await claude(job, C_CAPTION, { model: 'sonnet' });
      if (r.code !== 0) return fail(job, 'Claude could not write the caption');
    }
    const cap = readJson(jobPath(job, 'caption.json'), null);
    if (!cap) return fail(job, 'Claude could not write the caption');
    if (cap.hashtags?.length > 4) { cap.hashtags = cap.hashtags.slice(0, 4); writeJson(jobPath(job, 'caption.json'), cap); }
    return true;
  }
};

async function creatorRedo(job, w) {
  const { stage, note } = w.redo;
  saveWeb(job, { status: 'running', message: stage === 'review-plan' ? 'Rewriting the plan' : 'Fixing the prompt for a redo' });
  if (stage === 'review-plan') {
    await claude(job, `The user wants changes to the plan before any clip is made: "${note}". Update prompts.json (keep every rule) and run node src/creator.mjs prompts ${job} until it validates.`);
    saveWeb(job, { redo: null, stage: 'review-plan' });
    return;
  }
  const n = Number(stage.slice(-1));
  if (w.redo.fixed) { // Improve already rewrote the plan
    if (!(await validCreator(job))) { saveWeb(job, { redo: null }); fail(job, 'The improved plan does not pass the checks (see log)'); return; }
    await ccli(job, 'redo', job, String(n));
    saveWeb(job, { redo: null, improved: null, stage: `clip${n}` });
    return;
  }
  const qa = readJson(jobPath(job, 'qa', `clip${n}.json`), {});
  const r = await claude(job, `The user rejected clip ${n} and wants it redone. Their words: "${note || '(no note)'}". Clip check notes: ${JSON.stringify(qa.issues || [])} ${qa.redoAdvice || ''}
${USER_ASKS(job)}
Change prompts.json so this mistake cannot happen again and every request of the user is explicit, keep every rule, and run node src/creator.mjs prompts ${job} until it validates.
If this is a new kind of mistake, add it as a new numbered item to "Lessons from review" in ${CREATOR_AGENT}.`);
  if (r.code !== 0 || !(await validCreator(job))) { saveWeb(job, { redo: null }); fail(job, 'Could not fix the prompt (see log)'); return; }
  await ccli(job, 'redo', job, String(n));
  saveWeb(job, { redo: null, stage: `clip${n}` });
}

// Every request the user made for this video, so a rewrite never drops or contradicts one.
const addNote = (w, note) => (note ? [...(w.userNotes || []), { at: new Date().toISOString(), stage: w.stage, note }].slice(-30) : w.userNotes);
const USER_ASKS = (job) => `Before changing anything, collect everything the user asked for this video: "idea" and "userNotes" in jobs/${job}/web.json, and the user's words quoted in jobs/${job}/web-log.txt (lines with "The user wants changes", "The user rejected" or "Their words"). The latest note wins on a conflict. The plan must never forbid, soften ("slightly", "gently", "only a few meters") or leave out anything the user asked to see or happen.`;

// Six frames of a clip side by side (left to right in time) for Claude to look at.
function frameStrip(file, out) {
  const dur = Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]).toString().trim()) || 8;
  const ts = [0.04, 0.2, 0.4, 0.6, 0.8, 0.97].map((k) => (dur * k).toFixed(2));
  const args = ['-y', '-v', 'error'];
  for (const t of ts) args.push('-ss', t, '-i', file);
  const scale = ts.map((_, i) => `[${i}:v]scale=300:-2,setsar=1[f${i}]`).join(';');
  args.push('-filter_complex', `${scale};${ts.map((_, i) => `[f${i}]`).join('')}hstack=${ts.length}[v]`, '-map', '[v]', '-frames:v', '1', out);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  execFileSync('ffmpeg', args, { stdio: ['ignore', 'pipe', 'pipe'] });
}

// "Improve": find why clip N is not what the user asked (frames vs every request vs the plan
// and the prompt Flow got), rewrite the plan, and show the reasons. Spends no credits; the user
// then presses "Redo with this fix".
async function creatorImprove(job, w) {
  const { stage, note } = w.improve;
  const n = Number(stage.slice(-1));
  saveWeb(job, { status: 'running', message: `Finding why clip ${n} is not what you asked` });
  const st = readJson(jobPath(job, 'state.json'), {});
  const strip = jobPath(job, 'qa', `improve-clip${n}.png`);
  const out = jobPath(job, 'qa', `improve-clip${n}.json`);
  fs.rmSync(out, { force: true });
  try { frameStrip(st.clips?.[n]?.file, strip); } catch (e) { logLine(job, `frames for Improve failed: ${e.message.split('\n')[0]}`); }
  fs.copyFileSync(jobPath(job, 'prompts.json'), jobPath(job, `prompts-before-improve-clip${n}.json`));
  const r = await claude(job, `The user is not happy with clip ${n} and asks why the video is not doing what they want. ${note ? `Their words now: "${note}".` : 'They gave no extra note.'}
Work like a careful reviewer:
1. ${USER_ASKS(job)}
2. Look at what was made: jobs/${job}/qa/improve-clip${n}.png (6 frames of the clip, left to right in time) and the clip check jobs/${job}/qa/clip${n}.json.
3. Look at what was sent: jobs/${job}/prompts.json and the exact text Flow got (run: node src/creator.mjs prompts ${job}; it prints it).
4. Find each concrete reason the clip differs from the request: plan text that contradicts, forbids or softens what the user asked; a request that is missing or only weakly worded; the wrong start or end framing; fixed rules in the prompt text that pull the other way; or something the video model ignored even though the prompt was clear.
5. Rewrite clip ${n} in prompts.json (and setting or lighting if needed) so every request is explicit and nothing fights it; keep every other rule. Run node src/creator.mjs prompts ${job} until it validates.
6. Write jobs/${job}/qa/improve-clip${n}.json: {"why": ["one short plain sentence per reason"], "changes": ["one short plain sentence per change you made"]}. If part of the cause is in the code (the fixed prompt text in src/creator.mjs), say so in "why" and fix what you can in the plan.
7. If this is a new kind of mistake, add it as a new numbered item to "Lessons from review" in ${CREATOR_AGENT}.
Never run generate, redo or anything that spends credits.`);
  const res = readJson(out, null);
  if (r.code !== 0 || !res || !(await validCreator(job))) {
    fs.copyFileSync(jobPath(job, `prompts-before-improve-clip${n}.json`), jobPath(job, 'prompts.json'));
    saveWeb(job, { improve: null, improved: null });
    logLine(job, `Improve could not rewrite the plan for clip ${n}; the plan is unchanged.`);
    return;
  }
  saveWeb(job, { improve: null, improved: { n, why: res.why || [], changes: res.changes || [], at: new Date().toISOString() } });
  logLine(job, `Improve: ${(res.why || []).length} reasons found, plan rewritten. Press "Redo with this fix" to make clip ${n} again.`);
}

// Re-edit a finished video after its cuts were changed by hand (clips.N.cutOut). Local ffmpeg
// only (no Flow, no credits), so it runs next to the queue; one at a time per job.
const reassembling = new Set();
export const isReassembling = (job) => reassembling.has(job);
export function reassemble(job) {
  if (reassembling.has(job)) throw new Error('already re-editing this video');
  if (busyJob() === job) throw new Error('this video is still being made; try when it is done');
  const w = webState(job) || {};
  reassembling.add(job);
  saveWeb(job, { cutsChanged: false, reassemble: { status: 'running', at: new Date().toISOString() } });
  const args = isCreator(job) ? ['src/creator.mjs', 'assemble', job] : ['src/cli.mjs', 'assemble', job, ...(w.noThumb ? ['--no-thumb'] : ['--thumb', String(w.thumb || 1)])];
  run(job, 'node', args, { side: true, label: 'Re-editing the final video with your cuts' })
    .then((r) => saveWeb(job, { reassemble: { status: r.code === 0 ? 'done' : 'error', at: new Date().toISOString() } }))
    .finally(() => reassembling.delete(job));
}

// The user's note on a finished character video ("move the text up", "cut the first second",
// "change the caption"...). Claude turns it into edit settings in prompts.json (and/or a new
// caption.json); then the video is re-edited locally. No Flow, no credits.
export function reedit(job, note) {
  if (!isCreator(job)) throw new Error('only character videos can be adjusted this way');
  if (reassembling.has(job)) throw new Error('already re-editing this video');
  if (busyJob() === job) throw new Error('this video is still being made; try when it is done');
  note = String(note || '').trim().slice(0, 2000);
  if (!note) throw new Error('say what should change first');
  reassembling.add(job);
  const at = () => new Date().toISOString();
  saveWeb(job, { reassemble: { status: 'running', at: at(), note } });
  logLine(job, `Your note on the final video: "${note}"`);
  const pf = jobPath(job, 'prompts.json');
  const before = fs.existsSync(pf) ? fs.readFileSync(pf, 'utf8') : '';
  claude(job, `The user watched the final video and wants changes: "${note}"
Read jobs/${job}/prompts.json, jobs/${job}/state.json (clips.N.speech.words = word timings per clip, final.keep = kept seconds per clip, final.endAt = when the end text starts) and jobs/${job}/caption.json.
Make the change with these settings only:
- prompts.json "edit" object (create it if missing): "trim": {"N": [start, end]} seconds of clip N to keep; "hookSeconds"; "hookY" (0-1 from the top, default 0.17); "hookScale" (default 1); "noHook"; "endTextAt" (seconds in the final video); "endTextY" (0-1, default 0.30); "endTextScale" (default 1); "noEndText".
- prompts.json "hookText" (1-2 lines, at most 26 characters each, plain letters) and "endText" (1-2 short lines).
- caption.json ("caption", "hashtags": 3-4 specific ones) if the note is about the caption or hashtags.
Never touch clips, dialogue, character or anything else; the clips are already made. If the note asks for something these settings cannot do (new footage, a different voice, music), change nothing and say so in one line.
Run node src/creator.mjs prompts ${job} until it validates. Finish with one line saying what you changed.`, { side: true, model: 'sonnet' })
    .then(async (r) => {
      const changed = fs.existsSync(pf) && fs.readFileSync(pf, 'utf8') !== before;
      if (r.code !== 0) { saveWeb(job, { reassemble: { status: 'error', at: at(), note } }); return; }
      if (!changed) { saveWeb(job, { reassemble: { status: 'done', at: at(), note, captionOnly: true } }); return; }
      const e = await run(job, 'node', ['src/creator.mjs', 'assemble', job], { side: true, label: 'Re-editing the final video with your changes' });
      saveWeb(job, { reassemble: { status: e.code === 0 ? 'done' : 'error', at: at(), note } });
    })
    .finally(() => reassembling.delete(job));
}

// Character setup: profile, strategy and video ideas, written once by Claude (no credits, no
// Chrome), so it runs next to the queue. Status lives in character.json "setup".
const setups = new Set();
export function setupCharacter(id) {
  if (setups.has(id)) return;
  setups.add(id);
  const file = path.join(CHARS, id, 'character.json');
  const patch = (p) => writeJson(file, { ...readJson(file, {}), ...p });
  patch({ setup: { status: 'running', at: new Date().toISOString() } });
  claude(null, `Do step 1 (character setup) of the agent file for character "${id}": read characters/${id}/character.json and look at characters/${id}/photo.*. Fill "profile" in character.json (keep every other field), write characters/${id}/strategy.md and characters/${id}/ideas.json. Only write those files.`,
    { side: true, creator: true, where: `character "${id}" (folder characters/${id})`, logFile: path.join(CHARS, id, 'log.txt') })
    .then((r) => {
      const c = readJson(file, {});
      const ok = r.code === 0 && c.profile?.look && fs.existsSync(path.join(CHARS, id, 'ideas.json'));
      patch({ setup: { status: ok ? 'done' : 'error', at: new Date().toISOString() } });
    })
    .finally(() => setups.delete(id));
}

// New content plan and ideas after the character's info changed. The profile (face, outfit,
// voice) is kept as it is; the old ideas.json and strategy.md are kept as backups.
export function refreshIdeas(id, note = '') {
  if (setups.has(id)) return;
  setups.add(id);
  const dir = path.join(CHARS, id);
  const file = path.join(dir, 'character.json');
  const patch = (p) => writeJson(file, { ...readJson(file, {}), ...p });
  const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
  for (const f of ['ideas.json', 'strategy.md']) if (fs.existsSync(path.join(dir, f))) fs.copyFileSync(path.join(dir, f), path.join(dir, f.replace('.', `-${stamp}.`)));
  const made = fs.existsSync(JOBS) ? fs.readdirSync(JOBS).filter((j) => readJson(jobPath(j, 'state.json'), {})?.kind === 'creator' && readJson(jobPath(j, 'state.json'), {}).character === id) : [];
  const started = Date.now();
  patch({ setup: { status: 'running', at: new Date().toISOString(), ideasOnly: true, ideasNote: note } });
  claude(null, `The user updated the info of character "${id}" (name, niche, audience, persona, notes in characters/${id}/character.json). Redo only the content part of step 1 of the agent file: rewrite characters/${id}/strategy.md and characters/${id}/ideas.json (12 fresh ideas) so they fit the updated info. Do NOT change "profile" or any other field in character.json.
${note ? `The user's topic for these new ideas (follow it; every idea should be about this, still in her voice, niche and safety rules): "${note}"` : ''}
${made.length ? `Videos already made (do not repeat their hook or angle): ${made.map((j) => `jobs/${j}/prompts.json`).join(', ')}. The first idea does not have to be an intro if an intro was already made.` : ''}
Only write those two files.`,
    { side: true, creator: true, where: `character "${id}" (folder characters/${id})`, logFile: path.join(dir, 'log.txt') })
    .then((r) => {
      const ideas = readJson(path.join(dir, 'ideas.json'), {})?.ideas;
      // A failed run (e.g. Claude's usage limit) keeps the old ideas: the character stays usable,
      // the page shows a notice and "Try again" redoes only the ideas, with the same topic.
      const ok = r.code === 0 && ideas?.length && fs.statSync(path.join(dir, 'ideas.json')).mtimeMs > started;
      const why = (String(r.out || '').match(/hit your .*limit[^\n]*/i) || [])[0];
      patch({ setup: ok ? { status: 'done', at: new Date().toISOString() }
        : { status: 'done', at: new Date().toISOString(), ideasError: why ? `Claude ${why.replace(/^You've /i, '')}` : 'the new ideas were not written (see log.txt)', ideasNote: note } });
    })
    .finally(() => setups.delete(id));
}

// A new spoken hook (first line of dialogue) for one idea of a character. Quick Claude run
// (sonnet, no credits); the result is saved into ideas.json and returned.
export async function newHook(id, k, current) {
  const file = path.join(CHARS, id, 'ideas.json');
  const data = readJson(file, null);
  const idea = data?.ideas?.[k];
  if (!idea) throw new Error('idea not found');
  const r = await claude(null, `Write ONE new spoken hook line for idea ${k + 1} of character "${id}": ${JSON.stringify({ title: idea.title, format: idea.format, why: idea.why })}.
Read characters/${id}/character.json (persona, language) and characters/${id}/strategy.md. Follow the hook rules of the agent file: grabs attention in the first second, sounds like her talking to her phone, in the character's language, no numbers or digits (say them in words), no emoji, about 10-18 words.
It must be different from: ${JSON.stringify(current || idea.hook || '')}. Do not write any file. Reply with only the line itself on the last line, no quotes.`,
    { side: true, creator: true, model: 'sonnet', where: `character "${id}" (folder characters/${id})`, logFile: path.join(CHARS, id, 'log.txt') });
  const line = r.out.split(/\r?\n/).map((l) => l.trim().replace(/^["â€œ]|["â€]$/g, '')).filter(Boolean).pop();
  if (r.code !== 0 || !line) throw new Error('could not write a new hook; try again');
  const fresh = readJson(file, data);
  fresh.ideas[k] = { ...fresh.ideas[k], hook: line };
  writeJson(file, fresh);
  return line;
}

// Extra look of a character (characters/<id>/looks/<lookId>.*): Claude describes the face and
// outfit into looks/<lookId>.json; the original photo and profile are never touched.
// Product screenshots (user, 2026-12-01: "i will only send tiktok links"; TikTok blocks automated
// reads, so the user sends screenshots of the product page). Claude reads the name, the options
// (sizes, colours), the price and a short description, and gives the box of the main product
// photo, which is cropped into a clean product image. Returns the same shape as a product link.
export async function readProductShots(dir, files) {
  const rel = (f) => path.relative(ROOT_DIR, f).replace(/\\/g, '/');
  const out = path.join(dir, 'read.json');
  const sizes = files.map((f) => { try { return execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', f]).toString().trim(); } catch { return '?'; } });
  await claude(null, `Read these screenshots of a shop's product page (TikTok Shop): ${files.map((f, i) => `${rel(f)} (${sizes[i].replace(',', 'x')} px)`).join(', ')}.
Write ${rel(out)} as JSON: {"name": "the product title as shown", "shortName": "a short, clear name for an ad: 3 to 6 words, the brand first if shown, the product type, no ellipsis, no sizes or promo words (e.g. Zanzea 2-Piece Top & Wide-Leg Pants Set)", "variations": [{"name": "Size", "values": ["S","M"]}, {"name": "Colour", "values": [...]}], "price": "the price text as shown, or empty", "description": "the key facts shown (material, fit, what is included, and every size chart row with its measurements), plain text, max 1500 characters", "photo": {"shot": 1, "x": 0, "y": 0, "w": 0, "h": 0}}.
"variations": every option group shown (size, colour, variation, style), with each value exactly as written; [] if none is shown. Leave out options shown as unavailable (greyed out, crossed out, "Sold out", "Out of stock", 0 stock): only options a buyer can pick now. "photo": the pixel box of the main product photo in one screenshot (the shot number is 1-based), tight around the photo only, no buttons, prices or text bars; null if there is no clear product photo. Copy text exactly; never guess anything that is not visible. Only write that file.`,
    { side: true, model: 'haiku', where: `product screenshots (folder ${rel(dir)})`, logFile: path.join(ROOT_DIR, 'web', 'shots-log.txt') });
  const d = readJson(out, null);
  if (!d) throw new Error('could not read the screenshots');
  let images = [];
  const b = d.photo, f = b && files[Number(b.shot) - 1];
  if (f && b.w >= 150 && b.h >= 150) {
    const crop = path.join(dir, 'product.jpg');
    try {
      execFileSync('ffmpeg', ['-y', '-v', 'error', '-i', f, '-vf', `crop=${Math.round(b.w)}:${Math.round(b.h)}:${Math.round(b.x)}:${Math.round(b.y)}`, '-q:v', '2', crop]);
      images = [`data:image/jpeg;base64,${fs.readFileSync(crop).toString('base64')}`];
    } catch { /* a bad box: no photo, the user sends one */ }
  }
  const variations = (Array.isArray(d.variations) ? d.variations : []).filter((v) => v?.name && Array.isArray(v.values) && v.values.length)
    .map((v) => ({ name: String(v.name).slice(0, 40), values: v.values.map((x) => String(x).slice(0, 40)).slice(0, 25) }));
  const noDots = (x) => String(x || '').replace(/\s*(\.\.\.|…)\s*$/, '');
  return { name: noDots(d.name).slice(0, 200), shortName: noDots(d.shortName).slice(0, 60),description: [String(d.description || ''), d.price ? `Price shown: ${d.price}` : ''].filter(Boolean).join('\n').slice(0, 3000), variations, images, price: d.price || '' };
}

// The colour name printed on shop photos (user, 2026-12-01: "can't the app see the color on the
// bottom center of the photo?"): one cheap vision call reads the label of each photo and matches
// it to the page's colours. Returns one name (or null) per file.
export async function readColourLabels(dir, files, values = []) {
  const rel = (f) => path.relative(ROOT_DIR, f).replace(/\\/g, '/');
  const out = path.join(dir, 'labels.json');
  const sizes = files.map((f) => { try { return execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', f]).toString().trim().replace(',', 'x'); } catch { return '?'; } });
  await claude(null, `Look at these product photos (often phone screenshots of a shop page): ${files.map((f, i) => `${i + 1}. ${rel(f)} (${sizes[i]} px)`).join(', ')}.
Each may show the colour or variation name as text on it, usually at the bottom center.${values.length ? ` The shop's colour names are: ${JSON.stringify(values)}.` : ''}
Write ${rel(out)} as JSON: {"photos": [{"label": "...", "box": {"x": 0, "y": 0, "w": 0, "h": 0}}, ...]}, one entry per photo in order.
"label": the colour name written on that photo${values.length ? ' (the exact shop name it matches, else the text as written)' : ' (exactly as written)'}, or null when none is written. Never guess from the look of the product.
"box": the pixel box of the product photo itself, tight around it: without the phone status bar, black bars, buttons, page counters or the colour-name text; null when the whole image is already the photo. Only write that file.`,
    { side: true, model: 'haiku', where: `colour photos (folder ${rel(dir)})`, logFile: path.join(ROOT_DIR, 'web', 'shots-log.txt') });
  const d = readJson(out, null);
  return files.map((f, i) => {
    const p = d?.photos?.[i] || {};
    const label = p.label ? String(p.label).trim().slice(0, 40) : null;
    let image = null;
    const b = p.box;
    if (b && b.w >= 150 && b.h >= 150) {
      const crop = path.join(dir, `crop${i + 1}.jpg`);
      try { execFileSync('ffmpeg', ['-y', '-v', 'error', '-i', f, '-vf', `crop=${Math.round(b.w)}:${Math.round(b.h)}:${Math.round(b.x)}:${Math.round(b.y)}`, '-q:v', '2', crop]); image = `data:image/jpeg;base64,${fs.readFileSync(crop).toString('base64')}`; } catch { /* keep the original */ }
    }
    return { label, image };
  });
}
const describing = new Set();
export function describeLook(id, lookId) {
  const key = `${id}/${lookId}`;
  if (describing.has(key)) return;
  describing.add(key);
  const file = path.join(CHARS, id, 'character.json');
  const patchLook = (p) => {
    const c = readJson(file, {});
    c.looks = (c.looks || []).map((l) => (l.id === lookId ? { ...l, ...p } : l));
    writeJson(file, c);
  };
  patchLook({ status: 'running' });
  const out = path.join(CHARS, id, 'looks', `${lookId}.json`);
  claude(null, `A new look was added for character "${id}". Look at the photo characters/${id}/looks/${lookId}.* (read characters/${id}/character.json for context; its "profile" is the original look and stays as it is).
Write characters/${id}/looks/${lookId}.json as {"look": "...", "outfit": "..."} following the "look" and "outfit" rules of step 1 in the agent file, describing the person in THIS photo. Only write that file.`,
    { side: true, creator: true, where: `character "${id}" (folder characters/${id})`, logFile: path.join(CHARS, id, 'log.txt') })
    .then(() => {
      const d = readJson(out, null);
      patchLook(d?.look ? { status: 'done', profile: { look: lockBuild(String(d.look), buildOf(ROOT_DIR, id)), outfit: String(d.outfit || '') } } : { status: 'error' });
    })
    .finally(() => describing.delete(key));
}

// On server start: anything that was running is resumed; waiting ads stay waiting.
export function resumeAll() {
  if (!fs.existsSync(JOBS)) return;
  for (const job of fs.readdirSync(JOBS)) {
    const w = webState(job);
    // A filled form waiting for the user's click holds the queue; an automatic one never does (2026-12-03).
    if (w?.tiktok?.status === 'filled' && !w.tiktok.submit) hold = job;
    // A TikTok form that was waiting in line (or being filled) when the server stopped: again in line.
    for (const [pf, v] of Object.entries(w?.social || {})) if (['queued', 'posting'].includes(v?.status) && !(pf === 'instagram' && v.status === 'posting')) tasks.push({ job, opts: { date: v.date, time: v.time }, platform: pf });
    // A form that the cut-off run already scheduled (state.json says so for the same time) is not filled
    // again (user, 2026-12-05: "duplicate daily video scheduled in tiktok").
    const stT = w?.tiktok?.status === 'filling' ? readJson(jobPath(job, 'state.json'), {}).tiktok : null;
    const already = !!(stT?.scheduled && stT.date === w.tiktok.date && stT.time === w.tiktok.time);
    if (already) saveWeb(job, { tiktok: { ...w.tiktok, status: 'scheduled' } });
    if (!already && ['queued', 'filling'].includes(w?.tiktok?.status) && w.tiktok.date && w.tiktok.time) tasks.push({ job, opts: { date: w.tiktok.date, time: w.tiktok.time, ...(w.tiktok.submit ? { submit: true } : {}), ...(w.tiktok.draft ? { draft: true } : {}) } });
    if (w && ['running', 'queued'].includes(w.status)) { logLine(job, 'Server restarted: resuming'); enqueue(job); }
    // A photo post (out of video credits) cut off by the restart is made again (its queue lived in memory).
    if (w?.status === 'photos' && ['writing', 'making'].includes(w.photoFallback?.state)) { logLine(job, 'Server restarted: making the photo post again'); photoFallback(job, { again: true }); }
  }
  // A character setup cut off by a restart runs again.
  if (fs.existsSync(CHARS)) for (const id of fs.readdirSync(CHARS)) {
    const c = readJson(path.join(CHARS, id, 'character.json'), {});
    if (c?.setup?.status === 'running') c.setup.ideasOnly ? refreshIdeas(id, c.setup.ideasNote || '') : setupCharacter(id);
    for (const l of c?.looks || []) if (l.status === 'running') describeLook(id, l.id);
  }
  resumePets();
  resumeDailyPhotos(); // 2026-12-05, user: "why no images were made?" (lost photo sets after a restart)
}

// ---------- images per idea ----------
// Still images of a character for one idea, made in Google Flow (Image mode, 0 credits) with the
// character's photo as the reference. Claude writes the image prompts from the idea, the profile
// and the user's note; src/char_images.mjs makes them. Kept in characters/<id>/images/<slug>/.
// One image run at a time, and never while a video job is using the browser.
export const ideaSlug = (title) => String(title || 'idea').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48) || 'idea';
const imgQueue = [];
let imgBusy = false;
export function ideaImages(id, k, { note = '', look = null, photo, count = 2, outfit = '' } = {}) {
  const data = readJson(path.join(CHARS, id, 'ideas.json'), null);
  const idea = data?.ideas?.[k];
  if (!idea) throw new Error('idea not found');
  if (!photo) throw new Error('character photo not found');
  const slug = ideaSlug(idea.title);
  const dir = path.join(CHARS, id, 'images', slug);
  fs.mkdirSync(dir, { recursive: true });
  const stFile = path.join(dir, 'status.json');
  const cur = readJson(stFile, {});
  if (['queued', 'writing', 'making'].includes(cur.state)) throw new Error('images for this idea are already being made');
  note = String(note || '').trim().slice(0, 2000);
  const set = (p) => writeJson(stFile, { ...readJson(stFile, {}), ...p, at: new Date().toISOString() });
  set({ state: 'queued', note, title: idea.title, error: '' });
  imgQueue.push({ id, k, idea, slug, dir, note, look, photo, outfit: String(outfit || '').trim().slice(0, 300), count: Math.max(1, Math.min(4, Number(count) || 2)), set });
  pumpImages();
  return slug;
}
// Instagram photo shoot (characters/<id>/images/instagram/): the prompts come ready from
// src/shoot.mjs (no AI call), then the same Flow image run makes them.
export const SHOOT_SLUG = 'instagram';
export function photoShoot(id, { prompts, look = null, photo, outfit = '', outfits = [], aspect = '9:16', picks = {} } = {}) {
  if (!photo) throw new Error('character photo not found');
  if (!prompts?.length) throw new Error('no photos to make');
  const dir = path.join(CHARS, id, 'images', SHOOT_SLUG);
  fs.mkdirSync(dir, { recursive: true });
  const stFile = path.join(dir, 'status.json');
  if (['queued', 'writing', 'making'].includes(readJson(stFile, {}).state)) throw new Error('Instagram photos are already being made');
  const set = (p) => writeJson(stFile, { ...readJson(stFile, {}), ...p, at: new Date().toISOString() });
  set({ state: 'queued', note: '', title: 'Instagram photos', picks, error: '' });
  imgQueue.push({ id, slug: SHOOT_SLUG, idea: { title: 'Instagram photos' }, dir, look, photo, prompts, aspect, outfit: String(outfit || '').trim().slice(0, 300), outfits: outfits.map((o) => String(o || '').trim().slice(0, 400)).filter(Boolean), count: prompts.length, set });
  pumpImages();
  return SHOOT_SLUG;
}
// Sandwich photo set (user, 2026-12-01): instead of a content video, 5 photos of her doing the
// laundry outside her cabin: the same place, laundry and clothes in all 5, only the camera angle
// changes. Each sandwich gets an outfit not used in earlier sets (characters/<id>/sandwich-outfits.json).
// Images cost 0 credits. Kept in characters/<id>/images/sandwich-<swId>/.
const SET_OUTFITS = [
  'loose plain heather-grey t-shirt, loose straight-leg black cotton pants',
  'loose plain soft-pink t-shirt, loose light-blue straight-leg jeans',
  'loose plain white t-shirt, loose olive-green cotton pants',
  'loose plain pale-yellow t-shirt, loose dark-grey cotton jogger pants',
  'loose plain navy-blue t-shirt, loose beige linen pants',
  'loose plain mint-green t-shirt, loose dark-blue straight-leg jeans',
  'loose plain lavender t-shirt, loose white cotton pants',
  'loose plain light-blue t-shirt, loose khaki cotton pants',
  'loose plain cream t-shirt, loose brown cotton pants',
  'loose plain dusty-rose t-shirt, loose charcoal cotton pants',
  'loose plain sage-green t-shirt, loose light-grey cotton pants',
  'loose plain mustard t-shirt, loose black straight-leg jeans',
];
// Daily and dance VIDEOS (user, 2026-12-05: "her dress is always the same, make it different on each
// generation, retain the dress code"): one outfit per video from SET_OUTFITS plus these modest extras,
// never one of her last 8 (same history file as the photos). createVideo still runs looseOutfit on it.
const VIDEO_OUTFITS = [
  ...SET_OUTFITS,
  'loose long-sleeve white linen blouse with a crew neck, loose ankle-length sage-green skirt',
  'loose light-blue floral midi dress below the knee, short sleeves, crew neck',
  'loose oversized lavender hoodie, loose black jogger pants',
  'loose plain black t-shirt, loose wide-leg cream pants',
  'loose red-and-white checkered button-up shirt over a plain white t-shirt, loose blue jeans',
  'loose pale-yellow short-sleeve dress below the knee with a crew neck',
  'loose navy-and-white striped t-shirt, loose white wide-leg pants',
  'loose oversized plain maroon sports t-shirt, loose grey track pants',
  'loose terracotta short-sleeve blouse with a round neck, loose ankle-length black skirt',
  'loose plain cream knit sweater, loose light-blue straight-leg jeans',
  'loose denim button-up shirt over a plain white t-shirt, loose beige pants',
  'loose plain coral t-shirt, loose white cotton jogger pants',
];
const HAIRSTYLES = [
  'a high ponytail with a few loose face-framing strands',
  'a low ponytail tied with a plain scrunchie',
  'a messy bun on top of her head',
  'half-up half-down with a small clip',
  'two simple loose braids',
  'hair down in soft natural waves',
  'hair down, sleek and straight, tucked behind one ear',
  'a twisted low bun held with a claw clip',
  'one loose side braid over her shoulder',
  'hair down with a plain headband',
  'two low pigtails',
  'a sleek low bun with a middle part',
];
// A hairstyle not used in her last 6 videos (characters/<id>/hair-used.json).
export function pickHair(id) {
  const hist = path.join(CHARS, id, 'hair-used.json');
  const used = readJson(hist, { used: [] }).used;
  const recent = new Set(used.slice(-6));
  const free = HAIRSTYLES.filter((h) => !recent.has(h));
  const pool = free.length ? free : HAIRSTYLES;
  const hair = pool[Math.floor(Math.random() * pool.length)];
  writeJson(hist, { used: [...used, hair].slice(-50) });
  return hair;
}
export function pickOutfit(id, meta = {}) {
  const hist = path.join(CHARS, id, 'sandwich-outfits.json');
  const used = readJson(hist, { used: [] }).used;
  const recent = new Set(used.slice(-8).map((u) => u.outfit));
  // Dance videos: no skirt or dress (user, 2026-12-05: a spin could lift it and break TikTok's rules).
  // Exercise videos too (2026-12-05, user: "add a command for exercise video").
  // Nature escape videos too (2026-12-06, user: "add a command - creating videos about nature escape...").
  const base = meta.dance || meta.exercise || meta.nature ? VIDEO_OUTFITS.filter((o) => !/skirt|dress|sundress|frock/i.test(o)) : VIDEO_OUTFITS;
  const free = base.filter((o) => !recent.has(o));
  const pool = free.length ? free : base;
  const outfit = pool[Math.floor(Math.random() * pool.length)];
  writeJson(hist, { used: [...used, { outfit, ...meta, at: new Date().toISOString() }].slice(-200) });
  return outfit;
}
// A different province activity for each sandwich (user, 2026-12-01: "photos must be a different
// work/chore each sandwich"). The 5 photos of one set: the same activity, outfit and place, seen
// from 5 directions so the background changes. Activities rotate: unused ones first.
const SET_ACTIVITIES = [
  { name: 'laundry', place: 'the grassy yard of her small wooden cabin in the mountains, a clothesline with white towels, a woven laundry basket', shots: ['facing the mountain ridges: she drapes a white towel over the line', 'facing tall mango and bamboo trees: she smooths the towel flat', 'facing the cabin porch: she hangs a t-shirt', 'facing the garden fence: she bends to the basket', 'low angle to the sky: one hand on the line, a soft smile into the lens'] },
  { name: 'farming', place: 'a green vegetable plot on a mountain slope, rows of leafy vegetables, a bamboo fence, a woven basket and a small hoe', shots: ['facing the mountain ridges: she loosens the soil with a small hoe', 'facing the bamboo fence: she pulls a bunch of green onions', 'close from the side: her hands put vegetables in the basket', 'wide from the path: she carries the basket between the rows', 'facing the sky: she wipes her forehead and smiles into the lens'] },
  { name: 'cooking', place: 'her open cabin kitchen with a wood-fired stove, a clay pot, fresh vegetables on a wooden table, a window to the green hills', shots: ['facing the window and hills: she slices vegetables on a board', 'facing the wood stove: she stirs the clay pot with a wooden ladle', 'close from the side: steam rising as she tastes from the ladle', 'wide from the doorway: the whole kitchen, she sets bowls on the table', 'facing the camera: she holds up a bowl of soup and smiles'] },
  { name: 'fishing', place: 'a calm river with smooth rocks and bamboo along the bank, green mountains behind, a simple bamboo fishing rod and a small bucket', shots: ['facing the river and mountains: she casts the bamboo rod', 'facing the bamboo bank: she sits on a rock, rod in hand, waiting', 'close from the side: she pulls up a small fish, surprised and happy', 'wide from downstream: she stands in the shallow water', 'facing the camera: she shows the bucket and laughs'] },
  { name: 'morning run', place: 'a dirt road through rice terraces in the mountains, early morning mist, a wooden fence along the road', shots: ['facing the rice terraces: she jogs along the dirt road', 'facing the misty mountains: she stretches her legs at the fence', 'from behind: she runs toward the sunrise', 'wide side view: the road curving through the terraces as she runs', 'close front: catching her breath, a happy smile'] },
  { name: 'reading', place: 'the wooden porch of her cabin with a bamboo bench, a cup of coffee, potted plants and a view of the mountains', shots: ['facing the mountain view: she reads a book on the bamboo bench', 'facing the potted plants: she sips coffee, the book on her lap', 'over her shoulder: the open book and the hills beyond', 'wide from the yard: the whole porch, she leans back reading', 'close front: she looks up from the book and smiles'] },
  { name: 'surfing', place: 'the beach at the foot of her mountain: soft waves, a wooden surfboard, palm trees and green hills behind', shots: ['facing the sea: she carries the surfboard to the water', 'facing the palm trees: she waxes the board on the sand', 'from the water: she paddles out on the board', 'wide from the shore: she rides a small wave', 'close front: she sits on the board on the sand, smiling'] },
  { name: 'walking and sightseeing', place: 'a mountain trail with a viewpoint, a small bamboo bridge, wild flowers and a wide view of the valley', shots: ['facing the valley view: she stands at the viewpoint looking out', 'facing the bamboo bridge: she walks across it', 'from behind: she points at the mountains', 'wide from below: the trail winding up as she walks', 'close front: she takes a selfie-style smile with the valley behind'] },
  { name: 'phone call', place: 'the edge of her yard under a big mango tree, a wooden fence, chickens nearby and the mountains behind', shots: ['facing the mountains: she talks on the phone, laughing', 'facing the mango tree: she leans on the fence, phone at her ear', 'side view: she paces slowly as she talks', 'wide: the whole yard, chickens around her feet', 'close front: phone lowered, she smiles into the lens'] },
  { name: 'feeding the chickens', place: 'a small chicken yard with a bamboo coop, grass and dirt, a tin of grain, the cabin and hills behind', shots: ['facing the hills: she scatters grain from the tin', 'facing the bamboo coop: she crouches as chickens gather', 'close from the side: a hen eating from her hand', 'wide: the coop, the cabin and her among the chickens', 'close front: she laughs as a chick runs past'] },
  { name: 'watering the garden', place: 'her flower and herb garden beside the cabin, a metal watering can, clay pots and the green hills behind', shots: ['facing the hills: she waters a row of herbs', 'facing the cabin wall: she waters the clay pots', 'close from the side: water pouring on the leaves', 'wide: the whole garden, she walks with the can', 'close front: she smells a flower and smiles'] },
  { name: 'exercise', place: 'a flat grassy hilltop with a wooden bench, a mat and a jump rope, the mountains all around', shots: ['facing the mountains: she does a stretch on the mat', 'facing the bench: she does step-ups on it', 'side view: she skips the jump rope', 'wide: the whole hilltop, she rests on the bench', 'close front: she drinks from a water bottle and smiles'] },
];
export function sandwichPhotos(id, { swId, look = null, photo, outfit = '', activity = '', faceRef = null } = {}) {
  if (!photo) throw new Error('character photo not found');
  const hist = path.join(CHARS, id, 'sandwich-outfits.json');
  const used = readJson(hist, { used: [] }).used;
  const prev = used.find((u) => u.sandwich === swId); // a redo keeps its outfit, gets a new activity unless given
  if (!outfit) {
    if (prev?.outfit) outfit = prev.outfit;
    else { const free = SET_OUTFITS.filter((o) => !used.some((u) => u.outfit === o)); const pool = free.length ? free : SET_OUTFITS; outfit = pool[Math.floor(Math.random() * pool.length)]; }
  }
  let act = SET_ACTIVITIES.find((a) => a.name === activity);
  if (!act) { const free = SET_ACTIVITIES.filter((a) => !used.some((u) => u.activity === a.name)); const pool = free.length ? free : SET_ACTIVITIES; act = pool[Math.floor(Math.random() * pool.length)]; }
  writeJson(hist, { used: [...used.filter((u) => u.sandwich !== swId), { outfit, activity: act.name, sandwich: swId, at: new Date().toISOString() }] });
  const slug = `sandwich-${String(swId || Date.now().toString(36)).replace(/[^a-z0-9-]/gi, '')}`;
  const dir = path.join(CHARS, id, 'images', slug);
  fs.mkdirSync(dir, { recursive: true });
  const stFile = path.join(dir, 'status.json');
  if (['queued', 'writing', 'making'].includes(readJson(stFile, {}).state)) throw new Error('these photos are already being made');
  const set = (p) => writeJson(stFile, { ...readJson(stFile, {}), ...p, at: new Date().toISOString() });
  set({ state: 'queued', title: 'Sandwich photos', outfit, activity: act.name, sandwich: swId, error: '', tiktok: null });
  // Her face from a frame of this sandwich's product ad (else the newest product ad of hers).
  if (faceRef !== 'none' && (!faceRef || !fs.existsSync(faceRef))) {
    const qaOf = (j) => { const d = path.join(ROOT, 'jobs', j, 'qa'); return fs.existsSync(d) ? fs.readdirSync(d).filter((f) => /-qa1.png$/.test(f)).map((f) => path.join(d, f)) : []; };
    const jobs = fs.readdirSync(path.join(ROOT, 'jobs')).filter((j) => readJson(path.join(ROOT, 'jobs', j, 'web.json'), {})?.sandwich?.id === swId);
    faceRef = jobs.flatMap(qaOf).sort((x, y) => fs.statSync(y).mtimeMs - fs.statSync(x).mtimeMs)[0] || null;
  }
  // Adult, like in her product ads (user, 2026-12-01: "the character became like a teenager").
  // Height and body from her look photo; the ad frame only ages the face a little (user, 2026-12-01: "I did not say to change her height").
  const h = readJson(path.join(CHARS, id, 'character.json'), {}).height;
  const who = `She is the woman in the first reference image, with the same face, features and hair, looking like a young adult woman of 19 to 20 years old, a little older than in that photo${h ? `; height ${h}` : ''}: the same petite body, proportions and slim build, never taller or longer-legged. No earrings, necklace or bracelets.`;
  const prompts = act.shots.map((sh, k) => `Sunny day at ${act.place}. Photo ${k + 1} of 5, its own pose and camera position: camera ${sh}. ${who}`);
  // The ad frame IS the character reference when there is one: she looks exactly as in her product ads.
  imgQueue.push({ id, slug, idea: { title: 'Sandwich photos' }, dir, look, photo, prompts, aspect: '9:16', outfit, chain: true, refs: faceRef && fs.existsSync(faceRef) ? [faceRef] : [], count: prompts.length, set });
  pumpImages();
  return { slug, outfit, activity: act.name };
}
// Daily-life photo post (user, 2026-12-04): 3 photos of one activity from 3 camera angles, her
// look photo plus a frame of her newest product ad as references (same adult face), a loose outfit
// not used recently. Kept in characters/<id>/images/daily-<date>-<period>/. Images cost 0 credits.
export function dailyPhotos(id, { slug, photo, look = null, prompts, title = 'Daily photos', meta = {} }) {
  if (!photo) throw new Error('character photo not found');
  const dir = path.join(CHARS, id, 'images', slug);
  fs.mkdirSync(dir, { recursive: true });
  const stFile = path.join(dir, 'status.json');
  if (['queued', 'writing', 'making'].includes(readJson(stFile, {}).state)) throw new Error('these photos are already being made');
  const hist = path.join(CHARS, id, 'sandwich-outfits.json');
  const used = readJson(hist, { used: [] }).used;
  const recent = new Set(used.slice(-6).map((u) => u.outfit));
  const free = SET_OUTFITS.filter((o) => !recent.has(o));
  const outfit = (free.length ? free : SET_OUTFITS)[Math.floor(Math.random() * (free.length || SET_OUTFITS.length))];
  writeJson(hist, { used: [...used, { outfit, activity: meta.activity || '', daily: slug, at: new Date().toISOString() }] });
  const set = (p) => writeJson(stFile, { ...readJson(stFile, {}), ...p, at: new Date().toISOString() });
  set({ state: 'queued', title, outfit, ...meta, error: '', tiktok: null });
  const qa = fs.readdirSync(path.join(ROOT, 'jobs')).flatMap((j) => { const d = path.join(ROOT, 'jobs', j, 'qa'); return fs.existsSync(d) ? fs.readdirSync(d).filter((f) => /-qa1\.png$/.test(f)).map((f) => path.join(d, f)) : []; })
    .sort((x, y) => fs.statSync(y).mtimeMs - fs.statSync(x).mtimeMs)[0] || null;
  imgQueue.push({ id, slug, idea: { title }, dir, look, photo, prompts, aspect: '9:16', outfit, chain: true, refs: qa ? [qa] : [], count: prompts.length, set });
  // 2026-12-05 (user: "why no images were made?"): the queue lives only in memory, so the prompts are
  // also saved now; a restart before the set starts can then put it back in line (resumeDailyPhotos).
  writeJson(path.join(dir, 'request.json'), { photo, aspect: '9:16', model: 'Nano Banana Pro', look: look || 'original', outfit, prompts, chain: true, ...(qa ? { refs: [qa] } : {}) });
  pumpImages();
  return { slug, outfit };
}
// Outfit-change video (user, 2026-12-07: "they are changing outfits in one frame ... the outfits will be
// based on my past videos"): one still per outfit, same room, spot and framing (chainMode "place"), each
// with a frame of her past ad in that outfit as its own reference. 0 credits. The server turns each
// still into a short clip and joins them (web/server.mjs outfitTick).
export function outfitImages(id, { slug, photo, look = null, prompts, outfits, refsPer, title = 'Outfit change' }) {
  if (!photo) throw new Error('character photo not found');
  const dir = path.join(CHARS, id, 'images', slug);
  fs.mkdirSync(dir, { recursive: true });
  const stFile = path.join(dir, 'status.json');
  const set = (p) => writeJson(stFile, { ...readJson(stFile, {}), ...p, at: new Date().toISOString() });
  set({ state: 'queued', title, outfitSet: true, error: '' });
  imgQueue.push({ id, slug, idea: { title }, dir, look, photo, prompts, aspect: '9:16', outfits, refsPer, chain: true, chainMode: 'place', count: prompts.length, set });
  pumpImages();
  return slug;
}
// 2026-12-05 (user: "why no images were made?"): daily photo sets still "queued" / "making" when the
// studio restarted were lost from the in-memory queue and stayed queued forever (12/06-12/11 sets).
// On start they go back in line; a set saved before this fix gets its prompts rebuilt from its activity.
function resumeDailyPhotos() {
  if (!fs.existsSync(CHARS)) return;
  for (const id of fs.readdirSync(CHARS)) {
    const imgs = path.join(CHARS, id, 'images');
    if (!fs.existsSync(imgs)) continue;
    for (const slug of fs.readdirSync(imgs).filter((s) => /^daily-\d{4}-\d\d-\d\d-(morning|afternoon|evening)$/.test(s)).sort()) {
      const dir = path.join(imgs, slug), stFile = path.join(dir, 'status.json');
      const st = readJson(stFile, {});
      if (!st.daily || !['queued', 'writing', 'making'].includes(st.state) || imgQueue.some((t) => t.id === id && t.slug === slug)) continue;
      const set = (p) => writeJson(stFile, { ...readJson(stFile, {}), ...p, at: new Date().toISOString() });
      let req = readJson(path.join(dir, 'request.json'), null);
      if (!req?.prompts?.length) {
        const period = slug.split('-').pop();
        const act = Object.values(DAILY_ACTIVITIES).flat().find((a) => a.name === st.activity);
        const c = readJson(path.join(CHARS, id, 'character.json'), {});
        const lookId = c.forceLook || c.activeLook || 'original';
        const pick = (d, re) => { try { const f = fs.readdirSync(d).find((n) => re.test(n)); return f ? path.join(d, f) : null; } catch { return null; } };
        const photo = lookId === 'original' ? pick(path.join(CHARS, id), /^photo\./) : pick(path.join(CHARS, id, 'looks'), new RegExp(`^${lookId}\\.(png|jpe?g|webp)$`));
        if (!act || !photo) { set({ state: 'error', error: 'stopped by a studio restart; make this post again' }); continue; }
        const hair = pickHair(id);
        req = { photo, look: lookId, outfit: st.outfit, prompts: dailyPhotoPrompts({ period, act }, whoLine(id)).map((p) => `${p} Her hairstyle in this set: ${hair} (same hair colour and length as her photo).`), refs: [] };
        // Same adult-face reference as dailyPhotos: a frame of her newest product ad.
        const qa = fs.readdirSync(path.join(ROOT, 'jobs')).flatMap((j) => { const d = path.join(ROOT, 'jobs', j, 'qa'); return fs.existsSync(d) ? fs.readdirSync(d).filter((f) => /-qa1\.png$/.test(f)).map((f) => path.join(d, f)) : []; })
          .sort((x, y) => fs.statSync(y).mtimeMs - fs.statSync(x).mtimeMs)[0];
        if (qa) req.refs.push(qa);
      }
      set({ state: 'queued', waiting: 'put back in line after a studio restart' });
      imgQueue.push({ id, slug, idea: { title: st.title || 'Daily photos' }, dir, look: req.look, photo: req.photo, prompts: req.prompts, aspect: '9:16', outfit: req.outfit || st.outfit, chain: true, refs: (req.refs || []).filter((f) => fs.existsSync(f)), count: req.prompts.length, set });
    }
  }
  pumpImages();
}
// The adult-woman line used in every photo prompt (same as the sandwich sets).
export function whoLine(id) {
  const h = readJson(path.join(CHARS, id, 'character.json'), {}).height;
  return `She is the woman in the first reference image, with the same face, features and hair, looking like a young adult woman in her early twenties${h ? `; height ${h}` : ''}: the same petite body, proportions and slim build, never taller or longer-legged. No earrings, necklace or bracelets.`;
}
async function pumpImages() {
  if (imgBusy) return;
  const t = imgQueue.shift();
  if (!t) return;
  imgBusy = true;
  const logFile = path.join(CHARS, t.id, 'log.txt');
  try {
    const reqFile = path.join(t.dir, 'request.json');
    if (t.prompts) writeJson(reqFile, { photo: t.photo, aspect: t.aspect || '9:16', model: 'Nano Banana Pro', look: t.look || 'original', ...(t.outfit ? { outfit: t.outfit } : {}), ...(t.outfits?.length ? { outfits: t.outfits } : {}), prompts: t.prompts, ...(t.chain ? { chain: true } : {}), ...(t.chainMode ? { chainMode: t.chainMode } : {}), ...(t.refsPer?.length ? { refsPer: t.refsPer } : {}), ...(t.refs?.length ? { refs: t.refs } : {}), ...(t.charLine ? { charLine: t.charLine } : {}) });
    else {
    t.set({ state: 'writing' });
    const prev = readJson(path.join(t.dir, 'images.json'), { items: [] }).items.slice(-4).map((x) => x.prompt);
    fs.rmSync(reqFile, { force: true });
    const r = await claude(null, `Write ${t.count} image prompts for Google Flow (Nano Banana Pro, vertical 9:16) of character "${t.id}" for this video idea: ${JSON.stringify({ title: t.idea.title, format: t.idea.format, hook: t.idea.hook, why: t.idea.why })}.
${t.note ? `The user's instructions for these images (these win): "${t.note}"` : 'The user gave no extra instructions.'}
Read characters/${t.id}/character.json and characters/${t.id}/strategy.md for who she is and what fits her content.
Each prompt is ONLY a short, simple scene in 1-2 plain sentences (about 15-35 words): where she is, what she is doing and her expression, e.g. "She sits on a wooden cabin balcony in the mountains in the morning, sipping coffee and smiling." Each prompt a different moment or angle. The code adds the reference photo of her look and her outfit, so never describe her face, hair, body or clothes, and never add other clothes or accessories unless the user asks.
${prev.length ? `Make them different from these earlier prompts for this idea: ${JSON.stringify(prev)}` : ''}
Write only the file ${reqFile.split(path.sep).join('/')} as JSON: {"prompts": ["...", "..."]}. No other file.`,
      { side: true, creator: true, model: 'sonnet', where: `character "${t.id}" (folder characters/${t.id})`, logFile });
    const req = readJson(reqFile, null);
    if (r.code !== 0 || !req?.prompts?.length) throw new Error('could not write the image prompts');
    writeJson(reqFile, { photo: t.photo, aspect: '9:16', model: 'Nano Banana Pro', look: t.look || 'original', note: t.note, ...(t.outfit ? { outfit: t.outfit } : {}), prompts: req.prompts.slice(0, t.count) });
    }
    while (busyJob() || hold) { t.set({ state: 'queued', waiting: 'a video is using Google Flow; images start when it is done' }); await new Promise((ok) => setTimeout(ok, 10000)); }
    t.set({ state: 'making', waiting: '' });
    exclusive = `images:${t.id}`; // keep video jobs off the browser meanwhile
    const g = await run(null, 'node', ['src/char_images.mjs', t.id, t.slug], { side: true, logFile, label: `images for "${t.idea.title}"` });
    if (exclusive === `images:${t.id}`) { exclusive = null; pump(); }
    if (g.code !== 0) throw new Error((g.out.match(/ERROR: (.*)/) || [])[1] || 'Flow could not make the images (see the character log)');
    t.set({ state: 'done', error: '' });
    if (t.after) await t.after(); // product photo post: CTA on the last photo, then the bot asks to approve
  } catch (e) {
    if (exclusive === `images:${t.id}`) { exclusive = null; pump(); }
    t.set({ state: 'error', error: e.message });
    t.fail?.(e);
  } finally {
    imgBusy = false;
    pumpImages();
    pump();
  }
}

// Ten scene ideas for the images of one idea (characters/<id>/images/<slug>/scenes.json). The
// user picks one to fill the image note box. Claude only, no Flow, no credits.
const sceneRuns = new Set();
export const scenesBusy = (id, slug) => sceneRuns.has(`${id}/${slug}`);
export function ideaScenes(id, k) {
  const idea = readJson(path.join(CHARS, id, 'ideas.json'), null)?.ideas?.[k];
  if (!idea) throw new Error('idea not found');
  const slug = ideaSlug(idea.title), key = `${id}/${slug}`;
  if (sceneRuns.has(key)) return slug;
  const dir = path.join(CHARS, id, 'images', slug);
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'scenes.json');
  const old = readJson(file, { scenes: [] }).scenes || [];
  sceneRuns.add(key);
  const tmp = path.join(dir, 'scenes-new.json');
  fs.rmSync(tmp, { force: true });
  claude(null, `List the top 10 image scenes for character "${id}" for this video idea: ${JSON.stringify({ title: idea.title, format: idea.format, hook: idea.hook, why: idea.why })}.
Read characters/${id}/character.json (niche, audience, persona) and characters/${id}/strategy.md for what fits her content. Ten different settings or moments that would make strong, scroll-stopping photos for this idea, best first, realistic and modest, no other people, no brands or real place names.
Each item: "title" (2-5 words, e.g. "Balcony coffee at sunrise") and "scene" (one short plain sentence, 15-30 words: where she is, what she is doing, her expression; never describe her face, hair, body or clothes).
${old.length ? `Make them different from: ${JSON.stringify(old.map((s) => s.title))}` : ''}
Write only the file ${tmp.split(path.sep).join('/')} as JSON: {"scenes": [{"title": "...", "scene": "..."}]}. No other file.`,
    { side: true, creator: true, model: 'sonnet', where: `character "${id}" (folder characters/${id})`, logFile: path.join(CHARS, id, 'log.txt') })
    .then(() => {
      const s = readJson(tmp, null)?.scenes;
      if (Array.isArray(s) && s.length) writeJson(file, { scenes: s.slice(0, 10).map((x) => ({ title: String(x.title || '').slice(0, 60), scene: String(x.scene || '').slice(0, 400) })), at: new Date().toISOString() });
      fs.rmSync(tmp, { force: true });
    })
    .finally(() => sceneRuns.delete(key));
  return slug;
}

// ---------- pets ----------
// Pet characters (a purebred domestic animal) live in pets/<id>/: pet.json, photo.* and
// options/ (photos made in Flow's Image mode, 0 credits). A pet can be added to a character
// video: its photo is attached in Flow as one more ingredient and its look text goes in the prompt.
export const PETS = path.join(ROOT, 'pets');
const petQueue = [];
let petBusy = false;
const petPatch = (id, p) => { const f = path.join(PETS, id, 'pet.json'); writeJson(f, { ...readJson(f, {}), ...p }); };
export function petPhotos(id, count = 2) {
  const p = readJson(path.join(PETS, id, 'pet.json'), null);
  if (!p) throw new Error('pet not found');
  if (petQueue.some((t) => t.id === id) || p.photos?.state === 'making') throw new Error('photos for this pet are already being made');
  petPatch(id, { photos: { state: 'queued', at: new Date().toISOString(), error: '' } });
  petQueue.push({ id, count });
  pumpPets();
}
async function pumpPets() {
  if (petBusy) return;
  const t = petQueue.shift();
  if (!t) return;
  petBusy = true;
  const logFile = path.join(PETS, t.id, 'log.txt');
  try {
    while (busyJob() || hold || imgBusy) { petPatch(t.id, { photos: { state: 'queued', waiting: 'Google Flow is busy; photos start when it is free', at: new Date().toISOString() } }); await new Promise((ok) => setTimeout(ok, 10000)); }
    petPatch(t.id, { photos: { state: 'making', at: new Date().toISOString() } });
    exclusive = `pet:${t.id}`; // keep video jobs off the browser meanwhile
    const hadPhoto = fs.readdirSync(path.join(PETS, t.id)).some((f) => /^photo\./.test(f));
    const g = await run(null, 'node', ['src/pet_photo.mjs', t.id, String(t.count)], { side: true, logFile, label: `pet photos for ${t.id}` });
    if (exclusive === `pet:${t.id}`) { exclusive = null; pump(); }
    if (g.code !== 0) throw new Error((g.out.match(/ERROR: (.*)/) || [])[1] || 'Flow could not make the photos (see the pet log)');
    petPatch(t.id, { photos: { state: 'done', at: new Date().toISOString(), error: '' } });
    if (!hadPhoto) describePet(t.id);
  } catch (e) {
    if (exclusive === `pet:${t.id}`) { exclusive = null; pump(); }
    petPatch(t.id, { photos: { state: 'error', error: e.message, at: new Date().toISOString() } });
  } finally {
    petBusy = false;
    pumpPets();
    pump();
  }
}
// Claude looks at the pet's photo and writes the look text the video prompts use.
const petDescribing = new Set();
export function describePet(id) {
  if (petDescribing.has(id)) return;
  const dir = path.join(PETS, id);
  // No photo yet (new photos still being made): the photo run describes it when it is done.
  if (!fs.existsSync(dir) || !fs.readdirSync(dir).some((f) => /^photo\./.test(f))) return;
  petDescribing.add(id);
  const out = path.join(dir, 'look.json');
  fs.rmSync(out, { force: true });
  petPatch(id, { setup: { status: 'running', at: new Date().toISOString() } });
  claude(null, `Look at the photo pets/${id}/photo.* of a pet character (read pets/${id}/pet.json for its name, species, breed, sex, age and coat).
Write pets/${id}/look.json as {"look": "..."}: one plain description of THIS animal, 30-70 words, for a video prompt that must keep it the same animal in every clip: species and breed, size and build, coat color, pattern and markings, fur length, ear and tail shape, eye color, any distinctive marks. Describe only what you see; no name, no personality, no people or background. Only write that file.`,
    { side: true, creator: true, model: 'sonnet', where: `pet "${id}" (folder pets/${id})`, logFile: path.join(dir, 'log.txt') })
    .then((r) => {
      const d = readJson(out, null);
      const ok = r.code === 0 && d?.look;
      petPatch(id, { ...(ok ? { look: String(d.look).trim().slice(0, 800) } : {}), setup: { status: ok ? 'done' : 'error', at: new Date().toISOString() } });
    })
    .finally(() => petDescribing.delete(id));
}
export function resumePets() {
  if (!fs.existsSync(PETS)) return;
  for (const id of fs.readdirSync(PETS)) {
    const p = readJson(path.join(PETS, id, 'pet.json'), null);
    if (!p) continue;
    if (['queued', 'making'].includes(p.photos?.state)) { petPatch(id, { photos: { state: 'none' } }); petPhotos(id); }
    else if (p.setup?.status === 'running') describePet(id);
  }
}
