// Scheduled publisher: promote only complete, curated decks. Never fetch
// external listings, call paid actors, replace today's rounds, or delete archive images.
import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { blockedListing } from './blocked-listing.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const site = path.join(root, 'site');
const blocked = JSON.parse(await fs.readFile(path.join(root, 'data/blocked-agents.json'), 'utf8')).map(x => new RegExp(x, 'i'));
const zones = {
  ie: 'Europe/Dublin', uk: 'Europe/London', ier: 'Europe/Dublin', ukr: 'Europe/London',
  'usc-nyc': 'America/New_York', 'usc-boston': 'America/New_York',
  'usc-chicago': 'America/Chicago', 'usc-seattle': 'America/Los_Angeles', 'usc-sf': 'America/Los_Angeles'
};
const portal = /(?:^|\.)(?:daft\.ie|myhome\.ie|rightmove\.co\.uk|zoopla\.co\.uk|onthemarket\.com|realtor\.com|zillow\.com|redfin\.com|trulia\.com)(?:$)/i;
const args = process.argv.slice(2);
const auditOnly = args.includes('--audit-only');
const only = args.includes('--country') ? args[args.indexOf('--country')+1] : null;
if (only && !(only in zones)) throw Error('Unsupported or inactive edition: ' + only);
const clock = process.env.RUNWAY_TEST_NOW ? new Date(process.env.RUNWAY_TEST_NOW) : new Date();
const dateIn = zone => clock.toLocaleDateString('en-CA', {timeZone: zone});
const advance = (d,n) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0,10);
const read = async f => JSON.parse(await fs.readFile(f,'utf8'));
const nonempty = s => typeof s === 'string' && !!s.trim();
function source(h) {
  if (!nonempty(h.url) || !nonempty(h.src) || blockedListing(h,blocked)) return false;
  try {
    const u = new URL(h.url);
    return u.protocol === 'https:' && !portal.test(u.hostname) && u.pathname !== '/' && !u.username && !u.password;
  } catch { return false; }
}
async function inspect(c,date) {
  const file = path.join(site,'houses',c,date+'.json');
  const deck = await read(file);
  if (deck.country !== c || deck.date !== date || !Array.isArray(deck.houses) || deck.houses.length !== 7) throw Error('wrong date, country or round count');
  const ids = new Set(), urls = new Set(), hashes = new Set(), jokes = new Set();
  for (const [i,h] of deck.houses.entries()) {
    const round = 'round ' + (i+1) + ': ';
    if (!nonempty(h.id) || ids.has(h.id)) throw Error(round+'missing or duplicate ID');
    ids.add(h.id);
    if (!source(h)) throw Error(round+'portal, excluded or missing direct agent source');
    const u = new URL(h.url); u.search = ''; u.hash = '';
    if (urls.has(u.href)) throw Error(round+'duplicate listing URL');
    urls.add(u.href);
    const rental = c === 'ier' || c === 'ukr', max = rental ? 25000 : c.startsWith('usc-') ? 10000000 : 3000000;
    if (!Number.isFinite(h.ask) || h.ask < (rental ? 500 : 150000) || h.ask > max) throw Error(round+'out-of-range ask');
    if (!nonempty(h.blurb) || !nonempty(h.tr) || h.copyStyle !== 'bespoke-v1' || jokes.has(h.tr.trim().toLowerCase())) throw Error(round+'missing or repeated bespoke commentary');
    jokes.add(h.tr.trim().toLowerCase());
    if (!Array.isArray(h.imgs) || h.imgs.length !== 3 || new Set(h.imgs).size !== 3 || h.img !== h.imgs[0]) throw Error(round+'requires three distinct photos');
    const imgRoot = await fs.realpath(path.join(site,'img',c));
    for (const rel of h.imgs) {
      if (!nonempty(rel) || !rel.startsWith('img/'+c+'/') || !/\.jpg$/i.test(rel)) throw Error(round+'invalid JPEG path');
      const p = path.join(site,rel), real = await fs.realpath(p);
      if (!real.startsWith(imgRoot+path.sep) || !(await fs.lstat(p)).isFile()) throw Error(round+'unsafe photo path');
      const buf = await fs.readFile(p), digest = createHash('sha256').update(buf).digest('hex');
      if (hashes.has(digest)) throw Error(round+'repeated image bytes');
      hashes.add(digest);
      const im = sharp(buf,{limitInputPixels:40_000_000}), m = await im.metadata();
      if (m.format !== 'jpeg' || m.width < 320 || m.height < 320 || (m.pages || 1) !== 1) throw Error(round+'invalid or undersized image');
      await im.resize(16,16).raw().toBuffer(); // require a successful pixel decode, not just headers
    }
  }
  if (c === 'ie' && !deck.houses.some(h => /\bDublin\b/i.test(h.area) && !/apartment|flat|studio/i.test(h.title))) throw Error('no Dublin house');
  return { file, deck };
}
let bad = 0;
for (const [c,zone] of Object.entries(zones)) {
  if (only && c !== only) continue;
  const today = dateIn(zone);
  for (let n=0;n<=3;n++) {
    const date = advance(today,n);
    try {
      const {file,deck} = await inspect(c,date);
      console.log(c,date,'qualified local data: 7 listings, 21 JPEGs');
      if (!n && !auditOnly) {
        const latest = path.join(site,'houses',c,'latest.json');
        let old;
        try { old=await read(latest); } catch(e) { if(e.code !== 'ENOENT') throw e; }
        if (old && old.date === date) {
          if (JSON.stringify(old)!==JSON.stringify(deck)) throw Error('today’s latest differs from dated game; left unchanged');
        } else if (old && old.date > date) throw Error('latest has future date; left unchanged');
        else await fs.copyFile(file,latest);
      }
    } catch (e) { bad++; console.error('::error::'+c+' '+date+' not release-ready: '+e.message); }
  }
}
if (bad) { console.error(bad+' edition/date shortages; existing decks left intact. No paid actor was called.'); process.exitCode = 1; }
