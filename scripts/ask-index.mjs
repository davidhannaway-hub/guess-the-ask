// Prints the Ask Index numbers for a date range, for typing into site/ask-index.html.
//
//   POSTHOG_PERSONAL_API_KEY=phx_... node scripts/ask-index.mjs 2026-12-01 2027-01-01
//
// The key needs read access to query data (PostHog → Settings → Personal API keys).
// Rules: Irish sale games only, timed-out rounds left out, homes asking under €200k left out
// (the slider starts at €150k), and a home counts only with at least 100 guesses.

const KEY = process.env.POSTHOG_PERSONAL_API_KEY;
const PROJECT = process.env.POSTHOG_PROJECT_ID || '337577';
const HOST = process.env.POSTHOG_HOST || 'https://eu.posthog.com';
const [from = '2026-11-17', to = new Date().toISOString().slice(0, 10)] = process.argv.slice(2);
const MIN_GUESSES = 100, MIN_ASK = 200000, MIN_HOMES = 30;

if (!KEY) { console.error('Set POSTHOG_PERSONAL_API_KEY.'); process.exit(1); }
if (![from, to].every(d => /^\d{4}-\d{2}-\d{2}$/.test(d))) { console.error('Dates must be YYYY-MM-DD.'); process.exit(1); }

const homes = `
  SELECT properties.house_id AS h, any(properties.area) AS area,
         any(toFloat(properties.ask)) AS ask, median(toFloat(properties.guess)) AS med_guess, count() AS n
  FROM events
  WHERE event = 'round_locked'
    AND timestamp >= toDateTime('${from}') AND timestamp < toDateTime('${to}')
    AND properties.guess IS NOT NULL AND properties.ask IS NOT NULL
    AND properties.timed_out = false
    AND (properties.country = 'ie' OR (properties.country IS NULL AND properties.area ILIKE '%Co.%'))
  GROUP BY h
  HAVING n >= ${MIN_GUESSES} AND ask >= ${MIN_ASK}`;

async function q(sql) {
  const r = await fetch(`${HOST}/api/projects/${PROJECT}/query/`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: { kind: 'HogQLQuery', query: sql } }),
  });
  if (!r.ok) throw new Error(`PostHog ${r.status}: ${(await r.text()).slice(0, 300)}`);
  const j = await r.json();
  return j.results.map(row => Object.fromEntries(j.columns.map((c, i) => [c, row[i]])));
}

const gap = 'round(median((med_guess - ask) / ask * 100), 1)';
const [all] = await q(`WITH g AS (${homes}) SELECT count() AS homes, ${gap} AS gap, countIf(med_guess > ask) AS over FROM g`);
const split = await q(`WITH g AS (${homes}) SELECT if(ask < 500000, 'Under €500k', '€500k and up') AS group, count() AS homes, ${gap} AS gap, countIf(med_guess > ask) AS over, countIf(med_guess < ask) AS under FROM g GROUP BY group ORDER BY group DESC`);
const bands = await q(`WITH g AS (${homes}) SELECT multiIf(ask < 350000, '€200k–350k', ask < 500000, '€350k–500k', ask < 700000, '€500k–700k', '€700k+') AS band, count() AS homes, ${gap} AS gap FROM g GROUP BY band ORDER BY band`);
const counties = await q(`WITH g AS (${homes}) SELECT if(area ILIKE '%Dublin%', 'Dublin', trim(replaceRegexpOne(area, '^.*Co\\\\. ?', ''))) AS county, count() AS homes, ${gap} AS gap FROM g GROUP BY county ORDER BY homes DESC`);

const ok = g => (g.homes >= MIN_HOMES ? 'publish' : `Pro only (${g.homes} homes, needs ${MIN_HOMES})`);
console.log(`\nAsk Index, Ireland, ${from} to ${to} (end date not included)\n`);
console.log(`All homes: ${all.homes} homes, gap ${all.gap > 0 ? '+' : ''}${all.gap}%, guessed over on ${all.over}`);
console.log('\nPublic split:');
split.forEach(g => console.log(`  ${g.group}: ${g.gap > 0 ? '+' : ''}${g.gap}% · ${g.homes} homes · over ${g.over}, under ${g.under} · ${ok(g)}`));
console.log('\nPrice bands:');
bands.forEach(g => console.log(`  ${g.band}: ${g.gap > 0 ? '+' : ''}${g.gap}% · ${ok(g)}`));
console.log('\nCounties:');
counties.forEach(g => console.log(`  ${g.county}: ${g.gap > 0 ? '+' : ''}${g.gap}% · ${ok(g)}`));
// Rental Edition: Irish rentals, 30 guesses per home while the edition grows, split at €2,000 a month.
const rentals = `
  SELECT properties.house_id AS h, any(toFloat(properties.ask)) AS ask, median(toFloat(properties.guess)) AS med_guess, count() AS n
  FROM events
  WHERE event = 'round_locked'
    AND timestamp >= toDateTime('${from}') AND timestamp < toDateTime('${to}')
    AND properties.guess IS NOT NULL AND properties.ask IS NOT NULL
    AND properties.timed_out = false AND properties.country = 'rent'
  GROUP BY h
  HAVING n >= 30`;
const rent = await q(`WITH g AS (${rentals}) SELECT if(ask < 2000, 'Under €2,000', '€2,000 and up') AS group, count() AS homes, ${gap} AS gap, countIf(med_guess > ask) AS over, countIf(med_guess < ask) AS under FROM g GROUP BY group ORDER BY group DESC`);
console.log('\nRents (30+ guesses per rental):');
rent.forEach(g => console.log(`  ${g.group}: ${g.gap > 0 ? '+' : ''}${g.gap}% · ${g.homes} rentals · over ${g.over}, under ${g.under} · ${ok(g)}`));
console.log('\nHomes that pass the 30-home rule can go on the public page. The rest belong in Pro, marked as early signals.');
