// A player's recent scores, kept so a league table is one read per member.
// Each country's day runs on its own clock: the US day starts at New York midnight.
// 'x' is Extraordinary, the luxury edition, on Irish time.
// 'ier' is the Rental Edition (Irish rentals): its own scores, leagues and reminders, on Irish time.
export const TZ = { ie: 'Europe/Dublin', x: 'Europe/Dublin', uk: 'Europe/London', us: 'America/New_York', ier: 'Europe/Dublin', ukr: 'Europe/London', usr: 'America/New_York', 'usc-nyc': 'America/New_York', 'usc-sf': 'America/Los_Angeles', 'usc-chicago': 'America/Chicago', 'usc-seattle': 'America/Los_Angeles', 'usc-boston': 'America/New_York' };
export const COUNTRIES = Object.keys(TZ);
export const today = (c = 'ie') => new Date().toLocaleDateString('en-CA', { timeZone: TZ[c] || 'Europe/London' });

export async function recordPlayerScore(store, id, country, date, score) {
  const p = (await store.get(`p/${id}`, { type: 'json' })) || { nick: '', s: {} };
  p.s = p.s || {};
  const s = p.s[country] = p.s[country] || {};
  if (s[date] != null) return;   // first game of the day counts, same as the game itself
  s[date] = score;
  const cut = new Date(Date.now() - 15 * 864e5).toISOString().slice(0, 10);   // two weeks is plenty
  for (const d of Object.keys(s)) if (d < cut) delete s[d];
  await store.setJSON(`p/${id}`, p);
}
