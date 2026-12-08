import { useEffect, useState } from "react";
import { Copy, Maximize2, Minus, X } from "lucide-react";
import { hasWindowControls, onWindowState, windowControl } from "../lib/native";

export function WindowControls() {
  const [maximized, setMaximized] = useState(false);

  useEffect(() => onWindowState((state) => setMaximized(state.maximized)), []);

  if (!hasWindowControls()) return null;

  return (
    <div className="window-controls" role="group" aria-label="窗口控制">
      <button className="window-control" onClick={() => windowControl("minimize")} aria-label="最小化">
        <Minus size={15} />
      </button>
      <button
        className="window-control"
        onClick={async () => {
          const state = await windowControl("toggle-maximize");
          if (state) setMaximized(state.maximized);
        }}
        aria-label={maximized ? "还原窗口" : "最大化"}
      >
        {maximized ? <Copy size={13} /> : <Maximize2 size={13} />}
      </button>
      <button className="window-control is-close" onClick={() => windowControl("close")} aria-label="关闭窗口">
        <X size={16} />
      </button>
    </div>
  );
}
