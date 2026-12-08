/** Electron preload bridge. In a plain browser the host is absent and calls no-op. */

type ElectronBridge = {
  platform?: string;
  windowControl?: (action: "minimize" | "toggle-maximize" | "close") => Promise<{ maximized: boolean }>;
  onWindowState?: (callback: (state: { maximized: boolean }) => void) => () => void;
  chooseFolder?: (title: string, extensions?: string[]) => Promise<string | null>;
  saveJson?: (payload: unknown) => Promise<{ path?: string; cancelled?: boolean }>;
};

function electron(): ElectronBridge | undefined {
  return typeof window === "undefined" ? undefined : (window as unknown as { itm?: ElectronBridge }).itm;
}

export const hasWindowControls = () => Boolean(electron()?.windowControl);

export const windowControl = (action: "minimize" | "toggle-maximize" | "close") => electron()?.windowControl?.(action);

export const onWindowState = (callback: (state: { maximized: boolean }) => void) => electron()?.onWindowState?.(callback);

export const chooseFolderNative = (title: string, extensions?: string[]) => electron()?.chooseFolder?.(title, extensions);

export const saveJsonNative = (payload: unknown) => electron()?.saveJson?.(payload);
