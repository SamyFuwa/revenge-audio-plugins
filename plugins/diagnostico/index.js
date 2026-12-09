(function () {
  "use strict";

  // Plugin TEMPORAL de diagnóstico. No cambia nada de Discord: solo apunta cómo está montado
  // el menú del "+" y cómo sube Discord los archivos, para poder hacer el botón de audio.
  // Nunca guarda contenido: de los textos solo apunta la longitud (salvo tipos MIME y nombres de componentes).

  // v2: más estricto (la v1 se llenaba de "Profiler") y escucha los eventos internos de Discord.
  var RE = /^(?!.*(profil|scale|launchdarkly|latch)).*(picker|pickfile|pickdocument|pickmedia|document(?!_)|attach(?!nativeevent)|upload(?!_)|chooseFile|selectFile|launchImage|launchCamera|voicemessage|sendvoice|addFile|readFile)/i;
  var FLUX_RE = /UPLOAD|ATTACH|FILE|MEDIA|PICKER|DRAWER|KEYBOARD|ACTION_SHEET|VOICE_MESSAGE|CHAT_INPUT/;
  var NAME_RE = /ChatInput|Attachment|Upload|MediaKeyboard|MediaPicker|Drawer|FilePicker|Gallery/;
  var report = [];
  var unpatches = [];
  var seenSheets = {};
  var fluxSeen = {};

  function add(line) {
    if (report.length < 900) report.push(String(line));
  }

  function typeName(t) {
    if (!t) return "";
    if (typeof t === "string") return t;
    return t.displayName || t.name || (t.type && (t.type.displayName || t.type.name)) ||
      (t.render && (t.render.displayName || t.render.name)) || "?";
  }

  // Describe la forma de un valor sin copiar su contenido.
  function shape(v, depth) {
    if (v === null) return "null";
    var t = typeof v;
    if (t === "string") return /^(audio|video|image|application|text)\//.test(v) ? JSON.stringify(v) : "str(" + v.length + ")";
    if (t === "number" || t === "boolean" || t === "undefined") return t;
    if (t === "function") return "fn " + (v.name || "");
    if (depth <= 0) return Array.isArray(v) ? "[" + v.length + "]" : "{…}";
    if (Array.isArray(v)) return "[" + v.length + ": " + (v.length ? shape(v[0], depth - 1) : "") + "]";
    var keys;
    try { keys = Object.keys(v).slice(0, 25); } catch (e) { return "{?}"; }
    var parts = [];
    for (var i = 0; i < keys.length; i++) {
      var sub;
      try { sub = shape(v[keys[i]], depth - 1); } catch (e) { sub = "!"; }
      parts.push(keys[i] + ":" + sub);
    }
    return "{" + parts.join(", ") + "}";
  }

  // Árbol de componentes resumido: nombres de tipo, labels y keys, con profundidad limitada.
  function treeOutline(node, depth, out) {
    if (out.length > 120 || depth > 14 || node == null || typeof node !== "object") return;
    if (Array.isArray(node)) {
      for (var i = 0; i < node.length; i++) treeOutline(node[i], depth, out);
      return;
    }
    var props = node.props || {};
    var label = typeof props.label === "string" ? " label=" + JSON.stringify(props.label) : "";
    out.push(new Array(depth + 1).join("  ") + typeName(node.type) + (node.key != null ? " key=" + node.key : "") + label +
      (typeof props.onPress === "function" ? " [onPress]" : ""));
    treeOutline(props.children, depth + 1, out);
  }

  function scanNative() {
    add("== NativeModules ==");
    try {
      var NM = vendetta.metro.common.ReactNative.NativeModules;
      var names = Object.keys(NM).filter(function (k) { return RE.test(k); });
      add(names.join(", ") || "(ninguno)");
      for (var i = 0; i < names.length && i < 30; i++) {
        try { add(names[i] + " → " + Object.keys(NM[names[i]] || {}).slice(0, 30).join(", ")); } catch (e) {}
      }
    } catch (e) { add("error NativeModules: " + e); }
  }

  function scanMetro() {
    add("== Módulos de Discord ==");
    var found = 0;
    try {
      vendetta.metro.findAll(function (m) {
        try {
          if (found >= 80 || !m || (typeof m !== "object" && typeof m !== "function")) return false;
          var keys = Object.keys(m);
          var hits = keys.filter(function (k) { return RE.test(k); });
          if (hits.length) {
            found++;
            add(hits.slice(0, 15).join(", ") + "  ‖ " + keys.slice(0, 10).join(", "));
          }
        } catch (e) {}
        return false;
      });
    } catch (e) { add("error metro: " + e); }
    add("(" + found + " módulos)");
  }

  function scanNames() {
    add("== Componentes por nombre ==");
    var found = 0;
    try {
      vendetta.metro.findAll(function (m) {
        try {
          if (found >= 60 || !m) return false;
          var n = (typeof m === "function" && (m.displayName || m.name)) ||
            (m.type && (m.type.displayName || m.type.name)) || (m.render && (m.render.displayName || m.render.name)) || "";
          if (n && NAME_RE.test(n)) { found++; add(n); }
        } catch (e) {}
        return false;
      });
    } catch (e) { add("error nombres: " + e); }
  }

  // Eventos de Discord: al tocar el + o adjuntar algo, Discord suele mandar acciones con estos nombres.
  function hookFlux() {
    try {
      var FD = vendetta.metro.common.FluxDispatcher;
      unpatches.push(vendetta.patcher.before("dispatch", FD, function (args) {
        try {
          var a = args[0];
          if (!a || typeof a.type !== "string" || !FLUX_RE.test(a.type)) return;
          fluxSeen[a.type] = (fluxSeen[a.type] || 0) + 1;
          if (fluxSeen[a.type] <= 3) add("evento " + a.type + " " + shape(a, 3));
        } catch (e) {}
      }));
      add("eventos: escuchando");
    } catch (e) { add("eventos: " + e); }
  }

  // Envuelve todas las funciones de los módulos de subida/adjuntos para ver cuáles se llaman.
  function hookUploadModules() {
    var count = 0;
    try {
      vendetta.metro.findAll(function (m) {
        try {
          if (count >= 15 || !m || typeof m !== "object") return false;
          var keys = Object.keys(m);
          var fnKeys = keys.filter(function (k) { return typeof m[k] === "function" && /upload|attach|addFile|pick/i.test(k) && !/profil|scale/i.test(k); });
          if (!fnKeys.length) return false;
          count++;
          add("módulo vigilado: " + fnKeys.slice(0, 12).join(", "));
          fnKeys.slice(0, 12).forEach(function (k) {
            try {
              unpatches.push(vendetta.patcher.before(k, m, function (args) {
                add("== llamada a " + k + " ==");
                for (var j = 0; j < args.length && j < 3; j++) add("arg" + j + " " + shape(args[j], 3));
              }));
            } catch (e) {}
          });
        } catch (e) {}
        return false;
      });
    } catch (e) { add("vigilar: " + e); }
  }

  function hookUploads() {
    var names = ["uploadLocalFiles", "CloudUpload", "addFiles", "addFile", "pickFiles", "promptToUpload"];
    for (var i = 0; i < names.length; i++) {
      (function (name) {
        try {
          var mod = vendetta.metro.findByProps(name);
          if (!mod) { add("subida: no existe " + name); return; }
          unpatches.push(vendetta.patcher.before(name, mod, function (args) {
            add("== llamada a " + name + " ==");
            for (var j = 0; j < args.length && j < 3; j++) add("arg" + j + " " + shape(args[j], 4));
          }));
          add("subida: enganchado " + name);
        } catch (e) { add("subida " + name + ": " + e); }
      })(names[i]);
    }
  }

  function hookSheets() {
    try {
      var AS = vendetta.metro.findByProps("openLazy", "hideActionSheet");
      if (!AS) { add("menús: no hay ActionSheet"); return; }
      add("menús: funciones → " + Object.keys(AS).join(", "));
      var React = vendetta.metro.common.React;
      unpatches.push(vendetta.patcher.before("openLazy", AS, function (ctx) {
        try {
          var name = ctx[1];
          add("== menú abierto: " + name + " ==");
          add("datos " + shape(ctx[2], 2));
          if (seenSheets[name] || typeof name !== "string") return;
          seenSheets[name] = true;
          Promise.resolve(ctx[0]).then(function (instance) {
            var target = null, prop = null;
            if (instance && typeof instance.default === "function") { target = instance; prop = "default"; }
            else if (instance && instance.default && typeof instance.default.type === "function") { target = instance.default; prop = "type"; }
            if (!target) { add("menú " + name + ": forma " + shape(instance, 2)); return; }
            var done = false;
            var un = vendetta.patcher.after(prop, target, function (a, tree) {
              if (!done) {
                done = true;
                var out = [];
                try { treeOutline(tree, 0, out); } catch (e) { out.push("error: " + e); }
                add("== árbol de " + name + " ==");
                for (var k = 0; k < out.length; k++) add(out[k]);
              }
              return tree;
            });
            unpatches.push(un);
          })["catch"](function (e) { add("menú " + name + ": " + e); });
        } catch (e) { add("openLazy: " + e); }
      }));
    } catch (e) { add("menús: " + e); }
  }

  function onLoad() {
    add("Diagnóstico de " + new Date().toISOString());
    try { add("Revenge " + shape(vendetta.version || "", 0)); } catch (e) {}
    scanNative();
    scanMetro();
    scanNames();
    hookFlux();
    hookUploads();
    hookUploadModules();
    hookSheets();
    add("== listo: ahora toca el + y adjunta un audio ==");
  }

  function onUnload() {
    while (unpatches.length) { try { unpatches.pop()(); } catch (e) {} }
  }

  function settings() {
    var React = vendetta.metro.common.React;
    var Forms = vendetta.ui.components.Forms;
    var RN = vendetta.metro.common.ReactNative;
    var st = React.useState(0);
    var refresh = function () { st[1](st[0] + 1); };
    return React.createElement(RN.ScrollView, null,
      React.createElement(Forms.FormRow, {
        label: "Copiar informe (" + report.length + " líneas)",
        subLabel: "Pégalo en un mensaje para enviarlo",
        onPress: function () {
          vendetta.metro.common.clipboard.setString(report.join("\n"));
          try { vendetta.ui.toasts.showToast("Informe copiado"); } catch (e) {}
          refresh();
        }
      }),
      React.createElement(Forms.FormRow, {
        label: "Actualizar contador",
        onPress: refresh
      })
    );
  }

  var api = { onLoad: onLoad, onUnload: onUnload, settings: settings, shape: shape, treeOutline: treeOutline };
  if (typeof process === "object" && process.versions && process.versions.node && typeof module === "object") {
    module.exports = api;
  }
  return api;
})()
