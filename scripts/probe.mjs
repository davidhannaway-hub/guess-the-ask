const u = 'https://www.luxuryestate.com/p107821205-detached-house-for-sale-montagnola';
const r = await fetch(u, { headers: { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36', accept: 'text/html' } });
const h = await r.text();
console.log('PROBE status', r.status, 'len', h.length);
const all = [...new Set(h.match(/https?:\/\/[^"'\s)\\]*le-cdn[^"'\s)\\]*/g) || [])];
console.log('PROBE cdn urls', all.length); all.slice(0, 12).forEach(x => console.log('PROBE', x));
console.log('PROBE ldjson', (h.match(/application\/ld\+json/g) || []).length, 'nextdata', /__NEXT_DATA__/.test(h));
const i = h.indexOf('107821205'); console.log('PROBE ctx', h.slice(Math.max(0, i - 200), i + 300).replace(/\s+/g, ' '));
