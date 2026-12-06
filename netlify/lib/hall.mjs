// The Hall of Fame: top groups and top players, today and this week, from the leagues whose creator opted in.
// Pure functions, no storage.

// Leagues to keep out of the Hall of Fame (rude names, obvious fakes). Add the league code here.
const BLOCKED_CODES = [];
const RUDE = /(fuck|cunt|nigg|fagg|wank|bollock|shite?\b|rape|paedo|pedo|nazi|hitler)/i;
export const blocked = (code, name) => BLOCKED_CODES.includes(code) || RUDE.test(name);

const GROUP_MIN = 3;    // a group needs this many players on the day (or week) before its average is ranked, so one lucky player can't top the groups
const PLAYER_DAYS = 2;  // a player needs this many days in the week before their weekly average is ranked
const TOP = 10;         // rows kept per board; the page shows the first five and opens up to ten
const avg = a => a.length ? Math.round(a.reduce((x, y) => x + y, 0) / a.length) : null;

// list: [{code, name, members:[{nick, today, week, days}]}]  (week = sum of that player's scores, days = days played)
export function buildGroups(list) {
  return list.map(g => {
    const t = g.members.filter(m => m.today != null), w = g.members.filter(m => m.days > 0);
    const people = g.members.filter(m => (m.today != null || m.days > 0) && !RUDE.test(m.nick))
      .map(m => ({ nick: m.nick, today: m.today, wavg: m.days ? Math.round(m.week / m.days) : null, days: m.days }))
      .sort((a, b) => Math.max(b.today ?? 0, b.wavg ?? 0) - Math.max(a.today ?? 0, a.wavg ?? 0)).slice(0, 25);
    return {
      code: g.code, name: g.name,
      today: { players: t.length, avg: avg(t.map(m => m.today)) },
      week: { players: w.length, avg: avg(w.map(m => Math.round(m.week / m.days))) },
      people,
    };
  });
}

function board(groups, span) {
  const ranked = groups.filter(g => g[span].players >= GROUP_MIN)
    .sort((a, b) => b[span].avg - a[span].avg || b[span].players - a[span].players || a.name.localeCompare(b.name));
  const rows = [];
  for (const g of groups) for (const p of g.people) {
    const v = span === 'today' ? p.today : (p.days >= PLAYER_DAYS ? p.wavg : null);
    if (v != null) rows.push({ nick: p.nick, group: g.name, score: v });
  }
  rows.sort((a, b) => b.score - a.score || a.nick.localeCompare(b.nick));
  return {
    ranked,
    out: {
      groups: ranked.slice(0, TOP).map(g => ({ name: g.name, avg: g[span].avg })),
      people: rows.slice(0, TOP),
    },
  };
}

// mine: the caller's own leagues [{code, name, fame, owner}]. Only they get ranks and gaps.
export function hallFor(groups, mine) {
  const t = board(groups, 'today'), w = board(groups, 'week');
  const place = (ranked, span, code) => {
    const i = ranked.findIndex(g => g.code === code);
    if (i < 0) return null;
    const up = i > 0 ? ranked[i - 1] : null;
    return { rank: i + 1, avg: ranked[i][span].avg, ahead: up ? { name: up.name, gap: up[span].avg - ranked[i][span].avg } : null };
  };
  const need = (code, span) => { const g = groups.find(x => x.code === code); return g ? Math.max(0, GROUP_MIN - g[span].players) : GROUP_MIN };
  return {
    today: t.out, week: w.out,
    mine: mine.map(m => ({ ...m,
      today: m.fame ? place(t.ranked, 'today', m.code) : null, week: m.fame ? place(w.ranked, 'week', m.code) : null,
      need: m.fame ? { today: need(m.code, 'today'), week: need(m.code, 'week') } : null })),
  };
}
