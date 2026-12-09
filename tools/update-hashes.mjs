import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "plugins");

for (const dir of readdirSync(root, { withFileTypes: true })) {
  if (!dir.isDirectory()) continue;
  const base = join(root, dir.name);
  // Se hashea el contenido normalizado a LF: es lo que sirve GitHub Pages.
  const code = readFileSync(join(base, "index.js"), "utf8").replace(/\r\n/g, "\n");
  const hash = createHash("sha256").update(code, "utf8").digest("hex");
  const manifestPath = join(base, "manifest.json");
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  manifest.hash = hash;
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n");
  console.log(`${dir.name}: ${hash}`);
}
