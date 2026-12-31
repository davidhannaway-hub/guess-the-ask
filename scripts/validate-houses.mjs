// Fails (exit 1) if any game file that players can reach is malformed.
// Checks today and every future day, plus latest.json, for every game folder in site/houses.
// Run by: Netlify build (a bad deploy never goes live), the nightly workflow, and the validate workflow.
import { readdirSync, readFileSync, existsSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const housesDir = join(root, 'site', 'houses');
const today = (process.env.VALIDATE_TODAY || new Date().toISOString()).slice(0, 10);
const EXPECTED = 7;
// wall styles the game can draw: the keys of `const M` in site/index.html
const WALLS = new Set([...readFileSync(join(siteDir(), 'index.html'), 'utf8').match(/const M=\{([\s\S]*?)\n\};/)[1].matchAll(/^\s*(\w+):\{/gm)].map(m => m[1]));
function siteDir() { return join(root, 'site'); }
const problems = [];
let filesChecked = 0;

const bad = (file, i, id, msg) => problems.push(`${file}${i == null ? '' : ` house #${i + 1} (${id})`}: ${msg}`);

function checkFile(game, name) {
  const rel = `site/houses/${game}/${name}`;
  let data;
  try { data = JSON.parse(readFileSync(join(housesDir, game, name), 'utf8')); }
  catch (e) { return bad(rel, null, null, `not valid JSON (${e.message})`); }
  filesChecked++;
  const houses = data && data.houses;
  if (!Array.isArray(houses)) return bad(rel, null, null, 'no "houses" list');
  if (houses.length !== EXPECTED) bad(rel, null, null, `has ${houses.length} houses, expected ${EXPECTED}`);
  const ids = new Set();
  houses.forEach((h, i) => {
    const id = h && h.id;
    if (!h || typeof h !== 'object') return bad(rel, i, id, 'not an object');
    if (!id || typeof id !== 'string') bad(rel, i, id, 'missing id');
    else if (ids.has(id)) bad(rel, i, id, 'duplicate id in the same game');
    ids.add(id);
    // an unknown wall style crashes the start screen (blank game)
    if (!WALLS.has(h.mat)) bad(rel, i, id, `unknown "mat" ${JSON.stringify(h.mat)}, use one of: ${[...WALLS].join(', ')}`);
    // facts MUST be a list of strings: the game calls h.facts.forEach (a text value freezes the round)
    if (!Array.isArray(h.facts) || h.facts.some(f => typeof f !== 'string' || !f.trim()))
      bad(rel, i, id, `"facts" must be a list of text items, got ${JSON.stringify(h.facts)}`);
    if (typeof h.ask !== 'number' || !isFinite(h.ask) || h.ask <= 0) bad(rel, i, id, `"ask" must be a positive number, got ${JSON.stringify(h.ask)}`);
    if (typeof h.area !== 'string' || !h.area.trim()) bad(rel, i, id, 'missing "area"');
    if (typeof h.title !== 'string' || !h.title.trim()) bad(rel, i, id, 'missing "title"');
    if (typeof h.img !== 'string' || !h.img) bad(rel, i, id, 'missing "img"');
    if (h.imgs !== undefined && (!Array.isArray(h.imgs) || !h.imgs.length)) bad(rel, i, id, '"imgs" must be a non-empty list');
    const imgs = new Set([h.img, ...(Array.isArray(h.imgs) ? h.imgs : [])].filter(x => typeof x === 'string' && x));
    for (const im of imgs) {
      const p = join(siteDir(), im);
      if (!existsSync(p) || statSync(p).size < 1000) bad(rel, i, id, `photo missing or empty: ${im}`);
    }
  });
}

for (const game of readdirSync(housesDir)) {
  const dir = join(housesDir, game);
  if (!statSync(dir).isDirectory()) continue;
  for (const name of readdirSync(dir)) {
    if (name === 'latest.json') { checkFile(game, name); continue; }
    const m = name.match(/^(\d{4}-\d{2}-\d{2})\.json$/);
    if (m && m[1] >= today) checkFile(game, name);
  }
}

if (problems.length) {
  console.error(`\nHOUSE DATA CHECK FAILED (${problems.length} problem${problems.length === 1 ? '' : 's'}):\n`);
  problems.forEach(p => console.error('  - ' + p));
  console.error('\nA game file like this can freeze or break the game for players. Fix it before it goes live.\n');
  process.exit(1);
}
console.log(`House data check passed: ${filesChecked} game files (today ${today} onwards plus latest.json) are valid.`);
