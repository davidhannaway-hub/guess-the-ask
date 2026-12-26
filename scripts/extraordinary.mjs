// Extraordinary: keeps a bank of luxury houses (data/extraordinary-bank.json), tops it up from
// explicitly authorised Apify runs only; scheduled runs use saved verified stock and aim to keep
// 7 days of 7 houses scheduled ahead in site/xtra/days.json. Property-specific quips are added to the dated rounds after review.
// Usage: node scripts/extraordinary.mjs --no-refill (default); paid refill requires explicit --refill
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const J = async (p, d) => { try { return JSON.parse(await fs.readFile(path.join(ROOT, p), 'utf8')); } catch { return d; } };
const W = (p, v) => fs.writeFile(path.join(ROOT, p), JSON.stringify(v, null, 1));
const log = (...a) => console.log('[xtra]', ...a);
const TOKEN = process.env.APIFY_TOKEN;
const XT = 0.35;   // luxury listings rarely have a classic street-front shot, so this is looser than the main game's 0.45
const PER_DAY = 7, AHEAD = 3, MIN_ASK = 3e6;
const SEARCHES = ['united-states', 'france', 'italy', 'spain', 'switzerland', 'united-kingdom', 'greece', 'portugal', 'united-arab-emirates', 'thailand', 'south-africa', 'caribbean', 'australia', 'mexico'];
const RATE = { EUR: 1, USD: 0.92, GBP: 1.17, CHF: 1.06, AUD: 0.6, AED: 0.25, THB: 0.026, ZAR: 0.05, MXN: 0.05, CAD: 0.67 };
const hash = s => parseInt(crypto.createHash('md5').update(s).digest('hex').slice(0, 8), 16);
const dublinToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Dublin' }).format(new Date());
const addDays = (d, n) => { const t = new Date(d + 'T12:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };

async function runActor(actor, input) {
  const base = 'https://api.apify.com/v2';
  const s = await fetch(`${base}/acts/${actor}/runs?token=${TOKEN}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input) });
  if (!s.ok) throw new Error(`Apify ${s.status} ${await s.text()}`);
  let run = (await s.json()).data; const t0 = Date.now();
  while (['READY', 'RUNNING'].includes(run.status)) {
    if (Date.now() - t0 > 20 * 60e3) throw new Error('Apify timed out');
    await new Promise(r => setTimeout(r, 10e3));
    run = (await (await fetch(`${base}/actor-runs/${run.id}?token=${TOKEN}`)).json()).data;
  }
  return await (await fetch(`${base}/datasets/${run.defaultDatasetId}/items?token=${TOKEN}&clean=true&format=json`)).json();
}

const pick = (o, ...keys) => { for (const k of keys) { const v = k.split('.').reduce((a, p) => (a == null ? a : a[p]), o); if (v != null && v !== '') return v; } return null; };
const num = v => { if (typeof v === 'number') return v; if (typeof v !== 'string') return null; const n = Number(v.replace(/[^0-9.]/g, '')); return Number.isFinite(n) && n > 0 ? n : null; };

function normalise(o) {
  const url = pick(o, 'url', 'propertyUrl', 'link', 'listingUrl');
  if (!url) return null;
  const id = String(pick(o, 'id', 'listingId', 'propertyId') || (url.match(/\/p(\d+)/) || [])[1] || url);
  const txt = String(pick(o, 'price', 'priceText', 'priceValue') || '');
  const cur = (String(pick(o, 'currency', 'priceCurrency') || '') || (/£/.test(txt) ? 'GBP' : /\$/.test(txt) ? 'USD' : /CHF/.test(txt) ? 'CHF' : '€')).replace('€', 'EUR').toUpperCase().slice(0, 3);
  const raw = num(pick(o, 'priceValue', 'priceNumeric', 'price')) || num(txt);
  const ask = raw && RATE[cur] ? Math.round(raw * RATE[cur] / 100) * 100 : null;
  const beds = num(pick(o, 'bedrooms', 'beds', 'rooms')), baths = num(pick(o, 'bathrooms', 'baths'));
  const sqm = num(String(pick(o, 'surface', 'size', 'area', 'livingArea') || '').replace(/,/g, ''));
  const facts = [beds && `${beds} bedrooms`, baths && `${baths} bathrooms`, sqm && `${sqm} m²`].filter(Boolean).join(' · ');
  const place = String(pick(o, 'location', 'address', 'city', 'locationName') || (String(o.title || '').split(/\s+in\s+/).slice(1).join(' in '))).replace(/\s+/g, ' ').trim();
  const a = pick(o, 'images', 'imageUrls', 'photos', 'gallery') || [o.imageUrl].filter(Boolean);
  const photos = (Array.isArray(a) ? a : [a]).map(x => typeof x === 'string' ? x : x && (x.url || x.src)).filter(u => /^https?:/.test(u || ''));
  const type = String(o.title || 'Villa').split(/\s+in\s+/)[0].toLowerCase();
  if (!ask || ask < MIN_ASK || !place || !facts || o.error || /land|plot|hotel|apartment|penthouse|flat/.test(type)) return null;
  return { id, place, ask, facts, tease: '', quip: '', agent: null, url, photos };
}

const big = u => u.replace(/\/thumbs\/\d+x\d+\//, '/thumbs/1920x1080/');
async function gallery(h) {
  try {
    const r = await fetch(h.url, { headers: { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36', accept: 'text/html' } });
    if (!r.ok) { log(`page ${r.status} ${h.url}`); return h.photos; }
    const html = await r.text();
    const re = new RegExp(`//pic\\.le-cdn\\.com/thumbs/\\d+x\\d+/[^"'\\s)]*?properties/Property-[0-9a-f]{32}-${h.id}\\.jpg`, 'g');
    const found = [...new Set((html.match(re) || []).map(x => big('https:' + x)))];
    return found.length ? found : h.photos;
  } catch (e) { log(`page ${e.message}`); return h.photos; }
}
async function refill(bank, need) {
  if (!TOKEN) { log('no APIFY_TOKEN; skipping refill'); return; }
  const { outsideScore, THRESHOLD } = await import('./exterior.mjs');
  const have = new Set(bank.map(h => h.id));
  const day = Math.floor(Date.now() / 864e5);
  for (let i = 0; i < 3 && need > 0; i++) {
    const s = SEARCHES[(day + i) % SEARCHES.length];
    let rows; try { rows = await runActor('parseforge~luxuryestate-scraper', { searchUrl: `https://www.luxuryestate.com/${s}`, maxItems: 60 }); } catch (e) { log(`${s}: ${e.message}`); continue; }
    log(`${s}: ${rows.length} rows`);
    if (rows[0] && !globalThis.__shown) { globalThis.__shown = 1; log('SAMPLE ' + JSON.stringify(rows[0]).slice(0, 2500)); }
    for (const o of rows) {
      const h = normalise(o); if (!h) { log(`drop row: ${String(o.title).slice(0, 40)} | ${o.price} | ${o.area} | ${o.bedrooms}`); continue; } if (have.has(h.id)) continue;
      h.photos = (await gallery(h)).map(big);
      if (h.photos.length < 3) { log(`skip ${h.id}: ${h.photos.length} photos`); continue; }
      const ok = [], sc = [];
      for (const u of h.photos.slice(0, 24)) {
        if (ok.length >= 3) break;
        try { const r = await fetch(u); if (!r.ok) continue; const v = await outsideScore(Buffer.from(await r.arrayBuffer())); sc.push(v.toFixed(2)); if (v >= XT) ok.push(u); } catch {}
      }
      if (ok.length < 3) { log(`reject ${h.id} ${h.place}: ${ok.length}/${h.photos.length} exterior [${sc.join(' ')}]`); continue; }
      h.photos = ok; have.add(h.id); bank.push(h); need--;
      log(`+ ${h.place} €${h.ask}`);
      if (need <= 0) break;
    }
  }
}

const bankDoc = await J('data/extraordinary-bank.json', { houses: [] });
const bank = bankDoc.houses;
const historicalIds = new Set((bankDoc.usedIds || []).map(String));
const doc = await J('site/xtra/days.json', { days: {} });
const days = doc.days;
const today = dublinToday();
const used = () => new Set([...historicalIds, ...Object.values(days).flat().map(h => String(h.id))]);
const last = () => Object.keys(days).sort().pop() || addDays(today, -1);
const want = Math.max(0, (AHEAD + 1) - Math.round((new Date(last()) - new Date(today)) / 864e5) - 1);
const unused = () => bank.filter(h => !used().has(String(h.id)));
// A paid refill is an explicit manual operation, never part of scheduled publication.
if (process.argv.includes('--refill') && !process.argv.includes('--no-refill') && unused().length < 21) await refill(bank, 28 - unused().length);
// Previously collected stock is not automatically release-ready. Curated records must
// have been checked for identity, current asking price, active source and distinct photos.
const qualified = h => h.verified === true && h.copyStyle === 'bespoke-v1' &&
  typeof h.quip === 'string' && h.quip.trim() && typeof h.tease === 'string' && h.tease.trim() &&
  Array.isArray(h.photos) && h.photos.length === 3 && new Set(h.photos).size === 3 &&
  Number.isFinite(h.ask) && h.ask >= MIN_ASK && /^https:\/\//.test(h.url || '') && !!h.agent;

// schedule forward until the last scheduled day is at least AHEAD days after today
while (new Date(last()) < new Date(addDays(today, AHEAD))) {
  const d = addDays(last() < today ? addDays(today, -1) : last(), 1);
  const pool = unused().filter(qualified).sort((a, b) => hash(a.id + d) - hash(b.id + d));
  if (pool.length < PER_DAY) { log(`bank short: ${pool.length} unused, cannot fill ${d}`); break; }
  // varied day: spread asks, then shuffle order by hash
  const today7 = pool.slice(0, PER_DAY).map(h => ({ ...h }));
  today7.forEach(h => { h.quip = h.copyStyle === 'bespoke-v1' ? h.quip : ''; h.tease = h.tease || `A ${h.facts.split(' · ')[0]} home in ${h.place}. Discretion not included.`; });
  days[d] = today7;
  log(`scheduled ${d}`);
}
// Capture all used IDs BEFORE pruning old date entries. Otherwise those homes become fresh stock again.
const usedIds = [...used()].sort();
for (const d of Object.keys(days)) if (d < addDays(today, -14)) delete days[d];
await W('data/extraordinary-bank.json', { ...bankDoc, houses: bank, usedIds });
await fs.mkdir(path.join(ROOT, 'site/xtra'), { recursive: true });
await W('site/xtra/days.json', { days });
log(`days: ${Object.keys(days).sort().join(', ')} · bank ${bank.length} (${unused().length} unused)`);
// fail loudly (GitHub emails a failed run) if today or tomorrow has no game, instead of reporting success
for (const d of [today, addDays(today, 1)]) if (!days[d]) { console.error(`::error::Extraordinary has no houses for ${d}: bank ran short of listings with outside photos`); process.exitCode = 1; }
