import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { openState } from "./state.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
export async function backfillHistory(db) {
  const commits = execFileSync(
    "git",
    ["log", "--format=%H", "--", "data/pool-ie.json", "data/sample-ie.json"],
    { cwd: root, encoding: "utf8" },
  )
    .trim()
    .split("\n");
  for (const commit of commits) {
    if (!/^[a-f0-9]{40}$/.test(commit)) continue;
    for (const file of ["data/pool-ie.json", "data/sample-ie.json"]) {
      let rows;
      try {
        rows = JSON.parse(
          execFileSync("git", ["show", `${commit}:${file}`], {
            cwd: root,
            encoding: "utf8",
            maxBuffer: 10_000_000,
            stdio: ["ignore", "pipe", "ignore"],
          }),
        );
      } catch {
        continue;
      }
      if (!Array.isArray(rows)) continue;
      const byID = new Map(rows.map((p) => [String(p.id), p]));
      for (const old of db.data.history.filter((h) => h.legacy && !h.address)) {
        const row = byID.get(String(old.id));
        if (!row?.address) continue;
        old.address = row.address;
        old.county = row.county;
        old.eircode = row.postcode || null;
        old.identityEvidence = `git:${commit}:${file}`;
      }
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
  return db.data.historyCoverage;
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const db = await openState({ file: root + ".private/engine.json" });
  try {
    console.log(JSON.stringify(await backfillHistory(db)));
  } finally {
    await db.close();
  }
}
