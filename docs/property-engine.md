# Irish property content engine

Status: isolated implementation, disabled for production. No live sources or AI calls have been activated. The initial reserve is empty. This is not a completed go-live.

## Architecture

`scripts/engine/register.mjs` reads every page of the public PSRA Category B register, excludes employee/director duplicate records, records all 26 counties and rejects the named groups. The owner has authorised all non-excluded agencies as the discovery scope. This scope approval is distinct from verified content-reuse permission and affiliation checks. PSRA licensing does not establish residential inventory, website ownership, franchise independence or permission to republish.

`adapters.mjs` implements reusable, deterministic direct-agency JSON feed and JSON-LD/sitemap adapters. Neither scrapes portals nor asks AI to browse. An agency must have a verified mapping/adapter and explicit allowed hosts before extraction. No agency-specific live adapter has yet been qualified. JSON-LD intentionally fails closed when active status, one asking price or residential type is ambiguous. Many existing agency sites will need a dedicated adapter after permission and fixture review. Website discovery/enrichment of all national register entries is still outstanding; the initial register contains two researched website candidates, not 1,431 verified websites.

`network.mjs` uses HTTPS, explicit host allowlists, pinned public IPv4 DNS, bounded response sizes, per-host pacing, robots checks and no redirect following. Redirects require source configuration review. IPv6-only sites are deliberately unsupported. `photos.mjs` uses the existing Sharp dependency for decoding, dimensions, dark/empty filtering and 64-bit perceptual difference hashes. Only in-memory, resized previews reach the model; original images are never generated or substituted. Private previews retain verified source URLs. Public releases require verified rehosting permission and carry the selected photos as date-scoped, immutable, baseline JPEGs in the same commit as the game JSON.

`ai.mjs` makes bounded structured-output calls for generation and independent review, with no tool access. It treats listing text and image text as data. The prompt and JSON schema live alongside the code. Images and exact excerpts are checked again deterministically. Review uses a second call to the same model; this does not prove humour or safety. A representative real-content evaluation is required before activation. Manual edits also go through review and all mandatory validation.

`policy.mjs` checks factual provenance, explicit sale/asking price, location, content rights, three suitable photographs, exact excerpt, translation length, originality, scores and historical identity. Quality weights are 30/20/20/20/10 with minimum 85. Agency selection occurs before listing selection, weighted against prior representation. Daily selection requires seven agencies, at most three appearances per agency in seven days, no more than one Dublin property and at most two per other county. Type, settlement and price bands adjust weights. Order is shuffled. Missing settlement metadata limits urban/rural balancing and must be addressed in source adapters.

The reserve targets/caps at 49. It replenishes below 35, stops at 49 and reports critical below 14. These thresholds mean the reserve naturally ranges between replenishments; “exactly 49” is the refill target, not a constant after seven properties are consumed. Initial production publication requires a previously validated 49-property reserve. Daily status/image revalidation can reduce eligible stock. Failures are quarantined. No fallback to a prohibited source or static joke catalogue exists.

`state.mjs` holds private reserve, descriptions, previews, ledger, audits and publication intents. Local state is `.private/engine.json`, excluded from Git. Production uses the existing Netlify Blobs service in `property-engine-private`. The repository is PUBLIC: never commit private state, future games, credential values or permission documents. One serialized GitHub Actions worker is the sole production state writer. Both old and new workflows share `daily-houses` concurrency. Admin requests write immutable commands rather than modifying state directly. The installed Blobs version has no CAS writes: do not run additional remote writers, another repository's worker, or ad hoc production writer scripts. Local writers use an exclusive lock; after a crash, inspect the process before removing a stale lock.

Every paid request reserves its conservative maximum cost durably before contacting OpenAI. Unknown/failed calls retain that reservation; retries cannot silently reuse the same request key. Successful usage settles the reservation. Cached results avoid repeated requests. The hard cap is EUR 24/month, with EUR 15/20 warnings. The EUR 10 target is not yet demonstrated on live listings. Current configured model: `gpt-5.4-mini-2026-03-17`; standard pricing checked 2026-12-05 at https://developers.openai.com/api/docs/models/gpt-5.4-mini: USD 0.75/M input and USD 4.50/M output. Older mini models inspected were marked deprecated. Configure a conservative EUR/USD conversion ceiling that includes applicable tax/FX uplift. Pricing and conversion verification expire after 30 days; AI pauses until reverified. There are no gameplay-time model calls.

`pipeline.mjs` preserves existing games, keeps tomorrow's preview private and publishes today's seven only after revalidation. A private intent and consumed identities are saved before an atomic public file link. A retry reuses that intent and revalidates it. Git push is a separate failure boundary: a failed push leaves an intent that can be replayed. A public file already present is immutable, including legacy games. Publication does not claim successful deployment until the GitHub push completes. The front end loads game data from the existing GitHub path; Netlify is still needed for interface/function changes.

`backfill.mjs` recovers historical addresses from Git snapshots; existing image files provide hashes. All imported properties in the local audit now have an address or photo hash, with 12 lacking an address. This is stronger duplicate protection, not an absolute guarantee for a relisted property whose address spelling AND photographs change. A future stable Eircode feed will improve coverage.

## Private administration

`/property-admin.html` is a public login shell with no embedded game data. The server endpoint requires a high-entropy bearer token of at least 32 characters. Keep it only in the page's memory; no browser storage. The page has a restrictive CSP and no analytics that could capture private descriptions. GET shows reserve, scores, descriptions, photos, agencies, representation, failures, spend and audit records. POST queues pause/resume, replenish, approve/reject, edit/regenerate, photo reselection and source configuration. The scheduled worker applies commands; they are not immediate. Production approval is deliberately not exposed as an admin bypass. A rejected edit leaves the previous valid content unchanged.

Pause additionally writes an immediate private control flag checked before model spending and publication. Resume cannot erase a newer pause request. Quarantined properties can be reapproved only after live revalidation and the same mandatory checks. Manual rejection persists an identity exclusion. Publication confirmation runs only after a successful Git push; a reserved batch that changes before publication is abandoned and replaced without making its identities eligible again.

## Configuration and onboarding

Required GitHub environment `property-engine` secrets: `OPENAI_API_KEY`, `NETLIFY_SITE_ID`, `NETLIFY_AUTH_TOKEN`. Netlify function secret: `PROPERTY_ADMIN_TOKEN` (generate a random value; never paste credentials into source or chat). GitHub variables: `ENGINE_EUR_PER_USD_CEILING`, `ENGINE_RATE_VERIFIED_AT`; `IRISH_ENGINE_ENABLED` stays unset/false until approved cutover.

The implementation reuses Netlify Blobs but has not verified the account plan/quota or incremental storage/operation charges. Check these before remote bootstrap; no paid service has been introduced or purchased. GitHub Actions usage must also fit the existing plan. No Apify use is added for Ireland.

For each national register agency, verify the website against PSRA identity, document excluded-affiliate checks, coverage and platform. Obtain/verify a reuse grant covering description excerpts, photographs, AI analysis, preview hotlinking and public rehosting; record its evidence reference and expiry (or a review renewal date). Preserve actual permission documents outside the public repository. Set `permission.status=verified` and the corresponding permission booleans only when evidenced. `active=true` is rejected unless all source gates pass. Exclusion matching also checks legal names, website and recorded affiliations.

The local `onboard.mjs` tool supports `inspect PSRA_ID HTTPS_URL`, `configure PSRA_ID PRIVATE_CONFIG.json`, and `qualify PSRA_ID`. Inspection checks the public homepage for the exact PSRA licence and identifies a common platform; it grants no content rights and leaves the source inactive. Qualification requires permission evidence and a positive live extraction smoke test, alongside reviewed negative adapter fixtures. Kehoe's homepage was successfully checked against licence 001818; its WordPress platform was detected. REA Sothern's website remains a candidate requiring reconciliation of the older licence shown in the REA directory.

An `agency-json-feed` source needs `website`, `allowedHosts`, `imageHosts`, `feedURL`, `itemsPath` (optional), `mapping` and `adapterVerifiedAt`. Canonical input keys: id, url, address, locality, county, eircode, price (numeric), currency, priceKind=asking, status=active, tenure=sale, category=residential, type, beds, baths, sqm, ber, description, originalImages, settlement. Do not mark missing values as verified or map auction guide prices to asking prices. A JSON-LD source uses `extractionMethod=agency-jsonld`, `sitemapURL` and `listingPathPrefix`; supply a property sitemap, not a sitemap index. Verify fixtures for sold, sale-agreed, rentals, land and ambiguous prices before activating.

## Tests and shadow operation

Requires Node 24 (the existing legacy workflow can continue on Node 20).

```
npm ci --ignore-scripts
node --test tests/*.test.mjs
node tests/browser-check.mjs
node scripts/engine/bootstrap.mjs
node scripts/engine/pipeline.mjs --maintain --prepare
```

Local bootstrap is paused. Browser tests use Edge on Windows and Playwright Chromium elsewhere; install Chromium for non-Windows test hosts. They intercept remote traffic and use a local fixture; they do not send analytics or publish a game. The repeated test photograph is a test-only carousel fixture, never valid reserve content. Unit/shadow tests inject fake assessments and are not evidence of live humour/photo quality. Private screenshots stay under `.private/screenshots`.

Security audit: the direct Sharp decoder used by this engine was upgraded to 0.35.6 after high-severity decoder advisories. The legacy Hugging Face classifier still brings an older nested Sharp, and its installation dependency tree still reports tar advisories (three high-severity package findings in total). Compatible `npm audit fix` did not clear these. A major classifier upgrade was not forced because that can affect other markets. Resolve and regression-test that legacy dependency chain before claiming a clean repository security audit. Production runs of the new workflow install with lifecycle scripts disabled and never import the legacy classifier.

The local history importer and backfill have been run. Live AI, per-agency extraction contracts, private cloud persistence, deployed authentication and external failure recovery still require credentials and authorised test content.

## Go-live and rollback

1. Finish website/affiliation/permission onboarding and real adapter fixtures across a diverse set of agencies. With the conservative three-per-agency reserve cap, 49 properties require at least 17 active agencies.
2. Verify account costs and configure secrets. Merge only after reviewing the isolated change; keep `IRISH_ENGINE_ENABLED=false`.
3. Run the workflow manually with `bootstrap=true` to create private cloud state once. It imports Git history and stays paused. Configure sources through the authenticated dashboard.
4. Run the workflow manually with `shadow=true`, or enable `IRISH_ENGINE_SHADOW_ENABLED` for scheduled shadow runs. Keep `IRISH_ENGINE_ENABLED=false` and private production approval false. Shadow runs can source/evaluate and prepare private previews without disabling the legacy picker. Evaluate real photos/jokes and populate 49 validated properties. Confirm budget measurements, seven-agency selection, admin operations and failure recovery.
5. Obtain the user's initial production approval. Set the private `productionApproved` flag through a reviewed controlled migration, and set `IRISH_ENGINE_ENABLED=true` only at cutover. No automatic production-approval path is supplied.
6. Existing future Irish files from the legacy picker already exist. The new publisher intentionally refuses to overwrite them. After explicit cutover approval, handle only unpublished future files in a reviewed change; never alter today's or historical games. Until then tomorrow cannot be assumed to use the new engine.
7. Verify the complete public payload and Git push, then Netlify interface deployment. The existing schedules and unrelated markets remain in place.

Rollback: pause the engine, disable its repository variable and revert only engine/interface commits. Do not remove published game files or restore an older private budget ledger (that could permit duplicate spend). Restoring the legacy Irish publisher also restores its portal/static-joke sourcing, so requires the owner's decision; other markets continue independently. Retain private history and spent/unknown request reservations. Use GitHub workflow failure notifications and the dashboard for alerts; no external email/SMS service is configured.

## Outstanding completion work

National website discovery and platform-specific adapters; verified live reuse permissions; real-content humour/photo evaluation; first 49-property reserve; cloud credential configuration and cost verification; production approval migration/cutover; authenticated cloud integration and failure-recovery tests. The generic pipeline and private admin code are implemented and locally tested, but these outstanding items prevent a truthful production-ready claim.

### Nugent Auctioneers pilot

The `agency-nugent` adapter starts at Nugent’s own properties index and reads
the bounded first page. It accepts explicit For Sale entries only, verifies
the asking price against the detail page and uses original images from the
listing gallery on Nugent’s own host. It checks at most ten listing pages per
pull. Gallery sampling is bounded to twelve downloads; a varied sample is
passed to the existing photo assessor. A candidate that cannot produce an
exterior, interior and feature photo (exterior optional for apartments and
similar types) stays out of the reserve.

Use the adapter only for `psra-001503` with website `https://nugents.ie`,
and only after the existing approval, permissions and live qualification
gates are met. This pilot does not activate the source, seed the reserve or
change published games. Contact the source through the owner where needed to
confirm terms for recurring reuse, hotlinking and AI analysis.


### Public photo release gate

The automated publisher never exposes an agency image URL to players. It
re-fetches each selected image, confirms the selection still matches the
listing, then packages 21 independent, content-addressed, baseline JPEGs.
It decodes the complete saved files and rejects missing, unreadable, remote,
undersized or duplicated images before writing the game JSON. The production
workflow independently checks the exact staged files before pushing the day’s
JSON and image directory together. A shadow run cannot push a public game.
