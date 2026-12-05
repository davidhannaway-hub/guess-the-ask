import fs from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import sharp from "sharp";

const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const safeDate = (date) => /^\d{4}-\d{2}-\d{2}$/.test(date || "");
const prefixFor = (date) => `img/ie/${date}/`;
const fileFor = (root, relative) => path.join(root, "site", relative);

export async function assertIrishGallery(game, root) {
  if (
    game?.country !== "ie" ||
    !safeDate(game.date) ||
    !Array.isArray(game.houses) ||
    game.houses.length !== 7
  )
    throw new Error("IRISH_GALLERY_EXPECTS_SEVEN_ROUNDS");
  const prefix = prefixFor(game.date);
  const names = new Set(),
    hashes = new Set();
  for (const [i, h] of game.houses.entries()) {
    if (!Array.isArray(h.imgs) || h.imgs.length !== 3 || h.imgs[0] !== h.img)
      throw new Error(`IRISH_GALLERY_ROUND_${i + 1}_REQUIRES_THREE_PHOTOS`);
    for (const relative of h.imgs) {
      if (
        typeof relative !== "string" ||
        !relative.startsWith(prefix) ||
        !/^[a-z0-9-]+\.jpg$/.test(relative.slice(prefix.length)) ||
        names.has(relative)
      )
        throw new Error(
          `IRISH_GALLERY_ROUND_${i + 1}_MUST_USE_UNIQUE_BUNDLED_JPEGS`,
        );
      names.add(relative);
      const file = fileFor(root, relative);
      const stat = await fs.lstat(file).catch(() => null);
      if (!stat?.isFile() || stat.size === 0 || stat.size > 2_500_000)
        throw new Error(
          `IRISH_GALLERY_ROUND_${i + 1}_PHOTO_MISSING_OR_INVALID`,
        );
      const bytes = await fs.readFile(file);
      try {
        const image = sharp(bytes, {
          limitInputPixels: 4_000_000,
          failOn: "warning",
        });
        const meta = await image.metadata();
        if (
          meta.format !== "jpeg" ||
          meta.isProgressive ||
          Math.max(meta.width || 0, meta.height || 0) < 800
        )
          throw new Error("unexpected JPEG format");
        await image.raw().toBuffer(); // Decode the entire image, not just its header.
      } catch {
        throw new Error(`IRISH_GALLERY_ROUND_${i + 1}_PHOTO_DECODE_FAILED`);
      }
      const hash = sha(bytes);
      if (hashes.has(hash))
        throw new Error("IRISH_GALLERY_REPEATED_PHOTO_BYTES");
      hashes.add(hash);
    }
  }
  return names.size;
}

export async function bundleIrishGallery(game, root, readPhoto) {
  if (
    game?.country !== "ie" ||
    !safeDate(game.date) ||
    game.houses?.length !== 7
  )
    throw new Error("IRISH_GALLERY_EXPECTS_SEVEN_ROUNDS");
  const prefix = prefixFor(game.date);
  const pending = new Map(),
    houses = [];
  for (const [i, h] of game.houses.entries()) {
    if (!Array.isArray(h.imgs) || h.imgs.length !== 3)
      throw new Error("IRISH_GALLERY_REQUIRES_THREE_PHOTOS");
    const imgs = [];
    for (let j = 0; j < 3; j++) {
      const input = await readPhoto(i, j);
      const bytes = await sharp(input, {
        limitInputPixels: 40_000_000,
        failOn: "warning",
      })
        .rotate()
        .resize({
          width: 1100,
          height: 1100,
          fit: "inside",
          withoutEnlargement: true,
        })
        .flatten({ background: "#ffffff" })
        .jpeg({ quality: 78, progressive: false })
        .toBuffer();
      const relative =
        prefix + `round-${i + 1}-${j + 1}-${sha(bytes).slice(0, 20)}.jpg`;
      imgs.push(relative);
      pending.set(relative, bytes);
    }
    houses.push({ ...h, img: imgs[0], imgs });
  }
  await fs.mkdir(fileFor(root, prefix), { recursive: true });
  for (const [relative, bytes] of pending) {
    const file = fileFor(root, relative);
    try {
      await fs.writeFile(file, bytes, { flag: "wx" });
    } catch (e) {
      if (e.code !== "EEXIST" || !(await fs.readFile(file)).equals(bytes))
        throw e;
    }
  }
  const bundled = { ...game, houses };
  await assertIrishGallery(bundled, root);
  return bundled;
}
