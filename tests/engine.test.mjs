import sharp from "sharp";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import {
  COUNTIES,
  excluded,
  sourceFailures,
  validate,
  duplicate,
  similarJoke,
  selectGame,
  gamePayload,
  today,
  nextDay,
  digest,
} from "../scripts/engine/policy.mjs";
import {
  emptyState,
  openState,
  reserveBudget,
  budgetTotal,
} from "../scripts/engine/state.mjs";
import {
  maintain,
  prepare,
  publish,
  confirmPublication,
} from "../scripts/engine/pipeline.mjs";
import { processCommands } from "../scripts/engine/commands.mjs";
import { mapFeed, extractJSONLD } from "../scripts/engine/adapters.mjs";
import { compile } from "../scripts/engine/register.mjs";
import {
  publicIP,
  allowedURL,
  robotsAllowed,
} from "../scripts/engine/network.mjs";
import {
  authorised,
  createHandler,
} from "../netlify/functions/property-admin.mjs";

const source = (i = 1) => ({
  id: "s" + i,
  name: "Independent " + i,
  legalName: "Independent " + i,
  website: `https://agency${i}.example`,
  allowedHosts: [`agency${i}.example`],
  ownerApproved: true,
  affiliationChecked: true,
  active: true,
  registerStatus: "eligible",
  permission: {
    status: "verified",
    evidence: "fixture-only",
    description: true,
    photographs: true,
    aiAnalysis: true,
    hotlink: true,
    rehost: true,
    expiresAt: "2099-01-01",
  },
  reliability: { successes: 0, failures: 0 },
});
const property = (i = 1) => ({
  id: String(i),
  agencyId: "s" + i,
  agencyName: "Independent " + i,
  url: `https://agency${i}.example/property/${i}`,
  address: `${i} Example Lane`,
  locality: "Fixture town",
  county: COUNTIES[i % 26],
  eircode: null,
  price: 200000 + i * 31000,
  currency: "EUR",
  priceKind: "asking",
  priceVerified: true,
  locationVerified: true,
  status: "active",
  category: "residential",
  tenure: "sale",
  type: "house",
  beds: 3,
  baths: 2,
  description:
    "A wonderfully generous garden offering space for relaxing outdoors.",
  excerpt:
    "A wonderfully generous garden offering space for relaxing outdoors.",
  translation: `Your weekend calendar now includes a standing appointment with the lawnmower number ${i}.`,
  originalImages: [0, 1, 2].map(
    (n) => `https://agency${i}.example/image/${n}.jpg`,
  ),
  verifiedAt: new Date().toISOString(),
  photos: [0, 1, 2].map((n) => ({
    url: `https://agency${i}.example/image/${n}.jpg`,
    width: 1200,
    height: 800,
    hash: digest(`${i}-${n}`).slice(0, 16),
    contentType: "image/jpeg",
    verifiedAt: new Date().toISOString(),
    suitable: true,
    role: ["exterior", "interior", "feature"][n],
  })),
  assessment: {
    photoQuality: 95,
    photoVariety: 95,
    relevance: 95,
    humour: 95,
    gameplay: 95,
    safe: true,
    noPriceSpoilers: true,
    grounded: true,
    original: true,
    photoVarietyApproved: true,
  },
});
const db = () => ({ data: emptyState(), save: async () => {} });

test("all named exclusions and affiliated names are rejected", () => {
  for (const name of [
    "DNG",
    "D.N.G. Local",
    "Sherry FitzGerald Franchise",
    "SherryFitz",
    "Savills",
    "Lisney",
    "daft.ie",
    "myhome.ie",
  ])
    assert.equal(excluded(name), true, name);
  const s = source();
  s.affiliations = ["DNG"];
  assert.ok(sourceFailures(s).includes("excluded_source"));
});
test("source activation requires evidence, affiliation check and owner approval", () => {
  const s = source();
  assert.deepEqual(sourceFailures(s), []);
  s.permission.photographs = false;
  assert.ok(sourceFailures(s).length);
  s.website = "invalid";
  assert.doesNotThrow(() => sourceFailures(s));
});
test("valid property and weighted quality score", () => {
  const p = property();
  assert.deepEqual(validate(p, source()), {
    ok: true,
    score: 95,
    failures: [],
  });
});
test("mandatory failures override high scores", () => {
  for (const [field, value, reason] of [
    ["price", null, "unverified_price"],
    ["status", "sale-agreed", "not_active_residential_sale"],
    ["currency", "USD", "unverified_price"],
    ["type", "land", "unsupported_type"],
    [
      "excerpt",
      "An invented phrase never present in this description",
      "inauthentic_excerpt",
    ],
    ["verifiedAt", "2000-01-01", "stale_verification"],
  ]) {
    const p = property();
    p[field] = value;
    assert.ok(validate(p, source()).failures.includes(reason), field);
  }
});
test("three photos, provenance, resolution and perceptual duplicates are mandatory", () => {
  let p = property();
  p.photos.pop();
  assert.ok(!validate(p, source()).ok);
  p = property();
  p.photos[1].hash = p.photos[0].hash;
  assert.ok(validate(p, source()).failures.includes("duplicate_photo"));
  p = property();
  p.photos[0].url = "https://stock.example/x";
  assert.ok(validate(p, source()).failures.includes("invalid_photo"));
  p = property();
  p.photos[0].width = 400;
  p.photos[0].height = 300;
  assert.ok(!validate(p, source()).ok);
});
test("price spoilers and unsafe implications are rejected", () => {
  for (const tr of [
    "This charming garden costs €231000 and includes your entire weekend schedule.",
    "Your new damp problem now has its very own charming postal address.",
  ]) {
    const p = property();
    p.translation = tr;
    assert.ok(!validate(p, source()).ok);
  }
});
test("relisting does not reset address, Eircode or image identity", () => {
  const p = property(),
    old = {
      ...p,
      id: "other",
      url: "https://other.example/new",
      price: 900000,
    };
  assert.equal(duplicate(p, [old]), true);
  assert.equal(
    duplicate({ ...p, address: "other", eircode: "D01 AB12" }, [
      { eircode: "d01ab12" },
    ]),
    true,
  );
  assert.equal(duplicate(p, [{ photoHashes: [p.photos[0].hash] }]), true);
});
test("near-identical jokes and punchlines are detected", () => {
  assert.equal(
    similarJoke(
      "Your clothes now have their very own room in this house",
      "Your shoes now have their very own room in this house",
    ),
    true,
  );
});
test("daily selection uses seven agencies, bounded Dublin and weekly agency caps", () => {
  const pool = Array.from({ length: 26 }, (_, i) => property(i + 1));
  const chosen = selectGame(pool, [], today(), () => 0.4);
  assert.equal(chosen.length, 7);
  assert.equal(new Set(chosen.map((p) => p.agencyId)).size, 7);
  assert.ok(chosen.filter((p) => p.county === "Dublin").length <= 1);
  const h = Array.from({ length: 3 }, () => ({
    ...pool[0],
    publishedDate: new Date(Date.parse(today()) - 86400000)
      .toISOString()
      .slice(0, 10),
  }));
  assert.ok(
    !selectGame(pool, h, today()).some((p) => p.agencyId === pool[0].agencyId),
  );
});
test("inadequate agency diversity never produces a partial game", () =>
  assert.throws(
    () =>
      selectGame(
        Array.from({ length: 7 }, () => property()),
        [],
        today(),
      ),
    /DIVERSITY_SHORTAGE/,
  ));
test("legacy game payload interface remains compatible", () => {
  const g = gamePayload([property()], today());
  assert.equal(g.houses[0].imgs.length, 3);
  assert.equal(g.houses[0].img, g.houses[0].imgs[0]);
  assert.equal(g.houses[0].tr, property().translation);
  assert.equal(g.country, "ie");
});
test("budget is reserved before request, includes concurrent work and survives unknown outcomes", async () => {
  const d = db();
  d.data.ledger.push({ month: today().slice(0, 7), reservedMicros: 23900000 });
  const results = await Promise.allSettled([
    reserveBudget(d, "a", 60000),
    reserveBudget(d, "b", 60000),
  ]);
  assert.equal(results.filter((x) => x.status === "fulfilled").length, 1);
  assert.equal(budgetTotal(d.data, today().slice(0, 7)), 23960000);
  await assert.rejects(reserveBudget(d, "a", 1), /already attempted/);
});
test("persistent state uses an exclusive writer lock and survives reopen", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "gta-state-")),
    file = path.join(dir, "state.json");
  const d = await openState({ file });
  try {
    await assert.rejects(openState({ file }), /EEXIST/);
    d.data.paused = false;
    await d.save();
  } finally {
    await d.close();
  }
  const again = await openState({ file });
  assert.equal(again.data.paused, false);
  await again.close();
  await fs.rm(dir, { recursive: true });
});
test("PSRA compilation removes employees, retains every county and marks exclusions", () => {
  const row = (county, id, name, type = "[B]") => [
    "",
    "",
    "",
    "",
    "",
    county,
    id,
    name,
    "Address",
    name,
    "Company",
    "01/01/2027",
    type,
    "",
  ];
  const rows = COUNTIES.map((c, i) =>
    row(c, String(100000 + i), "Independent " + i),
  );
  rows.push(
    row("Dublin", "200000", "DNG Franchise"),
    row("Dublin", "200000-123456", "Employee"),
    row("Cork", "300000", "Lettings", "[C]"),
  );
  const result = compile(rows);
  assert.equal(result.length, 27);
  assert.equal(
    result.find((x) => x.licence === "200000").registerStatus,
    "excluded",
  );
  assert.equal(new Set(result.map((x) => x.registeredCounty)).size, 26);
});
test("feed rejects formatted/ambiguous prices and inactive listings", () => {
  assert.throws(
    () => mapFeed({ ...property(), price: "€200,000" }, source()),
    /AMBIGUOUS_PRICE/,
  );
  assert.throws(
    () => mapFeed({ ...property(), status: "sold" }, source()),
    /INELIGIBLE/,
  );
  assert.equal(mapFeed(property(), source()).price, property().price);
});
test("JSON-LD extractor requires explicit active sale and page price agreement", () => {
  const data = {
    "@type": "House",
    identifier: "1",
    address: {
      streetAddress: "1 Lane",
      addressLocality: "Town",
      addressRegion: "Cork",
    },
    offers: {
      availability: "https://schema.org/InStock",
      price: 200000,
      priceCurrency: "EUR",
    },
    description: "A beautiful garden with plenty of space.",
    image: ["https://agency1.example/a.jpg"],
  };
  const html = `<p>For sale €200,000</p><script type="application/ld+json">${JSON.stringify(data)}</script>`;
  assert.equal(
    extractJSONLD(html, "https://agency1.example/property/1", source()).price,
    200000,
  );
  assert.throws(
    () =>
      extractJSONLD(
        html + "<p>Sale Agreed</p>",
        "https://agency1.example/property/1",
        source(),
      ),
    /INACTIVE/,
  );
});
test("network rejects internal addresses, portals and redirects to non-approved hosts", () => {
  for (const ip of [
    "127.0.0.1",
    "10.2.3.4",
    "192.168.1.1",
    "169.254.169.254",
    "::1",
  ])
    assert.equal(publicIP(ip), false);
  assert.equal(publicIP("8.8.8.8"), true);
  assert.throws(() => allowedURL("https://daft.ie/x", ["daft.ie"]));
  assert.throws(() =>
    allowedURL("http://agency1.example/x", ["agency1.example"]),
  );
  assert.throws(() =>
    allowedURL("https://evil.example/x", ["agency1.example"]),
  );
});
test("robots disallow and longer allow are respected", () => {
  const robots = "User-agent: *\nDisallow: /private\nAllow: /private/public";
  assert.equal(robotsAllowed(robots, "/private/x"), false);
  assert.equal(robotsAllowed(robots, "/private/public/x"), true);
});
test("admin requires a strong secret and constant-time authenticated token comparison", () => {
  assert.equal(authorised(null, "x".repeat(32)), false);
  assert.equal(authorised("Bearer " + "x".repeat(32), "x".repeat(32)), true);
  assert.equal(authorised("Bearer wrong", "x".repeat(32)), false);
  assert.equal(authorised("Bearer x", "x"), false);
});
test("paused engine performs no scraping or AI work", async () => {
  const d = db();
  await maintain(d, {
    discover: () => {
      throw new Error("must not run");
    },
  });
  assert.equal(d.data.reserve.length, 0);
  await assert.rejects(prepare(d, nextDay(today())), /PAUSED/);
});
const testReleasePhoto = async (p, _source, i) => {
  const offset =
    Number(p.id) || Number(String(p.agencyId).match(/\d+/)?.[0]) || 1;
  const bytes = await sharp({
    create: {
      width: 900,
      height: 600,
      channels: 3,
      background: {
        r: (offset * 13 + i * 6) % 254,
        g: (offset + 2 * i) % 254,
        b: i * 40 + 30,
      },
    },
  })
    .png()
    .toBuffer();
  return { bytes };
};
const uniqueProperty = (i) => ({
  ...property(i),
  translation: digest("joke-" + i)
    .match(/.{1,6}/g)
    .join(" "),
});
test("a full reserve revalidates but performs no speculative AI work", async () => {
  const d = db();
  d.data.paused = false;
  d.data.reserve = Array.from({ length: 49 }, (_, i) => uniqueProperty(i + 1));
  d.data.sources = d.data.reserve.map((_, i) => source(i + 1));
  let calls = 0;
  await maintain(d, {
    revalidate: async (p) => p,
    verifyPhotos: async (p) => p,
    enrich: async () => {
      calls++;
    },
    random: Math.random,
  });
  assert.equal(calls, 0);
  assert.equal(d.data.reserve.length, 49);
});
test("shadow end-to-end publication consumes exactly seven and recovery does not consume twice", async () => {
  const d = db();
  d.data.paused = false;
  d.data.productionApproved = true;
  d.data.historyCoverage = { unresolved: 0 };
  d.data.reserve = Array.from({ length: 49 }, (_, i) => uniqueProperty(i + 1));
  d.data.sources = d.data.reserve.map((_, i) => source(i + 1));
  const deps = {
    revalidate: async (p) => p,
    verifyPhotos: async (p) => p,
    readPublishPhoto: testReleasePhoto,
    random: () => 0.42,
  };
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "gta-shadow-"));
  try {
    await prepare(d, nextDay(today()), deps);
    assert.equal(d.data.reserve.length, 49);
    await publish(d, today(), { root, deps });
    assert.equal(d.data.reserve.length, 42);
    assert.equal(d.data.history.length, 7);
    assert.equal(
      JSON.parse(
        await fs.readFile(
          path.join(root, "site/houses/ie/latest.json"),
          "utf8",
        ),
      ).houses.length,
      7,
    );
    await publish(d, today(), { root, deps });
    assert.equal(d.data.reserve.length, 42);
    assert.equal(d.data.history.length, 7);
  } finally {
    await fs.rm(root, { recursive: true });
  }
});
test("publication refuses future dates and preserves an existing live game byte for byte", async () => {
  const d = db();
  d.data.paused = false;
  d.data.productionApproved = true;
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "gta-publish-"));
  try {
    await assert.rejects(
      publish(d, nextDay(today()), { root }),
      /NOT_AUTHORISED/,
    );
    const folder = path.join(root, "site/houses/ie");
    await fs.mkdir(folder, { recursive: true });
    const target = path.join(folder, today() + ".json"),
      bytes = JSON.stringify({
        date: today(),
        houses: Array(7).fill({ id: "old" }),
      });
    await fs.writeFile(target, bytes);
    assert.deepEqual(await publish(d, today(), { root }), { unchanged: true });
    assert.equal(await fs.readFile(target, "utf8"), bytes);
  } finally {
    await fs.rm(root, { recursive: true });
  }
});
test("carousel navigation leaves timer untouched and supports single-image history", async () => {
  const html = await fs.readFile(
    new URL("../site/index.html", import.meta.url),
    "utf8",
  );
  const code = html.slice(
    html.indexOf("let GI=0,GL=[];"),
    html.indexOf("let GSW=false;"),
  );
  const elements = new Map();
  const $ = (id) => {
    if (!elements.has(id))
      elements.set(id, { style: {}, children: [], hidden: false });
    return elements.get(id);
  };
  const context = {
    $: $,
    Image: function () {},
    deck: [{ id: "p" }],
    round: 0,
    track: () => {},
    tick: () => {},
    GSW: false,
    tLeft: 17,
    timer: 42,
  };
  vm.createContext(context);
  vm.runInContext(code + `;gallery({img:'old.jpg'});gstep(1);`, context);
  assert.equal($("pic").src, "old.jpg");
  vm.runInContext(`gallery({img:'a',imgs:['a','b','c']});gstep(1);`, context);
  assert.equal($("pic").src, "b");
  assert.equal(context.tLeft, 17);
  assert.equal(context.timer, 42);
});

test("a crash after reservation recovers with a replacement batch when a listing changes", async () => {
  const d = db();
  d.data.paused = false;
  d.data.productionApproved = true;
  d.data.historyCoverage = { unresolved: 0 };
  d.data.reserve = Array.from({ length: 49 }, (_, i) => uniqueProperty(i + 1));
  d.data.sources = d.data.reserve.map((_, i) => source(i + 1));
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "gta-recovery-")),
    deps = {
      revalidate: async (p) => p,
      verifyPhotos: async (p) => p,
      readPublishPhoto: testReleasePhoto,
      random: () => 0.42,
    };
  let persisted;
  d.save = async () => {
    if (d.data.games[today()] && !persisted) {
      persisted = structuredClone(d.data);
      throw new Error("simulated crash after durable write");
    }
  };
  try {
    await assert.rejects(
      publish(d, today(), { root, deps }),
      /simulated crash/,
    );
    assert.equal(persisted.reserve.length, 42);
    const recovered = db();
    recovered.data = persisted;
    const changed = persisted.games[today()].properties[0].id;
    await publish(recovered, today(), {
      root,
      deps: {
        ...deps,
        revalidate: async (p) => {
          if (p.id === changed) throw new Error("LISTING_CHANGED");
          return p;
        },
      },
    });
    assert.equal(recovered.data.reserve.length, 35);
    assert.equal(recovered.data.history.length, 14);
    assert.ok(
      !recovered.data.games[today()].properties.some((p) => p.id === changed),
    );
    await confirmPublication(recovered, today(), root);
    assert.equal(recovered.data.history.filter((x) => x.published).length, 7);
    assert.equal(recovered.data.games[today()].status, "published");
  } finally {
    await fs.rm(root, { recursive: true });
  }
});
function commandDB(command, propertyValue = uniqueProperty(1)) {
  const d = db(),
    entries = new Map([["commands/1", command]]);
  d.data.paused = false;
  d.data.sources = [source()];
  d.data.quarantine = [{ property: propertyValue, reasons: ["test"] }];
  d.store = {
    list: async () => ({
      blobs: [...entries.keys()]
        .filter((k) => k.startsWith("commands/"))
        .map((key) => ({ key })),
    }),
    get: async (k) => entries.get(k),
    delete: async (k) => entries.delete(k),
  };
  return d;
}
test("quarantine approval revalidates and cannot bypass a mandatory failure", async () => {
  const command = { action: "approve", propertyId: "s1:1" },
    deps = { revalidate: async (p) => p, verifySelected: async (p) => p };
  const valid = commandDB(command);
  await processCommands(valid, deps);
  assert.equal(valid.data.reserve.length, 1);
  assert.equal(valid.data.quarantine.length, 0);
  const invalid = commandDB(command, { ...uniqueProperty(1), status: "sold" });
  await processCommands(invalid, deps);
  assert.equal(invalid.data.reserve.length, 0);
  assert.equal(invalid.data.audit.at(-1).status, "rejected");
});
test("admin command replay does not apply twice and clears completed queue entries", async () => {
  const d = commandDB({ action: "approve", propertyId: "s1:1" }),
    deps = { revalidate: async (p) => p, verifySelected: async (p) => p };
  await processCommands(d, deps);
  await processCommands(d, deps);
  assert.equal(d.data.reserve.length, 1);
  assert.equal(d.data.commands.length, 1);
});
test("manual rejection preserves a durable identity exclusion", async () => {
  const d = commandDB({ action: "reject", propertyId: "s1:1" });
  d.data.reserve = [uniqueProperty(1)];
  await processCommands(d);
  assert.equal(d.data.reserve.length, 0);
  assert.equal(duplicate(uniqueProperty(1), d.data.rejected), true);
});
test("remote pause gate prevents a public write even when cached state says running", async () => {
  const d = db();
  d.data.paused = false;
  d.data.productionApproved = true;
  d.assertNotPaused = async () => {
    throw new Error("AUTOMATION_PAUSED");
  };
  await assert.rejects(publish(d, today()), /AUTOMATION_PAUSED/);
});
test("robots handles multi-user-agent groups and specific agent rules", () => {
  assert.equal(
    robotsAllowed(
      "User-agent: *\nUser-agent: OtherBot\nDisallow: /private",
      "/private/x",
    ),
    false,
  );
  assert.equal(
    robotsAllowed(
      "User-agent: *\nDisallow: /\nUser-agent: GuessTheAsk\nAllow: /public",
      "/public/x",
    ),
    true,
  );
});

test("photos must include a feature shot as well as an interior", () => {
  const p = property();
  p.photos[2].role = "exterior";
  assert.ok(validate(p, source()).failures.includes("photo_roles_inadequate"));
});

test("a broken round photo stops automated publication before any game JSON is written", async () => {
  const d = db();
  d.data.paused = false;
  d.data.productionApproved = true;
  d.data.historyCoverage = { unresolved: 0 };
  d.data.reserve = Array.from({ length: 49 }, (_, i) => uniqueProperty(i + 1));
  d.data.sources = d.data.reserve.map((_, i) => source(i + 1));
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "gta-broken-photo-"));
  try {
    let calls = 0;
    await assert.rejects(
      publish(d, today(), {
        root,
        deps: {
          revalidate: async (p) => p,
          verifyPhotos: async (p) => p,
          readPublishPhoto: async (...args) =>
            ++calls === 13
              ? { bytes: Buffer.from("bad image") }
              : testReleasePhoto(...args),
          random: () => 0.42,
        },
      }),
    );
    assert.equal(calls, 13);
    await assert.rejects(
      fs.access(path.join(root, "site/houses/ie/latest.json")),
      /ENOENT/,
    );
    await assert.rejects(
      fs.access(path.join(root, "site/houses/ie", today() + ".json")),
      /ENOENT/,
    );
  } finally {
    await fs.rm(root, { force: true, recursive: true });
  }
});
