import fs from "node:fs";
import path from "node:path";
import ts from "typescript";

const root = path.resolve(import.meta.dirname, "..");
const i18nPath = path.join(root, "src", "lib", "i18n.ts");
const uiEnPath = path.join(root, "src", "lib", "ui-en.json");
const targetPath = path.resolve(root, "..", "src", "itm", "locales", "local.example.json");
const ui = JSON.parse(fs.readFileSync(uiEnPath, "utf8"));
const source = ts.createSourceFile(i18nPath, fs.readFileSync(i18nPath, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);

function collectExtra(node) {
  if (
    ts.isVariableDeclaration(node) &&
    ts.isIdentifier(node.name) &&
    node.name.text === "EXTRA" &&
    node.initializer &&
    ts.isObjectLiteralExpression(node.initializer)
  ) {
    for (const property of node.initializer.properties) {
      if (
        ts.isPropertyAssignment(property) &&
        ts.isStringLiteral(property.name) &&
        ts.isStringLiteral(property.initializer)
      ) {
        ui[property.name.text] = property.initializer.text;
      }
    }
  }
  ts.forEachChild(node, collectExtra);
}

collectExtra(source);
const ordered = Object.fromEntries(Object.entries(ui).sort(([left], [right]) => left.localeCompare(right, "zh-CN")));
const payload = {
  _meta: {
    name: "Local language",
    nativeName: "本地语言包",
  },
  _ui: ordered,
};
fs.writeFileSync(targetPath, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
console.log(`${targetPath} (${Object.keys(ordered).length} UI strings)`);
