import { load } from "cheerio";
import { COUNTIES } from "./policy.mjs";

export const NUGENT_INDEX = "https://nugents.ie/properties/";
const origin = new URL(NUGENT_INDEX).origin;
const clean = (s) =>
  String(s ?? "")
    .replace(/\s+/gu, " ")
    .trim();

function localURL(raw, base, validPath) {
  if (!raw) return null;
  try {
    const u = new URL(raw, base);
    if (
      u.origin !== origin ||
      u.username ||
      u.password ||
      u.search ||
      u.hash ||
      !validPath.test(u.pathname)
    )
      return null;
    return u.href;
  } catch {
    return null;
  }
}
const listingURL = (raw) =>
  localURL(raw, NUGENT_INDEX, /^\/home\/[a-z0-9-]+\/$/);
const imageURL = (raw) =>
  localURL(
    raw,
    NUGENT_INDEX,
    /^\/wp-content\/uploads\/\d{4}\/\d{2}\/[^/]+\.(?:jpe?g|png|webp)$/i,
  );
function priceOf(raw) {
  if (!/^€\s*(?:[1-9]\d{0,2}(?:,\d{3})+|[1-9]\d*)$/.test(raw)) return null;
  const n = Number(raw.replace(/[^\d]/g, ""));
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

export function nugentIndex(html) {
  const $ = load(html);
  const rows = $(".wpp_overview_data");
  if (!rows.length) throw new Error("NUGENT_INDEX_LAYOUT_UNKNOWN");
  const out = new Map(),
    conflicts = new Set();
  for (const row of rows) {
    const r = $(row),
      titles = r.find(".property_title a");
    const statuses = r.find(".property_status .denali-icon-value");
    const prices = r.find(".property_price .denali-icon-value");
    if (titles.length !== 1) continue;
    const url = listingURL(titles.attr("href"));
    if (!url) continue;
    const price = prices.length === 1 ? priceOf(clean(prices.text())) : null;
    if (
      statuses.length !== 1 ||
      clean(statuses.text()) !== "For Sale" ||
      !price ||
      (out.has(url) && out.get(url) !== price)
    )
      conflicts.add(url);
    else out.set(url, price);
  }
  return [...out]
    .filter(([url]) => !conflicts.has(url))
    .map(([url, price]) => ({ url, price }));
}

export function nugentListing(html, url, source) {
  if (listingURL(url) !== url) throw new Error("NUGENT_LISTING_URL_INVALID");
  const $ = load(html);
  const one = (selector) => {
    const match = $(selector);
    return match.length === 1 ? clean(match.text()) : "";
  };
  const stat = (name) => one(`.overview_stats .property_${name} .value`);
  if (stat("status") !== "For Sale")
    throw new Error("NUGENT_LISTING_NOT_ACTIVE");
  const price = priceOf(stat("price"));
  const heading = $("h2")
    .map((_, e) => clean($(e).text()))
    .get()
    .filter((t) => /^Price\s*:/i.test(t));
  if (
    !price ||
    heading.length !== 1 ||
    priceOf(heading[0].replace(/^Price\s*:\s*/i, "")) !== price
  )
    throw new Error("NUGENT_PRICE_UNVERIFIED");
  const typeLabel = stat("type").toLowerCase(),
    subtype = stat("property").toLowerCase();
  const types = [
    "house",
    "cottage",
    "bungalow",
    "apartment",
    "duplex",
    "studio",
  ];
  if (!types.includes(typeLabel)) throw new Error("NUGENT_NOT_RESIDENTIAL");
  const type =
    typeLabel === "house" && ["cottage", "bungalow"].includes(subtype)
      ? subtype
      : typeLabel;
  const address = one("h1.property-title");
  const locality = stat("area");
  const localityCounty = address.match(
    /\bCo(?:unty)?\.?\s+([A-Za-z]+)(?=[\s,]|$)/i,
  )?.[1];
  const county = COUNTIES.find(
    (c) => c.toLowerCase() === localityCounty?.toLowerCase(),
  );
  if (!address || !locality || !county)
    throw new Error("NUGENT_LOCATION_UNVERIFIED");
  const descriptionParagraphs = $(".entry-content .the_content > p")
    .filter((_, e) => !$(e).find("div,script,style").length)
    .toArray();
  const descriptionText = descriptionParagraphs
    .map((e) => clean($(e).text()))
    .filter(Boolean);
  const descStart = descriptionText.findIndex((t) =>
    /^Description\s*:?$/i.test(t),
  );
  const description = (
    descStart < 0 ? descriptionText : descriptionText.slice(descStart + 1)
  )
    .slice(0, 3)
    .join(" ");
  if (description.length < 50) throw new Error("NUGENT_DESCRIPTION_UNVERIFIED");
  const originalImages = [
    ...new Set(
      $(".gallery-top .swiper-slide[data-src]")
        .toArray()
        .map((e) => imageURL($(e).attr("data-src")))
        .filter(Boolean),
    ),
  ].slice(0, 48);
  if (originalImages.length < 3) throw new Error("NUGENT_GALLERY_TOO_SMALL");
  const id = ($("body").attr("class") || "").match(/\bpostid-(\d+)\b/)?.[1];
  if (!id) throw new Error("NUGENT_NO_STABLE_ID");
  const int = (v) => (/^\d{1,2}$/.test(v) ? Number(v) : null);
  const sqm = stat("size_sq_ft__sq_mtr").match(
    /(\d{1,4}(?:\.\d+)?)\s*(?:sq\.\s*(?:mtr|m)\b|m²)/i,
  )?.[1];
  return {
    id,
    url,
    address,
    locality,
    county,
    eircode: stat("eircode") || null,
    price,
    currency: "EUR",
    priceKind: "asking",
    status: "active",
    tenure: "sale",
    category: "residential",
    type,
    beds: int(stat("bedrooms")),
    baths: int(stat("bathrooms")),
    sqm: sqm ? Number(sqm) : null,
    ber: stat("ber") || null,
    description,
    originalImages,
    settlement: null,
    agencyId: source.id,
    agencyName: source.name,
    verifiedAt: new Date().toISOString(),
    priceVerified: true,
    locationVerified: true,
  };
}
