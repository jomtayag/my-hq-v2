#!/usr/bin/env node
// Character videos: 10-20 second "follow me" hook videos for a new Instagram / TikTok account.
// One character (characters/<id>/) has many videos; each video is a job in jobs/<id>-vN/ with
// 1 or 2 chained 10s Google Flow clips (no product). Reuses the product-ad Flow, credits and
// editing code. Run from workspace/product-ad:  node src/creator.mjs <command> ...
//
//   prompts <job>           validate prompts.json, write prompts.txt
//   generate <job> [--only N] [--account accN]
//   redo <job> <N>          clears clip N and the clips after it
//   assemble <job>          final MP4 (dead air cut, hook text on screen, music)
import { findAccount } from './sync.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { ROOT, loadConfig, jobDir, loadJobState, saveJobState, loadLedger, saveLedger, pickAccount, spend, markExhausted, markNewUi, readJson, writeJson } from './state.mjs';
import { speechRisks, scriptRepeats, countWords } from './prompts.mjs';
import { jobBuild, lockPlan } from './build.mjs';
import { keepRanges, keptSeconds } from './cuts.mjs';

export const CHAR_DIR = path.join(ROOT, 'characters');
export const charPath = (id, ...p) => path.join(CHAR_DIR, id, ...p);
export const loadCharacter = (id) => readJson(charPath(id, 'character.json'), null);
export const saveCharacter = (id, c) => writeJson(charPath(id, 'character.json'), c);
export const BEATS = { 1: ['hook-cta'], 2: ['hook', 'payoff-cta'] };

// Spammy follow bait that the platforms down-rank or flag.
const SPAM = /\b(follow ?(4|for) ?follow|f4f|follow back|followback|l4l|like ?for ?like|sub4sub|giveaway)\b/i;
const FOLLOW = /\b(follow|i-?follow|sundan|subaybayan|abangan)\b/i;

export function validateCreatorPlan(plan, cfg) {
  const errors = [];
  const req = (c, m) => { if (!c) errors.push(m); };
  const limit = cfg?.dialogueWordLimit || { min: 17, max: 24 };
  req(plan && typeof plan === 'object', 'prompts.json must be an object');
  if (!plan) return errors;
  req(plan.title, 'title is required (short name for this video)');
  req(plan.format, 'format is required (intro, story, hot-take, tip, behind-the-scenes, pov...)');
  const ht = plan.hookText;
  // On-screen text is optional (user, 2026-11-27): [] = no text overlay.
  req(ht === undefined || (Array.isArray(ht) && ht.length <= 2), 'hookText must be 0-2 short lines shown on screen in the first seconds ([] for no text)');
  (ht || []).forEach((l, i) => req(String(l).length <= 26, `hookText line ${i + 1} is ${String(l).length} characters; keep each line at 26 or fewer`));
  if ((ht || []).some((l) => /[^\x20-\x7EñÑ]/.test(l))) errors.push('hookText: plain letters and punctuation only (no emoji; the font cannot draw them)');
  const ch = plan.character || {};
  req(ch.look, 'character.look is required (copy it from the character profile)');
  req(ch.outfit, 'character.outfit is required (same outfit in every clip)');
  req(!/earring|stud|hoop|piercing|necklace|pendant|chain|bracelet|bangle|\brings?\b|watch|jewel|accessor/i.test(`${ch.look} ${ch.outfit}`), 'character.look and character.outfit must not name any jewelry or accessory word at all, not even "no jewelry" or "no accessories" (naming them makes Flow add flickering studs and chains): delete those words');
  req(!/bikini|lingerie|crop ?top|cleavage|sheer|see-through|low-cut|shirtless|tank top|bra\b/i.test(ch.outfit || ''), 'outfit must be modest (never revealing)');
  // Adult only (user, 2026-12-01): "teen"/"girl" wording got clips refused by Flow as harmful.
  const AGE = /\b(teens?|teenage[rd]?|eighteen|18[- ]?(year|y\/?o)|minor|kids?|child|schoolgirl|school uniform|girls?|underage|youthful)\b/i;
  { const t = [ch.look, ch.voice, ch.outfit, ...(plan.clips || []).flatMap((c) => [c.action, c.endPose, c.camera])].join(' '); const m = t.match(AGE); if (m) errors.push(`"${m[0]}" reads as a minor; describe her as an adult woman in her twenties (Flow refuses the clip otherwise)`); }
  req(['male', 'female'].includes(ch.gender), 'character.gender must be "male" or "female"');
  req(ch.voice, 'character.voice is required (e.g. "young Filipina, warm and playful")');
  req(plan.setting, 'setting is required (one background for every clip)');
  req(plan.lighting, 'lighting is required (one fixed lighting for every clip)');
  if (plan.style === 'action') for (const [k, max] of [['setting', 40], ['lighting', 25]]) { const w = countWords(plan[k]); req(w <= max, `${k} has ${w} words; keep it at ${max} or fewer`); }
  if (plan.style === 'action') { const w = countWords(ch.outfit); req(w <= 40, `character.outfit has ${w} words; keep it at 40 or fewer`); }
  if (plan.style === 'action') { const w = countWords(shortLook(ch.look)); req(w <= 120, `character.look has ${w} words; keep it at 120 or fewer (the look photo carries the face; a per-video hair change is one short phrase)`); }
  req(Array.isArray(plan.clips) && [1, 2].includes(plan.clips.length), 'clips must have 1 entry (about 10s) or 2 entries (about 20s)');
  const beats = BEATS[plan.clips?.length] || [];
  req(!plan.style || ['talk', 'action'].includes(plan.style), 'style must be "talk" or "action"');
  if (plan.style === 'action') { // she does something, no voice-over; only expression sounds (a user line only when asked)
    (plan.clips || []).forEach((c, i) => {
      const n = i + 1, last = i === plan.clips.length - 1;
      req(c.beat === beats[i], `clip ${n}: beat must be "${beats[i]}"`);
      for (const k of ['camera', 'action', 'endPose']) req(c[k], `clip ${n}: ${k} is required`);
      // Short and clear (user, 2026-11-25): long fields made Veo cut and jump inside a clip.
      for (const [k, max] of [['camera', 45], ['action', 80], ['endPose', 35]]) { const w = countWords(c[k]); req(w <= max, `clip ${n}: ${k} has ${w} words; keep it at ${max} or fewer (one place, one continuous shot; the prompt already covers face, outfit and realism)`); }
      // Sound mode per clip (user, 2026-11-26: "combination of voice over, modelling, lip-sync"):
      // model = no words; voiceover = her voice over the action, lips closed; lipsync = one short line to the lens at the end.
      const mode = clipVoice(c);
      req(VOICE_MODES.includes(mode), `clip ${n}: voice must be one of ${VOICE_MODES.join(', ')}`);
      const w = countWords(c.dialogue);
      if (mode === 'model' || mode === 'silent') req(!w, `clip ${n}: voice "${mode}" has no words; leave dialogue ""`);
      if (mode === 'voiceover') req(w >= 3 && w <= 14, `clip ${n}: voice-over line has ${w} words; keep it 3-14 (short, calm, leaves room for the action)`);
      if (mode === 'lipsync') req(w >= 1 && w <= 8, `clip ${n}: lip-sync line has ${w} words; keep it 1-8, said once to the lens near the end`);
      if (w) { const reps = scriptRepeats(c.dialogue); req(!reps.length, `clip ${n}: dialogue repeats "${reps.join('", "')}"`); }
      if (w && SPAM.test(c.dialogue || '')) errors.push(`clip ${n}: "${c.dialogue.match(SPAM)[0]}" is follow-bait spam`);
    });
    return errors;
  }
  (plan.clips || []).forEach((c, i) => {
    const n = i + 1;
    req(c.beat === beats[i], `clip ${n}: beat must be "${beats[i]}"`);
    for (const k of ['camera', 'action', 'delivery', 'endPose']) req(c[k], `clip ${n}: ${k} is required`);
    const reps = scriptRepeats(c.dialogue);
    req(!reps.length, `clip ${n}: dialogue repeats "${reps.join('", "')}"; say each word once`);
    for (const r of speechRisks(c.dialogue, plan)) errors.push(`clip ${n}: dialogue ${r}`);
    const w = countWords(c.dialogue);
    // "userLine": true = the user wrote this exact short line (e.g. a whisper + flying kiss); gestures fill the rest.
    const min = plan.userLine ? 3 : limit.min;
    req(w >= min && w <= limit.max, `clip ${n}: dialogue has ${w} words; must be ${min}-${limit.max} to fit 10 seconds${plan.userLine ? '' : ' (if the user gave this exact line, set "userLine": true)'}`);
    if (SPAM.test(c.dialogue || '')) errors.push(`clip ${n}: "${c.dialogue.match(SPAM)[0]}" is follow-bait spam the platforms punish; give a reason to follow instead`);
  });
  const last = plan.clips?.[plan.clips.length - 1];
  // The last line no longer has to ask to follow (user, 2026-12-06: "doesnt have to have a Follow Mo ko ... it can always be different").
  return errors;
}

// Still image of the character (images per idea). Short and simple, like the user's own Flow
// images (2026-11-23): the attached look photo carries the face and hair, the text only names
// the outfit and the scene. Long video-style character text got every image refused by Flow.
export function buildImagePrompt(ch, scene, { shape = 'vertical' } = {}) {
  const outfit = String(ch.outfit || '').replace(/\s*\([^)]*\)/g, '').split(/,\s*/).filter((p) => !/^(no|not|never)\b/i.test(p)).join(', ');
  // A picked hair style ("Hair: ..." in the scene) replaces the photo's hairdo; the colour stays.
  const same = /\bHair: /.test(scene) ? 'same face and hair colour, hair styled as described' : 'same face and hair';
  return `${scene.trim().replace(/\.?$/, '.')} She is the woman in the reference image, ${same}, wearing ${outfit}. Realistic casual phone photo of a real human (natural skin texture and pores, real hair strands, not CGI, doll-like or airbrushed) (if she is working, exercising or in the sun: a light natural sweat sheen on the forehead and neck, a few damp strands at the hairline; any expression, even disappointed or making a face, stays natural, soft and cute) in a real place (real textures, natural wear, not a CGI or AI-perfect background), ${shape}, natural light, no text or logos.`;
}

export function buildCreatorPrompt(plan, index, opts = {}) {
  const c = plan.clips[index];
  const ch = plan.character;
  const total = plan.clips.length;
  const he = ch.gender === 'male' ? 'he' : 'she';
  const his = ch.gender === 'male' ? 'his' : 'her';
  const him = ch.gender === 'male' ? 'him' : 'her';
  const people = ch.gender === 'male' ? 'Filipino guy' : 'Filipina';
  const lang = plan.language || 'Filipino (Tagalog, natural Taglish is fine)';
  let continuity = total === 1 ? 'This is one complete 10-second social video.' : `This is scene 1 of ${total} of one continuous social video.`;
  if (index > 0) continuity = `This is scene ${index + 1} of ${total} of one continuous social video. The first ingredient image is the last frame of the previous scene: start from exactly that frame (same pose, position, framing, lighting and background) and continue the action smoothly.`;
  // A picked still image is the opening shot of clip 1 (first ingredient; the character photo is second).
  const opening = index === 0 && opts.startImage;
  const startLine = opening && `START: the first ingredient image is the opening shot of this video: the first frame matches it (same place, pose, framing, outfit and lighting), and the scene immediately comes alive from there and continues the action naturally; no freeze, no flash, no cut.`;
  const whoLine = opening && 'the second ingredient image; the first is the opening shot';
  if (plan.style === 'action') return buildActionPrompt(plan, index, opts, { c, ch, total, he, his, him, people, lang, continuity, startLine, whoLine });
  return [
    'Vertical 9:16 real smartphone video recorded by the person themself as a selfie video (Instagram Reels / TikTok), 10 seconds, one continuous shot, realistic, natural lighting. It must look like real phone footage a person posted, not a polished or AI-made video.',
    startLine || `START: the very first frame is already this scene, in motion, with the character mid-gesture and already talking into the camera. Never begin with, flash, freeze on or cut from any reference image; the reference images are only for the look of the person, never shown as frames.`,
    continuity,
    `CHARACTER: the person in the character photo (${whoLine || (index > 0 ? 'the second ingredient image; the first is only the previous scene\'s last frame' : 'the ingredient image')}). This photo is the single source of truth for identity: exactly the same person, not a look-alike, not a "similar" or "idealized" version.`,
    'IDENTITY LOCK: keep every facial and body feature identical to the photo: face shape, jawline and chin, forehead and hairline, eyebrow shape and thickness, eye shape, size and spacing, eyelids, nose shape and size, lip shape and fullness, skin tone and texture, moles or marks, apparent age, hair color, length, thickness, part and style, neck, shoulders, body build and weight exactly as in the photo, never heavier, chubbier or wider. Do not age, de-age, beautify, retouch or add makeup; do not change the proportions of the face at any moment, from the first frame to the last, including while talking, smiling or turning the head.',
    'REAL HUMAN: she is a real, living human person filmed with a real phone camera, never CGI, 3D, animated, a doll, a mannequin, a wax figure or an AI-smooth face: natural skin texture with visible pores, fine lines, slight unevenness and tiny imperfections, natural skin tone variation and a natural sheen, real individual hair strands with a few flyaways, moist eyes that blink naturally, real teeth and lips, real weight, balance and body physics in every movement, real fabric that wrinkles and moves.',
    `EXPRESSIONS: every expression stays natural and cute, the way a real sweet young woman reacts on camera: when ${he} is disappointed, annoyed, surprised, tired or making a face, it is a small, soft, natural reaction (a little pout, a soft sigh, a scrunched nose, puffed cheeks for a moment, a playful eye roll, a shy laugh), still adorable and charming; never ugly, grotesque, exaggerated, cartoonish, angry or distorted, the face never twists out of shape and always stays the same person.`,
    `${ch.look}. Wearing ${ch.outfit}: modest and non-revealing. NO JEWELRY OR ACCESSORIES ANYWHERE: no earrings, studs or piercings, no necklaces or chains, no bracelets, rings or watches, no hair clips. Hair styled exactly as in the photo. Same person and same outfit in every scene.`,
    ...(opts.pet ? [petLine(opts.pet, his)] : []),
    'NOTHING ELSE IN FRAME: no products, logos, brand names or packaging; no other people.',
    'NATURAL MOVEMENT: relaxed, everyday gestures of someone filming themselves; hands and fingers keep normal shapes; hair always stays whole and attached, flowing naturally.',
    `SETTING: ${plan.setting}. Same background in all scenes.`,
    'REAL PLACE: the location is a real place filmed on location, never a CGI set, 3D render, painted backdrop, green screen or AI-perfect scenery: real textures (weathered wood, soil, sand, leaves, stone), natural clutter and wear, real depth with a natural phone-camera background blur, real weather, wind and light, plants and water that move naturally.',
    `LIGHTING: ${plan.lighting}. Identical in every scene: same light direction, color, brightness and exposure from the first frame to the last; no flicker.`,
    `CAMERA: ${c.camera}.`,
    `POINT OF VIEW: the video IS the view from ${his} own phone's front camera (a selfie video ${he} is recording). The phone is never visible in the frame: no phone in ${his} hand, no second camera, no one else filming ${him}. ${he[0].toUpperCase() + he.slice(1)} looks into the lens, talking to the viewer.`,
    `NATURAL SELFIE ANGLE: not a straight-on, perfectly centered passport-style face. The lens sits a little above or below ${his} eye line and slightly to one side, so ${his} face is seen at a natural slight angle (a soft three-quarter view) while ${his} eyes still look into the lens; the frame is a few degrees tilted and not perfectly centered, and drifts with small natural handheld shakes as ${he} moves. ${he[0].toUpperCase() + he.slice(1)} may glance away at the place for a moment, then back into the lens on the key words. The face stays the same person from every angle.`,
    `ACTION: ${c.action}. The scene ends with: ${c.endPose}.`,
    `DIALOGUE: the character talks into the camera, to the viewer, in ${lang}, ${opts.voice ? `using exactly the attached voice "${opts.voice}" (the same voice in every scene, never a different one), ${ch.voice}` : `in ${his} own real voice: a native ${people} speaking everyday Taglish with a natural Filipino accent and rhythm, the way young Filipinos talk to friends on TikTok. Not an American or neutral accent, not a voice assistant, text-to-speech or announcer voice. ${ch.voice}${index > 0 ? '. Exactly the same voice, accent and pitch as in the previous scene' : ''}`}. Say this line ONE time only, word for word: no repeated words or sentences, no stutters, no extra or missing words. If the line ends before the clip does, stay silent and smile at the camera; never repeat any part of it: "${c.dialogue}"`,
    'CLEAR SPEECH: clear diction like a natural vlogger (not an announcer): every word pronounced fully and distinctly, no slurring, no swallowed or merged words.',
    `DELIVERY: ${c.delivery}. Sound like a real person recording a selfie video, not an AI voice: casual and conversational, uneven natural rhythm, small pauses, breaths and a soft laugh where it fits, words that run together the way people really talk, pitch that rises and falls with emotion; never flat, robotic, polished, over-acted or sing-song.`,
    `LIP SYNC: the mouth moves exactly with every spoken syllable; the mouth is closed and relaxed whenever ${he} is not speaking. Natural, unhurried pace that fills most of the 10 seconds and finishes before the end.`,
    'AUDIO: only the character\'s voice, recorded by the phone\'s own microphone (natural and close, like a real phone video, not studio-clean). No background music, no sound effects, no ambient noise. Music is added later in editing.',
    'No subtitles, no captions, no on-screen text overlays.'
  ].join('\n');
}

// Action style, short and clear (user, 2026-11-25: clips kept cutting/jumping). Veo follows a
// short prompt far better than a 3,000-word one: one place, one continuous shot, a few beats.
// The look photo carries the face; the text only names who, what she wears, the place, the camera,
// what happens and the sound. The long guard lists live nowhere in the prompt any more.
// A pet character in the video (job state "pet"): its photo is the LAST reference image.
export function petLine(pet, his = 'her') {
  if (!pet?.breed) return '';
  const end = (t) => String(t || '').trim().replace(/[.;,\s]+$/, '');
  return `With ${his === 'his' ? 'him' : 'her'} is ${his} pet ${pet.name || pet.species}, the ${pet.breed} ${pet.species} from the pet reference photo (the last reference image), exactly the same animal in every frame${pet.look ? ` (${end(pet.look)})` : ''}: a real purebred ${pet.breed} with true breed features, real fur and natural, calm animal movement and behaviour, the same size next to ${his === 'his' ? 'him' : 'her'} all through, never cartoon-like, never dressed up.`;
}
// silent (user, 2026-11-26): no voice at all, only her reaction sounds.
export const VOICE_MODES = ['silent', 'model', 'voiceover', 'lipsync'];
// Older plans have no "voice": a spoken line was always said to the lens.
export const clipVoice = (c) => c?.voice || (String(c?.dialogue || '').trim() ? 'lipsync' : 'model');
export const shortLook = (look) => String(look || '').replace(/^keep every facial and body feature identical[\s\S]*?turning the head\.\s*/i, '').trim();
// Same body measurement as the product ads (2026-12-05, user: "use the measurement that my product
// ads are using so they all look the same even for the dance, daily & exercise"): the body exactly
// as in the photo, nothing made slimmer, and only "slim healthy build, not skinny" (the extra
// "slim arms and shoulders, a slim waist" is dropped; product ads never say it).
const AD_BODY = 'same face, hairstyle, skin tone and identity, 100% unchanged: exactly her face shape, cheeks, eyes, nose, lips, hair and body as in that image, nothing changed or made slimmer, older or younger';
const adBodyLook = (look) => shortLook(look).replace(/,?\s*exactly as in the photo:\s*slim arms and shoulders,?\s*(and\s+)?a slim waist/i, '');
function buildActionPrompt(plan, index, opts, { c, ch, total, he, his, him, people, lang, startLine, whoLine }) {
  // Written as one short scene description (user, 2026-11-25: every generation glitched). Veo
  // follows plain prose with one subject, one action line and one camera far better than labeled
  // rule lists, and a long list of "no X" tends to plant X. Few negatives, all at the end.
  const mode = clipVoice(c);
  const end = (t) => String(t || '').trim().replace(/[.;,\s]+$/, '');
  const bigMove = /drone|pull(s|ing)?[ -]?(back|out)|fl(y|ies|ying) (out|back|away|up)|zoom(s|ing)? out|reveal|crane|rises? (up|high)/i.test(c.camera || '');
  // No "sweat from the work" line on dances (2026-12-06: Flow refused a night dance with sweat + breathing harder).
  // Only when the scene itself shows effort (user, 2026-12-06: daily endings should not always look exhausted).
  const working = !/\bdanc/i.test(c.action || '') && /sweat|tired|out of breath|catch(es|ing)? (her|his) breath|wipes? (her|his) (brow|forehead)|panting|effort/i.test(`${c.action} ${c.endPose}`);
  const start = startLine || index > 0
    ? `The video starts exactly on the first reference image${index > 0 ? ' (the last frame of the previous scene)' : ''} and continues from it without any cut.`
    : 'The video opens already in motion in this scene.';
  return [
    `A real, casual vertical 9:16 phone video, raw footage straight from the phone camera (never an app screen recording), not a polished or AI-made video: 10 seconds long, filmed in one single continuous take by one handheld phone, in real time, with natural phone-camera color, slight handheld drift and a real outdoor depth. ${start}`,
    `${he === 'he' ? 'He' : 'She'} is the adult ${people} from the character reference photo (a grown ${he === 'he' ? 'man' : 'woman'} in ${he === 'he' ? 'his' : 'her'} mid twenties, about 24), exactly the same person; ${he === 'he' ? AD_BODY.replace(/\bher\b/g, 'his') : AD_BODY} (${end(adBodyLook(ch.look))}), wearing ${end(ch.outfit)}.`,
    ...(opts.pet ? [petLine(opts.pet, his)] : []),
    `Place: ${end(plan.setting)}. Light: ${end(plan.lighting)}.`,
    `What happens, in order, at a natural real-life pace: ${end(c.action)}.`,
    `Camera: ${end(c.camera)}.${bigMove ? ' The camera move is one smooth, unbroken movement of this same camera at one steady speed, never a dissolve, a cut or a switch to a separate drone shot; it shows more of the same place, and she and everything around her stay exactly where they are.' : ''}`,
    `It ends with ${end(c.endPose)}.`,
    `${working ? `${he === 'he' ? 'He' : 'She'} has a light natural sweat from the work, a soft sheen on ${his} forehead and neck. ` : ''}Real skin with natural texture, real hair strands moving in the breeze, natural body weight and movement, small cute natural expressions; her face is clear, well lit and keeps the same features as the reference photo in every frame. Whatever ${he} holds stays in ${his} hands until ${he} sets it down, the number of things never changes, and the place and light never change.`,
    mode === 'lipsync'
      ? `Sound: ${he} says one short line once, near the end, looking into the lens with natural lip movement, in ${lang}: "${c.dialogue}"${opts.voice ? ` (attached voice "${opts.voice}")` : ''}; before that only ${his} soft natural sounds. No music.`
      : mode === 'voiceover'
        ? `Sound: a calm, warm voice-over in ${his} own voice${opts.voice ? ` (attached voice "${opts.voice}")` : ''}, recorded close like a phone voice note, in ${lang}, said once: "${c.dialogue}". It is narration over the action: ${his} mouth stays closed or only smiles and ${he} never talks on screen. Soft natural sounds under it. No music.`
        : mode === 'silent'
          ? `Sound: no voice at all: no speech, no voice-over, no singing. Only ${his} natural reaction sounds (a small laugh, a soft gasp, a sigh, a hum) and the real sounds of the place. No music.`
          : `Sound: no speech at all, only ${his} soft natural sounds like a small laugh or a sigh. No music.`,
    'Avoid: cuts, jumps, other people, logos, app watermarks or usernames, on-screen text, jewelry, a visible camera or phone.' // watermarks: 2026-12-05, Flow drew a TikTok logo and a stranger's handle into v28,
  ].join('\n');
}

// ---------- CLI ----------
const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const cfg = loadConfig();
  const log = (...m) => console.log(`[${new Date().toLocaleTimeString()}]`, ...m);
  const die = (m) => { console.error(`ERROR: ${m}`); process.exit(1); };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const [cmd, job, ...rest] = process.argv.slice(2);
  if (!job || !fs.existsSync(jobDir(job))) die(`job "${job}" not found in jobs/`);
  const dir = jobDir(job);
  const opt = (k) => (rest.includes(k) ? rest[rest.indexOf(k) + 1] : null);
  const loadPlan = () => {
    const plan = readJson(path.join(dir, 'prompts.json'), null);
    if (!plan) die('prompts.json missing or invalid JSON');
    const errors = validateCreatorPlan(plan, cfg);
    if (errors.length) die(`prompts.json is not valid:\n - ${errors.join('\n - ')}`);
    return lockPlan(plan, jobBuild(ROOT, job)); // the character's body build wins over the plan's wording
  };
  const st = loadJobState(job);
  const charId = st.character;
  const base = job; // e.g. jomari-v3; Flow tiles: jomari-v3-c1, last frames jomari-v3-c1-lf
  const checkSpeech = (file, expected) => {
    try { return JSON.parse(execFileSync('python', [path.join(ROOT, 'src', 'speech_check.py'), file, expected], { encoding: 'utf8', timeout: 600000 }).trim().split(/\r?\n/).pop()); }
    catch (e) { return { ok: false, problems: [`speech check failed: ${e.message.split(/\r?\n/)[0]}`] }; }
  };
  const checkFace = (ref, file) => {
    try { return JSON.parse(execFileSync('python', [path.join(ROOT, 'src', 'face_check.py'), ref, file], { encoding: 'utf8', timeout: 300000 }).trim().split(/\r?\n/).pop()); }
    catch (e) { return { ok: null, problems: [`face check failed: ${e.message.split(/\r?\n/)[0]}`] }; }
  };
  const speechLine =(n, s) => s.ok ? `clip ${n} speech OK` : s.fixableByCut ? `clip ${n}: stumble cut out in the edit (${s.problems.join('; ')})` : `clip ${n} SPEECH PROBLEMS: ${s.problems.join('; ')}`;

  const commands = {
    prompts() {
      const plan = loadPlan();
      const startImage = fs.readdirSync(path.join(dir, 'input')).some((f) => f.startsWith('start.'));
      const text = plan.clips.map((c, i) => `===== CLIP ${i + 1} (${c.beat}) =====\n${buildCreatorPrompt(plan, i, { startImage, pet: st.pet })}`).join('\n\n');
      fs.writeFileSync(path.join(dir, 'prompts.txt'), text);
      console.log(`On screen: ${(plan.hookText || []).join(' / ') || '(no text)'}\n\n${text}`);
    },

    redo() {
      const n = Number(rest[0]);
      if (![1, 2].includes(n)) die('usage: redo <job> <1|2>');
      for (let k = n; k <= 2; k++) delete st.clips[k];
      saveJobState(job, st);
      log(`clips ${n}+ cleared; generate again`);
    },

    async generate() {
      const { attach } = await import('./chrome.mjs');
      const F = await import('./flow.mjs');
      const { extractLastFrame, extractQaFrames, startCut } = await import('./media.mjs');
      const plan = loadPlan();
      const ch = loadCharacter(charId);
      if (!ch) die(`character "${charId}" not found`);
      const photo = path.join(dir, 'input', fs.readdirSync(path.join(dir, 'input')).find((f) => f.startsWith('character.')));
      // A pet character added to this video (input/pet.*): attached as the last ingredient.
      const petFile = st.pet && fs.readdirSync(path.join(dir, 'input')).find((f) => f.startsWith('pet.'));
      const only = opt('--only') ? Number(opt('--only')) : null;
      const forced = opt('--account');
      const ledger = loadLedger(cfg);
      // Always one voice from Flow's voice library: without it Flow invents a new voice per
      // generation, so the voice changes between clips and accounts (user, 2026-11-22).
      // character.flowVoice picks a different library voice for a character.
      const voice = cfg.useLibraryVoice ? (plan.character.flowVoice || ch.profile?.flowVoice || cfg.voices?.[plan.character.gender]) : null; // off by default: Flow's own voice (user, 2026-11-26)
      let session = null, made = 0;
      const tried = new Set(); // accounts that ran out of credits in this run
      const upload = path.join(dir, 'upload');
      fs.mkdirSync(upload, { recursive: true });
      const named = (src, name) => { const d = path.join(upload, `${name}${path.extname(src)}`); fs.copyFileSync(src, d); return d; };
      // Same photo keeps its Flow name (<id>-photo1); a new photo gets the next number.
      const { assetName } = await import('./naming.mjs');
      const ent = { assets: ch.assets || {} };
      const photoName = assetName(ent, 'char', photo).replace(/^char-/, `${charId}-photo`);
      ch.assets = ent.assets; saveCharacter(charId, ch);
      // Video source (user, 2026-12-09): "flow" or "vidogrid" (VidoGrid Muse AI, one account), per
      // video via --engine or "engine" in the job state; VidoGrid is also the fallback when every Flow
      // account is out of credits (config vidogrid.fallback, default on). Muse takes one image as the
      // start frame: the previous clip's last frame, else the picked start image, else her photo.
      const engine = opt('--engine') || st.engine || 'flow';
      if (!['flow', 'vidogrid'].includes(engine)) die(`unknown engine "${engine}" (use flow or vidogrid)`);
      if (opt('--engine')) { st.engine = engine; saveJobState(job, st); }
      const vgGenerate = async (n, i, image, fallback) => {
        const { makeClip, fetchNewest, VidogridQuotaError } = await import('./vidogrid.mjs');
        const out = path.join(dir, 'cache', `${base}-c${n}.mp4`);
        const prompt = buildCreatorPrompt(plan, i, { startImage: true, pet: petFile ? st.pet : null });
        const pending = st.clips[n]?.vidogridPending;
        log(pending ? `clip ${n}: already generated on VidoGrid; fetching it (no new generation)` : `clip ${n}: VidoGrid (Muse AI)`);
        try {
          const r = pending ? await fetchNewest(cfg, { prompt: pending.prompt, outFile: out, log })
            : await makeClip(cfg, { image, prompt, outFile: out, aspect: cfg.flowSettings.aspect, shot: path.join(dir, 'prompt-shots', `${base}-c${n}-vidogrid.png`), log });
          if (r.quota) log(`VidoGrid free quota before this clip: ${r.quota.left}/${r.quota.total}`);
          finish(n, out, { tile: r.uuid, engine: 'vidogrid', vidogridUuid: r.uuid, account: 'vidogrid' });
        } catch (e) {
          const keep = e.afterClick ? { vidogridPending: { prompt: prompt.slice(0, 200), at: new Date().toISOString() } } : {};
          st.clips[n] = { ...(st.clips[n] || {}), ...keep, error: e.message };
          saveJobState(job, st);
          if (e instanceof VidogridQuotaError && fallback) die(`no account has ${cfg.creditsPerClip} credits left, and ${e.message}. Clip ${n} is not done.`);
          if (e instanceof VidogridQuotaError) die(`clip ${n}: ${e.message}. Clip ${n} is not done.`);
          die(`clip ${n} failed on VidoGrid: ${e.message}`);
        }
      };

      for (let i = 0; i < plan.clips.length; i++) {
        const n = i + 1;
        if (only && only !== n) continue;
        if (st.clips[n]?.done && !only) { log(`clip ${n} already done`); continue; }
        if (st.clips[n]?.pendingFetch) {
          // Generated earlier but never fetched: fetch the newest video, never generate again.
          const pf = st.clips[n].pendingFetch;
          log(`clip ${n}: already generated on ${pf.account}; fetching it (no credits)`);
          await session?.browser.close().catch(() => {}); session = null;
          const s = await attach(cfg, pf.account);
          const page = await F.openFlow(s.context, cfg);
          if (!(await F.openProject(page, pf.project))) die('Flow project not found');
          const tile = await F.waitNewestVideo(page);
          const out = path.join(dir, 'cache', `${base}-c${n}.mp4`);
          fs.mkdirSync(path.dirname(out), { recursive: true });
          await F.downloadTile(page, tile, out);
          const name = (await F.renameTile(page, tile, `${base}-c${n}`)) ? `${base}-c${n}` : tile;
          await s.browser.close().catch(() => {});
          finish(n, out, { tile: name, account: pf.account, project: pf.project });
          made++;
          continue;
        }
        const prev = i > 0 ? st.clips[i]?.lastFrame : null;
        if (i > 0 && !prev) die(`clip ${i} must be done before clip ${n}`);
        // A picked still image (input/start.*) is the opening shot of clip 1.
        const startFile = i === 0 && fs.readdirSync(path.join(dir, 'input')).find((f) => f.startsWith('start.'));
        const ingredients = [...(prev ? [named(prev, `${base}-c${i}-lf`)] : []), ...(startFile ? [named(path.join(dir, 'input', startFile), `${base}-start`)] : []), named(photo, photoName), ...(petFile ? [named(path.join(dir, 'input', petFile), `pet-${st.pet.id}`)] : [])];
        if (made > 0) { const w = cfg.delayChoicesSeconds[Math.floor(Math.random() * cfg.delayChoicesSeconds.length)]; log(`waiting ${w}s before the next generation`); await sleep(w * 1000); }
        const vgImage = prev || (startFile ? path.join(dir, 'input', startFile) : photo);
        if (engine === 'vidogrid') { await session?.browser.close().catch(() => {}); session = null; await vgGenerate(n, i, vgImage, false); made++; continue; }

        for (;;) {
          // One account at a time, starting with the last used one (user, 2026-11-25): keep the open
          // account while its checked balance covers a clip, else open the next one and check it.
          let acc = null;
          if (session && !tried.has(session.account) && !ledger[session.account]?.exhausted && ledger[session.account]?.remaining >= cfg.creditsPerClip) acc = cfg.accounts.find((a) => a.id === session.account);
          else {
            if (session) { await session.browser.close().catch(() => {}); session = null; }
            const got = await findAccount(cfg, ledger, log, { prefer: forced || null, skip: tried });
            if (got) ({ acc, session } = got);
          }
          if (!acc && process.env.PA_FLOW_PEERS === '1') { saveJobState(job, st); console.error('WAIT-ACCOUNT: the shared account is out of credits; waiting for the other ads to finish'); process.exit(75); }
          if (!acc && cfg.vidogrid?.fallback !== false) { log(`no Flow account has ${cfg.creditsPerClip} credits left; clip ${n} goes to VidoGrid`); await vgGenerate(n, i, vgImage, true); made++; break; }
          if (!acc) { saveJobState(job, st); die(`no account has ${cfg.creditsPerClip} credits left. Clip ${n} is not done.`); }
          log(`clip ${n}: using ${acc.id} (${ledger[acc.id].remaining} credits left by ledger)`);
          const out = path.join(dir, 'cache', `${base}-c${n}.mp4`);
          fs.mkdirSync(path.dirname(out), { recursive: true });
          let res, project;
          try {
            // One Flow project per character per account, named after the character.
            const page = await F.openFlow(session.context, cfg);
            const cur = loadCharacter(charId);
            cur.projects = cur.projects || {};
            if (cur.projects[acc.id] && await F.openProject(page, cur.projects[acc.id])) log(`clip ${n}: continuing in the "${cur.name}" Flow project`);
            else { await F.newProject(page); cur.projects[acc.id] = page.url(); saveCharacter(charId, cur); log(`clip ${n}: new Flow project for ${cur.name}`); }
            project = cur.projects[acc.id];
            await F.renameProject(page, `${cur.name} (character)`).catch(() => false);
            await F.applySettings(page, cfg, 'Ingredients', path.join(dir, 'prompt-shots', `${base}-c${n}-settings.png`)); // 2026-12-05, user: screenshot the Flow settings (ratio)
            const attached = await F.attachIngredients(page, ingredients);
            // No spoken line = pure action: no library voice attached, or Flow tends to make her talk (user, 2026-11-24).
            const speaks = !!String(plan.clips[i].dialogue || "").trim();
            if (voice && speaks) log(`voice ${voice}: ${await F.attachVoice(page, voice)}`);
            if (!voice) log(`library voice off (Flow default voice): ${await F.detachVoices(page, [plan.character.flowVoice, ch.profile?.flowVoice, ...Object.values(cfg.voices || {}).filter((v) => typeof v === 'string' && !/\s/.test(v))])}`);
            log(`images: ${attached.join(', ')}`);
            await F.typePrompt(page, buildCreatorPrompt(plan, i, { voice, startImage: !!startFile, pet: petFile ? st.pet : null }), path.join(dir, 'prompt-shots', `${base}-c${n}.png`)); // 2026-12-05, user: screenshot the Flow prompt
            log(`prompt screenshot: prompt-shots/${base}-c${n}.png`);
            res = await F.generateAndDownload(page, cfg, out, {});
            if (await F.renameTile(page, res.tile, `${base}-c${n}`)) res.tile = `${base}-c${n}`;
          } catch (e) {
            if (e instanceof F.CreditError || e instanceof F.NewUiError) {
              log(`${acc.id}: ${e instanceof F.NewUiError ? e.message : `out of credits (${e.message})`}; switching account`);
              if (e instanceof F.NewUiError) markNewUi(ledger, acc.id); else markExhausted(ledger, acc.id, e.message);
              saveLedger(ledger); tried.add(acc.id);
              await session.browser.close().catch(() => {}); session = null;
              continue;
            }
            if (e.afterClick) {
              spend(ledger, acc.id, cfg.creditsPerClip, `${job} clip ${n}`); saveLedger(ledger);
              st.account = acc.id;
              st.clips[n] = { ...(st.clips[n] || {}), pendingFetch: { account: acc.id, project }, error: e.message };
              saveJobState(job, st);
              await session?.browser.close().catch(() => {});
              die(`clip ${n} was generated but could not be fetched (${e.message}). Resume fetches it; no new credits.`);
            }
            st.clips[n] = { ...(st.clips[n] || {}), error: e.message };
            saveJobState(job, st);
            await session?.browser.close().catch(() => {});
            die(`clip ${n} failed: ${e.message}`);
          }
          spend(ledger, acc.id, cfg.creditsPerClip, `${job} clip ${n}`); saveLedger(ledger);
          finish(n, out, { tile: res.tile, account: acc.id, project });
          made++;
          break;
        }
      }
      await session?.browser.close().catch(() => {});
      log('generation finished');

      function finish(n, out, extra) {
        const lastFrame = extractLastFrame(out, path.join(dir, 'frames', `${base}-c${n}-lf.png`));
        const qa = extractQaFrames(out, path.join(dir, 'qa'), `${base}-vid${n}`);
        const said = String(plan.clips[n - 1].dialogue || '').trim();
        const speech = said ? checkSpeech(out, said) : { ok: true, silent: true, words: [], problems: [] };
        const sc = startCut(out);
        log(speechLine(n, speech));
        const face = checkFace(photo, out);
        log(face.ok ? `clip ${n} face matches the reference (${face.avg})` : `clip ${n} FACE: ${face.problems.join('; ')}`);
        st.account = extra.account;
        st.clips[n] = { done: true, file: out, lastFrame, qa, speech, face, startCut: sc, cutOut: speech.fixableByCut ? speech.cuts : undefined, ...extra, at: new Date().toISOString() };
        saveJobState(job, st);
        log(`clip ${n} done: "${extra.tile}"`);
      }
    },

    async assemble() {
      const { assemble, probeDuration, pickMusic } = await import('./media.mjs');
      const plan = loadPlan();
      const clips = plan.clips.map((_, i) => st.clips[i + 1]?.file);
      if (clips.some((c) => !c || !fs.existsSync(c))) die('every clip must be done first');
      // Hand-tuned edit settings (written from the user's notes on the final video):
      //   trim {"N": [start, end]}  seconds of clip N to keep (replaces the automatic cut)
      //   hookSeconds, hookY (0-1 from the top), hookScale, noHook
      //   endTextAt (seconds in the final video), endTextY (0-1), endTextScale, noEndText
      const E = plan.edit || {};
      const num = (v, lo, hi) => (Number.isFinite(Number(v)) ? Math.min(hi, Math.max(lo, Number(v))) : null);
      const keep = cfg.assembly.cutDeadAir === false ? null : clips.map((file, i) => {
        const c = st.clips[i + 1];
        const said = String(plan.clips[i].dialogue || '').trim();
        if (!c.speech?.words) c.speech = said ? checkSpeech(file, said) : { ok: true, silent: true, words: [], problems: [] };
        const dur = probeDuration(file);
        // Action style: the activity is the content, so nothing is cut as dead air; the last clip
        // ends about 1.8s after the follow line (the wink and smile).
        const w = c.speech.words || [];
        let r = plan.style === 'action' ? [[0, w.length && i === clips.length - 1 && clipVoice(plan.clips[i]) === 'lipsync' ? Math.min(dur, Number((w[w.length - 1].e + 1.8).toFixed(3))) : dur]] : keepRanges(w, dur);
        // The last clip keeps at least 1.5s after the last word, so the end text can be read.
        if (i === clips.length - 1 && w.length) r[r.length - 1][1] = Math.max(r[r.length - 1][1], Math.min(dur, Number((w[w.length - 1].e + 1.5).toFixed(3))));
        if (c.startCut > 0) r[0][0] = Math.max(r[0][0], Number((c.startCut + 0.05).toFixed(3)));
        for (const [a, b] of c.cutOut || []) r = r.flatMap(([s, e]) => (b <= s || a >= e ? [[s, e]] : [...(a > s ? [[s, a]] : []), ...(b < e ? [[b, e]] : [])]));
        const t = E.trim?.[String(i + 1)];
        if (Array.isArray(t) && t.length === 2 && Number(t[1]) > Number(t[0])) r = [[Math.max(0, Number(t[0])), Math.min(dur, Number(t[1]))]];
        log(`clip ${i + 1}: keeping ${keptSeconds(r).toFixed(1)}s${t ? ' (trim set by hand)' : ''}`);
        return r;
      });
      // No music on character videos (user, 2026-11-22): only her voice. config creator.music: true
      // brings it back (a re-edit then keeps the track of the earlier edit).
      const music = cfg.creator?.music !== true ? null : plan.music ? path.join(ROOT, 'music', plan.music) : st.final?.music && fs.existsSync(st.final.music) ? st.final.music : pickMusic(path.join(ROOT, 'music'));
      const raw = path.join(dir, 'final', `${base}-raw.mp4`);
      // Creator clips continue one take (clip N starts on clip N-1's last frame): a short dissolve, not
      // the product-ad zoom, which flashed at the join (user, 2026-11-25). config creator.joins overrides.
      const joins = cfg.creator?.joins || clips.slice(1).map(() => ({ xfade: 'dissolve', seconds: 0.2 }));
      // Thumbnail at the start (user, 2026-11-26, an option per video: state "thumbIntro"): a still
      // cover (the picked start image, else a frame of clip 1) held for a moment before the video,
      // with the hook text on it (the hook text below starts with it).
      let intro = null;
      if (st.thumbIntro) {
        const seconds = cfg.creator?.thumbIntroSeconds ?? 1.5;
        const cover = path.join(dir, 'final', `${base}-cover.jpg`);
        fs.mkdirSync(path.dirname(cover), { recursive: true });
        const startImg = fs.readdirSync(path.join(dir, 'input')).find((f) => f.startsWith('start.'));
        if (startImg) execFileSync('ffmpeg', ['-y', '-v', 'error', '-i', path.join(dir, 'input', startImg), '-frames:v', '1', '-q:v', '2', cover]);
        else {
          const from = keep?.[0]?.[0]?.[0] || 0;
          const at = Math.min(probeDuration(clips[0]) - 0.1, from + 1.2);
          execFileSync('ffmpeg', ['-y', '-v', 'error', '-ss', at.toFixed(2), '-i', clips[0], '-frames:v', '1', '-q:v', '2', cover]);
        }
        const { stillClip } = await import('./media.mjs');
        intro = { file: stillClip(cover, seconds, path.join(dir, 'final', `${base}-intro.mp4`), cfg.assembly), seconds, cover };
        log(`thumbnail at the start: ${seconds}s from ${startImg ? 'the picked start image' : 'a frame of clip 1'}`);
      }
      const res = assemble({ clips: intro ? [intro.file, ...clips] : clips, keep: intro && keep ? [[[0, intro.seconds]], ...keep] : keep,
        joins: intro ? [cfg.creator?.introJoin || { xfade: 'fade', seconds: 0.3 }, ...joins] : joins, matchFrom: intro ? 1 : 0, music, out: raw, a: cfg.assembly });
      // Hook text on screen for the first seconds (upper third, clear of the TikTok/IG buttons).
      let out = path.join(dir, 'final', `${base}.mp4`);
      // Windows: an old final open in a player or the page cannot be replaced (EPERM). Use a new name then.
      try { fs.rmSync(out, { force: true }); } catch { out = path.join(dir, 'final', `${base}-${Date.now()}.mp4`); log(`old final is locked (open somewhere), writing ${path.basename(out)}`); }
      const txt = path.join(dir, 'final', 'hook.txt');
      const noText = E.noHook || !(plan.hookText || []).length;
      fs.writeFileSync(txt, (plan.hookText || []).join('\n') || ' ');
      const font = 'C\\:/Windows/Fonts/segoeuib.ttf';
      const tf = txt.replace(/\\/g, '/').replace(':', '\\:');
      const secs = (num(E.hookSeconds, 0.5, 30) ?? cfg.creator?.hookTextSeconds ?? 3) + (intro ? intro.seconds : 0);
      // Bold caps are about 0.62 em wide: fit the longest line into 88% of the width.
      const longest = Math.max(1, ...(plan.hookText || []).map((l) => String(l).length));
      const size = Math.round(Math.min(Math.round(cfg.assembly.height / 26), Math.floor((cfg.assembly.width * 0.88) / (longest * 0.62))) * (num(E.hookScale, 0.5, 1.6) ?? 1));
      const vf = `drawtext=fontfile='${font}':textfile='${tf}':fontsize=${size}:line_spacing=${Math.round(cfg.assembly.height / 90)}:text_align=C:fontcolor=white:borderw=6:bordercolor=black@0.85:x=(w-text_w)/2:y=h*${num(E.hookY, 0.03, 0.85) ?? 0.17}:enable='lt(t,${secs})'`;
      const hooked = path.join(dir, 'final', `${base}-hook.mp4`);
      if (noText) fs.copyFileSync(raw, hooked); else execFileSync('ffmpeg', ['-y', '-v', 'error', '-i', raw, '-vf', vf, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-preset', 'medium', '-crf', '18', '-c:a', 'copy', '-movflags', '+faststart', hooked], { stdio: ['ignore', 'pipe', 'pipe'] });
      fs.rmSync(raw, { force: true });
      // End text behind her, from the moment she finishes "follow mo 'ko / i-follow mo ako".
      // No fixed "FOLLOW MO 'KO!" any more (user, 2026-12-06): only the plan's own endText, different each video.
      const endText = E.noEndText ? [] : plan.endText?.length ? plan.endText : (cfg.creator?.endText || []);
      let endAt = null;
      const lastLine = String(plan.clips[plan.clips.length - 1].dialogue || '').trim();
      if (endText.length && lastLine) {
        const heard = checkSpeech(hooked, plan.clips.map((c) => c.dialogue || '').join(' ').trim());
        const ws = heard.words || [];
        const k = ws.map((x) => x.w).findIndex((x) => /follow/i.test(x));
        if (k < 0 && ws.length) endAt = Number((ws[ws.length - 1].e + 0.1).toFixed(2)); // no follow line: show it after her last word
        if (k >= 0) {
          let j = k; // through "mo 'ko" / "mo ako" right after it
          while (j < Math.min(ws.length - 1, k + 3) && !/(ko|ako)\W*$/i.test(ws[j].w)) j++;
          if (!/(ko|ako)\W*$/i.test(ws[j].w)) j = k;
          endAt = Number((ws[j].e + 0.1).toFixed(2));
        }
      }
      if (endText.length && num(E.endTextAt, 0, 600) !== null) endAt = num(E.endTextAt, 0, 600);
      if (endAt !== null) {
        const env = { ...process.env, END_Y: String(num(E.endTextY, 0.05, 0.9) ?? ''), END_SCALE: String(num(E.endTextScale, 0.3, 1.5) ?? '') };
        execFileSync('python', [path.join(ROOT, 'src', 'end_text.py'), hooked, out, String(endAt), ...endText], { stdio: ['ignore', 'pipe', 'pipe'], timeout: 900000, env });
        fs.rmSync(hooked, { force: true });
        log(`end text "${endText.join(' ')}" behind her from ${endAt}s`);
      } else {
        fs.renameSync(hooked, out);
        if (endText.length && lastLine) log('end text skipped: the follow line was not heard in the final video');
      }
      const { watermark, wmLines, handleFor } = await import('./media.mjs');
      const wmh = handleFor(ROOT, job);
      if (watermark(out, cfg.assembly, cfg.watermark, wmh)) log(`watermark: ${wmLines(cfg.watermark, wmh).join(' / ')}`);
      if (intro) { // the cover with its hook text, as an image for the post's cover
        try { execFileSync('ffmpeg', ['-y', '-v', 'error', '-ss', (intro.seconds / 2).toFixed(2), '-i', out, '-frames:v', '1', '-q:v', '2', path.join(dir, 'final', `${base}-thumb.jpg`)]); } catch {}
      }
      st.final = { out, seconds: res.seconds, music, keep, endAt, intro: intro ? { seconds: intro.seconds, file: intro.file } : null, at: new Date().toISOString() };
      saveJobState(job, st);
      log(`final video: ${out} (${res.seconds.toFixed(1)}s)${music ? `, music: ${path.basename(music)}` : ''}`);
    }
  };
  if (!commands[cmd]) die('commands: prompts, generate [--only N], redo <N>, assemble');
  await commands[cmd]();
}
