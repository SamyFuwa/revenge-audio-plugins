"use strict";
const test = require("node:test");
const assert = require("node:assert");
const { audioAttachment } = require("../plugins/download-audio/index.js");

test("nota de voz (flag 8192) devuelve su url", () => {
  const m = { flags: 8192, attachments: [{ url: "https://cdn/x/voice-message.ogg", filename: "voice-message.ogg" }] };
  assert.deepStrictEqual(audioAttachment(m), { url: "https://cdn/x/voice-message.ogg", filename: "voice-message.ogg" });
});

test("audio mp3 sin flag devuelve su url", () => {
  const m = { flags: 0, attachments: [{ url: "https://cdn/a.mp3", filename: "a.mp3", content_type: "audio/mpeg" }] };
  assert.deepStrictEqual(audioAttachment(m), { url: "https://cdn/a.mp3", filename: "a.mp3" });
});

test("imagen devuelve null", () => {
  const m = { flags: 0, attachments: [{ url: "https://cdn/a.png", filename: "a.png", content_type: "image/png" }] };
  assert.strictEqual(audioAttachment(m), null);
});

test("sin adjuntos devuelve null", () => {
  assert.strictEqual(audioAttachment({ flags: 0, attachments: [] }), null);
  assert.strictEqual(audioAttachment({ flags: 0 }), null);
  assert.strictEqual(audioAttachment(null), null);
});

test("elige el primer audio entre varios adjuntos", () => {
  const m = { flags: 0, attachments: [
    { url: "u1", filename: "a.png", content_type: "image/png" },
    { url: "u2", filename: "b.ogg", content_type: "audio/ogg" }
  ] };
  assert.strictEqual(audioAttachment(m).url, "u2");
});
