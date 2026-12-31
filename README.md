<div align="center">

<img src="icon.svg" width="160" height="160" alt="ITM icon">

# ITM — Isaac Texture Manager

**Appearance resource conflict organizer for The Binding of Isaac: Repentance+**

Windows desktop app · per-file source selection · ANM2 mixing and structure inspection · runs locally

**Current version: 1.0.1**

</div>

[简体中文](README_zh-CN.md) | English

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

## Demo

<p align="center">
  <img src="Media/overview.gif" width="860" alt="ITM overview: grouped conflicts, source cards, previews, and the action bar">
</p>

### Resolve one slot at a time

<p align="center">
  <img src="Media/source-selection.gif" width="620" alt="Selecting and replacing a source for one conflicting resource slot">
</p>

### Filter and inspect the index

<table>
  <tr>
    <td valign="top" width="50%">
      <img src="Media/filters.png" width="100%" alt="Multi-select conflict, compatibility, category, and state filters">
      <br><sub>Multi-select conflict, compatibility, category, and state filters.</sub>
    </td>
    <td valign="top" width="50%">
      <img src="Media/scan-statistics.png" width="100%" alt="Scan statistics for mods, files, conflicts, sources, and caches">
      <br><sub>Scan statistics and incremental-cache details.</sub>
    </td>
  </tr>
</table>

### Preview animations, layers, and mixed sheets

<table>
  <tr>
    <td align="center" valign="top">
      <img src="Media/animation-preview.gif" width="250" alt="ANM2 animation playback and frame stepping">
      <br><sub>ANM2 playback, frame stepping, speed, and interpolation.</sub>
    </td>
    <td align="center" valign="top">
      <img src="Media/anm2-layers.gif" width="200" alt="ANM2 layer and region preview">
      <br><sub>Layer visibility and crop-region inspection.</sub>
    </td>
    <td align="center" valign="top">
      <img src="Media/anm2-mixing.gif" width="520" alt="Mixing spritesheets from different ANM2 sources">
      <br><sub>Choose a base ANM2 and mix individual spritesheets.</sub>
    </td>
  </tr>
</table>

### Inspect images and configure the app

<table>
  <tr>
    <td valign="top">
      <img src="Media/image-preview.gif" width="520" alt="Zooming, panning, fitting, and changing the image preview background">
      <br><sub>Wheel zoom, drag panning, fit/1:1, and a white background toggle.</sub>
    </td>
    <td align="center" valign="top">
      <img src="Media/settings.gif" width="270" alt="Runtime paths, scan scope, write-back rules, language, and drafts">
      <br><sub>Runtime paths, scan scope, write-back rules, language, and drafts.</sub>
    </td>
  </tr>
</table>

### Move around quickly

<table>
  <tr>
    <td align="center" valign="top">
      <img src="Media/command-palette.png" width="360" alt="Command palette with scan, audit, apply, export, navigation, and draft actions">
      <br><sub>Command palette for scan, audit, apply, export, navigation, and drafts.</sub>
    </td>
    <td valign="top">
      <img src="Media/theme-switching.gif" width="100%" alt="Switching between the dark and light interface themes">
      <br><sub>Dark and light themes share the same layout.</sub>
    </td>
  </tr>
</table>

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
- Animations loop over their full timeline, built from each frame's `Delay` and per-layer frame timing, so tracks with different frame counts or longer delays stay in sync; animation and speed are selectable.
- Fits the whole animation's bounding box to the preview canvas and centers it, using one scale for all layers; frames are positioned by X/Y Position, XPivot / YPivot, rotation, scale, and shear to approximate in-game playback.
- Previews step frames by default at 0.25× speed and can switch to ANM2 interpolation (interpolated frames transition from the previous frame to the current one); animation and speed are selectable.
- Double-click the canvas or click the enlarge button to open a larger animation preview.
- Layer-region viewer: colors each layer's frame crop regions with animation filtering, hover highlighting, and per-layer visibility; region rectangles use the same tick-to-frame timing as playback.
- Supports relative DLC paths such as `..\..\resources-dlc3\...`.
- Supports multi-spritesheet ANM2 mixing.
- Mixed results provide an animation preview and static image previews per spritesheet.
- Image preview supports zoom in/out, fit, 1:1, and a white background toggle.
- Experimental ANM2 editing: add/remove layers and animations, and change spritesheet references; edits stay in a draft until apply/export.

### PNG texture region replacement (experimental)

- Click "Texture region edit" on a PNG slot, then choose a target source and a region source from the same slot.
- Drag on either the target or source image (the source is only used for positioning and is never modified). Rectangles can be moved and resized by their corners. Full RGBA replacement (including transparent pixels) is the default; switch to opaque-only pasting if needed.
- Regions are copied at the same coordinates, suitable for same-size variants or extended Mod canvases; pixels outside the regions are preserved.
- "Inverse (replace outside)" replaces everything outside the rectangles; rectangles can be dragged to reposition them.
- Changes enter a draft and are written only on Apply or Export; saved operations can be reopened, adjusted, and updated.
- Target and source images scroll in sync by default; uncheck this to inspect them independently. A white-background toggle makes transparent areas easier to see, and the editor preserves its zoom and scroll position across redraws. Edits use the `texture_edits` draft protocol.

### Dependency and compatibility preflight

ITM records relationships between ANM2 files and textures and checks before apply/export:

- Whether textures referenced by the ANM2 exist.
- Whether layers reference missing spritesheets.
- Whether animations reference missing layers.
- Whether the ANM2 and its textures come from different mods.
- Whether the current selection differs from the ANM2's original matching textures.
- Whether a custom ANM2 differs from vanilla in layers or animations.
- The game resolves ANM2 spritesheets and resource names literally. Costume files with the same name but different separators remain separate slots; ITM cross-links them and shows which effective ANM2 sources reference each file. Unreferenced variants may be redundant, but ITM never merges, renames, or deletes automatically.

Warnings have two levels:

- **Error**: missing files, invalid references, and other definite problems block apply/export.
- **Info**: structure differences, cross-source mixing, crop overflow, etc. may be intentional mod design and do not block the operation.

### Filtering and locating

- Search, category, compatibility status, selected-only, and unselected-only can be combined.
- Conflict-type filtering is now a multi-select checkbox group instead of a single dropdown:
  - the four real-conflict types are checked by default;
  - redundant copies, backup rollback, and backup comparison can be added;
  - presets: Pending / All types / Backup only / Redundant / Clear.
- An empty type set means all types. Filtering applies at the slot level, not just to groups.
- "Hide identical-content conflicts" hides normal files whose hashes match across mods and differ only by path.
- Backup rollback and backup comparison have separate visibility toggles.
- Clicking "real conflicts" in the stats bar clears search/other filters, keeps the four real-conflict types, and locates them.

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
- Backup comparisons and rollback items are not real conflicts. Use the Backup view or the filter panel to display them.
- Selecting a backup source writes the file back into the Mods folder.
- Backup files do not affect the game; compatibility is checked only when restoring.

### Incremental scanning

- Image URLs are versioned after apply or scan, so the UI does not keep showing stale texture thumbnails.
- File hashes, ANM2 structures, and dependency results are cached.
- Unchanged files are not re-hashed or re-parsed.
- External adds, deletes, renames, replacements, and in-place edits are detected.
- On Windows, file signatures combine NTFS change time, file ID, size, mtime, and head/middle/tail sample hashes.
- After apply, unchanged hashes, ANM2 parse results, and unaffected slots are reused; only slots touched by the operation and ANM2s referencing them are rebuilt. Vanilla cache entries not used by the targeted rebuild are kept, so later full scans do not re-read thousands of unchanged vanilla files. Export to a new directory still needs one full scan of that output.
- Classification is cached by logical path, common regular expressions are precompiled, and dependency/file-existence lookups are reused within a scan.
- File signatures now open each file once to read NTFS change time, size, and samples, avoiding duplicate disk access.
- On the development machine (about 40 mods and 15k slots): a full scan from scratch takes about 20–45 seconds; a no-change rescan takes about 4–6 seconds; a one-file full rebuild takes about 8 seconds; a targeted rebuild after applying one resource takes about 5–8 seconds. Actual times depend on disk, antivirus, and mod count.
- The first scan after a cache-version upgrade reparses specs and may be slower; later scans return to cached speed.
- The scan index (`scan_cache.json`) and the file-signature cache (`file_cache.json`) are stored separately: launch only parses the index, while file signatures and ANM2 specs load on the first scan, keeping startup fast even with large Mods folders.
- Cache path rewriting only runs when the vanilla resource path has actually changed.
- After upgrading from an older cache version, launch starts with an empty index until one scan rebuilds the cache (old file signatures are still reused where possible).

### Other

- Native JSON selection import and export.
- Notes are saved per resource group.
- Unapplied selections are stored as drafts; a successful apply clears them.
- Clicking an already selected source cancels the selection.
- Global clear-all for selections.
- Optionally apply only items visible under the current search and filters.
- Real conflicts and redundant copies are counted separately. Conflict-type filters are multi-select and can be stacked: the four real-conflict types are checked by default, and backup/redundant types can be added and combined with "Selected only". Clicking "real conflicts" in the stats bar clears other filters and locates them.

---

## Requirements

- Windows 10 / Windows 11 x64.
- The Binding of Isaac: Repentance+.
- The Electron runtime is bundled with the portable and release builds.

The EXE build does not require Python.

---

## Installation and first launch

A release ZIP contains:

- `ITM.exe`
- `resources/app/` — Electron main process, preload and built UI
- `resources/locales/` — editable language packs
- `resources/backend/` — Python executable and runtime only
- Electron runtime files and DLLs

Extract the whole ZIP into one folder and run `ITM.exe`.

Optional extra files:

- `ITM.ico` — program icon for shortcuts.

The build does not include game vanilla resources. Choose a ZIP or extracted folder during first-run setup; the app does not auto-detect archives by filename.

### EXE only

`ITM.exe` must stay beside `resources/`; copying the executable alone is unsupported. Select vanilla resources in "Runtime settings → Vanilla resource pack / extracted folder". Without them, mod conflict scanning still works, but vanilla classification, semantic grouping, and vanilla previews are limited.

Language packs live in `resources/locales/` and can be edited or extended directly.

### Vanilla resources (bring your own)

The repository and release packages do not include extracted vanilla resources. ITM expects resources extracted from your own game; they are used only to identify vanilla files, build the classification database, and show vanilla previews. They are never modified.

A ZIP or an extracted folder is supported. Its root should contain `resources/`; DLC resources live under `resources-dlc3/`. Providing both is recommended. The layout is roughly:

```text
vanilla-resources/
├─ resources/
│  ├─ gfx/
│  │  ├─ characters/
│  │  ├─ items/
│  │  ├─ bosses/
│  │  ├─ monsters/
│  │  ├─ ui/
│  │  ├─ effects/
│  │  └─ ...
│  ├─ entities2.xml
│  ├─ items.xml
│  ├─ players.xml
│  └─ costumes2.xml
└─ resources-dlc3/
   ├─ gfx/
   │  └─ ...
   └─ entities2.xml / items.xml / players.xml / costumes2.xml (if present in your extraction)
```

To verify your extraction: open the folder and you should see `gfx` and the XML files **directly**, not another nested `content/`, `resources/`, or archive. At least one of `resources/` or `resources-dlc3/` is required; missing `gfx/` or XML files will limit classification, grouping, or vanilla previews.

The ZIP filename is arbitrary; select it under "Runtime settings → Vanilla resource pack / extracted folder". Use the folder button for an extracted directory or the archive button for a ZIP file. A ZIP is extracted to `data/vanilla_resources/` on first use, so the first scan may be slower.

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

## Runtime settings

### Vanilla resources

Specify the vanilla resource ZIP or an extracted folder. No other archives are detected automatically.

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
- Show vanilla-only differences, backup rollback items, and backup comparison items.

Search, category, type, and compatibility filters are not cached.

- Import / export selections JSON.
- Clear all redundant copies.
- Auto-merge identical content.
- Clear all selections.

---

## Electron desktop shell

The desktop build uses Electron while keeping the React UI and Python HTTP backend separate:

- Electron owns the window; the Python backend serves the local API and the built UI from `src/itm/static`.
- Electron uses a frameless window with in-app minimize, maximize/restore and close controls. They share the web layer, so Settings, image previews and modals cover them correctly.
- Empty top-bar space remains draggable; app actions and window controls are marked as non-drag regions.
- Portable data lives in `dist/selfuse/data/`, beside `ITM.exe`. Rebuilding preserves it; Mods and backups stay in their original locations.

Development:

```bat
run.bat
```

Complete portable package:

```bat
build.bat
```

Output: `dist/selfuse/ITM.exe`. The Python entry is API-only; Electron owns the window.

---

## Interface language

- Follows the system language by default; English and Simplified Chinese are built in.
- Language packs ship in `resources/locales/`.
- Temporary local-language slot: copy `resources/locales/local.example.json` to `local.json`, edit `_meta.nativeName`, keep the `_ui` keys unchanged, and translate their values. Reopen Settings to select “Local language pack”.
- `local.example.json` is a template and is not listed as an available language.
- Missing external files or individual `_ui` keys fall back to English without affecting startup.
- The selected language is saved to the local configuration.
- Only UI text, buttons, messages, and dialogs are translated. Mod names, resource paths, group titles, and in-game resource names are kept as-is.
- Backend error messages and operation progress use the same language packs.
- The current build still uses exact-text DOM mapping as a temporary localization layer. User content (Mod names, paths, group titles, notes) is not translated.

The built-in packs in source live in `src/itm/locales/`. Packaging copies them to `resources/locales/`.

---

## ANM2 mixing

Open an ANM2 slot and click "Mix spritesheets".

1. Choose a base ANM2.
2. Assign a source for each spritesheet ID.
3. Review the composite animation preview and per-sheet static images.
4. The planned result remains visible after closing mix mode.
5. On apply/export, ITM rewrites the ANM2 spritesheet paths and places replacement images in the corresponding `__itm_mix` folder.

Notes:

- Mixing works per spritesheet and does not automatically merge missing animation layers.
- If the base ANM2 lacks a functional layer such as `Sign`, replacing spritesheets cannot restore that layer; use the experimental ANM2 editor to copy layers and animations from a similar ANM2.
- Structure differences are informational only, because many mods intentionally use their own animation setup.

---

## ANM2 regions and experimental editing

### Layer regions

In an ANM2 source card, open the "Regions" preview tab:

- Each layer is drawn in its own color over the texture, showing the crop rectangles used by animation frames.
- Filter by all animations or one animation.
- Hovering a legend row highlights its regions; clicking it hides or shows that layer.
- Regions come from ANM2 frame data, not from Lua runtime visibility.

Animation previews loop over the full timeline built from each frame's `Delay`. They step frames by default, which is closer to common in-game behavior; click the "Step frames" button to switch back to ANM2 interpolation. This only affects the preview, never files.

### Experimental ANM2 editing

Open "ANM2 layer edit" in an ANM2 slot. This is experimental; edits enter a draft and are written only on apply/export.

- Choose the target ANM2 source within the current slot.
- Add or remove layers.
- Add animations missing from the target, or remove existing animations. Missing animations/layers trigger a warning and allow "Force add (skip)".
- Change spritesheet references: select a sheet, then choose a texture source from another mod, backup, or vanilla. On apply, ITM copies the texture into the target mod and rewrites the ANM2 Spritesheet Path.
- Pending edits are marked with badges and cleared after a successful apply.

Notes:

- Animations are triggered by game logic or Lua. ITM cannot verify whether new animations will be called or whether layer names are used by Lua.
- Adding animations copies only missing names; tracks are mapped by layer/Null name and missing tracks are skipped.
- Removing animations or changing texture references can break existing behavior; the risk is owned by the user.
- Applying ANM2 edits rebuilds that slot and ANM2s referencing the affected sheets; it no longer rebuilds every slot.
- Mixing and layer/animation/texture-reference editing should be validated in-game.

---

## Selection cache behavior

ITM distinguishes two selection states:

- **Unapplied draft**: changes are restored on the next launch; a scan/refresh also restores selections, mixes, and ANM2 edit drafts from the backend.
- **Applied**: a successful direct apply clears selections, mixes, and ANM2 edit drafts while keeping notes.

Old caches without a draft flag are treated as applied and are not restored on startup.

---

## Data and privacy

ITM runs entirely locally and does not upload mods, resources, selections, or screenshots.

The portable build stores the following in `dist/selfuse/data/`:

- path configuration;
- vanilla classification database;
- scan cache;
- file signatures and ANM2 structure cache;
- unapplied selections, mixes, ANM2 edit drafts, and notes;
- Electron local storage and Chromium cache under `data/electron/`;
- logs and crash dumps under `data/logs/` and `data/crash-dumps/`.

Deleting that folder clears these caches. The next scan rebuilds them and does not modify the Mods folder.

---

## Run from source

Python 3.10 or newer is required; Python 3.12 is recommended.

```bash
python -m venv .venv
.venv\Scripts\activate
python -m pip install -e .[dev]
```

Build the UI and run Electron:

```bat
run.bat
```

Or run the layers directly:

```bat
cd frontend
npm run build
cd ..\desktop
npm start
```

---

## Build the Windows EXE

ITM has two build outputs:

- `dist/selfuse/`: Electron portable package with the Python backend.
- `dist/release/`: release copy of the portable package.

### Build the portable version

```bat
build.bat
```

Output:

```text
dist/selfuse/ITM.exe
dist/selfuse/data/
dist/selfuse/resources/app/main.cjs
dist/selfuse/resources/app/ui/
dist/selfuse/resources/locales/
dist/selfuse/resources/backend/itm-backend.exe
```

Portable data lives in `dist/selfuse/data/` and is preserved across rebuilds. The release copy excludes the entire `data/` folder.

### Create the release version

Create the release:

```bat
release.bat
```

The script copies `dist/selfuse/` to `dist/release/` while excluding `data/`, then verifies the Electron entry, UI, locales and backend and prints hashes for the main executables.

Build outputs, virtual environments, caches, and local data are excluded by `.gitignore` and should not be committed.

---

## Project structure

```text
ITM/
├─ frontend/                    # React + Vite UI source
├─ desktop/                     # Electron main process, preload and portable packaging
├─ src/itm/
│  ├─ app.py                    # Local HTTP API, static files and job progress
│  ├─ scanner.py                # Scan entry, traversal, incremental cache
│  ├─ scanner_slots.py          # Slot/source construction
│  ├─ scanner_rules.py          # Conflict, backup, and vanilla rules
│  ├─ scanner_relations.py      # Naming variants, references, groups
│  ├─ models.py                 # Slot/Source/Group data contracts
│  ├─ exporter.py               # Direct apply and clean export
│  ├─ catalog.py                # Vanilla classification database
│  ├─ anm2.py                   # ANM2 preview description
│  ├─ anm2_edit.py              # Layer/animation/spritesheet-reference editing
│  ├─ texture_edit.py           # PNG region replacement
│  ├─ anm2_profile.py           # ANM2 structure and crop analysis
│  ├─ compat.py                 # Selection preflight
│  ├─ i18n.py                   # Backend language pack loading and translation
│  ├─ locales/                  # Built-in language packs
│  └─ static/                   # Generated frontend build output
├─ docs/API.md                  # Local API and UI integration contract
├─ Media/                       # README screenshots and animated demos
├─ icon.svg                     # Vector icon source
├─ icon.ico                     # Multi-size Windows icon
├─ itm_entry.py                 # PyInstaller entry point
├─ build.bat                    # Build the portable version
├─ release.bat                  # Create a release from the portable build
├─ make_release.py              # Release copy and verification script
├─ pyproject.toml               # Python package configuration
├─ README.md                    # English documentation (default)
└─ README_zh-CN.md              # Simplified Chinese documentation
```

---

## 1.0 notes

This is the 1.0.1 release. The core workflow is usable and the automated suites pass: 114 Python tests and 3 Electron tests. Verify these experimental areas in an exported copy first:

- Semantic grouping and name matching may still misgroup a few resources.
- ANM2 previews step frames by default; after switching to interpolation, complex rotation, transparency, and special animations may still differ slightly.
- Multi-spritesheet mixing, layer/animation editing, and spritesheet-reference changes are experimental. Export or back up before applying.
- PNG region replacement is available in the desktop app (rectangular regions with selectable alpha modes).
- "Active now" depends on the mod load order in the latest Isaac log; missing logs or changed order can make it inaccurate.
- Backup restore is a file-level rollback and does not fix problems caused by a mod's own Lua logic.

### Suggested test path

1. Back up the whole Mods folder.
2. Test with "Export cleaned Mods folder" first.
3. Verify that only the intended sources remain in the export.
4. Test vanilla rollback, DLC / base resources, ANM2 layer regions, step-frame preview, multi-sheet mixing, and backup restore.
5. Test ANM2 edit drafts, pending badges, and scan results; validate high-risk edits in an exported copy first.
6. Use "Apply directly" only after confirming the result.

---

## FAQ

### The first scan is slow

The first scan traverses mods, computes hashes, builds the vanilla catalog, and parses ANM2 files. Later scans use the incremental cache.

### No window appears

Check that the whole package was extracted and that `resources/app/main.cjs` and `resources/backend/itm-backend.exe` exist. Start the package from a terminal to see startup errors:

```bat
ITM.exe
```

### Why does a mod break after choosing vanilla

Some functional mods check whether their own resources exist. Choosing vanilla deletes the mod file, which can fail that self-check. To use vanilla appearance, usually disable the functional mod instead of replacing only its resources.

### Why does DLC sync not copy every resource

Sync only triggers for cross-mod DLC / base override conflicts when a base source is selected. DLC automatically falls back to base resources when its own copy is missing, so not every file needs duplication.

### Why do backups show "Check before restore"

Backup files do not participate in the running game. ITM checks their dependencies and structure only when you choose to restore them, to avoid writing broken resources back into the Mods folder.

### Why is a scan slower after apply or export

Applying changes the file set, so the scanner cannot use the "unchanged file set" fast path and must rebuild all slots, dependencies, and groups. Hashes are still reused, but the structural rebuild usually takes tens of seconds. A normal no-change rescan is faster.

### How to clear the cache

Close ITM and delete `dist/selfuse/data/`. The next launch rebuilds the catalog and scan cache.

---

## License

MIT License. See [LICENSE](LICENSE).
