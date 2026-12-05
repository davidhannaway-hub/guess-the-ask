import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { openState, audit, budgetTotal } from "./state.mjs";
import {
  sourceFailures,
  factualFailures,
  validate,
  duplicate,
  selectGame,
  gamePayload,
  today,
  nextDay,
  digest,
} from "./policy.mjs";
import { discover, revalidate } from "./adapters.mjs";
import {
  candidatePhotos,
  verifySelected,
  readVerifiedSelectedPhoto,
} from "./photos.mjs";
import { bundleIrishGallery } from "./gallery-release.mjs";
import { enrich } from "./ai.mjs";
import { fetchRegister } from "./register.mjs";
import sharp from "sharp";
import { randomUUID } from "node:crypto";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
export const defaultDependencies = {
  discover,
  revalidate,
  photos: candidatePhotos,
  verifyPhotos: verifySelected,
  readPublishPhoto: readVerifiedSelectedPhoto,
  enrich,
  random: Math.random,
};
function quarantine(state, p, reasons) {
  state.quarantine.push({
    id: p.id,
    agencyId: p.agencyId,
    address: p.address,
    url: p.url,
    at: new Date().toISOString(),
    reasons,
    property: p,
  });
  state.quarantine = state.quarantine.slice(-100);
}
function remembered(p, date) {
  return {
    id: p.id,
    agencyId: p.agencyId,
    url: p.url,
    address: p.address,
    county: p.county,
    eircode: p.eircode,
    type: p.type,
    settlement: p.settlement,
    price: p.price,
    photoHashes: p.photos.map((x) => x.hash),
    translation: p.translation,
    publishedDate: date,
    published: false,
  };
}
export async function maintain(
  db,
  deps = defaultDependencies,
  { force = false } = {},
) {
  const state = db.data;
  if (state.paused) return;
  if (
    state.registerFetchedAt &&
    Date.now() - Date.parse(state.registerFetchedAt) > 35 * 86400000
  )
    throw new Error("AGENCY_REGISTER_STALE");
  const valid = [];
  for (const p of state.reserve) {
    const source = state.sources.find((s) => s.id === p.agencyId);
    try {
      const refreshed = await deps.verifyPhotos(
          await deps.revalidate(p, source),
          source,
        ),
        result = validate(refreshed, source, [...state.history, ...valid]);
      if (!result.ok) throw new Error(result.failures.join(","));
      valid.push({ ...refreshed, quality: result.score });
    } catch (e) {
      quarantine(state, p, [e.message]);
    }
  }
  state.reserve = valid.slice(0, 49);
  if (state.reserve.length === 49) state.initialReserveReady = true;
  await db.save();
  if (state.reserve.length >= 35 && !force) return;
  const attempted = new Set();
  let attempts = 0;
  while (state.reserve.length < 49 && attempts < 120) {
    const sources = state.sources.filter(
      (s) => !sourceFailures(s).length && !attempted.has(s.id),
    );
    if (!sources.length) break;
    // Sample agencies first, not properties. Inventory size and extraction ease give no advantage.
    const weights = sources.map(
      (s) =>
        1 /
        (1 +
          state.history.filter((p) => p.agencyId === s.id).length +
          state.reserve.filter((p) => p.agencyId === s.id).length),
    );
    let roll = deps.random() * weights.reduce((a, b) => a + b, 0),
      source = sources.at(-1);
    for (let i = 0; i < sources.length; i++) {
      roll -= weights[i];
      if (roll < 0) {
        source = sources[i];
        break;
      }
    }
    attempted.add(source.id);
    try {
      const candidates = await deps.discover(
        source,
        Math.min(3, 49 - state.reserve.length),
        deps.random,
      );
      for (const candidate of candidates) {
        if (state.reserve.length >= 49 || attempts++ >= 120) break;
        await db.assertNotPaused?.();
        if (state.reserve.filter((p) => p.agencyId === source.id).length >= 3)
          break;
        try {
          const errors = factualFailures(candidate, source);
          if (errors.length) throw new Error(errors.join(","));
          if (
            duplicate(candidate, [
              ...state.history,
              ...state.reserve,
              ...(state.rejected || []),
            ])
          )
            throw new Error("DUPLICATE");
          const photos = await deps.photos(candidate, source);
          if (
            duplicate({ ...candidate, photos }, [
              ...state.history,
              ...state.reserve,
            ])
          )
            throw new Error("HISTORICAL_PHOTO_DUPLICATE");
          const p = await deps.enrich(db, candidate, photos),
            result = validate(p, source, [...state.history, ...state.reserve]);
          if (!result.ok) throw new Error(result.failures.join(","));
          state.reserve.push({ ...p, quality: result.score });
          if (state.reserve.length === 49) state.initialReserveReady = true;
          await db.save();
        } catch (e) {
          quarantine(state, candidate, [e.message]);
          await db.save();
          if (/BUDGET|COST_|API_KEY/.test(e.message)) throw e;
        }
      }
      source.reliability.successes++;
      source.lastSuccess = new Date().toISOString();
    } catch (e) {
      source.reliability.failures++;
      source.lastError = e.message;
      audit(state, "source_failure", {
        agencyId: source.id,
        reason: e.message,
      });
      if (e.message === "AUTOMATION_PAUSED") throw e;
      if (/BUDGET|COST_|API_KEY/.test(e.message)) break;
    }
    await db.save();
  }
}
export async function prepare(db, date, deps = defaultDependencies) {
  if (db.data.paused) throw new Error("AUTOMATION_PAUSED");
  // Future games remain private; this is a readiness preview, not publication.
  const selected = selectGame(
    db.data.reserve,
    db.data.history,
    date,
    deps.random,
  );
  const game = gamePayload(selected, date);
  db.data.preview = { date, game, preparedAt: new Date().toISOString() };
  await db.save();
  return game;
}
export async function publish(
  db,
  date,
  { root = ROOT, deps = defaultDependencies } = {},
) {
  await db.assertNotPaused?.();
  if (date !== today() || !db.data.productionApproved || db.data.paused)
    throw new Error("PUBLICATION_NOT_AUTHORISED");
  const folder = path.join(root, "site/houses/ie"),
    target = path.join(folder, date + ".json");
  await fs.mkdir(folder, { recursive: true });
  let existing;
  try {
    existing = JSON.parse(await fs.readFile(target, "utf8"));
  } catch (e) {
    if (e.code !== "ENOENT") throw e;
  }
  if (existing) {
    if (existing.date !== date || existing.houses?.length !== 7)
      throw new Error("EXISTING_GAME_INVALID");
    return { unchanged: true };
  }
  if (!db.data.historyCoverage || db.data.historyCoverage.unresolved > 0)
    throw new Error("HISTORICAL_IDENTITY_BACKFILL_REQUIRED");
  let intent = db.data.games[date];
  if (intent) {
    try {
      for (const p of intent.properties) {
        const s = db.data.sources.find((s) => s.id === p.agencyId);
        await deps.verifyPhotos(await deps.revalidate(p, s), s);
      }
    } catch (e) {
      // The old batch was never public. Retain its identities as ineligible, replace the whole batch.
      audit(db.data, "publication_intent_replaced", {
        date,
        reason: e.message,
        hash: digest(intent.payload),
      });
      delete db.data.games[date];
      intent = null;
      await db.save();
    }
  }
  if (!intent) {
    // Revalidation runs immediately before the final choice; no stale approvals are accepted.
    await maintain(db, deps);
    if (!db.data.initialReserveReady)
      throw new Error("INITIAL_49_PROPERTY_RESERVE_REQUIRED");
    const selected = selectGame(
      db.data.reserve,
      db.data.history,
      date,
      deps.random,
    );
    for (const p of selected) {
      const checked = validate(
        p,
        db.data.sources.find((s) => s.id === p.agencyId),
        db.data.history,
      );
      if (!checked.ok) throw new Error(checked.failures.join(","));
    }
    intent = {
      payload: gamePayload(selected, date),
      properties: selected,
      records: selected.map((p) => remembered(p, date)),
      status: "prepared",
    };
    db.data.games[date] = intent;
    // Reserve identities BEFORE public write; a lost push cannot make these eligible again.
    db.data.history.push(...intent.records);
    const ids = new Set(selected.map((p) => p.agencyId + ":" + p.id));
    db.data.reserve = db.data.reserve.filter(
      (p) => !ids.has(p.agencyId + ":" + p.id),
    );
    await db.save();
  }
  await db.assertNotPaused?.();
  const bundled = await bundleIrishGallery(
    gamePayload(intent.properties, date),
    root,
    async (i, j) => {
      const property = intent.properties[i];
      const source = db.data.sources.find((s) => s.id === property.agencyId);
      if (sourceFailures(source).length || source.permission.rehost !== true)
        throw new Error("PHOTO_REHOST_PERMISSION_NOT_RECORDED");
      const result = await deps.readPublishPhoto(property, source, j);
      return result.bytes;
    },
  );
  // Persist the exact bundled payload before either game JSON becomes public.
  intent.payload = bundled;
  await db.save();
  const staged = path.join(folder, `.${date}-${randomUUID()}.tmp`),
    bytes = JSON.stringify(intent.payload, null, 1);
  await db.assertNotPaused?.();
  await fs.writeFile(staged, bytes, { flag: "wx" });
  try {
    await fs.link(staged, target);
  } finally {
    await fs.unlink(staged);
  }
  const latestTemp = path.join(folder, `.latest-${randomUUID()}.tmp`);
  await fs.writeFile(latestTemp, bytes, { flag: "wx" });
  await fs.rename(latestTemp, path.join(folder, "latest.json"));
  intent.status = "written_pending_git_push";
  audit(db.data, "publication_written", { date, hash: digest(intent.payload) });
  await db.save();
  return { written: true, date };
}
export async function confirmPublication(db, date, root = ROOT) {
  const intent = db.data.games[date];
  if (!intent) return;
  const actual = JSON.parse(
    await fs.readFile(
      path.join(root, "site/houses/ie", date + ".json"),
      "utf8",
    ),
  );
  if (digest(actual) !== digest(intent.payload))
    throw new Error("PUBLICATION_CONFIRMATION_MISMATCH");
  intent.status = "published";
  intent.confirmedAt = new Date().toISOString();
  const ids = new Set(intent.records.map((p) => p.agencyId + ":" + p.id));
  for (const p of db.data.history)
    if (ids.has(p.agencyId + ":" + p.id) && p.publishedDate === date)
      p.published = true;
  audit(db.data, "publication_confirmed", { date, hash: digest(actual) });
  await db.save();
}
export async function importHistory(db, root = ROOT) {
  const folder = path.join(root, "site/houses/ie"),
    files = await fs.readdir(folder);
  const known = new Set(db.data.history.map((p) => p.url));
  for (const file of files.filter((x) => /^\d{4}-\d{2}-\d{2}\.json$/.test(x))) {
    const game = JSON.parse(await fs.readFile(path.join(folder, file), "utf8"));
    for (const h of game.houses || []) {
      if (known.has(h.url)) continue;
      const photoHashes = [];
      for (const img of h.imgs || [h.img]) {
        if (!img || /^https?:/.test(img)) continue;
        const imagePath = path.resolve(root, "site", img);
        if (!imagePath.startsWith(path.resolve(root, "site") + path.sep))
          continue;
        try {
          const pixels = await sharp(await fs.readFile(imagePath))
            .resize(9, 8, { fit: "fill" })
            .greyscale()
            .raw()
            .toBuffer();
          let bits = 0n;
          for (let y = 0; y < 8; y++)
            for (let x = 0; x < 8; x++)
              bits =
                (bits << 1n) |
                BigInt(pixels[y * 9 + x] > pixels[y * 9 + x + 1]);
          photoHashes.push(bits.toString(16).padStart(16, "0"));
        } catch {}
      }
      db.data.history.push({
        id: h.id,
        agencyId: "legacy",
        url: h.url,
        address: null,
        county: null,
        photoHashes,
        translation: h.tr,
        publishedDate: game.date,
        legacy: true,
      });
      known.add(h.url);
    }
  }
  // Legacy source pools supply addresses for old portal records; never approve their content for reuse.
  const pool = JSON.parse(
    await fs.readFile(path.join(root, "data/pool-ie.json"), "utf8"),
  );
  for (const h of db.data.history.filter((x) => x.legacy)) {
    const old = pool.find((p) => p.id === h.id || p.url === h.url);
    if (old) {
      h.address = old.address;
      h.county = old.county;
      h.eircode = old.postcode;
    }
  }
  db.data.historyCoverage = {
    importedAt: new Date().toISOString(),
    missingAddress: db.data.history.filter((h) => h.legacy && !h.address)
      .length,
    unresolved: db.data.history.filter(
      (h) => h.legacy && !h.address && !h.photoHashes?.length,
    ).length,
  };
  await db.save();
}
export async function refreshRegister(db) {
  const fresh = await fetchRegister(),
    old = new Map(db.data.sources.map((s) => [s.id, s]));
  db.data.sources = fresh.agencies.map((s) => {
    const previous = old.get(s.id);
    return previous
      ? {
          ...previous,
          registerStatus: s.registerStatus,
          licenceExpiry: s.licenceExpiry,
          active: s.registerStatus === "eligible" && previous.active,
        }
      : s;
  });
  db.data.registerFetchedAt = fresh.fetchedAt;
  audit(db.data, "register_refreshed", { count: db.data.sources.length });
  await db.save();
}
export function report(state) {
  const month = today().slice(0, 7),
    spent = budgetTotal(state, month) / 1000000;
  return {
    reserve: state.reserve.length,
    daysRemaining: Math.floor(state.reserve.length / 7),
    critical: state.reserve.length < 14,
    activeAgencies: state.sources.filter((s) => !sourceFailures(s).length)
      .length,
    monthlyEUR: spent,
    budgetWarning: spent >= 20 ? "20" : spent >= 15 ? "15" : null,
    paused: state.paused,
    readinessDate: state.preview?.date || null,
    historyCoverage: state.historyCoverage || null,
  };
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2),
    remote = args.includes("--remote"),
    file =
      process.env.ENGINE_STATE_PATH || path.join(ROOT, ".private/engine.json");
  const db = await openState({ file, remote });
  let failure;
  try {
    if (args.includes("--import-history")) await importHistory(db);
    if (remote) {
      const { processCommands } = await import("./commands.mjs");
      await processCommands(db);
    }
    if (
      args.includes("--refresh-register") ||
      (remote &&
        (!db.data.registerFetchedAt ||
          Date.now() - Date.parse(db.data.registerFetchedAt) > 30 * 86400000))
    ) {
      try {
        await refreshRegister(db);
        delete db.data.registerRefreshError;
      } catch (e) {
        db.data.registerRefreshError = e.message;
        audit(db.data, "register_refresh_failed", { reason: e.message });
        if (
          !db.data.registerFetchedAt ||
          Date.now() - Date.parse(db.data.registerFetchedAt) > 35 * 86400000
        )
          throw e;
      }
    }
    if (args.includes("--maintain")) {
      await maintain(db, defaultDependencies, { force: !!db.data.forceRefill });
      db.data.forceRefill = false;
    }
    if (args.includes("--publish")) await publish(db, today());
    if (args.includes("--confirm-publication"))
      await confirmPublication(db, today());
    if (args.includes("--prepare")) await prepare(db, nextDay(today()));
  } catch (e) {
    failure = e;
    audit(db.data, "run_failed", { reason: e.message });
  } finally {
    const summary = report(db.data);
    if (summary.critical && !summary.paused && !failure)
      failure = new Error("CRITICAL_RESERVE_SHORTAGE");
    db.data.runs.push({
      at: new Date().toISOString(),
      ...summary,
      error: failure?.message,
    });
    db.data.runs = db.data.runs.slice(-100);
    await db.save();
    await db.close();
    console.log(JSON.stringify(summary));
    if (summary.critical)
      console.error("::warning::CRITICAL: Irish reserve below 14 properties");
    if (summary.budgetWarning)
      console.error(
        `::warning::Irish AI monthly budget reached EUR ${summary.budgetWarning}`,
      );
  }
  if (failure) {
    console.error(failure.message);
    process.exitCode = 1;
  }
}
