import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import {
  assertIrishGallery,
  bundleIrishGallery,
} from "../scripts/engine/gallery-release.mjs";

const day = "2026-12-06";
const fake = {
  country: "ie",
  date: day,
  houses: Array.from({ length: 7 }, (_, i) => ({
    id: String(i),
    imgs: Array.from(
      { length: 3 },
      (_, j) => `https://test.example/${i}/${j}.jpg`,
    ),
  })),
};
const photo = (i, j) =>
  sharp({
    create: {
      width: 900,
      height: 600,
      channels: 3,
      background: { r: i * 30 + 20, g: j * 80 + 20, b: i * 13 + j * 17 + 10 },
    },
  })
    .png()
    .toBuffer();
test("only complete, decodable bundled galleries can pass release", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "gta-gallery-"));
  try {
    await assert.rejects(
      assertIrishGallery(fake, root),
      /REQUIRES_THREE_PHOTOS/,
    );
    const game = await bundleIrishGallery(fake, root, photo);
    assert.equal(await assertIrishGallery(game, root), 21);
    const bad = structuredClone(game);
    bad.houses[0].imgs[1] = "https://test.example/broken.jpg";
    await assert.rejects(
      assertIrishGallery(bad, root),
      /MUST_USE_UNIQUE_BUNDLED_JPEGS/,
    );
    const img = path.join(root, "site", game.houses[4].img);
    await fs.unlink(img);
    await assert.rejects(
      assertIrishGallery(game, root),
      /ROUND_5_PHOTO_MISSING_OR_INVALID/,
    );
    await fs.writeFile(img, "not a JPEG");
    await assert.rejects(
      assertIrishGallery(game, root),
      /ROUND_5_PHOTO_DECODE_FAILED/,
    );
    await fs.copyFile(path.join(root, "site", game.houses[0].img), img);
    await assert.rejects(
      assertIrishGallery(game, root),
      /REPEATED_PHOTO_BYTES/,
    );
  } finally {
    await fs.rm(root, { force: true, recursive: true });
  }
});
