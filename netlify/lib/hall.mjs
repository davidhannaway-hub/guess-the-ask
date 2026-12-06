// The Hall of Fame: top groups and top players, today and this week, from the leagues whose creator opted in.
// Pure functions, no storage.

// Individuals: {nick, today, wtot, days} for players who put just themselves on.
export const cleanSolo = list => list.filter(s => s.nick && !RUDE.test(s.nick));

// Leagues to keep out of the Hall of Fame (rude names, obvious fakes). Add the league code here.
const BLOCKED_CODES = [];
const RUDE = /(fuck|cunt|nigg|fagg|wank|bollock|shite?\b|rape|paedo|pedo|nazi|hitler)/i;
export const blocked = (code, name) => BLOCKED_CODES.includes(code) || RUDE.test(name);

// Individuals only for now: groups stay out of the Hall of Fame until it's time to launch them.
const INDIVIDUALS_ONLY = true;
const TOP = 5;          // rows per board. Raise to 10 (and add a show-more button) once the board has enough groups
const avg = a => a.length ? Math.round(a.reduce((x, y) => x + y, 0) / a.length) : null;

// list: [{code, name, members:[{nick, today, week, days}]}]  (week = sum of that player's scores, days = days played)
export function buildGroups(list) {
  return list.map(g => {
    const t = g.members.filter(m => m.today != null), w = g.members.filter(m => m.days > 0);
    const people = g.members.filter(m => (m.today != null || m.days > 0) && !RUDE.test(m.nick))
      .map(m => ({ nick: m.nick, today: m.today, wtot: m.days ? m.week : null, days: m.days }))
      .sort((a, b) => Math.max(b.today ?? 0, b.wtot ?? 0) - Math.max(a.today ?? 0, a.wtot ?? 0)).slice(0, 25);
    return {
      code: g.code, name: g.name,
      // a group is ranked by its best score: today's best, or the best running weekly total among its players
      today: { top: t.length ? Math.max(...t.map(m => m.today)) : null },
      week: { top: w.length ? Math.max(...w.map(m => m.week)) : null },
      people,
    };
  });
}

function board(groups, span, solos) {
  if (INDIVIDUALS_ONLY) groups = [];
  const ranked = groups.filter(g => g[span].top != null && g[span].top >= 0)
    .sort((a, b) => b[span].top - a[span].top || a.name.localeCompare(b.name));
  const rows = [];
  for (const g of groups) for (const p of g.people) {
    const v = span === 'today' ? p.today : p.wtot;
    if (v != null) rows.push({ nick: p.nick, group: g.name, score: v });
  }
  // players who put just themselves on (no group); skip one already listed with their group at the same score
  for (const s of solos) {
    const v = span === 'today' ? s.today : s.wtot;
    if (v != null && !rows.some(r => r.nick === s.nick && r.score === v)) rows.push({ nick: s.nick, group: null, score: v });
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
export function hallFor(groups, mine, solos = []) {
  const t = board(groups, 'today', solos), w = board(groups, 'week', solos);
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
