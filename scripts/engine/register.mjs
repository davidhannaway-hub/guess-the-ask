import fs from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { COUNTIES, excluded } from "./policy.mjs";

export const REGISTER_URL =
  "https://www.psr.ie/psra-registers/register-of-licensed-property-services-providers/";
const decode = (s) =>
  String(s ?? "")
    .replace(/<[^>]*>/g, " ")
    .replaceAll("&quot;", '"')
    .replaceAll("&#039;", "'")
    .replaceAll("&amp;", "&")
    .replaceAll("&nbsp;", " ")
    .replace(/\s+/g, " ")
    .trim();
export function compile(rows) {
  const agencies = new Map();
  for (const raw of rows) {
    const r = raw.map(decode),
      licence = r[6];
    if (!/^\d{6}$/.test(licence) || !r[12].includes("[B]")) continue;
    const name = r[9] || r[7],
      blocked = excluded(`${name} ${r[7]}`),
      suspended = /SUSPENDED|NOT CURRENTLY AUTHORISED/i.test(
        `${r[7]} ${r[13]}`,
      );
    agencies.set(licence, {
      id: `psra-${licence}`,
      licence,
      name,
      legalName: r[7],
      registeredCounty: r[5],
      registeredAddress: r[8],
      countyCoverage: [],
      licenceExpiry: r[11],
      registerStatus: blocked
        ? "excluded"
        : suspended
          ? "suspended"
          : "eligible",
      website: null,
      affiliations: [],
      affiliationChecked: false,
      ownerApproved: !blocked && !suspended,
      permission: { status: "pending" },
      extractionMethod: null,
      active: false,
      reliability: { successes: 0, failures: 0 },
      selectionCount: 0,
    });
  }
  return [...agencies.values()].sort(
    (a, b) =>
      a.registeredCounty.localeCompare(b.registeredCounty) ||
      a.name.localeCompare(b.name),
  );
}
export async function fetchRegister(fetcher = fetch) {
  const page = await fetcher(REGISTER_URL, {
    signal: AbortSignal.timeout(30000),
  });
  if (!page.ok) throw new Error(`PSRA HTTP ${page.status}`);
  const html = await page.text(),
    match = html.match(/id="table_1_desc"\s+value='([^']+)'/),
    nonce = html.match(
      /id="wdtNonceFrontendServerSide_3"[^>]+value="([^"]+)/,
    )?.[1];
  if (!match || !nonce)
    throw new Error("PSRA table changed; do not replace existing register");
  const config = JSON.parse(decode(match[1])),
    endpoint = config.dataTableParams.ajax.url;
  if (new URL(endpoint).origin !== new URL(REGISTER_URL).origin)
    throw new Error("Unexpected register endpoint");
  const rows = [];
  let total = Infinity;
  for (let start = 0; start < total; start += 100) {
    const body = new URLSearchParams({
      draw: String(start / 100 + 1),
      start: String(start),
      length: "100",
      wdtNonce: nonce,
      "search[value]": "",
      "search[regex]": "false",
    });
    config.dataTableParams.columnDefs.forEach((c, i) => {
      for (const [k, v] of Object.entries({
        data: i,
        name: c.name,
        searchable: "true",
        orderable: "false",
        "search][value": "",
        "search][regex": "false",
      }))
        body.set(`columns[${i}][${k}]`, String(v));
    });
    const response = await fetcher(endpoint, {
      method: "POST",
      body,
      signal: AbortSignal.timeout(30000),
    });
    if (!response.ok) throw new Error(`PSRA page HTTP ${response.status}`);
    const data = await response.json();
    total = Number(data.recordsTotal ?? data.iTotalRecords);
    const batch = data.data ?? data.aaData;
    if (
      !Number.isInteger(total) ||
      total > 20000 ||
      !Array.isArray(batch) ||
      (!batch.length && start < total)
    )
      throw new Error("Incomplete PSRA response");
    rows.push(...batch);
    if (start + 100 < total) await new Promise((r) => setTimeout(r, 350));
  }
  if (rows.length !== total) throw new Error("Incomplete PSRA pagination");
  const agencies = compile(rows),
    missing = COUNTIES.filter(
      (c) => !agencies.some((a) => a.registeredCounty === c),
    );
  if (missing.length)
    throw new Error(`Register missing counties: ${missing.join(", ")}`);
  return {
    source: REGISTER_URL,
    fetchedAt: new Date().toISOString(),
    rawRowCount: rows.length,
    agencies,
  };
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const out = process.argv[2];
  if (!out)
    throw new Error("Usage: node scripts/engine/register.mjs OUTPUT.json");
  const result = await fetchRegister();
  await fs.writeFile(out, JSON.stringify(result, null, 2));
  console.log(
    JSON.stringify({
      agencies: result.agencies.length,
      eligible: result.agencies.filter((a) => a.registerStatus === "eligible")
        .length,
      counties: 26,
      output: out,
    }),
  );
}
