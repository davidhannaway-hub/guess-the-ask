import { getSource } from "./network.mjs";
import { sourceFailures } from "./policy.mjs";
import { NUGENT_INDEX, nugentIndex, nugentListing } from "./nugent.mjs";

const plain = (s) =>
  String(s || "")
    .replace(/<[^>]*>/g, " ")
    .replaceAll("&amp;", "&")
    .replaceAll("&nbsp;", " ")
    .replaceAll("&quot;", '"')
    .replace(/\s+/g, " ")
    .trim();
export function extractJSONLD(html, url, source) {
  const visible = plain(
    html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ""),
  );
  if (
    /sale\s+agreed|\bsold\b|withdrawn|price on application|\bPOA\b|auction|guide price|offers (?:over|in excess)|asking price\s*(?:from|range)/i.test(
      visible,
    )
  )
    throw new Error("AMBIGUOUS_OR_INACTIVE_PAGE");
  if (!/\bfor sale\b/i.test(visible))
    throw new Error("SALE_STATUS_NOT_EXPLICIT");
  const nodes = [];
  const walk = (o) => {
    if (Array.isArray(o)) return o.forEach(walk);
    if (!o || typeof o !== "object") return;
    nodes.push(o);
    if (o["@graph"]) walk(o["@graph"]);
    if (o.mainEntity) walk(o.mainEntity);
  };
  for (const match of html.matchAll(
    /<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi,
  )) {
    try {
      walk(JSON.parse(match[1]));
    } catch {}
  }
  const matches = nodes.filter((n) => n.address && n.offers && n.description);
  if (matches.length !== 1) throw new Error("JSONLD_PROPERTY_AMBIGUOUS");
  const n = matches[0],
    offer = n.offers;
  if (
    Array.isArray(offer) ||
    !/\/(?:InStock|OnlineOnly)$/.test(offer.availability || "") ||
    offer.priceCurrency !== "EUR"
  )
    throw new Error("JSONLD_OFFER_NOT_ACTIVE");
  const types = {
    House: "house",
    SingleFamilyResidence: "house",
    Apartment: "apartment",
    Residence: "other residential",
  };
  const type = []
    .concat(n["@type"])
    .map((t) => types[t])
    .find(Boolean);
  if (!type) throw new Error("JSONLD_RESIDENTIAL_TYPE_REQUIRED");
  if (!/^(?:\d+)(?:\.00)?$/.test(String(offer.price)))
    throw new Error("JSONLD_PRICE_AMBIGUOUS");
  const price = Number(offer.price),
    address = n.address,
    county = plain(address.addressRegion).replace(/^(?:County|Co\.?)\s+/i, "");
  // Require the numeric price in rendered page text as well as structured metadata.
  if (!visible.replace(/[,\s]/g, "").includes(String(price)))
    throw new Error("PAGE_PRICE_MISMATCH");
  return {
    id: String(n.identifier?.value || n.identifier || n["@id"] || url),
    url,
    address: plain(address.streetAddress),
    locality: plain(address.addressLocality),
    county,
    eircode: address.postalCode || null,
    price,
    currency: "EUR",
    priceKind: "asking",
    status: "active",
    tenure: "sale",
    category: "residential",
    type,
    beds: Number.isInteger(n.numberOfBedrooms) ? n.numberOfBedrooms : null,
    baths: Number.isInteger(n.numberOfBathroomsTotal)
      ? n.numberOfBathroomsTotal
      : null,
    sqm:
      n.floorSize?.unitCode === "MTK"
        ? Number(n.floorSize.value) || null
        : null,
    ber: null,
    description: plain(n.description),
    originalImages: []
      .concat(n.image || [])
      .map((x) => (typeof x === "string" ? x : x.contentUrl || x.url))
      .filter(Boolean),
    settlement: null,
    agencyId: source.id,
    agencyName: source.name,
    verifiedAt: new Date().toISOString(),
    priceVerified: true,
    locationVerified:
      !!address.streetAddress && !!address.addressLocality && !!county,
  };
}
async function readListing(source, url) {
  const failures = sourceFailures(source);
  if (failures.length) throw new Error(failures.join(","));
  if (
    !source.adapterVerifiedAt ||
    new URL(url).origin !== new URL(source.website).origin
  )
    throw new Error("UNVERIFIED_ADAPTER");
  const response = await getSource(url, source.allowedHosts);
  if (!/text\/html/.test(response.headers["content-type"] || ""))
    throw new Error("NOT_HTML");
  const html = response.bytes.toString("utf8");
  return source.extractionMethod === "agency-nugent"
    ? nugentListing(html, url, source)
    : extractJSONLD(html, url, source);
}

// Feeds must be supplied by the agency on its own approved host, not a portal proxy.
// The mapping is reviewed at onboarding; no AI extraction or guessed field values.
const at = (object, key) =>
  String(key || "")
    .split(".")
    .reduce((value, k) => value?.[k], object);
export function mapFeed(row, source) {
  const m = source.mapping || {},
    read = (k) => at(row, m[k] || k),
    rawPrice = read("price");
  if (
    typeof rawPrice !== "number" ||
    !Number.isSafeInteger(rawPrice) ||
    rawPrice <= 0
  )
    throw new Error("AMBIGUOUS_PRICE");
  const status = read("status"),
    kind = read("priceKind"),
    tenure = read("tenure"),
    category = read("category");
  if (
    status !== "active" ||
    kind !== "asking" ||
    tenure !== "sale" ||
    category !== "residential"
  )
    throw new Error("INELIGIBLE_LISTING");
  const p = {};
  for (const k of [
    "id",
    "url",
    "address",
    "locality",
    "county",
    "eircode",
    "currency",
    "type",
    "beds",
    "baths",
    "sqm",
    "ber",
    "description",
    "originalImages",
    "settlement",
  ])
    p[k] = read(k) ?? null;
  if (
    !Array.isArray(p.originalImages) ||
    p.originalImages.some((x) => typeof x !== "string")
  )
    throw new Error("INVALID_IMAGE_LIST");
  return {
    ...p,
    id: String(p.id || ""),
    price: rawPrice,
    status,
    priceKind: kind,
    tenure,
    category,
    agencyId: source.id,
    agencyName: source.name,
    verifiedAt: new Date().toISOString(),
    priceVerified: true,
    locationVerified: !!p.address && !!p.locality && !!p.county,
  };
}
async function readFeed(source) {
  const failures = sourceFailures(source);
  if (failures.length) throw new Error(failures.join(","));
  if (
    source.extractionMethod !== "agency-json-feed" ||
    !source.feedURL ||
    !source.adapterVerifiedAt
  )
    throw new Error("ADAPTER_NOT_VERIFIED");
  if (new URL(source.feedURL).origin !== new URL(source.website).origin)
    throw new Error("INDIRECT_FEED");
  const response = await getSource(source.feedURL, source.allowedHosts);
  if (
    !/application\/(?:[\w.+-]*\+)?json/i.test(
      response.headers["content-type"] || "",
    )
  )
    throw new Error("FEED_NOT_JSON");
  const doc = JSON.parse(response.bytes),
    rows = source.itemsPath ? at(doc, source.itemsPath) : doc;
  if (!Array.isArray(rows) || rows.length > 2000)
    throw new Error("FEED_SHAPE_CHANGED");
  return rows;
}
export async function discover(source, limit = 8, random = Math.random) {
  if (source.extractionMethod === "agency-nugent") {
    const failures = sourceFailures(source);
    if (failures.length) throw new Error(failures.join(","));
    if (
      source.id !== "psra-001503" ||
      source.website !== new URL(NUGENT_INDEX).origin ||
      !source.adapterVerifiedAt
    )
      throw new Error("NUGENT_ADAPTER_NOT_CONFIGURED");
    const result = await getSource(NUGENT_INDEX, source.allowedHosts);
    if (!/text\/html/.test(result.headers["content-type"] || ""))
      throw new Error("NUGENT_INDEX_NOT_HTML");
    const rows = nugentIndex(result.bytes.toString("utf8")),
      selected = [];
    let tries = 0;
    while (rows.length && selected.length < limit && tries++ < 10) {
      const row = rows.splice(Math.floor(random() * rows.length), 1)[0];
      try {
        const candidate = await readListing(source, row.url);
        if (candidate.price === row.price) selected.push(candidate);
      } catch {
        /* Changed or malformed listings cannot enter the reserve. */
      }
    }
    return selected;
  }

  if (source.extractionMethod === "agency-jsonld") {
    const failures = sourceFailures(source);
    if (failures.length) throw new Error(failures.join(","));
    const response = await getSource(source.sitemapURL, source.allowedHosts),
      xml = response.bytes.toString("utf8");
    if (/<sitemapindex\b/i.test(xml))
      throw new Error("CONFIGURE_PROPERTY_SITEMAP");
    const urls = [...xml.matchAll(/<loc>\s*([^<]+)\s*<\/loc>/g)]
      .map((m) => m[1].replaceAll("&amp;", "&"))
      .filter(
        (u) =>
          new URL(u).origin === new URL(source.website).origin &&
          new URL(u).pathname.startsWith(
            source.listingPathPrefix || "/property/",
          ),
      );
    if (urls.length > 2000) throw new Error("SITEMAP_TOO_LARGE");
    let attempts = 0;
    const out = [];
    while (urls.length && out.length < limit && attempts++ < 12) {
      const i = Math.floor(random() * urls.length),
        url = urls.splice(i, 1)[0];
      try {
        out.push(await readListing(source, url));
      } catch {}
    }
    return out;
  }
  const rows = await readFeed(source),
    properties = [];
  // Sample the feed rather than favouring its ordering or bulk processing thousands of listings.
  for (let i = rows.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [rows[i], rows[j]] = [rows[j], rows[i]];
  }
  for (const row of rows) {
    try {
      properties.push(mapFeed(row, source));
    } catch {}
    if (properties.length >= limit) break;
  }
  return properties;
}
export async function revalidate(property, source) {
  let fresh;
  if (["agency-jsonld", "agency-nugent"].includes(source.extractionMethod))
    fresh = await readListing(source, property.url);
  else {
    const rows = await readFeed(source),
      row = rows.find(
        (r) => String(at(r, source.mapping?.id || "id")) === property.id,
      );
    if (!row) throw new Error("LISTING_REMOVED");
    fresh = mapFeed(row, source);
  }
  // A changed description invalidates the excerpt and assessment. Re-enrich rather than pretending unchanged.
  if (
    fresh.description !== property.description ||
    fresh.price !== property.price ||
    fresh.address !== property.address
  )
    throw new Error("LISTING_CHANGED");
  return { ...property, ...fresh };
}
