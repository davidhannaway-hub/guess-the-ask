// A player's recent scores, kept so a league table is one read per member.
// Each country's day runs on its own clock: the US day starts at New York midnight.
// 'x' is Extraordinary, the luxury edition, on Irish time.
// 'ier' is the Rental Edition (Irish rentals): its own scores, leagues and reminders, on Irish time.
export const TZ = { ie: 'Europe/Dublin', x: 'Europe/Dublin', uk: 'Europe/London', us: 'America/New_York', ier: 'Europe/Dublin', ukr: 'Europe/London', usr: 'America/New_York', 'usc-nyc': 'America/New_York', 'usc-sf': 'America/Los_Angeles', 'usc-chicago': 'America/Chicago', 'usc-seattle': 'America/Los_Angeles', 'usc-boston': 'America/New_York' };
export const COUNTRIES = Object.keys(TZ);
export const today = (c = 'ie') => new Date().toLocaleDateString('en-CA', { timeZone: TZ[c] || 'Europe/London' });

const dayBefore = d => new Date(new Date(d + 'T12:00:00Z').getTime() - 864e5).toISOString().slice(0, 10);

// Running totals for one game: n days played, sum and best score, current and longest streak.
// Players from before totals existed are built from the recent scores still on file.
function totals(p, country) {
  const t = p.t && p.t[country];
  if (t) return { ...t };
  const s = (p.s && p.s[country]) || {}, out = { n: 0, sum: 0, best: 0, run: 0, longest: 0, last: null };
  for (const d of Object.keys(s).sort()) add(out, d, s[d]);
  return out;
}
function add(t, date, score) {
  t.n++; t.sum += score; t.best = Math.max(t.best, score);
  if (!t.last || date > t.last) { t.run = t.last === dayBefore(date) ? t.run + 1 : 1; t.last = date; }
  t.longest = Math.max(t.longest, t.run);
}

// What a league table shows about a player. A streak is alive if they played today or yesterday.
export function playerStats(p, country, date) {
  const t = totals(p, country);
  return { days: t.n, avg: t.n ? Math.round(t.sum / t.n) : null, best: t.n ? t.best : null, streak: t.last === date || t.last === dayBefore(date) ? t.run : 0 };
}

export async function recordPlayerScore(store, id, country, date, score) {
  const p = (await store.get(`p/${id}`, { type: 'json' })) || { nick: '', s: {} };
  p.s = p.s || {};
  const s = p.s[country] = p.s[country] || {};
  if (s[date] != null) return;   // first game of the day counts, same as the game itself
  const t = totals(p, country);
  add(t, date, score);
  p.t = p.t || {}; p.t[country] = t;
  s[date] = score;
  const cut = new Date(Date.now() - 15 * 864e5).toISOString().slice(0, 10);   // two weeks of daily scores is plenty
  for (const d of Object.keys(s)) if (d < cut) delete s[d];
  await store.setJSON(`p/${id}`, p);
}
