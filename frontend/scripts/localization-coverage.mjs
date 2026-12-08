import fs from "node:fs";
import path from "node:path";
import ts from "typescript";

const root = path.resolve(import.meta.dirname, "..");
const sourceRoot = path.join(root, "src");
const zhPath = path.resolve(root, "..", "src", "itm", "locales", "zh-CN.json");
const enPath = path.resolve(root, "..", "src", "itm", "locales", "en.json");
const uiEnPath = path.join(sourceRoot, "lib", "ui-en.json");
const i18nPath = path.join(sourceRoot, "lib", "i18n.ts");
const oldZhPath = process.argv[2];
const oldEnPath = process.argv[3];

function walk(directory) {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const target = path.join(directory, entry.name);
    if (entry.isDirectory()) return walk(target);
    return /\.(ts|tsx)$/.test(entry.name) ? [target] : [];
  });
}

function stringValue(node) {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text;
  if (ts.isJsxText(node)) return node.getText().trim();
  return "";
}

const known = new Set(
  Object.entries(JSON.parse(fs.readFileSync(zhPath, "utf8")))
    .filter(([key]) => key !== "_meta")
    .map(([, value]) => String(value).trim()),
);
for (const value of Object.keys(JSON.parse(fs.readFileSync(uiEnPath, "utf8")))) known.add(value.trim());
const zhPayload = JSON.parse(fs.readFileSync(zhPath, "utf8"));
const enPayload = JSON.parse(fs.readFileSync(enPath, "utf8"));
const currentPairs = Object.keys(zhPayload)
  .filter((key) => key !== "_meta" && typeof zhPayload[key] === "string" && typeof enPayload[key] === "string")
  .map((key) => ({ zh: zhPayload[key].trim(), en: enPayload[key] }));

const i18nSource = ts.createSourceFile(i18nPath, fs.readFileSync(i18nPath, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
function collectExtra(node) {
  if (
    ts.isVariableDeclaration(node) &&
    ts.isIdentifier(node.name) &&
    node.name.text === "EXTRA" &&
    node.initializer &&
    ts.isObjectLiteralExpression(node.initializer)
  ) {
    for (const property of node.initializer.properties) {
      if (ts.isPropertyAssignment(property) && ts.isStringLiteral(property.name)) known.add(property.name.text.trim());
    }
  }
  ts.forEachChild(node, collectExtra);
}
collectExtra(i18nSource);

const oldTranslations = new Map();
if (oldZhPath && oldEnPath) {
  const oldZh = JSON.parse(fs.readFileSync(oldZhPath, "utf8"));
  const oldEn = JSON.parse(fs.readFileSync(oldEnPath, "utf8"));
  for (const key of Object.keys(oldZh)) {
    if (key !== "_meta" && typeof oldZh[key] === "string" && typeof oldEn[key] === "string") {
      oldTranslations.set(oldZh[key].trim(), oldEn[key]);
    }
  }
}

const missing = new Set();
for (const file of walk(sourceRoot)) {
  if (file === i18nPath) continue;
  const source = ts.createSourceFile(file, fs.readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true, file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  function visit(node) {
    const value = stringValue(node).trim();
    if (value && /[\u3400-\u9fff]/.test(value) && !known.has(value)) missing.add(value);
    ts.forEachChild(node, visit);
  }
  visit(source);
}

let matched = 0;
for (const value of [...missing].sort()) {
  const normalized = value.replace(/\s+/g, " ");
  let translation = oldTranslations.get(value.trim());
  if (!translation) {
    const candidates = currentPairs
      .filter((pair) => pair.zh.includes(value.trim()) || value.trim().includes(pair.zh))
      .sort((left, right) => Math.abs(left.zh.length - value.trim().length) - Math.abs(right.zh.length - value.trim().length));
    translation = candidates[0]?.en;
  }
  if (translation) matched += 1;
  console.log(oldZhPath ? `${normalized}\t${translation ?? ""}` : normalized);
}
console.error(`missing=${missing.size} old_matched=${matched}`);
if (!oldZhPath && missing.size) process.exitCode = 1;
