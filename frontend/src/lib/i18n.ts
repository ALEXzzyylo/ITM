import { api } from "./api";
import { LOCALE_MAP } from "./locale-map";
import UI_EN from "./ui-en.json";

const EXTRA: Record<string, string> = {
  "运行配置": "Runtime settings",
  "预检": "Preflight",
  "路径与配置": "Paths & config",
  "贴图区域编辑": "Texture region edit",
  "分组备注": "Group note",
  "直接应用": "Apply directly",
  "导出整理后的 Mod 文件夹": "Export organized Mod folder",
  "清空本组": "Clear group",
  "清除选择": "Clear selection",
  "搜索角色、道具、路径…": "Search characters, items, paths…",
  "主条件": "Filters",
  "重置筛选": "Reset filters",
  "筛选后没有匹配的分组。": "No groups match the filters.",
  "尚未扫描，或没有冲突资源。": "Not scanned yet, or no conflicting resources.",
  "请先设置路径并扫描 Mod 目录": "Set paths and scan the Mods folder first",
  "扫描只读取文件签名、ANM2 结构与依赖，不会修改任何文件。所有路径与选项都在「运行配置」中。":
    "Scanning only reads file signatures, ANM2 structure and dependencies. Nothing is modified. Paths and options live in Runtime settings.",
  "正在读取本地索引与扫描缓存…": "Loading local index and scan cache…",
  "已选": "Selected",
  "当前可见": "Visible",
  "备份已关闭": "Backup off",
  "开关即时保存 · 路径随重新扫描提交": "Toggles save immediately · Paths apply on rescan",
  "当前来源": "Active",
  "原版": "Vanilla",
  "备份可恢复": "Backup available",
  "搜索…": "Search…",
  "全部": "All",
  "待处理": "Pending",
  "冗余": "Redundant",
  "备份项": "Backups",
  "条件": "Filters",
  "扫描": "Scan",
  "打开运行配置": "Open runtime settings",
  "· 当前可见": "· Visible",
  "· 仅应用可见项": "· Visible only",
  "Mods 目录": "Mods folder",
  "下次扫描将包含：": "Next scan will include:",
  "不可撤销的草稿操作": "Irreversible draft actions",
  "仅应用当前筛选可见项": "Apply only currently visible items",
  "保存并重新扫描": "Save and rescan",
  "关": "Off",
  "开": "On",
  "分类规则升级时会自动重建": "Rebuilt automatically when classification rules update",
  "单 Mod 覆盖原版、无 Mod 间冲突": "Single Mod overrides vanilla; no inter-Mod conflicts",
  "处理冲突后一并删除编号副本": "Delete numbered copies when applying",
  "备份中同路径文件参与比较": "Same-path files in backups participate",
  "导出不会修改当前 Mods，无需备份": "Export does not modify current Mods; no backup needed",
  "应用备份父目录": "Apply backup parent folder",
  "当前已恢复原版、备份仍有文件": "Currently restored to vanilla; backup still has files",
  "扫描范围": "Scan scope",
  "有编辑草稿的槽始终包含在内": "Slots with draft edits are always included",
  "清除全部冗余（": "Clear all redundancies (",
  "磁盘路径": "Disk paths",
  "简体中文": "Chinese (Simplified)",
  "自动合并同内容（": "Auto-merge identical content (",
  "自动合并：同哈希多 Mod 正式文件保留第一个 Mod 来源。清除冗余：标记纯冗余槽，应用/导出时删除编号副本。":
    "Auto-merge: keep the first Mod source for identical-hash official files. Clear redundancies: mark pure redundant slots and delete numbered copies on apply/export.",
  "草稿批量": "Draft batch",
  "裁决写回": "Write-back rules",
  "语言设置即时保存并刷新界面；用户资源名称、路径与备注保持原文。":
    "Language changes save and refresh the interface immediately; resource names, paths, and notes stay unchanged.",
  "路径在点击「保存并重新扫描」时提交；备份父目录随下次应用生效。":
    "Paths apply when you click Save and rescan; the backup parent applies on the next run.",
  "跳到下一个未选择槽，流水线式过冲突": "Jump to the next unselected slot for a pipeline workflow",
  "重建分类": "Rebuild categories",
  "· 应用全部已选": "· Apply all selected",
  "个资源槽": "resource slots",
  "全部选原版": "Select all vanilla",
  "全部选第一个 Mod": "Select first Mod for all",
  "字符": "characters",
  "来源": "Sources",
  "清除本组": "Clear group",
  "自动保存到草稿": "Auto-save to draft",
  "详情": "Details",
  "冲突分组": "Conflict groups",
  "搜索资源": "Search resources",
  "视图": "View",
  "应用/导出前检查依赖、结构与裁切": "Check dependencies, structure and cropping before apply/export",
  "路径 / 扫描范围 / 裁决写回 / 语言 / 草稿": "Paths / Scan scope / Write-back / Language / Drafts",
  "命令面板": "Command palette",
  "浅色模式": "Light mode",
  "深色模式": "Dark mode",
  "切换到浅色": "Switch to light",
  "切换到深色": "Switch to dark",
  "扫描状态": "Scan status",
  "冲突统计": "Conflict stats",
  "选择进度": "Selection progress",
  "资源组详情": "Group details",
  "上一个槽": "Previous slot",
  "下一个槽": "Next slot",
  "资源槽列表": "Slot list",
  "复制路径": "Copy path",
  "再次点击取消选择": "Click again to deselect",
  "例如：本体来自 Vestibule；DLC 副本跟随本体。应用成功后备注保留。":
    "Example: the base comes from Vestibule; the DLC copy follows the base. Notes are kept after a successful apply.",
  "操作栏": "Action bar",
  "关闭设置": "Close settings",
  "配置分区": "Settings sections",
  "原版 预览": "Vanilla preview",
};

const BASE_EN_MAP: Record<string, string> = { ...LOCALE_MAP, ...EXTRA, ...UI_EN };
let activeMap: Record<string, string> = BASE_EN_MAP;
let applySequence = 0;

const PATTERNS: Array<[RegExp, string]> = [
  [/^已选\s*(\d+)\s*\/\s*(\d+)$/, "Selected $1 / $2"],
  [/^(\d+)\s*\/\s*(\d+)\s*已选$/, "$1 / $2 selected"],
  [/^(\d+)\s*条结果$/, "$1 results"],
  [/^已加载本地扫描缓存\s*·\s*(.+)$/, "Loaded scan cache · $1"],
  [/^上次扫描\s*(.+)$/, "Last scan $1"],
  [/^运行配置已保存。$/, "Runtime settings saved."],
  [/^保存失败：(.+)$/, "Save failed: $1"],
  [/^已选\s*(\d+)\s*\/\s*(\d+)\s*·\s*当前可见\s*(\d+)$/, "Selected $1 / $2 · Visible $3"],
  [/^(\d+)\s*字符$/, "$1 characters"],
  [/^(\d+)\s*个来源$/, "$1 sources"],
  [/^(\d+)\s*来源$/, "$1 sources"],
  [/^(\d+)\s*个资源槽$/, "$1 resource slots"],
];

const DYNAMIC_PATTERNS: Array<{ pattern: RegExp; prefix: string; suffix: string }> = [
  { pattern: /^自动合并同内容（(\d+)）$/, prefix: "自动合并同内容（", suffix: ")" },
  { pattern: /^清除全部冗余（(\d+)）$/, prefix: "清除全部冗余（", suffix: ")" },
];

const SKIP_TAGS = new Set(["INPUT", "TEXTAREA", "SCRIPT", "STYLE", "CODE", "PRE", "OPTION", "SVG", "PATH"]);
const ATTRS = ["title", "aria-label", "placeholder", "alt"];

type AttrStore = Record<string, string>;
const originalText = new WeakMap<Text, string>();
const originalAttrs = new WeakMap<Element, AttrStore>();

let observer: MutationObserver | null = null;
let root: HTMLElement | null = null;

function skipped(node: Node): boolean {
  const element = node.nodeType === Node.ELEMENT_NODE ? (node as Element) : node.parentElement;
  if (!element) return false;
  if (SKIP_TAGS.has(element.tagName)) return true;
  if ((element as HTMLElement).isContentEditable) return true;
  return !!element.closest("[data-i18n-skip], [contenteditable='true']");
}

function translateText(value: string): string {
  const match = value.match(/^(\s*)([\s\S]*?)(\s*)$/);
  if (!match) return value;
  const [, lead, core, tail] = match;
  if (!core) return value;
  const exact = activeMap[core];
  if (exact) return lead + exact + tail;
  for (const rule of DYNAMIC_PATTERNS) {
    const match = core.match(rule.pattern);
    if (match) return lead + (activeMap[rule.prefix] ?? rule.prefix) + match[1] + rule.suffix + tail;
  }
  for (const [pattern, replacement] of PATTERNS) {
    if (pattern.test(core)) return lead + core.replace(pattern, replacement) + tail;
  }
  return value;
}

function translateNode(node: Text, retranslate = false) {
  if (skipped(node)) return;
  if (!originalText.has(node) || retranslate) originalText.set(node, node.nodeValue ?? "");
  const source = originalText.get(node) ?? "";
  const next = translateText(source);
  if (node.nodeValue !== next) node.nodeValue = next;
}

function skippedAttrs(element: Element): boolean {
  if (element.closest("[data-i18n-skip]")) return true;
  return !!(element as HTMLElement).isContentEditable;
}

function translateAttrs(element: Element) {
  if (skippedAttrs(element)) return;
  let store = originalAttrs.get(element);
  if (!store) {
    store = {};
    originalAttrs.set(element, store);
  }
  for (const attr of ATTRS) {
    const value = element.getAttribute(attr);
    if (!value) continue;
    if (store[attr] === undefined) store[attr] = value;
    const next = translateText(store[attr]);
    if (value !== next) element.setAttribute(attr, next);
  }
}

function walk(node: Node) {
  if (node.nodeType === Node.TEXT_NODE) {
    translateNode(node as Text);
    return;
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return;
  translateAttrs(node as Element);
  const children = (node as Element).childNodes;
  for (let i = 0; i < children.length; i += 1) walk(children[i]);
}

function restore() {
  observer?.disconnect();
  observer = null;
  const target = root;
  if (!target) return;
  const stack: Node[] = [target];
  while (stack.length) {
    const node = stack.pop() as Node;
    if (node.nodeType === Node.TEXT_NODE) {
      const original = originalText.get(node as Text);
      if (original !== undefined) (node as Text).nodeValue = original;
    } else if (node.nodeType === Node.ELEMENT_NODE) {
      const store = originalAttrs.get(node as Element);
      if (store) for (const attr of ATTRS) if (store[attr] !== undefined) (node as Element).setAttribute(attr, store[attr]);
      const children = node.childNodes;
      for (let i = 0; i < children.length; i += 1) stack.push(children[i]);
    }
  }
}

function observe() {
  if (!root) return;
  observer = new MutationObserver((records) => {
    for (const record of records) {
      if (record.type === "characterData") {
        const node = record.target as Text;
        const original = originalText.get(node);
        if (original !== undefined && node.nodeValue === translateText(original)) continue;
        translateNode(node, true);
      } else if (record.type === "attributes") {
        translateAttrs(record.target as Element);
      } else {
        record.addedNodes.forEach((node) => walk(node));
      }
    }
  });
  observer.observe(root, {
    childList: true,
    subtree: true,
    characterData: true,
    attributes: true,
    attributeFilter: ATTRS,
  });
}

async function loadUiMap(language: string): Promise<Record<string, string>> {
  if (language === "en") return {};
  try {
    const payload = await api.locale(language);
    const ui = payload._ui;
    if (!ui || typeof ui !== "object") return {};
    return Object.fromEntries(Object.entries(ui).filter((entry): entry is [string, string] => typeof entry[1] === "string"));
  } catch {
    return {};
  }
}

export async function applyLanguage(preference: string) {
  const sequence = ++applySequence;
  const effective: "zh-CN" | "en" =
    preference === "local" ? "en" : preference === "en" ? "en" : preference === "zh-CN" ? "zh-CN" : navigator.language.toLowerCase().startsWith("zh") ? "zh-CN" : "en";
  root = document.body;
  document.documentElement.lang = effective;
  if (effective === "zh-CN") {
    restore();
    activeMap = BASE_EN_MAP;
    return;
  }
  const externalUi = await loadUiMap(preference === "local" ? "local" : effective);
  if (sequence !== applySequence) return;
  restore();
  activeMap = { ...BASE_EN_MAP, ...externalUi };
  if (root) walk(root);
  observe();
}
