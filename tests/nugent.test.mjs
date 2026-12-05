import { test } from "node:test";
import assert from "node:assert/strict";
import { nugentIndex, nugentListing } from "../scripts/engine/nugent.mjs";
import { discover } from "../scripts/engine/adapters.mjs";
import { sampleGallery } from "../scripts/engine/photos.mjs";

const url = "https://nugents.ie/home/example-w91aa11/";
const source = {
  id: "psra-001503",
  name: "Nugent Auctioneers",
  extractionMethod: "agency-nugent",
};
const row = (href, status, price) =>
  `<ul class="wpp_overview_data"><li class="property_title"><a href="${href}">Example</a></li><li class="property_status"><span class="denali-icon-value">${status}</span></li><li class="property_price"><span class="denali-icon-value">${price}</span></li></ul>`;
const facts = (status, price, type) =>
  Object.entries({
    status,
    price,
    type,
    area: "Blessington",
    property: "Detached",
    eircode: "W91 AA11",
    bedrooms: "3",
  })
    .map(
      ([field, value]) =>
        `<li class="property_${field}"><span class="value">${value}</span></li>`,
    )
    .join("");
const page = ({
  status = "For Sale",
  price = "€450,000",
  heading = price,
  type = "House",
} = {}) =>
  `<body class="single-property postid-123"><h1 class="property-title">Example, Blessington, Co. Wicklow W91 AA11</h1><h2>Price: ${heading}</h2><ul class="overview_stats">${facts(status, price, type)}</ul><div class="entry-content"><div class="the_content"><p>Description</p><p>The fictional house features a bright living room and views across the countryside.</p><div class="gallery-top">${[1, 2, 2, 3].map((i) => '<div class="swiper-slide" data-src="/wp-content/uploads/2026/12/test' + i + '.jpg"></div>').join("")}<div class="swiper-slide" data-src="https://elsewhere.test/wp-content/uploads/2026/12/test4.jpg"></div></div></div></div></body>`;
test("finds direct active sale pages from the agency index without listing URLs supplied by the owner", () => {
  assert.deepEqual(
    nugentIndex(
      row(url, "For Sale", "€450,000") +
        row("/home/under-offer/", "Sale Agreed", "€220,000") +
        row("/home/ambiguous/", "For Sale", "€500,000 - €550,000") +
        row("https://elsewhere.test/home/not-ours/", "For Sale", "€220,000"),
    ),
    [{ url, price: 450000 }],
  );
});
test("conflicting statuses for the same listing fail closed", () => {
  assert.deepEqual(
    nugentIndex(
      row(url, "For Sale", "€450,000") + row(url, "Sale Agreed", "€450,000"),
    ),
    [],
  );
});
test("reads only direct original photos from the listing gallery and deduplicates URLs", () => {
  const p = nugentListing(page(), url, source);
  assert.equal(p.price, 450000);
  assert.equal(p.county, "Wicklow");
  assert.equal(p.id, "123");
  assert.equal(p.originalImages.length, 3);
  assert.ok(
    p.originalImages.every((u) => new URL(u).origin === "https://nugents.ie"),
  );
});
test("rejects sale agreed, sold, rentals, land and inconsistent or ambiguous prices", () => {
  for (const status of ["Sale Agreed", "Sold", "To Let"])
    assert.throws(
      () => nugentListing(page({ status }), url, source),
      /NOT_ACTIVE/,
    );
  assert.throws(
    () => nugentListing(page({ type: "Land" }), url, source),
    /NOT_RESIDENTIAL/,
  );
  assert.throws(
    () => nugentListing(page({ heading: "€450,001" }), url, source),
    /PRICE_UNVERIFIED/,
  );
  assert.throws(
    () => nugentListing(page({ price: "€450,000 - €500,000" }), url, source),
    /PRICE_UNVERIFIED/,
  );
});
test("unapproved Nugent sources cannot fetch through the production adapter", async () => {
  await assert.rejects(discover(source), /reuse_permission_missing/);
});
test("photo sampler includes late-gallery material but keeps a fixed download budget", () => {
  const values = Array.from({ length: 31 }, (_, i) => "photo" + i);
  const sample = sampleGallery(values);
  assert.deepEqual(sample.slice(0, 3), values.slice(0, 3));
  assert.equal(sample.length, 12);
  assert.equal(new Set(sample).size, 12);
  assert.equal(sample.at(-1), values.at(-1));
});
