// Private leagues. No accounts: a player is the random id the game already keeps in localStorage.
// Store "leagues":
//   l/<CODE>          {name, by, at}         one per league
//   m/<CODE>/<id>     '1'                    one per member, so joins never race
//   p/<id>            {nick, s:{ie:{date:score}}, t:{ie:{...}}}  a player's name, recent scores and running totals
//   f/<CODE>          '1'                    leagues whose creator put them in the public Hall of Fame
//   hc/<country>      {at, date, groups}     short cache of the Hall of Fame
//   hf/<id>           {name, at}             a player who put just themselves on the Hall of Fame
//   hs/<country>      {at, date, solos}      short cache of those players' numbers
// Scores land in p/<id> from /api/scores, or here from the player's own report of today's
// game, which is only accepted if the matching score blob exists in the "scores" store.
import { getStore } from '@netlify/blobs';
import { recordPlayerScore, playerStats, today, COUNTRIES } from '../lib/players.mjs';
import { buildGroups, hallFor, blocked, cleanSolo } from '../lib/hall.mjs';

const MAX_MEMBERS = 500, MAX_LEAGUES = 10, NAME_LEN = 32, HALL_TTL = 60e3;
const ABC = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
const okId = id => /^[a-z0-9-]{8,64}$/i.test(String(id || ''));
const okCode = c => new RegExp(`^[${ABC}]{6}$`).test(String(c || ''));
const okCountry = c => COUNTRIES.includes(c);
const clean = (s, n) => String(s || '').replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, n);

// Monday-to-Sunday week containing `date` (YYYY-MM-DD), as date strings.
export function weekDates(date) {
  const d = new Date(date + 'T12:00:00Z'), back = (d.getUTCDay() + 6) % 7;
  return [...Array(7)].map((_, i) => new Date(d.getTime() - (back - i) * 864e5).toISOString().slice(0, 10)).filter(x => x <= date);
}

async function members(store, code) {
  const { blobs } = await store.list({ prefix: `m/${code}/` });
  return blobs.map(b => b.key.split('/')[2]);
}
const player = async (store, id) => (await store.get(`p/${id}`, { type: 'json' })) || { nick: '', s: {} };

async function setNick(store, id, nick) {
  const p = await player(store, id);
  if (p.nick !== nick) { p.nick = nick; await store.setJSON(`p/${id}`, p); }
}

// Reads in batches, so a 500-member league doesn't open 500 requests at once.
async function inBatches(list, fn, size = 40) {
  const out = [];
  for (let i = 0; i < list.length; i += size) out.push(...await Promise.all(list.slice(i, i + size).map(fn)));
  return out;
}

async function roster(store, code, country, date, week, me) {
  return inBatches(await members(store, code), async id => {
    const p = await player(store, id), s = (p.s && p.s[country]) || {};
    const wk = week.filter(d => s[d] != null);
    return { nick: p.nick || 'Someone', me: id === me, today: s[date] ?? null, week: wk.reduce((a, d) => a + s[d], 0), days: wk.length, all: playerStats(p, country, date) };
  });
}

// Every opted-in league with its members' numbers for one country. Cached briefly: it reads them all.
async function groups(store, country, fresh) {
  const date = today(country), key = `hc/${country}`;
  if (!fresh) {
    const c = await store.get(key, { type: 'json' });
    if (c && c.date === date && Date.now() - c.at < HALL_TTL) return c.groups;
  }
  const week = weekDates(date), { blobs } = await store.list({ prefix: 'f/' });
  const list = (await inBatches(blobs.map(b => b.key.slice(2)), async code => {
    const meta = await store.get(`l/${code}`, { type: 'json' });
    if (!meta || !meta.fame || blocked(code, meta.name)) return null;
    return { code, name: meta.name, members: await roster(store, code, country, date, week, null) };
  }, 5)).filter(Boolean);
  const out = buildGroups(list);
  await store.setJSON(key, { at: Date.now(), date, groups: out });
  return out;
}

// Players who put just themselves on the Hall of Fame, with their numbers for one country. Cached briefly.
async function solos(store, country, fresh) {
  const date = today(country), key = `hs/${country}`;
  if (!fresh) {
    const c = await store.get(key, { type: 'json' });
    if (c && c.date === date && Date.now() - c.at < HALL_TTL) return c.solos;
  }
  const week = weekDates(date), { blobs } = await store.list({ prefix: 'hf/' });
  const entry = async (id, name) => {
    const p = await player(store, id), s = (p.s && p.s[country]) || {}, wk = week.filter(d => s[d] != null);
    if (s[date] == null && !wk.length) return null;
    return { id, nick: name, today: s[date] ?? null, days: wk.length, wtot: wk.length ? wk.reduce((a, d) => a + s[d], 0) : null };
  };
  const own = (await inBatches(blobs.map(b => b.key.slice(3)), async id => {
    const f = await store.get(`hf/${id}`, { type: 'json' });
    return f && f.name ? entry(id, f.name) : null;
  })).filter(Boolean);
  // Whoever started a league and ticked the Hall of Fame before it went individuals-only was told their nickname
  // would be public, so they stay on as an individual under that nickname (unless they've put a name on themselves).
  const fame = await store.list({ prefix: 'f/' }), have = new Set(own.map(o => o.id));
  const legacy = (await inBatches(fame.blobs.map(b => b.key.slice(2)), async code => {
    const meta = await store.get(`l/${code}`, { type: 'json' });
    if (!meta || !meta.fame || !meta.by || blocked(code, meta.name) || have.has(meta.by)) return null;
    have.add(meta.by);
    const nick = clean((await player(store, meta.by)).nick, 16);
    return nick ? entry(meta.by, nick) : null;
  }, 5)).filter(Boolean);
  const out = cleanSolo([...own, ...legacy].map(({ id, ...rest }) => rest));
  await store.setJSON(key, { at: Date.now(), date, solos: out });
  return out;
}

async function board(store, code, country, me) {
  const meta = await store.get(`l/${code}`, { type: 'json' });
  if (!meta) return null;
  const date = today(country), week = weekDates(date);
  const rows = await roster(store, code, country, date, week, me);
  return { code, name: meta.name, country, date, weekDays: week.length, owner: meta.by === me, fame: !!meta.fame, members: rows };
}

export default async (req) => {
  const store = getStore({ name: 'leagues', consistency: 'strong' });
  const url = new URL(req.url);

  // Invite preview: league name and size, nothing about members.
  if (req.method === 'GET') {
    // The public Hall of Fame: group names and numbers only, never league codes (a code lets you join).
    const hall = url.searchParams.get('hall');
    if (hall !== null) {
      if (!okCountry(hall)) return json({ error: 'bad country' }, 400);
      return json({ date: today(hall), ...hallFor(await groups(store, hall), [], await solos(store, hall)) });
    }
    const code = String(url.searchParams.get('code') || '').toUpperCase();
    if (!okCode(code)) return json({ error: 'bad code' }, 400);
    const meta = await store.get(`l/${code}`, { type: 'json' });
    if (!meta) return json({ error: 'not found' }, 404);
    const by = meta.by ? (await player(store, meta.by)).nick : '';
    return json({ code, name: meta.name, by, fame: !!meta.fame, size: (await members(store, code)).length });
  }
  if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405);

  let b; try { b = await req.json(); } catch { return json({ error: 'bad json' }, 400); }
  const id = String(b.id || '');
  if (!okId(id)) return json({ error: 'bad id' }, 400);

  if (b.action === 'create') {
    const name = clean(b.name, NAME_LEN), nick = clean(b.nick, 16);
    if (!name || !nick) return json({ error: 'name and nick needed' }, 400);
    let code = null;
    // A share link can carry the code before the league exists: take it if free (or already this player's).
    const want = String(b.code || '').toUpperCase();
    if (okCode(want)) {
      const ex = await store.get(`l/${want}`, { type: 'json' });
      if (!ex) code = want;
      else if (ex.by === id) return json({ code: want, name: ex.name });
    }
    for (let i = 0; i < 8 && !code; i++) {
      const c = [...crypto.getRandomValues(new Uint8Array(6))].map(x => ABC[x % ABC.length]).join('');
      if (!(await store.get(`l/${c}`))) code = c;   // 31^6 codes, so a clash is near impossible
    }
    if (!code) return json({ error: 'try again' }, 503);
    const fame = b.fame === true && !blocked(code, name);
    await store.setJSON(`l/${code}`, { name, by: id, at: new Date().toISOString(), ...(fame ? { fame: true } : {}) });
    await store.set(`m/${code}/${id}`, '1');
    if (fame) await store.set(`f/${code}`, '1');
    await setNick(store, id, nick);
    return json({ code, name, fame });
  }

  if (b.action === 'join') {
    const code = String(b.code || '').toUpperCase(), nick = clean(b.nick, 16);
    if (!okCode(code) || !nick) return json({ error: 'bad input' }, 400);
    const meta = await store.get(`l/${code}`, { type: 'json' });
    if (!meta) return json({ error: 'not found' }, 404);
    const ids = await members(store, code);
    if (!ids.includes(id) && ids.length >= MAX_MEMBERS) return json({ error: 'full' }, 409);
    await store.set(`m/${code}/${id}`, '1');
    await setNick(store, id, nick);
    return json({ code, name: meta.name });
  }

  if (b.action === 'leave') {
    const code = String(b.code || '').toUpperCase();
    if (!okCode(code)) return json({ error: 'bad code' }, 400);
    await store.delete(`m/${code}/${id}`);
    return json({ ok: true });
  }

  // Only the person who started a league can put it in (or take it out of) the Hall of Fame, and name it.
  if (b.action === 'fame') {
    const code = String(b.code || '').toUpperCase();
    if (!okCode(code)) return json({ error: 'bad code' }, 400);
    const meta = await store.get(`l/${code}`, { type: 'json' });
    if (!meta) return json({ error: 'not found' }, 404);
    if (meta.by !== id) return json({ error: 'not yours' }, 403);
    const on = b.on === true, name = clean(b.name, NAME_LEN) || meta.name;
    if (on && blocked(code, name)) return json({ error: 'name not allowed' }, 422);
    await store.setJSON(`l/${code}`, { ...meta, name, fame: on });
    if (on) await store.set(`f/${code}`, '1'); else await store.delete(`f/${code}`);
    for (const c of COUNTRIES) await store.delete(`hc/${c}`);
    return json({ code, name, fame: on });
  }

  // A player puts just themselves on the Hall of Fame (or takes themselves off). Public: a name and a best score.
  if (b.action === 'solo') {
    if (b.on !== true) { await store.delete(`hf/${id}`); for (const c of COUNTRIES) await store.delete(`hs/${c}`); return json({ on: false }); }
    const name = clean(b.name, 16);
    if (!name) return json({ error: 'name needed' }, 400);
    if (blocked('', name)) return json({ error: 'name not allowed' }, 422);
    await store.setJSON(`hf/${id}`, { name, at: new Date().toISOString() });
    for (const c of COUNTRIES) await store.delete(`hs/${c}`);
    return json({ on: true, name });
  }

  // The Hall of Fame as one player sees it: the public tables, plus where their own leagues stand.
  if (b.action === 'hall') {
    if (!okCountry(b.country)) return json({ error: 'bad country' }, 400);
    const codes = [...new Set((Array.isArray(b.codes) ? b.codes : []).map(c => String(c).toUpperCase()).filter(okCode))].slice(0, MAX_LEAGUES);
    const list = await groups(store, b.country);
    const mine = (await Promise.all(codes.map(async code => {
      const meta = await store.get(`l/${code}`, { type: 'json' });
      if (!meta || (await store.get(`m/${code}/${id}`)) == null) return null;
      return { code, name: meta.name, fame: !!meta.fame, owner: meta.by === id };
    }))).filter(Boolean);
    const me = await store.get(`hf/${id}`, { type: 'json' });
    return json({ date: today(b.country), ...hallFor(list, mine, await solos(store, b.country)), solo: me && me.name ? { on: true, name: me.name } : { on: false } });
  }

  if (b.action === 'view') {
    const country = b.country;
    if (!okCountry(country)) return json({ error: 'bad country' }, 400);
    const codes = [...new Set((Array.isArray(b.codes) ? b.codes : []).map(c => String(c).toUpperCase()).filter(okCode))].slice(0, MAX_LEAGUES);
    // Today's own score, for games finished before leagues existed or when the scores call failed.
    const score = Math.round(Number(b.score));
    if (b.score != null && score >= 0 && score <= 700) {
      const scores = getStore({ name: 'scores', consistency: 'strong' });
      const real = await scores.get(`${country}/${today(country)}/${String(score).padStart(3, '0')}-${id}`);
      if (real != null) await recordPlayerScore(store, id, country, today(country), score);
    }
    const leagues = (await Promise.all(codes.map(c => board(store, c, country, id)))).filter(Boolean);
    // Drop leagues this player is no longer in (left on another tab, or never joined).
    // Where each opted-in league sits in today's Hall of Fame.
    if (leagues.some(l => l.fame)) {
      const h = hallFor(await groups(store, country), leagues.filter(l => l.fame).map(l => ({ code: l.code, name: l.name, fame: true })));
      for (const l of leagues) { const m = h.mine.find(x => x.code === l.code); if (m && m.today) l.hall = m.today; }
    }
    return json({ leagues: leagues.filter(l => l.members.some(m => m.me)), gone: codes.filter(c => !leagues.some(l => l.code === c && l.members.some(m => m.me))) });
  }

  return json({ error: 'unknown action' }, 400);
};

export const config = { path: '/api/league' };
