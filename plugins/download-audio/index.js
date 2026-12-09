(function () {
  "use strict";

  var VOICE_FLAG = 8192; // 1 << 13

  // --- Lógica pura (testeable en Node) ---
  // Devuelve {url, filename} del primer adjunto de audio, o de cualquier adjunto si es nota de voz.
  function audioAttachment(message) {
    if (!message || typeof message !== "object") return null;
    var atts = message.attachments;
    if (!Array.isArray(atts) || !atts.length) return null;
    var isVoice = ((message.flags | 0) & VOICE_FLAG) !== 0;
    if (!isVoice) {
      try { isVoice = typeof message.hasFlag === "function" && !!message.hasFlag(VOICE_FLAG); } catch (e) {}
    }
    for (var i = 0; i < atts.length; i++) {
      var a = atts[i];
      if (!a || typeof a.url !== "string" || !a.url) continue;
      var isAudio = typeof a.content_type === "string" && a.content_type.indexOf("audio/") === 0;
      if (isAudio || isVoice) return { url: a.url, filename: typeof a.filename === "string" ? a.filename : "" };
    }
    return null;
  }

  var GROUP_KEY = "descargar-audio";

  // Inserta las filas en el menú de pulsación larga. Menú nuevo (grupos ActionSheetRowGroup):
  // un grupo propio tras el primero. Menú antiguo (ButtonRow): filas al final.
  // deps: { findInReactTree, makeGroup(rows), warn? }
  function insertRows(tree, rows, deps) {
    var find = deps.findInReactTree;
    var groups = find(tree, function (n) {
      return Array.isArray(n) && n.length > 0 && n[0] && n[0].type && n[0].type.name === "ActionSheetRowGroup";
    });
    if (Array.isArray(groups)) {
      for (var i = 0; i < groups.length; i++) if (groups[i] && groups[i].key === GROUP_KEY) return tree;
      groups.splice(Math.min(1, groups.length), 0, deps.makeGroup(rows));
      return tree;
    }
    var buttons = find(tree, function (n) {
      return Array.isArray(n) && n.length > 0 && n[0] && n[0].type && n[0].type.name === "ButtonRow";
    });
    if (Array.isArray(buttons)) {
      for (var j = 0; j < rows.length; j++) {
        var dup = false;
        for (var k = 0; k < buttons.length; k++) if (buttons[k] && rows[j] && buttons[k].key === rows[j].key) dup = true;
        if (!dup) buttons.push(rows[j]);
      }
      return tree;
    }
    if (deps.warn) deps.warn("no se encontró dónde añadir las filas en el menú");
    return tree;
  }

  // --- Runtime de Revenge (solo dentro de funciones: `vendetta` no existe en Node) ---
  var unpatches = [];

  function log(kind, args) {
    try {
      var l = vendetta.logger;
      (l[kind] || l.log).apply(l, ["[DescargarAudio]"].concat(Array.prototype.slice.call(args)));
    } catch (e) {}
  }
  function info() { log("log", arguments); }
  function error() { log("error", arguments); }

  function toast(text, assetName) {
    try {
      var id;
      try { id = vendetta.ui.assets.getAssetIDByName(assetName); } catch (e) {}
      vendetta.ui.toasts.showToast(text, id);
    } catch (e) {
      error("toast:", e);
    }
  }

  function hideSheet() {
    try {
      var m = vendetta.metro.findByProps("hideActionSheet");
      if (m) m.hideActionSheet();
    } catch (e) {}
  }

  function makeRow(React, label, assetName, onPress) {
    var icon = vendetta.ui.assets.getAssetIDByName(assetName);
    var ASR;
    try {
      var mod = vendetta.metro.findByProps("ActionSheetRow");
      ASR = mod && mod.ActionSheetRow;
    } catch (e) {}
    if (ASR && ASR.Icon) {
      try {
        var RN = vendetta.metro.common.ReactNative;
        var tint;
        try { tint = vendetta.ui.semanticColors.INTERACTIVE_NORMAL; } catch (e) {}
        var style = { width: 24, height: 24, tintColor: tint };
        return React.createElement(ASR, {
          key: assetName,
          label: label,
          icon: React.createElement(ASR.Icon, {
            source: icon,
            IconComponent: function () {
              return React.createElement(RN.Image, { resizeMode: "cover", style: style, source: icon });
            }
          }),
          onPress: onPress
        });
      } catch (e) {
        error("ActionSheetRow:", e);
      }
    }
    var FormRow = vendetta.ui.components.Forms.FormRow;
    return React.createElement(FormRow, {
      key: assetName,
      label: label,
      leading: React.createElement(FormRow.Icon, { source: icon }),
      onPress: onPress
    });
  }

  function onDownload(att) {
    return function () {
      try {
        toast("Descargando audio…", "ic_download_24px");
        var res = vendetta.metro.findByProps("downloadMediaAsset").downloadMediaAsset(att.url, 0);
        if (res && typeof res.then === "function") {
          res["catch"](function (e) {
            error("descarga:", e);
            toast("No se pudo descargar; copia el enlace", "Small");
          });
        }
      } catch (e) {
        error("descarga:", e);
        toast("No se pudo descargar; copia el enlace", "Small");
      }
      hideSheet();
    };
  }

  function onCopy(att) {
    return function () {
      try {
        vendetta.metro.common.clipboard.setString(att.url);
        toast("Enlace copiado", "copy");
      } catch (e) {
        error("copiar:", e);
      }
      hideSheet();
    };
  }

  function makeGroup(React, rows) {
    var mod = vendetta.metro.findByProps("ActionSheetRow");
    var Group = mod && mod.ActionSheetRow && mod.ActionSheetRow.Group;
    if (!Group) Group = vendetta.metro.common.ReactNative.View;
    return React.createElement.apply(React, [Group, { key: GROUP_KEY }].concat(rows));
  }

  function patchMenu() {
    var ActionSheet = vendetta.metro.findByProps("openLazy", "hideActionSheet");
    if (!ActionSheet) { error("no se encontró ActionSheet"); return; }
    var React = vendetta.metro.common.React;
    unpatches.push(vendetta.patcher.before("openLazy", ActionSheet, function (ctx) {
      try {
        var component = ctx[0], name = ctx[1], data = ctx[2];
        if (typeof name !== "string" || name.indexOf("MessageLongPress") === -1) return;
        var message = data && (data.message || (data.props && data.props.message));
        if (!message || !audioAttachment(message) || !component) return;
        Promise.resolve(component).then(function (instance) {
          try {
            // Según la versión, el componente está en instance.default o en instance.default.type (memo).
            var target = null, prop = null;
            if (instance && typeof instance.default === "function") { target = instance; prop = "default"; }
            else if (instance && instance.default && typeof instance.default.type === "function") { target = instance.default; prop = "type"; }
            if (!target) { error("forma del menú no soportada"); return; }
            var unpatch = vendetta.patcher.after(prop, target, function (args, tree) {
              try {
                React.useEffect(function () { return function () { unpatch(); }; }, []);
                // Usa el mensaje de este render, no el del closure, por si el parche sigue vivo en otra hoja.
                var props = args && args[0];
                var current = (props && (props.message || (props.props && props.props.message))) || message;
                var shown = audioAttachment(current);
                if (!shown) return tree;
                var rows = [
                  makeRow(React, "Descargar audio", "ic_download_24px", onDownload(shown)),
                  makeRow(React, "Copiar enlace del audio", "copy", onCopy(shown))
                ];
                insertRows(tree, rows, {
                  findInReactTree: vendetta.utils.findInReactTree,
                  makeGroup: function (r) { return makeGroup(React, r); },
                  warn: function (m) { error(m); }
                });
              } catch (e) {
                error("menú:", e);
              }
              return tree;
            });
            unpatches.push(unpatch);
          } catch (e) {
            error("patch del menú:", e);
          }
        })["catch"](function (e) { error("openLazy:", e); });
      } catch (e) {
        error("openLazy:", e);
      }
    }));
  }

  function onLoad() {
    try { patchMenu(); } catch (e) { error("patchMenu:", e); }
    info("cargado,", unpatches.length, "parches");
  }

  function onUnload() {
    while (unpatches.length) {
      try { unpatches.pop()(); } catch (e) {}
    }
  }

  var api = {
    audioAttachment: audioAttachment,
    insertRows: insertRows,
    onLoad: onLoad,
    onUnload: onUnload
  };

  if (typeof process === "object" && process.versions && process.versions.node && typeof module === "object") {
    module.exports = api;
  }
  return api;
})()
