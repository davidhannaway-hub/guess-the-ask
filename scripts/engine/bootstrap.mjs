import fs from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { openState } from "./state.mjs";
import { importHistory } from "./pipeline.mjs";
import { backfillHistory } from "./backfill.mjs";
const root = fileURLToPath(new URL("../../", import.meta.url)),
  file = root + ".private/engine.json";
const db = await openState({ file });
try {
  const register = JSON.parse(
    await fs.readFile(root + "data/agency-register.json", "utf8"),
  );
  if (db.data.sources.length)
    throw new Error(
      "Already initialized; use register refresh to preserve approvals",
    );
  db.data.sources = register.agencies;
  db.data.registerFetchedAt = register.fetchedAt;
  await importHistory(db);
  await backfillHistory(db);
  await db.save();
  if (process.argv.includes("--remote")) {
    if (process.env.GITHUB_ACTIONS !== "true")
      throw new Error("Remote bootstrap requires the serialized workflow");
    const { getStore } = await import("@netlify/blobs");
    const store = getStore({
      name: "property-engine-private",
      siteID: process.env.NETLIFY_SITE_ID,
      token: process.env.NETLIFY_AUTH_TOKEN,
      consistency: "strong",
    });
    if (await store.get("state"))
      throw new Error("Remote state already exists; refusing overwrite");
    await store.setJSON("state", db.data);
  }
  console.log(
    JSON.stringify({
      sources: db.data.sources.length,
      history: db.data.history.length,
      coverage: db.data.historyCoverage,
      paused: true,
    }),
  );
} finally {
  await db.close();
}
