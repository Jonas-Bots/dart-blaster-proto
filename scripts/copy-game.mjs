import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const dest = path.join(root, "public", "dart");
fs.mkdirSync(dest, { recursive: true });
for (const name of ["index.html", "mp.js", "link.js", "sim-source.cjs", "p2p-play.js"]) {
  fs.copyFileSync(path.join(root, name), path.join(dest, name));
}
fs.cpSync(path.join(root, "assets"), path.join(dest, "assets"), { recursive: true });
