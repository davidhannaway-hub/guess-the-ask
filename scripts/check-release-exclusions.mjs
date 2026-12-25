import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { blockedListing } from './blocked-listing.mjs';

const pattern = JSON.parse(fs.readFileSync('data/blocked-agents.json', 'utf8')).map(x => new RegExp(x, 'i'));
const base = process.argv[2], staged = process.argv[3] === '--staged';
if (!base || (process.argv.length > 3 && !staged)) throw Error('Usage: node scripts/check-release-exclusions.mjs BASE [--staged]');
const head = execFileSync('git', ['rev-parse', '--verify', base + '^{commit}'], { encoding: 'utf8' }).trim();
const paths = execFileSync('git', ['diff', '-z', '--name-only', '--diff-filter=ACMR', '--no-renames',
  ...(staged ? ['--cached', head] : [head, 'HEAD']), '--', 'site/houses', 'data'], { encoding: 'utf8' }).split('\0').filter(Boolean);
const read = p => JSON.parse(staged ? execFileSync('git', ['show', ':' + p], {encoding:'utf8'}) : fs.readFileSync(p, 'utf8'));
const pool = p => Array.isArray(p) ? p : p?.items || p?.pool || [];
const today = process.env.VALIDATE_TODAY || new Date(Date.now() - 12 * 3600e3).toISOString().slice(0, 10);
let bad = 0;
for (const p of paths) {
  const m = p.match(/^site\/houses\/[^/]+\/(latest|\d{4}-\d\d-\d\d)\.json$/);
  if (m && (m[1] === 'latest' || m[1] >= today)) {
    const rows = read(p).houses;
    if (!Array.isArray(rows)) throw Error(p + ': missing houses');
    for (const [i,h] of rows.entries()) {
      if (blockedListing(h,pattern)) { bad++; console.error(p + ': excluded source in round ' + (i + 1)); }
    }
  } else if (/^data\/pool-[^/]+\.json$/.test(p)) {
    // Old stock cannot be picked by the live filter. Don't prevent healthy games from saving
    // because an identical legacy pool row remains while that stock drains away.
    const exists = execFileSync('git', ['ls-tree', '--name-only', head, '--',p], {encoding:'utf8'}).trim() === p;
    const previous = exists ? pool(JSON.parse(execFileSync('git', ['show', head + ':' + p], {encoding:'utf8'}))) : [];
    for (const h of pool(read(p))) {
      if (blockedListing(h,pattern) && !previous.some(old => isDeepStrictEqual(h,old))) {
        bad++; console.error(p + ': new or changed excluded stock');
      }
    }
  }
}
if (bad) process.exit(1);
console.log('No excluded agents in changed playable games or newly added/changed stock.');
