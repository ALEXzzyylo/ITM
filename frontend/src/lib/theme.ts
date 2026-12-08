import { useEffect, useState } from "react";

export type Theme = "dark" | "light";

const KEY = "itm-theme";

function initial(): Theme {
  try {
    const fromUrl = new URLSearchParams(location.search).get("theme");
    if (fromUrl === "dark" || fromUrl === "light") return fromUrl;
    const stored = localStorage.getItem(KEY);
    if (stored === "dark" || stored === "light") return stored;
  } catch {
    /* storage unavailable — fall through to the default */
  }
  return "dark";
}

function apply(theme: Theme) {
  const root = document.documentElement;
  root.classList.add("theme-switching");
  root.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", theme === "dark" ? "#090a0c" : "#ffffff");
  void root.offsetHeight; // flush the new values with transitions off, then re-enable them
  root.classList.remove("theme-switching");
}

export function useTheme() {
  const [theme, setTheme] = useState<Theme>(initial);

  useEffect(() => {
    apply(theme);
    try {
      localStorage.setItem(KEY, theme);
    } catch {
      /* not persisting is acceptable */
    }
  }, [theme]);

  return { theme, toggle: () => setTheme((t) => (t === "dark" ? "light" : "dark")) };
}
