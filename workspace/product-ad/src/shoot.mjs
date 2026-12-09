// Instagram photo shoot of a character: everyday poses in different scenes, framed as the user
// picks (close-up, half body, full body...). Prompts are built here from the picks, with no AI
// call (no tokens); src/char_images.mjs makes them in Google Flow (Nano Banana Pro, 0 credits).
// "Any" picks a different option for each image, so one run gives a varied set.

export const FRAMINGS = [
  ['Close-up', 'Close-up portrait photo, face and shoulders,'],
  ['Half body', 'Half-body photo, from the waist up,'],
  ['Full body', 'Full-body photo, head to toe in the frame,'],
  ['Selfie', 'Selfie photo taken at arm\'s length with the phone,'],
  ['Mirror selfie', 'Mirror selfie, holding the phone in front of the mirror,'],
  ['Candid (taken by a friend)', 'Candid photo taken by a friend from a few steps away,'],
];
export const POSES = [
  ['Coffee in hand', 'holding a cup of coffee with both hands and smiling softly'],
  ['Walking', 'walking naturally, mid-step, looking a little off camera'],
  ['Leaning on a wall', 'leaning casually on a wall, one hand in the pocket'],
  ['Sitting relaxed', 'sitting relaxed with legs crossed, hands on the lap'],
  ['Laughing', 'laughing naturally at something off camera'],
  ['Looking over shoulder', 'looking back over the shoulder at the camera'],
  ['Hair tuck', 'tucking a strand of hair behind the ear, shy smile'],
  ['Reading', 'reading a book, calm and focused'],
  ['Eating', 'taking a bite of food, happy face'],
  ['Phone scrolling', 'looking down at the phone, relaxed'],
  ['Stretching', 'stretching the arms up, fresh and relaxed'],
  ['Chin on hand', 'resting the chin on one hand, gentle smile at the camera'],
  ['Peace sign', 'making a small peace sign near the face, cute smile'],
  ['Looking away', 'looking away into the distance, calm face'],
  // "Date-ready" poses (user, 2026-11-29: style inspired by an anime rental-girlfriend look).
  ['Hands behind back', 'standing with both hands held behind the back, leaning slightly forward with a sweet smile'],
  ['Head tilt smile', 'tilting the head a little to one side with a bright, warm smile at the camera'],
  ['Waving hello', 'waving hello at the camera with a cheerful smile, as if meeting someone'],
  ['Bag strap', 'holding the strap of a small shoulder bag with both hands, shy smile'],
  ['Fixing the braid', 'touching the small side braid in her hair, glancing at the camera'],
  ['Twirl', 'turning halfway with the long skirt swaying, laughing'],
  ['Hand on cheek', 'one hand lightly on the cheek, thoughtful little smile'],
  ['Pointing excited', 'pointing at something off camera, excited and happy'],
];
// Hair styles in her own hair colour and length (the look photo keeps the colour).
export const HAIRS = [
  ['Braid + small ponytail', 'hair worn long and loose, with one thin braid at the side tied into a small ponytail at the back of the head'],
  ['Long and sleek', 'long straight hair worn fully down, sleek and smooth'],
  ['Half-up', 'long hair worn half-up, the top section tied at the back of the crown'],
  ['Low ponytail, red ribbon', 'hair in a low ponytail tied with a small red ribbon'],
  ['High ponytail', 'hair in a neat high ponytail'],
  ['Two braids', 'hair in two neat long braids over the shoulders'],
  ['Messy bun', 'hair in a loose messy bun with a few strands framing the face'],
  ['Long soft waves', 'long hair worn down in soft loose waves, flowing in the breeze'],
  ['Ponytail + accent braids', 'two thin braids from the front pulled back into a neat mid ponytail'],
  ['Wrapped braided ponytail', 'a braided ponytail with a strand of hair wrapped around the base'],
  ['Side-swept + hair clip', 'long hair swept to one side and held with a small plain hair clip'],
];
export const SCENES = [
  ['Cozy café', 'at a window table in a cozy café'],
  ['Bedroom morning', 'in a bright bedroom, simple bed and plants'],
  ['Kitchen', 'in a small home kitchen'],
  ['City street', 'on a city sidewalk with shops behind'],
  ['Beach', 'on a beach with the sea behind'],
  ['Park', 'in a green park with trees'],
  ['Mall', 'inside a shopping mall'],
  ['Mountain cabin', 'on the wooden porch of a mountain cabin with pine trees'],
  ['Night market', 'at a busy night market with string lights'],
  ['Rooftop', 'on a rooftop with the city skyline behind'],
  ['Car', 'in the front seat of a car'],
  ['Garden', 'in a home garden with flowers'],
  ['Bookstore', 'between the shelves of a small bookstore'],
  ['Rice fields', 'by green rice fields in the province'],
];
export const LIGHTS = [
  ['Morning', 'soft morning light'],
  ['Midday', 'bright daylight'],
  ['Golden hour', 'warm golden-hour sunlight'],
  ['Cloudy', 'soft cloudy daylight'],
  ['Night', 'night, warm lamps and city lights'],
];
// Flow's image aspect choices that suit Instagram (radio labels in Flow's settings).
export const ASPECTS = [['9:16', 'Story / Reel'], ['3:4', 'Feed portrait'], ['1:1', 'Square']];

const pickOne = (list, used) => {
  const free = list.filter((x) => !used.has(x[0]));
  const from = free.length ? free : list;
  const x = from[Math.floor(Math.random() * from.length)];
  used.add(x[0]);
  return x;
};
const byName = (list, name) => list.find((x) => x[0] === name);

// opts: { framing, pose, scene, sceneText, light, note, count, gender } — each pick is an option
// name, "Any" (or empty) for a different one per image, or a list of names to rotate through.
export function shootPrompts(opts = {}) {
  const count = Math.max(1, Math.min(4, Number(opts.count) || 2));
  const used = { f: new Set(), p: new Set(), s: new Set() };
  const pick = (list, want, u, k) => {
    const names = (Array.isArray(want) ? want : [want]).filter((n) => byName(list, n));
    if (names.length) return byName(list, names[k % names.length]);
    return pickOne(list, u);
  };
  const her = opts.gender === 'male' ? 'him' : 'her';
  const sceneText = String(opts.sceneText || '').trim().slice(0, 200);
  const note = String(opts.note || '').trim().slice(0, 400);
  const out = [];
  for (let k = 0; k < count; k++) {
    const f = pick(FRAMINGS, opts.framing, used.f, k);
    const p = pick(POSES, opts.pose, used.p, k);
    const s = sceneText ? [sceneText, /^(at|in|on|by|inside|near)\b/i.test(sceneText) ? sceneText : `at ${sceneText}`] : pick(SCENES, opts.scene, used.s, k);
    // "Any" light adds nothing (the place's own natural light), so it never clashes with the place.
    const l = byName(LIGHTS, Array.isArray(opts.light) ? opts.light[k % opts.light.length] : opts.light);
    // Hair: none picked keeps the look's own hair; several picked rotate per image.
    const h = byName(HAIRS, Array.isArray(opts.hair) ? opts.hair[k % (opts.hair.length || 1)] : opts.hair);
    out.push(`${f[1]} of ${her} ${p[1]}, ${s[1]}${l ? `, ${l[1]}` : ''}. Everyday Instagram photo, natural and relaxed.${h ? ` Hair: ${h[1]}, same hair colour as the photo.` : ''}${note ? ` ${note[0].toUpperCase()}${note.slice(1).replace(/\.?$/, '.')}` : ''}`);
  }
  return out;
}
