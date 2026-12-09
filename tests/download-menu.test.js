"use strict";
const test = require("node:test");
const assert = require("node:assert");
const { insertRows } = require("../plugins/download-audio/index.js");

// Versión mínima de vendetta.utils.findInReactTree: recorre props.children y arrays.
function findInReactTree(node, filter) {
  if (filter(node)) return node;
  if (Array.isArray(node)) {
    for (const n of node) { const r = findInReactTree(n, filter); if (r) return r; }
  } else if (node && typeof node === "object" && node.props && node.props.children) {
    return findInReactTree(node.props.children, filter);
  }
  return null;
}

const group = (name) => ({ type: { name: "ActionSheetRowGroup" }, key: name, props: { children: [] } });
const makeGroup = (rows) => ({ type: { name: "ActionSheetRowGroup" }, key: "descargar-audio", props: { children: rows } });

test("menú nuevo: inserta un grupo propio después del primero", () => {
  const groups = [group("responder"), group("acciones"), group("denunciar")];
  const tree = { props: { children: [{ type: "Reactions" }, groups] } };
  const out = insertRows(tree, ["fila1", "fila2"], { findInReactTree, makeGroup });
  assert.strictEqual(out, tree);
  assert.deepStrictEqual(groups.map((g) => g.key), ["responder", "descargar-audio", "acciones", "denunciar"]);
  assert.deepStrictEqual(groups[1].props.children, ["fila1", "fila2"]);
});

test("menú nuevo: no duplica el grupo si el render se repite", () => {
  const groups = [group("responder"), group("acciones")];
  const tree = { props: { children: [groups] } };
  insertRows(tree, ["f"], { findInReactTree, makeGroup });
  insertRows(tree, ["f"], { findInReactTree, makeGroup });
  assert.strictEqual(groups.filter((g) => g.key === "descargar-audio").length, 1);
});

test("menú antiguo (ButtonRow): añade las filas al final", () => {
  const buttons = [{ type: { name: "ButtonRow" }, key: "a" }];
  const tree = { props: { children: [buttons] } };
  insertRows(tree, [{ key: "dl" }, { key: "cp" }], { findInReactTree, makeGroup });
  assert.deepStrictEqual(buttons.map((b) => b.key), ["a", "dl", "cp"]);
});

test("sin menú reconocible: devuelve el árbol sin tocar y lo indica", () => {
  const tree = { props: { children: [{ type: "Otra cosa" }] } };
  const before = JSON.stringify(tree);
  let warned = false;
  insertRows(tree, ["f"], { findInReactTree, makeGroup, warn: () => { warned = true; } });
  assert.strictEqual(JSON.stringify(tree), before);
  assert.ok(warned);
});
