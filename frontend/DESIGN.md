# ITM — Design Direction

Mode: **Operate** — a working desktop console, single page, no route views.

## Thesis

The interface is a continuation of the original beta UI: same three-level
hierarchy (group → slot → source card), same collapsible path/scan panel, same stats line, same fixed action bar,
same focused edit windows and draft semantics. Everything without a beta-special design is re-imagined.

The visual language is **laser foil, deconstructed**: a graphite instrument whose edges refract, with the grid
broken on purpose. The ground is neutral and carries no hue; the interface colour is silver; the spectrum is a
*material* — it lives on edges, beams and the chosen card's ground, never as gradient text. The **active slot is
the stage**: its name is set in display type and a vertical ruler runs down its edge. Selecting a source changes
its material, never its geometry. Nothing glows, nothing is grained, nothing is ambient-lit.

Special designs carried over from beta and kept (beautified, never removed):

- Semantic badges with hover/focus tooltips (custom styled tip, 120ms, portal-positioned).
- ANM2 layer editing and PNG region editing as **focused modal windows**, draft-based (operations only write on apply/export).
- Image preview modal: wheel zoom, drag pan, double-click fit/1:1, white background.
- Radio re-click deselects; auto-next unselected slot; smooth centering of the active slot.
- Batch ops: group vanilla / first-mod / clear; global merge-same-content, clear-redundancies, clear-all.
- Mix recipes with live composite preview; compatibility panels with advice; related-resource and naming-variant jumps.
- Audit gate: errors block apply/export, warnings listed in confirm, info never blocks.

## Palette

Two themes, one geometry. `html[data-theme]` flips the ground and the ramp; the spectrum deepens in light mode so
it still reads on white. Components, spacing and motion are identical in both. Default is dark; the choice
persists in `localStorage` and `?theme=dark|light` overrides it for a session. The flip adds `theme-switching`
to `<html>`, which kills every transition for the one frame it takes — otherwise elements that transition
`background` lag a frame behind the ones that do not, and the page tears.

### Dark

| Role | Value | Use |
| --- | --- | --- |
| Graphite ground | `#090a0c` | app ground |
| Surface | `#0d0f12` | top bar, sidebar, scan bar, drawer, action bar |
| Panel | `#121418` | cards, modals, popovers |
| Raised / Overlay | `#191c21` / `#21252b` | hover, inputs, pressed |
| Border | `#1b1f25` / `#252a32` / `#343b45` | hairline / control / hover |
| Text | `#eef1f5` | primary text, numbers |
| Secondary | `#b9c0c9` / `#8b95a1` / `#727c89` | text tiers (all ≥ 4.5:1 on surface) |
| Silver | `#eef2f7` (hover `#ffffff`, ink `#08090b`) | selection, primary action, active rows |
| Laser spectrum | `#7fe7ff` `#9af0d4` `#f3f7ff` `#c8baff` `#ff9fc9` | edges, beams, chosen card |
| Mint | `#46cf9b` | vanilla / effective / complete |
| Amber | `#e9a04a` | backup / warning / texture-target side |
| Blood | `#f0565e` | error / real conflict / danger |
| Sky | `#5ec8f5` | info / DLC / related / texture-source side |
| Lilac | `#b9a8f5` | edit & mix drafts |

### Light

| Role | Value |
| --- | --- |
| Ground / surface / panel | `#ffffff` / `#f6f7f9` / `#ffffff` |
| Raised / overlay | `#eef0f4` / `#e3e6ec` |
| Border | `#e2e5eb` / `#cfd4dd` / `#b2bac7` |
| Text tiers | `#0b0d11` / `#39414d` / `#5d6673` / `#7f8896` |
| Silver (now ink) | `#0b0d11`, ink-on-silver `#ffffff` |
| Spectrum | `#0a9fd0` `#12b08c` `#38414e` `#7658e0` `#de3f88` |

Badges are borderless tinted chips (10% alpha ground, full-chroma text). Semantic colours appear in badges, dots
and numbers only — never as a row ground. The spectrum is drawn in four places: the 2px edge and washed ground of
the chosen source card, the 2px left bar of the active group/slot/rail row, progress and scan beams, and the 2px
modal lid. **No gradient text** — emphasis comes from size and weight. No ambient gradient,
no grain, no glow wash, no filled gradient.

## Type

- **Anton** — display: the active slot's name, the rail index, every modal head, the view counts. A condensed
  heavy grotesque; no variable axes, so weight stays 400 and tracking stays near zero.
- **Inter Variable** — interface, buttons, labels.
- **Noto Sans SC Variable** — Chinese, so weights 550/650/750 render exactly instead of snapping to 400/700.
- **JetBrains Mono** — paths, hashes, frame counts, coordinates.
- Chinese-first copy; English only for identifiers and data.

## Layout

- **The group index runs the full height of the window.** The top bar, scan bar and stats line sit over the
  detail pane only, so the list keeps every pixel the strips would have cost it. The action bar spans the full
  width underneath both.
- Flat 50px top bar: wordmark, mods path, audit, **运行配置** (the primary control, with its `,` key shown),
  then two quiet icons: command palette and the light/dark toggle.
- **Electron title bar.** The top bar doubles as the title bar in a frameless window. The brand and path strip are
  drag regions; minimize, maximize/restore and close are in-app controls on the same layer as other content, so
  Settings, image previews and modals cover them. In a plain browser no window controls are rendered.
- Slim read-only **scan bar**: current mods path + last-scan/cache status + 「路径与配置」(opens drawer) +
  silver 「扫描 / 刷新缓存」 with a spectrum progress beam while scanning. No editable config lives here.
- 38px stats line with animated counters, clickable real-conflict reset, detail popover (ScanStats + mod order).
- Sidebar (300px, full height) = search + **one row of four saved views** (待处理/全部/备份项/冗余, label over count in
  display type, the active cell wearing a spectral border that slides between cells) + **removable filter chips**
  + the 条件 button + state-coloured group rows with a shared-layout highlight. The whole filter chrome is about
  150px tall, so the group list keeps its room.
- The 条件 panel is a three-column popover (680×380) with **one control idiom: the row**. Every row is glyph +
  label + proportion bar + count; the glyph is a square for multi-select and a circle for single-select, which is
  the only thing that differs. Columns: conflict types (multi) · compatibility (single) · category (single,
  scrollable) and state (multi). Its footer is sticky so 完成 stays reachable.
- Detail: group head (slot nav + batch actions) + 250px slot list + **34px vertical ruler** (active slot index
  and kind, set bottom-to-top) + scrolling stacked slot sections + group note.
- **The active slot is the stage.** Its name becomes display type (`clamp(30px, 3.6vw, 64px)`) and takes one
  line whenever the pane allows it; `text-wrap: balance` only matters when a long name genuinely has to wrap.
  Source cards keep one geometry: choosing one changes its edge and ground, never its size or layout.
- Fixed 54px action bar: pre-audit, direct apply, silver export.
- **Settings = the single config surface**: right drawer with icon section rail (磁盘路径 / 扫描范围 / 裁决写回 /
  语言 / 草稿批量), shared-layout highlight, immediately-persisting toggles, live "next scan includes" impact
  badges, separated danger card. ALL paths and options live here only. First run auto-opens the drawer.
- **Focus mode** (`F`): scan bar, stats, sidebar, slot list and ruler step aside, the source grid widens, a pill
  above the action bar exits. Nothing else changes — same data, same actions.
- Modals: confirm (inline audit), audit, job, image, ANM2 edit wizard, texture editor, palette. Every modal head
  is display type; the ANM2 wizard's chosen target and the texture editor's canvas panels follow the same
  material rules as the console.
- **Wizards keep a fixed frame.** `modal-tall` (720px, 80vh) and `modal-xl` hold their size across steps, and the
  ANM2 wizard's preview lives in a reserved slot, so switching target re-parses the animation without the window
  resizing or its entrance replaying.

Radii 6 / 8 / 12px. Scrollbars styled in palette. Focus ring 2px spectrum cyan. Caret is spectrum cyan.

## Motion

Motion is split by **frequency**. Context changes and outcomes carry the expression; the triage click does not.

- **Kinetic type** — the active slot's name and the group title rise character by character (520ms expo-out,
  20ms per character), grouped by word so lines still break at spaces. Remounts on slot/group change.
- **Directional stage entrance** — the incoming slot's source grid slides in from the side the stage is
  travelling from (460ms expo-out), so forward and backward navigation read differently.
- **Selection beam** — choosing a source runs one lap of a conic spectrum beam around its edge (420ms expo-out),
  then rests. **A keyboard pick does not animate** (`html[data-input="key"]`): `1`–`9` is a high-frequency
  action and a beam per pick would strobe.
- **Type-on** — the chosen source's hash reveals in 16 discrete steps (380ms), not a fade.
- **Refraction** — every source card's 1px edge becomes a faint spectrum whose angle follows the pointer; the
  chosen card's edge is the same material at full strength, 2px, over a spectral wash. Its box does not move.
- Staged app entrance (topbar→setup→stats→workspace→actionbar, 40ms stagger, once).
- Group & slot active highlight slide via shared `layoutId`; views underline and settings rail likewise.
- Counters tween; selection check pops; source cards lift 2px on hover and press 0.99; buttons press 0.98; primary
  buttons carry a foil sheen that tracks the pointer.
- **Wizards** — step content swaps with a directional slide (`StepFlow`: forward from the right, back from the
  left, exits subtler than entries); the stepper's active marker slides between steps via shared `layoutId`;
  picker rows and canvas panels rise in a 32ms stagger.
- Modal enter on expo-out with a blur that resolves (380ms); **exit** fades the scrim (150ms) and settles the
  window down and out of focus (380ms). Exits are subtler than entries: smaller travel, faster.
- Easing is split by job: `--ease` (`cubic-bezier(.22,1,.36,1)`, quint out) for hover and state changes so they
  settle instead of snapping; `--ease-out` (`cubic-bezier(.16,1,.3,1)`, expo out) for arrivals;
  `--ease-in` (`cubic-bezier(.7,0,.84,0)`) for departures. No built-in `ease`, no overshoot curves, no
  scroll-jacking, no parallax, no timed ambient loops.
- `prefers-reduced-motion` rests everything, including the beam, the kinetic type (which then renders as plain
  text) and the wizard transitions.

## Keyboard

`⌘K` palette · `/` search · `J` next unresolved slot · `1`–`9` pick the nth source of the active slot ·
`F` focus mode · `A` audit · `S` rescan · `,` settings · `Esc` close.

## Response

- ≥1200: two-pane console, ruler visible, chosen source spans two columns.
- ≤940: stacked workspace, horizontal slot chips, ruler hidden, single-column sources.
- ≤600: compact top bar, scrolling stats, grid action bar with balanced labels.
- 320: no horizontal overflow.

## Bridge

`src/lib/api.ts` is the only adapter (Mock / Real). Drafts (`selections`, `notes`, `mixes`, `anm2_edits`,
`texture_edits`) persist through `/api/selections` with `selection_key` validation; audit/apply/export carry all
four draft maps. Dev query params: `?setup=1`, `?overlay=settings|audit|palette`, `?edit=anm2|texture`,
`?image=1`, `?focus=1`, `?filter=1`, `?theme=dark|light`, `?fast=1`.
