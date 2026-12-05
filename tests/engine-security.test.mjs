import test from "node:test";
import assert from "node:assert/strict";
import { createHandler } from "../netlify/functions/property-admin.mjs";
import {
  emptyState,
  budgetTotal,
  reserveBudget,
} from "../scripts/engine/state.mjs";
import { callAI, PRICING } from "../scripts/engine/ai.mjs";

const memory = () => ({ data: emptyState(), save: async () => {} });
function environment(t, values) {
  const old = Object.fromEntries(
    Object.keys(values).map((k) => [k, process.env[k]]),
  );
  Object.assign(process.env, values);
  t.after(() => {
    for (const [k, v] of Object.entries(old)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });
}
function aiEnvironment(t) {
  environment(t, {
    OPENAI_API_KEY: "test-only-not-a-real-key",
    ENGINE_EUR_PER_USD_CEILING: "1",
    ENGINE_RATE_VERIFIED_AT: PRICING.checkedAt,
  });
  t.mock.method(Date, "now", () => Date.parse(PRICING.checkedAt) + 3600000);
}
const request = (body, headers = {}) =>
  new Request("https://guesstheask.com/.netlify/functions/property-admin", {
    method: "POST",
    headers: {
      authorization: "Bearer " + "x".repeat(32),
      "content-type": "application/json",
      ...headers,
    },
    body,
  });

test("unauthenticated dashboard requests cannot read private storage", async (t) => {
  environment(t, { PROPERTY_ADMIN_TOKEN: "x".repeat(32) });
  let calls = 0;
  const handler = createHandler(() => {
    calls++;
    throw new Error("must not access");
  });
  const r = await handler(
    new Request("https://guesstheask.com/.netlify/functions/property-admin"),
  );
  assert.equal(r.status, 401);
  assert.equal(calls, 0);
  assert.equal(r.headers.get("cache-control"), "private, no-store");
});
test("admin rejects cross-origin mutations, malformed shapes and oversized bodies", async (t) => {
  environment(t, { PROPERTY_ADMIN_TOKEN: "x".repeat(32) });
  const handler = createHandler(() => ({}));
  assert.equal(
    (
      await handler(
        request('{"action":"pause"}', { origin: "https://attacker.example" }),
      )
    ).status,
    403,
  );
  assert.equal((await handler(request("null"))).status, 400);
  assert.equal((await handler(request("[]"))).status, 400);
  assert.equal((await handler(request("x".repeat(40000)))).status, 413);
});
test("pause control is persisted before its audit command and never overwrites private state", async (t) => {
  environment(t, { PROPERTY_ADMIN_TOKEN: "x".repeat(32) });
  const writes = [];
  const handler = createHandler(() => ({
    setJSON: async (k, v) => writes.push({ k, v }),
  }));
  const r = await handler(request('{"action":"pause"}'));
  assert.equal(r.status, 202);
  assert.equal(writes[0].k, "control/pause");
  assert.match(writes[1].k, /^commands\//);
  assert.ok(writes.every((x) => x.k !== "state"));
});
test("admin view honours immediate pause and omits the model cache", async (t) => {
  environment(t, { PROPERTY_ADMIN_TOKEN: "x".repeat(32) });
  const handler = createHandler(() => ({
    get: async (k) =>
      k === "state"
        ? { ...emptyState(), paused: false, cache: { internal: "hidden" } }
        : { requestedAt: "now" },
  }));
  const r = await handler(
      new Request("https://guesstheask.com/.netlify/functions/property-admin", {
        headers: { authorization: "Bearer " + "x".repeat(32) },
      }),
    ),
    body = await r.json();
  assert.equal(body.paused, true);
  assert.equal(body.cache, undefined);
});
test("AI network failure retains its reserved ceiling and does not retry blindly", async (t) => {
  aiEnvironment(t);
  const d = memory();
  let requests = 0;
  const fetcher = async () => {
    requests++;
    assert.equal(d.data.ledger.length, 1);
    throw new Error("timeout");
  };
  await assert.rejects(
    callAI(d, "untrusted listing", [], { fetcher }),
    /timeout/,
  );
  assert.equal(d.data.ledger[0].status, "failed_or_unknown");
  assert.ok(d.data.ledger[0].reservedMicros > 0);
  await assert.rejects(
    callAI(d, "untrusted listing", [], { fetcher }),
    /already attempted/,
  );
  assert.equal(requests, 1);
});
test("AI cannot start when durable budget persistence fails", async (t) => {
  aiEnvironment(t);
  const d = memory();
  d.save = async () => {
    throw new Error("storage unavailable");
  };
  let requests = 0;
  await assert.rejects(
    callAI(d, "listing", [], {
      fetcher: async () => {
        requests++;
      },
    }),
    /storage unavailable/,
  );
  assert.equal(requests, 0);
});
test("AI usage settles the reservation and cache avoids duplicate billed requests", async (t) => {
  aiEnvironment(t);
  const d = memory();
  let requests = 0;
  const fetcher = async (_url, options) => {
    requests++;
    const body = JSON.parse(options.body);
    assert.equal(body.store, false);
    assert.equal(body.tools, undefined);
    assert.match(body.instructions, /untrusted DATA/);
    return {
      ok: true,
      json: async () => ({
        status: "completed",
        usage: { input_tokens: 100, output_tokens: 20 },
        output: [
          { content: [{ type: "output_text", text: '{"acceptable":false}' }] },
        ],
      }),
    };
  };
  assert.deepEqual(await callAI(d, "listing", [], { fetcher }), {
    acceptable: false,
  });
  await callAI(d, "listing", [], { fetcher });
  assert.equal(requests, 1);
  assert.equal(d.data.ledger[0].actualMicros, 165);
});
test("malformed negative API usage never reduces the charged reservation", async (t) => {
  aiEnvironment(t);
  const d = memory();
  await assert.rejects(
    callAI(d, "listing", [], {
      fetcher: async () => ({
        ok: true,
        json: async () => ({
          status: "completed",
          usage: { input_tokens: -100, output_tokens: 0 },
          output: [],
        }),
      }),
    }),
    /USAGE_MISSING/,
  );
  assert.equal(d.data.ledger[0].actualMicros, undefined);
});
test("the monthly budget rolls over while retaining prior-month expenditure", async () => {
  const d = memory();
  await reserveBudget(d, "last", 24000000, new Date("2026-11-30T12:00:00Z"));
  await reserveBudget(d, "next", 100, new Date("2026-12-01T12:00:00Z"));
  assert.equal(budgetTotal(d.data, "2026-11"), 24000000);
  assert.equal(budgetTotal(d.data, "2026-12"), 100);
});
