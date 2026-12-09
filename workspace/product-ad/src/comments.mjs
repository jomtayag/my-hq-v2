// Auto reply & react to TikTok comments (user, 2026-12-06: "/reply 2 - it will reply & react to 2
// comments in any videos ... natural human response, as if the agent is the real character ... it won't
// reply giving them hope to be loved by the character and other x-rated comments").
// Runs only from the bot command (/reply N); never on a schedule.
//
// Usage: node src/comments.mjs reply <n> [--dry]
//   Opens TikTok Studio > Comments, takes the newest comments not yet handled (not her own), writes one
//   reply per comment in the character's voice (Claude Sonnet, one call), then for each: likes it,
//   types the reply (TikTok's limit is 150 characters; user chose "fit in 150 chars") and sends it,
//   with human pauses between comments. Romantic, sexual, rude or spam comments get no reply and no
//   like. --dry writes the replies but posts nothing.
// Handled comments are kept in characters/<id>/comments-done.json so a comment is never answered twice.
// Prints one "RESULT: {json}" line at the end.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { ROOT, loadConfig, readJson, writeJson } from './state.mjs';
import { attach } from './chrome.mjs';

const log = (...m) => console.log(`[${new Date().toLocaleTimeString()}]`, ...m);
const die = (m) => { console.error(`ERROR: ${m}`); process.exit(1); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rand = (a, b) => a + Math.random() * (b - a);

const [cmd, nArg, ...rest] = process.argv.slice(2);
if (cmd !== 'reply') die('usage: node src/comments.mjs reply <n> [--dry]');
const dry = rest.includes('--dry');
// At most 10 a run: a burst of replies looks like a bot (user rule: never risk a spam flag).
const want = Math.max(1, Math.min(10, Number(nArg) || 2));
const cfg = loadConfig();

const chars = fs.readdirSync(path.join(ROOT, 'characters')).filter((c) => readJson(path.join(ROOT, 'characters', c, 'character.json'), null));
const charId = cfg.daily?.character || (chars.length === 1 ? chars[0] : chars[0]);
const ch = readJson(path.join(ROOT, 'characters', charId, 'character.json'), {});
const doneFile = path.join(ROOT, 'characters', charId, 'comments-done.json');
const done = readJson(doneFile, { items: [] });
// Key = user + comment text (2026-12-06: the video text read empty once her reply showed under the
// comment, the key changed, and 5 comments got a second reply). Old keys are cut back to user|text.
// Since the video is read from its thumbnail (stable), new keys (v2) are user|text|video again, so the
// same emoji from one person on two videos is answered on both.
const keyOf = (c) => `${c.user}|${c.text}|${c.video.slice(0, 40)}`;
// Old entries match by user|text|video when their video was read; user|text alone is no longer matched (they blocked every later comment with the same emoji from
// a regular fan); answered comments are caught on the page instead ("View N replies", see readRows).
const seen = new Set(done.items.flatMap((x) => [x.key, x.video ? `${x.user}|${x.comment}|${Array.from(x.video).join('').slice(0, 40)}` : null]).filter(Boolean));

// One Claude call writes every reply. JSON out: [{ i, skip, why, reply }].
// Gen-Z voice for her comments (off with config commentVoice "plain").
const GENZ = "- VOICE (user, 2026-12-07: \"use gen-z taglish - but make sure she is still polite.. and is still understood for those who are not gen-z nor gen-alpha\"): friendly Gen-Z Taglish, but POLITE and clear to every age. Use at most ONE light Gen-Z word per comment, and only in some comments, never forced; the sentence must still make full sense to an older person who does not know the word. Use only common, easy ones: slay, it's giving, lowkey, bestie, sis, sana all, charot, bet, solid, iconic, kinilig ako, grabe, real talk. Never Gen-Alpha or meme slang (skibidi, sigma, rizz, gyatt, Ohio, cooked, aura...), never rude or teasing words. Keep 'po' / 'opo' with people who use it or seem older, say thank you, light emoji (1-2).\n";
function writeReplies(list) {
  const prompt = `You are ${ch.name}, a TikTok creator (@${ch.handle}). You are replying to comments on your own videos.
About you: ${ch.niche}. Personality: ${ch.persona} You speak ${ch.language || 'Taglish'}. ${String(ch.notes || '').split('\n').filter((l) => /home|daily life/i.test(l)).join(' ')}
You are an adult woman in your mid twenties. Your account is an AI virtual creator (your posts carry TikTok's AI label).

For each comment below, write ONE reply as yourself:
- Natural, warm, casual Taglish like a real person typing on her phone; react to what they actually said or to the video it is on. Use their vibe (an emoji-only comment gets a short friendly reply with an emoji or two).
- Each reply is different from the others; no generic copy-paste lines, no hashtags, no links, no selling.
${cfg.commentVoice === 'plain' ? '' : GENZ}- HARD LIMIT: 140 characters or fewer (TikTok allows 150). Count carefully.
- Never flirt, never return romantic or "my heart / love you / crush / be mine" feelings, never promise to meet, date or message privately, never give hope of a relationship. To a sweet or romantic comment reply with friendly thanks only, the way a creator thanks a fan.
- If they ask if you are real or AI, do not deny it: you can say you are a virtual creator, playfully.
- Never share personal details (exact address, phone, socials other than this account). "Taga saan ka?" gets a vague answer (sa probinsya, sa bundok).
- Set "skip": true (no reply, no like) for sexual or x-rated comments, insults or hate, spam or links, scams, or anything you should not engage with; give "why".

Comments (JSON): ${JSON.stringify(list.map((c, i) => ({ i, from: c.user, comment: c.text || '(a sticker or GIF, no text)', on_video: c.video.slice(0, 160) })))}

Answer with ONLY a JSON array, nothing else: [{"i":0,"skip":false,"why":"","reply":"..."}]`;
  return new Promise((resolve, reject) => {
    const args = ['-p', '--model', cfg.replyModel || 'sonnet', '--strict-mcp-config', '--mcp-config', 'web/no-mcp.json', '--tools', '""'];
    const p = spawn('claude', args, { cwd: ROOT, shell: true, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '', err = '';
    p.stdout.on('data', (b) => { out += b; });
    p.stderr.on('data', (b) => { err += b; }); // settings warnings land here; only stdout is the answer
    p.on('exit', () => {
      const m = out.match(/\[[\s\S]*\]/);
      try { resolve(JSON.parse(m[0])); } catch { reject(new Error(`could not read the replies: ${(out || err).slice(0, 300)}`)); }
    });
    p.stdin.end(prompt);
  });
}

// Reads the comment rows shown on the page.
async function readRows(page) {
  return page.evaluate(() => {
    const likeBtns = [...document.querySelectorAll('button[data-tt="components_MessageCell_Clickable"]')].filter((b) => /^\d+$/.test(b.innerText.trim()) && b.querySelector('[data-icon^="Heart"]'));
    return likeBtns.map((b, idx) => {
      let row = b; // the cell that holds the user name, text and buttons
      while (row && !row.querySelector('[data-tt="components_MessageCell_a"]')) row = row.parentElement;
      // The video on the right: climb until a thumbnail image (not an avatar) is inside, then read the
      // text next to that thumbnail.
      let cell = row, thumb = null;
      for (let i = 0; i < 8 && cell && !thumb; i++) { cell = cell.parentElement; thumb = [...(cell?.querySelectorAll('img') || [])].find((im) => !/Avatar/.test(im.getAttribute('data-tt') || '')) || null; }
      let vbox = thumb;
      for (let i = 0; i < 5 && vbox && (vbox.innerText || '').trim().length < 10; i++) vbox = vbox.parentElement;
      const user = row?.querySelector('[data-tt="components_MessageCell_a"]')?.innerText.trim() || '';
      const text = [...(row?.querySelectorAll('[data-tt="components_MessageCell_TruncateText"]') || [])].map((e) => e.innerText.trim()).join(' ').trim();
      const creator = /\bCreator\b/.test(row?.innerText.split('\n').slice(0, 3).join(' ') || '');
      const liked = !b.querySelector('[data-icon="HeartBold"]');
      const video = (vbox?.innerText || '').replace(/\s+/g, ' ').trim();
      // "View 1 reply" under the comment: someone (usually she) already answered it. Never reply again,
      // even if comments-done.json missed it (user, 2026-12-06: no second reply on a replied comment).
      const replied = /View \d+ repl/i.test(row?.innerText || '');
      // The video read failed if it is empty or is the comment row itself (no thumbnail found): such a
      // key is not stable, so the comment is left alone rather than risk a second reply.
      const badVideo = !video || (user && video.includes(user));
      return { idx, user, text, creator, liked, video, replied, badVideo };
    });
  });
}

const s = await attach(cfg, 'tiktok');
const page = s.page || (await s.context.newPage());
await page.goto('https://www.tiktok.com/tiktokstudio/comment', { waitUntil: 'domcontentloaded' });
// Wait for the first comment row instead of a fixed 9 s (faster when the page is quick).
await page.locator('button[data-tt="components_MessageCell_Clickable"]').first().waitFor({ timeout: 20000 }).catch(() => {});
await sleep(1500);
if (!/tiktokstudio\/comment/.test(page.url())) die(`TikTok Studio did not open the comments (at ${page.url()}); is the TikTok account signed in?`);

// The list is virtualized: rows scrolled past are dropped from the page. Collect every row seen while
// scrolling (newest first), so the newest comments are not lost when older ones load (2026-12-06:
// a /reply skipped the 7 newest comments this way).
const listWheel = async (dy) => { await page.mouse.move(800, 600); await page.mouse.wheel(0, dy); await sleep(dy > 0 ? 3000 : 1500); };
const pool = new Map(); // key#occurrence -> row
for (let k = 0; k < 6; k++) {
  const read = (await readRows(page)).filter((r) => r.user && !r.creator && !r.replied && !r.badVideo && r.user !== ch.handle);
  const occ = {};
  for (const r of read) { const id = `${keyOf(r)}#${occ[keyOf(r)] = (occ[keyOf(r)] || 0) + 1}`; if (!pool.has(id)) pool.set(id, r); }
  if ([...pool.values()].filter((r) => !seen.has(keyOf(r))).length >= want) break;
  await listWheel(3000);
}
const rows = [...pool.values()];
const todo = rows.filter((r) => !seen.has(keyOf(r))).slice(0, want);
if (!todo.length) { console.log(`RESULT: ${JSON.stringify({ ok: true, done: [], note: 'no new comments to answer' })}`); process.exit(0); }
log(`${todo.length} comment(s) to answer`);

const replies = await writeReplies(todo);
const results = [];
for (const [i, c] of todo.entries()) {
  const r = replies.find((x) => Number(x.i) === i) || { skip: true, why: 'no reply written' };
  let reply = String(r.reply || '').replace(/\s+/g, ' ').trim();
  if (reply.length > 150) reply = Array.from(reply).slice(0, 140).join('').replace(/\s+\S*$/, '');
  const entry = { v: 2, key: keyOf(c), user: c.user, comment: c.text, video: Array.from(c.video).slice(0, 80).join(''), reply: r.skip ? '' : reply, skipped: !!r.skip, why: r.why || '', liked: false, at: new Date().toISOString() };
  if (dry || r.skip || !reply) { results.push(entry); if (!dry) done.items.push(entry); continue; }
  try {
    // Find the row again by user, text and video: from the top of the list, scrolling down (the list
    // is virtualized and moves after a reply).
    // Same user, text and video twice (alden.adamo posted "hi👍🥰" twice): the k-th one for the k-th todo.
    const same = (x) => !x.creator && x.user === c.user && x.text === c.text && x.video === c.video;
    const occ = todo.slice(0, i).filter(same).length;
    let hit = (await readRows(page)).filter(same)[occ];
    if (!hit) {
      await listWheel(-30000);
      for (let k = 0; k < 8 && !hit; k++) { hit = (await readRows(page)).filter(same)[occ]; if (!hit) await listWheel(3000); }
    }
    if (!hit) throw new Error('the comment is no longer on the page');
    if (hit.replied) throw new Error('already has a reply on TikTok');
    const likeBtn = page.locator('button[data-tt="components_MessageCell_Clickable"]').filter({ has: page.locator('[data-icon^="Heart"]') }).nth(hit.idx);
    if (!hit.liked) { await likeBtn.click(); entry.liked = true; await sleep(rand(1500, 4000)); } else entry.liked = true;
    // The Reply link of the same row: the button right after the like button.
    const replyBtn = likeBtn.locator('xpath=following::*[normalize-space(text())="Reply"][1]');
    await replyBtn.click();
    await sleep(rand(1200, 2500));
    const box = page.getByPlaceholder('Reply to comment');
    await box.click();
    await box.pressSequentially(reply, { delay: rand(45, 110) });
    await sleep(rand(800, 2000));
    await page.locator('button[data-tt="components_CommentInputEditor_TUXButton"]').first().click();
    await sleep(3000);
    entry.sent = true;
    log(`replied to ${c.user}: ${reply}`);
  } catch (e) { entry.error = e.message; log(`could not reply to ${c.user}: ${e.message}`); }
  results.push(entry);
  if (entry.sent) done.items.push(entry);
  writeJson(doneFile, { items: done.items.slice(-2000) });
  if (i < todo.length - 1) await sleep(rand(20000, 45000)); // human pace between comments
}
if (!dry) writeJson(doneFile, { items: done.items.slice(-2000) });
console.log(`RESULT: ${JSON.stringify({ ok: true, dry, done: results })}`);
process.exit(0);
