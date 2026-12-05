import { createHash } from "node:crypto";

export const COUNTIES =
  "Carlow,Cavan,Clare,Cork,Donegal,Dublin,Galway,Kerry,Kildare,Kilkenny,Laois,Leitrim,Limerick,Longford,Louth,Mayo,Meath,Monaghan,Offaly,Roscommon,Sligo,Tipperary,Waterford,Westmeath,Wexford,Wicklow".split(
    ",",
  );
export const normal = (value) =>
  String(value ?? "")
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
export const digest = (value) =>
  createHash("sha256")
    .update(typeof value === "string" ? value : JSON.stringify(value))
    .digest("hex");
export const excluded = (value) =>
  /\bd\s*n\s*g\b|sherry\s*fitz\s*gerald|sherryfitz|savills|lisney|\bdaft\b|my\s*home/.test(
    normal(value),
  );
export const today = () =>
  new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Dublin" });
export const nextDay = (date) =>
  new Date(Date.parse(date) + 86400000).toISOString().slice(0, 10);
export function sourceFailures(s, now = Date.now()) {
  const errors = [];
  if (
    !s ||
    excluded(
      [s?.name, s?.legalName, s?.website, ...(s?.affiliations || [])].join(" "),
    )
  )
    errors.push("excluded_source");
  if (
    !s?.active ||
    !s?.ownerApproved ||
    !s?.affiliationChecked ||
    s?.registerStatus !== "eligible"
  )
    errors.push("source_not_approved");
  const p = s?.permission;
  if (
    !p ||
    p.status !== "verified" ||
    !p.evidence ||
    !p.description ||
    !p.photographs ||
    !p.aiAnalysis ||
    !p.hotlink ||
    p.rehost !== true ||
    !(Date.parse(p.expiresAt) > now)
  )
    errors.push("reuse_permission_missing");
  try {
    if (!s?.website || !s?.allowedHosts?.includes(new URL(s.website).hostname))
      errors.push("source_host_missing");
  } catch {
    errors.push("source_host_missing");
  }
  return errors;
}
export function identities(p) {
  return [
    p.id && `id:${p.agencyId}:${p.id}`,
    p.url && `url:${p.url.split("?")[0].replace(/\/$/, "")}`,
    p.address && `address:${normal(p.address)}:${normal(p.county)}`,
    p.eircode && `eircode:${normal(p.eircode).replaceAll(" ", "")}`,
  ].filter(Boolean);
}
export function hamming(a, b) {
  if (!/^[a-f0-9]{16}$/i.test(a || "") || !/^[a-f0-9]{16}$/i.test(b || ""))
    return Infinity;
  let n = BigInt("0x" + a) ^ BigInt("0x" + b),
    c = 0;
  while (n) {
    c++;
    n &= n - 1n;
  }
  return c;
}
export function duplicate(p, history) {
  const keys = new Set(identities(p));
  return history.some(
    (h) =>
      identities(h).some((k) => keys.has(k)) ||
      (p.photos || []).some((a) =>
        (h.photoHashes || h.photos?.map((x) => x.hash) || []).some(
          (b) => hamming(a.hash, b) <= 5,
        ),
      ),
  );
}
export function similarJoke(a, b) {
  const x = normal(a),
    y = normal(b);
  if (x === y) return true;
  const tokens = (s) => s.split(" "),
    grams = (s) =>
      new Set(
        tokens(s)
          .slice(0, -2)
          .map((_, i) =>
            tokens(s)
              .slice(i, i + 3)
              .join(" "),
          ),
      );
  const A = grams(x),
    B = grams(y),
    intersection = [...A].filter((v) => B.has(v)).length;
  return (
    intersection / Math.max(1, Math.min(A.size, B.size)) >= 0.55 ||
    tokens(x).slice(-5).join(" ") === tokens(y).slice(-5).join(" ")
  );
}
const words = (s) =>
  String(s || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;
export function factualFailures(p, s, now = Date.now()) {
  const failures = sourceFailures(s, now);
  if (p.agencyId !== s?.id || !p.id || !p.url || excluded(p.url))
    failures.push("provenance");
  try {
    if (new URL(p.url).origin !== new URL(s.website).origin)
      failures.push("indirect_source");
  } catch {
    failures.push("invalid_url");
  }
  if (
    p.status !== "active" ||
    p.tenure !== "sale" ||
    p.category !== "residential"
  )
    failures.push("not_active_residential_sale");
  if (
    p.priceKind !== "asking" ||
    !Number.isSafeInteger(p.price) ||
    p.price <= 0 ||
    p.currency !== "EUR" ||
    p.priceVerified !== true
  )
    failures.push("unverified_price");
  if (
    !p.address ||
    !p.locality ||
    !COUNTIES.includes(p.county) ||
    p.locationVerified !== true
  )
    failures.push("unverified_location");
  if (
    ![
      "apartment",
      "house",
      "cottage",
      "bungalow",
      "duplex",
      "studio",
      "derelict house",
      "other residential",
    ].includes(p.type)
  )
    failures.push("unsupported_type");
  if (!p.description || !p.originalImages?.length)
    failures.push("missing_original_content");
  const age = now - Date.parse(p.verifiedAt);
  if (!Number.isFinite(age) || age < 0 || age > 86400000)
    failures.push("stale_verification");
  return [...new Set(failures)];
}
export function validate(p, s, history = [], now = Date.now()) {
  const failures = factualFailures(p, s, now),
    photos = p.photos || [],
    a = p.assessment;
  if (photos.length !== 3 || new Set(photos.map((x) => x.url)).size !== 3)
    failures.push("three_distinct_photos_required");
  const exteriorOptional = [
    "apartment",
    "studio",
    "other residential",
  ].includes(p.type);
  if (
    !photos.some((x) => x.role === "interior") ||
    !photos.some((x) => x.role === "feature") ||
    (!exteriorOptional && photos[0]?.role !== "exterior")
  )
    failures.push("photo_roles_inadequate");
  for (const [i, x] of photos.entries()) {
    if (
      !p.originalImages?.includes(x.url) ||
      !x.hash ||
      Math.max(x.width || 0, x.height || 0) < 800 ||
      !["image/jpeg", "image/png", "image/webp"].includes(x.contentType) ||
      x.suitable !== true ||
      !["exterior", "interior", "feature"].includes(x.role) ||
      now - Date.parse(x.verifiedAt) < 0 ||
      now - Date.parse(x.verifiedAt) > 86400000 ||
      !Number.isFinite(Date.parse(x.verifiedAt))
    )
      failures.push("invalid_photo");
    if (photos.slice(0, i).some((y) => hamming(x.hash, y.hash) <= 5))
      failures.push("duplicate_photo");
  }
  if (
    !a ||
    a.safe !== true ||
    a.noPriceSpoilers !== true ||
    a.grounded !== true ||
    a.original !== true ||
    a.photoVarietyApproved !== true
  )
    failures.push("assessment_failed");
  if (
    !p.excerpt ||
    !p.description.includes(p.excerpt) ||
    words(p.excerpt) < 5 ||
    words(p.excerpt) > 25
  )
    failures.push("inauthentic_excerpt");
  if (words(p.translation) < 8 || words(p.translation) > 25)
    failures.push("translation_length");
  const text = `${p.excerpt || ""} ${p.translation || ""}`;
  if (
    /[€£$]|\b(?:EUR|asking price|million|thousand|\d[\d,.]*\s*k)\b/i.test(
      text,
    ) ||
    text.replace(/[, .]/g, "").includes(String(p.price))
  )
    failures.push("price_spoiler");
  if (
    /\b(?:damp|mould|mold|structural|dishonest|scam|criminal|fraud|shit|fuck)\b/i.test(
      p.translation || "",
    )
  )
    failures.push("unsafe_translation");
  if (
    history.some(
      (h) => h.translation && similarJoke(h.translation, p.translation),
    )
  )
    failures.push("repeated_translation");
  if (duplicate(p, history)) failures.push("previously_used_property");
  const weights = {
    photoQuality: 0.3,
    photoVariety: 0.2,
    relevance: 0.2,
    humour: 0.2,
    gameplay: 0.1,
  };
  let score = 0;
  for (const [k, w] of Object.entries(weights)) {
    const n = a?.[k];
    if (!Number.isFinite(n) || n < 0 || n > 100)
      failures.push("invalid_quality_score");
    else score += n * w;
  }
  if (score < 85) failures.push("quality_below_85");
  return {
    ok: !failures.length,
    score: Math.round(score * 100) / 100,
    failures: [...new Set(failures)],
  };
}
export function selectGame(pool, history, date, random = Math.random) {
  const recent = history.filter(
    (h) =>
      h.published !== false &&
      h.publishedDate < date &&
      h.publishedDate >=
        new Date(Date.parse(date) - 6 * 86400000).toISOString().slice(0, 10),
  );
  const count = (rows, key, value) =>
    rows.filter((p) => p[key] === value).length;
  const chosen = [];
  let candidates = [...pool];
  while (chosen.length < 7) {
    const options = candidates.filter(
      (p) =>
        !chosen.some((q) => q.agencyId === p.agencyId) &&
        count(recent, "agencyId", p.agencyId) < 3 &&
        count(chosen, "county", p.county) < (p.county === "Dublin" ? 1 : 2),
    );
    if (!options.length)
      throw new Error(
        "DIVERSITY_SHORTAGE: seven eligible distinct agencies unavailable",
      );
    const band = (p) =>
      p.price < 250000 ? "low" : p.price < 600000 ? "mid" : "high";
    const weights = options.map(
      (p) =>
        1 /
        ((1 + count(history, "agencyId", p.agencyId)) *
          (1 + count(chosen, "type", p.type)) *
          (1 + count(chosen, "settlement", p.settlement)) *
          (1 + chosen.filter((x) => band(x) === band(p)).length)),
    );
    let roll = random() * weights.reduce((a, b) => a + b, 0),
      index = weights.length - 1;
    for (let i = 0; i < weights.length; i++) {
      roll -= weights[i];
      if (roll < 0) {
        index = i;
        break;
      }
    }
    const p = options[index];
    chosen.push(p);
    candidates = candidates.filter((q) => q !== p);
  }
  for (let i = chosen.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [chosen[i], chosen[j]] = [chosen[j], chosen[i]];
  }
  return chosen;
}
export function gamePayload(properties, date, launch = "2026-11-09") {
  return {
    country: "ie",
    date,
    day: Math.floor((Date.parse(date) - Date.parse(launch)) / 86400000) + 1,
    v: 3,
    houses: properties.map((p) => ({
      id: `${p.agencyId}:${p.id}`,
      img: p.photos[0].url,
      imgs: p.photos.map((x) => x.url),
      title: `${p.beds != null ? p.beds + " bed " : ""}${p.type}`,
      area: `${p.locality}, Co. ${p.county}`,
      facts: [
        p.sqm && `${p.sqm} m²`,
        p.beds != null && `${p.beds} bed`,
        p.baths != null && `${p.baths} bath`,
      ].filter(Boolean),
      ber: p.ber || "",
      el: "BER",
      ask: p.price,
      mat: "cream",
      door: "#1F2A2E",
      blurb: p.excerpt,
      tr: p.translation,
      src: p.agencyName,
      url: p.url,
    })),
  };
}
