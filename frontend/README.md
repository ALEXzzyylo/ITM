# ITM — UI

React/Vite front end for **ITM — Isaac Texture Manager**. Electron owns the desktop window and starts the Python backend.
The interface is a working conflict console: it scans a Mods folder, groups visual resources into slots, lets you
choose one source per slot, previews ANM2 animations, audits dependencies, then applies or exports.

- **对接后端看 [HANDOVER.md](./HANDOVER.md)** —— 契约、目录与部署方式。
- **视觉与动效看 [DESIGN.md](./DESIGN.md)** —— 配色、字体、版式、动效规则。

## Run

```bash
cd frontend
npm install
npm run dev        # http://127.0.0.1:5178
npm run build      # writes ../src/itm/static
npm run check:i18n # checks static UI strings against locale coverage
npm run build:local-template # regenerates src/itm/locales/local.example.json
npm run preview    # preview the last Vite build
```

`vite.config.ts` proxies `/api` to `http://127.0.0.1:8765` for same-origin development.

## Data modes

| Mode | Command | Behaviour |
| --- | --- | --- |
| Mock (default) | `npm run dev` | Contract-shaped demo index, synthetic pixel sprites, simulated scan/apply/export jobs. |
| Real | `$env:VITE_ITM_MODE="real"; npm run dev` | Talks to the real backend through `/api`. |

All API logic is isolated in [`src/lib/api.ts`](src/lib/api.ts). Mock data lives in
[`src/data/mock.ts`](src/data/mock.ts) and mirrors the fields in [`../docs/API.md`](../docs/API.md).

## Dev query params

启动即进入某状态，回归截图用。都不影响真实后端。

| Param | Effect |
| --- | --- |
| `?setup=1` | 打开运行配置抽屉 |
| `?overlay=settings\|audit\|palette` | 打开指定弹层 |
| `?edit=anm2\|texture` | 打开第一个匹配槽的编辑弹窗 |
| `?image=1` | 打开图片预览 |
| `?focus=1` | 进入专注模式 |
| `?filter=1` | 展开条件面板 |
| `?theme=dark\|light` | 强制主题（否则用 `localStorage` 里的选择，默认深色） |
| `?fast=1` | 跳过 Mock 延迟 |

## Keyboard

`⌘K` 命令面板 · `/` 聚焦搜索 · `J` 下一个未选槽 · `1`–`9` 选当前槽第 n 个来源 · `F` 专注模式 ·
`A` 预检 · `S` 重新扫描 · `,` 运行配置 · `Esc` 关闭

## Structure

```
src/
  App.tsx                 单页壳、快捷键、输入模态标记、弹层编排
  state/store.tsx         全局状态、筛选、四类草稿、审计、任务、批量操作、专注模式
  lib/api.ts              唯一 API 适配层（Mock / Real）
  lib/theme.ts            黑白主题读写与持久化
  lib/native.ts           Electron preload 桥接（窗口控制、原生对话框）
  lib/labels.ts           语义标签与提示文案
  lib/pixel.ts            合成像素预览与 ANM2 sprite sheet
  data/mock.ts            示例分组 / 来源 / 审计 / 任务
  components/
    TopBar ScanBar StatsBar ActionBar Sidebar FilterPanel
    GroupDetail SlotSection SourceCard Badge Anm2Preview MixPanel
    Anm2EditModal TextureEditModal ImageModal
    SettingsModal ConfirmModal AuditModal JobOverlay CommandPalette
    Modal Motion Kinetic ui Toast
  styles/theme.css        唯一样式层
```

`styles/theme.css` is the only stylesheet. Demo sprites are authored SVG pixel art, not game assets.
