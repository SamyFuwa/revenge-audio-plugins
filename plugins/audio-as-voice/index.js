(function () {
  "use strict";

  var DEFAULT_DURATION = 5;

  function ascii(b, off, str) {
    if (off + str.length > b.length) return false;
    for (var i = 0; i < str.length; i++) if (b[off + i] !== str.charCodeAt(i)) return false;
    return true;
  }
  function u16le(b, o) { return b[o] | (b[o + 1] << 8); }
  function u32le(b, o) { return (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0; }
  function u32be(b, o) { return ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0; }

  // --- Ogg (Opus / Vorbis) ---
  function oggDuration(b) {
    var pos = 0, lastGranule = -1, preSkip = 0, rate = 0, first = true;
    while (pos + 27 <= b.length && ascii(b, pos, "OggS")) {
      var nseg = b[pos + 26];
      if (pos + 27 + nseg > b.length) break;
      var size = 0;
      for (var i = 0; i < nseg; i++) size += b[pos + 27 + i];
      var dataStart = pos + 27 + nseg;
      if (dataStart + size > b.length) break;
      var lo = u32le(b, pos + 6), hi = u32le(b, pos + 10);
      if (!(lo === 0xffffffff && hi === 0xffffffff)) lastGranule = hi * 4294967296 + lo;
      if (first) {
        first = false;
        if (ascii(b, dataStart, "OpusHead") && dataStart + 12 <= b.length) {
          preSkip = u16le(b, dataStart + 10);
          rate = 48000;
        } else if (b[dataStart] === 1 && ascii(b, dataStart + 1, "vorbis") && dataStart + 16 <= b.length) {
          rate = u32le(b, dataStart + 12);
        } else {
          return null;
        }
      }
      pos = dataStart + size;
    }
    if (!rate || lastGranule < 0) return null;
    var seconds = (lastGranule - preSkip) / rate;
    return seconds >= 0 ? seconds : null;
  }

  // --- MP3 ---
  var MP3_BITRATES = {
    "1-3": [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320],
    "1-2": [0, 32, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 384],
    "1-1": [0, 32, 64, 96, 128, 160, 192, 224, 256, 288, 320, 352, 384, 416, 448],
    "2-3": [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
    "2-2": [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
    "2-1": [0, 32, 48, 56, 64, 80, 96, 112, 128, 144, 160, 176, 192, 224, 256]
  };
  var MP3_RATES = { 3: [44100, 48000, 32000], 2: [22050, 24000, 16000], 0: [11025, 12000, 8000] };

  function mp3Header(b, o) {
    if (o + 4 > b.length || b[o] !== 0xff || (b[o + 1] & 0xe0) !== 0xe0) return null;
    var vbits = (b[o + 1] >> 3) & 3, lbits = (b[o + 1] >> 1) & 3;
    var bri = (b[o + 2] >> 4) & 15, sri = (b[o + 2] >> 2) & 3;
    if (vbits === 1 || lbits === 0 || bri === 0 || bri === 15 || sri === 3) return null;
    var mpeg1 = vbits === 3;
    var layer = 4 - lbits;
    var bitrate = MP3_BITRATES[(mpeg1 ? 1 : 2) + "-" + layer][bri];
    var rate = MP3_RATES[vbits][sri];
    var spf = layer === 1 ? 384 : layer === 2 || mpeg1 ? 1152 : 576;
    var mono = ((b[o + 3] >> 6) & 3) === 3;
    return { bitrate: bitrate * 1000, rate: rate, spf: spf, mpeg1: mpeg1, mono: mono };
  }

  function mp3Duration(b) {
    var pos = 0;
    if (b.length >= 10 && ascii(b, 0, "ID3")) {
      pos = 10 + (((b[6] & 127) << 21) | ((b[7] & 127) << 14) | ((b[8] & 127) << 7) | (b[9] & 127));
    }
    // find first valid frame header (small resync window)
    var h = null, limit = Math.min(b.length - 4, pos + 4096);
    for (; pos <= limit; pos++) {
      h = mp3Header(b, pos);
      if (h) break;
    }
    if (!h) return null;
    var side = h.mpeg1 ? (h.mono ? 17 : 32) : (h.mono ? 9 : 17);
    var x = pos + 4 + side;
    if (ascii(b, x, "Xing") || ascii(b, x, "Info")) {
      var flags = u32be(b, x + 4);
      if (flags & 1) {
        var frames = u32be(b, x + 8);
        if (frames > 0) return (frames * h.spf) / h.rate;
      }
    }
    return ((b.length - pos) * 8) / h.bitrate;
  }

  // --- WAV ---
  function wavDuration(b) {
    if (!ascii(b, 0, "RIFF") || !ascii(b, 8, "WAVE")) return null;
    var pos = 12, byteRate = 0;
    while (pos + 8 <= b.length) {
      var size = u32le(b, pos + 4);
      if (ascii(b, pos, "fmt ") && pos + 20 <= b.length) {
        byteRate = u32le(b, pos + 16);
      } else if (ascii(b, pos, "data")) {
        if (!byteRate) return null;
        return Math.min(size, b.length - pos - 8) / byteRate;
      }
      pos += 8 + size + (size & 1);
    }
    return null;
  }

  function audioDuration(bytes, ext) {
    try {
      if (!bytes || !bytes.length) return null;
      var e = String(ext || "").toLowerCase().replace(/^\./, "");
      var d;
      if (e === "ogg" || e === "opus" || e === "oga") d = oggDuration(bytes);
      else if (e === "mp3") d = mp3Duration(bytes);
      else if (e === "wav") d = wavDuration(bytes);
      else d = (bytes.length * 8) / 128000;
      return typeof d === "number" && isFinite(d) && d >= 0 ? d : null;
    } catch (err) {
      return null;
    }
  }

  // --- Waveform + base64 ---
  var B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

  function base64(bytes) {
    var out = "", n = bytes.length, i;
    for (i = 0; i + 2 < n; i += 3) {
      var t = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2];
      out += B64[(t >> 18) & 63] + B64[(t >> 12) & 63] + B64[(t >> 6) & 63] + B64[t & 63];
    }
    if (n - i === 1) {
      var a = bytes[i] << 16;
      out += B64[(a >> 18) & 63] + B64[(a >> 12) & 63] + "==";
    } else if (n - i === 2) {
      var c = (bytes[i] << 16) | (bytes[i + 1] << 8);
      out += B64[(c >> 18) & 63] + B64[(c >> 12) & 63] + B64[(c >> 6) & 63] + "=";
    }
    return out;
  }

  function fakeWaveform(bytes, bins) {
    bins = bins || 64;
    var levels = new Array(bins), max = 0, n = bytes.length;
    for (var i = 0; i < bins; i++) {
      var start = Math.floor((i * n) / bins), end = Math.floor(((i + 1) * n) / bins), sum = 0;
      for (var j = start; j < end; j++) sum += Math.abs(bytes[j] - 128);
      levels[i] = end > start ? sum / (end - start) : 0;
      if (levels[i] > max) max = levels[i];
    }
    var out = new Uint8Array(bins);
    for (var k = 0; k < bins; k++) out[k] = max > 0 ? Math.round((levels[k] / max) * 255) : 0;
    return base64(out);
  }

  var api = {
    DEFAULT_DURATION: DEFAULT_DURATION,
    audioDuration: audioDuration,
    fakeWaveform: fakeWaveform,
    base64: base64
  };

  if (typeof process === "object" && process.versions && process.versions.node) {
    module.exports = api;
  }
  return api;
})()
