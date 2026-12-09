import fs from 'node:fs';
// Daily-life posts of the character (user, 2026-12-04): not product ads. Three slots a day
// (morning, afternoon, evening); each slot is 2-3 photos or one 10-second video of her doing a chore
// or something from her day, or talking to her viewers ("kumusta araw nyo?", "anong product gusto
// nyo?"). Different camera angle in every shot; tiring work shows real effort (sweat, catching breath).
//
// Which slots one /daily makes (user's rules):
//   - every slot of today that is still at least leadMinutes away (default 60);
//   - none left today (evening) -> the three slots of tomorrow;
//   - a slot that already has a daily post is skipped.

export const DEFAULT_TIMES = { morning: '08:00', afternoon: '13:00', evening: '19:00' };
export const PERIODS = ['morning', 'afternoon', 'evening'];
export const PERIOD_PH = { morning: 'umaga', afternoon: 'hapon', evening: 'gabi' };

const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const at = (date, time) => new Date(`${date}T${time}:00`);

// slots(now, cfg, taken) -> [{ date, period, time }]; taken: Set of "date/period" already made.
export function planSlots(now = new Date(), cfg = {}, taken = new Set()) {
  const times = { ...DEFAULT_TIMES, ...(cfg.times || {}) };
  const lead = (Number(cfg.leadMinutes) || 60) * 60000;
  const today = ymd(now);
  const t = new Date(now); t.setDate(t.getDate() + 1);
  const tomorrow = ymd(t);
  const todays = PERIODS.filter((p) => at(today, times[p]) - now >= lead).map((p) => ({ date: today, period: p, time: times[p] }));
  const pick = todays.length ? todays : PERIODS.map((p) => ({ date: tomorrow, period: p, time: times[p] }));
  return pick.filter((s) => !taken.has(`${s.date}/${s.period}`));
}

// A week at a time (user, 2026-12-05: "/daily creates 7 days so I do not do it every day"): every
// slot of the next `days` days (today included) that is at least leadMinutes away and not taken.
export function planDays(now = new Date(), cfg = {}, taken = new Set(), days = 7) {
  const times = { ...DEFAULT_TIMES, ...(cfg.times || {}) };
  const lead = (Number(cfg.leadMinutes) || 60) * 60000;
  const out = [];
  // One post a day (user, 2026-12-05: "it should only be generating 7 videos, not 3 per day or 21"):
  // the next free days (a day that already has a daily post is skipped), the time of day rotates
  // morning / afternoon / evening. config daily.perDay (1-3) can allow more.
  const perDay = Math.max(1, Math.min(3, Number(cfg.perDay) || 1));
  let rot = Math.floor(Math.random() * PERIODS.length);
  for (let k = 0; k < days + 21 && out.length < days; k++) {
    const d = new Date(now); d.setDate(d.getDate() + k);
    const date = ymd(d);
    let have = PERIODS.filter((p) => taken.has(`${date}/${p}`)).length;
    for (let j = 0; j < PERIODS.length && have < perDay && out.length < days; j++) {
      const p = PERIODS[(rot + j) % PERIODS.length];
      if (at(date, times[p]) - now >= lead && !taken.has(`${date}/${p}`)) { out.push({ date, period: p, time: times[p] }); have++; rot++; }
    }
  }
  return out.sort((x, y) => (x.date + x.time).localeCompare(y.date + y.time));
}

// Realistic effort for tiring work (user: "if the job is tiring, use sweat").
export const TIRED = 'This is tiring work: light sweat on her forehead, temples and neck, slightly flushed cheeks, a few strands of hair stuck to her damp temple; she breathes a little harder, pauses to wipe her brow with the back of her wrist, real effort in her arms and shoulders.';

// Activities per period. place: one setting; shots: 3 different camera angles; tired: shows effort;
// talk: she talks to the viewers (video only), line = what she says (short Taglish).
// captions: what goes in the post text ("just put it in the comment").
export const ACTIVITIES = {
  morning: [
    { name: 'sweeping the yard', place: 'the dirt-and-grass yard of her small wooden cabin in the mountains, a long walis tingting broom, fallen leaves, early soft sunlight', shots: ['wide from the cabin steps: she sweeps a pile of dry leaves across the yard', 'low side angle at ground level: the broom pushing leaves, her feet and the broom in focus', 'close front at chest height: she stops, leans on the broom and catches her breath with a small smile'], tired: true, captions: ['Walis muna bago kape ☀️🧹', 'Umaga pa lang, pawis na agad 😅🍃', 'Linis muna ng bakuran bago lahat 🧹'] },
    { name: 'feeding the chickens', place: 'a small chicken yard with a bamboo coop, grass and dirt, a tin of grain, the cabin and misty hills behind', shots: ['wide from behind the coop: she scatters grain as chickens run to her', 'low angle at chicken height: hens pecking around her feet, grain falling from her hand', 'close side profile: she crouches and laughs as a hen eats from her palm'], captions: ['Breakfast muna ng mga alaga 🐔🌾', 'Good morning mula sa mga manok ko 😂🐓', 'Sila muna bago ako kumain 🐔☀️'] },
    { name: 'making morning coffee', place: 'her open cabin kitchen with a small gas stove, an enamel kettle, a clay cup, a window to the misty green hills', shots: ['wide from the doorway: she pours hot water from the kettle, steam rising', 'over-the-shoulder close-up: the coffee in the clay cup and the misty hills through the window', 'close front at eye level: she holds the warm cup with both hands, takes a slow sip and closes her eyes'], captions: ['Kape muna bago ang lahat ☕🌄', 'Ang lamig ng umaga dito, kape is life ☕', 'Slow morning lang muna 🌿☕'] },
    { name: 'watering the plants', place: 'her small herb and vegetable garden beside the cabin, a metal watering can, clay pots, dew on the leaves', shots: ['wide from the garden path: she walks along the row carrying the full watering can', 'close low angle: water pouring from the can onto the leaves, drops in the light', 'side medium shot: she sets the heavy can down and shakes out her tired arm'], captions: ['Dilig muna ng mga halaman 🌱💧', 'Ang bigat ng regadera pero sige lang 😅🌿', 'Good morning sa mga tanim ko 🌱'] },
    { name: 'morning greeting', place: 'the wooden porch of her cabin with a bamboo bench, a cup of coffee, misty mountains behind', shots: ['close front at eye level, phone held at arm length like a selfie video: she waves at the camera', 'medium from the side: she sits on the bamboo bench and lifts her cup toward the lens', 'wide from the yard: the porch and the misty mountains as she keeps talking'], talk: true, line: 'Good morning! Ano plano nyo ngayong araw? Ako, kape muna tapos linis ng bahay.', captions: ['Good morning! Ano plano nyo today? Comment nyo 👇☀️', 'Kape muna tayo bago kumilos ☕ Kayo, ano almusal nyo?'] },
    {name: "Q&A: favourite breakfast", place: "the wooden porch of her cabin with a bamboo bench, potted plants, the green mountains behind, soft morning light", shots: ["close front at eye level, phone held at arm length like a selfie video: she reads a question on her phone, then looks up at the lens", "medium from the side: she thinks for a second, then smiles and answers", "close front again: she laughs softly and points down toward the comments"], talk: true, qa: "Ano paborito mong almusal?", line: "May nagtanong, ano daw paborito kong almusal? Sinangag at itlog, tapos mainit na kape. Simple lang pero solid talaga!", captions: ["Q&A time! Ano paborito nyong almusal? 👇🍳", "Sinangag gang 🙋‍♀️ Kayo? Comment nyo tanong nyo next ☕"]},
    {name: "Q&A: why live in the province", place: "a grassy hill above her cabin, rice terraces and mountains behind, morning mist", shots: ["close front at eye level, phone held at arm length like a selfie video: she holds up her phone showing a comment, then looks at the lens", "medium from the side: she thinks for a second, then smiles and answers", "close front again: she laughs softly and points down toward the comments"], talk: true, qa: "Bakit ka nakatira sa probinsya?", line: "Tanong nyo, bakit daw ako nasa probinsya? Tahimik dito, sariwa ang hangin, at mas masaya ako sa simpleng buhay.", captions: ["Q&A: bakit probinsya? 🌄 Tanong pa kayo sa comments 👇", "Simple life is the best life 🌿 May tanong pa kayo?"]},
  ],
  afternoon: [
    { name: 'hand-washing laundry', place: 'the side yard of her cabin: a big plastic basin of soapy water on a low wooden stool, a washboard, a bucket, a clothesline behind', shots: ['wide from the clothesline: she scrubs a shirt on the washboard in the basin', 'close low side angle: her soapy hands wringing out a towel, water dripping into the basin', 'medium front: she straightens up, presses a hand to her lower back and wipes sweat from her forehead'], tired: true, captions: ['Labada day 🧺 grabe ang init!', 'Kamay lang, walang washing machine 😅🧼', 'Pagod pero ang bango ng sinampay 🧺☀️'] },
    { name: 'hanging clothes on the line', place: 'the grassy yard with a long clothesline between two bamboo poles, a woven basket of wet clothes, bright sun, green hills', shots: ['wide from the far end of the line: she pins shirts along the line', 'low angle from the grass: wet clothes flapping against the blue sky as she reaches up', 'close side profile: she squints in the sun and wipes her sweaty forehead'], tired: true, captions: ['Sampay muna habang mainit ☀️👕', 'Sana di umulan mamaya 🙏🧺', 'Init ng araw, perfect pang-sampay ☀️'] },
    { name: 'pulling weeds in the garden', place: 'her vegetable plot on the mountain slope, rows of leafy greens, a small hoe, a bucket of weeds, hot midday sun', shots: ['wide from the top of the slope: she kneels between the rows pulling weeds', 'close low angle: her dirty hands pulling a weed out with the roots and soil', 'medium front: she sits back on her heels, flushed and sweaty, and drinks from a water bottle'], tired: true, captions: ['Bunot ng damo sa tanghaling tapat 🥵🌱', 'Ang dami nilang damo, ako lang mag-isa 😂', 'Pawis pero masaya sa garden 🌿'] },
    { name: 'carrying water', place: 'a narrow dirt path from a small spring to her cabin, two plastic buckets of water, bamboo and banana plants along the path', shots: ['wide from behind: she walks up the path carrying a full bucket in each hand', 'low side angle: the heavy buckets swinging slightly, water splashing over the rim', 'close front: she sets the buckets down, breathes hard and fans her sweaty face with her hand'], tired: true, captions: ['Igib muna ng tubig 💪💧', 'Leg day at arm day sabay 😂🪣', 'Sino dito nag-iigib pa rin? 🙋‍♀️💧'] },
    { name: 'cooking lunch', place: 'her cabin kitchen with a wood-fired stove, a black wok, chopped vegetables on a wooden table, smoke and steam', shots: ['wide from the doorway: she stirs the wok over the wood fire', 'close top-down: vegetables sizzling in the wok as she tosses them', 'medium side: she wipes sweat from her temple from the heat of the fire, then tastes from the spoon'], tired: true, captions: ['Luto muna ng tanghalian 🍳🔥', 'Ang init sa harap ng kalan pero worth it 😋', 'Simple lang ulam pero masarap 🥬'] },
    { name: 'asking viewers what to review', place: 'the shady side of her cabin under a mango tree, a bamboo chair, the green hills behind', shots: ['close front at eye level, selfie-style: she leans toward the camera and asks a question', 'medium from the side: she sits on the bamboo chair and counts on her fingers while thinking', 'wide from the yard: the mango tree and cabin as she smiles and waves'], talk: true, line: 'Uy, tanong lang! Anong product ang gusto nyong i-try ko next? Comment nyo, babasahin ko lahat!', captions: ['Anong product gusto nyong i-try ko next? Comment nyo 👇🛍️', 'Kayo mamili ng next na ire-review ko! 👇'] },
    {name: "Q&A: favourite merienda", place: "the shady side of her cabin under a mango tree, a bamboo chair, the green hills behind", shots: ["close front at eye level, phone held at arm length like a selfie video: she reads a question on her phone, then looks up at the lens", "medium from the side: she thinks for a second, then smiles and answers", "close front again: she laughs softly and points down toward the comments"], talk: true, qa: "Ano paboritong merienda mo?", line: "May nagtanong, ano paborito kong merienda? Turon at malamig na sago't gulaman. Pag mainit ang hapon, yan talaga hanap ko!", captions: ["Q&A: turon or banana cue? 🍌 Comment kayo 👇", "Merienda time! Kayo, ano paborito nyo? 👇"]},
    {name: "Q&A: what do you do all day", place: "her small vegetable garden beside the cabin, a bamboo fence, afternoon sun", shots: ["close front at eye level, phone held at arm length like a selfie video: she wipes her hands, picks up her phone and reads a comment", "medium from the side: she thinks for a second, then smiles and answers", "close front again: she laughs softly and points down toward the comments"], talk: true, qa: "Ano ginagawa mo buong araw?", line: "Tanong nyo, ano daw ginagawa ko buong araw? Linis, tanim, luto, minsan nagre-review ng products. Hindi nakakabagot, promise!", captions: ["Q&A: a day in my life 🌱 Tanong pa kayo 👇", "Busy pero masaya 😄 Ano gusto nyong itanong next?"]},
  ],
  evening: [
    { name: 'washing the dishes', place: 'her cabin kitchen at dusk, a basin sink by the window, a warm yellow bulb, stacked plates and a sponge', shots: ['wide from the doorway: she washes plates at the basin under the warm light', 'close side angle: soapy water and bubbles as she rinses a plate', 'medium front: she dries her hands on a towel and lets out a tired sigh and a small smile'], captions: ['Hugas pinggan bago magpahinga 🍽️', 'Last chore of the day ✨', 'Tapos na ang trabaho, pahinga na 😮‍💨'] },
    { name: 'folding laundry', place: 'the inside of her wooden cabin at night, a woven mat on the floor, a pile of dry clothes, a warm lamp', shots: ['wide from the corner: she sits on the mat folding clothes into a stack', 'close top-down: her hands folding a shirt neatly', 'medium front: she hugs the warm folded towel, sniffs it and smiles'], captions: ['Tupi muna ng damit 👕✨', 'Ang bango ng bagong laba 🥰', 'Mas nakakapagod pa magtupi kaysa maglaba 😂'] },
    { name: 'cooking dinner', place: 'her cabin kitchen at night with a wood stove, a clay pot of soup, a warm hanging bulb, the dark window', shots: ['wide from the table: she stirs the clay pot, steam rising in the warm light', 'close side angle: she ladles soup into a bowl', 'medium front: she sits at the table, blows on the spoon and smiles'], captions: ['Hapunan time 🍲', 'Sabaw sa malamig na gabi 🥣', 'Lutong bahay lang, solve na 😋'] },
    { name: 'skincare before bed', place: 'a small wooden vanity with a round mirror in her cabin bedroom, a warm lamp, a towel on her shoulders', shots: ['wide from the bed: she sits at the vanity patting her face with a towel', 'close side profile in the mirror: she pats lotion on her cheeks', 'close front: she yawns, stretches her arms and smiles sleepily'], captions: ['Night routine bago matulog 🌙', 'Pagod pero skincare pa rin 🧴😴', 'Tulog na tayo? 😴🌙'] },
    { name: 'evening chat with viewers', place: 'the cabin porch at night, a warm string light, a cup of tea, crickets, dark mountain silhouettes', shots: ['close front at eye level, selfie-style: she holds the cup and talks to the camera', 'medium side: she leans back on the bench and looks at the stars', 'wide from the yard: the lit porch in the dark as she waves goodnight'], talk: true, line: 'Kumusta ang araw nyo? Ako, pagod pero masaya. Kayo, ano ginawa nyo today?', captions: ['Kumusta araw nyo? Kwento kayo 👇🌙', 'Pagod pero masaya ngayong araw. Kayo? 🌙✨'] },
    {name: "Q&A: how to stay happy", place: "the cabin porch at night, a warm string light, a cup of tea, crickets, dark mountain silhouettes", shots: ["close front at eye level, phone held at arm length like a selfie video: she holds the warm cup in one hand and reads a comment on her phone", "medium from the side: she thinks for a second, then smiles and answers", "close front again: she laughs softly and points down toward the comments"], talk: true, qa: "Paano ka laging masaya?", line: "May nagtanong, paano daw ako laging masaya? Hindi naman palagi, pero natuto akong magpasalamat sa maliliit na bagay araw-araw.", captions: ["Q&A: paano maging masaya? 🌙 Tanong pa kayo 👇", "Maliit na bagay, malaking saya ✨ May tanong pa kayo?"]},
    {name: "Q&A: favourite song", place: "the cabin porch at night, a warm lantern, a small wooden table, the starry sky", shots: ["close front at eye level, phone held at arm length like a selfie video: she reads a question on her phone under the lantern, then smiles at the lens", "medium from the side: she thinks for a second, then smiles and answers", "close front again: she laughs softly and points down toward the comments"], talk: true, qa: "Ano paborito mong kanta?", line: "Tanong nyo, ano daw paborito kong kanta? Ang hirap pumili! Pero lagi kong pinapakinggan mga OPM pag gabi. Kayo, ano sa inyo?", captions: ["Q&A: OPM lover ako 🎶 Kayo, ano paborito nyo? 👇", "Music time 🌙 Tanong pa kayo sa comments 👇"]},
  ],
};

// More activities and places (user, 2026-12-05: 7 days at a time, each with a different background).
ACTIVITIES.morning.push(
  { name: 'buying pandesal', place: 'a small sari-sari store and bakery on a quiet barangay road at sunrise, a paper bag of warm pandesal, a tricycle passing', shots: ['wide from across the road: she walks up to the store window and points at the bread', 'close front at the window: she receives the warm paper bag and smiles', 'medium tracking from behind: she walks home eating one pandesal'], captions: ['Pandesal run muna bago magkape 🥖☕', 'Mainit-init pa! Sino gusto? 🥖😋'] },
  { name: 'morning stretching', place: 'a grassy hilltop near her cabin at sunrise, a woven mat, a sea of clouds and pine trees behind', shots: ['wide from the side: she reaches both arms to the sky on the mat', 'low angle front: she bends into a slow forward fold, hair falling', 'close medium: she breathes in with eyes closed and smiles at the view'], captions: ['Unat-unat muna bago sumabak ☀️🧘‍♀️', 'Ganda ng umaga dito sa taas ☁️'] },
  { name: 'jogging on a mountain trail', place: 'a narrow dirt trail between pine trees, morning mist, a wooden fence and distant mountains', shots: ['wide from the front: she jogs toward the camera on the trail', 'side tracking at waist height: her steady pace past the pine trees', 'close front: she stops, hands on her knees, catching her breath and laughing'], tired: true, captions: ['Konting takbo para sa health 🏃‍♀️🌲', 'Hingal pero sulit ang view 😅⛰️'] },
  { name: 'washing her face at the outdoor sink', place: 'an outdoor concrete sink with a tabo and a bucket behind her cabin, a towel on a nail, ferns and morning light', shots: ['wide from the garden: she splashes water on her face at the sink', 'close side: water drops on her face as she rubs her cheeks', 'medium front: she pats her face dry with the towel and grins at the camera'], captions: ['Gising na gising na! 💦😆', 'Fresh start ng araw 🌿💧'] },
);
ACTIVITIES.afternoon.push(
  { name: 'shopping at the palengke', place: 'a busy Filipino wet market (palengke) with vegetable stalls, hanging bananas, a vendor and a bayong bag', shots: ['wide from the aisle: she walks between the stalls with her bayong', 'close front at a stall: she picks tomatoes and checks them', 'medium from the side: she pays the vendor and puts the vegetables in her bayong'], captions: ['Palengke day! Ano ulam niyo ngayon? 🥬🍅', 'Tawad muna konti 😆🛒'] },
  { name: 'harvesting vegetables', place: 'her terraced vegetable garden on the slope, ripe tomatoes and eggplants, a woven basket, bright afternoon sun', shots: ['wide from the top of the terrace: she picks vegetables into the basket', 'close on her hands twisting a ripe tomato off the vine', 'medium front: she holds up the full basket proudly, a little sweaty'], tired: true, captions: ['Ani time! Galing sa sariling tanim 🍅🍆', 'Fresh na fresh 🥬✨'] },
  { name: 'cleaning her room', place: 'her small wooden bedroom with a single bed, a window with a capiz shell pane, a broom and a dust cloth', shots: ['wide from the door: she sweeps under the bed', 'medium side: she wipes the windowsill with the cloth', 'close front: she fluffs the pillow and flops onto the clean bed laughing'], tired: true, captions: ['Linis-linis muna ng kwarto 🧹✨', 'Ang sarap humiga sa malinis na kama 😌'] },
  { name: 'reading under a tree', place: 'the shade of a big acacia tree in a field near her cabin, a woven mat, a book and a glass of calamansi juice', shots: ['wide from the field: she sits on the mat leaning on the tree trunk reading', 'close side: she turns a page, the breeze moving her hair', 'medium front: she looks up from the book and smiles at the camera'], captions: ['Pahinga muna, basa muna 📖🌳', 'Recommend kayo ng magandang libro! 👇📚'] },
  { name: 'riding a bicycle to the store', place: 'a country road between rice fields, an old bicycle with a basket, carabao in the distance, blue sky', shots: ['wide from the roadside: she pedals past the rice fields', 'low side tracking shot: the wheels and her steady pedaling', 'medium front: she stops, puts one foot down and smiles, slightly out of breath'], tired: true, captions: ['Bike ride papuntang tindahan 🚲🌾', 'Probinsya views habang nagba-bike 😍'] },
);
ACTIVITIES.evening.push(
  { name: 'evening walk at the plaza', place: 'a small town plaza at dusk with an old church, string lights, families and a kakanin vendor', shots: ['wide from the plaza steps: she walks past the lit church', 'medium side: she buys a puto from the vendor', 'close front: she takes a bite and smiles under the warm lights'], captions: ['Gala muna sa plaza 🌆⛪', 'Merienda sa gabi, puto muna 😋'] },
  { name: 'eating dinner', place: 'her small wooden dining table at night, rice, adobo and a glass of water, a warm hanging bulb', shots: ['wide from the corner: she sits down to a simple dinner under the warm light', 'close top-down: rice and adobo on her plate as she scoops a spoonful', 'medium front: she eats happily and gives a thumbs up'], captions: ['Adobo na naman pero masarap pa rin 😋🍚', 'Kain na tayo! Ano ulam niyo? 🍽️'] },
  { name: 'writing in her journal', place: 'her bed at night with a warm lamp, a small notebook, a pen and a cup of tea on the side table', shots: ['wide from the door: she sits cross-legged on the bed writing', 'close on the notebook: her pen moving across the page (no readable text)', 'medium front: she closes the notebook and smiles softly'], captions: ['Gratitude journal bago matulog 📝🌙', 'Ano ang pinasalamatan mo ngayong araw? 👇'] },
  { name: 'stargazing on the porch', place: 'the wooden porch of her cabin late at night, a blanket, a starry sky over dark mountains, a small lantern', shots: ['wide from behind: she sits wrapped in the blanket looking up at the stars', 'low angle from the floor: the starry sky above her silhouette', 'close side: she points at a star and smiles, lantern light on her face'], captions: ['Ang daming stars ngayong gabi ✨🌌', 'Good night mula sa bundok 🌙⛰️'] },
);
// More routines (user, 2026-12-06: "daily - add more routines").
ACTIVITIES.morning.push(
  { name: 'feeding her cat', place: 'the cabin kitchen doorway in the morning, a small orange cat, a metal bowl, sunlight on the wooden floor', shots: ['wide from the kitchen: she crouches and pours cat food into the bowl', 'low angle at cat height: the cat eats while she strokes its back', 'close front at eye level: she smiles at the cat and says good morning'], captions: ['Almusal muna ni mingming 🐱🍽️', 'Siya talaga ang boss dito sa bahay 😂🐈'] },
  { name: 'making breakfast', place: 'her cabin kitchen at sunrise, a small pan of fried eggs and garlic rice, a plate of longganisa, steam and morning light', shots: ['wide from the doorway: she flips an egg in the pan', 'close side angle: garlic rice and longganisa on the plate', 'medium front: she sits at the table and takes the first bite with a happy face'], captions: ['Silog muna bago sumabak 🍳🍚', 'Sinangag + itlog = solve na umaga ko 😋'] },
  { name: 'sweeping the yard', place: 'the dirt yard in front of her cabin, a walis tingting, a pile of dry leaves, morning sun through the trees', shots: ['wide from the gate: she sweeps the leaves into a pile', 'close low angle: the walis tingting brushing the leaves', 'medium side: she leans on the broom and wipes her brow'], tired: true, captions: ['Walis muna ng bakuran 🍂🧹', 'Ang daming dahon, pero kaya! 😅'] },
  { name: 'tending the herb pots', place: 'a sunny windowsill and shelf of clay herb pots outside her kitchen, basil, mint and tanglad, a small spray bottle', shots: ['wide from the yard: she checks the herb pots on the shelf', 'close top-down: she picks a few mint leaves', 'medium front: she smells the leaves and smiles'], captions: ['Mga baby herbs ko 🌿💚', 'Fresh mint para sa tsaa mamaya 🍃'] },
);
ACTIVITIES.afternoon.push(
  { name: 'making halo-halo', place: 'her cabin kitchen on a hot afternoon, a tall glass, shaved ice, ube, leche flan and sweet beans on the table', shots: ['wide from the table: she layers the sweet beans in the glass', 'close side angle: she pours milk over the shaved ice', 'medium front: she takes a big spoonful and closes her eyes'], captions: ['Init ngayon, halo-halo is the answer 🍧☀️', 'Homemade halo-halo, sino gusto? 😋'] },
  { name: 'fixing the fence', place: 'the bamboo fence around her garden, a hammer, some wire and a few new bamboo poles, afternoon sun', shots: ['wide from the garden: she ties a bamboo pole to the fence', 'close on her hands twisting the wire', 'medium front: she steps back, wipes her forehead and checks her work'], tired: true, captions: ['DIY muna sa bakod 🔨🎋', 'Kaya ko na \'to, no need ng tulong 😤💪'] },
  { name: 'picking mangoes', place: 'a big mango tree beside her cabin, a long bamboo pole with a net, a basket of ripe yellow mangoes', shots: ['wide from under the tree: she reaches up with the bamboo pole', 'low angle: a mango drops into the net', 'medium front: she holds up a ripe mango and smiles'], captions: ['Harvest time ng mangga 🥭🌳', 'Matamis \'to promise 🥭😋'] },
  { name: 'afternoon nap on the duyan', place: 'a hammock (duyan) between two trees beside her cabin, a light breeze, dappled shade, a fan made of buri', shots: ['wide from the yard: she climbs into the hammock', 'close side: she fans herself and closes her eyes', 'medium top-down: she sways gently, half asleep, smiling'], captions: ['Siesta muna sa duyan 😴🌴', 'Ang sarap ng hangin dito 🍃'] },
);
ACTIVITIES.evening.push(
  { name: 'washing the dishes', place: 'her cabin kitchen at night, a basin sink, a stack of plates, a warm hanging bulb, the dark window', shots: ['wide from the doorway: she washes the plates at the sink', 'close on her hands rinsing a plate under the water', 'medium side: she stacks the last plate and stretches her back'], captions: ['Hugas pinggan muna bago magpahinga 🍽️💧', 'Sino dito ang taga-hugas sa bahay? 😂'] },
  { name: 'skincare before bed', place: 'her small bedroom at night, a little mirror on a wooden table, a jar of moisturizer, a warm lamp', shots: ['wide from the door: she sits at the table in front of the mirror', 'close front: she pats moisturizer on her cheeks', 'medium side: she smiles at her reflection and turns off the lamp'], captions: ['Night routine muna ✨🧴', 'Simple lang skincare ko, kayo? 🌙'] },
  { name: 'making hot tsokolate', place: 'her cabin kitchen at night, a small pot of thick tablea chocolate, a wooden batidor, a clay cup, warm light', shots: ['wide from the table: she whisks the chocolate with the batidor', 'close top-down: thick chocolate pours into the clay cup', 'medium front: she blows on the cup and takes a slow sip'], captions: ['Tsokolate sa malamig na gabi ☕🍫', 'Tablea is life 🍫🌙'] },
  { name: 'lighting the lanterns', place: 'the porch and yard of her cabin at dusk, small glass lanterns, matches, the last orange light over the mountains', shots: ['wide from the yard: she lights a lantern on the porch rail', 'close side: the match flame and her face in the warm glow', 'wide from far: the lit porch against the dark mountains'], captions: ['Gabi na sa bundok 🏮🌄', 'Ang ganda ng dapithapon dito ✨'] },
);

export const DAILY_TAGS =['#dailyvlog', '#buhayprobinsya', '#simplelife'];

const pickOne = (a) => a[Math.floor(Math.random() * a.length)];

// Chooses the activity and kind for each slot: unused activities first (history), talking only in
// videos, and a mix of photos and videos when more than one slot is made.
export function chooseContent(slots, history = [], photosOn = false) {
  const usedRecent = new Set(history.slice(-12).map((h) => h.activity));
  // One video a day (user, 2026-12-06: "if entered how many days: must only generate one video per day"):
  // every slot is a 10s video now; config daily.photos true brings back the old photo/video mix.
  const kinds = !photosOn ? slots.map(() => 'video') : slots.length > 1 ? shuffle([...Array(slots.length)].map((_, i) => (i % 2 ? 'video' : 'photos'))) : [Math.random() < 0.5 ? 'video' : 'photos'];
  return slots.map((s, i) => {
    const kind = kinds[i];
    let pool = ACTIVITIES[s.period].filter((a) => (kind === 'photos' ? !a.talk : true));
    const fresh = pool.filter((a) => !usedRecent.has(a.name));
    if (fresh.length) pool = fresh;
    const act = pickOne(pool);
    usedRecent.add(act.name);
    return { ...s, kind, activity: act.name, act };
  });
}
function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

// The idea text for a 10-second character video (one clip) of this activity.
// Light and skin by time of day (user, 2026-12-05: "retain sunkissed face skin when it's morning").
export function timeOfDay(time = '12:00') {
  const h = Number(String(time).split(':')[0]);
  if (h >= 5 && h < 11) return { name: 'morning', light: 'warm golden morning sunlight', skin: 'Morning sun: her face keeps a natural warm sun-kissed glow (real skin texture, no heavy makeup).' };
  if (h >= 11 && h < 16) return { name: 'midday', light: 'bright natural daylight', skin: 'Natural daylight on her real skin, a light healthy glow.' };
  if (h >= 16 && h < 18.5) return { name: 'late afternoon', light: 'soft golden late-afternoon sun', skin: 'Golden-hour light warming her face.' };
  return { name: 'night', light: 'night lighting: warm string lights, street lamps or room lamps (real phone video at night, not too dark)', skin: 'Warm night light on her face.' };
}
// Endings vary (user, 2026-12-06: "the daily routines almost all end with her looking exhausted - it
// shouldn't be always like that"). A tiring chore shows the effort only about 1 time in 4; otherwise,
// and for any last shot that reads tired (catching her breath, wiping sweat, a tired sigh), the last
// shot gets one of these happy, varied endings instead.
const TIRED_END = /breath|wipe|sweat|tired|sigh|flushed|lower back|stretches her back|fans her|out of breath|hands on her knees/i;
export const HAPPY_ENDINGS = [
  'she looks at the camera with a proud little grin and a thumbs up',
  'she laughs at something off camera and shakes her head',
  'she gives a small happy wave to the camera',
  'she hums to herself and does a tiny happy shoulder shimmy',
  'she looks at her finished work and nods, satisfied',
  'she tilts her head and smiles warmly at the camera',
  'she breathes in the fresh air and smiles at the view',
  'she gives a playful wink and a peace sign',
  'she claps her hands once, pleased, and smiles',
  'she turns to the camera mid-task and laughs softly',
];
export function videoIdea(c) {
  const a = c.act;
  const tired = !!a.tired && Math.random() < 0.25;
  const shots = a.shots.map((sh, i) => {
    if (i !== a.shots.length - 1 || tired || !TIRED_END.test(sh)) return sh;
    const cam = sh.includes(':') ? sh.slice(0, sh.indexOf(':')) : 'medium front';
    return `${cam}: ${pickOne(HAPPY_ENDINGS)}`;
  });
  const angles = shots.map((s, i) => `Shot ${i + 1}: ${s}.`).join(' ');
  return [
    `Daily life update for her followers, NOT a product ad (no product, no shop, no selling). ${PERIOD_PH[c.period]} (${c.period}): ${a.name}.`,
    `Place: ${a.place}.`,
    timeOfDay(c.time || DEFAULT_TIMES[c.period]).skin,
    `10 seconds, 3 shots, each from a DIFFERENT camera angle and distance: ${angles}`,
    'Real-pace, natural, unposed movement, like a real phone video of her day; realistic hands and objects.',
    tired ? TIRED : a.tired ? 'Easy and cheerful: she enjoys the work, no heavy sweat or panting, she does not look tired.' : 'Relaxed, natural reactions.',
    a.qa ? `Q&A with her followers: she answers a fan question from the comments, "${a.qa}". The phone screen is never shown readable. She says in casual Taglish, warm and natural: "${a.line}"` :
a.talk ? `She talks to the viewers in casual Taglish, warm and natural: "${a.line}"` : 'She does not talk: only natural sounds of the activity and her small natural reactions (a sigh, a soft laugh).',
    'No music, no text on screen.',
  ].join('\n');
}

// The 3 photo prompts (different camera angles) for a photo post.
export function photoPrompts(c, who) {
  const a = c.act;
  const light = c.period === 'morning' ? 'Soft early-morning light' : c.period === 'afternoon' ? 'Bright midday sunlight' : 'Warm evening lamp light';
  return a.shots.map((sh, k) => `${light} at ${a.place}. Photo ${k + 1} of ${a.shots.length}, its own pose and camera position: camera ${sh}. Candid, realistic phone photo, unposed. ${a.tired && Math.random() < 0.25 ? TIRED : ''} ${who}`.replace(/\s+/g, ' ').trim());
}

export function caption(c, name = '') {
  const tag = String(name).toLowerCase().replace(/[^a-z0-9]/g, '');
  // Q&A posts show the fan question first (user, 2026-12-06: "maybe some Q&A?").
  return { title: '', caption: `${c.act.qa ? `Q: ${c.act.qa}
` : ''}${pickOne(c.act.captions)}`, hashtags: [...DAILY_TAGS, ...(c.act.qa ? ['#qanda'] : []), ...(tag ? [`#${tag}`] : [])] };
}

// ---------- dance posts (user, 2026-12-04: "add a command aside from the daily ... dancing") ----------
// One 10-second dance video, posted like a daily post. The video itself is silent (state.json mute).
// 2026-12-05 (user: "a list of OPM reuse/remix or trending TikTok dance songs ... make her dance with
// the chosen song ... not the basic moves"): the song is picked FIRST from dance-songs-trend.json and
// the video is planned with that song's own choreography and tempo; at upload TikTok searches that
// exact song (src/tiktok.mjs, pool "song"). A dance WITH a product is an ad: it keeps the
// royalty-free vocal library (pool "dance"), see web/runner.mjs DANCE_AD_RULE.
const SONGS_FILE = new URL('../dance-songs-trend.json', import.meta.url);
export function trendSongs() {
  try { return JSON.parse(fs.readFileSync(SONGS_FILE, 'utf8')); } catch { return { songs: [], used: {} }; }
}
// The least recently used song (never one of the last 6 dance posts), random among equals.
export function chooseSong(history = []) {
  const { songs = [], used = {} } = trendSongs();
  const recent = history.filter((x) => x.period === 'dance').slice(-6).map((x) => x.song);
  const key = (s) => `${s.title}|${s.artist}`;
  const pool = songs.filter((s) => !recent.includes(key(s)));
  const list = (pool.length ? pool : songs).map((s) => ({ s, r: Math.random() })).sort((a, b) => (used[key(a.s)] || 0) - (used[key(b.s)] || 0) || a.r - b.r);
  return list[0]?.s || null;
}
export const DANCE_PLACES = [
  'the front yard of a Filipino house with potted plants',
  'the sala (living room) of a simple Filipino home, wooden furniture',
  'a quiet barangay street with a sari-sari store and bougainvillea',
  'a nipa-hut porch (bahay kubo) with rice fields behind',
  'a seaside boardwalk by the sea',
  'a rooftop in Manila with the city behind her',
  'a covered basketball court of a barangay, empty',
  'a white-sand beach with bangka boats',
];
export function chooseDancePlace(history = []) {
  const used = history.filter((x) => x.period === 'dance').slice(-4).map((x) => x.place);
  const left = DANCE_PLACES.filter((p) => !used.includes(p));
  return pickOne(left.length ? left : DANCE_PLACES);
}
const DANCE_ANGLES = [
  ["wide full-body shot from the front at chest height", "medium shot from a 3/4 side angle at chest height", "full-body shot from the front at eye level"],
  ["full-body shot from the front at eye level", "close medium shot of her upper body and face", "wide shot from a 3/4 side angle at chest height"],
  ["medium-wide shot, camera slightly above eye level", "full-body shot from the front", "medium shot from the left side at chest height"],
];
// The song's own dance, not one generic routine (user, 2026-12-05: "why all of it had bending the knees
// and spinning? the movement must be like the moves of the actual song"). Was: a forced level change
// and a fast turn or spin in every video.
const DANCE_SKILL = "She dances it like a trained dancer: clean, sharp hits exactly on the beat, smooth transitions and real energy, the moves of THIS song in the order given, nothing generic added. No spins or turns, no squats or deep knee bends, no floor work and no jumps unless the song's moves above name them. Modest moves only: no twerking, no sexy or suggestive moves.";
// Skirt safety (user, 2026-12-05: "if she spins the skirt might show her underwear or legs"): dance
// videos get no skirt or dress (pickOutfit), and every dance keeps the clothes in place.
export const DANCE_MODESTY = "Wardrobe safety: her clothes stay in place the whole time; no move lifts or flares a skirt or top, no kicks or high leg lifts, and the camera is never below her waist looking up.";
// Every dance different (user, 2026-12-06: "they mustn't look the same as the generated ones. should be
// different moves/steps"): a song used before gets another part of its dance, the routine must differ
// from her recent dances, and the finish changes every time (never the last 4 endings).
const DANCE_SECTIONS = ['the main hook / chorus part', 'the opening verse groove', 'the build-up right before the chorus', 'the bridge or breakdown part', 'the final chorus, with bigger arm patterns', 'the second verse, with more footwork'];
export const DANCE_ENDINGS = [
  'she freezes on the last beat in a clean pose, then breaks into a bright laugh',
  'she finishes with a playful point at the viewer and a wink',
  'she ends with a little hair flick and a shy grin',
  'she stops on the beat, hands on her hips, and gives a proud nod',
  'she ends with a cute peace sign and a giggle',
  'she misses the last step on purpose, covers her mouth and laughs',
  'she ends with a small bow and a sweet smile',
  'she finishes with both arms up on the final beat, beaming',
  'she ends with a heart sign made with her hands',
  'she claps once on the last beat and grins at the viewer',
];
export function danceVariant(song, history = []) {
  const key = `${song.title}|${song.artist}`;
  const dances = history.filter((x) => x.period === 'dance');
  const usedSec = dances.filter((x) => x.song === key).map((x) => x.section);
  const secs = DANCE_SECTIONS.filter((x) => !usedSec.includes(x));
  const usedEnd = dances.slice(-4).map((x) => x.ending);
  const ends = DANCE_ENDINGS.filter((x) => !usedEnd.includes(x));
  return { section: pickOne(secs.length ? secs : DANCE_SECTIONS), ending: pickOne(ends.length ? ends : DANCE_ENDINGS), repeat: usedSec.length };
}
export function danceIdea(song, place, k = 0, time = '21:00', v = null) {
  const tod = timeOfDay(time);
  const angles = DANCE_ANGLES[k % DANCE_ANGLES.length].map((s, i) => `Shot ${i + 1}: ${s}.`).join(' ');
  return [
    'A fun dance video for her followers, NOT a product ad (no product, no shop, no selling).',
    // "added later" (was: "added later in TikTok"; user, 2026-12-05: TikTok watermark in the video, never name the app).
    `THE SONG (added later, not in this video): "${song.title}" by ${song.artist}, ${song.tempo}. She dances THIS song's dance, in its rhythm and feel: ${song.moves}.`,
    ...(v ? [`THIS VIDEO: dance ${v.section} of the song${v.repeat ? `; she has danced this song before, so use different steps, arm patterns and facing directions than a plain repeat` : ''}. Her routine must look different from her other dance videos: fresh step combinations, not the same sway-and-clap pattern every time.`] : []),
    DANCE_SKILL,
    DANCE_MODESTY,
    `Place: ${place}, in the Philippines, in the ${tod.name}: ${tod.light}.`,
    tod.skin,
    Math.random() < 0.3 ? 'Natural sweat from dancing: a light realistic sheen on her forehead and neck; never dripping or messy.' : 'Fresh and full of energy, she enjoys it and does not look tired.',
    ...(v ? [`The ending: ${v.ending}.`] : []),
    `10 seconds, 3 shots, each from a DIFFERENT camera angle and distance, the dance continues across the cuts on a steady beat: ${angles}`,
    'Full body visible most of the time; real, natural movement with a happy, confident face that fits the song.',
    'Her outfit and hairstyle are the ones set for this video (OUTFIT / HAIRSTYLE FOR THIS VIDEO), modest and loose, not her usual ones.',
    'She does not talk or sing: no voice, no lip-sync. No music in the video (the song is added later), no text on screen.',
  ].join('\n');
}
const DANCE_CAPTIONS = [
  'Sayaw muna bago matulog 💃', 'Pahinga muna, sayaw muna tayo! 🎶', 'Kaya niyo ba \'to? Sabay kayo! 💃',
  'Stress reliever ko talaga ang sayaw 😆', 'Konting galaw lang para good vibes ✨', 'Sino gusto sumabay? 👀💃',
];
export const DANCE_TAGS = ['#dance', '#dancechallenge', '#pinoy', '#fyp'];
export function danceCaption(name = '', song = null) {
  const tag = String(name).toLowerCase().replace(/[^a-z0-9]/g, '');
  const st = song?.tag ? `#${song.tag}` : '';
  return { title: '', caption: pickOne(DANCE_CAPTIONS), hashtags: [...(st ? [st] : []), ...DANCE_TAGS.slice(0, st ? 3 : 4), ...(tag ? [`#${tag}`] : [])] };
}

// ---------- exercise posts (2026-12-05, user: "add a command for exercise video") ----------
// /exercise: one 10-second home-workout video a day, posted like a dance post (same registry, own days,
// period "exercise"). No song and no background music: only her breathing and natural workout sounds.
// Each one avoids the workouts and places of the last few exercise posts.
export const EXERCISES = [
  { name: 'squats and lunges', moves: 'slow bodyweight squats, then alternating forward lunges, good form, back straight' },
  { name: 'jumping jacks and high knees', moves: 'steady jumping jacks, then light high knees in place' },
  { name: 'yoga stretch', moves: 'a calm yoga flow on a mat: downward dog, low lunge, then a standing side stretch' },
  { name: 'plank and push-ups', moves: 'a forearm plank held steady, then a few knee push-ups on a mat' },
  // 2026-12-05, user: "make it natural using the jumping rope, not slipping through her head; a different
  // camera angle": the rope's full loop is spelled out, and jump rope gets its own side/back angles (camera).
  { name: 'jump rope', moves: 'easy jump-rope skipping at a steady rhythm: one handle in each hand, hands low at hip height, only the wrists turn the rope; the rope is one solid loop that swings up behind her, passes OVER the top of her head with clear space above it, comes down in front and passes UNDER her feet as she makes a small low hop; the rope never touches, crosses or goes through her head, face, hair or body, never breaks or bends unnaturally, and stays in both hands the whole time',
    camera: '10 seconds, 3 shots, each from a DIFFERENT camera angle and never straight from the front: 1) a wide full-body side profile from a few meters away at hip height, the whole rope loop visible going over her head and under her feet; 2) a wide full-body 3/4 view from behind one shoulder; 3) a medium shot from the other side at chest height of her focused, happy face as she slows to a stop' },
  { name: 'light dumbbells', moves: 'standing bicep curls and shoulder presses with small light dumbbells' },
  { name: 'resistance band', moves: 'resistance-band rows and side steps with a small loop band' },
  { name: 'cool-down stretch', moves: 'standing hamstring and arm stretches, slow and relaxed, deep breaths' },
];
export const EXERCISE_PLACES = [
  'the front yard of a Filipino house with potted plants, a yoga mat on the grass',
  'the sala (living room) of a simple Filipino home, furniture pushed aside, a mat on the floor',
  'a covered basketball court of a barangay, empty',
  'a seaside boardwalk in the early light',
  'a rooftop in Manila with the city behind her',
  'a quiet park with acacia trees and a walking path',
  'a flat grassy hilltop with the mountains all around',
];
export function chooseExercise(history = []) {
  const recent = history.filter((x) => x.period === 'exercise').slice(-4);
  const left = EXERCISES.filter((e) => !recent.some((x) => x.activity === e.name));
  const places = EXERCISE_PLACES.filter((p) => !recent.some((x) => x.place === p));
  return { ex: pickOne(left.length ? left : EXERCISES), place: pickOne(places.length ? places : EXERCISE_PLACES) };
}
// Varied finishes (user, 2026-12-06: "they should not always look the same ending").
export const WORKOUT_ENDINGS = [
  'she finishes the last rep, stands tall and gives a proud thumbs up',
  'she grabs her water bottle, takes a sip and smiles',
  'she does a small victory fist pump and laughs',
  'she rolls her shoulders, smiles and waves at the viewer',
  'she sits on the mat cross-legged and smiles, relaxed',
  'she gives a playful flex of her arm and giggles',
  'she wipes her hands on her towel and nods, satisfied',
  'she points at the viewer as if to say "your turn" and grins',
];
export const NATURE_ENDINGS = [
  'she closes her eyes, takes a slow breath of fresh air and smiles',
  'she turns to the viewer and gives a happy little wave',
  'she spreads her arms wide to the view and laughs',
  'she takes a photo of the view with her hands like a frame and grins',
  'she looks back over her shoulder at the viewer with a soft smile',
  'she sits down, hugs her knees and enjoys the view',
  'she points at something beautiful in the distance, amazed',
  'she tucks her hair behind her ear and smiles peacefully',
];
export function exerciseIdea(ex, place, time = '07:30') {
  const tod = timeOfDay(time);
  return [
    'A short home-workout video for her followers, NOT a product ad (no product, no shop, no selling).',
    `THE WORKOUT: ${ex.name}: ${ex.moves}. Real, correct form at a natural pace, like a fit young woman doing her own routine.`,
    'Modest, comfortable workout clothes that cover well (a loose t-shirt or modest sports top with leggings or jogger pants); no skirt or dress, nothing revealing, nothing suggestive, and the camera is never below her waist looking up.',
    `Place: ${place}, in the Philippines, in the ${tod.name}: ${tod.light}.`,
    tod.skin,
    Math.random() < 0.35 ? 'Natural sweat from the workout: a light realistic sheen on her forehead and neck, breathing a little harder at the end; never dripping or messy.' : 'A light, healthy glow; she feels good and energized, not exhausted.',
    // A workout with its own camera (2026-12-05, user: jump rope "in a different camera angle") uses it.
    ex.camera || '10 seconds, 3 shots, each from a DIFFERENT camera angle (wide full-body from the front, a 3/4 side view, and a closer third shot).',
    `The ending: ${pickOne(WORKOUT_ENDINGS)}.`,
    'Her outfit and hairstyle are the ones set for this video (OUTFIT / HAIRSTYLE FOR THIS VIDEO).',
    'She does not talk: no voice, no lip-sync. No music and no background music (only her breathing and natural sounds), no text on screen.',
  ].join('\n');
}
const EXERCISE_CAPTIONS = [
  'Konting exercise muna bago ang lahat 💪', 'Workout muna, para healthy! 🏃‍♀️', 'Sino sasabay mag-exercise? 💪✨',
  'Pawis muna bago pahinga 😅', 'Small steps, healthy habits 🌿', 'Tara, galaw-galaw tayo! 💪',
];
export const EXERCISE_TAGS = ['#workout', '#exercise', '#pinoy', '#fyp'];
export function exerciseCaption(name = '') {
  const tag = String(name).toLowerCase().replace(/[^a-z0-9]/g, '');
  return { title: '', caption: pickOne(EXERCISE_CAPTIONS), hashtags: [...EXERCISE_TAGS, ...(tag ? [`#${tag}`] : [])] };
}

// ---------- nature escape posts (2026-12-06, user: "add a command - creating videos about nature escape or travelling to nature") ----------
// /nature: one 10-second nature-escape / travel-to-nature video a day, posted like an exercise post (same
// registry, own days, period "nature"). No product, no song, no background music: only natural sounds.
export const NATURES = [
  { name: 'waterfall trek', moves: 'walks along a forest trail to a waterfall, stops, takes a deep breath and smiles at the falling water' },
  { name: 'mountain viewpoint', moves: 'climbs the last steps to a mountain viewpoint, then stands looking over the sea of clouds and the green peaks' },
  { name: 'beach escape', moves: 'strolls along a quiet beach at the water edge, the waves washing over her feet, her hair moving in the breeze' },
  { name: 'lakeside picnic', moves: 'sits on a picnic mat by a calm lake with a thermos and fruit, looking at the water and the hills' },
  { name: 'rice terraces walk', moves: 'walks slowly along the edge of green rice terraces with a woven hat, looking at the fields and the mountains' },
  { name: 'forest camp morning', moves: 'steps out of a small tent at a forest campsite, stretches in the morning mist and holds a warm cup' },
  { name: 'river bamboo raft', moves: 'sits calmly on a bamboo raft drifting on a clear green river between jungle walls, a hand trailing in the water' },
];
export const NATURE_PLACES = [
  'a lush tropical forest trail in the Philippines with a waterfall',
  'a grassy mountain top viewpoint in the Philippines above the clouds',
  'a quiet white-sand beach in the Philippines with palm trees',
  'the shore of a calm mountain lake in the Philippines',
  'green rice terraces in the Philippine highlands',
  'a pine forest campsite in the Philippine mountains',
  'a clear river in a tropical Philippine jungle',
];
export function chooseNature(history = []) {
  const recent = history.filter((x) => x.period === 'nature').slice(-4);
  const left = NATURES.filter((e) => !recent.some((x) => x.activity === e.name));
  const places = NATURE_PLACES.filter((p) => !recent.some((x) => x.place === p));
  return { ex: pickOne(left.length ? left : NATURES), place: pickOne(places.length ? places : NATURE_PLACES) };
}
export function natureIdea(ex, place, time = '07:30') {
  const tod = timeOfDay(time);
  return [
    'A short nature-escape / travel-to-nature video for her followers, NOT a product ad (no product, no shop, no selling).',
    `THE ESCAPE: ${ex.name}: she ${ex.moves}. Calm, natural and relaxed, like a young woman enjoying a trip away from the city.`,
    'Modest, comfortable outdoor clothes that cover well (a loose t-shirt or modest top with long pants or trekking leggings); no skirt or dress, nothing revealing, nothing suggestive, and the camera is never below her waist looking up.',
    `Place: ${place}, in the ${tod.name}: ${tod.light}.`,
    tod.skin,
    '10 seconds, 3 shots, each from a DIFFERENT camera angle (a wide shot showing the beautiful scenery with her in it, a 3/4 side view of her moving through the place, and a closer third shot).',
    `The ending: ${pickOne(NATURE_ENDINGS)}.`,
    'Her outfit and hairstyle are the ones set for this video (OUTFIT / HAIRSTYLE FOR THIS VIDEO).',
    'She does not talk: no voice, no lip-sync. No music and no background music (only natural sounds like wind, water, birds and her footsteps), no text on screen.',
  ].join('\n');
}
const NATURE_CAPTIONS = [
  'Escape muna sa ingay ng syudad 🌿', 'Nature therapy, the best! 🏞️', 'Sino sasama sa next trip? 🌄',
  'Fresh air, calm mind 🍃', 'Bundok o dagat? Pareho please! 🌊⛰️', 'Take me back here, please 🌿✨',
];
export const NATURE_TAGS = ['#nature', '#travel', '#pinoy', '#fyp'];
export function natureCaption(name = '') {
  const tag = String(name).toLowerCase().replace(/[^a-z0-9]/g, '');
  return { title: '', caption: pickOne(NATURE_CAPTIONS), hashtags: [...NATURE_TAGS, ...(tag ? [`#${tag}`] : [])] };
}
