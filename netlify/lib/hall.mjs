// The Hall of Fame: top groups and top players, today and this week, from the leagues whose creator opted in.
// Pure functions, no storage.

// Leagues to keep out of the Hall of Fame (rude names, obvious fakes). Add the league code here.
const BLOCKED_CODES = [];
const RUDE = /(fuck|cunt|nigg|fagg|wank|bollock|shite?\b|rape|paedo|pedo|nazi|hitler)/i;
export const blocked = (code, name) => BLOCKED_CODES.includes(code) || RUDE.test(name);

const PLAYER_DAYS = 2;  // a player needs this many days in the week before their weekly average is ranked
const TOP = 5;          // rows per board. Raise to 10 (and add a show-more button) once the board has enough groups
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
      // a group is ranked by its best score: today's best, or the best weekly average among players with enough days
      today: { top: t.length ? Math.max(...t.map(m => m.today)) : null },
      week: { top: Math.max(-1, ...w.filter(m => m.days >= PLAYER_DAYS).map(m => Math.round(m.week / m.days))) },
      people,
    };
  });
}

function board(groups, span) {
  const ranked = groups.filter(g => g[span].top != null && g[span].top >= 0)
    .sort((a, b) => b[span].top - a[span].top || a.name.localeCompare(b.name));
  const rows = [];
  for (const g of groups) for (const p of g.people) {
    const v = span === 'today' ? p.today : (p.days >= PLAYER_DAYS ? p.wavg : null);
    if (v != null) rows.push({ nick: p.nick, group: g.name, score: v });
  }
  rows.sort((a, b) => b.score - a.score || a.nick.localeCompare(b.nick));
  return {
    ranked,
    out: {
      groups: ranked.slice(0, TOP).map(g => ({ name: g.name, score: g[span].top })),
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
    return { rank: i + 1, score: ranked[i][span].top, ahead: up ? { name: up.name, gap: up[span].top - ranked[i][span].top } : null };
  };
  return {
    today: t.out, week: w.out,
    mine: mine.map(m => ({ ...m,
      today: m.fame ? place(t.ranked, 'today', m.code) : null, week: m.fame ? place(w.ranked, 'week', m.code) : null })),
  };
}
