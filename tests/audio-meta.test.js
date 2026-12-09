"use strict";
const test = require("node:test");
const assert = require("node:assert");
const { audioDuration, fakeWaveform, base64, DEFAULT_DURATION } = require("../plugins/audio-as-voice/index.js");

function concat(...parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
const ascii = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0));
const u16 = (n) => Uint8Array.of(n & 255, (n >>> 8) & 255);
const u32 = (n) => Uint8Array.of(n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255);
const u32be = (n) => Uint8Array.of((n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255);

// Ogg page with a single packet; CRC is left zeroed (the parser does not check it).
function oggPage(granule, packet) {
  const header = new Uint8Array(27);
  header.set(ascii("OggS"), 0);
  new DataView(header.buffer).setBigInt64(6, BigInt(granule), true);
  header[26] = 1;
  return concat(header, Uint8Array.of(packet.length), packet);
}

function mp3Frame(header, size) {
  const f = new Uint8Array(size);
  f.set(header, 0);
  return f;
}

test("ogg opus: (granule - preSkip)/48000", () => {
  const head = concat(ascii("OpusHead"), Uint8Array.of(1, 2), u16(312), u32(48000), u16(0), Uint8Array.of(0));
  const file = concat(oggPage(0, head), oggPage(100000, new Uint8Array(20)), oggPage(480312, new Uint8Array(20)));
  assert.strictEqual(audioDuration(file, "ogg"), 10);
});

test("ogg vorbis: last granule / sample rate", () => {
  const id = concat(Uint8Array.of(1), ascii("vorbis"), u32(0), Uint8Array.of(2), u32(44100), new Uint8Array(10));
  const file = concat(oggPage(0, id), oggPage(441000, new Uint8Array(20)));
  assert.strictEqual(audioDuration(file, "ogg"), 10);
});

test("ogg: truncated trailing page still uses last valid granule", () => {
  const head = concat(ascii("OpusHead"), Uint8Array.of(1, 2), u16(0), u32(48000), u16(0), Uint8Array.of(0));
  const last = oggPage(96000, new Uint8Array(20));
  const file = concat(oggPage(0, head), last, last.subarray(0, 30));
  assert.strictEqual(audioDuration(file, "opus"), 2);
});

test("mp3 CBR: ID3v2 + 128kbps/44.1kHz", () => {
  const id3 = concat(ascii("ID3"), Uint8Array.of(3, 0, 0, 0, 0, 0, 90), new Uint8Array(90));
  assert.strictEqual(id3.length, 100);
  const file = concat(id3, Uint8Array.of(0xff, 0xfb, 0x90, 0x64), new Uint8Array(160000));
  assert.ok(Math.abs(audioDuration(file, "mp3") - 10) < 0.1);
});

test("mp3 with Xing header", () => {
  const frame = mp3Frame([0xff, 0xfb, 0x90, 0x64], 417);
  frame.set(ascii("Xing"), 36);
  frame.set(u32be(1), 40); // flags: frames present
  frame.set(u32be(1000), 44);
  const file = concat(frame, new Uint8Array(5000));
  assert.ok(Math.abs(audioDuration(file, "mp3") - (1000 * 1152) / 44100) < 0.01);
});

test("wav: data bytes / byteRate", () => {
  const fmt = concat(ascii("fmt "), u32(16), u16(1), u16(2), u32(22050), u32(88200), u16(4), u16(16));
  const data = concat(ascii("data"), u32(882000), new Uint8Array(882000));
  const file = concat(ascii("RIFF"), u32(4 + fmt.length + data.length), ascii("WAVE"), fmt, data);
  assert.strictEqual(audioDuration(file, "wav"), 10);
});

test("unknown extension m4a: assumes 128 kbps", () => {
  const bytes = new Uint8Array(160000);
  assert.strictEqual(audioDuration(bytes, "m4a"), (160000 * 8) / 128000);
});

test("empty or garbage input returns null without throwing", () => {
  assert.strictEqual(audioDuration(new Uint8Array(0), "ogg"), null);
  const junk = Uint8Array.from({ length: 100 }, (_, i) => (i * 37 + 11) & 255);
  assert.strictEqual(audioDuration(junk, "ogg"), null);
  assert.strictEqual(audioDuration(junk, "mp3"), null);
  assert.strictEqual(audioDuration(junk, "wav"), null);
  assert.strictEqual(DEFAULT_DURATION, 5);
});

test("fakeWaveform is deterministic, 64 bytes, and input-dependent", () => {
  const a = Uint8Array.from({ length: 5000 }, (_, i) => (i * 7) & 255);
  const b = Uint8Array.from({ length: 5000 }, (_, i) => (i * i) & 255);
  const wa = fakeWaveform(a);
  assert.strictEqual(wa, fakeWaveform(a));
  assert.strictEqual(Buffer.from(wa, "base64").length, 64);
  assert.notStrictEqual(wa, fakeWaveform(b));
  assert.strictEqual(Buffer.from(fakeWaveform(new Uint8Array(0)), "base64").length, 64);
});

test("base64 matches Buffer", () => {
  for (const arr of [[], [0], [0, 1], [0, 1, 2, 250, 251, 252, 253]]) {
    assert.strictEqual(base64(Uint8Array.from(arr)), Buffer.from(arr).toString("base64"));
  }
});
