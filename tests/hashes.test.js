const test = require("node:test");
const assert = require("node:assert");
const { createHash } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..", "plugins");

for (const name of fs.readdirSync(root)) {
  test(`hash del manifest de ${name} coincide con index.js (LF)`, () => {
    const dir = path.join(root, name);
    const manifest = JSON.parse(fs.readFileSync(path.join(dir, "manifest.json"), "utf8"));
    const code = fs.readFileSync(path.join(dir, "index.js"), "utf8").replace(/\r\n/g, "\n");
    const expected = createHash("sha256").update(code, "utf8").digest("hex");
    assert.match(manifest.hash, /^[0-9a-f]{64}$/);
    assert.strictEqual(manifest.hash, expected);
  });
}
