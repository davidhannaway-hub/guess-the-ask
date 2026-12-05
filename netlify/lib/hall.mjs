// The Hall of Fame: ranks the leagues whose creator opted in. Pure functions, no storage.

// Leagues to keep out of the Hall of Fame (rude names, obvious fakes). Add the league code here.
const BLOCKED_CODES = [];
const RUDE = /(fuck|cunt|nigg|fagg|wank|bollock|shite?\b|rape|paedo|pedo|nazi|hitler)/i;
export const blocked = (code, name) => BLOCKED_CODES.includes(code) || RUDE.test(name);

const SHARP_MIN = 10;   // players needed before a group's average can top "sharpest group"
const avg = a => a.length ? Math.round(a.reduce((x, y) => x + y, 0) / a.length) : null;

// list: [{code, name, members:[{nick, today, week, days, all:{streak}}]}]
export function buildGroups(list) {
  return list.map(g => {
    const t = g.members.filter(m => m.today != null), w = g.members.filter(m => m.days > 0);
    const top = (rows, score) => rows.reduce((best, m) => (!best || score(m) > best.score ? { nick: m.nick, score: score(m) } : best), null);
    const run = g.members.reduce((best, m) => (m.all.streak > (best?.n || 0) ? { nick: m.nick, n: m.all.streak } : best), null);
    return {
      code: g.code, name: g.name,
      today: { players: t.length, avg: avg(t.map(m => m.today)), top: top(t, m => m.today) },
      week: { players: w.length, avg: avg(w.map(m => Math.round(m.week / m.days))), top: top(w, m => Math.round(m.week / m.days)) },
      streak: run,
    };
  });
}

function table(groups, span) {
  const ranked = groups.filter(g => g[span].players > 0)
    .sort((a, b) => b[span].players - a[span].players || b[span].avg - a[span].avg || a.name.localeCompare(b.name));
  const sharp = ranked.filter(g => g[span].players >= SHARP_MIN).sort((a, b) => b[span].avg - a[span].avg)[0];
  const best = ranked.reduce((x, g) => (g[span].top && (!x || g[span].top.score > x.score) ? { ...g[span].top, group: g.name } : x), null);
  return {
    ranked,
    out: {
      groups: ranked.slice(0, 10).map(g => ({ name: g.name, players: g[span].players, avg: g[span].avg })),
      total: ranked.length,
      sharp: sharp ? { name: sharp.name, avg: sharp[span].avg, players: sharp[span].players } : null,
      sharpMin: SHARP_MIN,
      top: best,
    },
  };
}

// mine: the caller's own leagues [{code, name, fame, owner}]. Only they get ranks and gaps.
export function hallFor(groups, mine) {
  const t = table(groups, 'today'), w = table(groups, 'week');
  const place = (ranked, span, code) => {
    const i = ranked.findIndex(g => g.code === code);
    if (i < 0) return null;
    const up = i > 0 ? ranked[i - 1] : null;
    return { rank: i + 1, players: ranked[i][span].players, ahead: up ? { name: up.name, need: up[span].players - ranked[i][span].players + 1 } : null };
  };
  const streak = groups.reduce((x, g) => (g.streak && (!x || g.streak.n > x.n) ? { ...g.streak, group: g.name } : x), null);
  return {
    today: t.out, week: w.out, streak,
    mine: mine.map(m => ({ ...m, today: m.fame ? place(t.ranked, 'today', m.code) : null, week: m.fame ? place(w.ranked, 'week', m.code) : null })),
  };
}
