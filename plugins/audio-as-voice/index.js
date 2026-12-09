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

  // --- Marcado del mensaje como nota de voz (puro, testeable en Node) ---
  var VOICE_FLAG = 8192; // 1 << 13
  var AUDIO_RE = /\.(ogg|opus|mp3|m4a|wav|aac|flac|amr)$/i;

  // Forma de onda genérica (64 bins) para cuando no se pudo leer el archivo.
  var DEFAULT_WAVEFORM = (function () {
    var w = new Uint8Array(64);
    for (var i = 0; i < 64; i++) w[i] = Math.round(70 + 60 * Math.abs(Math.sin(i * 0.45)));
    return base64(w);
  })();

  function extOf(name) {
    var m = /\.([^.\/\\]+)$/.exec(String(name || ""));
    return m ? m[1].toLowerCase() : "";
  }

  function isAudioName(name) {
    return typeof name === "string" && AUDIO_RE.test(name);
  }

  // Discord llama a sus notas de voz "voice-message.ogg"; .opus es el mismo contenedor Ogg.
  function voiceName(name) {
    var e = extOf(name);
    if (e === "opus") e = "ogg";
    return "voice-message" + (e ? "." + e : "");
  }

  // Devuelve el body nuevo (string) o null si no hay que tocar nada.
  function injectVoiceFlags(bodyStr, metaByName, enabled) {
    if (!enabled || typeof bodyStr !== "string") return null;
    try {
      var body = JSON.parse(bodyStr);
      if (!body || typeof body !== "object" || Array.isArray(body)) return null;
      var atts = body.attachments;
      if (!Array.isArray(atts) || atts.length !== 1) return null;
      if (body.content && String(body.content).trim() !== "") return null;
      if (typeof body.content === "string" && body.content !== "") body.content = "";
      var att = atts[0];
      if (!att || typeof att !== "object" || !isAudioName(att.filename)) return null;

      var name = att.filename;
      var meta = metaByName && typeof metaByName.get === "function" ? metaByName.get(name) : undefined;
      if (meta && typeof metaByName["delete"] === "function") metaByName["delete"](name);

      var dur = meta && typeof meta.duration === "number" && isFinite(meta.duration) && meta.duration > 0
        ? meta.duration
        : DEFAULT_DURATION;
      body.flags = (body.flags | 0) | VOICE_FLAG;
      att.duration_secs = dur;
      att.waveform = (meta && typeof meta.waveform === "string" && meta.waveform) || DEFAULT_WAVEFORM;
      att.filename = voiceName(name);
      return JSON.stringify(body);
    } catch (e) {
      return null;
    }
  }

  // --- Permiso "Enviar notas de voz" (puro, testeable en Node) ---
  function channelIdFromUrl(url) {
    if (typeof url !== "string") return null;
    var m = /\/channels\/(\d+)\/messages(\?.*)?$/.exec(url);
    return m ? m[1] : null;
  }

  // SEND_VOICE_MESSAGES = 1 << 46. Se construye en tiempo de ejecución (sin literal BigInt).
  function voicePermission() {
    if (typeof BigInt !== "function") return null;
    return BigInt(1) << BigInt(46);
  }

  // false solo si se sabe seguro que falta el permiso; ante cualquier duda, true.
  function voiceAllowed(channelId, channelStore, permissionStore) {
    try {
      if (!channelId || !channelStore || !permissionStore) return true;
      var channel = channelStore.getChannel(channelId);
      if (!channel || !channel.guild_id) return true;
      var perm = voicePermission();
      if (perm === null) return true;
      return permissionStore.can(perm, channel) !== false;
    } catch (e) {
      return true;
    }
  }

  // --- Runtime de Revenge (solo dentro de funciones: `vendetta` no existe en Node) ---
  var MAX_META = 20;
  var MAX_READ_BYTES = 25 * 1024 * 1024;
  var active = false;
  var metaByName = new Map();
  var unpatches = [];

  function log(kind, args) {
    try {
      var l = vendetta.logger;
      (l[kind] || l.log).apply(l, ["[AudioComoNotaDeVoz]"].concat(Array.prototype.slice.call(args)));
    } catch (e) {}
  }
  function info() { log("log", arguments); }
  function error() { log("error", arguments); }

  function isEnabled() {
    try { return vendetta.plugin.storage.enabled !== false; } catch (e) { return false; }
  }

  function rememberMeta(name, meta) {
    metaByName["delete"](name);
    metaByName.set(name, meta);
    while (metaByName.size > MAX_META) metaByName["delete"](metaByName.keys().next().value);
  }

  function knownSize(item) {
    var c = [item.size, item.file && item.file.size, item.fileSize];
    for (var i = 0; i < c.length; i++) {
      if (typeof c[i] === "number" && isFinite(c[i]) && c[i] >= 0) return c[i];
    }
    return null;
  }

  // Lee el archivo local y guarda {duration, waveform}. Si algo falla, no guarda nada.
  function collectMeta(item, readFetch) {
    if (!item || typeof item !== "object") return;
    var name = typeof item.filename === "string" ? item.filename : typeof item.name === "string" ? item.name : null;
    if (!isAudioName(name)) return;
    var uri = item.uri || item.originalUri;
    if (typeof uri !== "string" || !uri) return;
    var size = knownSize(item);
    if (size !== null && size > MAX_READ_BYTES) return;
    try {
      Promise.resolve(readFetch(uri))
        .then(function (r) { return r.arrayBuffer(); })
        .then(function (buf) {
          var bytes = new Uint8Array(buf);
          if (!bytes.length) return;
          var d = audioDuration(bytes, extOf(name));
          rememberMeta(name, { duration: d == null ? DEFAULT_DURATION : d, waveform: fakeWaveform(bytes, 64) });
        })
        ["catch"](function (e) { error("no se pudo leer el audio:", e); });
    } catch (e) {
      error("collectMeta:", e);
    }
  }

  function patchUpload(method, readFetch) {
    try {
      var mod = vendetta.metro.findByProps(method);
      if (!mod) return;
      unpatches.push(vendetta.patcher.before(method, mod, function (args) {
        try {
          if (!isEnabled()) return;
          var up = args && args[0];
          if (!up || typeof up !== "object") return;
          var items = Array.isArray(up.items) ? up.items : [up];
          for (var i = 0; i < items.length; i++) collectMeta(items[i], readFetch);
        } catch (e) {
          error(method + " patch:", e);
        }
      }));
    } catch (e) {
      error("no se pudo parchear " + method + ":", e);
    }
  }

  function isMessagesUrl(url) {
    return typeof url === "string" && /\/channels\/\d+\/messages(\?.*)?$/.test(url);
  }

  function canSendVoice(url) {
    var cs, ps;
    try {
      cs = vendetta.metro.findByStoreName("ChannelStore");
      ps = vendetta.metro.findByStoreName("PermissionStore");
    } catch (e) {
      return true;
    }
    return voiceAllowed(channelIdFromUrl(url), cs, ps);
  }

  // Solo se consultan los permisos si el mensaje se iba a marcar; sin permiso se manda tal cual.
  function rewrite(body, url) {
    var nb = injectVoiceFlags(body, metaByName, isEnabled());
    if (nb && !canSendVoice(url)) return null;
    return nb;
  }

  function patchFetch() {
    var orig = globalThis.fetch;
    if (typeof orig !== "function") return orig;
    globalThis.fetch = function (input, init) {
      try {
        if (!active) return orig.call(this, input, init);
        var url = typeof input === "string" ? input : input && input.url;
        var method = (init && init.method) || (input && typeof input === "object" && input.method) || "GET";
        if (init && typeof init.body === "string" && String(method).toUpperCase() === "POST" && isMessagesUrl(url)) {
          var nb = rewrite(init.body, url);
          if (nb) init = Object.assign({}, init, { body: nb });
        }
      } catch (e) {
        error("fetch patch:", e);
      }
      return orig.call(this, input, init);
    };
    unpatches.push(function () { globalThis.fetch = orig; });
    return orig;
  }

  function patchXHR() {
    var proto = globalThis.XMLHttpRequest && globalThis.XMLHttpRequest.prototype;
    if (!proto) return;
    var origOpen = proto.open, origSend = proto.send;
    proto.open = function (method, url) {
      try { this.__aav_method = method; this.__aav_url = url; } catch (e) {}
      return origOpen.apply(this, arguments);
    };
    proto.send = function (body) {
      try {
        if (active && typeof body === "string" && String(this.__aav_method).toUpperCase() === "POST" && isMessagesUrl(this.__aav_url)) {
          var nb = rewrite(body, this.__aav_url);
          if (nb) return origSend.call(this, nb);
        }
      } catch (e) {
        error("xhr patch:", e);
      }
      return origSend.apply(this, arguments);
    };
    unpatches.push(function () { proto.open = origOpen; proto.send = origSend; });
  }

  function onLoad() {
    active = true;
    try {
      var storage = vendetta.plugin.storage;
      if (storage.enabled === undefined || storage.enabled === null) storage.enabled = true;
    } catch (e) {
      error("storage:", e);
    }
    var readFetch;
    try { readFetch = patchFetch(); } catch (e) { error("patchFetch:", e); }
    try { patchXHR(); } catch (e) { error("patchXHR:", e); }
    if (typeof readFetch !== "function") readFetch = function (u) { return globalThis.fetch(u); };
    patchUpload("uploadLocalFiles", readFetch);
    patchUpload("CloudUpload", readFetch);
    info("cargado,", unpatches.length, "parches");
  }

  function onUnload() {
    active = false;
    while (unpatches.length) {
      try { unpatches.pop()(); } catch (e) {}
    }
    metaByName.clear();
  }

  function Settings() {
    var React = vendetta.metro.common.React;
    var RN = vendetta.metro.common.ReactNative;
    var Forms = vendetta.ui.components.Forms;
    var storage = vendetta.plugin.storage;
    vendetta.storage.useProxy(storage);
    var leading;
    try {
      if (Forms.FormIcon) {
        leading = React.createElement(Forms.FormIcon, { source: vendetta.ui.assets.getAssetIDByName("voice_bar_mute_off") });
      }
    } catch (e) {}
    return React.createElement(
      RN.ScrollView,
      null,
      React.createElement(Forms.FormSwitchRow, {
        label: "Enviar audios sueltos como nota de voz",
        subLabel: "Escribe algo en el mensaje para mandarlo como archivo normal",
        leading: leading,
        value: storage.enabled !== false,
        onValueChange: function (v) { storage.enabled = v; }
      })
    );
  }

  var api = {
    DEFAULT_DURATION: DEFAULT_DURATION,
    DEFAULT_WAVEFORM: DEFAULT_WAVEFORM,
    audioDuration: audioDuration,
    fakeWaveform: fakeWaveform,
    base64: base64,
    isAudioName: isAudioName,
    voiceName: voiceName,
    injectVoiceFlags: injectVoiceFlags,
    channelIdFromUrl: channelIdFromUrl,
    voiceAllowed: voiceAllowed,
    onLoad: onLoad,
    onUnload: onUnload,
    settings: Settings
  };

  if (typeof process === "object" && process.versions && process.versions.node && typeof module === "object") {
    module.exports = api;
  }
  return api;
})()
