import sharp from "sharp";
import { getSource } from "./network.mjs";
import { hamming } from "./policy.mjs";

export async function inspectPhoto(bytes, url, contentType) {
  const image = sharp(bytes, { limitInputPixels: 40000000, failOn: "warning" }),
    meta = await image.metadata();
  if (
    !["jpeg", "png", "webp"].includes(meta.format) ||
    Math.max(meta.width || 0, meta.height || 0) < 800 ||
    (meta.pages || 1) > 1
  )
    throw new Error("PHOTO_FORMAT_OR_RESOLUTION");
  const pixels = await image
    .clone()
    .rotate()
    .resize(9, 8, { fit: "fill" })
    .greyscale()
    .raw()
    .toBuffer();
  let bits = 0n;
  for (let y = 0; y < 8; y++)
    for (let x = 0; x < 8; x++)
      bits = (bits << 1n) | BigInt(pixels[y * 9 + x] > pixels[y * 9 + x + 1]);
  const stats = await image.clone().stats();
  if (stats.channels.every((c) => c.mean < 20) || stats.entropy < 2)
    throw new Error("PHOTO_DARK_OR_EMPTY");
  const preview = await image
    .clone()
    .rotate()
    .resize({
      width: 512,
      height: 512,
      fit: "inside",
      withoutEnlargement: true,
    })
    .jpeg({ quality: 65 })
    .toBuffer();
  return {
    url,
    width: meta.width,
    height: meta.height,
    contentType: contentType.split(";")[0],
    hash: bits.toString(16).padStart(16, "0"),
    verifiedAt: new Date().toISOString(),
    preview: "data:image/jpeg;base64," + preview.toString("base64"),
  };
}
// Estate-agent galleries often put a long run of near-identical exterior
// shots first. Interleave early shots with evenly spaced later thumbnails.
export function sampleGallery(originalImages, budget = 12) {
  const urls = [...new Set(originalImages)];
  if (urls.length <= budget) return urls;
  const front = Math.min(3, budget);
  const rest = budget - front;
  const sampled = urls.slice(0, front);
  for (let i = 0; i < rest; i++) {
    sampled.push(
      urls[
        front +
          Math.floor((i * (urls.length - front - 1)) / Math.max(1, rest - 1))
      ],
    );
  }
  return sampled;
}

export async function candidatePhotos(property, source) {
  const photos = [];
  for (const url of sampleGallery(property.originalImages)) {
    try {
      const response = await getSource(
          url,
          source.imageHosts || source.allowedHosts,
          { image: true },
        ),
        type = response.headers["content-type"] || "";
      if (!/^image\/(jpeg|png|webp)(;|$)/i.test(type)) continue;
      const p = await inspectPhoto(response.bytes, url, type);
      if (!photos.some((x) => hamming(x.hash, p.hash) <= 5)) photos.push(p);
    } catch {
      /* Individual broken images do not bypass the three-photo gate. */
    }
  }
  if (photos.length < 3) throw new Error("INSUFFICIENT_VALID_PHOTOS");
  return sampleGallery(photos, 8);
}
export async function readVerifiedSelectedPhoto(property, source, index) {
  const old = property.photos[index];
  if (!old || !property.originalImages.includes(old.url))
    throw new Error("PHOTO_REMOVED_FROM_LISTING");
  const r = await getSource(old.url, source.imageHosts || source.allowedHosts, {
    image: true,
  });
  const fresh = await inspectPhoto(
    r.bytes,
    old.url,
    r.headers["content-type"] || "",
  );
  if (fresh.hash !== old.hash) throw new Error("PHOTO_CHANGED");
  const { preview, ...metadata } = fresh;
  return { bytes: r.bytes, photo: { ...old, ...metadata } };
}

export async function verifySelected(property, source) {
  const photos = [];
  for (let i = 0; i < property.photos.length; i++)
    photos.push((await readVerifiedSelectedPhoto(property, source, i)).photo);
  return { ...property, photos };
}
