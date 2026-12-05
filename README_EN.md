<div align="center">

<img src="icon.svg" width="160" height="160" alt="ITM icon">

# ITM — Isaac Texture Manager

**Appearance resource conflict organizer for The Binding of Isaac: Repentance+**

Windows desktop app · per-file source selection · ANM2 mixing and structure inspection · runs locally

**Current version: 0.3.0 Beta 1**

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
- Play looping animations with selectable animation and speed; previews step frames by default and can switch to ANM2 interpolation.
- Positions frames by XPivot / YPivot to approximate in-game cropping and playback.
- Layer-region viewer: colors each layer's frame crop regions with animation filtering, hover highlighting, and per-layer visibility.
- Supports relative DLC paths such as `..\..\resources-dlc3\...`.
- Supports multi-spritesheet ANM2 mixing.
- Mixed results provide an animation preview and static image previews per spritesheet.
- Image preview supports zoom in/out, fit, 1:1, and a white background toggle.
- Experimental ANM2 editing: add/remove layers and animations, and change spritesheet references; edits stay in a draft until apply/export.

### PNG texture region replacement (experimental)

- Click "⚠ Texture region edit" on a PNG slot, then choose a target source and a region source from the same slot.
- Drag on either the target or source image (the source is only used for positioning and is never modified). Rectangles can be moved and resized by their corners. Full RGBA replacement (including transparent pixels) is the default; switch to opaque-only pasting if needed.
- Regions are copied at the same coordinates, suitable for same-size variants or extended Mod canvases; pixels outside the regions are preserved.
- "Inverse (replace outside)" replaces everything outside the rectangles; rectangles can be dragged to reposition them.
- Changes enter a draft and are written only on Apply or Export; saved operations can be reopened, adjusted, and updated.
- Target and source images scroll in sync by default; uncheck this to inspect them independently. A white-background toggle makes transparent areas easier to see, and the editor preserves its zoom and scroll position across redraws. The current UI provides a basic test editor; the new UI will reuse the same `texture_edits` protocol.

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
- Backup comparisons and rollback items are not real conflicts but appear in the default pending list.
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
- Microsoft Edge WebView2 Runtime.
  - Usually included with Windows 11.
  - If no window appears, install the WebView2 Runtime.

The EXE build does not require Python.

---

## Installation and first launch

A GitHub Release ZIP typically contains:

- `ITM.exe`
- `locales/` — external language packs

Extract them into the same folder and run `ITM.exe`. Files under `locales/` can be edited directly, and new languages can be added.

Optional extra files:

- `ITM.ico` — program icon for shortcuts.

Vanilla resources are not distributed with the repository or release packages. ITM expects a resource folder extracted from your own game; see the next section.

### EXE only

`ITM.exe` alone also starts. You then need to specify vanilla resources in "Advanced settings → Vanilla resource pack / extracted folder". Without it, mod conflict scanning still works, but vanilla classification, semantic grouping, and vanilla previews are limited.

Without the `locales/` folder, ITM uses the built-in language packs, so the UI still works, but external language editing/adding is unavailable.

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

The ZIP filename is arbitrary; select it under "Advanced settings → Vanilla resource pack / extracted folder". If it is named `ITM_vanilla_resources.zip` and placed next to `ITM.exe`, ITM detects it automatically. A ZIP is extracted to `data/vanilla_resources/` on first use, so the first scan may be slower.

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
- Show vanilla-only differences, backup rollback items, and backup comparison items.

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
- If the base ANM2 lacks a functional layer such as `Sign`, replacing spritesheets cannot restore that layer; use the experimental ANM2 editor to copy layers and animations from a similar ANM2.
- Structure differences are informational only, because many mods intentionally use their own animation setup.

---

## ANM2 regions and experimental editing

### Layer regions

In an ANM2 source card, open the "Layer regions" preview tab:

- Each layer is drawn in its own color over the texture, showing the crop rectangles used by animation frames.
- Filter by all animations or one animation.
- Hovering a legend row highlights its regions; clicking it hides or shows that layer.
- Regions come from ANM2 frame data, not from Lua runtime visibility.

Animation previews step frames by default, which is closer to common in-game behavior; click the "Step frames" button to switch back to ANM2 interpolation. This only affects the preview, never files.

### Experimental ANM2 editing

Open "⚠ ANM2 edit mode" in an ANM2 slot. This is experimental; edits enter a draft and are written only on apply/export.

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

The program stores the following in `data/` next to itself:

- path configuration;
- vanilla classification database;
- scan cache;
- file signatures and ANM2 structure cache;
- unapplied selections, mixes, ANM2 edit drafts, and notes.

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
│  └─ static/
│     ├─ index.html             # UI structure
│     ├─ style.css              # UI styles
│     ├─ app.js                 # UI logic
│     ├─ i18n.js                # Frontend language loading and lookup
│     └─ locales/               # Built-in packs (copied next to the EXE on build)
├─ tests/                       # Automated tests
├─ docs/API.md                  # Local API and UI integration contract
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

This is the 0.3.0 Beta 1 build. The core workflow is usable and the automated suite has 104 tests. These areas are still being refined:

- Semantic grouping and name matching may still misgroup a few resources.
- ANM2 previews step frames by default; after switching to interpolation, complex rotation, transparency, and special animations may still differ slightly.
- Multi-spritesheet mixing, layer/animation editing, and spritesheet-reference changes are experimental. Export or back up before applying.
- PNG region replacement now has a basic test editor (rectangular regions with selectable alpha modes); the new UI will reuse the same protocol.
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

### Why is a scan slower after apply or export

Applying changes the file set, so the scanner cannot use the "unchanged file set" fast path and must rebuild all slots, dependencies, and groups. Hashes are still reused, but the structural rebuild usually takes tens of seconds. A normal no-change rescan is faster.

### How to clear the cache

Close ITM and delete the `data/` folder next to the program. The next launch rebuilds the catalog and scan cache.

---

## License

MIT License. See [LICENSE](LICENSE).
