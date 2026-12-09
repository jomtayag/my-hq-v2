// Body-build lock (user, 2026-11-29: "make sure that slim body build is retained in all of
// Mizuhara's character, whether for character or product videos/images").
// A character with `build` in characters/<id>/character.json (e.g. "slim") gets that build in every
// prompt, whatever a plan writer or look description put in the look text: clauses that push a
// heavier body or a full/wide face are dropped, and the build line is added if it is missing.
import fs from 'node:fs';
import path from 'node:path';

export const BUILDS = {
  slim: 'slim, healthy build, not skinny, never heavier or chubbier',
};

// Words that make Flow/Veo render her heavier. A clause that only forbids them ("never heavier,
// chubbier or wider") is kept: it pushes the right way.
const FULL = /\b(full(er)?|plump\w*|baby[- ]?fat|chubb\w*|heav(y|ier)|curvy|thick(er)? (build|body|arms|waist|thighs)|wide face|round(ed)?,? full|puffy cheeks|soft full|stock(y|ier))\b/i;
const NEG = /\b(never|not|no|without)\b/i;

export function lockBuild(text, build, { add = true } = {}) {
  const want = BUILDS[build] || build;
  if (!want || !text) return text;
  // "t-shirt draping over her soft fuller build": drop only the body phrase, keep the clothes.
  const src = String(text).replace(/\s*(?:that |which )?(?:\w+(?:s|ing)\s+)?(?:over|on|around|across)\s+(?:her|his)\s+[^,;.]*?\b(?:full\w*|plump\w*|chubb\w*|heav\w*|curv\w*)\b[^,;.]*/gi, '');
  const parts = src.split(/([,;.])/);
  const out = [];
  let negated = false; // "never puffy, wide, chubby or round-full cheeks": short items after "never" stay negated
  for (let i = 0; i < parts.length; i += 2) {
    const clause = parts[i], sep = parts[i + 1] || '';
    const short = clause.trim().split(/\s+/).length <= 4;
    negated = NEG.test(clause) || (negated && short);
    // "never slimmer" / "never thinner" fight the slim build: drop them too.
    if (/\bnever (looks? )?(slim|slimmer|thinner)\b/i.test(clause)) { if (sep !== ',') negated = false; continue; }
    if (FULL.test(clause) && !negated && !/\blips\b/i.test(clause)) { if (sep !== ',') negated = false; continue; }
    out.push(clause + sep);
    if (sep !== ',') negated = false;
  }
  let s = out.join('').replace(/\s*([,;])\s*([,;.])/g, '$2').replace(/^[\s,;]+/, '').replace(/[\s,;]+$/, '').trim();
  if (add && !/\bslim\b/i.test(s)) s = `${s.replace(/\.$/, '')}${s ? '; ' : ''}${want}`;
  return s;
}

const rd = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };

// The build of a saved character, or of the character a job uses (state.character or the
// creator the web app picked).
export function buildOf(root, charId) {
  return charId ? rd(path.join(root, 'characters', charId, 'character.json'))?.build || '' : '';
}
export function jobBuild(root, job) {
  const st = rd(path.join(root, 'jobs', job, 'state.json')) || {};
  return buildOf(root, st.character || rd(path.join(root, 'jobs', job, 'web.json'))?.creator?.id);
}
// A free-text image prompt (thumbnails): add the build as its own sentence when it is not there.
export function withBuild(prompt, build) {
  const want = BUILDS[build] || build;
  if (!want || !prompt || /\bslim\b/i.test(prompt)) return prompt;
  return `${String(prompt).replace(/\s+$/, '')} Her body: ${want}, exactly as in the character image.`;
}
// Applies the lock to a plan's character (prompts.json) in memory; the file is not changed.
export function lockPlan(plan, build) {
  if (build && plan?.character?.look) plan.character.look = lockBuild(plan.character.look, build);
  // Outfits once said "draping over her soft fuller build": clean them, but add no build line there.
  if (build && plan?.character?.outfit) plan.character.outfit = lockBuild(plan.character.outfit, build, { add: false });
  return plan;
}
