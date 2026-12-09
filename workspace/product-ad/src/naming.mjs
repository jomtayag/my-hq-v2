// File and Flow asset names, e.g. for "Bremod Performance Moroccan Argan Oil", ad 1:
//   videos      bpmao-prod1-vid1, bpmao-prod1-vid2, bpmao-prod1-vid3
//   last frames bpmao-prod1-vid1-lf, bpmao-prod1-vid2-lf
//   final       bpmao-prod1 (MP4 and CapCut project)
//   character   char-1 (a new outfit/background image becomes char-2)
//   product     prod1  (a different product photo becomes prod2)
// "prodN" in a video name is the Nth ad (production) for that product.
import fs from 'node:fs';
import { createHash } from 'node:crypto';

export function productTitle(plan) {
  return (plan.product.title || plan.product.name.split(',')[0]).trim().slice(0, 60);
}

// product.code if given, else the initials of the title: "Bremod Performance Moroccan Argan Oil" -> "bpmao".
export function productCode(plan) {
  if (plan.product.code) return String(plan.product.code).toLowerCase().replace(/[^a-z0-9]/g, '');
  return productTitle(plan).split(/[\s\-_/]+/).map((w) => (w.match(/[a-z0-9]/i) || [''])[0]).join('').toLowerCase();
}

// Ad number for this job within its product (1, 2, ...), assigned once and kept.
export function adNumber(entry, job) {
  entry.ads = entry.ads || {};
  const ad = entry.ads[job] = entry.ads[job] || { createdAt: new Date().toISOString() };
  if (!ad.no) ad.no = Math.max(0, ...Object.values(entry.ads).map((a) => a.no || 0)) + 1;
  return ad.no;
}

// Same image content keeps its name; a new image gets the next number.
export function assetName(entry, kind, file) {
  entry.assets = entry.assets || {};
  const list = entry.assets[kind] = entry.assets[kind] || [];
  const hash = createHash('sha1').update(fs.readFileSync(file)).digest('hex').slice(0, 12);
  let a = list.find((x) => x.hash === hash);
  if (!a) {
    const k = list.length + 1;
    a = { name: kind === 'char' ? `char-${k}` : `prod${k}`, hash };
    list.push(a);
  }
  return a.name;
}

export function baseName(plan, entry, job) {
  return `${productCode(plan)}-prod${adNumber(entry, job)}`;
}
