import fs from "node:fs/promises";
import path from "node:path";

export const emptyState = () => ({
  version: 1,
  paused: true,
  productionApproved: false,
  sources: [],
  reserve: [],
  history: [],
  quarantine: [],
  rejected: [],
  ledger: [],
  cache: {},
  runs: [],
  audit: [],
  games: {},
  commands: [],
});
export async function openState({ file, remote = false } = {}) {
  let store, data, lock;
  if (remote) {
    if (
      process.env.GITHUB_ACTIONS !== "true" ||
      !process.env.NETLIFY_SITE_ID ||
      !process.env.NETLIFY_AUTH_TOKEN
    )
      throw new Error(
        "Remote writer requires serialized GitHub workflow and Netlify credentials",
      );
    const { getStore } = await import("@netlify/blobs");
    store = getStore({
      name: "property-engine-private",
      siteID: process.env.NETLIFY_SITE_ID,
      token: process.env.NETLIFY_AUTH_TOKEN,
      consistency: "strong",
    });
    data = await store.get("state", { type: "json" });
    if (!data)
      throw new Error(
        "Private state not initialized; explicit bootstrap required",
      );
  } else {
    if (!file) throw new Error("Private state path required");
    await fs.mkdir(path.dirname(file), { recursive: true });
    lock = await fs.open(file + ".lock", "wx");
    try {
      data = JSON.parse(await fs.readFile(file, "utf8"));
    } catch (e) {
      if (e.code !== "ENOENT") {
        await lock.close();
        await fs.unlink(file + ".lock");
        throw e;
      }
      data = emptyState();
    }
  }
  if (data.version !== 1) {
    if (lock) {
      await lock.close();
      await fs.unlink(file + ".lock");
    }
    throw new Error("Unsupported private state version");
  }
  let queue = Promise.resolve();
  return {
    data,
    store,
    async assertNotPaused() {
      if (data.paused || (store && (await store.get("control/pause"))))
        throw new Error("AUTOMATION_PAUSED");
    },
    save() {
      const snapshot = JSON.stringify(data);
      const work = queue.then(async () => {
        if (store) await store.set("state", snapshot);
        else {
          await fs.writeFile(file + ".tmp", snapshot, { mode: 0o600 });
          await fs.rename(file + ".tmp", file);
        }
      });
      queue = work;
      return work;
    },
    async close() {
      try {
        await queue;
      } finally {
        if (lock) {
          await lock.close();
          await fs.unlink(file + ".lock");
        }
      }
    },
  };
}
export function audit(state, action, details = {}) {
  state.audit.push({ at: new Date().toISOString(), action, ...details });
}
export function budgetTotal(state, month) {
  return state.ledger
    .filter((x) => x.month === month)
    .reduce((sum, x) => sum + (x.actualMicros ?? x.reservedMicros), 0);
}
export async function reserveBudget(db, key, ceilingMicros, now = new Date()) {
  // Single writer + durable write BEFORE networking. Failed/unknown calls retain their ceiling.
  if (!Number.isSafeInteger(ceilingMicros) || ceilingMicros <= 0)
    throw new Error("Invalid cost ceiling");
  const month = now
    .toLocaleDateString("en-CA", { timeZone: "Europe/Dublin" })
    .slice(0, 7);
  if (db.data.ledger.some((x) => x.key === key))
    throw new Error("Request already attempted; no automatic double charge");
  if (budgetTotal(db.data, month) + ceilingMicros > 24000000)
    throw new Error("AI_BUDGET_LIMIT");
  const entry = {
    key,
    month,
    reservedMicros: ceilingMicros,
    status: "reserved",
    at: now.toISOString(),
  };
  db.data.ledger.push(entry);
  await db.save();
  return entry;
}
