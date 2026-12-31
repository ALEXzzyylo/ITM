const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");
const electronDist = path.join(__dirname, "node_modules", "electron", "dist");
const backendSrc = path.join(root, "dist", "backend");
const out = path.join(root, "dist", "selfuse");
const appDir = path.join(out, "resources", "app");
const uiDir = path.join(appDir, "ui");
const backendDir = path.join(out, "resources", "backend");
const localesDir = path.join(out, "resources", "locales");
const staticSrc = path.join(root, "src", "itm", "static");
const dataBackup = path.join(root, "dist", ".selfuse-data-preserve");

if (!fs.existsSync(path.join(backendSrc, "itm-backend.exe"))) {
  throw new Error("Run build.bat first. dist/backend/itm-backend.exe is missing.");
}
if (!fs.existsSync(path.join(staticSrc, "index.html"))) {
  throw new Error("Frontend build is missing. Run npm --prefix frontend run build first.");
}

function cleanOutput(dir) {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) cleanOutput(full);
    else {
      try {
        fs.unlinkSync(full);
      } catch (error) {
        // External indexers may briefly lock this stock Electron file; it is unused when resources/app exists.
        if (entry.name !== "default_app.asar") throw error;
      }
    }
  }
}

const existingData = path.join(out, "data");
if (fs.existsSync(existingData)) fs.renameSync(existingData, dataBackup);

try {
  cleanOutput(out);
  fs.mkdirSync(appDir, { recursive: true });
  fs.mkdirSync(backendDir, { recursive: true });
  fs.mkdirSync(localesDir, { recursive: true });
  fs.cpSync(electronDist, out, {
    recursive: true,
    filter: (src) => path.basename(src) !== "default_app.asar",
  });
  fs.renameSync(path.join(out, "electron.exe"), path.join(out, "ITM.exe"));
  try {
    fs.rmSync(path.join(out, "resources", "default_app.asar"), { force: true });
  } catch {
    // Locked by an external process; harmless since resources/app takes precedence.
  }
  for (const name of ["main.cjs", "preload.cjs"]) fs.copyFileSync(path.join(__dirname, name), path.join(appDir, name));
  fs.cpSync(path.join(__dirname, "lib"), path.join(appDir, "lib"), { recursive: true });
  fs.cpSync(staticSrc, uiDir, { recursive: true });
  fs.cpSync(path.join(root, "src", "itm", "locales"), localesDir, { recursive: true });
  const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, "package.json"), "utf8"));
  fs.writeFileSync(path.join(appDir, "package.json"), JSON.stringify({ name: pkg.name, version: pkg.version, main: "main.cjs" }, null, 2));

  fs.cpSync(backendSrc, backendDir, { recursive: true });
  console.log(out);
} finally {
  if (fs.existsSync(dataBackup)) {
    fs.mkdirSync(out, { recursive: true });
    fs.renameSync(dataBackup, path.join(out, "data"));
  }
}
