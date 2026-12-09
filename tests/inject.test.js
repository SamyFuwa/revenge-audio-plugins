"use strict";
const test = require("node:test");
const assert = require("node:assert");
const { injectVoiceFlags, isAudioName, voiceName, channelIdFromUrl, voiceAllowed, DEFAULT_DURATION } = require("../plugins/audio-as-voice/index.js");

const meta = () => new Map([["a.mp3", { duration: 12.5, waveform: "QUJD" }]]);
const body = (extra) =>
  JSON.stringify(Object.assign({ content: "", attachments: [{ id: "0", filename: "a.mp3", uploaded_filename: "x" }] }, extra));

test("marca un audio solo", () => {
  const out = JSON.parse(injectVoiceFlags(body(), meta(), true));
  assert.ok(out.flags & 8192);
  assert.strictEqual(out.attachments[0].duration_secs, 12.5);
  assert.strictEqual(out.attachments[0].waveform, "QUJD");
  assert.strictEqual(out.attachments[0].filename, "voice-message.mp3");
  assert.strictEqual(out.attachments[0].uploaded_filename, "x");
});

test("sin meta usa los valores por defecto", () => {
  const out = JSON.parse(injectVoiceFlags(body(), new Map(), true));
  assert.ok(out.flags & 8192);
  assert.strictEqual(out.attachments[0].duration_secs, DEFAULT_DURATION);
  assert.strictEqual(out.attachments[0].duration_secs, 5);
  const wf = out.attachments[0].waveform;
  assert.ok(typeof wf === "string" && wf.length > 0);
  assert.strictEqual(Buffer.from(wf, "base64").length, 64);
});

test("respeta flags previos", () => {
  const out = JSON.parse(injectVoiceFlags(body({ flags: 4 }), meta(), true));
  assert.strictEqual(out.flags, 4 | 8192);
});

test("la meta se consume tras usarla", () => {
  const m = meta();
  injectVoiceFlags(body(), m, true);
  assert.strictEqual(m.has("a.mp3"), false);
});

test("con texto no se toca", () => {
  assert.strictEqual(injectVoiceFlags(body({ content: "hola" }), meta(), true), null);
});

test("con 2 adjuntos no se toca", () => {
  const b = JSON.stringify({
    content: "",
    attachments: [
      { id: "0", filename: "a.mp3", uploaded_filename: "x" },
      { id: "1", filename: "b.mp3", uploaded_filename: "y" }
    ]
  });
  assert.strictEqual(injectVoiceFlags(b, meta(), true), null);
});

test("adjunto que no es audio no se toca", () => {
  const b = JSON.stringify({ content: "", attachments: [{ id: "0", filename: "foto.png", uploaded_filename: "x" }] });
  assert.strictEqual(injectVoiceFlags(b, meta(), true), null);
});

test("body que no es JSON no se toca", () => {
  assert.strictEqual(injectVoiceFlags("no json", meta(), true), null);
});

test("interruptor desactivado no se toca", () => {
  assert.strictEqual(injectVoiceFlags(body(), meta(), false), null);
});

test("isAudioName", () => {
  for (const n of ["a.ogg", "a.OPUS", "x.mp3", "x.m4a", "x.wav", "x.aac", "x.flac", "x.amr"]) {
    assert.strictEqual(isAudioName(n), true, n);
  }
  for (const n of ["video.3gp", "foto.png", "mp3", "a.mp3.txt", "", undefined, null]) {
    assert.strictEqual(isAudioName(n), false, String(n));
  }
});

test("voiceName mantiene la extension", () => {
  assert.strictEqual(voiceName("cancion.mp3"), "voice-message.mp3");
  assert.strictEqual(voiceName("a.ogg"), "voice-message.ogg");
  assert.strictEqual(voiceName("x.M4A"), "voice-message.m4a");
});

test("voiceName convierte .opus en .ogg", () => {
  assert.strictEqual(voiceName("PTT-2026.opus"), "voice-message.ogg");
});

test("contenido solo con espacios se vacia", () => {
  const out = JSON.parse(injectVoiceFlags(body({ content: " \n\t " }), meta(), true));
  assert.ok(out.flags & 8192);
  assert.strictEqual(out.content, "");
});

test("channelIdFromUrl", () => {
  assert.strictEqual(channelIdFromUrl("https://discord.com/api/v9/channels/123456/messages"), "123456");
  assert.strictEqual(channelIdFromUrl("/api/v9/channels/42/messages?x=1"), "42");
  for (const u of ["https://discord.com/api/v9/users/@me", "", undefined, null, 5]) {
    assert.strictEqual(channelIdFromUrl(u), null, String(u));
  }
});

const chStore = (ch) => ({ getChannel: () => ch });
const permStore = (v) => ({ can: () => v });

test("voiceAllowed: sin permiso en servidor es false", () => {
  assert.strictEqual(voiceAllowed("1", chStore({ id: "1", guild_id: "9" }), permStore(false)), false);
});

test("voiceAllowed: con permiso en servidor es true", () => {
  assert.strictEqual(voiceAllowed("1", chStore({ id: "1", guild_id: "9" }), permStore(true)), true);
});

test("voiceAllowed: MD (sin guild_id) es true", () => {
  assert.strictEqual(voiceAllowed("1", chStore({ id: "1" }), permStore(false)), true);
});

test("voiceAllowed: si algo falla es true", () => {
  assert.strictEqual(voiceAllowed(null, chStore({ guild_id: "9" }), permStore(false)), true);
  assert.strictEqual(voiceAllowed("1", null, permStore(false)), true);
  assert.strictEqual(voiceAllowed("1", chStore(null), permStore(false)), true);
  assert.strictEqual(voiceAllowed("1", chStore({ guild_id: "9" }), { can: () => { throw new Error("x"); } }), true);
  assert.strictEqual(voiceAllowed("1", { getChannel: () => { throw new Error("x"); } }, permStore(false)), true);
});

test("voiceAllowed: pasa el permiso 1<<46 como BigInt", () => {
  let seen;
  voiceAllowed("1", chStore({ guild_id: "9" }), { can: (p) => { seen = p; return true; } });
  assert.strictEqual(seen, 1n << 46n);
});
