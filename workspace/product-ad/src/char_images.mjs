// Still images of a character for one video idea, made in Google Flow's Image mode (Nano Banana
// Pro, 0 credits) with the character photo attached as the reference.
//
// Usage: node src/char_images.mjs <characterId> <slug> [--account accN]
// Reads characters/<id>/images/<slug>/request.json:
//   { "photo": "<character or look photo>", "aspect": "9:16", "model": "Nano Banana Pro",
//     "prompts": ["...", "..."] }
// Saves each image as characters/<id>/images/<slug>/img-<stamp>-<k>.(jpg|png|webp) and adds it to
// images.json { items: [{ file, prompt, at, account }] }. A refused prompt skips that image only.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { ROOT, loadConfig, loadLedger, saveLedger, markNewUi, readJson, writeJson } from './state.mjs';
import { loadCharacter, saveCharacter, buildImagePrompt } from './creator.mjs';
import { attach } from './chrome.mjs';
import * as F from './flow.mjs';
import { assetName } from './naming.mjs';
import { watermarkPhoto } from './media.mjs';
import { lockBuild } from './build.mjs';

const log = (...m) => console.log(`[${new Date().toLocaleTimeString()}]`, ...m);
const die = (m) => { console.error(`ERROR: ${m}`); process.exit(1); };

const [charId, slug, ...rest] = process.argv.slice(2);
if (!charId || !slug) die('usage: node src/char_images.mjs <characterId> <slug> [--account accN]');
const forced = rest.includes('--account') ? rest[rest.indexOf('--account') + 1] : null;
const cfg = loadConfig();
const ch = loadCharacter(charId);
if (!ch) die(`character "${charId}" not found`);
const dir = path.join(ROOT, 'characters', charId, 'images', slug);
const req = readJson(path.join(dir, 'request.json'), null);
if (!req?.prompts?.length) die('request.json with "prompts" is required');
if (!req.photo || !fs.existsSync(req.photo)) die(`character photo not found: ${req.photo}`);

// The character text the video prompts use (the look in use replaces look and outfit).
const lookEntry = req.look && req.look !== 'original' ? (ch.looks || []).find((l) => l.id === req.look) : null;
const profile = { ...(ch.profile || {}), ...(lookEntry?.profile?.look ? { look: lookEntry.profile.look } : {}), ...(lookEntry?.profile?.outfit ? { outfit: lookEntry.profile.outfit } : {}) };
if (req.outfit) profile.outfit = req.outfit; // the outfit the user picked for these images
if (ch.build && profile.look) profile.look = lockBuild(profile.look, ch.build); // body build always wins
if (ch.build && profile.outfit) profile.outfit = lockBuild(profile.outfit, ch.build, { add: false });
if (!profile.look || !profile.outfit) die('the character has no profile look/outfit yet');

// Same photo keeps its Flow name (<id>-photo1, the name the video clips use); a new look photo gets
// the next number, so it is uploaded to the project once and attached from the grid after that.
const ent = { assets: ch.assets || {} };
const photoName = assetName(ent, 'char', req.photo).replace(/^char-/, `${charId}-photo`);
ch.assets = ent.assets; saveCharacter(charId, ch);
const upload = path.join(dir, 'upload');
fs.mkdirSync(upload, { recursive: true });
const photo = path.join(upload, `${photoName}${path.extname(req.photo)}`);
fs.copyFileSync(req.photo, photo);

// Images cost 0 credits, so any working account will do: the character's own Flow projects
// first (the photo is already there), skipping accounts on the new agent-only Flow UI.
const ledger = loadLedger(cfg);
// An account that hit Flow's image limit is skipped for 12 hours (ledger imageLimit).
const limited = (id) => ledger[id]?.imageLimit && Date.now() - Date.parse(ledger[id].imageLimit) < 12 * 3600e3;
const usable = (id) => cfg.accounts.some((a) => a.id === id) && !ledger[id]?.newUi && !limited(id);
const atLimit = (page) => page.evaluate(() => /reached your usage limit/i.test(document.body.innerText)).catch(() => false);
const order = [forced, ...Object.keys(ch.projects || {}), ...cfg.accounts.map((a) => a.id)].filter((x, i, a) => x && a.indexOf(x) === i && usable(x));
if (!order.length) die('no usable Flow account');

const index = readJson(path.join(dir, 'images.json'), { items: [] });
const stamp = new Date().toISOString().replace(/\D/g, '').slice(0, 14);
let lastPage = null;
let made = 0, refused = 0, usedAspect = req.aspect || '9:16', chainRef = null;
// Extra references (sandwich sets: a frame of her product ad, so she looks the same adult woman).
const refFiles = (req.refs || []).filter((f) => fs.existsSync(f)).map((f, i) => { const to = path.join(upload, `${charId}-face-${stamp.slice(4)}-${i + 1}${path.extname(f)}`); fs.copyFileSync(f, to); return to; });
for (const accId of order) {
  let session;
  try {
    session = await attach(cfg, accId);
    const page = await F.openFlow(session.context, cfg);
    lastPage = page;
    const cur = loadCharacter(charId);
    cur.projects = cur.projects || {};
    if (!(cur.projects[accId] && await F.openProject(page, cur.projects[accId]))) {
      await F.newProject(page); cur.projects[accId] = page.url(); saveCharacter(charId, cur);
      log(`new Flow project for ${cur.name} in ${accId}`);
    }
    await F.renameProject(page, `${cur.name} (character)`).catch(() => false);
    log(`images in ${accId}, "${cur.name}" Flow project`);
    for (const [k, prompt] of req.prompts.entries()) {
      const no = k + 1;
      let tile;
      try {
        // An aspect Flow does not offer falls back to 9:16 (logged), instead of skipping the image.
        let aspect = req.aspect || '9:16', gen;
        try { gen = await F.generateImage(page, { model: req.model || 'Nano Banana Pro', aspect }); }
        catch (e) {
          if (!(e instanceof F.FlowError) || !/Setting ".*" not found/.test(e.message) || aspect === '9:16') throw e;
          log(`aspect ${aspect} not offered by Flow; using 9:16`);
          await page.keyboard.press('Escape').catch(() => {});
          aspect = '9:16'; gen = await F.generateImage(page, { model: req.model || 'Nano Banana Pro', aspect });
        }
        const { before } = gen;
        // "chain" (sandwich photo sets, user 2026-12-01): photos 2+ also get photo 1 as a reference,
        // so the place, the laundry and her clothes stay the same and only the angle changes.
        // Outfit-change videos (user, 2026-12-07): "refsPer" gives each image its own outfit reference (a frame
        // of her past ad in that outfit), attached right after her photo; "chainMode": "place" keeps image 1's
        // room, spot and framing while only the clothes change.
        const per = req.refsPer?.[k] && fs.existsSync(req.refsPer[k]) ? (() => { const to = path.join(upload, `${charId}-outfit-${stamp.slice(4)}-${no}${path.extname(req.refsPer[k])}`); fs.copyFileSync(req.refsPer[k], to); return [to]; })() : [];
        const attached = await F.attachIngredients(page, [photo, ...per, ...refFiles, ...(chainRef ? [chainRef] : [])]);
        log(`image ${no}: ${attached.join(', ')}`);
        usedAspect = aspect;
        const shape = aspect === '1:1' ? 'square photo' : aspect === '3:4' ? 'portrait 3:4 photo' : 'vertical';
        // "Any" outfit: request.json "outfits" gives each photo its own outfit (user, 2026-11-29).
        const own = req.outfits?.[k] ? { ...profile, outfit: ch.build ? lockBuild(req.outfits[k], ch.build, { add: false }) : req.outfits[k] } : profile;
        const sameSet = chainRef && req.chainMode === 'place'
          ? ' The last reference image shows the room: exactly the same room, the same spot, the same camera position, height, distance and framing, the same light, and she stands in the same place; only her clothes are different.'
          : chainRef ? ' Same person, exactly the same clothes and the same things as in the last reference image, at the same place, but the camera faces a different direction, so the background is what this prompt describes.' : '';
        const perLine = per.length ? ' The second reference image only shows the outfit to wear (copy the clothes, their colours, pattern and how they are layered and worn; never its place, light or pose).' : '';
        // A run tag keeps tile names unique: a stopped earlier run can leave a tile with the same prompt.
        // Product photo posts (user, 2026-12-08: "the photos are not the same as the result in videos - it changes
        // the face and adds acnes in her face. copy the prompt for the character like in the video"): request.json
        // "charLine" is her character text from the ad's video prompt, used instead of buildImagePrompt's
        // casual-photo text (its "skin texture and pores / sweat sheen" wording gave her spots).
        const text = req.charLine
          ? `${(prompt + perLine + sameSet).trim().replace(/\.?$/, '.')} ${req.charLine} Wearing ${own.outfit}. Realistic photo, natural daylight, ${shape}, no text or logos.`
          : buildImagePrompt(own, prompt + perLine + sameSet, { shape });
        await F.typePrompt(page, text + ` (ref ${stamp.slice(8)}-${no})`);
        tile = await F.startAndWaitImage(page, before);
        // Flow's daily image limit on this account (acc7, 2026-12-01): go on with the next account.
        if (await atLimit(page)) throw Object.assign(new Error(`${accId}: Flow image usage limit reached`), { limit: true });
      } catch (e) {
        if (e instanceof F.NewUiError || e.limit) throw e;
        if (!(e instanceof F.FlowError)) throw e;
        if (/different prompt/i.test(e.message)) refused++;
        log(`image ${no} skipped: ${e.message}`);
        await page.keyboard.press('Escape').catch(() => {});
        continue;
      }
      const name = `${charId}-${slug.slice(0, 24)}-${stamp.slice(8)}-${no}`;
      const final = (await F.renameTile(page, tile, name)) ? name : tile;
      const tmp = path.join(dir, `img-${stamp}-${no}.img`);
      await F.downloadTile(page, final, tmp);
      const head = fs.readFileSync(tmp).subarray(0, 4).toString('hex');
      const out = tmp.replace(/\.img$/, head.startsWith('ffd8') ? '.jpg' : head.startsWith('89504e47') ? '.png' : '.webp');
      fs.renameSync(tmp, out);
      // Watermarked copy for download and posting (user, 2026-11-29); the clean original stays the
      // Flow reference for videos, so the watermark never ends up inside a generated clip.
      let wmFile = null;
      try { const w = out.replace(/\.\w+$/, '-wm.jpg'); if (watermarkPhoto(out, w, cfg.watermark, ch.handle)) wmFile = path.basename(w); }
      catch (e) { log(`watermark skipped: ${String(e.message).split('\n')[0]}`); }
      index.items.push({ file: path.basename(out), ...(wmFile ? { wm: wmFile } : {}), prompt, aspect: usedAspect, at: new Date().toISOString(), account: accId, hash: createHash('sha1').update(fs.readFileSync(out)).digest('hex').slice(0, 10) });
      writeJson(path.join(dir, 'images.json'), index);
      made++;
      if (req.chain && !chainRef) {
        // Flow attaches by file name: give photo 1 a unique name so it is uploaded as a new reference.
        chainRef = path.join(upload, `${charId}-set-${stamp.slice(4)}${path.extname(out)}`);
        fs.copyFileSync(out, chainRef);
      }
      log(`image ${no} saved: ${path.basename(out)}`);
    }
    await session.browser.close().catch(() => {});
    break;
  } catch (e) {
    const hitLimit = e.limit || (lastPage && await atLimit(lastPage));
    await session?.browser.close().catch(() => {});
    if (e instanceof F.NewUiError) { markNewUi(ledger, accId); saveLedger(ledger); log(`${accId}: ${e.message}; trying the next account`); continue; }
    if (hitLimit) {
      (ledger[accId] ||= {}).imageLimit = new Date().toISOString(); saveLedger(ledger);
      log(`${accId}: Flow image usage limit reached; trying the next account`); continue;
    }
    die(e.message.split('\n')[0]);
  }
}
if (!made && refused) die("Flow's safety filter refused every prompt (\"try a different prompt\"). The character's profile text is sent with every image, so the profile wording is what it refuses.");
if (!made) die('no image was made (see the character log)');
log(`${made} of ${req.prompts.length} images made`);
