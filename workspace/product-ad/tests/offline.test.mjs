import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { validatePlan, buildPrompt, countWords, chooseMode, scriptRepeats } from '../src/prompts.mjs';
import { assemble, extractLastFrame, probeDuration, hasAudio } from '../src/media.mjs';

const cfg = { dialogueWordLimit: { min: 8, max: 24 } };
const plan = {
  product: { name: 'GlowUp Serum 30ml', exactText: ['GlowUp', 'Vitamin C Serum', '30ml'], usage: 'put two drops on the fingertips and pat onto clean face', sayAs: { GlowUp: 'GlowUp', 'Vitamin C Serum': 'Vitamin C Serum' }, labelLayout: 'top: GlowUp logo; middle: Vitamin C Serum; bottom: 30ml' },
  character: { gender: 'female', voice: 'young Filipina, friendly and casual', look: 'Filipina woman in her 20s, long black hair', outfit: 'a plain white t-shirt' },
  setting: 'a bright bedroom vanity with a round mirror',
  lighting: 'soft daylight from a window on the left',
  clips: [
    { beat: 'hook-problem', product: 'hidden', delivery: 'tired and sincere', camera: 'selfie close-up, handheld', action: 'she touches her dull skin and frowns', endPose: 'she sighs, hands empty', dialogue: 'Mga sis, ang dull ng skin ko lately, parang pagod na pagod kahit bagong gising.' },
    { beat: 'solution-benefits', product: 'enters', delivery: 'hopeful', productCue: 'sinubukan ko itong GlowUp', camera: 'medium shot', action: 'she applies two drops', endPose: 'she smiles holding the bottle', dialogue: 'Kaya sinubukan ko itong GlowUp Vitamin C Serum, magaan lang at mabilis mag-absorb sa balat.' },
    { beat: 'promo-cta', product: 'shown', delivery: 'excited', camera: 'medium shot, slow push in', action: 'she points down', endPose: 'she waves', dialogue: 'Naka-sale siya ngayon, may libre ka pang isa! I-click mo na ang yellow basket bago maubos.' }
  ]
};

test('valid plan passes and prompts share identical blocks', () => {
  assert.deepEqual(validatePlan(plan, cfg), []);
  const prompts = [0, 1, 2].map((i) => buildPrompt(plan, i));
  for (const key of ['CHARACTER:', 'SETTING:']) {
    const lines = prompts.map((p) => p.split('\n').find((l) => l.startsWith(key)));
    assert.equal(new Set(lines).size, 1, `${key} differs between clips`);
  }
  assert.match(prompts[1], /last frame of the previous scene/);
  assert.match(prompts[0], /no product appears/);
  assert.match(prompts[1], /brings it into view exactly while saying "sinubukan ko itong GlowUp"/);
  assert.match(prompts[2], /ONE time only/);
  assert.match(prompts[0], /female voice/);
  assert.match(prompts[0], /Filipino/);
});

test('rejects long dialogue, wrong beats and missing outfit', () => {
  const bad = structuredClone(plan);
  bad.clips[0].dialogue = 'salita '.repeat(30);
  bad.clips[2].beat = 'cta';
  delete bad.character.outfit;
  const errs = validatePlan(bad, cfg).join('\n');
  assert.match(errs, /clip 1: dialogue has 30 words/);
  assert.match(errs, /clip 3: beat/);
  assert.match(errs, /outfit/);
  assert.equal(countWords(' a  b c '), 3);
});

test('assembles three 10s clips into ~29.5s vertical video with ducked music', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pad-'));
  const clips = [440, 550, 660].map((hz, i) => {
    const f = path.join(tmp, `c${i}.mp4`);
    execFileSync('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=720x1280:r=24:d=10',
      '-f', 'lavfi', '-i', `sine=f=${hz}:d=10`, '-shortest', '-c:v', 'libx264', '-c:a', 'aac', f]);
    return f;
  });
  const music = path.join(tmp, 'm.mp3');
  execFileSync('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'sine=f=220:d=12', music]);
  const out = path.join(tmp, 'final.mp4');
  const res = assemble({ clips, music, out, a: { transition: 'fade', transitionSeconds: 0.25, width: 1080, height: 1920, musicVolume: 0.18, duckMusicUnderVoice: true, loudnessLUFS: -14 } });
  const d = probeDuration(out);
  assert.ok(Math.abs(d - 29.5) < 0.2, `duration ${d}`);
  assert.ok(hasAudio(out));
  const wh = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', out]).toString().trim();
  assert.equal(wh, '1080,1920');
  const png = extractLastFrame(clips[0], path.join(tmp, 'last.png'));
  assert.ok(fs.statSync(png).size > 1000);
  assert.equal(res.out, out);
});

test('product visibility rules and mode choice', () => {
  assert.equal(chooseMode(plan, 0, 'frames'), 'Ingredients');
  assert.equal(chooseMode(plan, 1, 'frames'), 'Ingredients'); // product enters after a hidden clip: needs the product image
  assert.equal(chooseMode(plan, 2, 'frames'), 'Frames');      // product already in the start frame
  const bad = structuredClone(plan);
  bad.clips[0].endPose = 'she picks up the serum bottle';
  bad.clips[1].productCue = 'words not in the line';
  bad.clips[2].product = 'maybe';
  bad.clips[0].dialogue = 'Mga sis, ang ang dull ng skin ko lately, parang pagod na pagod kahit bagong gising.';
  const errs = validatePlan(bad, cfg).join('\n');
  assert.match(errs, /clip 1: product is "hidden" but action\/endPose mention it/);
  assert.match(errs, /clip 2: productCue/);
  assert.match(errs, /clip 3: product must be one of/);
  assert.match(errs, /clip 1: dialogue repeats "ang"/);
  assert.deepEqual(scriptRepeats('buhaghag buhaghag at sira'), ['buhaghag']);
});

test('file names: initials, ad number, char-N, prodN', async () => {
  const { productCode, baseName, assetName } = await import('../src/naming.mjs');
  const p = { product: { name: 'Bremod Performance Moroccan Argan Oil, clear bottle', exactText: ['x'] } };
  assert.equal(productCode(p), 'bpmao');
  const entry = { ads: {} };
  assert.equal(baseName(p, entry, 'job-a'), 'bpmao-prod1');
  assert.equal(baseName(p, entry, 'job-b'), 'bpmao-prod2');
  assert.equal(baseName(p, entry, 'job-a'), 'bpmao-prod1');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nm-'));
  const a = path.join(tmp, 'a.png'), b = path.join(tmp, 'b.png');
  fs.writeFileSync(a, 'one'); fs.writeFileSync(b, 'two');
  assert.equal(assetName(entry, 'char', a), 'char-1');
  assert.equal(assetName(entry, 'char', b), 'char-2');
  assert.equal(assetName(entry, 'char', a), 'char-1');
  assert.equal(assetName(entry, 'prod', a), 'prod1');
});

test('dead air: keep speech with short pads, shorten long pauses', async () => {
  const { keepRanges, keptSeconds } = await import('../src/cuts.mjs');
  const words = [{ s: 0.8, e: 1.2 }, { s: 1.3, e: 2.0 }, { s: 3.5, e: 4.0 }, { s: 4.1, e: 7.2 }];
  const r = keepRanges(words, 10);
  assert.deepEqual(r, [[0.65, 2.125], [3.375, 7.65]]);
  assert.ok(keptSeconds(r) < 7);
  assert.deepEqual(keepRanges([], 10), [[0, 10]]);
});

test('dialogue speech risks: digits, units, caps, label words without sayAs', async () => {
  const { speechRisks } = await import('../src/prompts.mjs');
  const p = { product: { exactText: ['COMPLETIBAY', '2400G'], sayAs: { Completibay: 'Complete-Tibay' } } };
  assert.ok(speechRisks('Bundle na dalawang 2.4 kilo pack', p).some((r) => /digits/.test(r)));
  assert.ok(speechRisks('dalawang kilo pack', p).some((r) => /unit/.test(r)));
  assert.ok(speechRisks('May Completibay support', p).some((r) => /Complete-Tibay/.test(r)));
  assert.ok(speechRisks('Gamitin ang SPF araw-araw', p).some((r) => /all-caps/.test(r)));
  assert.ok(speechRisks('ang anak natin anak', p).some((r) => /twice/.test(r)));
  assert.deepEqual(speechRisks('May Complete-Tibay support, pagod na pagod pa', p), []);
  assert.ok(speechRisks('May Fortified', { product: { exactText: ['FORTIFIED'] } }).some((r) => /sayAs\["fortified"\]/.test(r)));
});

test('sensitive products (acne, spots, hair loss): no shown condition, no timeframe, first person', async () => {
  const { sensitiveProblems, isSensitive } = await import('../src/prompts.mjs');
  const base = { product: { name: 'PanOxyl Acne Foaming Wash', exactText: ['PanOxyl', 'Acne Foaming Wash'], usage: 'wash face' }, character: { look: 'Filipina woman, clear skin' },
    clips: [{ dialogue: 'Mga sis, pagod na ako sa tigyawat ko.', action: 'she sighs', endPose: 'hands down' }, { dialogue: 'Kaya ito na ang gamit ko.', action: 'shows tube', endPose: 'smiles' }, { dialogue: 'Sa akin, mas malinis ang pakiramdam ng mukha ko. Subukan mo na.', action: 'points down', endPose: 'smiles' }] };
  assert.ok(isSensitive(base));
  assert.ok(sensitiveProblems(base).some((e) => /product.sensitive must be true/.test(e)));
  const ok = structuredClone(base); ok.product.sensitive = true;
  assert.deepEqual(sensitiveProblems(ok), []);
  const shown = structuredClone(ok); shown.character.look = 'woman with red pimples on the chin';
  assert.ok(sensitiveProblems(shown).some((e) => /must not show/.test(e)));
  const fast = structuredClone(ok); fast.clips[2].dialogue = 'Sa akin, wala nang tigyawat in 3 days.';
  assert.ok(sensitiveProblems(fast).some((e) => /timeframe/.test(e)));
  const promise = structuredClone(ok); promise.clips[2].dialogue = 'Para sa acne at iwas breakouts, subukan mo na.';
  assert.ok(sensitiveProblems(promise).some((e) => /own experience/.test(e)));
  assert.equal(isSensitive({ product: { name: 'Bear Brand Fortified', exactText: ['BEAR BRAND'] } }), false);
});
