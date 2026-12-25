export function blockedListing(h, patterns) {
  const values = [h?.agent, h?.src].filter(x => typeof x === 'string');
  if (typeof h?.url === 'string') {
    // Third-party values are data, never requests. Ignore arbitrary query/fragment text.
    try {
      const u = new URL(h.url);
      const path = u.pathname.split('/').map(x => {
        try { return decodeURIComponent(x); } catch { return x; }
      }).join('/');
      values.push(u.hostname, path);
    } catch { values.push(h.url.split(/[?#]/, 1)[0]); }
  }
  return values.some(value => patterns.some(rx => rx.test(value)));
}
