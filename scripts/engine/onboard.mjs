import fs from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { openState, audit } from "./state.mjs";
import { sourceFailures, excluded, factualFailures } from "./policy.mjs";
import { getSource } from "./network.mjs";
import { discover } from "./adapters.mjs";

// Website ownership verification uses the PSRA licence, not fuzzy company-name guessing.
// It verifies public identity only. It cannot grant photograph/description rights.
export async function inspectWebsite(agency, url, get = getSource) {
  const parsed = new URL(url);
  if (parsed.protocol !== "https:" || excluded(url))
    throw new Error("EXCLUDED_OR_INSECURE_WEBSITE");
  const response = await get(parsed.origin, [parsed.hostname]);
  if (!/text\/html/.test(response.headers["content-type"] || ""))
    throw new Error("WEBSITE_NOT_HTML");
  const html = response.bytes.toString("utf8"),
    visible = html
      .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "")
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ");
  const licenceMatch = new RegExp(
    `(?:PSR[A]?|licen[cs]e)[^0-9]{0,40}${agency.licence}(?![0-9])`,
    "i",
  ).test(visible);
  const platform = /propertypal/i.test(html)
    ? "PropertyPal"
    : /wp-content|wp-includes/i.test(html)
      ? "WordPress"
      : /webflow/i.test(html)
        ? "Webflow"
        : /squarespace/i.test(html)
          ? "Squarespace"
          : "unknown";
  return {
    website: parsed.origin,
    websiteEvidence: parsed.origin,
    websiteCheckedAt: new Date().toISOString(),
    websiteLicenceMatched: licenceMatch,
    platform,
    active: false,
    reviewRequired: !licenceMatch,
    permission: agency.permission || { status: "pending" },
  };
}
export async function qualifyAdapter(source, discoverer = discover) {
  const errors = sourceFailures({ ...source, active: true });
  if (errors.length) throw new Error(errors.join(","));
  const candidates = await discoverer(
    { ...source, adapterVerifiedAt: new Date().toISOString() },
    3,
  );
  if (!candidates.length) throw new Error("NO_QUALIFYING_ADAPTER_FIXTURE");
  for (const p of candidates) {
    const failures = factualFailures(p, { ...source, active: true });
    if (failures.length) throw new Error(failures.join(","));
  }
  // This smoke check complements, not replaces, saved positive/negative adapter fixtures.
  return {
    adapterVerifiedAt: new Date().toISOString(),
    sampleCount: candidates.length,
    extractionMethod: source.extractionMethod,
  };
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [action, id, arg] = process.argv.slice(2),
    root = fileURLToPath(new URL("../../", import.meta.url));
  const db = await openState({
    file: process.env.ENGINE_STATE_PATH || root + ".private/engine.json",
  });
  try {
    const agency = db.data.sources.find((s) => s.id === id);
    if (!agency) throw new Error("AGENCY_NOT_IN_PSRA_REGISTER");
    if (action === "inspect") {
      const findings = await inspectWebsite(agency, arg);
      Object.assign(agency, findings);
      audit(db.data, "website_inspected", {
        agencyId: id,
        licenceMatched: findings.websiteLicenceMatched,
      });
      await db.save();
      console.log(JSON.stringify(findings));
    } else if (action === "configure") {
      const proposed = JSON.parse(await fs.readFile(arg, "utf8"));
      const source = {
        ...agency,
        ...proposed,
        id: agency.id,
        legalName: agency.legalName,
        registerStatus: agency.registerStatus,
        active: false,
      };
      if (proposed.active) throw new Error("CONFIGURE_INACTIVE_FIRST");
      Object.assign(agency, source);
      await db.save();
      console.log(
        "Saved inactive source configuration; no rights granted by this operation.",
      );
    } else if (action === "qualify") {
      const result = await qualifyAdapter({ ...agency, active: true });
      Object.assign(agency, result);
      audit(db.data, "adapter_qualified", { agencyId: id, ...result });
      await db.save();
      console.log(JSON.stringify(result));
    } else
      throw new Error(
        "Usage: onboard.mjs inspect PSRA_ID HTTPS_URL | configure PSRA_ID PRIVATE_CONFIG.json | qualify PSRA_ID",
      );
  } finally {
    await db.close();
  }
}
