// Builds the 3 Flow prompts from one prompts.json so the character, outfit,
// product and background text is word-for-word identical in every clip.

export const BEATS = ['hook-problem', 'solution-benefits', 'promo-cta'];
// Demo ads (user, 2026-11-27): 1 or 2 clips where she SHOWS how the product is used, with quick
// shot cuts inside each clip (her, the product in use, the pet). Older ads keep 3 clips.
export const beatsFor = (n) => (n === 1 ? ['demo-cta'] : n === 2 ? ['hook-demo', 'demo-cta'] : BEATS);
export const isDemo = (plan) => (plan?.clips?.length || 3) <= 2;
export const SHOT_FOCUS = ['character', 'product', 'pet'];
const shotTimes = (t) => { const m = /^\s*(\d+(?:\.\d+)?)\s*-\s*(\d+(?:\.\d+)?)\s*s?\s*$/.exec(String(t || '')); return m ? [Number(m[1]), Number(m[2])] : null; };
// product: "hidden" (not in the clip), "enters" (brought into view on productCue words), "shown" (visible throughout).
export const PRODUCT_STATES = ['hidden', 'enters', 'shown'];

const norm = (t) => String(t || '').toLowerCase().replace(/[^a-zñ0-9\s]/g, ' ').split(/\s+/).filter(Boolean);

// Words (or 2-word phrases) the script itself says twice in a row.
export function scriptRepeats(text) {
  const w = norm(text);
  const out = [];
  for (const n of [1, 2]) {
    for (let i = 0; i + 2 * n <= w.length; i++) {
      if (w.slice(i, i + n).join(' ') === w.slice(i + n, i + 2 * n).join(' ')) out.push(w.slice(i, i + n).join(' '));
    }
  }
  return out;
}

// Frames mode only works when the start frame already holds everything the clip needs:
// either the product stays hidden, or it was already visible at the end of the previous clip.
export function chooseMode(plan, index, chainMode) {
  if (index === 0 || chainMode !== 'frames') return 'Ingredients';
  // timeSkip: the clip starts a moment later (e.g. after rinsing), so it is built fresh from the
  // character and product images instead of the previous last frame.
  if (plan.clips[index].timeSkip) return 'Ingredients';
  const cur = plan.clips[index].product;
  const prev = plan.clips[index - 1].product;
  return cur === 'hidden' || prev !== 'hidden' ? 'Frames' : 'Ingredients';
}

// Things Flow's voice keeps getting wrong, checked before any credits are spent:
// - digits and decimals ("2.4 kilo" came out as "2.3"/"2.34"),
// - units, symbols and all-caps abbreviations (read letter by letter or skipped),
// - coined brand words ("Completibay" came out as "complete obey"): product.sayAs maps the
//   label spelling to how it must be said ("Completibay": "Complete-Tibay"); the dialogue
//   must use the sayAs spelling,
// - the same word again within 3 words ("anak natin ... anak"), which invites a restart.
export function speechRisks(dialogue, plan) {
  const d = String(dialogue || '');
  const out = [];
  if (/\d/.test(d)) out.push('has digits: drop numbers, sizes and prices from the line (show them on the pack instead) or write them as simple words');
  if (/\b(point|punto)\b/i.test(d)) out.push('has a decimal ("point"): drop it');
  const unit = d.match(/\b(kg|kgs|g|mg|ml|oz|lbs?|pcs?|php|kilos?|grams?|liters?|litro)\b|[%₱&/+@#]/i);
  if (unit) out.push(`has a unit or symbol "${unit[0]}": drop it`);
  const caps = d.match(/\b[A-Z]{2,}\b/g);
  if (caps) out.push(`has all-caps "${caps.join('", "')}": write it the way it is said`);
  const sayAs = plan?.product?.sayAs || {};
  // Every label word spoken in the line needs a sayAs entry (it may map to itself), so its
  // pronunciation is decided on purpose before generating.
  for (const t of plan?.product?.exactText || []) {
    for (const word of norm(t)) {
      if (word.length >= 4 && !/^\d/.test(word) && norm(d).includes(word) && !Object.keys(sayAs).some((k) => norm(k).includes(word))) {
        out.push(`says the label word "${word}": add product.sayAs["${word}"] with how it is pronounced (it may map to itself)`);
      }
    }
  }
  for (const word of Object.keys(sayAs)) {
    if (new RegExp(`\\b${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(d) && word.toLowerCase() !== String(sayAs[word]).toLowerCase()) {
      out.push(`says "${word}": use the sayAs spelling "${sayAs[word]}"`);
    }
  }
  const w = norm(d);
  for (let i = 0; i < w.length; i++) {
    for (const j of [i + 2, i + 3]) {
      // "pagod na pagod" style doubling is normal Tagalog and is allowed.
      if (j < w.length && w[i] === w[j] && w[i].length >= 3 && !(j === i + 2 && w[i + 1] === 'na')) out.push(`says "${w[i]}" twice within 3 words: reword (it invites a restart)`);
    }
  }
  return [...new Set(out)];
}

export function countWords(text) {
  return String(text || '').trim().split(/\s+/).filter(Boolean).length;
}

// Sound mode per clip (user, 2026-11-26: mix voice-over, modelling and lip-sync, like the
// character videos). lipsync = she talks to the camera (the old default); voiceover = her voice
// over the scene, mouth closed; model = no words, she shows/uses the product.
// modelvo (user, 2026-11-26): she models the product while her voice-over talks about it.
export const AD_VOICES = ['lipsync', 'voiceover', 'model', 'modelvo', 'silent'];
export const adVoice = (c) => c?.voice || 'lipsync';

// Colour tone of the product (from promptName, else name), for the contrast rule. Dark wins when
// both appear ("khaki green", "dark navy"); unknown or mid tones give "".
const WB = String.fromCharCode(92) + 'b'; // \b, built so shell edits keep it
const W = (alts) => new RegExp(WB + '(' + alts + ')' + WB, 'i');
const TONE_DARK = W('black|navy|dark|deep|maroon|burgundy|wine|red|brown|chocolate|coffee|mocha|emerald|forest|olive|army|khaki[- ]green|charcoal|plum|teal|royal blue|bottle green|hunter green');
const TONE_LIGHT = W('white|off-white|cream|ivory|beige|apricot|nude|pastel|light|pale|baby|sky|mint|lavender|lilac|peach|blush|sand|oatmeal|champagne|yellow|tan|khaki');
export const STYLE_DARK = W('black|navy|charcoal|dark|brown|maroon|olive');
export const STYLE_LIGHT = W('white|off-white|cream|ivory|beige|light|pale|oatmeal|sand');
const STYLE_LIGHT_ONLY = W('white|off-white|cream|ivory');
export function productTone(p = {}) {
  const t = String(p.promptName || p.name || '');
  if (TONE_DARK.test(t) && !/(light|pale)[- ](navy|brown|red|olive)/i.test(t)) return 'dark';
  if (TONE_LIGHT.test(t)) return 'light';
  return '';
}
export const wornWatch = (p = {}) => p.wearable === true && /\bwatch\b/i.test(`${p.name || ''} ${p.promptName || ''}`);
export function validatePlan(plan, cfg) {
  const errors = [];
  const req = (cond, msg) => { if (!cond) errors.push(msg); };
  // Simple plans (style "simple", user 2026-11-27): every field Flow reads is a few plain words.
  if (plan?.style === 'simple') {
    const words = (s) => String(s || '').trim().split(/\s+/).filter(Boolean).length;
    const cap = (s, n, name) => req(words(s) <= n, `${name}: keep it to ${n} words or fewer (simple prompts), now ${words(s)}`);
    cap(plan.character?.look, 25, 'character.look'); cap(plan.character?.outfit, 12, 'character.outfit');
    cap(plan.setting, 30, 'setting'); cap(plan.lighting, 12, 'lighting'); cap(plan.product?.usage, 30, 'product.usage');
    cap(plan.product?.labelLayout, 45, 'product.labelLayout'); cap(plan.product?.promptName, 8, 'product.promptName');
    (plan.clips || []).forEach((c, i) => {
      cap(c.delivery, 10, `clip ${i + 1} delivery`);
      if (Array.isArray(c.shots)) c.shots.forEach((s, k) => { cap(s.camera, 12, `clip ${i + 1} shot ${k + 1} camera`); cap(s.action, 25, `clip ${i + 1} shot ${k + 1} action`); });
      else { cap(c.camera, 15, `clip ${i + 1} camera`); cap(c.action, 30, `clip ${i + 1} action`); cap(c.endPose, 12, `clip ${i + 1} endPose`); }
    });
  }
  const limit = cfg?.dialogueWordLimit || { min: 8, max: 24 };

  req(plan && typeof plan === 'object', 'prompts.json must be an object');
  if (!plan) return errors;
  req(plan.product?.name, 'product.name is required');
  // Wearable product (user, 2026-12-01: a dress): she wears it, so the outfit IS the product; no
  // t-shirt rule and no label text, but it must stay modest (no cleavage, no short skirt).
  const wearable = plan.product?.wearable === true;
  if (wearable) plan.product.exactText = Array.isArray(plan.product.exactText) ? plan.product.exactText : [];
  req(wearable || (Array.isArray(plan.product?.exactText) && plan.product.exactText.length > 0),
    'product.exactText must list the label text exactly as printed');
  req(wearable || plan.product?.labelLayout, 'product.labelLayout is required: where each printed word sits on the pack, top to bottom (Flow swapped "COMPLETIBAY" for "FORTIFIED" without it)');
  req(plan.product?.usage, 'product.usage is required: the correct way to use it, step by step (from the label or brand page)');
  req(plan.character?.look, 'character.look is required');
  req(plan.character?.outfit, 'character.outfit is required (same outfit in every clip)');
  // A garment that shows skin by design needs the under-layer; bottoms need a closed top (user, 2026-12-01).
  if (wearable) {
    const desc = `${plan.product?.name || ''} ${plan.product?.title || ''} ${plan.product?.promptName || ''} ${plan.character?.outfit || ''}`;
    if (/\b(pants|trousers|jeans|shorts|skirt|leggings|culottes|slacks)\b/i.test(desc) && !/\b(dress|gown|jumpsuit|romper|set|terno)\b/i.test(desc)) req(String(plan.product?.top || '').trim(), 'product.top is required for pants or a skirt: a closed top covering the chest and the whole tummy (e.g. "a loose plain white crew-neck t-shirt, tucked in")');
    req(!/crop|cleavage|low[- ]cut|tube|spaghetti|halter|off[- ]shoulder|sleeveless/i.test(`${plan.product?.top || ''} ${plan.product?.underLayer || ''}`), 'product.top / product.underLayer must be closed and modest (no crop, low cut, sleeveless or off-shoulder)');
    // User rule (Doncher12 Sage2, 2026-12-02): every Doncher12 infinity dress is worn over a plain white crew-neck t-shirt.
    if (/doncher12/i.test(`${plan.product?.name || ''} ${plan.product?.title || ''}`)) req(/white/i.test(plan.product?.underLayer || '') && /crew/i.test(plan.product?.underLayer || ''), 'product.underLayer is required for Doncher12 dresses: "a fitted plain pure white crew-neck short-sleeve t-shirt, never tinted" (user rule; never leave it out)');
    // Contrast styling (user, 2026-12-04: "if the product is a dark colour, the inner shirt must
    // contrast it, like light colours; same with pants"): a dark product gets light styling pieces,
    // a light product gets dark ones, so the product stands out and is never mistaken for the set.
    const tone = productTone(plan.product);
    const styling = `${plan.product?.underLayer || ''} ${plan.product?.top || ''}`;
    if (tone === 'dark' && styling.trim()) req(!STYLE_DARK.test(styling) && STYLE_LIGHT.test(styling), `the product is a dark colour, so product.underLayer / product.top (inner shirt, pants) must be a LIGHT contrasting colour such as white, cream, ivory, beige or light grey, never black, navy, charcoal or dark (now: "${styling.trim()}")`);
    if (tone === 'light' && styling.trim() && !/doncher12/i.test(`${plan.product?.name || ''} ${plan.product?.title || ''}`)) req(STYLE_DARK.test(styling) && !STYLE_LIGHT_ONLY.test(styling), `the product is a light colour, so product.underLayer / product.top (inner shirt, pants) must be a DARK contrasting colour such as black, navy or charcoal (now: "${styling.trim()}")`);
  }
  if (wearable) req(!/cleavage|low-cut|plunging|v-neck|\bmini\b|short (skirt|dress)|sheer|see-through|crop ?top|bikini|lingerie|backless|strapless/i.test(plan.character?.outfit || ''), 'character.outfit (the worn product) must be described modestly: no cleavage, low or plunging neckline, mini or short skirt, sheer, backless or strapless wording');
  else req(/\bt-?shirt\b|\btee\b/i.test(plan.character?.outfit || ''), 'character.outfit must be a t-shirt (modest, never revealing)');
  // A worn watch product (Palluvion watch, 2026-12-08): the watch itself is the outfit, so "watch"
  // is allowed in outfit only; every other jewelry word stays banned.
  const isWatch = wearable && wornWatch(plan.product);
  req(!/earring|stud|hoop|piercing|necklace|pendant|chain|bracelet|bangle|\brings?\b|watch|jewel|accessor/i.test(`${plan.character?.look}`)
    && !(isWatch ? /earring|stud|hoop|piercing|necklace|pendant|chain|bracelet|bangle|\brings?\b|jewel/i : /earring|stud|hoop|piercing|necklace|pendant|chain|bracelet|bangle|\brings?\b|watch|jewel|accessor/i).test(`${plan.character?.outfit}`), 'no jewelry or accessories anywhere (earrings, piercings, necklaces, bracelets, rings, watches)');
  req(['male', 'female'].includes(plan.character?.gender), 'character.gender must be "male" or "female"');
  req(plan.character?.voice, 'character.voice is required (e.g. "young Filipino man, warm and casual")');
  req(plan.setting, 'setting is required (one shared background for every clip)');
  req(plan.lighting, 'lighting is required (one fixed lighting for every clip, e.g. "soft warm afternoon daylight from the window on the left")');
  req(Array.isArray(plan.clips) && plan.clips.length >= 1 && plan.clips.length <= 3, 'clips must have 1 or 2 entries (a demo ad; old ads have 3)');
  const beats = beatsFor(plan.clips?.length), demo = isDemo(plan);

  (plan.clips || []).forEach((c, i) => {
    const n = i + 1;
    req(c.beat === beats[i], `clip ${n}: beat must be "${beats[i]}"`);
    if (demo) {
      // A demo clip shows the product in use, in 2-3 quick shots with hard cuts.
      req(c.product !== 'hidden', `clip ${n}: a demo clip shows the product being used; product cannot be "hidden"`);
      const shots = Array.isArray(c.shots) ? c.shots : [];
      req(shots.length >= 2 && shots.length <= 3, `clip ${n}: shots must list 2-3 shots (quick cuts inside the clip: her, the product in use, the pet)`);
      let at = 0;
      shots.forEach((s, k) => {
        const t = shotTimes(s.time);
        req(t && t[0] === at && t[1] - t[0] >= 2 && t[1] <= 10, `clip ${n} shot ${k + 1}: time must be like "${at}-${Math.min(10, at + 4)}s" (in order from 0 to 10s, each at least 2 seconds)`);
        if (t) at = t[1];
        req(SHOT_FOCUS.includes(s.focus), `clip ${n} shot ${k + 1}: focus must be one of ${SHOT_FOCUS.join(', ')}`);
        req(s.camera && s.action, `clip ${n} shot ${k + 1}: camera and action are required`);
      });
      req(shots.some((s) => s.focus === 'product'), `clip ${n}: at least one shot must focus on the product being used (hands and label in close-up)`);
      req(!shots.length || shots[shots.length - 1].focus === 'character', `clip ${n}: the last shot must show her (it ends on endPose; the next clip starts from that frame)`);
    }
    req(c.camera, `clip ${n}: camera is required`);
    req(c.action, `clip ${n}: action is required`);
    req(c.delivery, `clip ${n}: delivery is required (emotion, tone and pace for this line, e.g. "worried and sincere, like confiding to a friend")`);
    req(c.endPose, `clip ${n}: endPose is required (how the clip ends, so the next clip can start from it)`);
    req(PRODUCT_STATES.includes(c.product), `clip ${n}: product must be one of ${PRODUCT_STATES.join(', ')} (decide from the dialogue)`);
    const mode = adVoice(c);
    req(AD_VOICES.includes(mode), `clip ${n}: voice must be one of ${AD_VOICES.join(', ')}`);
    if (c.product === 'enters' && mode !== 'model' && mode !== 'silent') {
      req(c.productCue && norm(c.dialogue).join(' ').includes(norm(c.productCue).join(' ')),
        `clip ${n}: productCue must be words from the dialogue where the product comes into view`);
    }
    if (c.product === 'hidden') {
      const brand = norm(plan.product?.name)[0];
      const txt = norm(`${c.action} ${c.endPose}`).join(' ');
      req(!/\b(product|bottle|jar|tube|box|pack|sachet)\b/.test(txt) && !(brand && txt.includes(brand)),
        `clip ${n}: product is "hidden" but action/endPose mention it`);
    }
    const w = countWords(c.dialogue);
    if (mode === 'model' || mode === 'silent') { req(!w, `clip ${n}: voice "${mode}" has no words; leave dialogue ""`); return; }
    const reps = scriptRepeats(c.dialogue);
    req(!reps.length, `clip ${n}: dialogue repeats "${reps.join('", "')}"; say each word once`);
    for (const r of speechRisks(c.dialogue, plan)) errors.push(`clip ${n}: dialogue ${r}`);
    const [min, max] = mode === 'voiceover' || mode === 'modelvo' ? [5, 18] : [limit.min, limit.max];
    req(w >= min && w <= max,
      `clip ${n}: ${mode === 'voiceover' ? 'voice-over' : 'dialogue'} has ${w} words; must be ${min}-${max} to fit 10 seconds`);
  });
  for (const e of sensitiveProblems(plan)) errors.push(e);
  return errors;
}

// TikTok "Misleading health and beauty claims" (PanOxyl was flagged, 2026-11-18): products for
// sensitive body conditions need extra care. Words that mark such a product:
const SENSITIVE = /\b(acne|pimples?|tigyawat|breakouts?|blemish\w*|scars?|peklat|dark ?spots?|pigment\w*|melasma|whiten\w*|brighten\w*|pampaputi|wrinkles?|kulubot|anti-?aging|hair ?loss|hair ?fall|panlalagas|kalbo|teeth whiten\w*|eczema|psoriasis|rosacea|stretch ?marks?)\b/i;
// The condition must never be SHOWN on the AI character (reads as a manipulated before/after).
const SHOWN = /\b(pimples?|acne|tigyawat|breakouts?|blemish\w*|spots?|scars?|peklat|wrinkles?|kulubot|bald\w*|thinning|redness|bumps?)\b/i;
const TIMEFRAME = /\b(\d+|isang|dalawang|tatlong|ilang)\s*(araw|linggo|buwan|days?|weeks?|months?|minutes?|minuto|oras|hours?)\b|\b(overnight|instant\w*|agad-agad|in no time|sa isang gabi|magdamag)\b/i;

export function isSensitive(plan) {
  const p = plan?.product || {};
  return p.sensitive === true || SENSITIVE.test(`${p.name || ''} ${(p.exactText || []).join(' ')} ${p.usage || ''}`);
}

export function sensitiveProblems(plan) {
  if (!isSensitive(plan)) return [];
  const out = [];
  if (plan.product?.sensitive !== true) out.push('product.sensitive must be true: this product treats a sensitive body condition (TikTok health/beauty claim rules)');
  const look = `${plan.character?.look || ''}`;
  if (SHOWN.test(look)) out.push(`character.look must not show the condition ("${look.match(SHOWN)[0]}"): she talks about it, never shows it`);
  (plan.clips || []).forEach((c, i) => {
    const vis = `${c.action || ''} ${c.endPose || ''}`;
    if (SHOWN.test(vis)) out.push(`clip ${i + 1}: action/endPose must not show the condition ("${vis.match(SHOWN)[0]}")`);
    if (TIMEFRAME.test(c.dialogue || '')) out.push(`clip ${i + 1}: dialogue has a timeframe ("${c.dialogue.match(TIMEFRAME)[0]}"): never say how fast it works`);
  });
  // Effect lines must be personal experience: the clip that names the benefit uses "ko/ako/sa akin".
  const effect = (plan.clips || []).filter((c) => /\b(acne|pimples?|tigyawat|breakouts?|spots?|kinis|linis|puti|kulubot|buhok)\b/i.test(c.dialogue || ''));
  for (const c of effect) {
    if (!/\b(ko|ako|akin|ko na|sa akin)\b/i.test(c.dialogue)) out.push(`clip ${plan.clips.indexOf(c) + 1}: say the effect as your own experience ("sa akin", "ginagamit ko"), not as a promise`);
  }
  return out;
}

// opts.frames: clip starts from a start frame (Flow "Frames" mode) instead of ingredient images.

// Simple prompts (user, 2026-11-27: "make all prompts really simple so it won't complicate things").
// The long prompt (2,500 words) gave Flow too many rules to juggle; it mixed up people, pets and
// places. A short prompt with one line per thing, in plain words, is the default now.
// config promptStyle "full" brings the old long prompt back.
const cut = (s, n) => { const w = String(s || '').trim().replace(/[.;,\s]+$/, '').split(/\s+/); return w.slice(0, n).join(' ') + (w.length > n ? '…' : ''); };
export function buildSimplePrompt(plan, index, opts = {}) {
  const c = plan.clips[index], ch = plan.character, p = plan.product;
  const he = ch.gender === 'male' ? 'he' : 'she', his = ch.gender === 'male' ? 'his' : 'her';
  const who = ch.gender === 'male' ? 'The man' : 'The woman';
  const total = plan.clips.length;
  const shots = Array.isArray(c.shots) && c.shots.length >= 2 ? c.shots : null;
  const pet = opts.pet?.breed ? opts.pet : null;
  const mode = adVoice(c);
  const im = opts.imgs || {};
  const nth = (k) => (k ? ` (${k}${['th', 'st', 'nd', 'rd'][k % 10 > 3 || [11, 12, 13].includes(k % 100) ? 0 : k % 10]} image)` : '');
  // 2026-12-05 (user: "why did it have a tiktok watermark? remove that. we already have a default
  // watermark in the middle"): Flow draws a TikTok logo when the prompt names the app (lesson 36), so
  // the prompt never says "TikTok" (was: "real TikTok UGC style").
  const lines = [
    `Vertical 9:16 realistic phone video, 10 seconds${shots ? `, ${shots.length} quick shots with hard cuts` : ', one continuous shot'}. Realistic lighting, smooth natural movement, real phone-shot UGC style.`,
  ];
  // Continuity (mcppc clip 2, 2026-11-27: clip 2 opened on a new pose with new pouches in her hands).
  if (index > 0 && !c.timeSkip) lines.push(`The video starts exactly on the first image, the last frame of the previous clip: the same framing, pose and spot, the same things in ${his} hands${pet ? `, ${pet.name || 'the pet'} in the same place` : ''}. The first shot continues that moment before any cut.`);
  if (index > 0 && c.timeSkip) lines.push(`${c.timeSkip}. Same person, outfit and place.`);
  const wear = p.wearable === true;
  lines.push(`${who}${nth(im.character)}: the person in the character image; same face, hairstyle, skin tone and identity, 100% unchanged${wear ? `: exactly her face shape, cheeks, eyes, nose, lips, hair and body as in that image, nothing changed or made slimmer, older or younger. ${cut(ch.look, 40)}` :`. ${cut(ch.look, 40)}`}. ${wear ? `Wearing the actual product${nth(im.product)}: ${cut(ch.outfit, 15)}, exactly as in the product image (same colour, pattern, cut and length)` : `Wearing ${cut(ch.outfit, 15)}`}. ${wornWatch(p) ? `The product watch on ${his} left wrist is the only accessory: no earrings, no necklace, no bracelets, no rings, no other watch or jewelry: bare ears, neck and right wrist; bare fingers, no rings on any finger.` : 'No earrings, no necklace, no bracelets, no rings, no jewelry at all: bare ears, neck and wrists; bare fingers, no rings on any finger.'}`);
  // Modest styling of worn products (user, 2026-12-01): a closed top with pants or skirts, a plain
  // t-shirt under a dress with a low neckline, bare shoulders or underarms. Written positively.
  if (wear && p.underLayer) lines.push(`Under the ${p.promptName || p.name || 'product'} ${he} wears ${cut(p.underLayer, 15)}, covering her chest, shoulders and underarms; the ${p.promptName || p.name || 'product'} on top keeps its exact look.`.replace(/her chest/, `${his} chest`));
  if (wear && p.top) lines.push(`With it ${he} wears ${cut(p.top, 15)}, closed and covering ${his} chest and the whole tummy.`);
  if (pet) lines.push(`${pet.name || 'Her pet'}${nth(im.pet)}: ${his} ${pet.breed} ${pet.species}, ${cut(pet.short || pet.coat || pet.look, 30)}. The only animal.`);
  // Philippines only (user, 2026-12-04: "the background must only be here in the Philippines").
  lines.push(`Place${nth(im.place)}, in the Philippines: ${cut(plan.setting, 40)}. Same place in every shot.${im.place ? ' Copy the place from that image; ignore any animal or person in it.' : ''}`);
  lines.push(`Light: ${cut(plan.lighting, 20)}.`);
  if (c.product === 'hidden') lines.push('No product in this scene.');
  else if (wear) lines.push(`PRODUCT LOCK 100%: the ${p.promptName || p.name} is what ${he} wears; its exact colour, pattern, fabric, cut, length and every detail stay as in the product image in every frame.`);
  else {
    // promptName (mcppc clip 1, 2026-11-27): the project title "Mr.Vet Cat Party Pouch Combo" was printed on the pouch as "CAT PARTY POUCH".
    // Flow prints the words it reads (mcppc, 2026-11-27: "Never a second Mr.Vet" gave two Mr.Vet).
    // So the brand word is written ONCE in the whole prompt: in the label line when the layout
    // names it (that is where it is printed), else in the product line. Negative clauses
    // ("never green", "never a second Mr.Vet") are dropped clause by clause, so "All pouches BLUE,
    // never green" keeps "All pouches BLUE".
    const brand = p.exactText?.[0] || '';
    const esc = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const brandRe = brand ? new RegExp(esc(brand), 'gi') : null;
    const NEG = /\b(never|not|no|second|twice|again|don'?t|avoid)\b/i;
    let label = p.labelLayout ? String(p.labelLayout).split(/(?<=[.;])\s+/)
      .map((t) => t.replace(/[.;]\s*$/, '').split(/,\s*/).filter((x) => !NEG.test(x)).join(', '))
      .filter(Boolean).join('. ').trim() : '';
    if (brandRe) { let seen = 0; label = label.replace(brandRe, (m) => (seen++ ? 'it' : m)); }
    const labelHasBrand = !!brandRe && new RegExp(esc(brand), 'i').test(label);
    const baseName = p.promptName || `${brand} ${p.title || p.name}`;
    const name = labelHasBrand ? baseName.replace(brandRe, '').replace(/\s+/g, ' ').trim() : baseName;
    lines.push(`Product: the ${name}, exactly as in the product image${nth(im.product)}. PRODUCT LOCK 100%: the exact packaging, shape, size, colours, logo, label, cap or lid and graphics of the product image, unchanged in every frame. Label readable. Held in a hand or resting on a surface, never floating.${c.product === 'shown' && !shots ? ` ${he[0].toUpperCase() + he.slice(1)} holds it naturally and presents it clearly toward the camera, label to the lens, with a friendly natural smile.` : ''}`);
    if (label) lines.push(`Label: ${cut(label, 45).replace(/[.…]+$/, '')}. Each printed word appears once.`);
    if (c.product === 'enters') lines.push(`${he[0].toUpperCase() + he.slice(1)} brings it into view while saying "${c.productCue}".`);
  }
  if (shots) {
    lines.push(`${wear ? "Garment details" : "How to use it"}: ${cut(p.usage, 40)}.`);
    lines.push('Shots:');
    for (const s of shots) lines.push(`${String(s.time).replace(/\s/g, '')}: ${cut(s.camera, 20)}. ${cut(s.action, 35)}.`);
  } else {
    lines.push(`Camera: ${cut(c.camera, 25)}.`);
    lines.push(`Action: ${cut(c.action, 40)}. Ends with: ${cut(c.endPose, 15)}.`);
  }
  const line = String(c.dialogue || '').trim();
  if (mode === 'lipsync') lines.push(`${he[0].toUpperCase() + he.slice(1)} says to the camera in Filipino, once, clearly: "${line}"`, 'Natural lip-sync and a natural Tagalog speaking voice, conversational, like a real phone-shot UGC video.'); // no app name (user, 2026-12-05: TikTok watermark)
  else if ((mode === 'voiceover' || mode === 'modelvo') && line) lines.push(`Voice-over in ${his} own voice, Filipino, once: "${line}"`, `${his[0].toUpperCase() + his.slice(1)} lips stay closed.`);
  else lines.push(`No speech. Only small natural sounds.`);
  if ((mode === 'model' || mode === 'modelvo') && wear) lines.push(`${he[0].toUpperCase() + he.slice(1)} models it like a real try-on video, framed as each shot says: walks toward the camera at a real pace, then a slow twirl or half spin that shows the side and back (the garment swings naturally and keeps its exact look), a look back over the shoulder, a hand on the hip or adjusting the garment, her face big and clear, then a soft smile.`);
  else if (mode === 'model' || mode === 'modelvo') lines.push(`${he[0].toUpperCase() + he.slice(1)} models it: an easy walk toward the camera or one slow turn, then a soft smile.`);
  if (c.delivery) lines.push(`Mood: ${cut(c.delivery, 15)}.`);
  lines.push(`No music, no text, no subtitles, no watermark, no other people.${total > 1 ? '' : ''}`);
  // 2026-12-05 (user: "why did it have a tiktok watermark? remove that"): the same NO WATERMARK line as the full prompt.
  lines.push('NO WATERMARK: a clean original camera video, never a re-posted social clip: no logo, app icon, username or @handle in any corner, at any moment.');
  return lines.join('\n');
}

export function buildPrompt(plan, index, opts = {}) {
  if (!opts.full) return buildSimplePrompt(plan, index, opts);
  const c = plan.clips[index];
  const ch = plan.character;
  const p = plan.product;
  const voiceGender = ch.gender === 'male' ? 'male' : 'female';
  const label = p.exactText.map((t) => `"${t}"`).join(', ');
  const chSrc = opts.frames ? 'the start frame' : opts.charScene?.length ? 'the leftmost picture of the character reference image' : 'the character reference image';
  const pSrc = opts.frames ? 'the start frame' : 'the product reference image';
  const fidelity = `Keep the packaging, shape, colors, logo and every printed word identical to the reference (${label}). Do not change, translate, misspell, blur or add any text on the product. Keep the label facing the camera and readable whenever the product is shown.${p.labelLayout ? ` LABEL LAYOUT, exactly as on the reference: ${p.labelLayout}. Each printed word stays only in its own place; never copy one label word into another spot (for example never write the product name inside a badge that carries a different word).` : ''}`;
  let productLine;
  if (c.product === 'hidden') {
    productLine = `PRODUCT: no product appears in this scene at all: nothing in ${ch.gender === 'male' ? 'his' : 'her'} hands, no bottle or packaging anywhere in frame.`;
  } else if (c.product === 'enters') {
    productLine = `PRODUCT: not visible at the start of this scene. The character brings it into view exactly while saying "${c.productCue}", not before. It is the exact product in ${pSrc}: ${p.name}. ${fidelity}`;
  } else {
    productLine = `PRODUCT: visible in this scene: the exact product in ${pSrc}: ${p.name}. ${fidelity}`;
  }

  const total = plan.clips.length;
  let continuity = total === 1 ? 'This is the whole ad in one clip.' : `This is scene 1 of ${total} of one continuous ad.`;
  if (index > 0 && c.timeSkip) {
    continuity = `This is scene ${index + 1} of ${total} of one ad. ${c.timeSkip}. Same person, same outfit, same setting, same lighting and same camera height as the previous scenes.`;
  } else if (index > 0 && opts.frames) {
    continuity = `This is scene ${index + 1} of ${total} of one continuous ad. The video begins exactly on the start frame (the last frame of the previous scene): same person, pose, framing, lighting and background. Continue the action smoothly from it.`;
  } else if (index > 0) {
    continuity = `This is scene ${index + 1} of ${total} of one continuous ad. The first ingredient image is the last frame of the previous scene: start from exactly that frame (same pose, position, framing, lighting and background) and continue the action smoothly.`;
  }

  const shots = Array.isArray(c.shots) && c.shots.length >= 2 ? c.shots : null;
  const he = ch.gender === 'male' ? 'he' : 'she', his = ch.gender === 'male' ? 'his' : 'her';
  const focusText = { character: `on ${his} face and reaction`, product: 'on the product in use: hands and product in close-up, label readable', pet: `on ${opts.pet?.name || 'the pet'}` };
  return [
    shots
      ? `Vertical 9:16 UGC-style smartphone video, 10 seconds, realistic, natural lighting, edited like a real phone-shot product demo:${shots.length} quick shots joined by clean hard cuts inside this one clip, all in the same place at the same moment, the action continuing across the cuts.`
      : 'Vertical 9:16 UGC-style smartphone video, 10 seconds, one continuous shot, realistic, natural lighting.',
    'START: the very first frame is already this scene, in motion. Never begin with, flash, freeze on or cut from any reference image; the reference images are only for the look of the person and product, never shown as frames.',
    continuity,
    `CHARACTER: the person in ${chSrc}, unchanged face and hair. ${ch.look}. Wearing ${p.wearable === true ? `the product, ${ch.outfit}, exactly as in the product reference image (same colour, pattern, cut and length), worn modestly` : `${ch.outfit}: a modest, non-revealing t-shirt`}. NO JEWELRY OR ACCESSORIES ANYWHERE: no earrings, studs, hoops or ear cuffs; no piercings on the face, nose, lips, eyebrows or ears; no necklaces, chains or pendants; no bracelets, bangles or rings; no watches or smart bands; no hair clips. Bare earlobes, bare neck, bare wrists and bare fingers. Long hair worn down in front of both ears so the ears stay covered. Same person and same outfit in every scene.`,
    productLine,
    ...(c.product === 'hidden' ? [] : [
      'HANDLING: real-world physics. The product is always either held firmly in a hand or resting on a solid surface; it never floats, hovers, slides by itself or changes size. When it is put down, the hand places it on a visible surface and it stays there.',
      `CORRECT USE: ${p.usage}. When applying, the hands touch only the body part being treated; they never rub, massage or stroke the product container itself.`
    ]),
    'NATURAL MOVEMENT: slow, relaxed, everyday gestures. Hands touch hair, face and skin gently; hair always stays whole and attached, flowing naturally, never cut, broken, sliced, detached or clumped; fingers, hands and faces keep normal shapes.',
    ...(opts.charScene?.length ? [`SCENE REFERENCE: the character reference image shows side by side, from left to right: her; ${opts.charScene.join('; ')}. It is only a reference, never shown as a frame: the place must look exactly like it in every shot (same walls, door, railing, floor, background view and light), never a different porch, fence, window or garden${opts.pet?.breed ? ', and the animal is exactly that pet' : ''}.`] : []),
    ...(opts.scene?.length ? [`SCENE REFERENCE: the last reference image shows ${opts.scene.length > 1 ? `side by side, from left to right: ${opts.scene.join('; ')}` : opts.scene[0]}. It is only a reference, never shown as a frame: the place must look exactly like it (same surfaces, background, view and light)${opts.pet?.breed ? ', and the animal is exactly that pet' : ''}.`] : []),
    ...(opts.pet?.breed ? [`PET: ${opts.pet.name || 'her pet'}, the ${opts.pet.breed} ${opts.pet.species}${opts.scene?.length ? ' from the pet photo (the leftmost picture of the scene reference image)' : opts.charScene?.length ? ' from the pet photo in the character reference image' : ''}, exactly the same animal in every frame.`, `PET MATCH: ${opts.pet.name || 'the pet'} must match the pet photo 90-100%: the same coat color and pattern, the same fur length and texture, the same ruff and tail, the same face, ears and eye color, and the same collar, visible in every shot where the neck shows. Never add stripes, spots or markings the photo does not have, never shorten the fur, never change the color. Any other animal in a reference image is not her pet: ignore it.`, `PET LOOK, as in the photo (${String(opts.pet.look || '').trim().replace(/[.;,\s]+$/, '')}): a real purebred ${opts.pet.breed} with true breed features, real fur and calm, natural animal movement; it stays in the scene with her and is never dressed up.`] : []),
    `SETTING: ${plan.setting}. Same background in all scenes.`,
    `LIGHTING: ${plan.lighting}. Identical in every scene and shot: same light direction, color temperature, brightness, shadows and exposure from the first frame to the last; no flicker, no change in time of day.`,
    ...(shots ? [
      `DEMONSTRATION: ${he} shows how to use the product, step by step, exactly as in CORRECT USE, on the right target; never just holding the package up.`,
      `SHOTS, in this order, with hard cuts (same person, outfit, place and light in every shot): ${shots.map((s) => `[${String(s.time).replace(/\s/g, '')}] ${s.camera}, focus ${focusText[s.focus] || s.focus}: ${s.action}`).join(' CUT TO ')}.`,
      `ACTION: ${c.action}. The last shot ends with: ${c.endPose}.`,
      ...(adVoice(c) === 'lipsync' || adVoice(c) === 'voiceover' || adVoice(c) === 'modelvo' ? [`The voice runs on across the cuts at the same pace; in a shot without ${his} face it continues off-screen.`] : []),
    ] : [
      `CAMERA: ${c.camera}.`,
      `ACTION: ${c.action}. The scene ends with: ${c.endPose}.`,
    ]),
    ...soundLines(c, ch, opts, voiceGender),
    'NO WATERMARK: a clean original camera video, never a re-posted social clip: no watermark, logo, app icon, username, @handle, caption or text overlay anywhere in the frame, in any corner, at any moment.',
    `No subtitles, no captions, no on-screen text overlays, no other people${opts.pet?.breed ? ' (her pet is the only animal)' : ''}.`
  ].join('\n');
}

function soundLines(c, ch, opts, voiceGender) {
  const he = ch.gender === 'male' ? 'he' : 'she', his = ch.gender === 'male' ? 'his' : 'her';
  const mode = adVoice(c);
  const noMusic = 'AUDIO: no background music, no songs, no sound effects, no whooshes or stingers. Music is added later in editing.';
  if (mode === 'silent') return [
    `SOUND: no voice at all: no speech, no voice-over, no singing; ${he} never talks and ${his} mouth stays closed or only smiles. Only ${his} natural reaction sounds (a small laugh, a soft gasp, a soft "mm"), close to the camera.`,
    `DELIVERY: ${c.delivery}.`,
    noMusic,
  ];
  if (mode === 'model') return [
    `SOUND: no speech at all; ${he} never talks and ${his} mouth stays closed or only smiles. Only soft natural sounds (a small laugh, a soft "mm"), close to the camera.`,
    `MODELLING: ${he} shows off the product like a real person modelling a new item for a phone video: an easy, confident walk toward the camera or one slow turn to show it from the side, at a real pace, never sped up; natural body weight, the product stays worn or held and clearly visible the whole time; a cute natural smile into the lens at the end.`,
    `DELIVERY: ${c.delivery}.`,
    noMusic,
  ];
  if (mode === 'modelvo') return [
    `VOICE-OVER: we hear ${his} own voice${opts.voice ? ` (exactly the attached voice "${opts.voice}", the same in every scene)` : `, a natural ${voiceGender} voice, ${ch.voice}`} as a calm voice-over in Filipino (Tagalog), recorded close like a phone voice note, while ${he} models the product. Said ONE time only, word for word, no repeats: "${c.dialogue}"`,
    `NOT ON SCREEN: ${he} does not talk on camera; ${his} lips stay closed or only smile while the voice-over plays.`,
    `MODELLING: ${he} shows off the product like a real person modelling a new item for a phone video: an easy, confident walk toward the camera or one slow turn to show it from the side, at a real pace, never sped up; natural body weight, the product stays worn or held and clearly visible the whole time; a cute natural smile into the lens at the end.`,
    `DELIVERY: ${c.delivery}. Warm and real, small natural pauses, never an announcer, never robotic.`,
    noMusic,
  ];
  if (mode === 'voiceover') return [
    `VOICE-OVER: we hear ${his} own voice${opts.voice ? ` (exactly the attached voice "${opts.voice}", the same in every scene)` : `, a natural ${voiceGender} voice, ${ch.voice}`} as a calm voice-over in Filipino (Tagalog), recorded close like a phone voice note. Said ONE time only, word for word, no repeats: "${c.dialogue}"`,
    `NOT ON SCREEN: ${he} does not talk on camera; ${his} lips stay closed or only smile while the voice-over plays, and ${he} keeps doing the action.`,
    `DELIVERY: ${c.delivery}. Warm and real, small natural pauses, never an announcer, never robotic.`,
    noMusic,
  ];
  return [
    `DIALOGUE: the character speaks to the camera in Filipino (Tagalog), ${opts.voice ? `using exactly the attached voice "${opts.voice}" (the same voice in every scene of this ad, never a different one), ${ch.voice}` : `natural ${voiceGender} voice, ${ch.voice}`}. Say this line ONE time only, word for word: no repeated words or sentences, no stutters, no extra or missing words. If the line ends before the clip does, stay silent and smile at the camera; never repeat any part of it: "${c.dialogue}"`,
    'CLEAR SPEECH: clear Filipino diction like a natural vlogger (not an announcer): every word pronounced fully and distinctly, no slurring, no swallowed or merged words, no mumbling.',
    `DELIVERY: ${c.delivery}. Sound like a real Filipina/Filipino talking to a phone camera, not an AI voice: natural conversational intonation that rises and falls with the meaning, small natural pauses and breaths between phrases, emotion that matches the words, a smile in the voice where it is happy; never flat, monotone, robotic, over-acted or sing-song.`,
    `LIP SYNC: the mouth moves exactly with every spoken syllable, in time with the voice; the mouth is closed and relaxed whenever ${ch.gender === 'male' ? 'he' : 'she'} is not speaking. Speak at a natural, unhurried pace that fills most of the 10 seconds and finishes before the end.`,
    'AUDIO: only the character\'s voice, clean and close to the camera. No background music, no songs, no sound effects, no ambient or room noise, no whooshes or stingers. Music is added later in editing.',
  ];
}
