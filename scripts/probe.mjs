const u = 'https://www.luxuryestate.com/p107821205-detached-house-for-sale-montagnola';
const r = await fetch(u, { headers: { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36', accept: 'text/html' } });
const h = await r.text();
const m = [...new Set(h.match(/Property-[0-9a-f]{32}-107821205/g) || [])];
console.log('PROBE hashes', m.length); m.forEach(x => console.log('PROBE', x));
const i = h.indexOf(m[1] || 'zzz'); console.log('PROBE ctx', i < 0 ? 'none' : h.slice(Math.max(0, i - 250), i + 120).replace(/\s+/g, ' '));
