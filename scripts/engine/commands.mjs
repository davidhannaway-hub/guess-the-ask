import { audit } from "./state.mjs";
import { validate, sourceFailures } from "./policy.mjs";
import { revalidate } from "./adapters.mjs";
import { candidatePhotos, verifySelected } from "./photos.mjs";
import { enrich, callAI } from "./ai.mjs";

export async function processCommands(
  db,
  deps = { revalidate, candidatePhotos, verifySelected, enrich, callAI },
) {
  const { blobs } = await db.store.list({ prefix: "commands/" });
  for (const blob of blobs.sort((a, b) => a.key.localeCompare(b.key))) {
    if (db.data.commands.includes(blob.key)) {
      await db.store.delete(blob.key);
      continue;
    }
    const command = await db.store.get(blob.key, { type: "json" }),
      matches = (p) => p && p.agencyId + ":" + p.id === command.propertyId,
      p =
        db.data.reserve.find(matches) ||
        db.data.quarantine.find((q) => matches(q.property))?.property;
    try {
      if (command.action === "pause") db.data.paused = true;
      else if (command.action === "resume") {
        const pending = await db.store.get("control/pause", { type: "json" });
        if (
          pending &&
          Date.parse(pending.requestedAt) > Date.parse(command.requestedAt)
        )
          throw new Error("RESUME_SUPERSEDED_BY_LATER_PAUSE");
        await db.store.delete("control/pause");
        db.data.paused = false;
      } else if (command.action === "replenish") db.data.forceRefill = true;
      else if (command.action === "reject") {
        if (!p) throw new Error("PROPERTY_NOT_FOUND");
        db.data.reserve = db.data.reserve.filter((x) => x !== p);
        db.data.quarantine = db.data.quarantine.filter(
          (q) => !matches(q.property),
        );
        db.data.quarantine.push({
          property: p,
          reasons: ["manual_rejection"],
          at: new Date().toISOString(),
        });
        db.data.rejected ??= [];
        db.data.rejected.push({
          id: p.id,
          agencyId: p.agencyId,
          url: p.url,
          address: p.address,
          county: p.county,
          eircode: p.eircode,
        });
      } else if (command.action === "approve") {
        if (!p) throw new Error("PROPERTY_NOT_FOUND");
        const source = db.data.sources.find((s) => s.id === p.agencyId),
          fresh = await deps.verifySelected(
            await deps.revalidate(p, source),
            source,
          );
        const result = validate(fresh, source, [
          ...db.data.history,
          ...db.data.reserve.filter((x) => x !== p),
        ]);
        if (!result.ok) throw new Error(result.failures.join(","));
        if (!db.data.reserve.includes(p)) {
          if (db.data.reserve.length >= 49) throw new Error("RESERVE_FULL");
          db.data.reserve.push({ ...fresh, quality: result.score });
        } else Object.assign(p, fresh, { quality: result.score });
        db.data.quarantine = db.data.quarantine.filter(
          (q) => !matches(q.property),
        );
        db.data.rejected = (db.data.rejected || []).filter((x) => !matches(x));
      } else if (command.action === "source") {
        const s = db.data.sources.find((s) => s.id === command.source?.id);
        if (!s) throw new Error("SOURCE_NOT_IN_REGISTER");
        const update = {
          ...s,
          ...command.source,
          id: s.id,
          registerStatus: s.registerStatus,
          legalName: s.legalName,
        };
        if (update.active && sourceFailures(update).length)
          throw new Error(sourceFailures(update).join(","));
        Object.assign(s, update);
      } else if (["edit", "regenerate", "photos"].includes(command.action)) {
        if (!p) throw new Error("PROPERTY_NOT_FOUND");
        const source = db.data.sources.find((s) => s.id === p.agencyId),
          fresh = await deps.revalidate(p, source),
          photos = await deps.candidatePhotos(fresh, source);
        let updated;
        if (command.action === "regenerate")
          updated = await deps.enrich(
            db,
            { ...fresh, revision: blob.key },
            photos,
          );
        else {
          const urls =
            command.action === "photos"
              ? command.photoURLs
              : p.photos.map((x) => x.url);
          if (
            !Array.isArray(urls) ||
            urls.length !== 3 ||
            new Set(urls).size !== 3 ||
            urls.some((u) => !photos.some((x) => x.url === u))
          )
            throw new Error("INVALID_PHOTO_SELECTION");
          const selected = urls.map((url, i) => ({
            index: photos.findIndex((x) => x.url === url),
            role: ["exterior", "interior", "feature"][i],
            suitable: true,
          }));
          const proposal = {
            excerpt: p.excerpt,
            translation:
              command.action === "edit"
                ? String(command.translation || "")
                : p.translation,
            selected,
          };
          const review = await deps.callAI(
            db,
            JSON.stringify({
              description: fresh.description.slice(0, 12000),
              proposal,
            }),
            photos,
            { review: true },
          );
          if (
            !review.acceptable ||
            review.translation !== proposal.translation ||
            review.excerpt !== proposal.excerpt ||
            JSON.stringify(review.selected) !== JSON.stringify(selected)
          )
            throw new Error("MANUAL_CHANGE_REVIEW_FAILED");
          updated = {
            ...fresh,
            ...proposal,
            assessment: review.assessment,
            photos: selected.map((s) => {
              const { preview, ...photo } = photos[s.index];
              return { ...photo, role: s.role, suitable: true };
            }),
          };
        }
        const check = validate(updated, source, [
          ...db.data.history,
          ...db.data.reserve.filter((x) => x !== p),
        ]);
        if (!check.ok) throw new Error(check.failures.join(","));
        Object.assign(p, updated, { quality: check.score });
      } else throw new Error("UNSUPPORTED_COMMAND");
      audit(db.data, "admin_command", {
        id: blob.key,
        actionName: command.action,
        status: "applied",
      });
    } catch (e) {
      audit(db.data, "admin_command", {
        id: blob.key,
        actionName: command.action,
        status: "rejected",
        reason: e.message,
      });
    }
    db.data.commands.push(blob.key);
    await db.save();
    await db.store.delete(blob.key);
  }
}
