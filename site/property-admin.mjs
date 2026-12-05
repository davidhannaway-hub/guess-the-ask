let token = "";
const $ = (id) => document.getElementById(id),
  status = (text) => ($("status").textContent = text);
async function api(command) {
  const r = await fetch("/.netlify/functions/property-admin", {
    method: command ? "POST" : "GET",
    headers: {
      authorization: "Bearer " + token,
      ...(command ? { "content-type": "application/json" } : {}),
    },
    ...(command ? { body: JSON.stringify(command) } : {}),
  });
  const data = await r.json();
  if (!r.ok) throw new Error(data.error || "Request failed");
  return data;
}
async function queue(command) {
  try {
    await api(command);
    status(
      command.action === "pause"
        ? "Pause requested. Spending and publication are now blocked."
        : "Queued. The next worker run will validate and apply this change.",
    );
  } catch (e) {
    status(e.message);
  }
}
async function refresh() {
  try {
    const s = await api();
    $("content").hidden = false;
    $("login").hidden = true;
    const month = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Europe/Dublin",
      year: "numeric",
      month: "2-digit",
    }).format(new Date());
    const spent =
      s.ledger
        .filter((x) => x.month === month)
        .reduce((a, x) => a + (x.actualMicros ?? x.reservedMicros), 0) / 1e6;
    $("overview").textContent =
      `Reserve: ${s.reserve.length}/49 · ${Math.floor(s.reserve.length / 7)} days · ${s.paused ? "Paused" : "Running"} · This month: €${spent.toFixed(2)} · Preview: ${s.preview?.date || "Not ready"}`;
    $("agencies").textContent = JSON.stringify(
      s.sources.map((x) => ({
        ...x,
        publishedCount: s.history.filter(
          (h) => h.agencyId === x.id && h.published !== false,
        ).length,
      })),
      null,
      2,
    );
    $("quarantine").textContent = JSON.stringify(s.quarantine, null, 2);
    $("history").textContent = JSON.stringify(
      { runs: s.runs, audit: s.audit.slice(-100) },
      null,
      2,
    );
    $("properties").replaceChildren();
    const records = [
      ...s.reserve.map((p) => ({ property: p, label: "Approved" })),
      ...s.quarantine
        .filter((q) => q.property)
        .map((q) => ({
          property: q.property,
          label: "Quarantined: " + (q.reasons || []).join(", "),
        })),
    ];
    const displayed = new Set();
    for (const record of records) {
      const p = record.property,
        key = p.agencyId + ":" + p.id;
      if (displayed.has(key)) continue;
      displayed.add(key);
      const card = document.createElement("article"),
        title = document.createElement("h2");
      title.textContent = `${p.address || "Unknown address"} · ${Number.isFinite(p.price) ? "€" + p.price.toLocaleString() : "Unverified price"} · ${record.label} · Quality ${p.quality ?? "pending"}`;
      card.append(title);
      const images = document.createElement("div");
      images.className = "photos";
      for (const photo of p.photos || []) {
        const im = document.createElement("img");
        im.src = photo.url;
        im.alt = photo.role;
        im.referrerPolicy = "no-referrer";
        images.append(im);
      }
      card.append(images);
      const quote = document.createElement("p");
      quote.textContent = p.excerpt;
      card.append(quote);
      const tr = document.createElement("textarea");
      tr.value = p.translation;
      tr.setAttribute("aria-label", "Translation");
      card.append(tr);
      for (const [label, action] of [
        ["Approve", "approve"],
        ["Reject", "reject"],
        ["Regenerate translation", "regenerate"],
        ["Save translation for review", "edit"],
      ]) {
        const b = document.createElement("button");
        b.textContent = label;
        b.onclick = () =>
          queue({
            action,
            propertyId: p.agencyId + ":" + p.id,
            ...(action === "edit" ? { translation: tr.value } : {}),
          });
        card.append(b);
      }
      const photoInput = document.createElement("textarea");
      photoInput.value = (p.photos || []).map((x) => x.url).join("\n");
      photoInput.setAttribute(
        "aria-label",
        "Three photograph URLs, exterior first",
      );
      card.append(photoInput);
      const photoSave = document.createElement("button");
      photoSave.textContent = "Review photograph selection";
      photoSave.onclick = () =>
        queue({
          action: "photos",
          propertyId: p.agencyId + ":" + p.id,
          photoURLs: photoInput.value
            .split(/\r?\n/)
            .map((x) => x.trim())
            .filter(Boolean),
        });
      card.append(photoSave);
      const details = document.createElement("details"),
        summary = document.createElement("summary"),
        text = document.createElement("p");
      summary.textContent = "Original description";
      text.textContent = p.description;
      details.append(summary, text);
      card.append(details);
      $("properties").append(card);
    }
    status(
      s.reserve.length < 14
        ? "Critical: fewer than 14 approved properties."
        : "Connected.",
    );
  } catch (e) {
    status(e.message);
  }
}
$("login").onsubmit = (e) => {
  e.preventDefault();
  token = $("token").value;
  $("token").value = "";
  refresh();
};
$("refresh").onclick = refresh;
$("logout").onclick = () => {
  token = "";
  location.reload();
};
document
  .querySelectorAll("[data-command]")
  .forEach((b) => (b.onclick = () => queue({ action: b.dataset.command })));
$("source-save").onclick = () => {
  try {
    queue({ action: "source", source: JSON.parse($("source").value) });
  } catch {
    status("Invalid source JSON");
  }
};
