// Photos of a pet character (a purebred domestic animal), made in Google Flow's Image mode
// (Nano Banana Pro, 0 credits; generateImage refuses to run if Flow says it would cost credits).
// No reference image: the prompt is built from the pet's species, breed, sex, age and coat.
//
// Usage: node src/pet_photo.mjs <petId> [count] [--account accN]
// Saves pets/<id>/options/opt-<stamp>-<k>.(jpg|png|webp) and lists them in pets/<id>/options.json.
// The first image becomes pets/<id>/photo.* when the pet has no photo yet.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, loadConfig, loadLedger, saveLedger, markNewUi, readJson, writeJson } from './state.mjs';
import { attach } from './chrome.mjs';
import * as F from './flow.mjs';

const log = (...m) => console.log(`[${new Date().toLocaleTimeString()}]`, ...m);
const die = (m) => { console.error(`ERROR: ${m}`); process.exit(1); };

const [petId, countArg, ...rest] = process.argv.slice(2);
if (!petId) die('usage: node src/pet_photo.mjs <petId> [count] [--account accN]');
const forced = rest.includes('--account') ? rest[rest.indexOf('--account') + 1] : null;
const dir = path.join(ROOT, 'pets', petId);
const petFile = path.join(dir, 'pet.json');
const pet = readJson(petFile, null);
if (!pet) die(`pet "${petId}" not found`);
const count = Math.max(1, Math.min(4, Number(countArg) || 2));

// One still photo per prompt, each a different everyday pose, always the same animal.
const who = [`a real purebred ${pet.breed} ${pet.species}`, pet.sex, pet.age, pet.coat && `${pet.coat} coat`].filter(Boolean).join(', ');
const poses = [
  'sitting calmly on a wooden porch, facing the camera, looking into the lens',
  'standing on green grass in a yard, full body seen from the side, head turned to the camera',
  'lying relaxed on a woven mat indoors, head up, looking at the camera',
  'close-up portrait of the head and shoulders, looking into the lens',
];
const prompt = (k) => `Realistic casual phone photo of ${who}, ${poses[k % poses.length]}. True to the ${pet.breed} breed standard: correct head shape, ears, muzzle, eyes, tail, body build and size for the breed. Real animal with real fur texture and natural light, healthy and well groomed, calm and friendly. Vertical, the whole animal clearly visible, plain everyday real place, no people, no text, no logos, no clothes or accessories on the animal except a plain collar if natural. Not CGI, cartoon or toy-like.`;

const cfg = loadConfig();
const ledger = loadLedger(cfg);
const usable = (id) => cfg.accounts.some((a) => a.id === id) && !ledger[id]?.newUi;
const order = [forced, ...Object.keys(pet.projects || {}), ...cfg.accounts.map((a) => a.id)].filter((x, i, a) => x && a.indexOf(x) === i && usable(x));
if (!order.length) die('no usable Flow account');

const optDir = path.join(dir, 'options');
fs.mkdirSync(optDir, { recursive: true });
const index = readJson(path.join(dir, 'options.json'), { items: [] });
const stamp = new Date().toISOString().replace(/\D/g, '').slice(0, 14);
let made = 0, refused = 0;
for (const accId of order) {
  let session;
  try {
    session = await attach(cfg, accId);
    const page = await F.openFlow(session.context, cfg);
    const cur = readJson(petFile, pet);
    cur.projects = cur.projects || {};
    if (!(cur.projects[accId] && await F.openProject(page, cur.projects[accId]))) {
      await F.newProject(page); cur.projects[accId] = page.url(); writeJson(petFile, cur);
      log(`new Flow project for ${cur.name} in ${accId}`);
    }
    await F.renameProject(page, `${cur.name} (pet)`).catch(() => false);
    log(`pet photos in ${accId}, "${cur.name}" Flow project`);
    for (let k = 0; k < count; k++) {
      const no = k + 1;
      let tile;
      try {
        const { before } = await F.generateImage(page, { model: 'Nano Banana Pro', aspect: '9:16' });
        await F.typePrompt(page, prompt(index.items.length + k));
        tile = await F.startAndWaitImage(page, before);
      } catch (e) {
        if (e instanceof F.NewUiError) throw e;
        if (!(e instanceof F.FlowError)) throw e;
        if (/different prompt/i.test(e.message)) refused++;
        log(`photo ${no} skipped: ${e.message}`);
        await page.keyboard.press('Escape').catch(() => {});
        continue;
      }
      const name = `pet-${petId}-${stamp.slice(8)}-${no}`;
      const final = (await F.renameTile(page, tile, name)) ? name : tile;
      const tmp = path.join(optDir, `opt-${stamp}-${no}.img`);
      await F.downloadTile(page, final, tmp);
      const head = fs.readFileSync(tmp).subarray(0, 4).toString('hex');
      const out = tmp.replace(/\.img$/, head.startsWith('ffd8') ? '.jpg' : head.startsWith('89504e47') ? '.png' : '.webp');
      fs.renameSync(tmp, out);
      index.items.push({ file: path.basename(out), prompt: prompt(index.items.length), at: new Date().toISOString(), account: accId });
      writeJson(path.join(dir, 'options.json'), index);
      if (!fs.readdirSync(dir).some((f) => /^photo\./.test(f))) fs.copyFileSync(out, path.join(dir, 'photo' + path.extname(out)));
      made++;
      log(`photo ${no} saved: ${path.basename(out)}`);
    }
    await session.browser.close().catch(() => {});
    break;
  } catch (e) {
    await session?.browser.close().catch(() => {});
    if (e instanceof F.NewUiError) { markNewUi(ledger, accId); saveLedger(ledger); log(`${accId}: ${e.message}; trying the next account`); continue; }
    die(e.message.split('\n')[0]);
  }
}
if (!made && refused) die("Flow's safety filter refused every photo prompt.");
if (!made) die('no photo was made (see the pet log)');
log(`${made} of ${count} pet photos made`);
