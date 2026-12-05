import { getStore } from "@netlify/blobs";
import { createHash, timingSafeEqual, randomUUID } from "node:crypto";

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json",
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    },
  });
export function authorised(header, secret) {
  if (!secret || secret.length < 32 || !header?.startsWith("Bearer "))
    return false;
  return timingSafeEqual(
    createHash("sha256").update(header.slice(7)).digest(),
    createHash("sha256").update(secret).digest(),
  );
}
export const createHandler =
  (storeFactory = getStore) =>
  async (request) => {
    if (
      !authorised(
        request.headers.get("authorization"),
        process.env.PROPERTY_ADMIN_TOKEN,
      )
    )
      return json({ error: "Unauthorised" }, 401);
    const store = storeFactory({
      name: "property-engine-private",
      consistency: "strong",
    });
    if (request.method === "GET") {
      const state = await store.get("state", { type: "json" });
      if (!state) return json({ error: "Engine not initialized" }, 503);
      const { cache, commands, ...visible } = state;
      if (await store.get("control/pause")) visible.paused = true;
      return json(visible);
    }
    if (request.method !== "POST")
      return json({ error: "Method not allowed" }, 405);
    const origin = request.headers.get("origin");
    if (origin && origin !== new URL(request.url).origin)
      return json({ error: "Origin rejected" }, 403);
    const chunks = [];
    let size = 0;
    if (request.body) {
      const reader = request.body.getReader();
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > 32768) {
          await reader.cancel();
          return json({ error: "Request too large" }, 413);
        }
        chunks.push(value);
      }
    }
    const raw = Buffer.concat(chunks).toString("utf8");
    let command;
    try {
      command = JSON.parse(raw);
    } catch {
      return json({ error: "Invalid JSON" }, 400);
    }
    if (
      !command ||
      typeof command !== "object" ||
      Array.isArray(command) ||
      ![
        "pause",
        "resume",
        "reject",
        "approve",
        "source",
        "edit",
        "regenerate",
        "photos",
        "replenish",
      ].includes(command.action)
    )
      return json({ error: "Unsupported command" }, 400);
    const id = `commands/${new Date().toISOString()}-${randomUUID()}`;
    if (command.action === "pause")
      await store.setJSON("control/pause", {
        requestedAt: new Date().toISOString(),
      });
    // Commands are immutable queue entries; the serialized worker is the sole state/budget writer.
    await store.setJSON(id, {
      ...command,
      requestedAt: new Date().toISOString(),
    });
    return json({ queued: true, id }, 202);
  };
export default createHandler();
