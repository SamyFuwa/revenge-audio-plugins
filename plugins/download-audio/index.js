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

  function patchMenu() {
    var ActionSheet = vendetta.metro.findByProps("openLazy", "hideActionSheet");
    if (!ActionSheet) { error("no se encontró ActionSheet"); return; }
    var React = vendetta.metro.common.React;
    unpatches.push(vendetta.patcher.before("openLazy", ActionSheet, function (ctx) {
      try {
        var component = ctx[0], name = ctx[1], data = ctx[2];
        var message = data && data.message;
        if (name !== "MessageLongPressActionSheet" || !message) return;
        var att = audioAttachment(message);
        if (!att || !component || typeof component.then !== "function") return;
        component.then(function (instance) {
          try {
            var unpatch = vendetta.patcher.after("default", instance, function (args, tree) {
              try {
                React.useEffect(function () { return function () { unpatch(); }; }, []);
                // Usa el mensaje de este render, no el del closure, por si el parche sigue vivo en otra hoja.
                var props = args && args[0];
                var current = (props && props.message) || message;
                var shown = audioAttachment(current);
                if (!shown) return tree;
                var buttons = vendetta.utils.findInReactTree(tree, function (x) {
                  return x && x[0] && x[0].type && x[0].type.name === "ButtonRow";
                });
                if (!Array.isArray(buttons)) return tree;
                var already = false;
                for (var i = 0; i < buttons.length; i++) {
                  if (buttons[i] && (buttons[i].key === "ic_download_24px" || buttons[i].key === "copy")) already = true;
                }
                if (already) return tree;
                buttons.push(makeRow(React, "Descargar audio", "ic_download_24px", onDownload(shown)));
                buttons.push(makeRow(React, "Copiar enlace del audio", "copy", onCopy(shown)));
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
    onLoad: onLoad,
    onUnload: onUnload
  };

  if (typeof process === "object" && process.versions && process.versions.node && typeof module === "object") {
    module.exports = api;
  }
  return api;
})()
