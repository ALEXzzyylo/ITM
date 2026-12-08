const { app, BrowserWindow, Menu, dialog, ipcMain } = require("electron");
const { spawn, spawnSync } = require("child_process");
const fs = require("fs");
const net = require("net");
const path = require("path");
const { openDialogOptions } = require("./lib/dialog-options.cjs");

const PROJECT_ROOT = path.resolve(__dirname, "..");
const DATA_ROOT = app.isPackaged
  ? path.join(path.dirname(process.execPath), "data")
  : path.join(PROJECT_ROOT, "dist", ".private", "dev-data");
if (!app.isPackaged) app.commandLine.appendSwitch("remote-debugging-port", "9225");
app.setName("ITM");
const ELECTRON_DATA_ROOT = path.join(DATA_ROOT, "electron");
const CRASH_DUMPS_ROOT = path.join(DATA_ROOT, "crash-dumps");
const LOGS_ROOT = path.join(DATA_ROOT, "logs");
for (const directory of [ELECTRON_DATA_ROOT, CRASH_DUMPS_ROOT, LOGS_ROOT]) {
  fs.mkdirSync(directory, { recursive: true });
}
app.setPath("userData", ELECTRON_DATA_ROOT);
app.setPath("sessionData", ELECTRON_DATA_ROOT);
app.setPath("crashDumps", CRASH_DUMPS_ROOT);
app.setAppLogsPath(LOGS_ROOT);

let backend = null;
let win = null;
let backendUrl = "";

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const port = server.address().port;
      server.close(() => resolve(port));
    });
  });
}

function backendSpec(port) {
  if (process.env.ITM_BACKEND_EXE) {
    return { exe: process.env.ITM_BACKEND_EXE, args: ["--port", String(port)], cwd: path.dirname(process.env.ITM_BACKEND_EXE), env: process.env };
  }
  if (!app.isPackaged) {
    const venvPython = path.join(PROJECT_ROOT, ".venv", "Scripts", "python.exe");
    const python = process.env.ITM_PYTHON || (fs.existsSync(venvPython) ? venvPython : "python");
    return {
      exe: python,
      args: ["-m", "itm", "--port", String(port)],
      cwd: PROJECT_ROOT,
      env: {
        ...process.env,
        PYTHONPATH: path.join(PROJECT_ROOT, "src"),
        ITM_DATA_DIR: process.env.ITM_DATA_DIR || DATA_ROOT,
      },
    };
  }
  const exe = path.join(process.resourcesPath, "backend", "itm-backend.exe");
  const env = {
    ...process.env,
    ITM_STATIC_DIR: path.join(process.resourcesPath, "app", "ui"),
    ITM_LOCALES_DIR: path.join(process.resourcesPath, "locales"),
  };
  return {
    exe,
    args: ["--port", String(port)],
    cwd: path.dirname(exe),
    env,
  };
}

function startBackend(port) {
  const spec = backendSpec(port);
  let launchError = "";
  backend = spawn(spec.exe, spec.args, {
    cwd: spec.cwd,
    env: spec.env,
    windowsHide: true,
    stdio: "ignore",
  });
  backend.on("error", (error) => {
    launchError = error.message;
    backend = null;
  });
  backend.on("exit", (code) => {
    if (!launchError && code) launchError = `backend exited with code ${code}`;
    backend = null;
  });
  return { url: `http://127.0.0.1:${port}`, error: () => launchError };
}

async function waitForBackend(url, timeoutMs = 60000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (!backend) return false;
    try {
      const response = await fetch(`${url}/api/status`);
      if (response.ok) return true;
    } catch {
      // not ready yet
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  return false;
}

function stopBackend() {
  if (!backend) return;
  const pid = backend.pid;
  backend = null;
  if (process.platform === "win32") {
    spawnSync("taskkill", ["/pid", String(pid), "/T", "/F"], { windowsHide: true });
  } else {
    try {
      process.kill(pid);
    } catch {
      // already gone
    }
  }
}

function prepareDataDir() {
  if (!app.isPackaged) return;
  fs.mkdirSync(DATA_ROOT, { recursive: true });
  process.env.ITM_DATA_DIR = DATA_ROOT;
}

async function createWindow() {
  prepareDataDir();
  const port = await freePort();
  const started = startBackend(port);
  backendUrl = started.url;
  const ready = await waitForBackend(backendUrl);
  if (!ready) {
    const detail = started.error();
    stopBackend();
    throw new Error(detail ? `Python backend failed to start: ${detail}` : "Python backend did not start");
  }

  win = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 500,
    minHeight: 400,
    show: false,
    backgroundColor: "#14161a",
    frame: false,
    thickFrame: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  Menu.setApplicationMenu(null);
  win.once("ready-to-show", () => win.show());
  win.on("closed", () => {
    win = null;
  });
  const syncWindowState = () => {
    if (win && !win.isDestroyed()) win.webContents.send("window-state", { maximized: win.isMaximized() });
  };
  win.on("maximize", syncWindowState);
  win.on("unmaximize", syncWindowState);
  win.webContents.once("did-finish-load", syncWindowState);
  await win.loadURL(backendUrl);
  if (process.env.ITM_DEVTOOLS === "1") win.webContents.openDevTools({ mode: "detach" });
}

ipcMain.handle("window-control", (event, action) => {
  const target = BrowserWindow.fromWebContents(event.sender);
  if (!target || target.isDestroyed()) return false;
  if (action === "minimize") target.minimize();
  else if (action === "toggle-maximize") target.isMaximized() ? target.unmaximize() : target.maximize();
  else if (action === "close") target.close();
  return { maximized: target.isMaximized() };
});

ipcMain.handle("choose-folder", async (event, title, extensions) => {
  const target = BrowserWindow.fromWebContents(event.sender);
  const result = await dialog.showOpenDialog(target, openDialogOptions(title, extensions));
  return result.canceled ? null : (result.filePaths[0] ?? null);
});

ipcMain.handle("save-json", async (event, payload) => {
  const target = BrowserWindow.fromWebContents(event.sender);
  const result = await dialog.showSaveDialog(target, {
    title: "导出选择 JSON",
    defaultPath: "itm_selections.json",
    filters: [{ name: "JSON", extensions: ["json"] }],
  });
  if (result.canceled || !result.filePath) return { cancelled: true };
  fs.writeFileSync(result.filePath, JSON.stringify(payload, null, 2), "utf8");
  return { path: result.filePath };
});

const lock = app.requestSingleInstanceLock();
if (!lock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });
  app.whenReady().then(createWindow).catch((error) => {
    console.error(error);
    app.quit();
  });
}

app.on("window-all-closed", () => {
  app.quit();
});

app.on("will-quit", () => {
  stopBackend();
});
