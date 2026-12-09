// Telegram bot for Product Ad Studio (user, 2026-12-01): send a product link, pick the product
// name, the creator (or upload a new one) and the directions, and the studio makes the ad. The bot
// then sends each step that needs you (plan, clips, thumbnails) with Approve / Redo buttons, and
// the finished video.
//
// Setup: put the bot token from @BotFather in telegram.json { "token": "..." } (or the env var
// TELEGRAM_BOT_TOKEN), restart the studio, then send "/pair <code>" to the bot. The code is in
// telegram-pair.txt. Only paired chats can use the bot.
//
// The bot talks to the studio only through its own HTTP API on localhost, the same calls the page
// makes, so every rule of the page (validation, slim build, credits) applies unchanged.
import fs from 'node:fs';
import path from 'node:path';
import { randomInt, randomUUID } from 'node:crypto';

const log = (...m) => console.log(`[telegram ${new Date().toLocaleTimeString()}]`, ...m);
const esc = (s) => String(s ?? '').replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// tgBase / dataDir are for tests (a fake Telegram server, a scratch folder for the bot files).
export function startTelegram({ root, port, tgBase = 'https://api.telegram.org', dataDir = root }) {
  const cfgFile = path.join(dataDir, 'telegram.json');
  const stateFile = path.join(dataDir, 'telegram-state.json');
  const pairFile = path.join(dataDir, 'telegram-pair.txt');
  const readJ = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
  const cfg = readJ(cfgFile, {});
  const token = process.env.TELEGRAM_BOT_TOKEN || cfg.token;
  if (!token) { log('off (no token in telegram.json)'); return null; }

  const tg = `${tgBase}/bot${token}`;
  const studio = `http://127.0.0.1:${port}`;
  // Persistent: paired chats and the ads the bot is following. Sessions (the questions) live in memory.
  // links: the product list for /sandwich (user, 2026-12-01); photos in telegram-links/<id>/.
  const state = { chats: [], jobs: {}, offset: 0, links: [], photoSets: {}, ...readJ(stateFile, {}) };
  state.photoSets = state.photoSets || {};
  const LINKS_DIR = path.join(dataDir, 'telegram-links');
  const save = () => fs.writeFileSync(stateFile, JSON.stringify(state, null, 2) + '\n');
  // Sessions and flags survive a studio restart (user, 2026-12-01: an /addlink setup with its colour
  // photos was lost when the studio restarted): kept in telegram-sessions.json, saved every 5s when changed.
  const sessFile = path.join(path.dirname(stateFile), 'telegram-sessions.json');
  const kept = readJ(sessFile, {});
  const sessions = new Map(Object.entries(kept.sessions || {}).map(([k, v]) => [Number(k), v]));
  const flags = new Map(Object.entries(kept.flags || {}).map(([k, v]) => [Number(k), v])); // chat -> { auto, sandwich: { stage 1|2|3, ad1, snap } }
  let sessSig = '';
  const saveSessions = () => {
    try {
      const txt = JSON.stringify({ sessions: Object.fromEntries(sessions), flags: Object.fromEntries(flags) });
      if (txt !== sessSig) { fs.writeFileSync(sessFile, txt); sessSig = txt; }
    } catch (e) { log('sessions:', e.message); }
  };
  setInterval(saveSessions, 5000).unref?.();
  let pairCode = String(randomInt(100000, 999999));
  fs.writeFileSync(pairFile, pairCode + '\n');
  log(`on; pair a chat with /pair ${pairCode} (also in telegram-pair.txt)`);

  // ---------- Telegram API ----------
  async function call(method, body) {
    const r = await fetch(`${tg}/${method}`, body instanceof FormData ? { method: 'POST', body } : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });
    const j = await r.json().catch(() => ({}));
    if (!j.ok) throw new Error(`${method}: ${j.description || r.status}`);
    return j.result;
  }
  const kb = (rows) => ({ reply_markup: { inline_keyboard: rows } });
  const say = (chat, text, extra = {}) => call('sendMessage', { chat_id: chat, text, parse_mode: 'HTML', disable_web_page_preview: true, ...extra }).catch((e) => log(e.message));
  async function sendFile(chat, method, field, file, caption, extra = {}) {
    if (!fs.existsSync(file)) return say(chat, caption, extra);
    if (fs.statSync(file).size > 49 * 1024 * 1024) return say(chat, `${caption}\n(file too big for Telegram; open it in the studio)`, extra);
    const fd = new FormData();
    fd.append('chat_id', String(chat));
    fd.append('caption', caption.slice(0, 1024));
    fd.append('parse_mode', 'HTML');
    if (extra.reply_markup) fd.append('reply_markup', JSON.stringify(extra.reply_markup));
    fd.append(field, new Blob([fs.readFileSync(file)]), path.basename(file));
    return call(method, fd).catch((e) => log(e.message));
  }
  // The Flow prompt screenshots (jobs/<job>/prompt-shots) are sent to the chat too (2026-12-05, user:
  // "where is the screenshot? i cant see what is wrong": they were only saved on the PC). `last` = newest only.
  async function sendPromptShots(chat, job, last = false) {
    if (!job) return;
    const dir = path.join(root, 'jobs', job, 'prompt-shots');
    if (!fs.existsSync(dir)) return;
    let shots = fs.readdirSync(dir).filter((x) => /\.png$/i.test(x)).map((x) => ({ x, t: fs.statSync(path.join(dir, x)).mtimeMs })).sort((a, b) => a.t - b.t);
    if (last) shots = shots.slice(-1);
    for (const s of shots.slice(-8)) await sendFile(chat, 'sendPhoto', 'photo', path.join(dir, s.x), `📸 What Flow received: ${esc(s.x)}`);
  }
  // Retries (user, 2026-12-07: a redo photo failed with "fetch failed" while the network was flaky).
  async function fileDataUrl(fileId) {
    let f, buf, err;
    for (let i = 0; i < 5; i++) {
      try {
        f = await call('getFile', { file_id: fileId });
        const r = await fetch(`${tgBase}/file/bot${token}/${f.file_path}`);
        if (!r.ok) throw new Error(`download ${r.status}`);
        buf = Buffer.from(await r.arrayBuffer()); break;
      } catch (e) { err = e; await new Promise((ok) => setTimeout(ok, 2000 * (i + 1))); }
    }
    if (!buf) throw err;
    const ext = path.extname(f.file_path).toLowerCase();
    const type = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
    return `data:${type};base64,${buf.toString('base64')}`;
  }

  // ---------- studio API ----------
  async function api(p, body) {
    const r = await fetch(studio + p, body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || `studio ${r.status}`);
    return j;
  }
  // /files/<job>/... and /cfiles/<id>/... back to paths on disk.
  const local = (u) => {
    if (!u) return null;
    const m = /^\/(files|cfiles)\/(.+)$/.exec(u);
    return m ? path.join(root, m[1] === 'files' ? 'jobs' : 'characters', ...decodeURIComponent(m[2]).split('/')) : null;
  };

  // ---------- which product (user, 2026-12-01) ----------
  // A new ad for the product of your last ad, for any saved product (same photo, page text and
  // Flow project), or for a new product (link or photos).
  const readJob = (job, file, d) => { try { return JSON.parse(fs.readFileSync(path.join(root, 'jobs', job, file), 'utf8')); } catch { return d; } };
  // /help (user, 2026-12-06: grouped, alphabetical per group).
  const HELP = [
    '<b>🛍️ Product Ads</b> (posted only after you tap ✅ Approve)',
    '/addproduct: add a product. Send its link, or its photos and description.',
    '/batch: ads of one product, one per colour. Asks how many (default 10).',
    '/delayed_ads: ads without a product link. I tell you when one gets views, then you add the link.',
    '/products: your product list. Colours left, add colour photos, make one ad.',
    '/sandwich: pick a product. Ad (colour 1), then a daily, dance or exercise post, then ad (colour 2).',
    '/styleads: pick a product; 5 ads of it, each in a different style. Each comes with Approve, Redo and Cancel.',
    '/style: the ad style (UGC, cinematic, problem-solution...). Auto picks a different one per ad.',
    'Or just send a product link or photos to make one ad.',
    '',
    '<b>👩 Character Posts</b> (scheduled by themselves)',
    '/brief: a video from a TikTok One brand brief. Never posted by itself.',
    '/daily: daily-life videos, one a day. Asks how many days.',
    '/dance: dance videos to OPM or trending songs, one a day.',
    '/outfits: outfit-change video (same room, hard cuts) from your past outfits. /outfits 6 = 6 looks.',
    '/exercise: workout videos, no music, one a day.',
    '/nature: nature escape / travel-to-nature videos, no music, one a day.',
    '/reply: like and reply to new comments as her. /reply 2 = 2 comments (max 10). Also runs by itself: 5 at 10 AM, 2 PM, 6 PM and 9 PM. Skips flirty, x-rated and rude ones.',
    '',
    '<b>⚙️ Other</b>',
    '/cancel: stop the current setup.',
    '/fix: ask Claude to fix or change the studio. I send the result when it is done.',
    '/help: this list.',
    '/redo: change a finished video.',
    '/today: what posts on TikTok today, and their status. /today tomorrow or /today 2026-12-09 for another day.',
    '',
    'Posts stay at least 2 hours apart (ads 3 hours), never 12 AM to 7 AM.',
  ].join('\n');
  async function productList() {
    const jobs = (await api('/api/overview')).jobs || [];
    const seen = new Map();
    for (const j of jobs.filter((x) => x.product && x.productKey).sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || ''))))
      if (!seen.has(j.productKey)) seen.set(j.productKey, { job: j.job, title: j.title });
    return [...seen.values()];
  }
  async function askStart(chat, lead = '') {
    let list = [];
    try { list = await productList(); } catch (e) { log(e.message); }
    const mine = Object.entries(state.jobs).filter(([job, f]) => f.chat === chat && fs.existsSync(path.join(root, 'jobs', job))).map(([job]) => job);
    const recent = mine.at(-1) || list[0]?.job || null;
    sessions.set(chat, { step: 'start', products: list.slice(0, 15), recent });
    const title = recent ? (readJob(recent, 'web.json', {}).title || recent) : '';
    const rows = [];
    if (recent) rows.push([{ text: `🔁 Same product: ${title.slice(0, 40)}`, callback_data: 'ps:recent' }]);
    if (list.length) rows.push([{ text: '📦 Pick a saved product', callback_data: 'ps:list' }]);
    rows.push([{ text: '🆕 New product (link or photos)', callback_data: 'ps:new' }]);
    return say(chat, `${lead}<b>New ad for which product?</b>`, kb(rows));
  }
  function startSandwich(chat) {
    flags.set(chat, { auto: true, sandwich: { stage: 1, id: `sw-${Date.now().toString(36)}` } });
    return askStart(chat, '🥪 <b>Sandwich</b>: two product ads in two colours, fully automatic (no approvals; each ad gets a colour not made before).\n\n<b>Ad 1</b>: ');
  }
  async function fromProduct(chat, job) {
    const w = readJob(job, 'web.json', {}), st = readJob(job, 'state.json', {});
    const title = w.title || readJob(job, 'prompts.json', {}).product?.title || job;
    sessions.set(chat, { productFrom: job, url: '', pageName: '', description: '', images: [], extra: [], variations: w.productLink?.variations || [], name: title, wasWearable: !!w.wearable, prevOverlay: st.overlay || [] });
    let prod = null;
    try { prod = fs.readdirSync(path.join(root, 'jobs', job, 'input')).find((f) => /^product\./.test(f)); } catch {}
    const cap = `📦 <b>${esc(title)}</b>\nA new ad for this product: same photo, product page and Flow project.`;
    if (prod) await sendFile(chat, 'sendPhoto', 'photo', path.join(root, 'jobs', job, 'input', prod), cap); else await say(chat, cap);
    return askKind(chat);
  }

  // ---------- new-ad conversation ----------
  const linkOf = (t) => /https?:\/\/\S+/i.exec(t || '')?.[0];
  async function startAd(chat, url) {
    const mode = sessions.get(chat)?.mode; // 'add': /addlink saves the product to the list instead of making an ad
    sessions.set(chat, { step: 'reading', url, mode });
    await say(chat, '🔎 Reading the product page…');
    let p;
    try { p = await api('/api/product-link', { url }); }
    catch (e) { sessions.delete(chat); return say(chat, `Could not read that link: ${esc(e.message)}\nSend another link.`); }
    // TikTok Shop blocks automated reads (a security check we never solve): read screenshots instead.
    if (p.blocked) {
      sessions.set(chat, { url, mode, pageName: '', description: '', images: [], extra: [], variations: [], step: 'shots', shots: [] });
      return say(chat, '🔒 TikTok blocks automatic reading of product pages.\n<b>Send screenshots of the product page instead</b> (up to 4):\n1. the top of the page: photo, name and price\n2. the options sheet: tap <i>Select options / Add to cart</i> so the sizes and colours show\n3. the details or size chart, if you want them used\nThen tap Done.',
        kb([[{ text: 'Done', callback_data: 'sh:done' }], [{ text: 'Skip, I will type it', callback_data: 'sh:skip' }]]));
    }
    const s = { url: p.url || url, mode, pageName: p.name || '', description: p.description || '', images: p.images || [], extra: [], variations: p.variations || [], variantImages: p.variantImages || {} };
    sessions.set(chat, s);
    if (s.variations.length) await say(chat, `Found on the page:\n${s.variations.map((v) => `• <b>${esc(v.name)}</b>: ${esc(v.values.join(', '))}`).join('\n')}`);
    if (s.images[0]) {
      const fd = new FormData();
      const m = /^data:(image\/\w+);base64,(.+)$/.exec(s.images[0]);
      if (m) {
        fd.append('chat_id', String(chat)); fd.append('caption', 'Product photo from the page');
        fd.append('photo', new Blob([Buffer.from(m[2], 'base64')], { type: m[1] }), 'product.' + m[1].split('/')[1]);
        await call('sendPhoto', fd).catch((e) => log(e.message));
      }
    }
    return askPhotos(chat);
  }
  // Products from photos + a description (user, 2026-12-03: "TikTok blocks reading the page; I'll
  // send the photo of the product with its description"). The description's first line is the name;
  // lines like "Colors: Red, Navy" or "Sizes: S-XL" (or a header with one item per line) are the options.
  function parseDesc(text) {
    const lines = String(text || '').split('\n').map((l) => l.trim());
    const name = (lines.find(Boolean) || '').replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N})]+$/gu, '').slice(0, 80);
    const vars = [];
    const HEAD = /^[^\p{L}]*(?:\p{L}+\s+){0,2}?(colou?rs?|kulay|variations?|variants?|designs?|prints?|sizes?|sukat)\b[^:\-–]*[:\-–]\s*(.*)$/iu;
    for (let i = 0; i < lines.length; i++) {
      const m = HEAD.exec(lines[i]);
      if (!m) continue;
      let vals = m[2].split(/[,/|;•]+/).map((x) => x.trim()).filter(Boolean);
      if (!vals.length) for (let j = i + 1; j < lines.length && lines[j] && !HEAD.test(lines[j]); j++) vals.push(lines[j].replace(/^[-•*\d.)\s]+/, '').trim());
      vals = vals.filter((x) => x && x.length <= 40);
      if (vals.length) vars.push({ name: /size|sukat/i.test(m[1]) ? 'Size' : 'Colour', values: [...new Set(vals)].slice(0, 25) });
    }
    return { name, variations: vars };
  }
  function addDescription(cur, text) {
    cur.description = [cur.description, String(text || '').trim()].filter(Boolean).join('\n').slice(0, 3000);
    const p = parseDesc(cur.description);
    if (!cur.pageName) cur.pageName = p.name;
    for (const v of p.variations) if (!(cur.variations ||= []).some((x) => x.name === v.name)) cur.variations.push(v);
  }
  // Your own photos of the product (user, 2026-12-01): the first is the main product photo when
  // the page had none; the others go to the planner and Flow as extra references (clip 1).
  async function askPhotos(chat) {
    const s = sessions.get(chat);
    s.step = 'photos';
    const have = s.images.length || s.photo;
    return say(chat, have
      ? '<b>Do you have your own photos of the product?</b>\nSend them now (front, back, details, someone wearing it, or one photo per colour), then tap Done. Or skip.'
      : '<b>Send photos of the product</b> (the page had no usable photo). The first one is the main photo; send as many more as you have. Tap Done when finished.',
      kb([[{ text: have ? 'Skip, no photos' : 'Done', callback_data: 'ph:done' }], [{ text: 'Cancel', callback_data: 'cancel' }]]));
  }
  async function askName(chat) {
    const s = sessions.get(chat);
    s.step = 'name';
    // Name buttons (user, 2026-12-03): the full shop name, a short name made from it, Cancel; typing still works.
    const rows = [];
    if (s.pageName) rows.push([{ text: s.pageName.slice(0, 60), callback_data: 'name:page' }]);
    if (s.shortName && s.shortName.toLowerCase() !== String(s.pageName).toLowerCase()) rows.push([{ text: `✨ ${s.shortName.slice(0, 55)}`, callback_data: 'name:short' }]);
    rows.push([{ text: 'Cancel', callback_data: 'cancel' }]);
    return say(chat, `<b>Product name?</b>\n${rows.length > 1 ? 'Tap one, or type your own.' : 'Type a short name for the ad.'}`, kb(rows));
  }
  // Worn product (dress, top, shoes...): no voice, she models it, a small text overlay names it.
  const WEARABLE = /\bbags?\b|purse|tote|sling|backpack|wallet|clutch|belt|scarf|sunglasses|bakya|loafers|boots|flats|dress|gown|skirt|blouse|\btop\b|shirt|tee\b|pants|jeans|shorts|jacket|coat|hoodie|sweater|cardigan|terno|set\b|romper|jumpsuit|shoes|sandals|sneakers|heels|slippers|hat\b|cap\b|damit|bestida|palda/i;
  async function askKind(chat) {
    const s = sessions.get(chat);
    s.step = 'kind';
    const wear = s.wasWearable || WEARABLE.test(`${s.name} ${s.pageName}`);
    // "She wears it" always first, short label (user, 2026-12-03).
    void wear;
    return say(chat, '<b>What kind of ad?</b>', kb([
      [{ text: '👗 She wears it', callback_data: 'k:wear' }],
      [{ text: '🗣️ She talks', callback_data: 'k:talk' }],
      [{ text: '👗🗣️ Both: wears it, then talks', callback_data: 'k:both' }],
      // Dance + product (user, 2026-12-05): she models it by dancing; royalty-free song with vocals.
      [{ text: '💃 She dances in it', callback_data: 'k:dance' }],
    ]));
  }
  // The ready text: name, sizes, and this ad's colour (or all colours when none was picked).
  // Overlay (user, 2026-12-02): no product name (too long); the colour big, then the sizes if known.
  function suggestFor(s) {
    const pick = (re) => s.variations?.find((v) => re.test(v.name));
    const sizes = pick(/size|sukat|laki/i);
    const tc = (x) => (x === x.toUpperCase() ? x.toLowerCase().replace(/\b\p{L}/gu, (c) => c.toUpperCase()) : x);
    return [...(s.variant ? [tc(s.variant)] : []), ...(sizes ? [`Sizes: ${sizes.values.join(', ')}`] : [])].map((l) => l.slice(0, 70));
  }


  // ---------- one colour per ad (user, 2026-12-01) ----------
  const COLOUR_RE = /colou?r|kulay|variation|variant|pattern|design|style|print/i;
  const flagsOf = (chat) => flags.get(chat) || {};
  async function sendPhotoData(chat, dataUrl, caption) {
    const m = /^data:(image\/\w+);base64,(.+)$/.exec(dataUrl || '');
    if (!m) return say(chat, caption);
    const fd = new FormData();
    fd.append('chat_id', String(chat)); fd.append('caption', caption); fd.append('parse_mode', 'HTML');
    fd.append('photo', new Blob([Buffer.from(m[2], 'base64')], { type: m[1] }), 'photo.' + m[1].split('/')[1]);
    return call('sendPhoto', fd).catch((e) => log(e.message));
  }
  // A colour photo saved with an earlier ad of this product (input/variants/).
  function savedVariantPhoto(job, v) {
    if (!job) return null;
    const file = Object.entries(readJob(job, 'web.json', {}).variantPhotos || {}).find(([k]) => k.toLowerCase() === v.toLowerCase())?.[1];
    const f = file && path.join(root, 'jobs', job, 'input', 'variants', file);
    if (!f || !fs.existsSync(f)) return null;
    const ext = path.extname(f).slice(1).replace('jpg', 'jpeg');
    return `data:image/${ext};base64,${fs.readFileSync(f).toString('base64')}`;
  }
  async function askVariant(chat) {
    const s = sessions.get(chat);
    const pg = (s.variations || []).find((v) => COLOUR_RE.test(v.name) && v.values.length > 1);
    // Colours = the page's list plus any the user sent a photo of (user, 2026-12-01).
    const mine = Object.keys(s.variantImages || {});
    const g = pg || (mine.length ? { name: 'Colour', values: mine } : null);
    if (g && pg) g.values = [...new Set([...pg.values, ...mine])];
    if (!g) return afterVariant(chat);
    let used = [];
    try { used = (await api(`/api/variants?${s.productFrom ? `from=${encodeURIComponent(s.productFrom)}` : `name=${encodeURIComponent(s.name)}`}`)).used || []; } catch (e) { log(e.message); }
    const isUsed = (v) => used.some((u) => u.toLowerCase() === v.toLowerCase());
    const free = g.values.filter((v) => !isUsed(v));
    s.colours = g.values;
    s.step = 'variant';
    // Fully automatic: the first colour without an ad yet.
    if ((s.auto || flagsOf(chat).auto) && free.length) return pickVariant(chat, free[0], true);
    // Only colours without a product ad yet (user, 2026-12-01).
    if (!free.length) return say(chat, `<b>Every ${esc(g.name.toLowerCase())} already has an ad</b> (${esc(used.join(', '))}). Add new colours with /products › 📷 Colours, or pick one to make again.`, kb([...g.values.map((v, i) => [{ text: `↻ ${v}`.slice(0, 60), callback_data: `va:${i}` }]), [{ text: 'Cancel', callback_data: 'cancel' }]]));
    return say(chat, `<b>Which ${esc(g.name.toLowerCase())} for this ad?</b> Colours without an ad yet:${used.length ? `\n(already made: ${esc(used.join(', '))})` : ''}`,
      kb([...g.values.map((v, i) => [v, i]).filter(([v]) => !isUsed(v)).map(([v, i]) => [{ text: v.slice(0, 60), callback_data: `va:${i}` }]), [{ text: 'Skip (no specific colour)', callback_data: 'va:skip' }]]));
  }
  async function pickVariant(chat, v, auto) {
    const s = sessions.get(chat);
    s.variant = v;
    const photo = s.variantImages?.[v] || savedVariantPhoto(s.productFrom, v);
    if (photo) { s.photo = photo; await sendPhotoData(chat, photo, `${auto ? '🤖 ' : ''}Colour for this ad: <b>${esc(v)}</b>`); return afterVariant(chat); }
    s.step = 'variant-photo';
    return say(chat, `${auto ? '🤖 ' : ''}Colour for this ad: <b>${esc(v)}</b>\n<b>Send a photo of the ${esc(v)} one</b> so Flow shows the right colour, or skip to use the main photo.`, kb([[{ text: 'Skip, the main photo is this colour', callback_data: 'vp:skip' }]]));
  }
  function afterVariant(chat) {
    const s = sessions.get(chat);
    // Second ad of a sandwich, same product: everything else is copied from the first ad.
    if (s.sw2) { s.overlay = s.wearable ? suggestFor(s) : []; return createAd(chat); }
    return s.wearable ? askOverlay(chat) : askCreator(chat);
  }

  async function askOverlay(chat) {
    const s = sessions.get(chat);
    s.step = 'overlay';
    // A ready text from the page's options (user, 2026-12-01): name, sizes, colours.
    s.suggest = suggestFor(s);
    // Fully automatic: the ready text (name, sizes, this ad's colour) is used without asking.
    if (s.auto || flagsOf(chat).auto) { s.overlay = s.suggest; await say(chat, `🤖 Text on the video:\n<code>${esc(s.suggest.join('\n'))}</code>`); return askCreator(chat); }
    // A saved product: the text of its last ad is suggested.
    const fromLast = !!s.prevOverlay?.length && s.suggest.length <= 1;
    if (fromLast) s.suggest = s.prevOverlay;
    const has = s.suggest.length > 1 || fromLast;
    return say(chat, `<b>Text on the video?</b>\n${has ? `${fromLast ? 'From the last ad' : 'From the page'}:\n<code>${esc(s.suggest.join('\n'))}</code>\n\nTap to use it, or type your own.` : 'Type it: the first line is the name, the next lines are details (sizes, colours). Example:\n<code>Floral Midi Dress\nSizes S, M, L, XL</code>'}`,
      kb([...(has ? [[{ text: '✅ Use this text', callback_data: 'ov:page' }]] : []), [{ text: `Only "${s.name.slice(0, 40)}"`, callback_data: 'ov:name' }], [{ text: 'No text', callback_data: 'ov:none' }]]));
  }
  async function askCreator(chat) {
    const s = sessions.get(chat);
    s.step = 'creator';
    let chars = [];
    try { chars = (await api('/api/characters')).characters || []; } catch (e) { log(e.message); }
    s.chars = chars.filter((c) => c.profile?.look).map((c) => ({ id: c.id, name: c.name, looks: (c.looks || []).filter((l) => l.status === 'done' && l.photo), active: c.activeLook || 'original' }));
    const rows = s.chars.map((c, i) => [{ text: c.name, callback_data: `cr:${i}` }]);
    rows.push([{ text: '➕ New creator (upload a photo)', callback_data: 'cr:new' }]);
    rows.push([{ text: 'Cancel', callback_data: 'cancel' }]);
    return say(chat, '<b>Which creator?</b>', kb(rows));
  }
  async function askLook(chat, c) {
    const s = sessions.get(chat);
    s.creator = c;
    if (c.looks.length <= 1) { s.look = c.looks[0]?.id || 'original'; return askDirections(chat); }
    s.step = 'look';
    const rows = c.looks.map((l, i) => [{ text: `${l.name}${l.id === c.active ? ' (current)' : ''}`, callback_data: `lk:${i}` }]);
    return say(chat, `<b>Which look of ${esc(c.name)}?</b>`, kb(rows));
  }
  async function askDirections(chat) {
    const s = sessions.get(chat);
    s.step = 'directions';
    return say(chat, '<b>Directions?</b>\nType how the ad should go (hook, place, what she does, what to stress), or skip.',
      kb([[{ text: 'Skip, let the planner decide', callback_data: 'dir:skip' }]]));
  }
  // Estimated finish (user, 2026-12-05): minutes from the server (median of recent jobs + the queue).
  const etaText = (m) => (m ? `⏱️ Video ready in about <b>${m} min</b> (around ${new Date(Date.now() + m * 60e3).toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit' })}).` : '');
  async function askOptions(chat) {
    const s = sessions.get(chat);
    s.step = 'confirm';
    s.clips = s.clips || (s.wearable ? 1 : 2); // modelling ads are 1 clip (user, 2026-12-01) s.approval = s.approval ?? true; s.auto = s.auto ?? !!flagsOf(chat).auto;
    const sw = flagsOf(chat).sandwich;
    const text = [
      sw ? '<b>🥪 Sandwich, ad 1: ready</b>\nThen the second ad in another colour.' : '<b>Ready to make the ad</b>',
      `Product: ${esc(s.name)}${s.variant ? ` · colour <b>${esc(s.variant)}</b>` : ''}${s.extra.length ? ` (+${s.extra.length} photo${s.extra.length > 1 ? 's' : ''})` : ''}`,
      `Kind: ${s.kind === 'dance' ? 'she dances in it (advanced moves, product always visible), royalty-free song with vocals added in TikTok' : s.wearable ? 'she wears it, modelling walk, no voice, no thumbnail' : 'she talks about it'}`,
      ...(s.wearable ? [`Text on video: ${s.overlay?.length ? esc(s.overlay.join(' / ')) : '<i>none</i>'}`] : []),
      `Creator: ${esc(s.creator.name)}${s.creator.looks.length > 1 ? ` (${esc(s.creator.looks.find((l) => l.id === s.look)?.name || s.look)} look)` : ''}`,
      `Directions: ${s.notes ? esc(s.notes) : '<i>none</i>'}`,
      `Clips: ${s.clips}  ·  ${s.auto ? '🤖 Fully automatic: no approvals at all' : s.approval ? 'You approve each clip' : 'Runs straight through (plan still needs your OK)'}`,
      '',
      s.auto ? 'Fully automatic spends Flow credits without asking (daily limit in config: autoDailyMax).' : 'Approving the plan later starts the Flow clips, which spend credits.'
    ].join('\n');
    return say(chat, text, kb([
      [{ text: s.clips === 2 ? '✓ 2 clips' : '2 clips', callback_data: 'opt:c2' }, { text: s.clips === 1 ? '✓ 1 clip' : '1 clip', callback_data: 'opt:c1' }],
      ...(s.auto ? [] : [[{ text: s.approval ? '✓ Approve each clip' : 'Approve each clip', callback_data: 'opt:a1' }, { text: !s.approval ? '✓ Straight through' : 'Straight through', callback_data: 'opt:a0' }]]),
      [{ text: s.auto ? '✓ 🤖 Fully automatic (tap to turn off)' : '🤖 Fully automatic (no approvals)', callback_data: 'opt:auto' }],
      [{ text: '🎬 Create the ad', callback_data: 'go' }],
      [{ text: 'Cancel', callback_data: 'cancel' }]
    ]));
  }
  async function createAd(chat) {
    const s = sessions.get(chat);
    s.step = 'creating';
    try {
      const r = await api('/api/jobs', {
        ...(s.productFrom ? { productFrom: s.productFrom, ...(s.photo ? { productImage: s.photo } : {}) } : { productImage: s.photo || s.images[0], productLink: { url: s.url || (s.description ? `photo:${Date.now().toString(36)}` : ''), name: s.pageName, description: s.description, variations: s.variations } }),
        productName: s.name, variant: s.variant || '', variantImages: s.productFrom ? {} : (s.variantImages || {}),
        characterId: s.creator.id, look: s.look, clips: s.clips, voices: s.kind === 'both' ? ['model', 'lipsync'] : Array(s.clips).fill(s.wearable ? 'model' : 'lipsync'), cams: [], location: '',
        notes: s.notes || '', approval: s.auto ? false : s.approval, auto: !!s.auto, autoPost: !!s.auto, adStyle: state.adStyle || 'auto',
        ...(flagsOf(chat).sandwich ? { sandwich: { id: flagsOf(chat).sandwich.id, order: flagsOf(chat).sandwich.stage === 1 ? 1 : 3 }, ...(flagsOf(chat).sandwich.slots ? { noLink: true } : {}) } : {}),
        refs: s.extra.map((image, i) => ({ image, label: `the product, the user's photo ${i + 1} (another angle or detail)` })),
        ...(s.wearable ? { wearable: true, overlay: s.overlay || [], noThumb: true } : {}),
        ...(s.kind === 'dance' ? { danceAd: true } : {})
      });
      sessions.delete(chat);
      state.jobs[r.job] = { chat, seen: '' };
      state.lastCreator = { id: s.creator.id, look: s.look };
      save();
      await say(chat, `✅ Ad <b>${esc(s.name)}</b>${s.variant ? ` (${esc(s.variant)})` : ''} started (job <code>${esc(r.job)}</code>). ${s.auto ? 'It runs fully automatically; I will send the finished video.' : "I'll send the plan here when it's ready."}${r.eta ? `
${etaText(s.auto ? r.eta : 0) || '⏱️ After you approve the plan, the video takes about ' + r.eta + ' min.'}` : ''}`);
      return sandwichNext(chat, s, r.job);
    } catch (e) {
      s.step = 'confirm';
      return say(chat, `Could not start the ad: ${esc(e.message)}`);
    }
  }

  // ---------- the product list (user, 2026-12-01: "add a command to add a link ... /sandwich randomly
  // chooses one of those links"). /addlink reads the link like a new ad (or the screenshots for
  // TikTok), then saves a product card: name, kind, options, the main photo and a photo per colour.
  const dataUrlOf = (f) => `data:image/${path.extname(f).slice(1).replace('jpg', 'jpeg')};base64,${fs.readFileSync(f).toString('base64')}`;
  const writeData = (dataUrl, base) => {
    const m = /^data:image\/(png|jpe?g|webp);base64,(.+)$/i.exec(dataUrl || '');
    if (!m) return null;
    const f = `${base}.${m[1].toLowerCase().replace('jpeg', 'jpg')}`;
    fs.writeFileSync(f, Buffer.from(m[2], 'base64'));
    return path.basename(f);
  };
  const colourGroup = (variations) => (variations || []).find((v) => COLOUR_RE.test(v.name) && v.values.length > 1);
  // Colours of a card that have a photo (the main photo counts for its own colour).
  const usableColours = (l) => [...new Set([...(l.mainColour ? [l.mainColour] : []), ...Object.keys(l.photos || {})])];
  // A caption to a colour name: the page's spelling when it is close, else the caption itself.
  const matchColour = (values, cap) => { const c = String(cap || '').trim(); const l = c.toLowerCase(); return (values || []).find((x) => x.toLowerCase() === l) || (values || []).find((x) => l && (x.toLowerCase().includes(l) || l.includes(x.toLowerCase()))) || c.slice(0, 40); };
  // Colour photos sent without a caption (user, 2026-12-01: "it didn't see the colors"): the bot
  // shows each one and asks which colour it is, with the page's colours as buttons.
  async function labelNext(chat) {
    const s = sessions.get(chat);
    const pend = s.unlabeled || [];
    if (!pend.length) return s.linkId ? linkPhotosDone(chat) : saveCard(chat);
    // First try to read the colour name printed on the photos; only the ones without a label are asked.
    if (!s.labelsRead) {
      s.labelsRead = true;
      await say(chat, '🔎 Reading the colour names on the photos…');
      const got = await api('/api/colour-labels', { images: pend, values: s.colours || [] }).catch((e) => { log(e.message); return null; });
      const keep = [], named = [];
      // A screenshot is cropped to the product photo (no status bar, bars or label text) for Flow.
      pend.forEach((img, i) => { const g = got?.labels?.[i] || {}; const clean = g.image || img; if (g.label) { const c = matchColour(s.colours, g.label); (s.variantImages ||= {})[c] = clean; named.push(c); } else keep.push(clean); });
      s.unlabeled = keep;
      if (named.length) await say(chat, `🎨 Read from the photos: <b>${esc(named.join(', '))}</b>`);
      if (!keep.length) return s.linkId ? linkPhotosDone(chat) : saveCard(chat);
      return labelNext(chat);
    }
    s.step = 'label';
    const have = Object.keys(s.variantImages || {});
    const opts = (s.colours || []).filter((c) => !have.includes(c));
    await sendPhotoData(chat, pend[0], `Which colour is this photo? (${pend.length} left)${opts.length ? '' : ' Type the colour name.'}`);
    return say(chat, 'Tap the colour, or type its name.', kb([...opts.map((c) => [{ text: c.slice(0, 60), callback_data: `lb:${(s.colours || []).indexOf(c)}` }]), [{ text: 'Not a colour photo, skip it', callback_data: 'lb:skip' }]]));
  }
  function labelAs(chat, colour) {
    const s = sessions.get(chat);
    const img = (s.unlabeled || []).shift();
    if (img && colour) (s.variantImages ||= {})[colour] = img;
    return labelNext(chat);
  }
  // Add colour photos to a product already in the list (/links > Add colours).
  async function linkPhotosDone(chat) {
    const s = sessions.get(chat);
    const l = state.links.find((x) => x.id === s.linkId);
    sessions.delete(chat);
    if (!l) return say(chat, 'That product is not in the list any more.');
    const dir = path.join(LINKS_DIR, l.id);
    fs.mkdirSync(dir, { recursive: true });
    for (const [c, d] of Object.entries(s.variantImages || {})) { const f = writeData(d, path.join(dir, `c-${c.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 30) || 'x'}`)); if (f) (l.photos ||= {})[c] = f; }
    save();
    const usable = usableColours(l);
    return say(chat, `✅ <b>${esc(l.name)}</b>: colours ready for ads: ${usable.length ? esc(usable.join(', ')) : '<i>none</i>'}${usable.length < 2 ? ' ⚠️ A sandwich needs two colours with photos.' : ''}`);
  }
  async function askAddColours(chat) {
    const s = sessions.get(chat);
    const g = colourGroup(s.variations);
    if (!g) { s.colours = []; return askAddPhotos(chat); } // no colour list on the page: the user's photos name them
    s.colours = g.values;
    if (s.mainColour) return askAddPhotos(chat);
    s.step = 'add-main';
    return say(chat, `<b>Which ${esc(g.name.toLowerCase())} is the main product photo?</b>`, kb([...g.values.map((v, i) => [{ text: v.slice(0, 60), callback_data: `am:${i}` }]), [{ text: 'Not sure / mixed', callback_data: 'am:none' }]]));
  }
  async function askAddPhotos(chat) {
    const s = sessions.get(chat);
    s.step = 'add-photos';
    const have = Object.keys(s.variantImages || {});
    // Only the colours the user sends (user, 2026-12-01): no list of "missing" colours to upload.
    return say(chat, `<b>📷 Now send the colour photos</b>\nOne photo for each colour. I read the colour from the photo; you can also type it as the caption (<i>Red</i>).${have.length ? `\nAlready have: ${esc(have.join(', '))}` : ''}\nTap Done when finished.`,
      kb([[{ text: 'Done', callback_data: 'ap:done' }]]));
  }
  async function saveCard(chat) {
    const s = sessions.get(chat);
    // The same link again (user, 2026-12-02: XIXI&CO was in the list twice): its new colour photos go
    // into the product already in the list instead of a duplicate.
    const same = state.links.find((l) => (l.url && s.url && l.url.split('?')[0] === s.url.split('?')[0]) || (!s.url && s.name && String(l.name).toLowerCase() === String(s.name).toLowerCase()));
    if (same) {
      const dir = path.join(LINKS_DIR, same.id);
      fs.mkdirSync(dir, { recursive: true });
      for (const [c, d] of Object.entries(s.variantImages || {})) { if (same.photos?.[c] || c === same.mainColour) continue; const f = writeData(d, path.join(dir, `c-${c.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 30) || 'x'}`)); if (f) (same.photos ||= {})[c] = f; }
      save(); sessions.delete(chat);
      const usable = usableColours(same);
      return say(chat, `ℹ️ <b>${esc(same.name)}</b> is already in the list; new colours were added to it.\nColours ready for ads: ${esc(usable.join(', ') || 'none')}`);
    }
    const id = `p${Date.now().toString(36)}`, dir = path.join(LINKS_DIR, id);
    fs.mkdirSync(dir, { recursive: true });
    const main = writeData(s.photo || s.images[0], path.join(dir, 'main'));
    const photos = {};
    for (const [c, d] of Object.entries(s.variantImages || {})) { const f = writeData(d, path.join(dir, `c-${c.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 30) || 'x'}`)); if (f) photos[c] = f; }
    // A product from photos has no page: "photo:<id>" keeps its ads together (batch reuse, colours done).
    const card = { id, url: s.url || `photo:${id}`, name: s.name, pageName: s.pageName || s.name, description: String(s.description || '').slice(0, 3000), wearable: !!s.wearable, kind: s.kind || (s.wearable ? 'wear' : 'talk'), variations: s.variations || [], mainColour: s.mainColour || '', main, photos, addedAt: new Date().toISOString() };
    state.links.push(card); save();
    sessions.delete(chat);
    const usable = usableColours(card);
    // What next, as buttons (user, 2026-12-03).
    return say(chat, `✅ <b>${esc(card.name)}</b> is added.\nColours: ${usable.length ? esc(usable.join(', ')) : '<i>none yet</i>'}\n\nMake the ads now?`, usable.length ? kb([
      [{ text: `🎬 Ads now (${usable.length} colour${usable.length > 1 ? 's' : ''})`, callback_data: `bt:${card.id}` }],
      [{ text: '⏳ Delayed ads (no product link)', callback_data: `bd:${card.id}` }],
      [{ text: 'Later', callback_data: 'cancel' }],
    ]) : undefined);
  }
  async function listLinks(chat) {
    if (!state.links.length) return say(chat, 'The list is empty. Add a product with /addproduct (photos + description).');
    sessions.set(chat, { step: 'links' });
    // Only the colours that have no ad yet (user, 2026-12-02: "see only the colours left, like /batch").
    const lines = [];
    for (const [i, l] of state.links.entries()) {
      const left = await freeColours(l), made = usableColours(l).length - left.length;
      lines.push(`${i + 1}. <b>${esc(l.name)}</b>: ${left.length ? esc(left.join(', ')) : '<i>every colour has an ad</i>'}${made ? ` <i>(${made} done)</i>` : ''}`);
    }
    return say(chat, `<b>Product list</b>: colours left (no ad yet)\n${lines.join('\n')}\n\n🎬 Ad: one ad · 📷 Colours: add colour photos · /batch: an ad for every colour left`, kb(state.links.map((l, i) => [{ text: `🎬 Ad ${i + 1}`, callback_data: `ln:ad:${l.id}` }, { text: `📷 Colours ${i + 1}`, callback_data: `ln:add:${l.id}` }])));
  }
  // /styleads (user, 2026-12-08: "a separate command - where i can just command it then it create 5 of the
  // styles based on the product i will choose; notify the result on the bot; approve, redo & cancel"):
  // 5 ads of one product (its main photo and colour), each in a different ad style that fits it. Ad 1 plans,
  // the other 4 copy its research and rewrite the shots in their own style. Each finished video comes with
  // Approve / Redo / Cancel like every product ad; nothing is posted before Approve.
  async function askStyleAds(chat) {
    if (!state.links.length) return say(chat, 'The list is empty. Add a product with /addproduct first.');
    sessions.set(chat, { step: 'styleads' });
    return say(chat, '🎨 <b>5 styles</b>: which product? I make 5 ads of it, each in a different style (UGC, cinematic, problem-solution...). Making them spends Flow credits (5 clips).', kb([...state.links.map((l) => [{ text: l.name.slice(0, 50), callback_data: `sa:${l.id}` }]), [{ text: 'Cancel', callback_data: 'cancel' }]]));
  }
  async function startStyleAds(chat, id) {
    const l = state.links.find((x) => x.id === id);
    if (!l) return say(chat, 'That product is not in the list any more.');
    sessions.delete(chat);
    let chars = [];
    try { chars = ((await api('/api/characters')).characters || []).filter((c) => c.profile?.look); } catch (e) { log(e.message); }
    const c = chars.find((x) => x.id === state.lastCreator?.id) || chars[0];
    if (!c) return say(chat, 'No creator is set up yet: add one in the studio first.');
    // Men's products are never worn by her (user, 2026-12-08); a men's t-shirt or jacket still may be.
    const forMen = /\b(men'?s|mens|for men|for him|male|gents?|gentlemen|lalaki|panlalaki|boys?)\b/i.test(`${l.name} ${l.description || ''}`) && !/\b(women'?s|womens|ladies|female|unisex)\b/i.test(`${l.name} ${l.description || ''}`);
    const wear = l.wearable !== false && (!forMen || /\b(t-?shirts?|tees?|shirts?|jackets?|hoodies?|sweaters?|sweatshirts?|polos?)\b/i.test(l.name));
    let styles = [];
    try { styles = ((await api(`/api/ad-styles?for=${encodeURIComponent(`${l.name} ${l.description || ''}`)}&wearable=${wear ? 1 : 0}`)).styles || []).slice(0, 5); } catch (e) { return say(chat, `Could not read the styles: ${esc(e.message)}`); }
    const dir = path.join(LINKS_DIR, l.id);
    const col = l.mainColour || '';
    const photo = dataUrlOf(path.join(dir, l.main));
    const s = { name: l.name, variations: l.variations || [], variant: col };
    const batchId = `bt-${Date.now().toString(36)}`;
    let leader = '', made = 0, lastEta = 0;
    for (const st of styles) {
      try {
        const r = await api('/api/jobs', {
          productImage: photo, productLink: { url: l.url, name: l.pageName || l.name, description: l.description || '', variations: l.variations || [] },
          productName: l.name, variant: col, variantImages: col ? { [col]: photo } : {},
          // With voice (user, 2026-12-08: "the styles had no voices?"): talking styles talk to the camera, the
          // others get her voice-over while she models or shows it.
          characterId: c.id, look: state.lastCreator?.look || c.activeLook || 'original', clips: 1, voices: [['ugc', 'problem', 'demo', 'emotional'].includes(st.key) ? 'lipsync' : wear ? 'modelvo' : 'voiceover'], cams: [], location: '',
          notes: '', approval: false, auto: true, autoPost: true, refs: [], adStyle: st.key, styleSet: true, ...(forMen ? { forMen: true } : {}),
          ...(wear ? { wearable: true, overlay: suggestFor(s), noThumb: true } : {}),
          batch: { id: batchId, order: made + 1, leader },
        });
        if (!leader) leader = r.job;
        if (r.eta) lastEta = r.eta;
        state.jobs[r.job] = { chat, seen: '' }; save();
        made++;
      } catch (e) { await say(chat, `Could not start the ${esc(st.name)} ad: ${esc(e.message)}`); }
    }
    return say(chat, `🎨 <b>${esc(l.name)}</b>${col ? ` (${esc(col)})` : ''}: ${made} ads in the queue, one per style:\n${styles.slice(0, made).map((x, i) => `${i + 1}. ${esc(x.name)}`).join('\n')}\nEach finished video comes here with ✅ Approve, 🔁 Redo and ✖️ Cancel. Nothing is posted before you approve.${lastEta ? `\n${etaText(lastEta).replace('Video ready', 'Last one ready')}` : ''}`);
  }
  // /sandwich with a list: a random product that still has two colours with photos and no ad yet;
  // ad 1 and ad 2 get those two colours. Creator: the one used last (else the first set-up one).
  // ---------- /batch (user, 2026-12-02: "at least 10 prod ads per product dress, different colour of
  // course, a separate command"): pick a product from the list; one modelling ad per colour that has a
  // photo and no ad yet, up to 10, all fully automatic. Each comes back with Approve (= scheduled).
  async function freeColours(l) {
    let used = [];
    try { used = (await api(`/api/variants?name=${encodeURIComponent(l.name)}`)).used || []; } catch (e) { log(e.message); }
    return usableColours(l).filter((c) => !used.some((u) => u.toLowerCase() === c.toLowerCase()));
  }
  async function askBatch(chat, delayed = false) {
    if (!state.links.length) return say(chat, 'The list is empty. Add a product with /addproduct first.');
    const rows = [];
    // Products with no colour left are not shown (user, 2026-12-03).
    for (const l of state.links) { const n = (await freeColours(l)).length; if (n) rows.push([{ text: `${l.name.slice(0, 40)} (${n} colour${n > 1 ? 's' : ''} left)`, callback_data: `${delayed ? 'bd' : 'bt'}:${l.id}` }]); }
    if (!rows.length) return say(chat, 'Every product in the list already has an ad for each colour. Add a product with /addproduct, or colours with /products › 📷 Colours.');
    sessions.set(chat, { step: 'batch' });
    return say(chat, delayed ? '<b>Which product?</b> Delayed ads: one ad per colour left, posted WITHOUT a product link. I tell you when one gets views, then you add the link. I ask how many next (default 10).' : '<b>Which product?</b> One ad per colour that has a photo and no ad yet. I ask how many next (default 10).', kb([...rows, [{ text: 'Cancel', callback_data: 'cancel' }]]));
  }
  // How many ads (user, 2026-12-06: "/batch command - can enter # of ads, but by default is 10").
  async function askBatchCount(chat, id, delayed = false) {
    const l = state.links.find((x) => x.id === id);
    if (!l) return say(chat, 'That product is not in the list any more.');
    const n = (await freeColours(l)).length;
    if (!n) return say(chat, `<b>${esc(l.name)}</b>: every colour with a photo already has an ad. Add more colour photos with /products › 📷 Colours.`);
    sessions.set(chat, { step: 'batch-count', id, delayed });
    const opts = [...new Set([3, 5, 10].map((x) => Math.min(x, n)))];
    return say(chat, `<b>How many ads of ${esc(l.name)}?</b> ${n} colour${n > 1 ? 's have' : ' has'} no ad yet. Tap or type a number (default 10).`, kb([opts.map((x) => ({ text: x === Math.min(10, n) ? `${x} (default)` : String(x), callback_data: `bn:${delayed ? 1 : 0}:${id}:${x}` })), [{ text: 'Cancel', callback_data: 'cancel' }]]));
  }
  async function startBatch(chat, id, delayed = false, count = 10) {
    const l = state.links.find((x) => x.id === id);
    if (!l) return say(chat, 'That product is not in the list any more.');
    const all = await freeColours(l);
    const free = all.slice(0, Math.max(1, Math.min(20, Number(count) || 10)));
    if (count > all.length && all.length) await say(chat, `Only ${all.length} colour${all.length > 1 ? 's have' : ' has'} no ad yet, so I make ${all.length}.`);
    if (!free.length) return say(chat, `<b>${esc(l.name)}</b>: every colour with a photo already has an ad. Add more colour photos with /products › 📷 Colours.`);
    let chars = [];
    try { chars = ((await api('/api/characters')).characters || []).filter((c) => c.profile?.look); } catch (e) { log(e.message); }
    const c = chars.find((x) => x.id === state.lastCreator?.id) || chars[0];
    if (!c) return say(chat, 'No creator is set up yet: add one in the studio first.');
    const dir = path.join(LINKS_DIR, l.id);
    const photoOf = (col) => (col === l.mainColour ? dataUrlOf(path.join(dir, l.main)) : l.photos?.[col] ? dataUrlOf(path.join(dir, l.photos[col])) : null);
    sessions.delete(chat);
    await say(chat, `🎬 <b>${esc(l.name)}</b>: making ${free.length} ad${free.length > 1 ? 's' : ''}, one per colour: ${esc(free.join(', '))}.\nAd 1 researches the dress and writes the plan; the others copy it with their own colour, place and poses, one at a time. Each finished video comes here with ✅ Approve; approving schedules it (30 min later, then 3 hours apart).`);
    // Reuse an earlier finished ad of this product (user, 2026-12-02: "since I already did Maroon, the
    // next batch should just reuse it"): every ad of the batch copies its research and plan; with no
    // earlier ad, ad 1 of the batch researches and the rest copy it.
    const earlier = fs.readdirSync(path.join(root, 'jobs')).filter((j) => {
      const w = readJob(j, 'web.json', {});
      return w.kind !== 'creator' && w.stage === 'done' && (w.productLink?.url || '').split('?')[0] === (l.url || '').split('?')[0] && fs.existsSync(path.join(root, 'jobs', j, 'prompts.json'));
    }).sort((a, b) => fs.statSync(path.join(root, 'jobs', b, 'prompts.json')).mtimeMs - fs.statSync(path.join(root, 'jobs', a, 'prompts.json')).mtimeMs)[0] || '';
    let made = 0, leader = earlier, lastEta = 0;
    const batchId = `bt-${Date.now().toString(36)}`;
    for (const col of free) {
      const photo = photoOf(col);
      if (!photo) continue;
      const s = { name: l.name, variations: l.variations || [], variant: col };
      try {
        const r = await api('/api/jobs', {
          productImage: photo, productLink: { url: l.url, name: l.pageName || l.name, description: l.description || '', variations: l.variations || [] },
          productName: l.name, variant: col, variantImages: { [col]: photo },
          characterId: c.id, look: state.lastCreator?.look || c.activeLook || 'original', clips: l.kind === 'both' ? 2 : 1, voices: l.kind === 'both' ? ['model', 'lipsync'] : ['model'], cams: [], location: '',
          notes: '', approval: false, auto: true, autoPost: true, refs: [], adStyle: state.adStyle || 'auto',
          wearable: true, overlay: suggestFor(s), noThumb: true,
          batch: { id: batchId, order: earlier ? made + 2 : made + 1, leader },
          ...(delayed ? { noLink: true } : {}),
        });
        if (!leader) leader = r.job; // ad 1 researches; the rest copy its plan
        if (r.eta) lastEta = r.eta;
        state.jobs[r.job] = { chat, seen: '' }; save();
        made++;
      } catch (e) { await say(chat, `Could not start the ${esc(col)} ad: ${esc(e.message)}`); }
    }
    return say(chat, `✅ ${made} ad${made === 1 ? '' : 's'} in the queue.${lastEta ? `
${etaText(lastEta).replace('Video ready', 'Last one ready')}` : ''}`);
  }
  // /sandwich (user, 2026-12-06: "2 ads, must be a specific product but different colors; in their middle
  // any of the daily/dance/exercise"): the user picks the product; 2 colours with no ad yet; the middle
  // post is made when ad 2 starts and posts by itself between the two ads.
  async function listSandwich(chat, pickId = '') {
    if (!state.links.length) return say(chat, 'The product list is empty. Add a product with /addproduct first.');
    const cands = [];
    for (const l of state.links.filter((x) => !pickId || x.id === pickId)) {
      let used = [];
      try { used = (await api(`/api/variants?name=${encodeURIComponent(l.name)}`)).used || []; } catch (e) { log(e.message); }
      const free = usableColours(l).filter((c) => !used.some((u) => u.toLowerCase() === c.toLowerCase()));
      if (free.length >= 2) cands.push({ l, free });
    }
    if (!pickId) {
      if (!cands.length) return say(chat, '⚠️ No product has 2 colours without an ad. Add colour photos with /products, or a product with /addproduct.');
      return say(chat, '🥪 <b>Sandwich: which product?</b> Ad 1 and ad 2 get 2 different colours with no ad yet; a daily, dance or exercise post goes between them.', kb([...cands.map((c) => [{ text: `${c.l.name.slice(0, 40)} (${c.free.length} colours left)`, callback_data: `swp:${c.l.id}` }]), [{ text: 'Cancel', callback_data: 'cancel' }]]));
    }
    // Random order; the first product whose two unused colours are still for sale wins. A shop page
    // that can be read again (not TikTok) is checked now: sold-out colours drop out.
    let pick = null;
    for (const cand of cands.sort(() => Math.random() - 0.5)) {
      const live = await api('/api/product-link', { url: cand.l.url }).catch(() => null);
      const g = live && !live.blocked ? colourGroup(live.variations) : null;
      // Only colours that were on the page and are gone now drop out; the user's own colour names stay.
      const onPage = (c) => (colourGroup(cand.l.variations)?.values || []).some((v) => v.toLowerCase() === c.toLowerCase());
      const free = g ? cand.free.filter((c) => !onPage(c) || g.values.some((v) => v.toLowerCase() === c.toLowerCase())) : cand.free;
      if (g && free.length < cand.free.length) await say(chat, `ℹ️ ${esc(cand.l.name)}: ${esc(cand.free.filter((c) => !free.includes(c)).join(', '))} not for sale any more, skipped.`);
      if (free.length >= 2) { pick = { l: cand.l, free }; break; }
    }
    if (!pick) {
      sessions.set(chat, { step: 'links' });
      return say(chat, `⚠️ <b>This product has no 2 colours left</b> without an ad (or they are sold out).\nAdd colour photos with /products, or pick another product with /sandwich.`);
    }
    const { l, free } = pick;
    const [c1, c2] = free.sort(() => Math.random() - 0.5);
    let chars = [];
    try { chars = ((await api('/api/characters')).characters || []).filter((c) => c.profile?.look); } catch (e) { log(e.message); }
    const c = chars.find((x) => x.id === state.lastCreator?.id) || chars[0];
    if (!c) return say(chat, 'No creator is set up yet: add one in the studio or in a normal ad first.');
    const looks = (c.looks || []).filter((x) => x.status === 'done' && x.photo);
    const look = state.lastCreator?.id === c.id && state.lastCreator.look ? state.lastCreator.look : 'original';
    const dir = path.join(LINKS_DIR, l.id);
    const photoOf = (col) => (col === l.mainColour ? dataUrlOf(path.join(dir, l.main)) : l.photos[col] ? dataUrlOf(path.join(dir, l.photos[col])) : null);
    const variantImages = Object.fromEntries(usableColours(l).map((col) => [col, photoOf(col)]).filter(([, d]) => d));
    const s = { url: l.url, pageName: l.pageName, description: l.description, images: [dataUrlOf(path.join(dir, l.main))], extra: [], variations: l.variations, variantImages,
      name: l.name, wearable: l.wearable, auto: true, creator: { id: c.id, name: c.name, looks }, look, clips: l.wearable ? 1 : 2, notes: '', variant: c1, photo: variantImages[c1] };
    s.overlay = s.wearable ? suggestFor(s) : [];
    // Delayed ads inside the sandwich, at 3 reserved times 2-3 hours apart (user, 2026-12-07: "i will be always
    // doing a combination of delayed ads inside sandwich ... make sure their time are 2-3 hrs apart").
    const swId = `sw-${Date.now().toString(36)}`;
    let slots = [];
    try { slots = (await api('/api/sandwich-slots', { sandwich: swId })).slots || []; } catch (e) { return say(chat, `Could not plan the sandwich times: ${esc(e.message)}`); }
    const fmt = (t) => new Date(`${t.date}T${t.time}:00`).toLocaleString('en-PH', { weekday: 'short', hour: 'numeric', minute: '2-digit' });
    flags.set(chat, { auto: true, sandwich: { stage: 1, id: swId, fromList: { c2 }, slots } });
    sessions.set(chat, s);
    await say(chat, `🥪 <b>Sandwich: ${esc(l.name)}</b> (delayed ads, no product link)\n1. ${fmt(slots[0])}: ad, ${esc(c1)}\n2. ${fmt(slots[1])}: a random daily, exercise, dance or nature post\n3. ${fmt(slots[2])}: ad, ${esc(c2)}\nCreator: ${esc(c.name)}. Each ad posts at its time after you approve it; the middle post goes by itself. I tell you when an ad gets views so you can add the link.`);
    return createAd(chat);
  }

  // ---------- /continue (user, 2026-12-01): a finished ad becomes ad 1 of a sandwich; the bot adds the
  // content video and ad 2 of the same product in another colour, fully automatic.
  async function askContinue(chat) {
    const jobs = ((await api('/api/overview').catch(() => ({}))).jobs || [])
      .filter((j) => (j.stage === 'done' || j.status === 'done') && !readJob(j.job, 'web.json', {}).sandwich)
      .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || ''))).slice(0, 10);
    if (!jobs.length) return say(chat, 'No finished product ad to continue from.');
    sessions.set(chat, { step: 'ct-pick', jobs: jobs.map((j) => j.job) });
    return say(chat, '🥪 <b>Continue a sandwich from which ad?</b> I will add a second ad of the same product in another colour.', kb([...jobs.map((j, i) => [{ text: `${j.title}${readJob(j.job, 'web.json', {}).variant ? ` (${readJob(j.job, 'web.json', {}).variant})` : ''}`.slice(0, 60), callback_data: `ct:${i}` }]), [{ text: 'Cancel', callback_data: 'cancel' }]]));
  }
  function continueFrom(chat, job) {
    const w = readJob(job, 'web.json', {});
    const snap = { url: '', pageName: w.title || job, description: '', images: [], extra: [], variations: w.productLink?.variations || [], variantImages: {},
      name: w.title || job, wearable: !!w.wearable, auto: true, creator: { id: w.creator?.id, name: w.creator?.name || 'creator', looks: [] }, look: w.creator?.look || 'original', clips: w.wearable ? 1 : (w.clips || 2), notes: '' };
    if (!snap.creator.id) return say(chat, 'That ad has no saved creator, so the photos cannot be made. Pick another ad.');
    sessions.set(chat, { step: 'ct-posted', job, snap, colour1: w.variant || '' });
    return say(chat, `<b>${esc(snap.name)}</b>: is this ad already on TikTok?`, kb([[{ text: '✅ Already posted', callback_data: 'ct:posted' }], [{ text: '📅 Not yet: schedule it with the sandwich', callback_data: 'ct:notposted' }]]));
  }
  async function continueColour1(chat) {
    const s = sessions.get(chat);
    if (s.colour1) return continueColour2(chat);
    const g = colourGroup(s.snap.variations);
    s.step = 'ct-colour1';
    if (g) { s.colours = g.values; return say(chat, `<b>Which colour is in this ad?</b>`, kb(g.values.map((v, i) => [{ text: v.slice(0, 60), callback_data: `cc:${i}` }]))); }
    return say(chat, '<b>Which colour is in this ad?</b> Type it (for example <i>Black lemon print</i>), so ad 2 uses another one.');
  }
  async function continueColour2(chat) {
    const s = sessions.get(chat);
    let used = [];
    try { used = (await api(`/api/variants?from=${encodeURIComponent(s.job)}`)).used || []; } catch (e) { log(e.message); }
    used = [...new Set([...used, s.colour1].filter(Boolean))];
    const g = colourGroup(s.snap.variations);
    // A colour with a photo and no ad yet; else the user sends one.
    const free = (g?.values || []).filter((v) => !used.some((u) => u.toLowerCase() === v.toLowerCase()));
    const withPhoto = free.find((v) => savedVariantPhoto(s.job, v));
    if (withPhoto) return continueGo(chat, withPhoto, savedVariantPhoto(s.job, withPhoto));
    s.step = 'ct-photo';
    return say(chat, `<b>Send a photo of another colour of this product</b>, with the colour name as the caption${free.length ? ` (not made yet: ${esc(free.join(', '))})` : ''}.\nAlready made: ${esc(used.join(', ') || s.colour1)}`);
  }
  async function continueGo(chat, c2, photo) {
    const s = sessions.get(chat);
    const id = `sw-${Date.now().toString(36)}`;
    try { await api(`/api/jobs/${s.job}/sandwich`, { id, order: 1, posted: !!s.posted, variant: s.colour1 }); }
    catch (e) { return say(chat, `Could not continue: ${esc(e.message)}`); }
    const snap = { ...s.snap, variantImages: { [c2]: photo } };
    flags.set(chat, { auto: true, sandwich: { stage: 2, id, ad1: s.job, snap, fromList: { c2 } } });
    state.jobs[s.job] = { chat, seen: 'x', done: true, waitPost: !s.posted }; save();
    await say(chat, `🥪 <b>Continuing ${esc(snap.name)}</b>\nAd 1: this ad${s.colour1 ? ` (${esc(s.colour1)})` : ''}${s.posted ? ', already posted' : ''} · Ad 2: ${esc(c2)}\nFully automatic; ${s.posted ? 'ad 2 is' : 'both ads are'} scheduled after your approval; post the photos yourself between them.`);
    return sandwichContent(chat, CHORE);
  }

  // ---------- sandwich (user, 2026-12-01): product ad, a content video of the same creator, product ad ----------
  const CHORE = 'An everyday task or chore at her home (for example cleaning, cooking a simple meal, doing laundry, watering plants, tidying up, ironing), natural and relaxing to watch; pick one she has not done in her earlier videos.';
  async function sandwichNext(chat, s, job) {
    const sw = flagsOf(chat).sandwich;
    if (!sw) return;
    if (sw.stage === 1) {
      sw.stage = 2; sw.ad1 = job; sw.snap = { ...s, step: '', sw2: false };
      sessions.set(chat, { step: 'sw-idea' });
      return sandwichContent(chat, CHORE); // the middle is 5 laundry photos now: no questions
    }
    flags.delete(chat);
    let mid = null;
    try { mid = await api('/api/sandwich-middle', { character: s.creator?.id || '', sandwich: sw.id }); } catch (e) { log(e.message); await say(chat, `⚠️ The middle post could not start: ${esc(e.message)}. The two ads go on.`); }
    const kindName = { daily: '🏡 daily', dance: '💃 dance', exercise: '💪 exercise', nature: '🌿 nature' };
    // The middle post and its schedule must show in this message (user, 2026-12-07: "the middle of the sandwich
    // is missing either a video or photos and its schedule").
    const midWhen = mid?.item?.date ? ` on ${esc(mid.item.date)}${mid.item.time ? ` at ${esc(mid.item.time)}` : ''}` : ' (2 hours after ad 1)';
    return say(chat, `🥪 Sandwich started: ad 1 and ad 2 are in the queue${mid ? `, with a ${kindName[mid.kind] || mid.kind} post between them (${esc(mid.item.activity || 'video')})${midWhen}` : ''}.`);
  }
  // The middle of a sandwich is now 5 photos, not a video (user, 2026-12-01: the chore videos kept
  // having errors): her laundry outside the cabin, same place, laundry and outfit in all 5, only the
  // angle changes; a new outfit each sandwich. 0 credits. Sent here as one album with a Redo button.
  async function sandwichPhotoSet(chat, charId, swId, { look, redo = false } = {}) {
    const key = `${charId}/sandwich-${swId}`;
    const prev = state.photoSets[key];
    // Redo keeps the outfit of the set (read from the set's status when the bot did not start it).
    const keep = prev?.outfit || readJ(path.join(root, 'characters', charId, 'images', `sandwich-${swId}`, 'status.json'), {}).outfit;
    try {
      const r = await api(`/api/characters/${charId}/sandwich-photos`, { sandwich: swId, look: look || prev?.look, ...(redo && keep ? { outfit: keep } : {}) });
      state.photoSets[key] = { chat, charId, swId, look: look || prev?.look, outfit: r.outfit, since: new Date().toISOString(), sent: false }; save();
      await say(chat, `📸 ${redo ? 'Making the 5 photos again' : 'Making 5 photos instead of the content video'}: laundry at her cabin, same outfit in all 5 (<i>${esc(r.outfit.split(';')[0])}</i>), different angles. No credits used.`);
    } catch (e) { await say(chat, `Could not make the photos: ${esc(e.message)}`); }
  }
  // Every TikTok result, also of forms filled from the studio (user, 2026-12-02: "even if I fill the
  // TikTok form in the studio, the bot must notify me"). A job the bot already follows is skipped.
  // The colour next to the title in every message about an ad (user, 2026-12-02).
  function titleOf(job, d = {}) { const v = readJob(job, 'web.json', {}).variant; const t = d.title || readJob(job, 'web.json', {}).title || job; return v ? `${t} (${v})` : t; }
  // A delayed ad (no product link) that reached the views goal: tell the user once to link it.
  async function watchLinkDue() {
    state.linkSent ||= {};
    for (const job of fs.readdirSync(path.join(root, 'jobs'))) {
      const w = readJob(job, 'web.json', {});
      if (!w.noLink || !w.linkDue || state.linkSent[job]) continue;
      state.linkSent[job] = true; save();
      const chat = state.jobs[job]?.chat || state.chats[0];
      if (chat) await say(chat, `🔥 <b>${esc(titleOf(job))}</b> has <b>${w.views}</b> views. Add the product link now: TikTok app › Profile › this video › … › Add link (product: ${esc(w.title || '')}, link text "Bili na dito >>>").`);
    }
  }
  // Instagram / YouTube results, once each (user, 2026-12-03).
  async function watchSocial() {
    const first = !state.socialSeen;
    state.socialSeen ||= {};
    for (const job of fs.readdirSync(path.join(root, 'jobs'))) {
      const so = readJob(job, 'web.json', {}).social || {};
      for (const [pf, v] of Object.entries(so)) {
        if (!['scheduled', 'posted', 'error'].includes(v?.status)) continue;
        const key = `${job}|${pf}`, val = `${v.status}|${v.date}|${v.time}`;
        if (state.socialSeen[key] === val) continue;
        state.socialSeen[key] = val; save();
        if (first) continue;
        const chat = state.jobs[job]?.chat || state.chats[0];
        if (!chat) continue;
        const name = pf === 'youtube' ? '▶️ YouTube' : '📸 Instagram';
        await say(chat, v.status === 'scheduled' ? `${name}: <b>${esc(titleOf(job))}</b> is scheduled for ${esc(v.date)} ${esc(v.time)}.`
          : v.status === 'posted' ? `${name}: <b>${esc(titleOf(job))}</b> is posted.`
          : `⚠️ ${name}: <b>${esc(titleOf(job))}</b> was not posted: ${esc(v.summary || 'see the studio')}`);
      }
    }
  }
  async function watchAllTikTok() {
    const first = !state.ttSeen;
    state.ttSeen ||= {};
    for (const job of fs.readdirSync(path.join(root, 'jobs'))) {
      const t = readJob(job, 'web.json', {}).tiktok;
      if (!t?.status) continue;
      const key = `${t.status}|${t.date}|${t.time}`;
      // 2026-12-05, user: "jump rope failed to be posted in tiktok but it was made? can i see the result here":
      // a failed/unscheduled TikTok post now comes with its finished video. Failures already announced
      // without it (post date today or later) get the video once.
      state.ttVid ||= {};
      const failed = t.status === 'filled' || t.status === 'error';
      const video = failed ? readJob(job, 'state.json', {}).final?.out : null;
      if (state.ttSeen[job] === key) {
        if (!first && failed && video && fs.existsSync(video) && !state.ttVid[job] && (t.date || '') >= new Date().toISOString().slice(0, 10)) {
          const chat = state.jobs[job]?.chat || state.chats[0];
          if (chat) { state.ttVid[job] = true; save(); await sendFile(chat, 'sendVideo', 'video', video, `🎬 <b>${esc(titleOf(job))}</b>: the finished video (TikTok did not post it: ${esc(t.summary || 'see the studio')}).`, kb([[{ text: '📤 Post again', callback_data: `pa:${job}` }]])); }
        }
        continue;
      }
      state.ttSeen[job] = key; save();
      if (first || !['scheduled', 'filled', 'error', 'drafted'].includes(t.status)) continue; // no flood on the first run
      const chat = state.jobs[job]?.chat || state.chats[0];
      if (!chat) continue;
      const title = titleOf(job);
      // Posted without a shop product (user, 2026-12-03): it still goes out, with a clear warning.
      const unlinked = /product NOT linked/.test(t.summary || '') && !readJob(job, 'web.json', {}).noLink;
      const msg = t.status === 'scheduled' ? `📅 <b>${esc(title)}</b> is scheduled on TikTok for ${esc(t.date || '')} ${esc(t.time || '')}.${unlinked ? `\n\n🚨 <b>NOT LINKED to a shop product.</b> I could not find it in your Showcase, so the video has no yellow basket. Add the product to your Showcase, then add the link in the TikTok app (Profile › this video › ⋯ › Add link).` : ''}`
        : t.status === 'drafted' ? `📝 <b>${esc(title)}</b> is saved as a TikTok draft.`
        : t.status === 'filled' ? `⚠️ <b>${esc(title)}</b>: TikTok did not schedule it (${esc(t.summary || 'unknown reason')}). If it is not in TikTok Studio › Posts, tap Post again.`
        : `⚠️ <b>${esc(title)}</b>: TikTok failed: ${esc(t.summary || 'see the studio')}. Tap Post again to try at the next free time.`;
      // Post again = approve again: the next queue slot (2026-12-03: failed posts had no way back).
      if (failed && video && fs.existsSync(video)) { state.ttVid[job] = true; save(); await sendFile(chat, 'sendVideo', 'video', video, msg, kb([[{ text: '📤 Post again', callback_data: `pa:${job}` }]])); continue; } // 2026-12-05, user: show the made video
      await say(chat, msg, t.status === 'filled' || t.status === 'error' ? kb([[{ text: '📤 Post again', callback_data: `pa:${job}` }]]) : undefined);
    }
  }
  // Product photo posts made when Flow had no video credits (user, 2026-12-08: photos instead of a video,
  // CTA on the last photo, no link). The 5 photos come here with Approve / Cancel; then the TikTok result.
  async function watchProdPhotos() {
    const chat = state.chats[0];
    if (!chat) return;
    state.prodPhotos = state.prodPhotos || {};
    for (const job of fs.readdirSync(path.join(root, 'jobs'))) {
      const w = readJob(job, 'web.json', {});
      const pf = w.photoFallback;
      if (!pf?.slug) continue;
      const seen = state.prodPhotos[job] || {};
      const dir = path.join(root, 'characters', pf.id, 'images', pf.slug);
      if (pf.state === 'writing' && !seen.started) { state.prodPhotos[job] = { ...seen, started: true }; save(); await say(chat, `📸 <b>${esc(titleOf(job))}</b>: no Flow account has video credits, so I am making 5 photos instead (0 credits). I will send them here to approve.`); continue; }
      if (pf.state === 'error' && seen.err !== pf.error) { state.prodPhotos[job] = { ...seen, err: pf.error }; save(); await say(chat, `⚠️ <b>${esc(titleOf(job))}</b>: the photo post failed: ${esc(pf.error || 'see the studio')}`); continue; }
      if (pf.state === 'ready' && seen.sent !== pf.readyAt) {
        state.prodPhotos[job] = { ...seen, sent: pf.readyAt }; save();
        const items = readJ(path.join(dir, 'images.json'), { items: [] }).items.slice(-5);
        const post = readJ(path.join(dir, 'post.json'), {});
        const fd = new FormData();
        fd.append('chat_id', String(chat));
        fd.append('media', JSON.stringify(items.map((x, i) => ({ type: 'photo', media: `attach://p${i}`, ...(i === 0 ? { caption: `📸 ${titleOf(job)}: ${items.length} photos (out of video credits)` } : {}) }))));
        items.forEach((x, i) => { const file = path.join(dir, x.wm || x.file); fd.append(`p${i}`, new Blob([fs.readFileSync(file)]), path.basename(file)); });
        await call('sendMediaGroup', fd).catch((e) => log(e.message));
        await say(chat, `📸 <b>${esc(titleOf(job))}</b> as a TikTok photo post (no video credits left).\nCaption:\n${esc(post.caption || '')}\n${esc((post.hashtags || []).join(' '))}\nNo link; the last photo says to search it in TikTok Shop. Nothing is posted before you approve.`,
          kb([[{ text: '✅ Approve', callback_data: `pp:${job}` }, { text: '✖️ Cancel', callback_data: `px:${job}` }]]));
        continue;
      }
      if (pf.state === 'posting') {
        const t = readJ(path.join(dir, 'status.json'), {}).tiktok || {};
        if (['scheduled', 'error', 'filled'].includes(t.status) && seen.tt !== t.status) {
          state.prodPhotos[job] = { ...seen, tt: t.status }; save();
          await say(chat, t.status === 'scheduled' ? `📅 <b>${esc(titleOf(job))}</b> photo post is scheduled on TikTok for ${esc(t.date)} ${esc(t.time)}.` : `⚠️ <b>${esc(titleOf(job))}</b> photo post was not scheduled: ${esc(t.error || 'a check did not pass')}`);
        }
      }
    }
  }
  async function watchPhotoSets() {
    for (const [key, f] of Object.entries(state.photoSets)) {
      if (f.sent) {
        // The TikTok photo post result (filled from the button, scheduled automatically when the checks pass).
        const t = readJ(path.join(root, 'characters', f.charId, 'images', `sandwich-${f.swId}`, 'status.json'), {}).tiktok || {};
        const tk = `${t.status}|${t.date}|${t.time}`;
        if (!['scheduled', 'error', 'filled', 'drafted'].includes(t.status) || f.ttSeen === tk) continue;
        f.ttSeen = tk; save();
        if (t.status === 'scheduled') await say(f.chat, `📅 The sandwich photo post is scheduled on TikTok for ${esc(t.date || '')} ${esc(t.time || '')}. Edit it in TikTok Studio (Posts) if anything is off.`);
        else if (t.status === 'drafted') await say(f.chat, `📝 The sandwich photo post is saved as a TikTok draft. Add the music and schedule it in TikTok Studio → Drafts${t.date ? ` (planned: ${esc(t.date)} ${esc(t.time)})` : ''}.`);
        else if (t.status === 'filled') await say(f.chat, `⚠️ The TikTok photo post was not scheduled (a check did not pass).`);
        else await say(f.chat, `⚠️ The TikTok photo post was not scheduled: ${esc(t.error || 'see the studio')}`, kb([[{ text: '📤 Fill again', callback_data: `st:${f.charId}:${f.swId}` }]]));
        continue;
      }
      const dir = path.join(root, 'characters', f.charId, 'images', `sandwich-${f.swId}`);
      const st = readJ(path.join(dir, 'status.json'), {});
      if (st.at && st.at < f.since) continue;
      if (st.state === 'error') { f.sent = true; save(); await say(f.chat, `⚠️ The sandwich photos failed: ${esc(st.error || 'see the studio')}`, kb([[{ text: '🔁 Try again', callback_data: `sp:${f.charId}:${f.swId}` }]])); continue; }
      if (st.state !== 'done') continue;
      f.sent = true; save();
      const items = readJ(path.join(dir, 'images.json'), { items: [] }).items.filter((x) => x.at >= f.since).slice(-5);
      if (!items.length) { await say(f.chat, '⚠️ Flow made no photos.', kb([[{ text: '🔁 Try again', callback_data: `sp:${f.charId}:${f.swId}` }]])); continue; }
      const fd = new FormData();
      fd.append('chat_id', String(f.chat));
      fd.append('media', JSON.stringify(items.map((x, i) => ({ type: 'photo', media: `attach://p${i}`, ...(i === 0 ? { caption: `🥪 Sandwich photos (${items.length}), outfit: ${f.outfit.split(';')[0]}` } : {}) }))));
      items.forEach((x, i) => { const file = path.join(dir, x.wm || x.file); fd.append(`p${i}`, new Blob([fs.readFileSync(file)]), path.basename(file)); });
      await call('sendMediaGroup', fd).catch((e) => log(e.message));
      await say(f.chat, `📸 ${items.length} of 5 photos are ready. They go between the two ads, as one TikTok photo post.`, kb([[{ text: '📤 Fill TikTok photo post', callback_data: `st:${f.charId}:${f.swId}` }], [{ text: '🔁 Redo photos (same outfit)', callback_data: `sp:${f.charId}:${f.swId}` }]]));
    }
  }
  async function sandwichContent(chat, idea) {
    const sw = flagsOf(chat).sandwich, snap = sw.snap;
    // The 5 photos are off unless the user asks for them (user, 2026-12-01): the sandwich goes on with ad 2.
    sw.stage = 3;
    if (sw.fromList) {
      // Ad 2: the same product in the second colour picked at the start.
      const v = sw.fromList.c2;
      sessions.set(chat, { ...snap, productFrom: sw.ad1, variant: v, photo: snap.variantImages?.[v], extra: [], sw2: true, auto: true });
      return afterVariant(chat);
    }
    sessions.set(chat, { step: 'sw-ad2' });
    return say(chat, '🥪 <b>Second product ad?</b>', kb([[{ text: '🎨 Same product, next colour', callback_data: 'sw:same' }], [{ text: '📦 Another product', callback_data: 'sw:other' }]]));
  }

  // New creator: photo, name, gender, then wait until the studio has described her.
  async function newCreatorDone(chat) {
    const s = sessions.get(chat);
    s.step = 'creator-wait';
    let id;
    try { id = (await api('/api/characters', { name: s.nc.name, gender: s.nc.gender, photo: s.nc.photo })).id; }
    catch (e) { s.step = 'creator'; return say(chat, `Could not add the creator: ${esc(e.message)}`); }
    await say(chat, `Adding ${esc(s.nc.name)}… the studio is describing her look (about a minute).`);
    for (let i = 0; i < 60; i++) {
      await sleep(5000);
      if (sessions.get(chat) !== s) return; // cancelled meanwhile
      const c = ((await api('/api/characters').catch(() => ({}))).characters || []).find((x) => x.id === id);
      if (c?.setup?.status === 'error') { s.step = 'creator'; return say(chat, `The studio could not describe the photo: ${esc(c.setup.message || 'error')}. Try another photo or pick a creator.`); }
      if (c?.profile?.look) return askLook(chat, { id, name: c.name, looks: (c.looks || []).filter((l) => l.status === 'done' && l.photo), active: c.activeLook || 'original' });
    }
    s.step = 'creator';
    return say(chat, 'The creator is still being set up. Pick her again from the list in a minute.');
  }

  // ---------- incoming ----------
  async function onMessage(msg) {
    const chat = msg.chat.id, text = (msg.text || msg.caption || '').trim();
    const pair = /^\/pair\s+(\d{6})$/.exec(text);
    if (pair) {
      if (pair[1] !== pairCode) return say(chat, 'Wrong pairing code.');
      if (!state.chats.includes(chat)) state.chats.push(chat);
      save();
      pairCode = String(randomInt(100000, 999999)); fs.writeFileSync(pairFile, pairCode + '\n');
      return say(chat, '✅ Paired. Send me a product link to make an ad.');
    }
    if (!state.chats.includes(chat)) return say(chat, 'This bot is private. Pair it with /pair &lt;code&gt; (the code is in telegram-pair.txt on the studio PC).');
    // 2026-12-07 (user: "i commanded 2 commands in the bot - but it never responded"; the PC was off from
    // 11:53 to 17:49 after an unexpected shutdown): every command is logged, and a message that arrives
    // more than 5 minutes late says so, so a late answer is not mistaken for a new one.
    if (text.startsWith('/')) log(`command ${text.split(/\s+/)[0].slice(0, 30)}${msg.date ? ` (sent ${new Date(msg.date * 1000).toLocaleTimeString()})` : ''}`);
    if (msg.date && Date.now() / 1000 - msg.date > 300) {
      const sent = new Date(msg.date * 1000), mins = Math.round((Date.now() / 1000 - msg.date) / 60);
      await say(chat, `⏰ Your message from ${sent.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })} ("${esc(text.slice(0, 40))}") reached me only now (${mins} min late): the studio PC was off or offline. Doing it now.`);
    }
    // /fix chat (user, 2026-12-08: "after i click /fix all chats i'll be putting must be continuous without
    // calling /fix again and again - and make sure the bot understands the context of those"): /fix opens a
    // conversation with one Claude session; every later message (text or screenshot) goes to it until the
    // user says stop or sends another command. Idle for 12 hours, it ends by itself.
    state.fixConvo ||= {};
    if (state.fixConvo[chat] && Date.now() - state.fixConvo[chat].at > 12 * 3600e3) { delete state.fixConvo[chat]; save(); }
    if (state.fixConvo[chat] && text.startsWith('/') && !/^\/fix\b/.test(text)) { delete state.fixConvo[chat]; save(); }
    if (/^\/fix\b/.test(text)) {
      const want = text.replace(/^\/fix(@\w+)?\s*/, '').trim();
      sessions.delete(chat);
      state.fixConvo[chat] = { id: randomUUID(), turns: 0, at: Date.now() }; save();
      if (want.length < 5) return say(chat, '🛠️ <b>Fix chat on.</b> Tell me what to fix or change, or ask about anything in the studio (Taglish is fine). Keep talking here: I remember the whole chat. Say <b>stop</b> or send another command to end it.', kb([[{ text: 'Stop', callback_data: 'fx:stop' }]]));
      return sendFix(chat, want, msg.message_id);
    }
    if (state.fixConvo[chat] && !msg.text?.startsWith('/') && (!sessions.get(chat) || sessions.get(chat).mode === 'fix')) {
      if (/^(stop|end|done|tapos( na)?|ok na|okay na|salamat|thanks?|thank you)[.!\s]*$/i.test(text)) { delete state.fixConvo[chat]; save(); return say(chat, '🛠️ Fix chat ended.'); }
      const pic = msg.photo?.at(-1)?.file_id || (msg.document?.mime_type?.startsWith('image/') ? msg.document.file_id : null);
      let want = text;
      if (pic) {
        try {
          const m = /^data:([^;]+);base64,(.+)$/.exec(await fileDataUrl(pic));
          const dir = path.join(root, 'fix-requests'); fs.mkdirSync(dir, { recursive: true });
          const f = path.join(dir, `shot-${Date.now()}.${m[1].includes('png') ? 'png' : 'jpg'}`);
          fs.writeFileSync(f, Buffer.from(m[2], 'base64'));
          want = `${text || 'See this screenshot.'}\n(The user sent a screenshot with this message: ${f.replace(/\\/g, '/')}. Read it.)`;
        } catch (e) { return say(chat, `Could not read that photo: ${esc(e.message)}`); }
      }
      if (want.trim().length >= 2) return sendFix(chat, want, msg.message_id);
    }
    if (/^\/(start|help)\b/.test(text)) return say(chat, HELP);
    // 2026-12-05 (user: "change the daily and dance, ask me how many videos should be generated"):
    // /daily or /dance with no number asks how many first (buttons, or type a number); "/dance 3" still skips the question.
    if (sessions.get(chat)?.mode === 'count' && /^\d+$/.test(text)) { const c = sessions.get(chat); sessions.delete(chat); return onMessage({ ...msg, text: `/${c.cmd} ${text}${c.who ? ` ${c.who}` : ''}` }); }
    // /exercise asks too (2026-12-05, user: "add a command for exercise video").
    // /nature added 2026-12-06 (user: "add a command - creating videos about nature escape or travelling to nature").
    const cntCmd = /^\/(daily|dance|exercise|nature)\b/.exec(text);
    if (cntCmd && !text.split(/\s+/).slice(1).some((w) => /^\d+$/.test(w))) {
      const who = text.split(/\s+/).slice(1).find((w) => !/^\d+$/.test(w) && !w.startsWith('@')) || '';
      sessions.set(chat, { mode: 'count', step: 'count', cmd: cntCmd[1], who });
      const q = cntCmd[1] === 'dance' ? '💃 How many dance videos should I make? (one a day)' : cntCmd[1] === 'exercise' ? '💪 How many exercise videos should I make? (one a day)' : cntCmd[1] === 'nature' ? '🌿 How many nature escape videos should I make? (one a day)' : '🏡 How many daily posts should I make? (one a day)';
      return say(chat, `${q}\nTap a number or type one (1 to 14).`, kb([[1, 3, 5, 7, 14].map((n) => ({ text: String(n), callback_data: `cnt:${cntCmd[1]}:${n}` })), [{ text: 'Cancel', callback_data: 'cancel' }]]));
    }
    // /daily (user, 2026-12-04): her daily-life posts for the slots still open (morning, afternoon, evening).
    if (/^\/daily\b/.test(text)) {
      let r;
      // 7 days by default (user, 2026-12-05); "/daily 1" = only the next open slots, "/daily 3" = 3 days.
      const dargs = text.split(/\s+/).slice(1);
      const ddays = Number(dargs.find((w) => /^\d+$/.test(w))) || 7;
      try { r = await api('/api/daily', { character: dargs.find((w) => !/^\d+$/.test(w)) || '', days: ddays }); } catch (e) { return say(chat, `Could not start the daily posts: ${esc(e.message)}`); }
      // 2026-12-05 (user: "what is this? why did it say nothing to make"): say it plainly, with a next step.
      if (!r.made?.length) return say(chat, `🏡 No new daily post was made: ${esc(r.note || 'every slot already has a daily post')}. Delete or wait for some of them, or ask for more days (e.g. /daily 14).`);
      const dEta = Math.max(0, ...r.made.map((x) => x.eta || 0));
      const ph = { morning: 'umaga', afternoon: 'hapon', evening: 'gabi' };
      const n0 = new Date(), today = `${n0.getFullYear()}-${String(n0.getMonth() + 1).padStart(2, '0')}-${String(n0.getDate()).padStart(2, '0')}`;
      const fmt = (t) => { const [h, m] = t.split(':').map(Number); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`; };
      const lines = r.made.map((x) => `• ${x.date === today ? 'Today' : x.date} ${fmt(x.time)} (${ph[x.period]}): ${x.kind === 'video' ? `🎬 10s video${x.talk ? ', she talks to the viewers' : ''}${x.eta ? ` (⏱️ ready in ~${x.eta} min)` : ''}` : '📸 3 photos'}, ${esc(x.activity)}${x.status === 'error' ? ` ⚠️ ${esc(x.error)}` : ''}`);
      return say(chat, `🏡 <b>Daily posts for ${esc(r.character)}</b> (not ads), ${r.made.length} videos over ${ddays} day${ddays === 1 ? '' : 's'}, each with its own outfit, hairstyle and place:\n${lines.join('\n')}\nEach one is scheduled on TikTok at its time as soon as it is made. Delete it in TikTok Studio before then if you do not like it.${dEta ? `\n⏱️ All videos ready in about <b>${dEta} min</b> (photos are quicker).` : ''}`);
    }
    // /outfits [n] (user, 2026-12-07: outfit-change video "changing outfits in one frame ... based on my past
    // videos", "make sure this is a command in the bot"): n looks (default 6) from her posted outfit ads, one
    // fixed room and camera, hard cuts. The finished video is sent here; it is not posted by itself.
    if (/^\/outfits?\b/.test(text)) {
      const args = text.split(/\s+/).slice(1);
      const n = Number(args.find((w) => /^\d+$/.test(w))) || 6;
      let r;
      try { r = await api('/api/outfits', { character: args.find((w) => !/^\d+$/.test(w)) || '', n }); } catch (e) { return say(chat, `Could not start the outfit video: ${esc(e.message)}`); }
      state.outfitSets ||= {}; state.outfitSets[r.slug] = { chat, id: r.character }; save();
      const lines = r.outfits.map((o, i) => `${i + 1}. ${esc(o.product)}${o.variant ? ` (${esc(o.variant)})` : ''}`);
      return say(chat, `👗 <b>Outfit-change video for ${esc(r.character)}</b>: ${r.outfits.length} looks from your past ads, same room and camera, a hard cut every 3 seconds, no music:\n${lines.join('\n')}\nFirst the outfit photos (free), then one short clip per look (Flow credits). I send the video here when it is done; nothing is posted.`);
    }
    // /dance (user, 2026-12-04; songs 2026-12-05): one 10s dance video, posted like a daily post, to an OPM or trending song from dance-songs-trend.json.
    if (/^\/dance\b/.test(text)) {
      let r;
      // 7 days by default (user, 2026-12-05: "/dance creates 7 days of different dances"); "/dance 1" = one.
      const args = text.split(/\s+/).slice(1);
      const days = Number(args.find((w) => /^\d+$/.test(w))) || 7;
      try { r = await api('/api/dance', { character: args.find((w) => !/^\d+$/.test(w)) || '', days }); } catch (e) { return say(chat, `Could not start the dance posts: ${esc(e.message)}`); }
      if (!r.made?.length) return say(chat, 'Nothing to make: no free day in the next days.');
      const fmt12 = (t) => { const [h, m] = t.split(':').map(Number); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`; };
      const lines = r.made.map((x) => x.status === 'error' ? `• ⚠️ ${esc(x.error)}` : `• ${esc(x.date)} ${fmt12(x.time)}: 🎵 ${esc(x.activity)}`);
      if (r.note) lines.push(`• ⚠️ Stopped after ${r.made.length}: ${esc(r.note)}`);
      const eta = Math.max(0, ...r.made.map((x) => x.eta || 0));
      return say(chat, `💃 <b>${r.made.filter((x) => x.status !== 'error').length} dance posts for ${esc(r.character)}</b>, one a day, each with its own song, moves, place, outfit, hairstyle and time of day (moved if another post is within 2 hours):\n${lines.join('\n')}\nTikTok adds each song when it schedules the post; if it cannot find the song, that post is NOT posted and I tell you.\nTo dance while wearing a product: make a product ad and pick 💃 She dances in it.${eta ? `\n${etaText(eta).replace('Video ready', 'All videos ready')}` : ''}`);
    }
    // /exercise (2026-12-05, user: "add a command for exercise video"): one 10s workout video a day, no music.
    if (/^\/exercise\b/.test(text)) {
      let r;
      const args = text.split(/\s+/).slice(1);
      const days = Number(args.find((w) => /^\d+$/.test(w))) || 7;
      try { r = await api('/api/exercise', { character: args.find((w) => !/^\d+$/.test(w)) || '', days }); } catch (e) { return say(chat, `Could not start the exercise posts: ${esc(e.message)}`); }
      const fmt12 = (t) => { const [h, m] = t.split(':').map(Number); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`; };
      const lines = r.made.map((x) => x.status === 'error' ? `• ⚠️ ${esc(x.error)}` : `• ${esc(x.date)} ${fmt12(x.time)}: 💪 ${esc(x.activity)}`);
      if (r.note) lines.push(`• ⚠️ Stopped after ${r.made.length}: ${esc(r.note)}`);
      const eta = Math.max(0, ...r.made.map((x) => x.eta || 0));
      return say(chat, `💪 <b>${r.made.filter((x) => x.status !== 'error').length} exercise posts for ${esc(r.character)}</b>, one a day, each with its own workout, place, outfit, hairstyle and time of day (moved if another post is within 2 hours):\n${lines.join('\n')}\nNo music: only her natural sounds. Each one is scheduled on TikTok at its time as soon as it is made.${eta ? `\n${etaText(eta).replace('Video ready', 'All videos ready')}` : ''}`);
    }
    // /nature (2026-12-06, user: "add a command - creating videos about nature escape or travelling to nature"): one 10s nature-escape video a day, no music.
    if (/^\/nature\b/.test(text)) {
      let r;
      const args = text.split(/\s+/).slice(1);
      const days = Number(args.find((w) => /^\d+$/.test(w))) || 7;
      try { r = await api('/api/nature', { character: args.find((w) => !/^\d+$/.test(w)) || '', days }); } catch (e) { return say(chat, `Could not start the nature posts: ${esc(e.message)}`); }
      const fmt12 = (t) => { const [h, m] = t.split(':').map(Number); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`; };
      const lines = r.made.map((x) => x.status === 'error' ? `• ⚠️ ${esc(x.error)}` : `• ${esc(x.date)} ${fmt12(x.time)}: 🌿 ${esc(x.activity)}`);
      if (r.note) lines.push(`• ⚠️ Stopped after ${r.made.length}: ${esc(r.note)}`);
      const eta = Math.max(0, ...r.made.map((x) => x.eta || 0));
      return say(chat, `🌿 <b>${r.made.filter((x) => x.status !== 'error').length} nature escape posts for ${esc(r.character)}</b>, one a day, each with its own trip, place, outfit, hairstyle and time of day (moved if another post is within 2 hours):\n${lines.join('\n')}\nNo music: only natural sounds. Each one is scheduled on TikTok at its time as soon as it is made.${eta ? `\n${etaText(eta).replace('Video ready', 'All videos ready')}` : ''}`);
    }
    // /fix (user, 2026-12-05: "add a command where i can request a fix/change for this app"): Claude Code
    // makes the change in the studio's code (runner.mjs requestFix); watchFix reports it and restarts.
    // (The /fix chat is handled at the top of onMessage since 2026-12-08.)
    // /style (user, 2026-12-08: "Yes, add styles"): the look of the next product ads. Auto = a style that
    // fits the product, a different one each ad; or one fixed style for every ad until changed.
    if (/^\/styles?\b/.test(text)) {
      let list = []; try { list = (await api('/api/ad-styles')).styles || []; } catch (e) { return say(chat, `Could not read the styles: ${esc(e.message)}`); }
      const cur = state.adStyle || 'auto';
      const curName = cur === 'auto' ? 'Auto (a different fitting style each ad)' : cur === 'none' ? 'Off' : list.find((x) => x.key === cur)?.name || cur;
      const rows = [[{ text: `${cur === 'auto' ? '✅ ' : ''}🎲 Auto`, callback_data: 'as:auto' }, { text: `${cur === 'none' ? '✅ ' : ''}Off`, callback_data: 'as:none' }]];
      for (let i = 0; i < list.length; i += 2) rows.push(list.slice(i, i + 2).map((x) => ({ text: `${cur === x.key ? '✅ ' : ''}${x.name}`, callback_data: `as:${x.key}` })));
      return say(chat, `🎨 <b>Ad style</b> for the next product ads: <b>${esc(curName)}</b>\n${list.map((x) => `• <b>${esc(x.name)}</b>: ${esc(x.text)}`).join('\n')}`, kb(rows));
    }
    // /today (user, 2026-12-06: "a command to check which videos are scheduled today"); /today tomorrow
    // or /today 2026-12-09 for another day.
    if (/^\/today\b/.test(text)) {
      const arg = text.replace(/^\/today(@\w+)?\s*/, '').trim().toLowerCase();
      const d = new Date(); if (/^tom/.test(arg)) d.setDate(d.getDate() + 1);
      const pad = (x) => String(x).padStart(2, '0');
      const day = /^\d{4}-\d\d-\d\d$/.test(arg) ? arg : `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
      return say(chat, scheduleFor(day));
    }
    // /reply N (user, 2026-12-06: "auto reply & auto react ... triggered from a command in the bot"):
    // src/comments.mjs likes and answers N new comments as the character. Only from this command.
    if (/^\/reply\b/.test(text)) {
      const n = Math.max(1, Math.min(10, Number((text.match(/\d+/) || [])[0]) || 2));
      if (replyRun) return say(chat, '💬 Already replying to comments. I send the result when it is done.');
      if (!studioSafe()) return say(chat, '💬 TikTok is busy posting right now. Try /reply again in a few minutes.');
      return runReply(chat, n, msg.message_id);
    }
    // /niche N (user, 2026-12-06: "agent watches and saves the niche video, suggests a comment and waits
    // for my approval"): src/niche.mjs saves niche videos with a suggested comment; nothing is posted
    // until the Approve button is pressed.
    if (/^\/niche\b/.test(text)) {
      const n = Math.max(1, Math.min(5, Number((text.match(/\d+/) || [])[0]) || 2));
      if (replyRun) return say(chat, '👀 Already busy on TikTok. Try again when it finishes.');
      if (!studioSafe()) return say(chat, '👀 TikTok is busy posting right now. Try /niche again in a few minutes.');
      // Words after the number are the search (user, 2026-12-06): "/niche 2 ootd pinay".
      const q = text.replace(/^\/niche(@\w+)?\s*/, '').replace(/^\d+\s*/, '').trim().slice(0, 60);
      return runNiche(chat, n, msg.message_id, false, '', q);
    }
    if (/^\/cancel\b/.test(text)) { sessions.delete(chat); flags.delete(chat); return say(chat, 'Cancelled.'); }
    // /new and /continue removed (user, 2026-12-06: "i don't use it"). /links is now /products.
    if (/^\/sandwich\b/.test(text)) return listSandwich(chat);
    if (/^\/(products|links)\b/.test(text)) return listLinks(chat);
    if (/^\/styleads\b/.test(text)) return askStyleAds(chat);
    if (/^\/batch\b/.test(text)) return askBatch(chat);
    if (/^\/delayed_ads\b/.test(text)) return askBatch(chat, true);
    // /addproduct takes a link OR photos (user, 2026-12-06: "addproduct or add link - make this into one
    // command"); /addlink still works the same.
    if (/^\/(addproduct|addlink)\b/.test(text)) {
      const l = linkOf(text);
      if (l) { sessions.set(chat, { mode: 'add', step: 'add-link' }); return startAd(chat, l); }
      sessions.set(chat, { mode: 'add', step: 'shots', shots: [], noUrl: true, url: '', pageName: '', description: '', images: [], extra: [], variations: [] });
      return say(chat, '📦 <b>Add a product</b>\nSend the product <b>link</b>, or its <b>photos</b> (up to 8: the shop page with the name, the size chart, the details). You can also type the description. After photos, tap Done; I read them, then ask for the colour photos.', kb([[{ text: 'Cancel', callback_data: 'cancel' }]]));
    }

    const s = sessions.get(chat);
    const photo = msg.photo?.at(-1)?.file_id || (msg.document?.mime_type?.startsWith('image/') ? msg.document.file_id : null);
    // A reply to a Redo question for a running ad.
    // More product photos on a redo (user, 2026-12-04): each photo sent now is added to the product
    // image (side by side with the first photo); a caption on the photo is the note and starts the redo.
    if (s?.step === 'redo-done-note' && photo) {
      try { s.photos = [...(s.photos || []), await fileDataUrl(photo)].slice(-3); } catch (e) { return say(chat, `Could not read that photo: ${esc(e.message)}`); }
      if (!(msg.caption || '').trim()) return say(chat, `📸 Product photo ${s.photos.length} added. Send another, or type what should change (for example <i>this is the front, show both sides</i>).`);
    }
    // /brief (user, 2026-12-04, TikTok One): paste the brand's requirements (one or more messages),
    // add photos if any (product, reference), then GO. The video is made, sent here, never posted by itself.
    if (/^\/brief\b/.test(text)) {
      sessions.set(chat, { step: 'brief', brief: text.replace(/^\/brief\S*\s*/, ''), photos: [] });
      return say(chat, '📝 <b>Brand brief video</b>\nPaste the campaign requirements (from TikTok One or the brand): key messages, lines to say, product shots, do\'s and don\'ts, length, hashtags. Several messages are fine.\nOptional: send photos (product, reference, mood), up to 4.\nThen type <b>GO</b>. /cancel stops.');
    }
    if (s?.step === 'brief' && (photo || text)) {
      if (photo) {
        if (s.photos.length >= 4) return say(chat, 'Already 4 photos (the most). Type <b>GO</b> to make it.');
        try { s.photos.push(await fileDataUrl(photo)); } catch (e) { return say(chat, `Could not read that photo: ${esc(e.message)}`); }
        if ((msg.caption || '').trim()) s.brief += `\n${msg.caption.trim()}`;
        return say(chat, `📸 Photo ${s.photos.length} added. More photos or text, or type <b>GO</b>.`);
      }
      if (/^\/?go$/i.test(text.trim())) {
        if (s.brief.trim().length < 20) return say(chat, 'Paste the brief text first (the brand requirements), then type <b>GO</b>.');
        sessions.delete(chat);
        try {
          const r = await api('/api/brief', { brief: s.brief, photos: s.photos });
          state.jobs[r.job] = { chat, seen: '' }; save();
          return say(chat, `🎬 Making a ${r.clips * 10}s ${r.talk ? 'talking' : 'action'} video from the brief${r.photos ? ` with ${r.photos} photo(s)` : ''} (${esc(r.job)}). I send it here when it is done. It is NOT posted: submit it to the brand in TikTok One yourself.${r.eta ? `
${etaText(r.eta)}` : ''}`);
        } catch (e) { return say(chat, `Could not start the brief video: ${esc(e.message)}`); }
      }
      s.brief += `\n${text}`;
      return say(chat, `✍️ Added (${s.brief.trim().length} characters). More text or photos, or type <b>GO</b>.`);
    }
    const redoNote = s?.step === 'redo-done-note' ? (text || (photo ? (msg.caption || '').trim() : '')) : '';
    if (s?.step === 'redo-done-note' && redoNote) {
      sessions.delete(chat);
      try {
        const r = await api(`/api/jobs/${s.job}/redo-done`, { n: s.n, note: redoNote, ...(s.photos?.length ? { photos: s.photos } : {}) });
        state.jobs[s.job] = { chat, seen: '' }; save();
        return say(chat, `🔁 Making clip ${s.n} again with your note; then the video is edited again and I send it here.${r.wasScheduled ? `\n⚠️ The old version is already scheduled on TikTok for ${esc(r.when)}: delete that post in TikTok Studio (Posts), or both will go out. The new version is scheduled by itself when it is done.` : ''}`);
      } catch (e) { return say(chat, `Could not redo: ${esc(e.message)}`); }
    }
    if (/^\/redo\b/.test(text)) {
      const done = Object.keys(state.jobs).filter((j) => fs.existsSync(path.join(root, 'jobs', j)) && ['done'].includes(readJob(j, 'web.json', {}).stage)).reverse().slice(0, 8);
      if (!done.length) return say(chat, 'No finished video to redo yet.');
      return say(chat, '<b>Which video should change?</b>', kb(done.map((j) => [{ text: `${readJob(j, 'web.json', {}).title || j}`.slice(0, 40) + ` (${j})`.slice(0, 22), callback_data: `rd:${j}` }])));
    }
    if (s?.step === 'redo-note' && text) {
      sessions.delete(chat);
      try { await api(`/api/jobs/${s.job}/redo`, { note: text }); return say(chat, '🔁 Redoing with your note. I will send the new result here.'); }
      catch (e) { return say(chat, `Could not redo: ${esc(e.message)}`); }
    }
    const link = linkOf(text);
    if (link && s?.mode === 'add' && s.step === 'shots' && !s.shots.length) { sessions.set(chat, { mode: 'add', step: 'add-link' }); return startAd(chat, link); }
    if (link && (!s || ['name', 'photos', 'start', 'add-link'].includes(s.step))) return startAd(chat, link);
    // No link, only photos: an ad from your own photos (the name is typed).
    if ((!s || s.step === 'start') && photo) { sessions.set(chat, { url: '', pageName: '', description: '', images: [], extra: [], step: 'photos', noUrl: true }); }
    else if (!s || s.step === 'start') return askStart(chat);
    const cur = sessions.get(chat);

    if (cur.step === 'shots') {
      // /addproduct (user, 2026-12-03): several photos (shop page, size chart, details); a typed or
      // long caption is description text too.
      const shotCap = (msg.caption || '').trim();
      if (cur.noUrl && shotCap && (shotCap.includes('\n') || shotCap.length > 40)) addDescription(cur, shotCap);
      if (!photo && cur.noUrl && text) { addDescription(cur, text); return say(chat, '📝 Description saved. Send more photos, or tap Done.', kb([[{ text: 'Done', callback_data: 'sh:done' }]])); }
      if (!photo) return say(chat, 'Send the screenshots, then tap Done.');
      if (cur.shots.length < (cur.noUrl ? 8 : 4)) cur.shots.push(await fileDataUrl(photo));
      if (msg.media_group_id && cur.groupSeen?.includes(msg.media_group_id)) return;
      if (msg.media_group_id) (cur.groupSeen ||= []).push(msg.media_group_id);
      return say(chat, '📷 Got it. Send more, or tap Done.', kb([[{ text: 'Done', callback_data: 'sh:done' }]]));
    }
    if (cur.step === 'photos') {
      if (!photo && cur.noUrl && text) { addDescription(cur, text); return say(chat, `📝 Description saved${cur.pageName ? `: <b>${esc(cur.pageName)}</b>` : ''}${cur.variations?.length ? `\n${cur.variations.map((v) => `• ${esc(v.name)}: ${esc(v.values.join(', '))}`).join('\n')}` : ''}\nSend more photos, or tap Done.`, kb([[{ text: 'Done', callback_data: 'ph:done' }]])); }
      if (!photo) return say(chat, 'Send photos of the product, or tap Done / Skip above.');
      const img = await fileDataUrl(photo);
      // A long or multi-line caption is the product description (no link); a short one names the colour.
      let pcap = (msg.caption || '').trim();
      if (cur.noUrl && pcap && (pcap.includes('\n') || pcap.length > 40)) { addDescription(cur, pcap); pcap = ''; }
      // /addproduct: the first photo is usually the shop page screenshot, the only one with the name
      // (user, 2026-12-03). It is read right away (name, options, the product photo cut out of it)
      // and the bot goes on to the name; no "send more" question.
      if (cur.mode === 'add' && cur.noUrl && !cur.photo) {
        cur.photo = img; cur.step = 'reading-first';
        if (pcap) cur.mainColour = pcap.slice(0, 40);
        await say(chat, '🔎 Reading the product from your photo…');
        try {
          const r = await api('/api/product-shots', { images: [img] });
          if (r.name && !cur.pageName) cur.pageName = r.name;
          if (r.description) cur.description = [cur.description, r.description].filter(Boolean).join('\n').slice(0, 3000);
          for (const v of r.variations || []) if (!cur.variations.some((x) => x.name === v.name)) cur.variations.push(v);
          if (r.images?.[0]) cur.photo = r.images[0];
          const lines = [r.name && `<b>${esc(r.name)}</b>`, ...cur.variations.map((v) => `• <b>${esc(v.name)}</b>: ${esc(v.values.join(', '))}`)].filter(Boolean);
          if (lines.length) await say(chat, `Read from your photo:\n${lines.join('\n')}`);
        } catch (e) { log(e.message); }
        cur.step = 'photos';
        return askName(chat);
      }
      if (cur.step === 'reading-first') { (cur.unlabeled ||= []).push(img); return; }
      // Your first photo is the main one when the page gave none, or only a crop of a screenshot.
      if ((!cur.images.length || cur.fromShot) && !cur.photo) { cur.photo = img; if (cur.noUrl && pcap) cur.mainColour = matchColour(colourGroup(cur.variations)?.values, pcap); }
      else if (cur.mode === 'add') { const cap = pcap; if (cap) (cur.variantImages ||= {})[matchColour(colourGroup(cur.variations)?.values, cap)] = img; else (cur.unlabeled ||= []).push(img); }
      else if (cur.extra.length < 4) cur.extra.push(img);
      // An album arrives as one message per photo: answer once per album.
      if (msg.media_group_id && cur.groupSeen?.includes(msg.media_group_id)) return;
      if (msg.media_group_id) (cur.groupSeen ||= []).push(msg.media_group_id);
      return say(chat, '📷 Got it. Send more, or tap Done.', kb([[{ text: 'Done', callback_data: 'ph:done' }]]));
    }
    if (cur.step === 'batch-count' && /^\d+$/.test(text)) return startBatch(chat, cur.id, cur.delayed, Number(text));
    if (cur.step === 'name' && text) { cur.name = text.slice(0, 80); return askKind(chat); }
    if (cur.step === 'sw-idea' && text) return sandwichContent(chat, text.slice(0, 1500));
    if (cur.step === 'ct-colour1' && text) { cur.colour1 = text.slice(0, 60); return continueColour2(chat); }
    if (cur.step === 'ct-photo') {
      const cap = (msg.caption || '').trim().slice(0, 60);
      if (!photo || !cap) return say(chat, 'Send the photo with the colour name as the caption (for example <i>Navy blue</i>).');
      if (cap.toLowerCase() === String(cur.colour1).toLowerCase()) return say(chat, `That is the colour of ad 1. Send another colour.`);
      return continueGo(chat, cap, await fileDataUrl(photo));
    }
    if (cur.step === 'label' && text && !photo) return labelAs(chat, matchColour(cur.colours, text));
    if (cur.step === 'link-photos') {
      if (!photo) return say(chat, 'Send colour photos, or tap Done.', kb([[{ text: 'Done', callback_data: 'll:done' }]]));
      const img = await fileDataUrl(photo), cap = (msg.caption || '').trim();
      if (cap) (cur.variantImages ||= {})[matchColour(cur.colours, cap)] = img; else (cur.unlabeled ||= []).push(img);
      if (msg.media_group_id && cur.groupSeen?.includes(msg.media_group_id)) return;
      if (msg.media_group_id) (cur.groupSeen ||= []).push(msg.media_group_id);
      return say(chat, `📷 Got it${cap ? `: ${esc(matchColour(cur.colours, cap))}` : ''}. Send more or tap Done.`, kb([[{ text: 'Done', callback_data: 'll:done' }]]));
    }
    if (cur.step === 'add-photos') {
      if (!photo) return say(chat, 'Send a colour photo with the colour name as the caption, or tap Done.');
      const cap = (msg.caption || '').trim().toLowerCase();
      if (!cap) { (cur.unlabeled ||= []).push(await fileDataUrl(photo)); if (msg.media_group_id && cur.groupSeen?.includes(msg.media_group_id)) return; if (msg.media_group_id) (cur.groupSeen ||= []).push(msg.media_group_id); return say(chat, '📷 Got it. I will ask which colour each photo is when you tap Done.', kb([[{ text: 'Done', callback_data: 'ap:done' }]])); }
      // Any caption is a colour (a close match to the page's names uses that name).
      const list = cur.colours || [];
      const c = list.find((x) => x.toLowerCase() === cap) || list.find((x) => x.toLowerCase().includes(cap) || cap.includes(x.toLowerCase())) || (msg.caption || '').trim().slice(0, 40);
      (cur.variantImages ||= {})[c] = await fileDataUrl(photo);
      const got = [...new Set([...(cur.mainColour ? [cur.mainColour] : []), ...Object.keys(cur.variantImages)])];
      return say(chat, `📷 ${esc(c)} saved. Colours so far: ${esc(got.join(', '))}. Send another or tap Done.`, kb([[{ text: 'Done', callback_data: 'ap:done' }]]));
    }
    if (cur.step === 'variant-photo') {
      if (!photo) return say(chat, `Send a photo of the ${esc(cur.variant)} one, or tap Skip.`);
      cur.photo = await fileDataUrl(photo);
      return afterVariant(chat);
    }
    if (cur.step === 'overlay' && text) { cur.overlay = text.split('\n').map((l) => l.trim()).filter(Boolean).slice(0, 5); return askCreator(chat); }
    const s2 = cur;
    if (s2.step === 'nc-photo') {
      if (!photo) return say(chat, 'Send a clear photo of the new creator (face visible).');
      s2.nc = { photo: await fileDataUrl(photo) }; s2.step = 'nc-name';
      return say(chat, '<b>Name of the new creator?</b>');
    }
    if (s2.step === 'nc-name' && text) {
      s2.nc.name = text.slice(0, 60); s2.step = 'nc-gender';
      return say(chat, '<b>Female or male?</b>', kb([[{ text: 'Female', callback_data: 'g:female' }, { text: 'Male', callback_data: 'g:male' }]]));
    }
    if (s2.step === 'directions' && text) { s2.notes = text.slice(0, 3000); return askOptions(chat); }
    return say(chat, 'Use the buttons above, or /cancel.');
  }

  async function onCallback(q) {
    const chat = q.message?.chat?.id, d = q.data || '';
    call('answerCallbackQuery', { callback_query_id: q.id }).catch(() => {});
    if (!state.chats.includes(chat)) return;
    // Buttons on a running ad: a:<job>:<action>[:<arg>]
    // Redo of a finished video (user, 2026-12-01): rd:<job>, then rdn:<job>:<clip>, then the note.
    // The user approves a finished video before it is posted (user, 2026-12-01).
    // Redo a sandwich photo set (same outfit, new photos; 0 credits): sp:<charId>:<swId>
    // How many daily / dance posts (user, 2026-12-05: "ask me how many videos should be generated"): cnt:<daily|dance>:<n>
    // exercise added 2026-12-05 (user: "add a command for exercise video").
    const cn = /^cnt:(daily|dance|exercise|nature):(\d+)$/.exec(d);
    if (cn) { const c = sessions.get(chat); const who = c?.mode === 'count' ? c.who : ''; sessions.delete(chat); return onMessage({ chat: { id: chat }, text: `/${cn[1]} ${cn[2]}${who ? ` ${who}` : ''}` }); }
    const rt = /^rt:([a-z0-9-]+)$/.exec(d);
    if (rt) {
      try { await api(`/api/jobs/${rt[1]}/resume`, {}); state.jobs[rt[1]] = { ...(state.jobs[rt[1]] || {}), chat, seen: '' }; save(); return say(chat, `🔁 Retrying <b>${esc(titleOf(rt[1]))}</b>.`); }
      catch (e) { return say(chat, `Could not retry: ${esc(e.message)}`); }
    }
    const sp = /^sp:([a-z0-9-]+):([a-z0-9-]+)$/.exec(d);
    if (sp) return sandwichPhotoSet(chat, sp[1], sp[2], { redo: true });
    // Fill the TikTok photo post for a set (the user clicks Schedule in the TikTok window): st:<charId>:<swId>
    // Fill the TikTok form of a product ad (the studio picks the time; the user clicks Schedule): tf:<job>
    const tf = /^tf:([a-z0-9-]+)$/.exec(d);
    if (tf) {
      try {
        await api(`/api/jobs/${tf[1]}/tiktok`, { auto: true, submit: true });
        state.jobs[tf[1]] = { ...(state.jobs[tf[1]] || {}), chat, done: true, waitPost: true }; save();
        const t = readJob(tf[1], 'web.json', {}).tiktok || {};
        return say(chat, `📤 Filling the TikTok form for <b>${esc(tf[1])}</b>${t.date ? ` (${esc(t.date)} ${esc(t.time)})` : ''}. It is scheduled (with a sound) when the checks pass; I will tell you here.`);
      } catch (e) { return say(chat, `Could not fill the TikTok form: ${esc(e.message)}`); }
    }
    const stt = /^st:([a-z0-9-]+):([a-z0-9-]+)$/.exec(d);
    if (stt) {
      try { const r = await api('/api/sandwich-photos/tiktok', { character: stt[1], slug: `sandwich-${stt[2]}` }); return say(chat, `📤 Filling the TikTok photo post for ${esc(r.date)} ${esc(r.time)}. It is scheduled (with a sound) when the checks pass; I will tell you here.`); }
      catch (e) { return say(chat, `Could not fill the TikTok photo post: ${esc(e.message)}`); }
    }
    const pa = /^pa:([a-z0-9-]+)$/.exec(d);
    if (pa) {
      let r;
      try { r = await api(`/api/jobs/${pa[1]}/post-approve`, {}); } catch (e) { return say(chat, `Could not approve: ${esc(e.message)}`); }
      state.jobs[pa[1]] = { ...(state.jobs[pa[1]] || {}), chat, done: true, waitPost: true }; save();
      // The ad's name and colour in the reply (user, 2026-12-03: four "Approved" lines looked the same).
      return say(chat, r.queued ? `👍 <b>${esc(titleOf(pa[1]))}</b> approved. It will be posted on TikTok at <b>${esc(r.date)} ${esc(r.time)}</b>. I will tell you when it is scheduled.` : `👍 <b>${esc(titleOf(pa[1]))}</b> approved, but the TikTok form could not be queued: ${esc(r.error || 'see the studio')}`);
    }
    // Cancel on a finished video (2026-12-05, user: "add the approve, redo and cancel button"): nothing is
    // posted; the video stays in the studio. pc:<job>
    const ppx = /^p(p|x):([a-z0-9-]+)$/.exec(d);
    if (ppx) {
      let r;
      try { r = await api(`/api/jobs/${ppx[2]}/photo-post/${ppx[1] === 'p' ? 'approve' : 'cancel'}`, {}); } catch (e) { return say(chat, `Could not ${ppx[1] === 'p' ? 'approve' : 'cancel'}: ${esc(e.message)}`); }
      if (ppx[1] === 'x') return say(chat, `✖️ <b>${esc(titleOf(ppx[2]))}</b> photo post cancelled. Nothing is posted.`);
      return say(chat, r.date ? `👍 <b>${esc(titleOf(ppx[2]))}</b> photo post approved: TikTok at <b>${esc(r.date)} ${esc(r.time)}</b>. I will tell you when it is scheduled.` : `Could not post it: ${esc(r.error || 'see the studio')}`);
    }
    const pc = /^pc:([a-z0-9-]+)$/.exec(d);
    if (pc) {
      sessions.delete(chat);
      let r = {};
      try { r = await api('/api/daily/cancel', { job: pc[1] }); } catch (e) { log(e.message); }
      if (r.daily && !r.cancelled) return say(chat, `⚠️ <b>${esc(titleOf(pc[1]))}</b> is already scheduled on TikTok${r.when ? ` for ${esc(r.when)}` : ''}. Delete it in TikTok Studio › Posts to stop it.`);
      return say(chat, `✖️ <b>${esc(titleOf(pc[1]))}</b>: cancelled. It will not be posted; the video stays in the studio. Use /redo if you want it made again.`);
    }
    const rd = /^rd:([a-z0-9-]+)$/.exec(d), rdn =/^rdn:([a-z0-9-]+):(\d)$/.exec(d);
    if (rd || rdn) {
      const job = (rd || rdn)[1];
      let n = rdn ? Number(rdn[2]) : 0;
      if (!n) {
        const info = await api(`/api/jobs/${job}`).catch(() => null);
        const count = info?.clips?.length || 1;
        if (count > 1) return say(chat, `<b>${esc(info?.title || job)}</b>: which clip should change?\n(Redoing clip 1 makes the later clips again too, so they still follow on.)`, kb([Array.from({ length: count }, (_, i) => ({ text: `Clip ${i + 1}`, callback_data: `rdn:${job}:${i + 1}` }))]));
        n = 1;
      }
      sessions.set(chat, { step: 'redo-done-note', job, n });
      return say(chat, `<b>What should change in clip ${n}?</b> Type it (for example <i>she should smile more, a different place, no towel</i>). You can also send more product photos first (for example the front), and they are added to the product image. Making it again spends Flow credits.`);
    }
    const act = /^a:([a-z0-9-]+):(approve|redo|thumb|skipthumb):?(\d*)$/.exec(d);
    if (act) {
      const [, job, what, arg] = act;
      try {
        if (what === 'approve') { await api(`/api/jobs/${job}/approve`, {}); return say(chat, '👍 Approved. Working on the next step.'); }
        if (what === 'thumb') { await api(`/api/jobs/${job}/approve`, { thumb: Number(arg) || 1 }); return say(chat, `👍 Thumbnail ${arg} picked. Editing the final video.`); }
        if (what === 'redo') { sessions.set(chat, { step: 'redo-note', job }); return say(chat, '<b>What should change?</b> Type it and I will redo this step.'); }
      } catch (e) { return say(chat, `Could not do that: ${esc(e.message)}`); }
    }
    const bn = /^bn:([01]):([a-z0-9-]+):(\d+)$/i.exec(d);
    if (bn) { sessions.delete(chat); return startBatch(chat, bn[2], bn[1] === '1', Number(bn[3])); }
    const swp = /^swp:([a-z0-9-]+)$/i.exec(d);
    if (swp) { sessions.delete(chat); return listSandwich(chat, swp[1]); }
    // Niche comment approval (user, 2026-12-06): nc:ok:<id> posts the suggested comment, nc:no:<id> drops it.
    if (d === 'nc:stop') {
      if (!replyRun?.niche) return say(chat, 'Nothing is being watched right now.');
      replyRun.cancelled = true; replyRun.kill();
      return say(chat, '🛑 Stopped watching. Nothing was posted.');
    }
    const ncb = /^nc:(ok|no):([a-z0-9]+)$/.exec(d);
    if (ncb) {
      if (ncb[1] === 'no') return say(chat, '👍 Skipped. Nothing was posted.');
      if (replyRun) return say(chat, '👀 TikTok is busy. Press Approve again in a minute.');
      return runNiche(chat, 0, null, false, ncb[2]);
    }
    // Claude limit: continue the videos it stopped (user, 2026-12-06).
    if (d === 'lc:go') return continueAfterLimit(chat, true);
    const s = sessions.get(chat);
    if (d === 'cancel') { sessions.delete(chat); flags.delete(chat); return say(chat, 'Cancelled.'); }
    if (d.startsWith('as:')) { state.adStyle = d.slice(3); save(); return say(chat, `🎨 Ad style set: <b>${esc(state.adStyle === 'auto' ? 'Auto' : state.adStyle === 'none' ? 'Off' : state.adStyle)}</b>. It applies to the next product ads.`); }
    if (d === 'fx:stop') { if (state.fixConvo) delete state.fixConvo[chat]; save(); return say(chat, '🛠️ Fix chat ended.'); }
    if (d === 'ps:menu') return askStart(chat);
    if (s?.step === 'start') {
      if (d === 'ps:sandwich') return startSandwich(chat);
      if (d === 'ps:recent' && s.recent) return fromProduct(chat, s.recent);
      if (d === 'ps:new') { sessions.delete(chat); return say(chat, '🆕 Send photos of the product with its description as the caption (name on the first line), or a product link.'); }
      if (d === 'ps:list') return say(chat, '<b>Which product?</b>', kb([...s.products.map((p, i) => [{ text: p.title.slice(0, 50), callback_data: `pp:${i}` }]), [{ text: 'Cancel', callback_data: 'cancel' }]]));
      if (d.startsWith('pp:') && s.products[Number(d.slice(3))]) return fromProduct(chat, s.products[Number(d.slice(3))].job);
    }
    if (d.startsWith('sa:')) return startStyleAds(chat, d.slice(3));
    if (!s && !d.startsWith('ln:') && !d.startsWith('bt:') && !d.startsWith('bd:')) return say(chat, 'That setup has expired. Send the product link again.');
    if (d === 'sh:skip' && s.step === 'shots') return askPhotos(chat);
    if (d === 'sh:done' && s.step === 'shots') {
      if (!s.shots.length) return say(chat, 'Send at least one screenshot first, or tap Skip.');
      s.step = 'reading-shots';
      await say(chat, '🔎 Reading your screenshots (about a minute)…');
      try {
        const r = await api('/api/product-shots', { images: s.shots });
        // Typed description / captions (/addproduct) are kept and the screenshots' facts added to them.
        const typed = s.noUrl ? { pageName: s.pageName, description: s.description, variations: s.variations || [] } : { variations: [] };
        Object.assign(s, { pageName: typed.pageName || r.name || '', description: [typed.description, r.description].filter(Boolean).join('\n').slice(0, 3000), variations: [...typed.variations, ...(r.variations || []).filter((v) => !typed.variations.some((x) => x.name.toLowerCase() === v.name.toLowerCase()))], images: r.images || [] });
        s.fromShot = !!s.images.length;
        // /addproduct: straight to the name, with the full and short names as buttons (no recap message).
        if (s.noUrl && s.mode === 'add') { s.shortName = r.shortName || ''; s.photo = s.images[0] || s.shots[0]; s.step = 'photos'; return askName(chat); }
        const lines = [r.name &&`<b>${esc(r.name)}</b>`, r.price && `Price: ${esc(r.price)}`, ...s.variations.map((v) => `• <b>${esc(v.name)}</b>: ${esc(v.values.join(', '))}`)].filter(Boolean);
        await say(chat, lines.length ? `Read from your screenshots:\n${lines.join('\n')}` : 'I could not read the product details from those screenshots; you can type them in the next steps.');
        if (s.images[0]) {
          const m = /^data:(image\/\w+);base64,(.+)$/.exec(s.images[0]);
          const fd = new FormData();
          fd.append('chat_id', String(chat)); fd.append('caption', 'Product photo cut from your screenshot. Your own photo in the next step replaces it.');
          fd.append('photo', new Blob([Buffer.from(m[2], 'base64')], { type: m[1] }), 'product.jpg');
          await call('sendPhoto', fd).catch((e) => log(e.message));
        }
      } catch (e) { await say(chat, `Could not read the screenshots: ${esc(e.message)}. You can type the details in the next steps.`); }
      // /addproduct: the cut-out (or the first photo) is the main photo; colour photos are asked later.
      if (s.noUrl && s.mode === 'add') { s.photo = s.images[0] || s.shots[0]; s.step = 'photos'; return askName(chat); }
      return askPhotos(chat);
    }
    if (d === 'ph:done' && s.step === 'photos') {
      if (!s.images.length && !s.photo) return say(chat, 'Send at least one photo of the product first.');
      return askName(chat);
    }
    if (d === 'name:page' && s.step === 'name') { s.name = s.pageName.slice(0, 80); return askKind(chat); }
    if (d === 'name:short' && s.step === 'name') { s.name = String(s.shortName || s.pageName).slice(0, 80); return askKind(chat); }
    // Both (user, 2026-12-03): clip 1 she models it, clip 2 she talks about it while wearing it.
    if (d.startsWith('k:') && s.step === 'kind') { s.kind = d.slice(2); s.wearable = s.kind !== 'talk'; if (s.kind === 'both') s.clips = 2; return s.mode === 'add' ? askAddColours(chat) : askVariant(chat); }
    if (d.startsWith('am:') && s.step === 'add-main') { s.mainColour = d === 'am:none' ? '' : (s.colours?.[Number(d.slice(3))] || ''); return askAddPhotos(chat); }
    if (d === 'ap:done' && s.step === 'add-photos') {
      // No link and no colour named for the main photo: read the colour printed on it too.
      return labelNext(chat);
    }
    if (d.startsWith('lb:') && s.step === 'label') return labelAs(chat, d === 'lb:skip' ? '' : s.colours?.[Number(d.slice(3))]);
    if (d === 'll:done' && s.step === 'link-photos') return labelNext(chat);
    if (d.startsWith('bt:')) return askBatchCount(chat, d.slice(3));
    if (d.startsWith('bd:')) return askBatchCount(chat, d.slice(3), true);
    if (d.startsWith('ln:ad:')) {
      // A new product ad from a saved product: its page facts, main photo and colour photos.
      const l = state.links.find((x) => x.id === d.slice(6));
      if (!l) return say(chat, 'That product is not in the list any more.');
      const dir = path.join(LINKS_DIR, l.id);
      const asData = (f) => { try { const b = fs.readFileSync(path.join(dir, f)); return `data:image/${/.png$/i.test(f) ? 'png' : 'jpeg'};base64,${b.toString('base64')}`; } catch { return null; } };
      const variantImages = Object.fromEntries(Object.entries(l.photos || {}).map(([c, f]) => [c, asData(f)]).filter(([, v]) => v));
      if (l.mainColour && l.main && !variantImages[l.mainColour]) variantImages[l.mainColour] = asData(l.main);
      sessions.set(chat, { url: l.url, pageName: l.pageName || l.name, name: l.name, description: l.description || '', images: [], extra: [], photo: l.main ? asData(l.main) : null, variations: l.variations || [], variantImages, wasWearable: !!l.wearable });
      await say(chat, `📦 <b>${esc(l.name)}</b>: a new ad from your list.`);
      return askKind(chat);
    }
    if (d.startsWith('ln:add:')) {
      const l = state.links.find((x) => x.id === d.slice(7));
      if (!l) return say(chat, 'That product is not in the list any more.');
      sessions.set(chat, { step: 'link-photos', linkId: l.id, colours: colourGroup(l.variations)?.values || [], variantImages: {}, unlabeled: [] });
      return say(chat, `<b>Send the colour photos of ${esc(l.name)}</b>. Put the colour name as the caption, or send them without one and I will ask. The Done button comes after your first photo.`);
    }
    // Remove asks first, and the photos are moved to removed/ instead of deleted (user, 2026-12-02:
    // a tap on 🗑 removed Doncher12 and its colour photos at once).
    if (d.startsWith('ln:del:')) {
      const l = state.links.find((x) => x.id === d.slice(7));
      if (!l) return say(chat, 'That product is not in the list any more.');
      return say(chat, `Remove <b>${esc(l.name)}</b> from the list? Its ads stay; its saved colour photos are kept in the studio's removed folder.`, kb([[{ text: '🗑 Yes, remove it', callback_data: `ln:rm:${l.id}` }, { text: 'Keep it', callback_data: 'ln:keep' }]]));
    }
    if (d === 'ln:keep') return say(chat, 'Kept.');
    if (d.startsWith('ln:rm:')) {
      const i = state.links.findIndex((l) => l.id === d.slice(6));
      if (i < 0) return say(chat, 'That product is not in the list any more.');
      const [l] = state.links.splice(i, 1); save();
      try { fs.mkdirSync(path.join(dataDir, 'removed'), { recursive: true }); fs.renameSync(path.join(LINKS_DIR, l.id), path.join(dataDir, 'removed', `telegram-link-${l.id}`)); } catch (e) { log(e.message); }
      return say(chat, `🗑 Removed <b>${esc(l.name)}</b>. ${state.links.length} in the list.`);
    }
    if (d.startsWith('va:') && s.step === 'variant') { if (d === 'va:skip') return afterVariant(chat); const v = s.colours?.[Number(d.slice(3))]; return v ? pickVariant(chat, v, false) : askVariant(chat); }
    if (d === 'vp:skip' && s.step === 'variant-photo') return afterVariant(chat);
    if (d === 'sw:chore' && s.step === 'sw-idea') return sandwichContent(chat, CHORE);
    if (d === 'sw:manual') return startSandwich(chat);
    if (/^ct:\d+$/.test(d) && s.step === 'ct-pick') { const job = s.jobs[Number(d.slice(3))]; return job ? continueFrom(chat, job) : askContinue(chat); }
    if ((d === 'ct:posted' || d === 'ct:notposted') && s.step === 'ct-posted') { s.posted = d === 'ct:posted'; return continueColour1(chat); }
    if (d.startsWith('cc:') && s.step === 'ct-colour1') { s.colour1 = s.colours?.[Number(d.slice(3))] || ''; return continueColour2(chat); }
    if (d === 'sw:same' && s.step === 'sw-ad2') {
      const sw = flagsOf(chat).sandwich;
      sessions.set(chat, { ...sw.snap, productFrom: sw.ad1, variant: undefined, photo: undefined, extra: [], sw2: true, auto: true });
      return askVariant(chat);
    }
    if (d === 'sw:other' && s.step === 'sw-ad2') { sessions.delete(chat); return askStart(chat, '🥪 <b>Ad 2</b>: '); }
    if (d.startsWith('ov:') && s.step === 'overlay') { s.overlay = d === 'ov:page' ? s.suggest : d === 'ov:name' ? [s.name] : []; return askCreator(chat); }
    if (d.startsWith('cr:') && s.step === 'creator') {
      if (d === 'cr:new') { s.step = 'nc-photo'; return say(chat, '<b>Send a photo of the new creator</b> (one person, face clearly visible).'); }
      const c = s.chars?.[Number(d.slice(3))];
      return c ? askLook(chat, c) : askCreator(chat);
    }
    if (d.startsWith('lk:') && s.step === 'look') { s.look = s.creator.looks[Number(d.slice(3))]?.id || 'original'; return askDirections(chat); }
    if (d.startsWith('g:') && s.step === 'nc-gender') { s.nc.gender = d.slice(2); return newCreatorDone(chat); }
    if (d === 'dir:skip' && s.step === 'directions') { s.notes = ''; return askOptions(chat); }
    if (d.startsWith('opt:') && s.step === 'confirm') {
      if (d === 'opt:c1') s.clips = 1; if (d === 'opt:c2') s.clips = 2;
      if (d === 'opt:a1') s.approval = true; if (d === 'opt:a0') s.approval = false;
      if (d === 'opt:auto') s.auto = !s.auto;
      return askOptions(chat);
    }
    if (d === 'go' && s.step === 'confirm') return createAd(chat);
  }

  // ---------- following the ads ----------
  async function report(job, f, d) {
    // Fully automatic posting: the result of the TikTok step (user, 2026-12-01).
    if (f.done && f.waitPost) {
      const t = d.tiktok || {};
      // TikTok results are sent once, by watchAllTikTok (user, 2026-12-02: the message came twice).
      if (['scheduled', 'drafted', 'filled', 'error'].includes(t.status) || t.scheduled) { f.waitPost = false; save(); return; }
      if (t.status === 'scheduled' || t.scheduled) { f.waitPost = false; save(); return say(f.chat, `📅 <b>${esc(titleOf(job, d))}</b> is scheduled on TikTok for ${esc(t.date || '')} ${esc(t.time || '')}.`); }
      if (t.status === 'drafted') { f.waitPost = false; save(); return say(f.chat, `📝 <b>${esc(titleOf(job, d))}</b> is saved as a TikTok draft (link "Bili na dito >>>", AI label on, reuse of content off). Add the music and schedule it in TikTok Studio → Drafts${t.date ? ` (planned: ${esc(t.date)} ${esc(t.time)})` : ''}.`); }
      if (t.status === 'filled') { f.waitPost = false; save(); return say(f.chat, `⚠️ <b>${esc(titleOf(job, d))}</b>: TikTok did not schedule it (${esc(t.summary || 'unknown reason')}).`); }
      if (t.status === 'error') { f.waitPost = false; save(); return say(f.chat, `⚠️ <b>${esc(titleOf(job, d))}</b>: TikTok scheduling failed: ${esc(t.summary || 'see the studio')}`); }
      return;
    }
    const chat = f.chat;
    const btn = (rows) => kb(rows);
    // Only the ad being made now is announced (user, 2026-12-02: no "number N in line" for every ad).
    if (d.status === 'queued') return;
    if (d.status === 'running' && !f.announced) { f.announced = true; save(); return say(chat, `🎬 Now making <b>${esc(titleOf(job, d))}</b>.`); }
    // A Retry button on every stop (user, 2026-12-02): it resumes where it stopped (no credits spent twice).
    if (d.status === 'error' || d.status === 'failed') { f.announced = false; save(); await sendPromptShots(chat, job, true); /* 2026-12-05, user: show the screenshot */ return say(chat, `⚠️ <b>${esc(titleOf(job, d))}</b>: ${esc(d.message || 'stopped with an error')}`, kb([[{ text: '🔁 Retry', callback_data: `rt:${job}` }]])); }
    if (d.status === 'waiting' && d.stage === 'review-plan') {
      const lines = (d.plan?.clips || []).map((c, i) => `<b>Clip ${i + 1}</b>${c.beat ? ` (${esc(c.beat)})` : ''}\n${esc(c.dialogue ? `🗣️ ${c.dialogue}` : (Array.isArray(c.shots) && c.shots.length ? c.shots.map((x) => x.action).join(' / ') : c.action || ''))}`);
      return say(chat, [`📝 <b>Plan for ${esc(titleOf(job, d))}</b>`, '', ...lines, '', 'Approving starts the Flow clips (spends credits).'].join('\n'),
        btn([[{ text: '✅ Approve plan', callback_data: `a:${job}:approve` }, { text: '✏️ Change', callback_data: `a:${job}:redo` }]]));
    }
    const rc = /^review-clip(\d)$/.exec(d.stage || '');
    if (d.status === 'waiting' && rc) {
      const c = d.clips?.find((x) => x.n === Number(rc[1]));
      const speech = c?.speech && !c.speech.ok ? `\n⚠️ Speech check: ${esc((c.speech.problems || []).join('; '))}` : '';
      await sendPromptShots(chat, job, true); // 2026-12-05, user: show the screenshot
      return sendFile(chat, 'sendVideo', 'video', local(c?.video), `🎬 <b>${esc(titleOf(job, d))}</b>: clip ${rc[1]}${speech}`,
        btn([[{ text: `✅ Approve clip ${rc[1]}`, callback_data: `a:${job}:approve` }, { text: '🔁 Redo', callback_data: `a:${job}:redo` }]]));
    }
    if (d.status === 'waiting' && d.stage === 'pick-thumb') {
      for (const t of d.thumbs || []) await sendFile(chat, 'sendPhoto', 'photo', local(t.img), `Thumbnail ${t.k}: ${esc(t.title || '')}`);
      return say(chat, '<b>Pick a thumbnail</b>', btn([(d.thumbs || []).map((t) => ({ text: `#${t.k}`, callback_data: `a:${job}:thumb:${t.k}` }))]));
    }
    if (d.stage === 'done' || d.status === 'done') {
      const cap = d.caption ? `\n\n${esc(d.caption.caption || '')}\n${esc((d.caption.hashtags || []).join(' '))}` : '';
      await sendPromptShots(chat, job); // 2026-12-05, user: show the screenshots
      // 2026-12-05, user: "send it here.. add the approve, redo and cancel button": daily / dance / exercise
      // videos (kind creator with a daily date) get Approve too, and every finished video gets Cancel.
      // Buttons only where they do something (user, 2026-12-06): product ads Approve / Redo / Cancel;
      // daily, dance and exercise posts schedule by themselves (Redo / Cancel); a brief video is never
      // posted (Redo only).
      const wj = readJob(job, 'web.json', {});
      const isDaily = !!(d.daily?.date || wj.daily?.date), isBrief = !!wj.brief;
      const when = isDaily ? (wj.sandwichMiddle ? '2 hours after ad 1 of its sandwich' : `${esc((wj.daily || d.daily).date)} ${esc((wj.daily || d.daily).time || '')}`) : '';
      const head = isBrief ? `✅ <b>${esc(titleOf(job, d))}</b> is done. It is not posted: submit it in TikTok One yourself.`
        : isDaily ? `✅ <b>${esc(titleOf(job, d))}</b> is done. It is scheduled on TikTok by itself (${when}). Cancel stops it.`
        : `✅ <b>${esc(titleOf(job, d))}</b> is done.${wj.adStyleName ? ` 🎨 Style: <b>${esc(wj.adStyleName)}</b>.` : ''} Tap Approve to post it (3 hours after the last post).`; // style in the notice only, never in the TikTok caption (user, 2026-12-08)
      const rows = isBrief ? [[{ text: '🔁 Redo / change', callback_data: `rd:${job}` }]]
        : isDaily ? [[{ text: '🔁 Redo / change', callback_data: `rd:${job}` }, { text: '✖️ Cancel', callback_data: `pc:${job}` }]]
        : [[{ text: '✅ Approve for posting', callback_data: `pa:${job}` }], [{ text: '🔁 Redo / change', callback_data: `rd:${job}` }, { text: '✖️ Cancel', callback_data: `pc:${job}` }]];
      await sendFile(chat, 'sendVideo', 'video', local(d.final), `${head}${cap}`, kb(rows));
      f.done = true; f.waitPost = !!readJob(job, 'web.json', {}).autoPost; save();
    }
  }
  // ---------- /fix requests and the Claude usage limit (user, 2026-12-05) ----------
  // No reply while it works (user, 2026-12-06: "no need to reply on each command, i can just wait for the
  // result"): a 👍 reaction on the request; only the result is sent.
  let replyRun = null;
  // Every TikTok post of one day: videos (jobs/*: web.json tiktok first, else state.json tiktok), photo
  // sets (characters/*/images/*/status.json) and daily posts of that day still being made.
  function scheduleFor(day) {
    const rows = [], seenJobs = new Set();
    const fmt12 = (t) => { const [h, m] = t.split(':').map(Number); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`; };
    const iconOf = (w) => w.dance ? '💃' : /^Exercise/i.test(w.title || '') ? '💪' : /^Nature/i.test(w.title || '') ? '🌿' : w.daily ? '🏡' : w.kind === 'creator' ? '🎬' : '🛍️';
    for (const job of fs.readdirSync(path.join(root, 'jobs'))) {
      const w = readJob(job, 'web.json', {}), st = readJob(job, 'state.json', {});
      const t = w.tiktok?.date ? w.tiktok : st.tiktok;
      if (t?.date !== day || !t.time) continue;
      seenJobs.add(job);
      const when = Date.parse(`${day}T${t.time}:00`);
      const ok = t.status === 'scheduled' || st.tiktok?.scheduled;
      const status = w.tiktok?.removed ? '❌ removed by TikTok' : t.status === 'error' && !ok ? `⚠️ ${String(t.summary || 'failed').slice(0, 80)}` : ['queued', 'filling', 'checking'].includes(t.status) ? '⏳ being scheduled' : ok ? (when < Date.now() ? '✅ posted' : '🕒 scheduled') : '⏳ waiting';
      const name = w.title || w.product?.name || w.productName || job;
      rows.push({ t: t.time, line: `${fmt12(t.time)} ${iconOf(w)} ${esc(String(name).slice(0, 50))} (${esc(job.replace(/^.*-(v\d+)$/, '$1'))}): ${status}` });
    }
    const chars = path.join(root, 'characters');
    for (const id of fs.existsSync(chars) ? fs.readdirSync(chars) : []) {
      const imgs = path.join(chars, id, 'images');
      for (const slug of fs.existsSync(imgs) ? fs.readdirSync(imgs) : []) {
        const s = readJ(path.join(imgs, slug, 'status.json'), {}), t = s.tiktok;
        if (t?.date !== day || !t.time) continue;
        const when = Date.parse(`${day}T${t.time}:00`);
        const status = t.status === 'scheduled' ? (when < Date.now() ? '✅ posted' : '🕒 scheduled') : t.status === 'error' ? `⚠️ ${String(t.error || 'failed').slice(0, 80)}` : '⏳ being scheduled';
        rows.push({ t: t.time, line: `${fmt12(t.time)} 📸 ${esc(String(s.title || slug).slice(0, 50))} (3 photos): ${status}` });
      }
      for (const it of readJ(path.join(chars, id, 'daily.json'), { items: [] }).items || []) {
        if ((it.postAt?.date || it.date) !== day || seenJobs.has(it.job) || it.slug || it.status !== 'making') continue;
        rows.push({ t: it.time, line: `${fmt12(it.time)} 🎬 ${esc(it.activity || it.period)}: being made (time may move)` });
      }
    }
    if (!rows.length) return `📅 <b>${day}</b>: nothing scheduled.`;
    rows.sort((a, b) => a.t.localeCompare(b.t));
    return `📅 <b>TikTok posts for ${day}</b> (${rows.length})\n${rows.map((r) => r.line).join('\n')}`;
  }
  // Daily auto replies (user, 2026-12-06: "auto reply to 10 or 20 comments everyday ... if nothing to
  // reply, just skip"): config replies.times (default 10:00, 14:00, 18:00, 21:00), replies.perRun
  // (default 5); replies.auto false turns it off. A run waits (up to 1 hour) while TikTok is posting;
  // the bot writes only when a reply was sent or the run failed.
  function autoReplyTick() {
    const rc = readJ(path.join(root, 'config.json'), {}).replies || {};
    if (rc.auto === false || replyRun || !state.chats[0]) return;
    const now = new Date(), pad = (x) => String(x).padStart(2, '0');
    const day = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
    state.autoReply ||= {};
    for (const t of rc.times || ['10:00', '14:00', '18:00', '21:00']) {
      const due = Date.parse(`${day}T${t}:00`);
      if (now < due || now - due > 3600e3 || state.autoReply[t] === day) continue;
      if (!studioSafe()) return; // TikTok busy: try again next minute
      state.autoReply[t] = day; save();
      log(`auto reply ${t}`);
      return runReply(state.chats[0], Math.max(1, Math.min(10, Number(rc.perRun) || 5)), null, true);
    }
  }
  setInterval(() => { try { autoReplyTick(); } catch (e) { log(`auto reply: ${e.message}`); } }, 60000).unref?.();
  async function runReply(chat, n, msgId, auto = false) {
    if (msgId) await call('setMessageReaction', { chat_id: chat, message_id: msgId, reaction: [{ type: 'emoji', emoji: '👍' }] }).catch(() => {});
    const { spawn } = await import('node:child_process');
    let out = '';
    replyRun = spawn(process.execPath, ['src/comments.mjs', 'reply', String(n)], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
    replyRun.stdout.on('data', (b) => { out += b; });
    replyRun.stderr.on('data', (b) => { out += b; });
    replyRun.on('exit', async () => {
      replyRun = null;
      let r = null;
      try { r = JSON.parse((out.match(/RESULT: (.*)/) || [])[1]); } catch {}
      if (!r) return say(chat, `⚠️ <b>Comment replies failed</b>: ${esc(Array.from((out.match(/ERROR: (.*)/) || [])[1] || 'see the studio log').slice(0, 300).join(''))}`);
      if (auto && !r.done.some((d) => d.sent)) return; // nothing new: skipped quietly
      if (!r.done.length) return say(chat, `💬 ${esc(r.note || 'No new comments to answer.')}`);
      // Cut by characters, not UTF-16 units: a cut emoji made Telegram refuse the message (2026-12-06).
      const cut = (t, n) => Array.from(String(t)).slice(0, n).join('');
      const q = (d) => esc(cut(d.comment || 'sticker', 60));
      const lines = r.done.map((d) => d.skipped ? `• 🚫 <b>${esc(d.user)}</b>: "${q(d)}" skipped (${esc(d.why || 'not safe to answer')})`
        : d.sent ? `• ❤️ <b>${esc(d.user)}</b>: "${q(d)}"\n   ↳ ${esc(d.reply)}`
        : `• ⚠️ <b>${esc(d.user)}</b>: not sent (${esc(d.error || 'unknown')})`);
      return say(chat, `💬 <b>${auto ? 'Auto-replied' : 'Replied'} to ${r.done.filter((d) => d.sent).length} of ${r.done.length} comment(s)</b>\n${lines.join('\n')}`);
    });
  }
  // Niche watching (user, 2026-12-06): scan saves videos + a suggested comment and asks for approval;
  // with config niche.auto true it also runs by itself 2 times a day at random times (9:00-22:00), and
  // posts comments on its own only if niche.autoComment is true (few a day). Default: waits for approval.
  // Auto schedule (user, 2026-12-07: "reacting and commenting doesnt have to have my approval first as long
  // as finishes the video first; maybe 2 or 3 only in the morning, different time. same with afternoon &
  // evening"). Then (2026-12-07: "why is it always searching? search only at the start - then scroll down"):
  // ONE session per slot at a random time; it searches once, scrolls through 6-10 videos, watches each
  // fully, and likes + comments on only 2-3 of them, without asking.
  function nicheTick() {
    const nc = readJ(path.join(root, 'config.json'), {}).niche || {};
    if (nc.auto !== true || replyRun || !state.chats[0]) return;
    const now = new Date(), pad = (x) => String(x).padStart(2, '0');
    const day = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
    state.nicheAuto ||= {};
    if (state.nicheAuto.day !== day || state.nicheAuto.v !== 3) {
      const slots = [[7 * 60, 11 * 60 + 30], [12 * 60 + 30, 17 * 60], [18 * 60, 22 * 60]];
      const times = [];
      for (const [a, b] of slots) {
        const n = 1;
        let ms = [];
        for (let tries = 0; tries < 200; tries++) {
          ms = Array.from({ length: n }, () => a + Math.floor(Math.random() * (b - a))).sort((x, y) => x - y);
          if (ms.every((m, i) => !i || m - ms[i - 1] >= 40)) break;
        }
        times.push(...ms.map((m) => `${pad(Math.floor(m / 60))}:${pad(m % 60)}`));
      }
      state.nicheAuto = { v: 3, day, times, ran: [] }; save();
      log(`niche auto times today: ${times.join(', ')}`);
    }
    for (const t of state.nicheAuto.times) {
      const due = Date.parse(`${day}T${t}:00`);
      if (now < due || now - due > 3600e3 || state.nicheAuto.ran.includes(t)) continue;
      if (!studioSafe()) return;
      state.nicheAuto.ran.push(t); save();
      return runNiche(state.chats[0], 1, null, true);
    }
  }
  setInterval(() => { try { nicheTick(); } catch (e) { log(`niche: ${e.message}`); } }, 60000).unref?.();
  // Outfit-change videos (/outfits): report each set once when it is done or stopped.
  async function outfitReport() {
    // Every outfit set (started here, in the studio or by a script); one without a chat goes to the main chat.
    state.outfitSets ||= {};
    const cdir = path.join(root, 'characters');
    for (const id of fs.existsSync(cdir) ? fs.readdirSync(cdir) : []) {
      const idir = path.join(cdir, id, 'images');
      for (const slug of fs.existsSync(idir) ? fs.readdirSync(idir).filter((x) => /^outfits-\d+$/.test(x)) : []) {
        if (!state.outfitSets[slug] && state.chats[0] && !['done', 'error'].includes(readJ(path.join(idir, slug, 'set.json'), {}).state)) { state.outfitSets[slug] = { chat: state.chats[0], id }; save(); }
      }
    }
    for (const [slug, o] of Object.entries(state.outfitSets)) {
      if (o.sent) continue;
      const set = readJ(path.join(root, 'characters', o.id, 'images', slug, 'set.json'), null);
      if (!set) continue;
      if (set.partError && o.partError !== set.partError) { o.partError = set.partError; save(); await say(o.chat, `⚠️ <b>Outfit video</b>: one look's clip stopped (${esc(set.partError)}). Press Retry on it in the studio; the video is joined when every clip is done.`); }
      if (set.state === 'error') { o.sent = true; save(); await say(o.chat, `⚠️ <b>Outfit video failed</b>: ${esc(set.error || 'see the studio')}`); continue; }
      if (set.state !== 'done' || !set.final || !fs.existsSync(set.final)) continue;
      o.sent = true; save();
      const looks = (set.parts || []).map((x, i) => `${i + 1}. ${esc(x.product)}${x.variant ? ` (${esc(x.variant)})` : ''}`).join('\n');
      await sendFile(o.chat, 'sendVideo', 'video', set.final, `👗 <b>Outfit-change video</b> (${set.seconds || ''}s, no music):
${looks}
Not posted.`);
    }
  }
  setInterval(() => { outfitReport().catch((e) => log(`outfits: ${e.message}`)); }, 30000).unref?.();
  async function runNiche(chat, n, msgId, auto = false, postId = '', q = '') {
    if (msgId) await call('setMessageReaction', { chat_id: chat, message_id: msgId, reaction: [{ type: 'emoji', emoji: '👍' }] }).catch(() => {});
    const { spawn } = await import('node:child_process');
    let out = '';
    const args = postId ? ['src/niche.mjs', 'post', postId] : ['src/niche.mjs', 'scan', String(n), ...(auto ? ['--auto'] : []), ...(q ? ['--q', q] : [])];
    const proc = spawn(process.execPath, args, { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
    replyRun = proc; proc.niche = true;
    // Cancel button while it watches (user, 2026-12-06: "add a cancel button - just in case i want cancel the watching").
    if (!postId && !auto) await say(chat, `👀 Watching TikTok${q ? ` for "${esc(q)}"` : ''}… I send the videos with a suggested comment when done.`, kb([[{ text: '🛑 Cancel watching', callback_data: 'nc:stop' }]]));
    proc.stdout.on('data', (b) => { out += b; });
    proc.stderr.on('data', (b) => { out += b; });
    proc.on('exit', async () => {
      if (replyRun === proc) replyRun = null;
      if (proc.cancelled) return;
      let r = null;
      try { r = JSON.parse((out.match(/RESULT: (.*)/) || [])[1]); } catch {}
      // A captcha stops the auto runs for the rest of the day (the bot never solves it).
      if (!r && auto && /captcha/i.test(out) && state.nicheAuto) { state.nicheAuto.ran = [...state.nicheAuto.times]; save(); }
      if (!r) return say(chat, `⚠️ <b>Niche watching failed</b>${auto && /captcha/i.test(out) ? ' (auto runs paused until tomorrow)' : ''}:${esc(Array.from((out.match(/ERROR: (.*)/) || [])[1] || 'see the studio log').slice(0, 300).join(''))}`);
      if (postId) return say(chat, r.item?.status === 'posted' ? '✅ Comment posted.' : `💬 ${esc(r.note || 'Nothing posted.')}`);
      if (!r.found.length) { if (!auto) await say(chat, '👀 I watched but found no niche video to save this time.'); return; }
      for (const it of r.found) {
        const head = `👀 <b>${esc(it.author)}</b>${it.liked ? ' ❤️ liked' : ''}\n${esc(Array.from(it.caption).slice(0, 120).join(''))}\n${esc(it.url)}`;
        if (it.status === 'posted') { await say(chat, `${head}\n✅ Commented: ${esc(it.comment)}`); continue; }
        if (!it.comment) { await say(chat, `${head}\nSaved (no comment written).`); continue; }
        await say(chat, `${head}\n💬 Suggested comment:\n<b>${esc(it.comment)}</b>`, kb([[{ text: '✅ Approve & post', callback_data: `nc:ok:${it.id}` }, { text: '❌ Skip', callback_data: `nc:no:${it.id}` }]]));
      }
    });
  }
  async function sendFix(chat, want, msgId) {
    let r;
    // One Claude session per /fix chat: the first message starts it, the next ones continue it.
    const fc = state.fixConvo?.[chat];
    const convo = fc ? { id: fc.id, turn: fc.turns } : undefined;
    try { r = await api('/api/fix', { text: want, from: String(chat), ...(convo ? { convo } : {}) }); } catch (e) { return say(chat, `Could not send the fix request: ${esc(e.message)}`); }
    if (fc) { fc.turns++; fc.at = Date.now(); }
    state.fixChat ||= {}; state.fixChat[r.id] = chat; save();
    if (msgId) await call('setMessageReaction', { chat_id: chat, message_id: msgId, reaction: [{ type: 'emoji', emoji: '👍' }] }).catch(() => {});
  }
  // Same rule as the manual safe check: no clip being made or redone, no TikTok upload being filled.
  function studioSafe() {
    for (const job of fs.readdirSync(path.join(root, 'jobs'))) {
      const w = readJob(job, 'web.json', {});
      if (w.status === 'running' && (/^clip\d|^redo/.test(w.stage || '') || /Fixing the prompt/.test(w.message || ''))) return false;
      if (w.tiktok?.status === 'filling') return false;
    }
    return true;
  }
  let restartPending = false;
  async function watchFix() {
    state.fixSeen ||= {};
    const dir = path.join(root, 'fix-requests');
    let files = []; try { files = fs.readdirSync(dir).filter((f) => f.endsWith('.json')); } catch {}
    for (const f of files) {
      const r = readJ(path.join(dir, f), {});
      if (!r.id || !['done', 'failed', 'limit'].includes(r.status) || state.fixSeen[r.id]) continue;
      state.fixSeen[r.id] = true; save();
      const chat = Number(state.fixChat?.[r.id] || r.from) || state.chats[0];
      if (!chat) continue;
      const head = r.status === 'done' ? (r.changed?.length ? '✅ <b>Fix done</b>' : 'ℹ️ <b>No code changed</b>') : r.status === 'limit' ? '⏳ <b>Fix not made: Claude usage limit</b>' : '⚠️ <b>Fix failed</b>';
      // No file names or code in the result (user, 2026-12-06: "no need also to display the files").
      const plain = String(r.report || '').split(/\r?\n/).map((x) => x.replace(/^#+\s*/, '').replace(/\*\*/g, '').trim()).filter((x) => x && !/`|\.(m?js|cjs|json|md|css|html)\b|[\\/][\w.-]+[\\/]|^(files?|changed files?)\s*:/i.test(x)).slice(0, 6).join('\n');
      // In a /fix chat (2026-12-08) the answer reads like a reply, and the chat stays open.
      const inChat = r.convo?.id && state.fixConvo?.[chat]?.id === r.convo.id;
      const top = inChat ? (r.status === 'done' ? (r.changed?.length ? '🛠️ <b>Done</b>' : '🛠️') : head) : `${head}: ${esc(r.text.slice(0, 80))}`;
      await say(chat, `${top}${plain ? `\n${esc(plain.slice(0, 1500))}` : ''}${r.broken?.length ? '\nThe change broke the studio, so I put the old code back.' : ''}${r.restart ? '\n🔄 The studio restarts by itself when no clip or upload is running.' : ''}${inChat ? '\n<i>Fix chat on: reply here, or say stop.</i>' : ''}`, inChat ? kb([[{ text: 'Stop', callback_data: 'fx:stop' }]]) : undefined);
      if (r.restart) restartPending = true;
    }
    // Restart only when nothing unsafe runs and no other fix is running; studio-loop.cmd starts it again.
    if (restartPending && studioSafe() && !files.some((f) => readJ(path.join(dir, f), {}).status === 'running')) {
      restartPending = false;
      log('restarting to load a /fix change');
      saveSessions(); save();
      setTimeout(() => process.exit(0), 1500);
    }
  }
  // Daily posts held back by a serious clip-check problem (server.mjs dailyTick), told once each.
  async function watchHeld() {
    state.heldSeen ||= {};
    const cd = path.join(root, 'characters');
    for (const id of fs.existsSync(cd) ? fs.readdirSync(cd) : []) {
      for (const x of readJ(path.join(cd, id, 'daily.json'), { items: [] }).items || []) {
        const key = x.job || x.slug;
        if (x.status !== 'held' || !key || state.heldSeen[key]) continue;
        state.heldSeen[key] = true; save();
        for (const chat of state.chats.slice(0, 1)) await say(chat, `✋ <b>Daily post not scheduled</b>: ${esc(x.job ? titleOf(x.job) : x.activity)} (${esc(x.date)} ${esc(x.time)}).\n${esc(x.error || '')}\nCheck it in the studio; Resume or redo the clip if you want it posted.`);
      }
      // Failed daily posts are told once too (user, 2026-12-05: "its almost 10minutes and no notification
      // is sent": a /daily photo set failed in Flow and the bot said nothing). Only ones made in the last
      // 6 hours, so older failures are not all sent at once.
      state.dailyErrSeen ||= {};
      for (const x of readJ(path.join(cd, id, 'daily.json'), { items: [] }).items || []) {
        const key = x.job || x.slug;
        if (x.status !== 'error' || !key || state.dailyErrSeen[key]) continue;
        state.dailyErrSeen[key] = true; save();
        if (!(Date.now() - Date.parse(x.createdAt || 0) < 6 * 3600e3)) continue;
        for (const chat of state.chats.slice(0, 1)) await sendPromptShots(chat, x.job, true); // 2026-12-05, user: show the screenshot
        for (const chat of state.chats.slice(0, 1)) await say(chat, `⚠️ <b>Daily post failed</b>: ${esc(x.job ? titleOf(x.job) : x.activity)} (${esc(x.date)} ${esc(x.time)}).\n${esc(x.error || 'see the studio')}\nNothing was posted on TikTok. Resume it in the studio, or tap /daily to make a new one.`);
      }
    }
  }
  async function watchLimit() {
    const l = readJ(path.join(root, 'web', 'claude-limit.json'), null);
    if (!l?.at || state.limitSeen === l.at) return;
    state.limitSeen = l.at; save();
    if (Date.now() - Date.parse(l.at) > 6 * 3600e3) return;
    state.limitAuto = { at: l.at, resetAt: resetTime(l), done: false }; save();
    const msg = `⛔ <b>Claude ${esc(l.which)} limit reached</b>${l.reset ? `. It resets ${esc(l.reset)}` : ''}.\nVideos it stopped continue by themselves after the reset. Tap Continue now if it already reset.`;
    for (const chat of state.chats) await say(chat, msg, kb([[{ text: '▶️ Continue now', callback_data: 'lc:go' }]]));
  }
  // When the limit resets: the reset text ("3pm (Asia/Manila)", "Dec 8, 3pm") at its next time after the
  // limit, else 5 hours (5-hour limit) or 24 hours later.
  function resetTime(l) {
    const at = Date.parse(l.at) || Date.now();
    const m = /(\d{1,2})(?::(\d\d))?\s*(am|pm)/i.exec(l.reset || '');
    if (m) {
      const d = new Date(at); d.setHours((Number(m[1]) % 12) + (/pm/i.test(m[3]) ? 12 : 0), Number(m[2] || 0), 0, 0);
      while (d.getTime() <= at) d.setDate(d.getDate() + 1);
      return d.getTime();
    }
    return at + (l.which === '5-hour' ? 5 : 24) * 3600e3;
  }
  // Videos (and /fix requests) the limit stopped go on (user, 2026-12-06: "auto continue or continue
  // button"). Only the ones that stopped for Claude after the limit hit; Resume never spends credits twice.
  async function continueAfterLimit(chat, manual = false) {
    const la = state.limitAuto || {};
    const since = (Date.parse(state.limitSeen || 0) || Date.now() - 6 * 3600e3) - 15 * 60e3;
    const stopped = [];
    for (const job of fs.readdirSync(path.join(root, 'jobs'))) {
      const w = readJob(job, 'web.json', {});
      if (!['error', 'failed'].includes(w.status)) continue;
      let t = 0; try { t = fs.statSync(path.join(root, 'jobs', job, 'web.json')).mtimeMs; } catch {}
      if (t < since || !/limit|claude could not|usage|rate|overloaded/i.test(w.message || '')) continue;
      try { await api(`/api/jobs/${job}/resume`, {}); stopped.push(titleOf(job)); } catch (e) { log(e.message); }
    }
    let fixes = 0;
    const dir = path.join(root, 'fix-requests');
    for (const f of fs.existsSync(dir) ? fs.readdirSync(dir).filter((x) => x.endsWith('.json')) : []) {
      const r = readJ(path.join(dir, f), {});
      if (r.status !== 'limit' || r.retried) continue;
      try { const n = await api('/api/fix', { text: r.text, from: r.from || String(chat || ''), ...(r.convo ? { convo: r.convo } : {}) }); state.fixChat ||= {}; state.fixChat[n.id] = Number(r.from) || chat; fs.writeFileSync(path.join(dir, f), JSON.stringify({ ...r, retried: n.id }, null, 2)); fixes++; } catch (e) { log(e.message); }
    }
    la.done = true; state.limitAuto = la; save();
    const to = chat || state.chats[0];
    if (!to) return;
    if (!stopped.length && !fixes) return manual ? say(to, 'Nothing to continue: no video was stopped by the limit.') : undefined;
    return say(to, `▶️ ${manual ? 'Continuing' : 'Limit reset: continuing'} ${stopped.length} video${stopped.length === 1 ? '' : 's'}${fixes ? ` and ${fixes} fix request${fixes === 1 ? '' : 's'}` : ''}${stopped.length ? `:\n${stopped.slice(0, 10).map((x) => `• ${esc(x)}`).join('\n')}` : '.'}`);
  }
  async function watchLimitReset() {
    const la = state.limitAuto;
    if (!la || la.done || !la.resetAt || Date.now() < la.resetAt + 5 * 60e3) return;
    await continueAfterLimit(null, false);
  }

  async function watch() {
    for (;;) {
      // The middle video of a sandwich is started by the studio, not the bot; follow it too, so a stop gets
      // the Retry button (user, 2026-12-08: "i am unable to retry it here. there is no button").
      try {
        for (const j of fs.readdirSync(path.join(root, 'jobs'))) {
          if (state.jobs[j] || !state.chats[0]) continue;
          const w = readJob(j, 'web.json', {});
          if (w.sandwichMiddle && w.status !== 'done' && Date.now() - Date.parse(w.updatedAt || 0) < 2 * 86400e3) { state.jobs[j] = { chat: state.chats[0], seen: '' }; save(); }
        }
      } catch {}
      for (const [job, f] of Object.entries(state.jobs)) {
        if (f.done && !f.waitPost) continue;
        try {
          const d = await api(`/api/jobs/${job}`);
          const key = `${d.tiktok?.status || ''}|${d.stage}|${d.status}|${d.finalAt || ''}|${(d.clips || []).map((c) => c.video).join(',')}`;
          if (key === f.seen) continue;
          f.seen = key; save();
          await report(job, f, d);
        } catch (e) { if (/not found/.test(e.message)) { delete state.jobs[job]; save(); } }
      }
      await watchPhotoSets().catch((e) => log('photos:', e.message));
      await watchProdPhotos().catch((e) => log('prod photos:', e.message));
      await watchAllTikTok().catch((e) => log('tiktok:', e.message));
      await watchSocial().catch((e) => log('social:', e.message));
      await watchLinkDue().catch((e) => log('links:', e.message));
      await watchFix().catch((e) => log('fix:', e.message));
      await watchLimit().catch((e) => log('limit:', e.message));
      await watchLimitReset().catch((e) => log('limit reset:', e.message));
      await watchHeld().catch((e) => log('held:', e.message));
      await sleep(10000);
    }
  }

  async function poll() {
    for (;;) {
      try {
        const ups = await call('getUpdates', { offset: state.offset, timeout: 50, allowed_updates: ['message', 'callback_query'] });
        for (const u of ups) {
          state.offset = u.update_id + 1; save();
          try { if (u.message) await onMessage(u.message); else if (u.callback_query) await onCallback(u.callback_query); }
          catch (e) { log('handler:', e.message); }
        }
      } catch (e) {
        log('poll:', e.message.replace(token, '***'));
        await sleep(/Unauthorized|Not Found/.test(e.message) ? 600000 : 5000); // a bad token: stop hammering
      }
    }
  }
  // Grouped and alphabetical per group (user, 2026-12-06): Product Ads, Character Posts, then the rest.
  call('setMyCommands', { commands: [
    { command: 'addproduct', description: '🛍️ Ads · Add a product: its link or photos' },
    { command: 'batch', description: '🛍️ Ads · Ads of one product, one per colour (default 10)' },
    { command: 'delayed_ads', description: '🛍️ Ads · Ads without a product link (link later)' },
    { command: 'products', description: '🛍️ Ads · Your product list and colours' },
    { command: 'sandwich', description: '🛍️ Ads · 2 ads of one product + a post between' },
    { command: 'brief', description: '👩 Posts · A video from a brand brief (TikTok One)' },
    { command: 'daily', description: '👩 Posts · Daily-life videos, one a day' },
    { command: 'dance', description: '👩 Posts · Dance videos, one a day' },
    { command: 'exercise', description: '👩 Posts · Workout videos, one a day' },
    { command: 'nature', description: '👩 Posts · Nature escape videos, one a day' },
    { command: 'reply', description: '👩 Posts · Like and reply to new comments (/reply 2)' },
    { command: 'styleads', description: '🎨 Ads · 5 ads of one product, 5 different styles' },
    { command: 'style', description: '🎨 Ads · Ad style: auto, UGC, cinematic, problem-solution...' },
    { command: 'outfits', description: '👗 Posts · Outfit-change video from your past outfits (/outfits 6)' },
    { command: 'niche', description: '👩 Posts · Search niche videos, suggest a comment (/niche 2 ootd pinay)' },
    { command: 'cancel', description: '⚙️ Stop the current setup' },
    { command: 'fix', description: '⚙️ Ask for a fix or change in this app' },
    { command: 'help', description: '⚙️ All commands' },
    { command: 'redo', description: '⚙️ Change a finished video' },
    { command: 'today', description: '⚙️ TikTok posts scheduled today' },
  ] }).catch(() => {});
  poll(); watch();
  return { pairCode: () => pairCode };
}
