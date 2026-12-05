import fs from "node:fs/promises";
import { assertIrishGallery } from "./gallery-release.mjs";

const [file, root = process.cwd()] = process.argv.slice(2);
if (!file) throw new Error("Expected a complete Irish game JSON file");
const game = JSON.parse(await fs.readFile(file, "utf8"));
const count = await assertIrishGallery(game, root);
console.log(`Validated ${count} bundled JPEGs for ${game.date}`);
