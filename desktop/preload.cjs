const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("itm", {
  platform: process.platform,
  windowControl: (action) => ipcRenderer.invoke("window-control", action),
  onWindowState: (callback) => {
    const handler = (_event, state) => callback(state);
    ipcRenderer.on("window-state", handler);
    return () => ipcRenderer.removeListener("window-state", handler);
  },
  chooseFolder: (title, extensions) => ipcRenderer.invoke("choose-folder", title, extensions),
  saveJson: (payload) => ipcRenderer.invoke("save-json", payload),
});

window.addEventListener("DOMContentLoaded", () => {
  document.documentElement.classList.add("electron-host");
});
