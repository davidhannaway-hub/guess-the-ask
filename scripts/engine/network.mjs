import https from "node:https";
import dns from "node:dns/promises";
import net from "node:net";
import { excluded } from "./policy.mjs";

const lastRequest = new Map(),
  robotsCache = new Map();
export function publicIP(ip) {
  if (net.isIP(ip) !== 4) return false; // Conservative: pin public IPv4 only, no IPv6/mapped-address surprises.
  const [a, b] = ip.split(".").map(Number);
  return !(
    a === 0 ||
    a === 10 ||
    a === 127 ||
    a >= 224 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && [0, 168].includes(b)) ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 198 && [18, 19, 51].includes(b)) ||
    (a === 203 && b === 0)
  );
}
export function allowedURL(raw, hosts) {
  const u = new URL(raw);
  if (
    u.protocol !== "https:" ||
    (u.port && u.port !== "443") ||
    u.username ||
    u.password ||
    !hosts.includes(u.hostname) ||
    excluded(u.hostname) ||
    net.isIP(u.hostname)
  )
    throw new Error("URL_NOT_AUTHORISED");
  return u;
}
async function rawGet(raw, hosts, maxBytes = 5_000_000) {
  const u = allowedURL(raw, hosts),
    addresses = await dns.lookup(u.hostname, { all: true, family: 4 });
  if (!addresses.length || addresses.some((x) => !publicIP(x.address)))
    throw new Error("UNSAFE_DNS");
  const wait = Math.max(
    0,
    1000 - (Date.now() - (lastRequest.get(u.hostname) || 0)),
  );
  if (wait) await new Promise((r) => setTimeout(r, wait));
  lastRequest.set(u.hostname, Date.now());
  return new Promise((resolve, reject) => {
    const req = https.get(
      u,
      {
        headers: { "user-agent": "GuessTheAsk/1.0 (+https://guesstheask.com)" },
        lookup: (_host, options, cb) =>
          options.all
            ? cb(null, [addresses[0]])
            : cb(null, addresses[0].address, 4),
      },
      (res) => {
        // Redirects require explicit source onboarding; never follow to aggregators or private endpoints.
        if (res.statusCode >= 300 && res.statusCode < 400) {
          res.resume();
          reject(new Error("REDIRECT_REQUIRES_REVIEW"));
          return;
        }
        const chunks = [];
        let size = 0;
        res.on("data", (chunk) => {
          size += chunk.length;
          if (size > maxBytes) {
            res.destroy(new Error("RESPONSE_TOO_LARGE"));
            return;
          }
          chunks.push(chunk);
        });
        res.on("error", reject);
        res.on("end", () =>
          resolve({
            status: res.statusCode,
            headers: res.headers,
            bytes: Buffer.concat(chunks),
          }),
        );
      },
    );
    req.setTimeout(20000, () => req.destroy(new Error("SOURCE_TIMEOUT")));
    req.on("error", reject);
  });
}
export function robotsAllowed(text, pathname) {
  let agents = [],
    groupRules = [];
  const groups = [];
  const flush = () => {
    if (agents.length) groups.push({ agents, rules: groupRules });
    agents = [];
    groupRules = [];
  };
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.split("#")[0].trim(),
      m = line.match(/^([^:]+):\s*(.*)$/);
    if (!m) continue;
    const field = m[1].toLowerCase(),
      value = m[2].trim();
    if (field === "user-agent") {
      if (groupRules.length) flush();
      agents.push(value.toLowerCase());
    } else if (["allow", "disallow"].includes(field))
      groupRules.push({ field, value });
  }
  flush();
  const specific = groups.filter((g) =>
      g.agents.some((a) => a.includes("guesstheask")),
    ),
    applicable = specific.length
      ? specific
      : groups.filter((g) => g.agents.includes("*")),
    rules = [];
  for (const g of applicable)
    for (const { field, value } of g.rules) {
      if (!value) continue;
      const pattern = value
        .split("*")
        .map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
        .join(".*")
        .replace(/\\\$$/, "$");
      if (new RegExp("^" + pattern).test(pathname))
        rules.push({ allow: field === "allow", length: value.length });
    }
  rules.sort(
    (a, b) => b.length - a.length || Number(b.allow) - Number(a.allow),
  );
  return !rules.length || rules[0].allow;
}
export async function getSource(raw, hosts, { image = false } = {}) {
  const u = allowedURL(raw, hosts);
  if (!robotsCache.has(u.origin)) {
    const r = await rawGet(u.origin + "/robots.txt", hosts, 250000);
    if (r.status !== 200 && r.status !== 404)
      throw new Error("ROBOTS_UNAVAILABLE");
    robotsCache.set(u.origin, r.status === 404 ? "" : r.bytes.toString("utf8"));
  }
  if (
    !robotsAllowed(robotsCache.get(u.origin), u.pathname + u.search) ||
    !robotsAllowed(
      robotsCache.get(u.origin),
      decodeURIComponent(u.pathname) + u.search,
    )
  )
    throw new Error("ROBOTS_DISALLOWED");
  const r = await rawGet(raw, hosts, image ? 12_000_000 : 3_000_000);
  if (r.status !== 200) throw new Error(`SOURCE_HTTP_${r.status}`);
  return r;
}
