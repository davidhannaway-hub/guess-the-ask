import { chromium } from "@playwright/test";
import fs from "node:fs/promises";
import path from "node:path";
import http from "node:http";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
const root = path.resolve(fileURLToPath(new URL("../site/", import.meta.url)));
const fixture = JSON.parse(
  await fs.readFile(path.join(root, "houses/ie/latest.json"), "utf8"),
);
fixture.date = new Date().toLocaleDateString("en-CA", {
  timeZone: "Europe/Dublin",
});
const image = fixture.houses[0].img;
fixture.houses.forEach((h) => {
  h.img = "/" + image;
  h.imgs = ["/" + image + "?one", "/" + image + "?two", "/" + image + "?three"];
});
const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://localhost"),
      file = path.resolve(root, "." + url.pathname);
    if (!file.startsWith(root)) {
      res.writeHead(403).end();
      return;
    }
    const target = url.pathname === "/" ? path.join(root, "index.html") : file;
    const bytes = await fs.readFile(target);
    res.setHeader(
      "content-type",
      target.endsWith(".html")
        ? "text/html"
        : target.endsWith(".mjs")
          ? "text/javascript"
          : target.endsWith(".jpg")
            ? "image/jpeg"
            : "application/json",
    );
    res.end(bytes);
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}`;
fixture.houses.forEach((h) => {
  h.img = base + "/" + image;
  h.imgs = ["one", "two", "three"].map((q) => base + "/" + image + "?" + q);
});
const browser = await chromium.launch({
  headless: true,
  ...(process.platform === "win32" ? { channel: "msedge" } : {}),
});
try {
  for (const [name, viewport] of [
    ["desktop", { width: 1280, height: 900 }],
    ["mobile", { width: 390, height: 844 }],
  ]) {
    const context = await browser.newContext({
        viewport,
        hasTouch: name === "mobile",
        isMobile: name === "mobile",
      }),
      page = await context.newPage();
    await page.route("**/*", async (route) => {
      const url = route.request().url();
      if (/houses\/ie\/(?:latest|\d{4}-\d{2}-\d{2})\.json/.test(url))
        return route.fulfill({ json: fixture });
      if (url.startsWith(base)) return route.continue();
      return route.abort();
    });
    await page.goto(base + "/#ie");
    await page.locator("#knock").click();
    await page.locator("#play").waitFor({ state: "visible" });
    await page.waitForTimeout(1200);
    const before = Number(await page.locator("#secs").textContent());
    if (name === "desktop") await page.locator("#pnext").click();
    else {
      const box = await page.locator("#photo").boundingBox(),
        cdp = await context.newCDPSession(page);
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchStart",
        touchPoints: [
          { x: box.x + box.width * 0.8, y: box.y + box.height * 0.5 },
        ],
      });
      for (let i = 1; i <= 10; i++)
        await cdp.send("Input.dispatchTouchEvent", {
          type: "touchMove",
          touchPoints: [
            {
              x: box.x + box.width * (0.8 - 0.06 * i),
              y: box.y + box.height * 0.5,
            },
          ],
        });
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchEnd",
        touchPoints: [],
      });
    }
    await page.waitForTimeout(500);
    assert.match(await page.locator("#pcount").textContent(), /^2 \/ 3/);
    const after = Number(await page.locator("#secs").textContent());
    assert.ok(after <= before, `${name} timer reset`);
    assert.equal(await page.locator("#pdots .on").count(), 1);
    await page.waitForFunction(
      () => document.getElementById("pic").naturalWidth > 0,
    );
    await fs.mkdir(new URL("../.private/screenshots/", import.meta.url), {
      recursive: true,
    });
    await page.screenshot({
      path: fileURLToPath(
        new URL(`../.private/screenshots/${name}.png`, import.meta.url),
      ),
    });
    await page.goto(base + "/property-admin.html");
    assert.equal(await page.locator("#content").isHidden(), true);
    assert.equal(await page.locator("#token").getAttribute("type"), "password");
    const queued = [];
    await page.route("**/.netlify/functions/property-admin", async (route) => {
      assert.equal(
        route.request().headers().authorization,
        "Bearer " + "t".repeat(32),
      );
      if (route.request().method() === "POST") {
        queued.push(route.request().postDataJSON());
        return route.fulfill({ status: 202, json: { queued: true } });
      }
      return route.fulfill({
        json: {
          paused: true,
          ledger: [],
          sources: [],
          history: [],
          quarantine: [],
          runs: [],
          audit: [],
          reserve: [
            {
              id: "test",
              agencyId: "source",
              address: "<img src=x onerror=alert(1)>",
              price: 250000,
              quality: 95,
              excerpt: "A generous garden offering room to relax outside.",
              translation:
                "Your calendar has acquired a regular appointment with the lawnmower.",
              description: "Local test fixture only.",
              photos: fixture.houses[0].imgs.map((url, i) => ({
                url,
                role: ["exterior", "interior", "feature"][i],
              })),
            },
          ],
        },
      });
    });
    await page.locator("#token").fill("t".repeat(32));
    await page.locator("#login button").click();
    await page.locator("#content").waitFor({ state: "visible" });
    assert.equal(await page.locator("#properties article").count(), 1);
    assert.equal(await page.locator("#properties h2 img").count(), 0);
    await page
      .getByRole("button", { name: "Regenerate translation", exact: true })
      .click();
    await page.waitForFunction(() =>
      document.getElementById("status").textContent.startsWith("Queued"),
    );
    assert.equal(queued.at(-1).action, "regenerate");
    assert.equal(queued.at(-1).propertyId, "source:test");
    assert.equal(
      await page.evaluate(() => localStorage.getItem("PROPERTY_ADMIN_TOKEN")),
      null,
    );
    await page.screenshot({
      path: fileURLToPath(
        new URL(`../.private/screenshots/admin-${name}.png`, import.meta.url),
      ),
      fullPage: true,
    });
    console.log(
      `${name}: navigation, photo loading, timer continuity, admin login, escaping and command submission passed`,
    );
    await context.close();
  }
} finally {
  await browser.close();
  await new Promise((r) => server.close(r));
}
