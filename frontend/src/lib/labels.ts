import type { ConflictType, Slot, Source } from "../types";

export const CONFLICT_LABEL: Record<ConflictType, string> = {
  cross_mod_same_namespace: "同路径冲突",
  cross_mod_dlc_override: "跨 Mod 覆盖",
  intra_mod_dlc_fallback: "同 Mod 回退",
  intra_mod_override: "同 Mod 覆盖",
  redundant_copies: "冗余副本",
  backup_only: "备份回退",
  backup_compare: "备份对比",
};

export const CONFLICT_HINT: Record<ConflictType, string> = {
  cross_mod_same_namespace: "多个 Mod 在相同路径覆盖同一资源，需要裁决最终来源。",
  cross_mod_dlc_override: "本体与 DLC 命名空间被不同 Mod 覆盖，加载顺序决定生效。",
  intra_mod_dlc_fallback: "同一 Mod 内 DLC 与本体互为回退，通常无需处理。",
  intra_mod_override: "同一 Mod 内存在覆盖或编号副本。",
  redundant_copies: "只有编号副本，没有真实运行时冲突；可一键清除。",
  backup_only: "当前 Mods 已无此文件，仅备份中保留；选择备份来源可写回。",
  backup_compare: "当前只有一个 Mod 来源，备份中有同路径文件可对比。",
};

export const CONFLICT_TONE: Record<ConflictType, "red" | "amber" | "blue" | "gray"> = {
  cross_mod_same_namespace: "red",
  cross_mod_dlc_override: "red",
  intra_mod_dlc_fallback: "gray",
  intra_mod_override: "amber",
  redundant_copies: "gray",
  backup_only: "amber",
  backup_compare: "blue",
};

export const ERROR_CODES = ["missing_dependency", "missing_spritesheet", "invalid_anm2", "missing_layer_sheet", "missing_animation_layer", "missing_mix_base", "missing_mix_sheet"];

export const ISSUE_INFO: Record<string, { title: string; advice: string }> = {
  missing_dependency: { title: "依赖错误", advice: "请选择带有完整贴图的 ANM2 来源，或补回缺失贴图。" },
  missing_spritesheet: { title: "依赖错误", advice: "请选择带有完整贴图的 ANM2 来源，或补回缺失贴图。" },
  invalid_anm2: { title: "依赖错误", advice: "请更换其他 ANM2 来源。" },
  missing_layer_sheet: { title: "依赖错误", advice: "请更换其他 ANM2 来源。" },
  missing_animation_layer: { title: "依赖错误", advice: "请更换其他 ANM2 来源。" },
  cross_mod_dependency: { title: "依赖混搭", advice: "如果游戏显示正常可以保留；建议优先选择同一来源的配套贴图。" },
  dependency_mix: { title: "依赖混搭", advice: "如果游戏显示正常可以保留；建议优先选择同一来源的配套贴图。" },
  crop_out_of_bounds: { title: "低风险裁切提示", advice: "一般无需处理；只有实际显示异常时才需要更换来源。" },
  crop: { title: "低风险裁切提示", advice: "一般无需处理；只有实际显示异常时才需要更换来源。" },
  structure_diff: { title: "结构差异", advice: "如果对应内容没有显示，请改选其他 ANM2 来源或原版。" },
  missing_mix_base: { title: "依赖错误", advice: "请重新选择混搭基础 ANM2 来源，或清除配方。" },
  missing_mix_sheet: { title: "依赖错误", advice: "请为相关精灵表重新选择有效来源。" },
  default: { title: "兼容性提示", advice: "建议检查关联资源。" },
};

export function issueInfo(code: string) {
  return ISSUE_INFO[code] ?? ISSUE_INFO.default;
}

export function isErrorIssue(code: string) {
  return ERROR_CODES.includes(code);
}

export interface BadgeSpec {
  key: string;
  label: string;
  tone: "green" | "amber" | "red" | "blue" | "violet" | "gray" | "accent";
  hint: string;
}

export function sourceBadges(
  source: Source,
  slot: Slot,
  pending: { anm2?: boolean; texture?: boolean } = {},
): BadgeSpec[] {
  const out: BadgeSpec[] = [];
  if (source.is_effective)
    out.push({ key: "effective", label: "当前生效", tone: "green", hint: "根据最近一次日志的 Mod 加载顺序判断，游戏目前使用该来源。" });
  if (source.is_vanilla) {
    if (!slot.has_current_mod)
      out.push({ key: "current", label: "当前状态", tone: "gray", hint: "当前 Mod 中没有该资源，游戏显示的是原版。" });
    else out.push({ key: "vanilla", label: "原版", tone: "green", hint: "游戏原版资源，不属于任何 Mod。" });
  }
  if (source.matches_vanilla)
    out.push({ key: "same", label: "同原版", tone: "green", hint: "文件内容与原版完全相同。" });
  if (source.is_backup)
    out.push({ key: "backup", label: "备份可恢复", tone: "amber", hint: "来自备份；选择后会写回 Mod 目录。" });
  if (source.is_copy)
    out.push({ key: "copy", label: "副本", tone: "gray", hint: "编号副本，不是运行时正式文件。" });
  if (slot.dlc_priority_source === source.id)
    out.push({ key: "dlc", label: "DLC 优先", tone: "blue", hint: "DLC 命名空间优先于本体资源。" });

  const issues = source.dependency_issues ?? [];
  const errors = issues.filter((i) => isErrorIssue(i.code));
  const infos = issues.filter((i) => !isErrorIssue(i.code));
  if (errors.length) {
    if (source.is_backup)
      out.push({ key: "restore", label: "恢复前检查", tone: "blue", hint: "恢复前会检查备份资源的依赖和结构。" });
    else
      out.push({ key: "error", label: "依赖问题", tone: "red", hint: "缺少贴图或引用无效，会阻止应用/导出。" });
  }
  if (infos.some((i) => i.code === "cross_mod_dependency" || i.code === "dependency_mix"))
    out.push({ key: "mix", label: "混搭提示", tone: "blue", hint: "该 ANM2 使用的贴图来自其他 Mod。" });
  if (infos.some((i) => i.code === "crop_out_of_bounds" || i.code === "crop"))
    out.push({ key: "crop", label: "裁切提示", tone: "blue", hint: "动画裁切范围略大于贴图，通常只是边缘裁切，一般无需处理。" });
  if (source.structure_diff?.missing_layers?.length || infos.some((i) => i.code === "structure_diff"))
    out.push({
      key: "structure",
      label: "结构差异",
      tone: "blue",
      hint: `与原版相比缺少部分图层或动画，仅为提示。${source.structure_diff?.missing_layers?.length ? `缺少：${source.structure_diff.missing_layers.join("、")}` : ""}`,
    });
  if (pending.anm2)
    out.push({ key: "anm2edit", label: "图层待应用", tone: "violet", hint: "该来源有待应用的 ANM2 图层修改，应用/导出时写入。" });
  if (pending.texture)
    out.push({ key: "texedit", label: "贴图待应用", tone: "violet", hint: "该来源有待应用的贴图区域替换，应用/导出时写入。" });
  return out;
}

export function slotBadges(
  slot: Slot,
  state: { mixed?: boolean; anm2Edit?: boolean; textureEdit?: boolean },
): BadgeSpec[] {
  const out: BadgeSpec[] = [];
  out.push({
    key: "conflict",
    label: CONFLICT_LABEL[slot.conflict_type] ?? slot.conflict_type,
    tone: CONFLICT_TONE[slot.conflict_type] ?? "gray",
    hint: CONFLICT_HINT[slot.conflict_type] ?? "",
  });
  if (slot.same_content_only)
    out.push({ key: "same", label: "同内容", tone: "amber", hint: "多个 Mod 正式文件哈希相同，仅路径不同；可在设置中自动合并。" });
  if (slot.has_copies)
    out.push({ key: "copies", label: "含副本", tone: "gray", hint: "存在编号副本文件，不是运行时正式文件。" });
  if (state.mixed)
    out.push({ key: "mix", label: "已混搭", tone: "violet", hint: "该槽使用混搭配方：结构来自基础 ANM2，精灵表分别指定来源。" });
  if (state.anm2Edit || state.textureEdit)
    out.push({ key: "edit", label: "待应用", tone: "violet", hint: "该槽有编辑草稿，应用/导出时才会写入文件。" });
  if (slot.naming_variants?.length)
    out.push({ key: "variant", label: "命名变体", tone: "amber", hint: "存在大小写或空格差异的变体路径；不会自动合并、改名或删除。" });
  return out;
}

export function basename(path: string) {
  return path.split(/[\\/]/).pop() ?? path;
}

export function layerColor(index: number) {
  return `hsl(${(index * 67) % 360} 72% 60%)`;
}