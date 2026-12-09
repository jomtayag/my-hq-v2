// Product from a link (user, 2026-11-27): paste a product page link, get its name, description and
// one or two product images. Local and free: a plain fetch first (og: tags and JSON-LD), then a
// headless Chrome with a fresh, empty profile for pages that only render in a browser (Shopee,
// TikTok Shop, Lazada). The empty profile never touches the Flow or Drive accounts.
import { chromium } from 'playwright-core';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/157.0.0.0 Safari/537.36';
const MAX_IMG = 8 * 1024 * 1024;

const decode = (s) => String(s || '').replace(/&amp;/g, '&').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&#x27;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
const meta = (html, key) => {
  const re = new RegExp(`<meta[^>]+(?:property|name)=["']${key}["'][^>]*>`, 'i');
  const tag = html.match(re)?.[0];
  return tag ? decode(tag.match(/content=["']([^"']*)["']/i)?.[1]) : '';
};

// Every JSON-LD block with @type Product (also inside @graph).
function jsonLdProducts(html) {
  const out = [];
  for (const m of html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    let j; try { j = JSON.parse(m[1].trim()); } catch { continue; }
    const walk = (x) => { if (!x || typeof x !== 'object') return; if (Array.isArray(x)) return x.forEach(walk);
      const t = x['@type']; if (t === 'Product' || (Array.isArray(t) && t.includes('Product'))) out.push(x); if (x['@graph']) walk(x['@graph']); };
    walk(j);
  }
  return out;
}

// Variations from JSON-LD (user, 2026-12-01: "get the variation, sizes from the product link"):
// ProductGroup.hasVariant[].size/color, offers[].name, and the price range.
const OPT = { size: 'Size', color: 'Colour', colour: 'Colour', pattern: 'Pattern', material: 'Material' };
function ldVariants(html) {
  const opts = {}, add = (k, v) => { v = decode(typeof v === 'object' ? v?.name : v); if (v && v.length <= 40) (opts[k] ||= new Set()).add(v); };
  let lo = Infinity, hi = 0, cur = '';
  for (const p of jsonLdProducts(html)) {
    // A variant marked out of stock is not offered (user, 2026-12-01: only available colours).
    const soldOut = (v) => [].concat(v.offers || []).some((o) => /OutOfStock|SoldOut|Discontinued/i.test(String(o?.availability || '')));
    for (const v of [p, ...[].concat(p.hasVariant || [])]) if (v === p || !soldOut(v)) for (const k of Object.keys(OPT)) if (v[k]) [].concat(v[k]).forEach((x) => add(OPT[k], x));
    for (const o of [].concat(p.offers || [], ...[].concat(p.hasVariant || []).map((v) => [].concat(v.offers || [])))) {
      for (const n of [o.price, o.lowPrice, o.highPrice].map(Number).filter((x) => x > 0)) { lo = Math.min(lo, n); hi = Math.max(hi, n); }
      cur ||= o.priceCurrency || '';
    }
  }
  return { variations: Object.entries(opts).map(([name, s]) => ({ name, values: [...s].slice(0, 25) })), price: hi ? { min: lo, max: hi, currency: cur } : null };
}
// Shopify stores answer <product url>.js with every option (Size, Color...) and its values.
async function shopifyVariants(url) {
  const u = new URL(url); if (!/\/products\/[^/]+/.test(u.pathname)) return null;
  const r = await plainFetch(`${u.origin}${u.pathname.replace(/\/$/, '')}.js`).catch(() => null);
  try {
    const j = JSON.parse(r?.html || '');
    const variations = (j.options || []).filter((o) => o.name && !/^title$/i.test(o.name) && o.values?.length).map((o) => ({ name: o.name, values: o.values.slice(0, 25).map(String) }));
    return { variations, price: j.price_min ? { min: j.price_min / 100, max: j.price_max / 100, currency: '' } : null };
  } catch { return null; }
}
// In a rendered shop page (Shopee, Lazada, TikTok Shop...): a label like "Size", "Color",
// "Variation" or "Kulay" next to a group of option buttons. Runs inside the page.
function domVariantsInPage() {
  const LABEL = /^(sizes?|colou?rs?|colou?r family|variations?|variants?|kulay|sukat|laki|styles?|patterns?|designs?|models?|types?)\s*(:\s*[^:]{0,20})?$/i; // also "Size: XS" (label + picked value)
  const out = {}, imgs = {};
  for (const el of document.querySelectorAll('body *')) {
    if (el.children.length > 2) continue;
    const t = (el.textContent || '').trim();
    if (!t || t.length > 25 || !LABEL.test(t)) continue;
    let box = el.parentElement;
    for (let k = 0; k < 3 && box; k++, box = box.parentElement) {
      // Climbed into the next option group (Lazada: "Color Family" took the sizes too): stop.
      const labels = [...box.querySelectorAll('*')].filter((x) => x.children.length <= 2 && LABEL.test((x.textContent || '').trim()));
      if (labels.some((x) => x !== el && !x.contains(el) && !el.contains(x))) break;
      // Each option's own small photo, when it has one (a colour swatch): value -> image URL.
      const imgOf = {};
      const vals = [...new Set([...box.querySelectorAll('button,[role=radio],[role=option],[aria-label],li,label,[title]')]
        .filter((o) => o !== el && !o.contains(el) && o.offsetParent !== null)
        // Only options a buyer can pick now (user, 2026-12-01: "choose only the available colour"):
        // sold-out options are disabled or carry a "disabled" / "soldout" class (Lazada, Shopee).
        .filter((o) => { const w = o.closest('[class]') || o; return !(o.disabled || o.getAttribute('aria-disabled') === 'true' || /disable|sold-?out|out-?of-?stock|unavailable/i.test(`${o.className} ${o.parentElement?.className || ''} ${w.className}`)); })
        .map((o) => {
          const v = (o.getAttribute('aria-label') || o.getAttribute('title') || o.textContent || o.querySelector('img')?.alt || '').replace(/\s+/g, ' ').trim();
          // The swatch photo sits inside the option or next to its name (Lazada: img + span title="Black").
          const im = o.querySelector('img') || (o.parentElement?.querySelectorAll('img').length === 1 ? o.parentElement.querySelector('img') : null);
          const src = im && (im.currentSrc || im.src);
          if (v && src && /^https?:/.test(src) && !imgOf[v]) imgOf[v] = src;
          return v;
        })
        .filter((v) => v && v.length <= 40 && !LABEL.test(v) && !/size chart|guide|select|choose|quantity|stock/i.test(v)))];
      // A spec table or a filter bar is not an option group: long phrases, SKUs, "filter", "sort".
      if (vals.some((v) => v.split(' ').length >= 4 || /\bsku\b|\d{7,}|filter|sort by/i.test(v))) break;
      if (vals.length >= 1 && vals.length <= 40) {
        const k = t.replace(/\s*:.*$/, '');
        if (!out[k]) { out[k] = vals.slice(0, 25); imgs[k] = Object.fromEntries(Object.entries(imgOf).filter(([v]) => out[k].includes(v))); }
        break;
      }
    }
  }
  return Object.entries(out).map(([name, values]) => ({ name, values, ...(Object.keys(imgs[name] || {}).length ? { images: imgs[name] } : {}) }));
}
const mergeVariations = (...lists) => {
  const m = new Map();
  for (const l of lists) for (const v of l || []) {
    const k = v.name.toLowerCase().replace(/s$/, '').replace(/^color$/, 'colour');
    if (!m.has(k)) m.set(k, { ...v });
    else if (v.images && !m.get(k).images) m.get(k).images = v.images; // swatch photos from the rendered page
  }
  return [...m.values()];
};

function parse(html, base) {
  const ld = jsonLdProducts(html)[0] || {};
  const ldImgs = [].concat(ld.image || []).map((x) => (typeof x === 'string' ? x : x?.url)).filter(Boolean);
  const abs = (u) => { try { return new URL(decode(u), base).href; } catch { return null; } };
  const name = decode(ld.name) || meta(html, 'og:title') || meta(html, 'twitter:title') || decode(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]);
  const description = decode(ld.description) || meta(html, 'og:description') || meta(html, 'description') || meta(html, 'twitter:description');
  const images = [...ldImgs, meta(html, 'og:image'), meta(html, 'og:image:secure_url'), meta(html, 'twitter:image')].filter(Boolean).map(abs).filter(Boolean);
  return { name, description, images: [...new Set(images)], ...ldVariants(html) };
}

async function plainFetch(url) {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 15000);
  try {
    const r = await fetch(url, { headers: { 'user-agent': UA, 'accept-language': 'en-PH,en;q=0.9,fil;q=0.8' }, redirect: 'follow', signal: ctl.signal });
    if (!r.ok) return null;
    return { html: await r.text(), url: r.url };
  } catch { return null; } finally { clearTimeout(t); }
}

// A rendered page: og/JSON-LD from the live DOM, plus the biggest images on the page.
async function rendered(url) {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const ctx = await browser.newContext({ userAgent: UA, viewport: { width: 1280, height: 1600 }, locale: 'en-PH' });
    const page = await ctx.newPage();
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForLoadState('networkidle', { timeout: 12000 }).catch(() => {});
    await page.mouse.wheel(0, 800).catch(() => {});
    await page.waitForTimeout(1500);
    const html = await page.content();
    const big = await page.evaluate(() => [...document.images]
      .map((i) => ({ src: i.currentSrc || i.src, a: i.naturalWidth * i.naturalHeight, w: i.naturalWidth, h: i.naturalHeight }))
      .filter((x) => x.src && /^https?:/.test(x.src) && x.w >= 300 && x.h >= 300 && x.w / x.h < 2.2 && x.h / x.w < 2.2)
      .sort((a, b) => b.a - a.a).slice(0, 6).map((x) => x.src));
    const title = await page.title();
    const variations = await page.evaluate(domVariantsInPage).catch(() => []);
    return { html, url: page.url(), big, title, variations };
  } finally { await browser.close().catch(() => {}); }
}

async function grab(src, referer) {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 20000);
  try {
    const r = await fetch(src, { headers: { 'user-agent': UA, referer }, signal: ctl.signal });
    const type = (r.headers.get('content-type') || '').split(';')[0];
    if (!r.ok || !/^image\/(jpe?g|png|webp)$/.test(type)) return null; // Lazada answers "image/jpg"
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length < 8000 || buf.length > MAX_IMG) return null; // icons and huge files
    return `data:${type.replace('/jpg', '/jpeg')};base64,${buf.toString('base64')}`;
  } catch { return null; } finally { clearTimeout(t); }
}

export async function fetchProductLink(raw) {
  let url;
  try { url = new URL(String(raw || '').trim()); } catch { throw new Error('paste a full link, starting with https://'); }
  if (!/^https?:$/.test(url.protocol)) throw new Error('paste a web link (https://...)');
  if (/^(localhost|127\.|10\.|192\.168\.|0\.)/.test(url.hostname)) throw new Error('that is not a public product page');

  let info = { name: '', description: '', images: [] }, finalUrl = url.href, how = 'page';
  const plain = await plainFetch(url.href);
  if (plain) { info = parse(plain.html, plain.url); finalUrl = plain.url; }
  // Shop pages often send an empty shell to a plain fetch: render it in a real browser.
  if (!info.images.length || !info.name || /shopee|tiktok|lazada/i.test(url.hostname)) {
    try {
      const r = await rendered(url.href);
      const p = parse(r.html, r.url);
      info = { name: p.name || info.name || r.title, description: p.description || info.description, images: [...new Set([...p.images, ...info.images, ...r.big])],
        variations: mergeVariations(p.variations, info.variations, r.variations), price: p.price || info.price };
      finalUrl = r.url; how = 'browser';
    } catch (e) { if (!info.name) throw new Error(`could not open the page (${e.message.split('\n')[0]})`); }
  }
  // TikTok answers automated reads with a captcha page ("Security Check", user's TikTok links,
  // 2026-12-01). Never solved or bypassed: the bot asks for screenshots instead.
  // A sign-in wall counts as blocked too (the Lily dress link landed on "Log in | TikTok", 2026-12-01).
  if (/^(security check|verify|verifying|log ?in\b|sign ?in\b)/i.test(info.name || '') || /\/(login|signin|passport)\b/i.test(new URL(finalUrl).pathname)) { const e = new Error('the shop blocked the automatic read with a security check'); e.blocked = true; throw e; }
  const shop = await shopifyVariants(finalUrl);
  if (shop) { info.variations = mergeVariations(shop.variations, info.variations); info.price ||= shop.price; }
  const images = [];
  for (const src of info.images.slice(0, 8)) {
    const d = await grab(src, finalUrl);
    if (d && !images.includes(d)) images.push(d);
    if (images.length >= 2) break;
  }
  // Photos of each colour option (unique colour per ad, user 2026-12-01), up to 8. Shops serve
  // swatches small: a size suffix like _120x120q80.jpg is dropped to get the full photo.
  const variantImages = {};
  for (const v of info.variations || []) for (const [val, src] of Object.entries(v.images || {})) {
    if (Object.keys(variantImages).length >= 8) break;
    // "x.jpg_80x80q80.jpg_.webp" (Lazada) or "x_120x120q80.jpg" -> the full-size "x.jpg".
    const big = src.replace(/(\.(jpe?g|png|webp))_\d+x\d+(q\d+)?\.\w+(_\.webp)?$/i, '$1').replace(/_\d+x\d+(q\d+)?(\.(jpe?g|png|webp))$/i, '$2');
    const d = (await grab(big, finalUrl)) || (big !== src ? await grab(src, finalUrl) : null);
    if (d) variantImages[val] = d;
  }
  for (const v of info.variations || []) delete v.images;
  if (!info.name && !images.length) throw new Error('found no product on that page; drop a photo and type the name instead');
  return { url: finalUrl, how, name: info.name.slice(0, 200), description: info.description.slice(0, 3000), images, variations: info.variations || [], variantImages, price: info.price || null };
}
