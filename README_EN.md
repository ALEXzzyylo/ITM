<div align="center">

<img src="icon.svg" width="160" height="160" alt="ITM icon">

# ITM — Isaac Texture Manager

**Appearance resource conflict organizer for The Binding of Isaac: Repentance+**

Windows desktop app · per-file source selection · ANM2 animation mixing · runs locally

**Current version: 0.1.0 Beta 2**

</div>

[简体中文](README.md) | English

---

## What is ITM

ITM (Isaac Texture Manager) organizes resource conflicts caused by stacking multiple appearance mods.

Isaac appearance resources are scattered across `content/`, `resources/`, `resources-dlc3/`, and often include numbered copies, case variants, ANM2 animations, and multi-spritesheet dependencies. Reordering mods usually makes one whole mod override another, so it is difficult to decide precisely which file should take effect.

ITM works like this:

1. Scan visual resources under the Mods folder.
2. Build resource slots from logical paths, the vanilla catalog, and semantic grouping.
3. Pick a source for each slot independently: any mod, a backup, or vanilla.
4. Physically keep only the selected file instead of creating an extra override mod.
5. Export a cleaned Mods folder, or apply the result directly to the current Mods folder.

It is aimed at appearance pack authors and users who install several overlapping appearance mods.

---

## Features

### Per-file conflict resolution

- Detects overrides of the same logical path across mods.
- Distinguishes `content/`, `resources/`, and `resources-dlc3/`.
- Path comparison is case-sensitive, so `CharacterMenu.anm2` and `charactermenu.anm2` are not treated as the same conflict.
- Numbered copies such as `foo (2).png` are handled as redundant candidates, not runtime files.
- Identical content can be hidden or auto-merged without silently merging different physical sources.
- Vanilla can be selected as the final source.

### Semantic grouping

- Item icons and costumes are grouped by item ID.
- Boss textures, portraits, and health-bar icons are grouped by vanilla entity data.
- Character colors, body parts, forms, and state variants are grouped by base name.
- Related resources are kept together, while every slot remains independently selectable.

### ANM2 animations and spritesheets

- Preview the spritesheets used by an ANM2.
- Play looping animations with selectable animation and speed.
- Positions frames by XPivot / YPivot to approximate in-game cropping and playback.
- Supports multi-spritesheet ANM2 mixing.
- Mixed results provide an animation preview and static image previews per spritesheet.
- Image preview supports zoom in/out, fit, 1:1, and a white background toggle.

### Dependency and compatibility preflight

ITM records relationships between ANM2 files and textures and checks before apply/export:

- Whether textures referenced by the ANM2 exist.
- Whether layers reference missing spritesheets.
- Whether animations reference missing layers.
- Whether the ANM2 and its textures come from different mods.
- Whether the current selection differs from the ANM2's original matching textures.
- Whether a custom ANM2 differs from vanilla in layers or animations.

Warnings have two levels:

- **Error**: missing files, invalid references, and other definite problems block apply/export.
- **Info**: structure differences, cross-source mixing, crop overflow, etc. may be intentional mod design and do not block the operation.

### Related resource navigation

ANM2 files and textures are linked bidirectionally. The detail panel can jump to a related resource without clearing the current search or filters, which helps check whether an ANM2 should change together with its textures.

### Currently active source

ITM reads the mod load order from the latest Isaac log and combines it with DLC / base namespace priority to mark the source actually used by the game. When a mod has no normal file, vanilla is marked as active.

### Backup and rollback

- Optionally back up the whole Mods folder before applying.
- The backup path and toggle are saved for the next launch.
- A backup folder can be added as an extra scan source.
- When only one mod has a resource but a backup still contains the file, it appears as a "backup comparison" even if both files are identical.
- Resources already restored to vanilla but still present in a backup appear as "backup rollback items".
- Backup comparisons and rollback items are not real conflicts but appear in the default pending list.
- Selecting a backup source writes the file back into the Mods folder.
- Backup files do not affect the game; compatibility is checked only when restoring.

### Incremental scanning

- File hashes, ANM2 structures, and dependency results are cached.
- Unchanged files are not re-hashed or re-parsed.
- External adds, deletes, renames, replacements, and in-place edits are detected.
- On Windows, file signatures combine NTFS change time, file ID, size, mtime, and head/middle/tail sample hashes.
- After apply/export, only changed files are reprocessed and affected slots are updated.

### Other

- Native JSON selection import and export.
- Notes are saved per resource group.
- Unapplied selections are stored as drafts; a successful apply clears them.
- Clicking an already selected source cancels the selection.
- Global clear-all for selections.
- Optionally apply only items visible under the current search and filters.
- Real conflicts and redundant copies are counted and filtered separately.

---

## Requirements

- Windows 10 / Windows 11 x64.
- The Binding of Isaac: Repentance+.
- Microsoft Edge WebView2 Runtime.
  - Usually included with Windows 11.
  - If no window appears, install the WebView2 Runtime.

The EXE build does not require Python.

---

## Installation and first launch

A GitHub Beta release typically provides a ZIP containing:

- `ITM.exe`
- `locales/` — external language packs

Extract them into the same folder and run `ITM.exe`. Files under `locales/` can be edited directly, and new languages can be added.

Optional extra files:

- `ITM.ico` — program icon for shortcuts.
- `ITM_vanilla_resources.zip` — vanilla resources for the classification database. It is large and is not included in the default download. Place it next to `ITM.exe` if needed.

On first scan, the vanilla resource ZIP is extracted to `data/vanilla_resources/` next to the program, so the first scan may be slower.

### EXE only

`ITM.exe` alone also starts. You then need to specify vanilla resources in "Advanced settings → Vanilla resource pack / extracted folder". Without it, mod conflict scanning still works, but vanilla classification, semantic grouping, and vanilla previews are limited.

Without the `locales/` folder, ITM uses the built-in language packs, so the UI still works, but external language editing/adding is unavailable.

### Vanilla resource layout

The root of the vanilla resource ZIP should contain `resources/`, for example:

```text
ITM_vanilla_resources.zip
└─ resources/
   ├─ gfx/
   │  ├─ characters/
   │  ├─ costumes/
   │  ├─ items/
   │  ├─ bosses/
   │  ├─ monsters/
   │  └─ ...
   ├─ entities2.xml
   ├─ items.xml
   ├─ players.xml
   └─ costumes2.xml
```

You can also select an already extracted `resources` folder, or a folder containing it.

If your ZIP uses another filename, place it anywhere and select it in "Advanced settings".

---

## Basic workflow

### 1. Select the Mods folder

Choose a folder like:

```text
...\The Binding of Isaac Rebirth\mods
```

The game folder is inferred from the parent of the Mods folder.

### 2. Scan

Click "Scan / Refresh cache".

After scanning, the left side shows semantic groups, the middle shows the slots in the selected group, and the right side shows sources and previews for the active slot.

### 3. Select a source

Each slot can use:

- a normal file from any mod;
- a numbered copy;
- a backup source;
- vanilla.

"Active now" marks the source currently used by the game.

Clicking an already selected source cancels the selection.

### 4. Check related resources

For ANM2 resources, the detail panel lists referenced textures. Clicking a related resource jumps to it while keeping the current filters.

If you replace only a texture, also check whether the matching ANM2 should be replaced.

### 5. Apply or export

The bottom bar has two actions:

- **Apply directly**: modifies the current Mods folder.
- **Export cleaned Mods folder**: copies the current Mods folder first, then applies selections to the copy without touching the original.

For the first run, prefer export, verify the result, then apply directly.

---

## Advanced settings

### Vanilla resources

Specify the vanilla resource ZIP or an extracted folder. If empty, ITM looks for `ITM_vanilla_resources.zip` next to the EXE.

### Backup comparison folder

Use a backup folder as an extra scan source. With "Show backup rollback items" enabled, mod files that no longer exist can be restored.

### Apply backup

- With "Back up the Mods folder before each apply", the whole Mods folder is backed up first.
- Choose a parent folder; ITM creates a new timestamped backup subfolder there.
- Disable the toggle to apply without a backup.

### Apply and cleanup options

These settings are saved locally and reused on the next launch:

- Jump to the next slot after selecting.
- Apply only items visible in the current list.
- Sync base-resource selections to DLC.
- Remove redundant copies on apply/export.
- Back up the Mods folder before each apply.
- Show vanilla-only differences and backup rollback items.

Search, category, type, and compatibility filters are not cached.

- Import / export selections JSON.
- Clear all redundant copies.
- Auto-merge identical content.
- Clear all selections.

---

## Interface language

- Follows the system language by default; English and Simplified Chinese are built in.
- The `locales/` folder next to the program is the external language pack directory and takes priority over built-in packs.
- Language packs are plain JSON files and can be edited directly.
- To add a language, copy `locales/en.json` to `locales/ja.json`, change `_meta.nativeName` (the name shown in the language menu), translate the content, restart ITM, and select it under "Advanced settings → Language".
- If an external file is missing, or some keys are missing, ITM falls back to the built-in pack or English without failing to start.
- The selected language is saved to the local configuration.
- Only UI text, buttons, messages, and dialogs are translated. Mod names, resource paths, group titles, and in-game resource names are kept as-is.
- Backend error messages and operation progress use the same language packs.

The built-in packs in the source tree live in `src/itm/static/locales/`. Building the self-use version copies them to `dist/selfuse/locales/`.

---

## ANM2 mixing

Open an ANM2 slot and click "Mix mode".

1. Choose a base ANM2.
2. Assign a source for each spritesheet ID.
3. Review the composite animation preview and per-sheet static images.
4. The planned result remains visible after closing mix mode.
5. On apply/export, ITM rewrites the ANM2 spritesheet paths and places replacement images in the corresponding `__itm_mix` folder.

Notes:

- Mixing works per spritesheet and does not automatically merge missing animation layers.
- If the base ANM2 lacks a functional layer such as `Sign`, replacing spritesheets cannot restore that layer.
- Structure differences are informational only, because many mods intentionally use their own animation setup.

---

## Selection cache behavior

ITM distinguishes two selection states:

- **Unapplied draft**: changes are restored on the next launch.
- **Applied**: a successful direct apply clears selections and mixes while keeping notes.

Old caches without a draft flag are treated as applied and are not restored on startup.

---

## Data and privacy

ITM runs entirely locally and does not upload mods, resources, selections, or screenshots.

The program stores the following in `data/` next to itself:

- path configuration;
- vanilla classification database;
- scan cache;
- file signatures and ANM2 structure cache;
- unapplied selection drafts and notes.

Deleting `data/` clears these caches. The next scan rebuilds them and does not modify the Mods folder.

---

## Run from source

Python 3.10 or newer is required; Python 3.12 is recommended.

```bash
python -m venv .venv
.venv\Scripts\activate
python -m pip install -e .[dev]
python -m pytest -q
```

Run:

```bash
python -m itm
```

Or after installing the console entry point:

```bash
itm
```

Start only the local API:

```bash
python -m itm --headless
```

---

## Build the Windows EXE

ITM has two output folders:

- `dist/selfuse/`: self-use build that keeps the `data/` cache for development and personal testing.
- `dist/release/`: release build containing `ITM.exe`, `locales/`, and optionally `ITM.ico`.

### Build the self-use version

```bat
build.bat
```

Output:

```text
dist/selfuse/ITM.exe
```

The self-use build does not delete the existing `data/` cache.

### Create the release version

The self-use build must be tested manually before creating a release:

```bat
release.bat
```

The script asks for confirmation, then copies release files from `dist/selfuse/` to `dist/release/`. `ITM.exe` is required; `locales/` and `ITM.ico` are copied when present. `data/` is never copied.

Build outputs, virtual environments, caches, and local data are excluded by `.gitignore` and should not be committed.

---

## Project structure

```text
ITM/
├─ src/itm/
│  ├─ app.py                    # Local API, desktop entry, job progress
│  ├─ scanner.py                # Scanning, conflict model, incremental cache
│  ├─ exporter.py               # Direct apply and clean export
│  ├─ catalog.py                # Vanilla classification database
│  ├─ anm2.py                   # ANM2 preview description
│  ├─ anm2_profile.py           # ANM2 structure and crop analysis
│  ├─ compat.py                 # Selection preflight
│  ├─ i18n.py                   # Backend language pack loading and translation
│  └─ static/
│     ├─ index.html             # UI structure
│     ├─ style.css              # UI styles
│     ├─ app.js                 # UI logic
│     ├─ i18n.js                # Frontend language loading and lookup
│     └─ locales/               # Built-in packs (copied next to the EXE on build)
├─ tests/                       # Automated tests
├─ icon.svg                     # Vector icon source
├─ icon.ico                     # Multi-size Windows icon
├─ itm_entry.py                 # PyInstaller entry point
├─ build.bat                    # Build the self-use version
├─ release.bat                  # Create a release from the tested self-use build
├─ make_release.py              # Release copy and verification script
├─ pyproject.toml               # Python package configuration
├─ README.md
```

---

## Beta notes

This is an early Beta. The core workflow is usable, but these areas are still being refined:

- Semantic grouping and name matching may still misgroup a few resources.
- ANM2 previews approximate the game, but complex interpolation, rotation, transparency, and special animations may differ slightly.
- Multi-spritesheet mixing is experimental.
- "Active now" depends on the mod load order in the latest Isaac log; missing logs or changed order can make it inaccurate.
- Backup restore is a file-level rollback and does not fix problems caused by a mod's own Lua logic.

### Suggested test path

1. Back up the whole Mods folder.
2. Test with "Export cleaned Mods folder" first.
3. Verify that only the intended sources remain in the export.
4. Test vanilla rollback, DLC / base resources, ANM2 multi-sheet mixing, and backup restore.
5. Use "Apply directly" only after confirming the result.

---

## FAQ

### The first scan is slow

The first scan traverses mods, computes hashes, builds the vanilla catalog, and parses ANM2 files. Later scans use the incremental cache.

### No window appears

Make sure the Edge WebView2 Runtime is installed. You can also run:

```bash
python -m itm --browser-fallback
```

to open the UI in your default browser.

### Why does a mod break after choosing vanilla

Some functional mods check whether their own resources exist. Choosing vanilla deletes the mod file, which can fail that self-check. To use vanilla appearance, usually disable the functional mod instead of replacing only its resources.

### Why does DLC sync not copy every resource

Sync only triggers for cross-mod DLC / base override conflicts when a base source is selected. DLC automatically falls back to base resources when its own copy is missing, so not every file needs duplication.

### Why do backups show "Check before restore"

Backup files do not participate in the running game. ITM checks their dependencies and structure only when you choose to restore them, to avoid writing broken resources back into the Mods folder.

### How to clear the cache

Close ITM and delete the `data/` folder next to the program. The next launch rebuilds the catalog and scan cache.

---

## License

MIT License. See [LICENSE](LICENSE).
