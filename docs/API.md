# ITM 本地 API 与 UI 对接契约

本文档描述 ITM 当前版本（`1.0.0`）的 Electron/React 前端可用接口。前端通过 HTTP JSON 与 Python 后端对接；窗口和原生文件对话框由 Electron 提供。

## 1. 基本约定

- 本地 HTTP 服务，默认地址：`http://127.0.0.1:8765`。
- 除图片等二进制响应外，请求和响应均为 UTF-8 JSON。
- 当前没有鉴权、CORS 和 API 版本号；桌面版由 Electron 启动并使用同源页面。
- 所有路径均为绝对路径。查询参数中的路径必须使用 `encodeURIComponent`。
- 逻辑路径（`gfx/...`）区分大小写；Windows 磁盘路径不区分大小写。
- 后端负责扫描、文件读写、依赖检查和应用/导出；UI 负责展示、搜索、筛选、导航和本地交互状态。
- 常见错误响应：

```json
{"error": "错误说明"}
```

图片等直接返回文件的接口可能返回普通 HTTP 404/403，而不是 JSON。

### 端点速查

| 方法 | 路径 | 用途 |
| --- | --- | --- |
| GET | `/api/status` | 当前状态、缓存、草稿 |
| GET | `/api/conflicts` | 全量分组和槽位 |
| POST | `/api/scan` | 同步扫描 |
| GET | `/api/progress` | 轮询后台任务 |
| POST | `/api/apply` | 直接应用选择（job） |
| POST | `/api/export` | 导出干净 Mod 文件夹（job） |
| POST | `/api/audit` | 应用/导出前预检 |
| POST | `/api/selections` | 保存草稿 |
| POST | `/api/config` | 保存运行配置 |
| GET | `/api/image` | 读取图片 |
| GET | `/api/anm2` | 读取 ANM2 描述 |
| GET | `/api/locales` | 语言列表 |
| GET | `/api/locale` | 语言包 |
| POST | `/api/choose_folder` | 原生选目录（可选） |
| POST | `/api/choose_file` | 原生选文件（可选） |
| POST | `/api/save_json` | 原生保存 JSON（可选） |

## 2. 通用数据对象

### 2.1 Status

`GET /api/status` 和扫描响应中的 `status` 字段：

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `version` | string | 程序版本，例如 `1.0.0` |
| `mods_dir` | string | 当前 Mods 目录 |
| `game_dir` | string | 游戏根目录 |
| `vanilla_dir` | string | 原版资源目录或解压目录 |
| `backup_compare_dir` | string | 备份对比源目录 |
| `backup_dir` | string | 应用前备份的目标父目录 |
| `backup_enabled` | bool | 是否在应用前备份 |
| `language` | string | 当前语言代码，空字符串表示跟随系统 |
| `ui_options` | object | 保存的界面选项 |
| `catalog_assets` | int | 原版分类数据库资源数 |
| `scan_stats` | ScanStats | 最近一次扫描统计；未扫描时为空对象 |
| `cache_time` | string | 扫描缓存时间 |
| `selections` | object | 当前选择草稿 |
| `notes` | object | 资源组备注 |
| `mixes` | object | ANM2 混搭草稿 |
| `anm2_edits` | object | ANM2 编辑草稿 |
| `texture_edits` | object | PNG 区域替换草稿 |
| `selection_key` | string | 当前目录对应的选择缓存键：`itm:<game_dir>:<mods_dir>` |

UI 只有在 `status.selection_key === 当前目录生成的 key` 时，才应恢复 `status` 中的草稿数据。

### 2.2 Group / Slot / Source

`GET /api/conflicts` 返回：

```json
{
  "groups": [
    {
      "group_key": "item:194",
      "title": "#MAGIC_8_BALL_NAME",
      "category": "Costume",
      "slots": []
    }
  ],
  "stats": {}
}
```

#### Group

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `group_key` | string | 语义分组键；备注按此键保存 |
| `title` | string | 显示标题 |
| `category` | string | 分类 |
| `slots` | Slot[] | 组内资源槽，已按 `kind`、`path` 排序 |

#### Slot

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `path` | string | 逻辑资源路径，例如 `gfx/characters/194_magic 8 ball.anm2` |
| `folded_path` | string | 小写路径，仅用于匹配 |
| `kind` | string | 资源类型，如 `Animation`、`Item icon`、`Costume sprite` |
| `category` | string | 语义分类 |
| `group_key` | string | 所属分组 |
| `display_name` | string | 分组显示名 |
| `conflict_type` | string | 冲突类型，见下表 |
| `has_copies` | bool | 是否存在编号副本 |
| `same_content_only` | bool | 是否只有同内容多来源 |
| `backup_only` | bool | 当前 Mod 无文件、只在备份中有 |
| `backup_compare` | bool | 当前有单来源且备份也有同路径文件 |
| `vanilla_only` | bool | 内部统计字段，普通 UI 可忽略 |
| `has_current_mod` | bool | 当前 Mods 中是否存在该路径文件 |
| `effective_source_id` | string/null | 当前实际生效来源的 `source.id` |
| `dlc_priority_source` | string/null | DLC 优先来源的 `source.id` |
| `sources` | Source[] | 可选来源 |
| `naming_variants` | string[]? | 服装命名变体路径，可能不存在 |
| `naming_references` | object[]? | `{mod, anm2}`，引用该变体的生效 ANM2 |
| `related_paths` | string[]? | 双向关联资源路径 |
| `related_anm2_paths` | string[]? | 关联路径中的 ANM2 |

`conflict_type` 取值：

- `cross_mod_same_namespace`：跨 Mod、同命名空间覆盖。
- `cross_mod_dlc_override`：跨 Mod、本体与 DLC 命名空间覆盖。
- `intra_mod_dlc_fallback`：同一 Mod 内 DLC/本体回退。
- `intra_mod_override`：同一 Mod 内覆盖。
- `redundant_copies`：只有编号副本，没有真实运行时冲突。
- `backup_only`：只存在于备份，当前 Mod 无文件。
- `backup_compare`：当前有单来源，且备份有同路径文件。

UI 的“真实冲突”通常指排除 `redundant_copies`、`backup_only`、`backup_compare` 后的槽位；“隐藏同内容冲突”还会排除 `same_content_only`。

#### Source

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | string | 来源 ID；选择值时使用它，不要解析展示名 |
| `label` | string | 展示文本，可能包含“备份/”“与原版相同”等后缀 |
| `mods` | string[] | 来源 Mod 展示名；原版为 `["Vanilla"]` |
| `target_mod` | string? | 写回时使用的 Mod 目录名；可能不存在 |
| `is_vanilla` | bool | 原版来源 |
| `is_copy` | bool | 编号副本来源 |
| `is_backup` | bool | 备份来源 |
| `is_current` | bool | 文件当前存在于 Mods 目录（不代表一定生效） |
| `is_effective` | bool | 当前加载顺序下实际生效 |
| `matches_vanilla` | bool? | Mod 文件哈希是否与原版相同 |
| `hash` | string | 文件 SHA-256 |
| `file` | string | 来源文件绝对路径 |
| `original_rel` | string | 来源 Mod 内相对路径 |
| `target_rel` | string | 写回目标 Mod 内相对路径 |
| `anm2_path` | string/null | 若来源是 ANM2，则为绝对路径 |
| `previews` | string[] | 可交给 `/api/image?path=` 的绝对图片路径 |
| `dependencies` | string[] | ANM2 依赖逻辑路径，通常不带 `gfx/` 前缀 |
| `dependency_paths` | object | 依赖逻辑路径到实际绝对路径的映射 |
| `spritesheets` | object[] | `{id, logical, path, exists}` |
| `anm2_profile` | object/null | ANM2 结构指纹；普通展示可忽略 |
| `structure_diff` | object | 与原版的缺少图层/动画信息 |
| `dependency_issues` | object[] | `{code, message}` 依赖问题 |

来源 ID 约定：

- 原版：`vanilla`
- 正式 Mod 文件：`mod:<mod_label>`
- 编号副本：`mod:<mod_label>:copy:<文件名>`
- 同 ID 多路径冲突时追加：`:path:<original_rel>`
- 备份来源的 `mod_label` 以 `备份/` 开头，但请用 `is_backup` 判断，不要解析 `label`。

### 2.3 ScanStats

| 字段 | 说明 |
| --- | --- |
| `mod_dirs` | Mod 目录数量 |
| `visual_files` | 当前 Mod 视觉文件数 |
| `backup_visual_files` | 备份视觉文件数 |
| `conflict_paths` | 返回的资源槽总数 |
| `conflict_groups` | 分组数 |
| `vanilla_only_paths` | 仅原版差异槽数 |
| `backup_only_paths` | 备份回退槽数 |
| `backup_compare_paths` | 备份对比槽数 |
| `case_variant_paths` | 大小写变体路径数 |
| `copy_suffix_files` | 编号副本文件数 |
| `redundant_paths` | 冗余副本槽数 |
| `same_content_conflicts` | 同内容多来源槽数 |
| `source_options` | 所有来源选项总数 |
| `conflict_types` | 冲突类型计数字典 |
| `files_scanned` | 本次重新哈希/解析文件数 |
| `files_reused` | 复用缓存文件数 |
| `mod_order` | Isaac 日志中的 Mod 加载顺序 |
| `incremental_hit` | 是否命中无变化快速路径 |
| `anm2_dependency_errors` | 依赖错误计数 |
| `anm2_dependency_mixes` | 跨来源依赖混搭计数 |
| `anm2_crop_hints` | 裁切越界提示计数 |
| `anm2_structure_diffs` | 与原版结构差异计数 |

统计只反映当前扫描开关下返回的槽位；UI 的实时已选/未选应由当前 `groups` 和 `selections` 计算。

### 2.4 选择、草稿和 ANM2 编辑

`selections` 是 `slot.path -> source.id` 的映射，也允许特殊值：

- `source.id`：选择该来源。
- `"__mix_anm2__"`：该槽使用 `mixes[path]` 的混搭配方。
- `"__remove_copies__"`：只清除该槽的编号副本，不选择正式来源。

`notes` 是 `group_key -> string`。

`mixes` 是 `slot.path -> recipe`：

```json
{
  "gfx/.../titlemenu.anm2": {
    "base_source_id": "mod:mod_a",
    "sheet_sources": {
      "0": "mod:mod_a",
      "1": "mod:mod_b"
    }
  }
}
```

`anm2_edits` 是 `slot.path -> edit`：

```json
{
  "gfx/.../beggar.anm2": {
    "target_source_id": "mod:mod_a",
    "operations": []
  }
}
```

`operations` 支持：

```json
{"op": "remove", "layers": [{"id": "4", "name": "Tag"}]}
```

```json
{
  "op": "add",
  "source_file": "C:\\...\\source.anm2",
  "layers": [{"id": "4", "name": "Tag"}],
  "source_id": "mod:mod_b",
  "source_label": "Mod B",
  "force": false
}
```

```json
{
  "op": "add_animation",
  "source_file": "C:\\...\\source.anm2",
  "animations": [{"name": "Idle"}],
  "source_id": "mod:mod_b",
  "source_label": "Mod B",
  "force": false
}
```

```json
{"op": "remove_animation", "animations": [{"name": "Idle"}]}
```

```json
{
  "op": "set_sheet",
  "sheet_id": "0",
  "source_file": "C:\\...\\texture.png",
  "source_logical": "gfx/.../texture.png",
  "source_id": "mod:mod_b",
  "source_label": "Mod B"
}
```

说明：

- `source_file` 必须是当前来源可访问的绝对路径。
- `force` 目前是 UI 标记，后端仍会跳过目标不存在的图层/动画；不要把它理解为能补出不存在的目标结构。
- `anm2_edits` 只有在该槽 `selections[path] === target_source_id` 时才会在应用/导出时执行。
- 混搭和编辑都是草稿；应用/导出成功后才写入文件。

### 2.5 贴图区域替换草稿

`texture_edits` 是 `slot.path -> edit` 的映射，目标必须是 PNG 槽位：

```json
{
  "gfx/.../challengeph.png": {
    "target_source_id": "mod:mod_a",
    "operations": [
      {
        "source_id": "mod:mod_b",
        "mode": "opaque",
        "invert": false,
        "regions": [
          {"x": 16, "y": 32, "width": 128, "height": 96, "mode": "opaque"},
          {"x": 300, "y": 40, "width": 32, "height": 32, "mode": "replace"}
        ]
      }
    ]
  }
}
```

规则：

- 每个 `operation` 只绑定一个 `source_id`；需要多个来源时添加多个 `operation`，按数组顺序应用。
- `source_id` 必须是目标槽位 `sources` 中的一个来源；来源可以是原版、备份、副本或 Mod 文件。
- 目标来源必须是当前 `selections[slot.path]`，且不能是原版来源。
- 目标贴图必须是 PNG；源贴图由 Pillow 支持读取即可。
- 区域坐标使用源图和目标图相同的 `x/y`，不做缩放、旋转或偏移；区域必须同时落在两张图内。
- `mode="replace"`（默认）：整块复制 RGBA，包括透明像素，会覆盖目标原内容。
- `mode="opaque"`：使用源像素 alpha 作为遮罩，透明区域保留目标内容，半透明边缘会混合。
- `invert=true`：反向遮罩，替换矩形区域之外的源图内容；多个矩形按并集排除，源图范围外的目标像素保持不变。
- 区域模式可以覆盖 operation 的 `mode`；默认是 `replace`。
- 预览由 UI 用 `/api/image` 拿两张图后在 Canvas 合成；UI 可以从目标图或来源图框选，但只有目标 PNG 会被写入。后端只在 apply/export 时写最终 PNG。
- 应用顺序：普通选择复制 → ANM2 编辑 → 贴图区域替换。

### 2.6 Job

应用和导出是后台任务。启动接口返回：

```json
{"job_id": "..."}
```

轮询 `GET /api/progress?id=<job_id>`：

```json
{
  "id": "...",
  "kind": "apply",
  "status": "running",
  "progress": 92,
  "message": "正在重新扫描 Mod 目录",
  "result": null,
  "error": ""
}
```

`status` 为 `idle`、`running`、`done`、`error`。同一时间只允许一个任务；任务运行中再次启动会返回错误。

### 2.7 Manifest

应用/导出任务完成后的 `manifest`：

| 字段 | 说明 |
| --- | --- |
| `source_mods` | 源 Mods 目录 |
| `output_mods` | 导出目录（仅导出） |
| `backup_dir` | 备份目录（仅应用且开启备份） |
| `selections` | 本次处理的选择 |
| `copied` | 复制/写入的文件相对路径 |
| `mirrored` | 同步到 DLC 的文件相对路径 |
| `removed` | 删除的文件相对路径 |
| `mixed` | 混搭写出的 ANM2 |
| `anm2_edited` | ANM2 编辑写出的文件 |
| `texture_edited` | 区域替换写出的 PNG |
| `stale_sources` | 已失效的来源记录 |
| `processed` | 实际处理槽数 |
| `unselected` | 未处理槽数 |
| `compatibility` | 应用/导出前预检结果 |
| `remaining_stats` | 导出后重新扫描输出目录的 ScanStats（仅导出结果） |

## 3. 接口

### 3.1 `GET /api/status`

返回当前状态、缓存统计和草稿。启动时调用。

### 3.2 `GET /api/conflicts`

返回：

```json
{"groups": [], "stats": {}}
```

未扫描时为空。返回完整分组和槽位，没有服务端分页或筛选；搜索、类型、兼容性、只看已选等由 UI 本地处理。

### 3.3 `POST /api/scan`

同步扫描，可能耗时数秒到数十秒。请求：

```json
{
  "mods_dir": "E:\\...\\mods",
  "game_dir": "E:\\...\\The Binding of Isaac Rebirth",
  "vanilla_dir": "E:\\...\\ITM_vanilla_resources",
  "backup_compare_dir": "E:\\...\\mods_backup",
  "rebuild_catalog": false,
  "include_vanilla_only": false,
  "include_backup_only": true,
  "include_backup_compare": true,
  "force_scan": false
}
```

`game_dir` 为空时由后端从 Mods 目录父目录推断。`force_scan` 强制重新哈希，不常用。

响应：

```json
{
  "status": {},
  "stats": {}
}
```

扫描会写入路径配置和扫描缓存。

### 3.4 `GET /api/progress?id=<job_id>`

返回 Job。任务完成时 `result` 为应用/导出结果，失败时 `error` 为错误说明。

### 3.5 `POST /api/apply`

直接修改当前 Mods 目录。请求：

```json
{
  "selections": {},
  "mixes": {},
  "anm2_edits": {},
  "texture_edits": {},
  "backup_dir": "",
  "sync_base_to_dlc": true,
  "clear_redundancies": false,
  "include_vanilla_only": false,
  "include_backup_only": true,
  "include_backup_compare": true
}
```

`backup_dir` 为空表示不备份；非空时必须是最终备份目录（通常由 UI 生成 `mods_backup_<时间戳>` 子目录），且该目录不能已存在。返回 `{job_id}`。

成功后后端会重新扫描、保存缓存、清空选择/混搭/ANM2 编辑/贴图区域替换草稿并保留备注。任务完成时 `result` 为：

```json
{"manifest": {"texture_edited": []}, "stats": {}}
```

### 3.6 `POST /api/export`

导出到新目录，不修改当前 Mods。请求在 apply 基础上增加：

```json
{"output_dir": "E:\\...\\exported_mods"}
```

`output_dir` 必须不存在。返回 `{job_id}`；完成后重新扫描输出目录并写入 `*_selection_manifest.json`。任务完成时 `result` 为：

```json
{"output_dir": "E:\\...\\exported_mods", "manifest": {}, "stats": {}}
```

### 3.7 `POST /api/audit`

应用/导出前预检：

```json
{
  "selections": {},
  "mixes": {},
  "anm2_edits": {},
  "texture_edits": {}
}
```

响应：

```json
{
  "issues": [
    {
      "path": "gfx/...",
      "source_id": "mod:mod_a",
      "source_label": "Mod A",
      "severity": "error",
      "code": "missing_dependency",
      "message": "..."
    }
  ],
  "summary": {"errors": 1, "warnings": 0, "infos": 0, "total": 1},
  "ok": false
}
```

`severity=error` 时应阻止应用/导出；`warning` 和 `info` 不阻止。

### 3.8 `POST /api/selections`

保存当前草稿：

```json
{
  "selections": {},
  "notes": {},
  "mixes": {},
  "anm2_edits": {},
  "texture_edits": {},
  "selection_key": "itm:E:\\...\\game:E:\\...\\mods"
}
```

服务端保存为未应用草稿。应用成功后由 `/api/apply` 清空。

选择 JSON 的导入/导出是 UI 侧功能：导出可由 UI 把上述对象交给 `/api/save_json`；导入由 UI 读取 JSON 后直接提交到 `/api/selections`。服务端不维护独立的“选择文件”格式。

### 3.9 `POST /api/config`

保存部分运行配置：

```json
{
  "backup_dir": "",
  "backup_enabled": false,
  "language": "zh-CN",
  "ui_options": {}
}
```

只更新出现的字段。`backup_compare_dir` 不通过此接口保存；扫描时提交。

当前 `ui_options` 使用的 key：

```text
rebuildCatalog
includeVanillaOnly
includeBackupOnly
includeBackupCompare
autoNextSlot
applyVisibleOnly
syncBaseToDlc
clearRedundanciesOnApply
backupEnabled
```

桌面 UI 使用上述 camelCase key 保存界面选项；扫描/应用请求中的布尔值来自这些选项。

### 3.10 `GET /api/image?path=<absolute_path>`

返回图片文件。只允许 Mods、游戏目录、原版资源、备份对比目录和 `ITM_DATA_DIR` 下的路径；越界返回 403，不存在返回 404。适合 `<img src>` 直接使用。

### 3.11 `GET /api/anm2?path=<absolute_path>`

返回 ANM2 描述。路径白名单与 `/api/image` 相同：

```json
{
  "fps": 30,
  "default_animation": "Idle",
  "spritesheets": [
    {"id": "0", "logical": "...", "path": "...", "exists": true, "width": 128, "height": 128}
  ],
  "layers": [
    {"id": "0", "name": "Base", "spritesheet_id": "0"}
  ],
  "animations": [
    {
      "name": "Idle",
      "frame_num": 4,
      "loop": true,
      "tracks": [
        {
          "layer_id": "0",
          "frames": [
            {
              "delay": 1, "visible": true, "interpolated": false,
              "x": 0, "y": 0, "scale_x": 1, "scale_y": 1,
              "rotation": 0, "shear_x": 0, "shear_y": 0,
              "alpha": 1, "crop_x": 0, "crop_y": 0,
              "width": 64, "height": 64, "pivot_x": 32, "pivot_y": 32
            }
          ]
        }
      ]
    }
  ]
}
```

### 3.12 `GET /api/locales` 与 `GET /api/locale?lang=<code>`

`/api/locales` 返回：

```json
{
  "languages": [{"code": "en", "name": "English"}],
  "external_dir": "E:\\...\\locales"
}
```

`/api/locale?lang=zh-CN` 返回合并后的普通 JSON 语言包；缺少 key 时回退到英语。当前 UI 用这套 key 做 DOM 级文案映射。

### 3.13 可选的原生对话框接口

桌面版优先通过 Electron preload 调用原生对话框；这些 HTTP 接口用于普通浏览器回退：

- `POST /api/choose_folder`：`{"title": "..."}`，返回 `{"path": "..."}`。
- `POST /api/choose_file`：`{"title": "...", "extensions": ["zip"]}`，返回 `{"path": "..."}`。
- `POST /api/save_json`：`{"payload": {...}}`，打开原生保存对话框，返回 `{"path": "..."}` 或 `{"cancelled": true}`。

### 3.14 静态资源

- `GET /`：当前 React 前端的 `index.html`。
- `GET /assets/*`：Vite 构建出的 JS/CSS/字体等资源。
- `GET /favicon.svg`：前端图标。
- `GET /static/*`：兼容旧静态路径。

前端构建产物会写入 `src/itm/static/`；后端保持 `/`、`/assets/` 和 `/static/` 的行为。独立开发服务器会把 `/api` 反向代理到 ITM，避免跨域。

## 4. 推荐对接流程

1. `GET /api/status`：恢复路径、语言、扫描统计和草稿。
2. 有 `scan_stats` 时 `GET /api/conflicts`；否则显示首次扫描界面。
3. `POST /api/scan`：提交路径和筛选开关；用 `status` 和 `stats` 更新界面。
4. 在 `groups[].slots[].sources[]` 上实现来源选择、搜索、筛选和预览。
5. 预览图片使用 `/api/image`，ANM2 动画/图层使用 `/api/anm2`。
6. 混搭写入 `mixes`；ANM2 实验编辑写入 `anm2_edits`；PNG 区域替换写入 `texture_edits`；都通过 `/api/selections` 保存草稿。
7. 操作前 `POST /api/audit`；存在 `error` 时阻止应用/导出。
8. `POST /api/apply` 或 `/api/export`，轮询 `/api/progress`，完成后重新拉取 conflicts/status。
9. 应用成功后清空本地草稿；备注可保留。

## 5. UI 需要自己实现的部分

- 搜索、分类、冲突类型、兼容性、只看已选/未选等筛选。
- 真实冲突、冗余、备份回退/对比的展示口径。
- 分组列表、槽位列表、详情导航和滚动定位。
- 预览播放、暂停、缩放、区域图层叠加。
- 贴图区域替换的框选、源/目标预览、区域列表和透明度模式切换。
- 选择确认、批量选择、清空和自动下一个。
- 语言切换和文案渲染。

后端按本契约的数据字段和任务流程工作；Electron 外壳只负责窗口、原生对话框与数据目录定位。

## 6. 持久化与缓存

后端在 `ITM_DATA_DIR` 中维护；Electron 开发模式使用 `dist/.private/dev-data/`，便携版使用与 `ITM.exe` 同级的 `data/`：

- 路径、备份、语言和界面选项配置。
- 扫描缓存和文件签名/ANM2 解析缓存。
- 未应用的选择、备注、混搭和 ANM2 编辑草稿。

UI 不需要直接读写这些文件；通过 `/api/status`、`/api/selections` 和 `/api/config` 交互即可。删除该数据目录会丢失缓存和草稿，但不会修改 Mods 目录。

---

## 7. 兼容性提醒

- `source.label` 是展示文本，不能用于判断来源类型；请使用 `is_vanilla`、`is_backup`、`is_copy`、`is_effective`。
- `dependencies` 是逻辑路径，`dependency_paths` 才是实际文件；关联跳转应优先使用 `related_paths`。
- `source.id` 只在当前扫描/来源集合内有意义；扫描后应清理已失效的选择。
- `anm2_profile`、`structure_diff` 和 `dependency_issues` 的结构属于内部诊断数据，普通 UI 可以只展示摘要。
- 当前 API 没有正式的版本协商；对接前请以 `GET /api/status` 的 `version` 和本文档为准。

---

## 8. Electron 桌面外壳

桌面版使用 Electron，Python 后端只提供 HTTP API 和静态 UI。窗口相关：

- Electron BrowserWindow 使用无边框窗口；最小化、最大化/还原和关闭由 React 顶栏中的自绘按钮提供，因此设置、图片预览和弹窗可以正常覆盖这些按钮。
- 顶栏通过 CSS `app-region: drag` 拖动，交互元素和窗口按钮使用 `no-drag`。
- Electron preload 暴露 `window.itm`：`windowControl(action)` 控制窗口，`chooseFolder(title, extensions)` 和 `saveJson(payload)` 调用主进程原生对话框。业务数据仍走本文的 HTTP API。
- 桌面版不再调用后端 `tkinter` 目录/保存对话框；HTTP 路由只作为普通浏览器回退。
- 便携版数据目录为 `dist/selfuse/data/`，由 Electron 通过 `ITM_DATA_DIR` 传给后端；重新打包会保留该目录，发布复制会排除它。
- Electron 的 `userData`、`sessionData`、日志和崩溃转储分别重定向到 `dist/selfuse/data/` 下的 `electron/`、`logs/` 和 `crash-dumps/`。
- UI 和语言包分别通过 `ITM_STATIC_DIR`、`ITM_LOCALES_DIR` 传给 Python 后端；原版资源路径始终来自用户配置。
- Python 入口没有第二套桌面窗口框架；源码和发布版都由 Electron 创建窗口。

## 9. 界面语言

- 语言偏好仍由 `/api/status` 的 `language` 和 `/api/config` 的 `language` 管理；`""` 表示跟随系统。
- 当前 UI 使用临时 DOM 级翻译层：内置英文映射配合语言包的 `_ui` 对象。固定语言代码 `local` 读取 `resources/locales/local.json`，缺失 key 逐项回退到英文。
- `local.example.json` 中的文件名包含点号，会被语言代码校验忽略，不会出现在 `/api/locales` 的可用语言列表中。
- 标记了 `data-i18n-skip` 的用户内容（分组名、来源名）不翻译；输入框只翻译 `placeholder/title/aria-label`，不修改用户输入。
- 这个方案用于 1.0.x 的用户本地化；后续需要重构为稳定的 key 化前端翻译。
