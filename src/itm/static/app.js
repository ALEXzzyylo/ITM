const $ = (id) => document.getElementById(id);
const state = {
  groups: [],
  stats: {},
  activeGroup: null,
  selections: {},
  notes: {},
  mixes: {},
  mixSlotPath: null,
  mixActiveSheet: null,
  storageKey: "",
  modsDir: "",
  activeSlotPath: null,
  detailOverridePath: null,
  uiOptions: {},
};

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function toast(message, isError = false, top = false) {
  const el = $("toast");
  el.textContent = message;
  el.className = `toast${isError ? " error" : ""}${top ? " top" : ""}`;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => el.classList.add("hidden"), 4200);
}

async function api(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: { "Content-Type": "application/json", ...(options.headers || {}) },
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
  return data;
}

let selectionSaveQueue = Promise.resolve();

function saveState(dirty = true) {
  if (!state.storageKey) return;
  localStorage.setItem(
    state.storageKey,
    JSON.stringify({ selections: state.selections, notes: state.notes, mixes: state.mixes, dirty })
  );
  const payload = JSON.stringify({
    selections: state.selections,
    notes: state.notes,
    mixes: state.mixes,
    selection_key: state.storageKey,
    dirty,
  });
  selectionSaveQueue = selectionSaveQueue
    .then(() => api("/api/selections", { method: "POST", body: payload }))
    .catch(() => {});
}

const UI_OPTION_IDS = [
  "rebuildCatalog",
  "includeVanillaOnly",
  "includeBackupOnly",
  "autoNextSlot",
  "applyVisibleOnly",
  "syncBaseToDlc",
  "clearRedundanciesOnApply",
  "backupEnabled",
];

function collectUiOptions() {
  return Object.fromEntries(UI_OPTION_IDS.map((id) => [id, $(id).checked]));
}

function applyUiOptions(options = {}) {
  for (const id of UI_OPTION_IDS) {
    if (id in options) $(id).checked = Boolean(options[id]);
  }
}

async function saveRuntimeConfig() {
  state.uiOptions = collectUiOptions();
  try {
    await api("/api/config", {
      method: "POST",
      body: JSON.stringify({
        backup_dir: $("backupDir").value.trim(),
        backup_enabled: $("backupEnabled").checked,
        ui_options: state.uiOptions,
      }),
    });
  } catch (_) {}
}

function loadState() {
  state.selections = {};
  state.notes = {};
  state.mixes = {};
  if (!state.storageKey) return;
  try {
    const saved = JSON.parse(localStorage.getItem(state.storageKey) || "{}");
    state.notes = saved.notes || {};
    state.selections = saved.dirty ? (saved.selections || {}) : {};
    state.mixes = saved.dirty ? (saved.mixes || {}) : {};
  } catch (_) {}
}

async function loadStatus() {
  try {
    const status = await api("/api/status");
    if (status.mods_dir) $("modsDir").value = status.mods_dir;
    if (status.vanilla_dir) $("vanillaDir").value = status.vanilla_dir;
    if (status.backup_compare_dir) $("backupCompareDir").value = status.backup_compare_dir;
    if (status.backup_dir) $("backupDir").value = status.backup_dir;
    $("backupEnabled").checked = Boolean(status.backup_enabled);
    state.uiOptions = status.ui_options || {};
    applyUiOptions(state.uiOptions);
    if (status.scan_stats && Object.keys(status.scan_stats).length) {
      renderStats(status.scan_stats);
      state.modsDir = status.mods_dir || "";
      state.storageKey = `itm:${status.game_dir}:${status.mods_dir}`;
      loadState();
      if (status.selection_key === state.storageKey) {
        state.selections = status.selections || {};
        state.notes = status.notes || {};
        state.mixes = status.mixes || {};
      }
      $("status").textContent = "就绪";
      if (status.cache_time) toast("已加载扫描缓存", false, true);
      await loadConflicts();
    } else {
      $("status").textContent = "未扫描";
      $("scanBtn").disabled = false;
      $("statsBar").classList.add("hidden");
      $("detailPanel").innerHTML = '<div class="empty-state">请先设置路径并扫描 Mod 目录。</div>';
    }
  } catch (_) {}
}

let modalScale = 1;
let modalFitScale = 1;
let modalNaturalWidth = 0;
let modalNaturalHeight = 0;
let modalDrag = null;
let modalWhiteBg = false;

function applyModalZoom() {
  const img = $("modalImage");
  if (!modalNaturalWidth || !modalNaturalHeight) return;
  img.style.width = `${modalNaturalWidth * modalScale}px`;
  img.style.height = `${modalNaturalHeight * modalScale}px`;
  $("zoomLabel").textContent = `${Math.round(modalScale * 100)}%`;
}

function fitModalImage() {
  const viewport = $("modalViewport");
  if (!modalNaturalWidth || !modalNaturalHeight) return;
  const availableWidth = Math.max(100, viewport.clientWidth - 48);
  const availableHeight = Math.max(100, viewport.clientHeight - 48);
  modalFitScale = Math.min(availableWidth / modalNaturalWidth, availableHeight / modalNaturalHeight);
  modalFitScale = Math.max(0.05, Math.min(16, modalFitScale));
  modalScale = modalFitScale;
  viewport.scrollLeft = 0;
  viewport.scrollTop = 0;
  applyModalZoom();
}

function zoomModal(factor) {
  modalScale = Math.max(0.05, Math.min(64, modalScale * factor));
  applyModalZoom();
}

function openImageModal(src) {
  const img = $("modalImage");
  modalNaturalWidth = 0;
  modalNaturalHeight = 0;
  img.onload = () => {
    modalNaturalWidth = img.naturalWidth;
    modalNaturalHeight = img.naturalHeight;
    fitModalImage();
  };
  img.src = src;
  $("imageModal").classList.remove("hidden");
}

function closeImageModal() {
  $("imageModal").classList.add("hidden");
  $("modalImage").removeAttribute("src");
  modalDrag = null;
}

async function chooseFolder(inputId) {
  try {
    const data = await api("/api/choose_folder", {
      method: "POST",
      body: JSON.stringify({ title: inputId === "backupDir" ? "选择备份父文件夹" : "选择文件夹" }),
    });
    if (data.path) {
      let value = data.path;
      if (inputId === "backupDir") {
        const now = new Date();
        const pad = (number) => String(number).padStart(2, "0");
        const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
        const suffix = Math.floor(Math.random() * 1000).toString().padStart(3, "0");
        value = `${value.replace(/[\\/]+$/, "")}\\mods_backup_${stamp}_${suffix}`;
      }
      $(inputId).value = value;
      if (inputId === "backupDir") saveRuntimeConfig();
    }
  } catch (error) {
    toast(error.message, true);
  }
}

function inferGameDir(modsDir) {
  const normalized = modsDir.trim().replace(/[\\/]+$/, "");
  const separator = Math.max(normalized.lastIndexOf("\\"), normalized.lastIndexOf("/"));
  return separator >= 0 ? normalized.slice(0, separator) : normalized;
}

async function scan() {
  const modsDir = $("modsDir").value.trim();
  const gameDir = inferGameDir(modsDir);
  const vanillaDir = $("vanillaDir").value.trim();
  if (!modsDir) {
    toast("请先选择 Mod 目录。", true);
    return;
  }
  $("scanBtn").disabled = true;
  $("scanSpinner").classList.remove("hidden");
  $("scanBtnLabel").textContent = "正在扫描…";
  $("scanBtn").setAttribute("aria-busy", "true");
  $("status").textContent = "正在扫描…";
  try {
    const result = await api("/api/scan", {
      method: "POST",
      body: JSON.stringify({
        game_dir: gameDir,
        mods_dir: modsDir,
        vanilla_dir: vanillaDir,
        backup_compare_dir: $("backupCompareDir").value.trim(),
        rebuild_catalog: $("rebuildCatalog").checked,
        include_vanilla_only: $("includeVanillaOnly").checked,
        include_backup_only: $("includeBackupOnly").checked,
      }),
    });
    state.modsDir = result.status?.mods_dir || modsDir;
    state.storageKey = `itm:${result.status?.game_dir || gameDir}:${state.modsDir}`;
    loadState();
    if (result.status?.selection_key === state.storageKey) {
      state.selections = result.status.selections || {};
      state.notes = result.status.notes || {};
      state.mixes = result.status.mixes || {};
    }
    $("status").textContent = "扫描完成";
    renderStats(result.stats);
    await loadConflicts();
    toast("扫描完成。");
  } catch (error) {
    $("status").textContent = "扫描失败";
    toast(error.message, true);
  } finally {
    $("scanBtn").disabled = false;
    $("scanSpinner").classList.add("hidden");
    $("scanBtnLabel").textContent = "扫描 / 刷新缓存";
    $("scanBtn").removeAttribute("aria-busy");
  }
}

function renderStats(stats) {
  const bar = $("statsBar");
  const allSlots = state.groups.flatMap((group) => group.slots);
  const visibleConflicts = allSlots.filter((slot) => !["redundant_copies", "backup_only", "backup_compare"].includes(slot.conflict_type) && !isHiddenSameContent(slot));
  const backupOnlyCount = allSlots.filter((slot) => slot.conflict_type === "backup_only").length;
  const backupCompareCount = allSlots.filter((slot) => slot.conflict_type === "backup_compare").length;
  const types = state.groups.length
    ? visibleConflicts.reduce((counts, slot) => {
        counts[slot.conflict_type] = (counts[slot.conflict_type] || 0) + 1;
        return counts;
      }, {})
    : (stats.conflict_types || {});
  const sameContentCount = stats.same_content_conflicts ?? allSlots.filter((slot) => slot.same_content_only).length;
  const hiddenSameContent = $("hideSameContent").checked ? sameContentCount : 0;
  const realConflicts = state.groups.length
    ? visibleConflicts.length
    : Math.max(0, (stats.conflict_paths || 0) - (types.redundant_copies || 0) - (types.backup_only || 0) - (types.backup_compare || 0) - hiddenSameContent);
  const visibleGroups = state.groups.length
    ? new Set(($("typeFilter").value === "redundant_copies" ? allSlots.filter((slot) => slot.conflict_type === "redundant_copies") : visibleConflicts).map((slot) => slot.group_key)).size
    : (stats.conflict_groups || 0);
  $("mergeSameContentBtn").textContent = `自动合并同内容${sameContentCount ? ` (${sameContentCount})` : ""}`;
  const summary = selectionSummary($("typeFilter").value === "redundant_copies" ? "redundant" : "conflicts");
  const selectedTotal = Object.keys(state.selections).length;
  const modeLabel = $("typeFilter").value === "redundant_copies" ? "冗余" : "冲突";
  const selectionLabel = summary.total === 0
    ? `无${modeLabel === "冗余" ? "冗余槽" : "未解决冲突"}`
    : `<b>${summary.selected}/${summary.total}</b>${modeLabel}已选${summary.unresolved ? ` · ${summary.unresolved} 未选` : " · 已完成"}`;
  state.stats = stats || {};
  const detailStats = `
    <span><b>${stats.mod_dirs ?? 0}</b>Mod</span>
    <span><b>${stats.visual_files ?? 0}</b>视觉资源</span>
    <span><b>${visibleGroups}</b>分组</span>
    <span><b>${backupOnlyCount}</b>备份回退项</span>
    <span><b>${backupCompareCount}</b>备份对比项</span>
    <span><b>${stats.vanilla_only_paths ?? 0}</b>仅原版差异</span>
    <span><b>${stats.source_options ?? 0}</b>来源选项</span>
    <span><b>${stats.case_variant_paths ?? 0}</b>大小写变体</span>
    <span><b>${stats.copy_suffix_files ?? 0}</b>复制副本</span>
    <span><b>${stats.redundant_paths ?? 0}</b>冗余资源组</span>
    <span><b>${types.cross_mod_same_namespace ?? 0}</b>同路径冲突</span>
    <span><b>${types.cross_mod_dlc_override ?? 0}</b>跨 Mod 覆盖冲突</span>
    <span><b>${types.intra_mod_dlc_fallback ?? 0}</b>同 Mod 回退</span>
    <span><b>${hiddenSameContent}</b>同内容重复（已隐藏）</span>
    <span><b>${stats.anm2_dependency_errors ?? 0}</b>ANM2 依赖错误</span>
    <span><b>${stats.anm2_dependency_mixes ?? 0}</b>ANM2 混搭提示</span>
    <span><b>${stats.anm2_structure_diffs ?? 0}</b>ANM2 结构差异</span>
    <span><b>${stats.anm2_crop_hints ?? 0}</b>低风险裁切提示</span>
  `;
  bar.innerHTML = `
    <div class="stats-primary">
      <span class="selection-summary ${summary.unresolved ? "attention" : "complete"}">${selectionLabel}</span>
      <span><b>${selectedTotal}</b>已选</span>
      <span><b>${realConflicts}</b>真实冲突</span>
      <span><b>${visibleGroups}</b>分组</span>
    </div>
    <div class="stats-details">${detailStats}</div>
  `;
  bar.classList.remove("hidden");
}

async function loadConflicts() {
  const data = await api("/api/conflicts");
  state.groups = data.groups || [];
  state.stats = data.stats || {};
  pruneInvalidSelections();
  renderStats(state.stats);
  const categories = [...new Set(state.groups.map((g) => g.category))].sort();
  $("categoryFilter").innerHTML = '<option value="">全部分类</option>' +
    categories.map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join("");
  renderGroupList();
  const first = filteredGroups()[0]?.group_key || null;
  selectGroup(state.activeGroup && filteredGroups().some((g) => g.group_key === state.activeGroup) ? state.activeGroup : first);
}

function isHiddenSameContent(slot) {
  return $("hideSameContent").checked && slot.same_content_only;
}

function visibleSlots(group, respectOnlyUnselected = true) {
  return group.slots.filter((slot) =>
    (!respectOnlyUnselected || !$("onlyUnselected").checked || !state.selections[slot.path]) && !isHiddenSameContent(slot)
  );
}

function filteredGroups(respectOnlyUnselected = true) {
  const query = $("searchBox").value.trim().toLowerCase();
  const category = $("categoryFilter").value;
  const type = $("typeFilter").value;
  return state.groups.filter((group) => {
    const slots = visibleSlots(group, respectOnlyUnselected);
    if (!slots.length) return false;
    if (category && group.category !== category) return false;
    if (type === "conflicts" && !slots.some((slot) => ["cross_mod_same_namespace", "cross_mod_dlc_override", "intra_mod_dlc_fallback", "intra_mod_override", "backup_only", "backup_compare"].includes(slot.conflict_type))) return false;
    if (type === "redundant_copies" && !slots.some((slot) => slot.conflict_type === "redundant_copies")) return false;
    if (type && !["conflicts", "redundant_copies"].includes(type) && !slots.some((slot) => slot.conflict_type === type)) return false;
    const compatibility = $("compatibilityFilter").value;
    if (compatibility && !slots.some((slot) => slotMatchesCompatibilityFilter(slot, compatibility))) return false;
    if (!query) return true;
    const haystack = [group.title, group.group_key, ...slots.map((s) => s.path)].join(" ").toLowerCase();
    return haystack.includes(query);
  });
}

function allVisibleSlots() {
  return filteredGroups().flatMap((group) => visibleSlots(group).map((slot) => ({ group, slot })));
}

function nextUnselectedVisible(groupKey, slotPath) {
  const items = allVisibleSlots();
  const currentIndex = items.findIndex((item) => item.group.group_key === groupKey && item.slot.path === slotPath);
  const ordered = [...items.slice(currentIndex + 1), ...items.slice(0, currentIndex + 1)];
  return ordered.find((item) => !state.selections[item.slot.path]) || items[currentIndex] || items[0];
}

function centerActiveGroup() {
  requestAnimationFrame(() => {
    const list = $("groupList");
    const active = list?.querySelector(".group-item.active");
    if (!list || !active) return;
    const listRect = list.getBoundingClientRect();
    const itemRect = active.getBoundingClientRect();
    const top = list.scrollTop + itemRect.top - listRect.top - (list.clientHeight - itemRect.height) / 2;
    list.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
  });
}

function updateFilterCount() {
  let count = 0;
  if ($("categoryFilter").value) count += 1;
  if ($("typeFilter").value !== "conflicts") count += 1;
  if ($("compatibilityFilter").value) count += 1;
  if ($("onlyUnselected").checked) count += 1;
  if (!$("hideSameContent").checked) count += 1;
  $("filterCount").textContent = count ? String(count) : "";
}

function refreshVisibleGroup(preserveDetailScroll = false, centerActive = false) {
  updateFilterCount();
  if (state.stats && Object.keys(state.stats).length) renderStats(state.stats);
  const groups = filteredGroups();
  if (!groups.some((group) => group.group_key === state.activeGroup)) {
    selectGroup(groups[0]?.group_key || null);
  } else {
    renderGroupList();
    renderDetail(preserveDetailScroll, centerActive);
  }
}

function renderGroupList() {
  const groups = filteredGroups();
  $("groupList").innerHTML = groups.map((group) => {
    const completionSlots = group.slots.filter((slot) => !isHiddenSameContent(slot));
    const selectedCount = completionSlots.filter((slot) => state.selections[slot.path]).length;
    const complete = selectedCount === completionSlots.length && selectedCount > 0;
    return `<button class="group-item ${group.group_key === state.activeGroup ? "active" : ""} ${selectedCount ? "has-selection" : ""} ${complete ? "complete" : ""}" data-group="${escapeHtml(group.group_key)}">
      <span class="title">${escapeHtml(group.title)}</span>
      <span class="meta">${escapeHtml(group.category)} · ${completionSlots.length} 个资源槽</span>
      <span class="selection-state">${complete ? "✓ 全部已选" : selectedCount ? `已选 ${selectedCount}/${completionSlots.length}` : "未选择"}</span>
    </button>`;
  }).join("") || '<div class="empty-state">没有匹配的分组。</div>';
}

function selectGroup(groupKey) {
  state.detailOverridePath = null;
  state.activeGroup = groupKey;
  state.activeSlotPath = null;
  renderGroupList();
  centerActiveGroup();
  renderDetail(false, true);
}

function jumpToSlot(path) {
  const target = state.groups
    .flatMap((group) => group.slots.map((slot) => ({ group, slot })))
    .find((item) => item.slot.path === path);
  if (!target) {
    toast("关联资源不在当前扫描结果中。", true);
    return;
  }
  state.activeGroup = target.group.group_key;
  state.activeSlotPath = target.slot.path;
  state.detailOverridePath = target.slot.path;
  renderGroupList();
  renderDetail(false, true, target.slot.path);
}

function sourceCard(slot, source) {
  const selected = state.selections[slot.path] === source.id;
  const currentVanilla = slot.conflict_type === "backup_only" && source.is_vanilla;
  const dependencyErrors = source.is_backup ? [] : (source.dependency_issues || []).filter((issue) => !["cross_mod_dependency", "crop_out_of_bounds"].includes(issue.code));
  const dependencyInfos = source.is_backup ? [] : (source.dependency_issues || []).filter((issue) => ["cross_mod_dependency", "crop_out_of_bounds"].includes(issue.code));
  const structureDiff = source.structure_diff || {};
  const hasStructureDiff = Boolean(structureDiff.missing_layers?.length || structureDiff.missing_animations?.length);
  const restoreIssueCount = source.is_backup ? (source.dependency_issues || []).length + (hasStructureDiff ? 1 : 0) : 0;
  const previews = (source.previews || []).map((path) =>
    `<img loading="lazy" src="/api/image?path=${encodeURIComponent(path)}" alt="">`
  ).join("");
  const media = source.anm2_path
    ? `<div class="anm2-preview" data-path="${escapeHtml(source.anm2_path)}" data-mode="sheets">
        <div class="preview-mode"><button type="button" data-preview-mode="sheets" class="active">贴图</button><button type="button" data-preview-mode="animation">循环动画</button><button type="button" data-preview-speed>0.5×</button></div>
        <div class="anm2-sheets">${previews || '<span class="hash">无贴图</span>'}</div>
        <div class="anm2-stage hidden"><select data-animation-select aria-label="选择预览动画"></select><canvas width="180" height="180"></canvas><span>动画预览</span></div>
      </div>`
    : `<div class="previews">${previews || '<span class="hash">无预览</span>'}</div>`;
  return `<label class="source-card ${selected ? "selected" : ""} ${source.is_effective ? "effective" : ""} ${currentVanilla ? "current" : ""}" data-source-card="${escapeHtml(source.id)}">
    <div class="source-head">
      <input type="radio" name="slot:${escapeHtml(slot.path)}" value="${escapeHtml(source.id)}" ${selected ? "checked" : ""} ${currentVanilla ? "disabled" : ""}>
      <div>
        <div class="source-title">${escapeHtml(source.label)}${source.is_vanilla ? '<span class="badge vanilla">原版</span>' : ""}${source.is_backup ? '<span class="badge backup">备份可恢复</span>' : ""}${currentVanilla ? '<span class="badge current">当前状态</span>' : ""}${source.is_effective ? '<span class="badge effective">当前生效</span>' : ""}${restoreIssueCount ? '<span class="badge info">恢复前检查</span>' : ""}${dependencyErrors.length ? '<span class="badge error">依赖错误</span>' : ""}${dependencyInfos.some((issue) => issue.code === "cross_mod_dependency") ? '<span class="badge info">混搭提示</span>' : ""}${hasStructureDiff && !source.is_backup ? '<span class="badge info">结构差异</span>' : ""}${source.matches_vanilla ? '<span class="badge vanilla">同原版</span>' : ""}${source.is_copy ? '<span class="badge copy">副本</span>' : ""}${slot.dlc_priority_source === source.id ? '<span class="badge dlc-priority">DLC 优先</span>' : ""}</div>
        <div class="hash">${escapeHtml((source.hash || "").slice(0, 16))}</div>
        <div class="hash">${escapeHtml(source.original_rel || "")}</div>
      </div>
    </div>
    ${media}
  </label>`;
}

function loadPreviewImage(path) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("图片加载失败"));
    img.src = `/api/image?path=${encodeURIComponent(path)}`;
  });
}

async function renderAnm2Preview(element, descOverride = null) {
  const canvas = element.querySelector("canvas");
  const label = element.querySelector("span");
  try {
    const desc = descOverride || await api(`/api/anm2?path=${encodeURIComponent(element.dataset.path)}`);
    const animationSelect = element.querySelector("[data-animation-select]");
    animationSelect.innerHTML = desc.animations.map((item) =>
      `<option value="${escapeHtml(item.name)}">${escapeHtml(item.name)}</option>`
    ).join("");
    const requestedAnimation = element.dataset.animationName || desc.default_animation;
    const animation = desc.animations.find((item) => item.name === requestedAnimation) || desc.animations[0];
    if (!animation) throw new Error("没有可播放动画");
    animationSelect.value = animation.name;
    element.dataset.animationName = animation.name;
    const layerMap = Object.fromEntries(desc.layers.map((layer) => [layer.id, layer]));
    const usedSheets = new Set(animation.tracks.map((track) => layerMap[track.layer_id]?.spritesheet_id).filter((id) => id !== undefined));
    const imageEntries = await Promise.all(desc.spritesheets.map(async (sheet) => {
      if (!sheet.exists) return [sheet.id, null];
      try { return [sheet.id, await loadPreviewImage(sheet.path)]; }
      catch (_) { return [sheet.id, null]; }
    }));
    const images = Object.fromEntries(imageEntries);
    const speed = Number(element.dataset.speed || "0.5");
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const track of animation.tracks) {
      for (const frame of track.frames) {
        const pivotX = frame.pivot_x ?? frame.width / 2;
        const pivotY = frame.pivot_y ?? frame.height / 2;
        minX = Math.min(minX, frame.x - pivotX, frame.x + frame.width - pivotX);
        maxX = Math.max(maxX, frame.x - pivotX, frame.x + frame.width - pivotX);
        minY = Math.min(minY, frame.y - pivotY, frame.y + frame.height - pivotY);
        maxY = Math.max(maxY, frame.y - pivotY, frame.y + frame.height - pivotY);
      }
    }
    if (![minX, maxX, minY, maxY].every(Number.isFinite)) {
      minX = -1; maxX = 1; minY = -1; maxY = 1;
    }
    const scale = Math.min(150 / Math.max(1, maxX - minX), 150 / Math.max(1, maxY - minY));
    const offsetX = 90 - (minX + maxX) / 2 * scale;
    const offsetY = 90 - (minY + maxY) / 2 * scale;
    const ctx = canvas.getContext("2d");
    ctx.imageSmoothingEnabled = false;
    const runId = String(performance.now());
    element.dataset.runId = runId;
    label.textContent = `${animation.name || "动画预览"} · ${animation.tracks.length}层/${usedSheets.size}表 · ${speed}×`;
    element.dataset.loaded = "true";
    const start = performance.now();
    const duration = Math.max(...animation.tracks.map((track) =>
      track.frames.reduce((sum, frame) => sum + frame.delay, 0) / desc.fps * 1000 / speed
    ));
    function interpolateFrame(previous, next, progress) {
      const frame = { ...next };
      for (const key of ["x", "y", "scale_x", "scale_y", "rotation", "shear_x", "shear_y", "alpha", "crop_x", "crop_y", "width", "height", "pivot_x", "pivot_y"]) {
        frame[key] = previous[key] + (next[key] - previous[key]) * progress;
      }
      return frame;
    }
    function frameAt(track, time) {
      let elapsed = 0;
      for (let index = 0; index < track.frames.length; index += 1) {
        const frame = track.frames[index];
        const frameDuration = frame.delay / desc.fps * 1000 / speed;
        if (time < elapsed + frameDuration || index === track.frames.length - 1) {
          if (frame.interpolated && index > 0) {
            return interpolateFrame(track.frames[index - 1], frame, Math.min(1, Math.max(0, (time - elapsed) / frameDuration)));
          }
          return frame;
        }
        elapsed += frameDuration;
      }
      return track.frames[track.frames.length - 1];
    }
    function draw(now) {
      if (!element.isConnected || element.dataset.runId !== runId) return;
      const time = duration > 0 ? (now - start) % duration : 0;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      for (const track of animation.tracks) {
        const layer = layerMap[track.layer_id];
        const image = layer ? images[layer.spritesheet_id] : null;
        const frame = frameAt(track, time);
        if (!image || !frame || !frame.visible || frame.alpha <= 0) continue;
        const pivotX = (frame.pivot_x ?? frame.width / 2) * scale;
        const pivotY = (frame.pivot_y ?? frame.height / 2) * scale;
        ctx.save();
        ctx.translate(offsetX + frame.x * scale, offsetY + frame.y * scale);
        ctx.rotate(frame.rotation * Math.PI / 180);
        ctx.transform(1, Math.tan(frame.shear_y * Math.PI / 180), Math.tan(frame.shear_x * Math.PI / 180), 1, 0, 0);
        ctx.scale(frame.scale_x, frame.scale_y);
        ctx.globalAlpha = Math.max(0, Math.min(1, frame.alpha));
        ctx.drawImage(
          image,
          frame.crop_x, frame.crop_y, frame.width, frame.height,
          -pivotX, -pivotY,
          frame.width * scale, frame.height * scale,
        );
        ctx.restore();
      }
      requestAnimationFrame(draw);
    }
    requestAnimationFrame(draw);
  } catch (error) {
    label.textContent = `无法预览：${error.message}`;
  }
}

function setupAnm2Previews(container) {
  container.querySelectorAll(".anm2-preview").forEach((element) => {
    element.querySelectorAll("[data-preview-mode]").forEach((button) => {
      button.addEventListener("click", (event) => {
        event.preventDefault();
        element.dataset.mode = button.dataset.previewMode;
        element.querySelectorAll("[data-preview-mode]").forEach((item) => item.classList.toggle("active", item === button));
        element.querySelector(".anm2-sheets").classList.toggle("hidden", element.dataset.mode !== "sheets");
        element.querySelector(".anm2-stage").classList.toggle("hidden", element.dataset.mode !== "animation");
        if (element.dataset.mode === "animation" && !element.dataset.loaded) renderAnm2Preview(element);
      });
    });
    const animationSelect = element.querySelector("[data-animation-select]");
    if (animationSelect) {
      animationSelect.addEventListener("change", () => {
        element.dataset.animationName = animationSelect.value;
        delete element.dataset.loaded;
        renderAnm2Preview(element, element._mixedDesc || null);
      });
    }
    const speedButton = element.querySelector("[data-preview-speed]");
    if (speedButton) {
      element.dataset.speed = element.dataset.speed || "0.5";
      speedButton.textContent = `${element.dataset.speed}×`;
      speedButton.addEventListener("click", (event) => {
        event.preventDefault();
        const speeds = ["0.25", "0.5", "1"];
        const next = speeds[(speeds.indexOf(element.dataset.speed) + 1) % speeds.length];
        element.dataset.speed = next;
        speedButton.textContent = `${next}×`;
        if (element.dataset.loaded) {
          delete element.dataset.loaded;
          renderAnm2Preview(element, element._mixedDesc || null);
        }
      });
    }
  });
}

function mixBaseSource(slot) {
  return slot.sources.find((source) => !source.is_vanilla && !source.is_copy && (source.spritesheets || []).length) ||
    slot.sources.find((source) => (source.spritesheets || []).length);
}

function ensureMixRecipe(slot) {
  if (!state.mixes[slot.path]) {
    const base = mixBaseSource(slot);
    state.mixes[slot.path] = {
      base_source_id: base?.id || "",
      sheet_sources: Object.fromEntries((base?.spritesheets || []).map((sheet) => [sheet.id, base.id])),
    };
  }
  return state.mixes[slot.path];
}

function startMixMode(slot) {
  const recipe = ensureMixRecipe(slot);
  state.mixSlotPath = slot.path;
  state.mixActiveSheet = (mixBaseSource(slot)?.spritesheets || [])[0]?.id || null;
  if (!recipe.base_source_id) toast("没有可用作基础的 ANM2 来源。", true);
  renderDetail();
}

function assignMixSource(slot, sourceId) {
  const source = slot.sources.find((item) => item.id === sourceId);
  const sheetId = state.mixActiveSheet;
  if (!source || sheetId === null) return;
  const sheet = (source.spritesheets || []).find((item) => item.id === sheetId && item.exists);
  if (!sheet) {
    toast(`来源“${source.label}”缺少精灵表 ${sheetId}。`, true);
    return;
  }
  const recipe = ensureMixRecipe(slot);
  recipe.sheet_sources[sheetId] = sourceId;
  saveState();
  renderDetail();
}

function finishMixMode(slot) {
  const recipe = ensureMixRecipe(slot);
  const base = slot.sources.find((source) => source.id === recipe.base_source_id);
  if (!base || base.is_vanilla || base.is_copy) {
    toast("必须选择一个 Mod 正式 ANM2 作为基础结构。", true);
    return;
  }
  for (const sheet of base.spritesheets || []) {
    const source = slot.sources.find((item) => item.id === recipe.sheet_sources[sheet.id]);
    if (!source || !(source.spritesheets || []).some((item) => item.id === sheet.id && item.exists)) {
      toast(`精灵表 ${sheet.id} 尚未选择有效来源。`, true);
      return;
    }
  }
  state.selections[slot.path] = "__mix_anm2__";
  state.mixSlotPath = null;
  state.mixActiveSheet = null;
  saveState();
  renderGroupList();
  renderDetail();
  toast("混搭配方已保存，应用或导出时才会合成。");
}

function renderMixPanel(slot) {
  const recipe = ensureMixRecipe(slot);
  const base = slot.sources.find((source) => source.id === recipe.base_source_id) || mixBaseSource(slot);
  const sheets = base?.spritesheets || [];
  const activeSheet = sheets.find((sheet) => sheet.id === state.mixActiveSheet) || sheets[0];
  return `
    <div class="mix-panel">
      <div class="mix-warning">⚠ 实验性 ANM2 混搭：结构来自基础 ANM2，每个精灵表可独立选择来源。配置错误可能导致图层缺失或显示异常。</div>
      <div class="mix-tabs">
        ${sheets.map((sheet) => `<button type="button" data-mix-sheet="${escapeHtml(sheet.id)}" class="${sheet.id === activeSheet?.id ? "active" : ""}">表 ${escapeHtml(sheet.id || "未命名")}</button>`).join("")}
      </div>
      ${activeSheet ? `
        <div class="mix-active-sheet">正在配置精灵表 <b>${escapeHtml(activeSheet.id)}</b> · 点击下方来源预览或按钮进行分配</div>
        <div class="mix-source-grid">
          ${slot.sources.map((source) => {
            const sheet = (source.spritesheets || []).find((item) => item.id === activeSheet.id && item.exists);
            const selected = recipe.sheet_sources[activeSheet.id] === source.id;
            return `<button type="button" class="mix-source-card ${selected ? "selected" : ""}" data-mix-source="${escapeHtml(source.id)}" ${sheet ? "" : "disabled"}>
              ${sheet ? `<img src="/api/image?path=${encodeURIComponent(sheet.path)}" alt="">` : '<span class="hash">缺少此表</span>'}
              <span class="source-title">${escapeHtml(source.label)}</span>
              <span class="meta">${selected ? "✓ 当前来源" : sheet ? "点击分配" : "不可用"}</span>
            </button>`;
          }).join("")}
        </div>
      ` : '<div class="empty-state">基础 ANM2 没有精灵表。</div>'}
      <div class="mix-preview-row">
        <div class="anm2-preview mix-composite" data-mix-preview>
          <select data-animation-select aria-label="选择混搭预览动画"></select>
          <canvas width="180" height="180"></canvas><span>混搭合成预览</span>
        </div>
        <div class="mix-actions">
          <button type="button" data-mix-action="finish" class="primary">保存并关闭混搭</button>
          <button type="button" data-mix-action="cancel">取消</button>
          <button type="button" data-mix-action="clear" class="danger">清除配方</button>
        </div>
      </div>
    </div>
  `;
}

async function setupMixPreview(container, slot) {
  const element = container.querySelector("[data-mix-preview]");
  if (!element || (state.mixSlotPath !== slot.path && state.selections[slot.path] !== "__mix_anm2__")) return;
  const recipe = ensureMixRecipe(slot);
  const base = slot.sources.find((source) => source.id === recipe.base_source_id);
  if (!base?.anm2_path) return;
  try {
    const desc = await api(`/api/anm2?path=${encodeURIComponent(base.anm2_path)}`);
    const sourceIds = [...new Set(Object.values(recipe.sheet_sources))];
    const sourceDescs = Object.fromEntries(await Promise.all(sourceIds.map(async (sourceId) => {
      const source = slot.sources.find((item) => item.id === sourceId);
      if (!source?.anm2_path) return [sourceId, null];
      try { return [sourceId, await api(`/api/anm2?path=${encodeURIComponent(source.anm2_path)}`)]; }
      catch (_) { return [sourceId, null]; }
    })));
    desc.spritesheets = desc.spritesheets.map((sheet) => {
      const sourceId = recipe.sheet_sources[sheet.id] || recipe.base_source_id;
      const replacement = sourceDescs[sourceId]?.spritesheets.find((item) => item.id === sheet.id);
      return replacement ? { ...sheet, path: replacement.path, exists: replacement.exists, logical: replacement.logical } : sheet;
    });
    element.dataset.path = base.anm2_path;
    element._mixedDesc = desc;
    await renderAnm2Preview(element, desc);
  } catch (error) {
    const label = element.querySelector("span");
    if (label) label.textContent = `混搭预览失败：${error.message}`;
  }
}

function renderMixResult(slot) {
  const recipe = state.mixes[slot.path];
  const base = slot.sources.find((source) => source.id === recipe?.base_source_id);
  if (!recipe || !base) return "";
  const sheetResults = (base.spritesheets || []).map((sheet) => {
    const source = slot.sources.find((item) => item.id === recipe.sheet_sources[sheet.id]);
    const image = source?.spritesheets?.find((item) => item.id === sheet.id && item.exists);
    return { sheet, source, image };
  });
  const sheetSummary = sheetResults.map(({ sheet, source }) => `表 ${sheet.id}: ${source?.label || "未选择"}`).join(" · ");
  return `
    <div class="mix-result">
      <div class="mix-result-head"><b>混搭预计结果</b><button type="button" data-mix-action="start">编辑混搭</button></div>
      <div class="mix-result-body">
        <div class="anm2-preview mix-composite" data-mix-preview>
          <select data-animation-select aria-label="选择混搭结果动画"></select>
          <canvas width="180" height="180"></canvas><span>混搭合成预览</span>
        </div>
        <div class="mix-result-meta">
          <div>基础结构：${escapeHtml(base.label)}</div>
          <div>${escapeHtml(sheetSummary)}</div>
          <div class="hash">仅保存配方，应用或导出时才会合成文件</div>
        </div>
      </div>
      <div class="mix-result-sheets">
        ${sheetResults.map(({ sheet, source, image }) => `
          <div class="mix-result-sheet">
            ${image ? `<img src="/api/image?path=${encodeURIComponent(image.path)}" alt="表 ${escapeHtml(sheet.id)}">` : '<span class="hash">无可用图片</span>'}
            <b>表 ${escapeHtml(sheet.id)}</b>
            <span>${escapeHtml(source?.label || "未选择")}</span>
          </div>
        `).join("")}
      </div>
    </div>
  `;
}

function selectedSourceForSlot(slot) {
  const selectedId = state.selections[slot.path];
  if (selectedId === "__mix_anm2__") {
    const recipe = state.mixes[slot.path];
    return slot.sources.find((source) => source.id === recipe?.base_source_id) || null;
  }
  return slot.sources.find((source) => source.id === selectedId) || null;
}

function compatibilityIssueInfo(code) {
  const info = {
    missing_dependency: ["依赖错误", "找不到 ANM2 引用的贴图，可能无法正常显示。", "请选择带有完整贴图的 ANM2 来源，或补回缺失贴图。"],
    invalid_anm2: ["依赖错误", "这个 ANM2 无法解析。", "请更换其他 ANM2 来源。"],
    missing_layer_sheet: ["依赖错误", "ANM2 的图层引用了不存在的精灵表。", "请更换其他 ANM2 来源。"],
    missing_animation_layer: ["依赖错误", "ANM2 的动画引用了不存在的图层。", "请更换其他 ANM2 来源。"],
    cross_mod_dependency: ["依赖混搭", "这张贴图来自其他 Mod，已经和当前 ANM2 混用。", "如果游戏显示正常可以保留；建议优先选择同一来源的配套贴图。"],
    crop_out_of_bounds: ["低风险裁切提示", "动画裁切范围略大于贴图，通常只是边缘裁切。", "一般无需处理；只有实际显示异常时才需要更换来源。"],
    structure_diff: ["结构差异", "这个 ANM2 与原版相比缺少部分图层或动画。", "如果对应内容没有显示，请改选其他 ANM2 来源或原版。"],
  };
  return info[code] || ["兼容性提示", "检测到资源之间可能存在不匹配。", "建议检查关联资源。"];
}

function sourceCompatibilityIssues(source) {
  const issues = [];
  for (const issue of source.dependency_issues || []) {
    const [title, message, advice] = compatibilityIssueInfo(issue.code);
    issues.push({
      code: issue.code,
      severity: ["cross_mod_dependency", "crop_out_of_bounds"].includes(issue.code) ? "info" : "error",
      title,
      message: `${source.label}：${message}`,
      advice,
    });
  }
  const diff = source.structure_diff || {};
  if (diff.missing_layers?.length || diff.missing_animations?.length) {
    const parts = [];
    if (diff.missing_layers?.length) parts.push(`缺少图层 ${diff.missing_layers.join(", ")}`);
    if (diff.missing_animations?.length) parts.push(`缺少动画 ${diff.missing_animations.join(", ")}`);
    const [title, , advice] = compatibilityIssueInfo("structure_diff");
    issues.push({ code: "structure_diff", severity: "info", title, message: `${source.label}：${parts.join("；")}`, advice });
  }
  return issues;
}

function slotCompatibilityIssues(slot, selectedOnly = false) {
  const selected = selectedSourceForSlot(slot);
  if (selectedOnly) return selected ? sourceCompatibilityIssues(selected) : [];
  const sources = slot.sources.filter((source) => !source.is_backup);
  return sources.flatMap((source) => sourceCompatibilityIssues(source));
}

function slotMatchesCompatibilityFilter(slot, filter) {
  if (!filter) return true;
  const selected = selectedSourceForSlot(slot);
  const selectedIssues = selected ? sourceCompatibilityIssues(selected) : [];
  if (filter === "selected_issues") return selectedIssues.some((issue) => issue.severity !== "info");
  const issues = slotCompatibilityIssues(slot, false);
  if (filter === "structure_diff") return issues.some((issue) => issue.code === "structure_diff");
  if (filter === "dependency_error") return issues.some((issue) => issue.severity === "error");
  if (filter === "dependency_warning") return issues.some((issue) => issue.code === "cross_mod_dependency");
  if (filter === "crop_warning") return issues.some((issue) => issue.code === "crop_out_of_bounds");
  return true;
}

function renderSlotPreview(group, slot) {
  const conflictLabels = {
    cross_mod_same_namespace: "同路径冲突",
    cross_mod_dlc_override: "跨 Mod 覆盖冲突",
    intra_mod_dlc_fallback: "同 Mod 回退",
    intra_mod_override: "同 Mod 覆盖",
    redundant_copies: "冗余副本",
    backup_only: "备份回退",
    backup_compare: "备份对比",
  };
  const canMix = slot.path.toLowerCase().endsWith(".anm2") && slot.sources.filter((source) => (source.spritesheets || []).length).length > 1;
  const mixActive = state.mixSlotPath === slot.path;
  const selectedCompatibilityIssues = slotCompatibilityIssues(slot, true).filter((issue) => issue.severity !== "info");
  const candidateCompatibilityIssues = slotCompatibilityIssues(slot, false).filter((issue) => issue.severity !== "info");
  const infoIssueCount = slotCompatibilityIssues(slot, true).filter((issue) => issue.severity === "info").length;
  const cropIssueCount = slotCompatibilityIssues(slot, false).filter((issue) => issue.code === "crop_out_of_bounds").length;
  const relatedPaths = slot.related_paths || [];
  return `
    <div class="slot-head">
      <h3>${escapeHtml(slot.kind)} ${slot.same_content_only ? '<span class="badge same-content">同内容重复</span>' : `<span class="badge ${escapeHtml(slot.conflict_type || "")}">${escapeHtml(conflictLabels[slot.conflict_type] || "覆盖")}</span>`}${slot.has_copies ? '<span class="badge copy">含副本候选</span>' : ""}${state.selections[slot.path] === "__mix_anm2__" ? '<span class="badge mix">已混搭</span>' : ""}</h3>
      <div class="slot-path">${escapeHtml(slot.path)}</div>
    </div>
    ${selectedCompatibilityIssues.length ? `<div class="compatibility-panel">
      <div class="compatibility-head">当前选择需要注意</div>
      ${selectedCompatibilityIssues.slice(0, 6).map((issue) => `<div class="compatibility-item ${issue.severity}">
        <b>${escapeHtml(issue.title)}</b>：${escapeHtml(issue.message)}
        <div class="compatibility-advice">${escapeHtml(issue.advice)}</div>
      </div>`).join("")}
    </div>` : candidateCompatibilityIssues.length ? `<details class="compatibility-candidates">
      <summary>候选来源中有 ${candidateCompatibilityIssues.length} 条需要处理的问题</summary>
      ${candidateCompatibilityIssues.slice(0, 8).map((issue) => `<div class="compatibility-item ${issue.severity}"><b>${escapeHtml(issue.title)}</b>：${escapeHtml(issue.message)}</div>`).join("")}
    </details>` : ""}
    ${infoIssueCount ? `<details class="compatibility-lowrisk"><summary>当前来源有 ${infoIssueCount} 条差异提示</summary>${slotCompatibilityIssues(slot, true).filter((issue) => issue.severity === "info").slice(0, 6).map((issue) => `<div class="hash"><b>${escapeHtml(issue.title)}</b>：${escapeHtml(issue.message)}</div>`).join("")}</details>` : ""}
    ${cropIssueCount ? `<details class="compatibility-lowrisk"><summary>${cropIssueCount} 条低风险裁切提示</summary><div class="hash">通常只是动画边缘略微超出贴图，不影响游戏就无需处理。</div></details>` : ""}
    ${relatedPaths.length ? `<div class="related-resources">
      <div class="compatibility-head">关联资源</div>
      <div class="related-buttons">${relatedPaths.map((path) => `<button type="button" data-jump-slot="${escapeHtml(path)}">${escapeHtml(path)}</button>`).join("")}</div>
    </div>` : ""}
    ${canMix ? `<div class="mix-toggle"><button type="button" data-mix-action="start" class="${mixActive ? "active" : ""}">⚠ ${mixActive ? "混搭模式已开启" : "混搭模式"}</button><span>实验性：按精灵表独立选择来源</span></div>` : ""}
    ${!mixActive && state.selections[slot.path] === "__mix_anm2__" ? renderMixResult(slot) : ""}
    ${mixActive ? renderMixPanel(slot) : `<div class="source-grid">${slot.sources.map((source) => sourceCard(slot, source)).join("")}</div>`}
    <div class="group-note">
      <textarea data-note-group="${escapeHtml(group.group_key)}" placeholder="本组备注…">${escapeHtml(state.notes[group.group_key] || "")}</textarea>
    </div>
  `;
}

function centerActiveSlot(panel) {
  requestAnimationFrame(() => {
    const list = panel.querySelector(".slot-list");
    const active = list?.querySelector(".slot-item.active");
    if (list && active) {
      const listRect = list.getBoundingClientRect();
      const itemRect = active.getBoundingClientRect();
      const top = list.scrollTop + itemRect.top - listRect.top - (list.clientHeight - itemRect.height) / 2;
      list.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
    }
    const preview = panel.querySelector(".slot-preview");
    if (preview) preview.scrollTo({ top: 0, behavior: "smooth" });
  });
}

function renderDetail(preserveScroll = false, centerActive = false, forceSlotPath = null) {
  const group = state.groups.find((g) => g.group_key === state.activeGroup);
  const panel = $("detailPanel");
  const previousListScroll = preserveScroll ? (panel.querySelector(".slot-list")?.scrollTop || 0) : 0;
  const previousPreviewScroll = preserveScroll ? (panel.querySelector(".slot-preview")?.scrollTop || 0) : 0;
  if (!group) {
    panel.innerHTML = '<div class="empty-state">没有冲突分组。</div>';
    return;
  }
  const slots = visibleSlots(group);
  const forcedSlot = forceSlotPath ? group.slots.find((slot) => slot.path === forceSlotPath) : null;
  if (forcedSlot) {
    state.activeSlotPath = forcedSlot.path;
  } else if (!slots.some((slot) => slot.path === state.activeSlotPath)) {
    state.activeSlotPath = slots[0]?.path || null;
  }
  const activeSlot = forcedSlot || slots.find((slot) => slot.path === state.activeSlotPath);
  const navigation = allVisibleSlots();
  const activeIndex = navigation.findIndex((item) => item.group.group_key === group.group_key && item.slot.path === state.activeSlotPath);
  const slotList = slots.map((slot) => {
    const selected = state.selections[slot.path];
    const issueCount = slotCompatibilityIssues(slot, true).filter((issue) => issue.severity !== "info").length;
    return `<button class="slot-item ${slot.path === state.activeSlotPath ? "active" : ""} ${selected ? "selected" : ""}" data-slot="${escapeHtml(slot.path)}">
      <span class="title">${selected ? "✓ " : ""}${escapeHtml(slot.kind)}${issueCount ? ` <span class="badge warning">${issueCount} 项注意</span>` : ""}</span>
      <span class="meta">${escapeHtml(slot.path)}</span>
      <span class="meta">${selected === "__mix_anm2__" ? "已混搭" : selected ? "已选择" : "未选择"} · ${slot.sources.length} 个来源</span>
    </button>`;
  }).join("");
  panel.innerHTML = `
    <div class="group-header">
      <div>
        <h2>${escapeHtml(group.title)}</h2>
        <div class="meta">${escapeHtml(group.category)} · ${escapeHtml(group.group_key)}</div>
      </div>
      <div class="group-actions">
        <div class="slot-nav">
          <button type="button" data-action="prev-slot" ${activeIndex <= 0 ? "disabled" : ""}>← 上一个</button>
          <span>${navigation.length ? activeIndex + 1 : 0}/${navigation.length}</span>
          <button type="button" data-action="next-slot" ${activeIndex < 0 || activeIndex >= navigation.length - 1 ? "disabled" : ""}>下一个 →</button>
        </div>
        <button data-action="all-vanilla">全部原版</button>
        <button data-action="all-first-mod">全部首选 Mod</button>
        <button data-action="clear-group" class="danger">清空本组</button>
      </div>
    </div>
    <div class="detail-split">
      <div class="slot-list">${slotList}</div>
      <div class="slot-preview">${activeSlot ? renderSlotPreview(group, activeSlot) : '<div class="empty-state">没有资源槽。</div>'}</div>
    </div>
  `;
  if (preserveScroll) {
    const list = panel.querySelector(".slot-list");
    const preview = panel.querySelector(".slot-preview");
    if (list) list.scrollTop = previousListScroll;
    if (preview) preview.scrollTop = previousPreviewScroll;
  }
  if (centerActive) centerActiveSlot(panel);
  setupAnm2Previews(panel);
  if (activeSlot && (state.mixSlotPath === activeSlot.path || state.selections[activeSlot.path] === "__mix_anm2__")) setupMixPreview(panel, activeSlot);
}

function setGroupSources(group, mode) {
  for (const slot of group.slots) {
    delete state.mixes[slot.path];
    if (mode === "vanilla") {
      if (slot.conflict_type === "backup_only") {
        delete state.selections[slot.path];
        continue;
      }
      const source = slot.sources.find((s) => s.is_vanilla);
      if (source) state.selections[slot.path] = source.id;
    } else {
      const source = slot.sources.find((s) => !s.is_vanilla);
      if (source) state.selections[slot.path] = source.id;
    }
  }
  saveState();
  refreshVisibleGroup();
}

function clearAllSelections() {
  if (!Object.keys(state.selections).length) {
    toast("当前没有已选资源。");
    return;
  }
  if (!confirm("确定清空所有已选资源和混搭方吗？此操作不会修改 Mod 文件。")) return;
  state.selections = {};
  state.mixes = {};
  saveState();
  refreshVisibleGroup();
  toast("已清空所有选择。");
}

async function exportSelections() {
  const payload = {
    version: 1,
    mods_dir: state.modsDir,
    selections: state.selections,
    notes: state.notes,
    mixes: state.mixes,
  };
  try {
    const result = await api("/api/save_json", { method: "POST", body: JSON.stringify({ payload }) });
    if (!result.cancelled) toast(`选择已导出：${result.path}`);
  } catch (error) {
    toast(`导出失败：${error.message}`, true);
  }
}

async function importSelections(file) {
  try {
    const data = JSON.parse(await file.text());
    state.selections = data.selections || {};
    state.notes = data.notes || {};
    state.mixes = data.mixes || {};
    saveState();
    refreshVisibleGroup();
    toast("选择已导入。");
  } catch (error) {
    toast(`导入失败：${error.message}`, true);
  }
}

async function clearAllRedundancies() {
  const slots = state.groups.flatMap((group) => group.slots).filter((slot) => slot.conflict_type === "redundant_copies");
  if (!slots.length) { toast("没有可清除的冗余副本。"); return; }
  const backupDir = $("backupEnabled").checked ? $("backupDir").value.trim() : "";
  const detail = `将直接删除 ${slots.length} 组纯冗余槽的编号副本，不处理真实冲突。${backupDir ? `\n会先备份整个 Mods 目录到：${backupDir}` : '\n未设置备份，无法自动回退！'}`;
  if (!confirm(`${detail}\n\n继续吗？`)) return;
  const selections = Object.fromEntries(slots.map((slot) => [slot.path, "__remove_copies__"]));
  try {
    const result = await runOperation("/api/apply", {
      selections,
      backup_dir: backupDir,
      sync_base_to_dlc: $("syncBaseToDlc").checked,
      include_vanilla_only: $("includeVanillaOnly").checked,
      include_backup_only: $("includeBackupOnly").checked,
      clear_redundancies: false,
    }, "正在清除冗余副本…");
    renderStats(result.stats);
    await loadConflicts();
    toast(`冗余清除完成：已处理 ${result.manifest.processed} 组，${remainingText(result.stats)}`);
  } catch (error) {
    toast(error.message, true);
  }
}

async function mergeSameContentSources() {
  const targets = [];
  for (const group of state.groups) {
    for (const slot of group.slots) {
      if (!slot.same_content_only) continue;
      const source = slot.sources.find((item) =>
        !item.is_vanilla && !item.is_copy && !item.mods[0].startsWith("备份/")
      );
      if (source) targets.push([slot.path, source.id]);
    }
  }
  if (!targets.length) { toast("没有可自动合并的同内容重复。"); return; }
  const backupDir = $("backupEnabled").checked ? $("backupDir").value.trim() : "";
  const detail = `将保留每组中的一个正式 Mod 来源，删除其他同哈希正式文件，共处理 ${targets.length} 组。编号副本默认保留。${backupDir ? `\n会先备份整个 Mods 目录到：${backupDir}` : '\n未设置备份，无法自动回退！'}`;
  if (!confirm(`${detail}\n\n继续吗？`)) return;
  try {
    const result = await runOperation("/api/apply", {
      selections: Object.fromEntries(targets),
      backup_dir: backupDir,
      sync_base_to_dlc: $("syncBaseToDlc").checked,
      include_vanilla_only: $("includeVanillaOnly").checked,
      include_backup_only: $("includeBackupOnly").checked,
      clear_redundancies: false,
    }, "正在合并同内容重复…");
    renderStats(result.stats);
    await loadConflicts();
    toast(`同内容合并完成：已处理 ${result.manifest.processed} 组，${remainingText(result.stats)}`);
  } catch (error) {
    toast(error.message, true);
  }
}

function selectionSummary(mode = "conflicts", pathSet = null) {
  let slots = state.groups.flatMap((group) => group.slots);
  if (pathSet) slots = slots.filter((slot) => pathSet.has(slot.path));
  const redundantSlots = slots.filter((slot) => slot.conflict_type === "redundant_copies");
  const backupSlots = slots.filter((slot) => ["backup_only", "backup_compare"].includes(slot.conflict_type));
  const conflicts = slots.filter((slot) => !["redundant_copies", "backup_only", "backup_compare"].includes(slot.conflict_type) && !isHiddenSameContent(slot));
  const redundant = redundantSlots.length;
  const target = mode === "redundant" ? redundantSlots : conflicts;
  const selected = target.filter((slot) => state.selections[slot.path]).length;
  return { total: target.length, selected, unresolved: target.length - selected, redundant, backup: backupSlots.length, backupSelected: backupSlots.filter((slot) => state.selections[slot.path]).length };
}

function setOperationBusy(busy, label = "正在准备…") {
  ["scanBtn", "applyModsBtn", "exportModsBtn", "clearRedundanciesBtn", "mergeSameContentBtn", "clearAllSelectionsBtn"].forEach((id) => { $(id).disabled = busy; });
  $("operationProgress").classList.toggle("hidden", !busy);
  if (busy) {
    $("operationLabel").textContent = label;
    $("operationPercent").textContent = "0%";
    $("progressBar").value = 0;
  }
}

function updateOperationProgress(job) {
  $("operationLabel").textContent = job.message || "正在处理…";
  $("operationPercent").textContent = `${job.progress || 0}%`;
  $("progressBar").value = job.progress || 0;
}

async function waitForJob(jobId) {
  while (true) {
    const job = await api(`/api/progress?id=${encodeURIComponent(jobId)}`);
    if (job.status === "done") return job.result;
    if (job.status === "error") throw new Error(job.error || "处理失败");
    updateOperationProgress(job);
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
}

async function runOperation(endpoint, payload, label) {
  setOperationBusy(true, label);
  try {
    const started = await api(endpoint, { method: "POST", body: JSON.stringify(payload) });
    return await waitForJob(started.job_id);
  } finally {
    setOperationBusy(false);
  }
}

function operationScope() {
  const onlyVisible = $("applyVisibleOnly").checked;
  const visiblePaths = new Set(
    filteredGroups(false).flatMap((group) => visibleSlots(group, false).map((slot) => slot.path))
  );
  const selections = Object.fromEntries(
    Object.entries(state.selections).filter(([path]) => !onlyVisible || visiblePaths.has(path))
  );
  const mixes = Object.fromEntries(
    Object.entries(state.mixes).filter(([path]) => selections[path] === "__mix_anm2__")
  );
  return { selections, mixes, visiblePaths, count: Object.keys(selections).length, totalCount: Object.keys(state.selections).length };
}

async function confirmOperation(action, detail) {
  const scope = operationScope();
  if (!scope.count) {
    toast("当前应用范围内没有已选资源。", true);
    return false;
  }
  let audit = { issues: [], summary: { errors: 0, warnings: 0, infos: 0 } };
  try {
    audit = await api("/api/audit", {
      method: "POST",
      body: JSON.stringify({ selections: scope.selections, mixes: scope.mixes }),
    });
  } catch (error) {
    toast(`兼容性预检失败：${error.message}`, true);
    return false;
  }
  if (audit.summary.errors) {
    const messages = audit.issues.filter((issue) => issue.severity === "error").slice(0, 3).map((issue) => issue.message).join("\n");
    toast(`预检发现 ${audit.summary.errors} 个错误，已取消。\n${messages}`, true);
    return false;
  }
  const summary = selectionSummary(
    $("typeFilter").value === "redundant_copies" ? "redundant" : "conflicts",
    $("applyVisibleOnly").checked ? scope.visiblePaths : null
  );
  const backupNote = action === "应用" && $("backupCompareDir").value.trim()
    ? "\n备份对比当前已开启，备份来源会在重扫描时重新计入冲突。"
    : "";
  const clearNote = $("clearRedundanciesOnApply").checked ? "\n应用/导出时会一并清除编号副本。" : "";
  const actionableWarnings = audit.issues.filter((issue) => issue.severity === "warning");
  const infoIssues = audit.issues.filter((issue) => issue.severity === "info");
  const auditNote = actionableWarnings.length
    ? `\n兼容性预检：${actionableWarnings.length} 条需要注意。\n${actionableWarnings.slice(0, 3).map((issue) => `• ${compatibilityIssueInfo(issue.code)[0]}：${issue.message}`).join("\n")}`
    : infoIssues.length
      ? `\n兼容性预检：${infoIssues.length} 条差异提示，不影响操作；游戏显示正常即可保留。`
      : "\n兼容性预检：未发现问题。";
  return confirm(
    `${detail}\n\n本次将处理 ${scope.count} 个已选资源槽（全部已选 ${scope.totalCount}）。\n冲突已选择 ${summary.selected}/${summary.total} 个。` +
    (summary.unresolved ? `还有 ${summary.unresolved} 个可见冲突未选择，处理后会保留并继续显示为冲突。` : "所有可见冲突均已选择。") +
    (summary.redundant ? `\n另有 ${summary.redundant} 个冗余资源槽，不计入冲突数量。` : "") +
    (summary.backup ? `\n另有 ${summary.backup} 个备份回退项，已选 ${summary.backupSelected} 个。` : "") +
    clearNote +
    auditNote +
    backupNote +
    `\n\n继续${action}吗？`
  );
}

function staleSourceText(manifest) {
  const count = manifest?.stale_sources?.length || 0;
  return count ? `，跳过 ${count} 个失效来源` : "";
}

function remainingText(stats) {
  const redundant = stats?.conflict_types?.redundant_copies || 0;
  const backupOnly = stats?.conflict_types?.backup_only || 0;
  const backupCompare = stats?.conflict_types?.backup_compare || 0;
  const sameContent = stats?.same_content_conflicts || 0;
  const hiddenSameContent = $("hideSameContent").checked ? sameContent : 0;
  const remaining = Math.max(0, (stats?.conflict_paths || 0) - redundant - backupOnly - backupCompare - hiddenSameContent);
  const extra = `${redundant ? `，另有 ${redundant} 个冗余槽` : ""}${backupOnly ? `，另有 ${backupOnly} 个备份回退项` : ""}${backupCompare ? `，另有 ${backupCompare} 个备份对比项` : ""}${hiddenSameContent ? `，另有 ${hiddenSameContent} 个同内容重复未合并` : ""}`;
  return remaining
    ? `仍有 ${remaining} 个可见真实冲突未清理${extra}`
    : `无剩余可见真实冲突${extra}`;
}

function pruneInvalidSelections() {
  const slots = state.groups.flatMap((group) => group.slots);
  const slotByPath = new Map(slots.map((slot) => [slot.path, slot]));
  const validIds = new Map(slots.map((slot) => [slot.path, new Set(slot.sources.map((source) => source.id))]));
  let changed = 0;

  for (const [path, sourceId] of Object.entries(state.selections)) {
    const slot = slotByPath.get(path);
    let valid = Boolean(slot) && validIds.get(path).has(sourceId);
    if (slot?.conflict_type === "backup_only" && sourceId === "vanilla") valid = false;
    if (sourceId === "__remove_copies__") valid = Boolean(slot?.has_copies);
    if (sourceId === "__mix_anm2__") {
      const recipe = state.mixes[path];
      const base = recipe && slot?.sources.find((source) => source.id === recipe.base_source_id);
      valid = Boolean(base) && Object.values(recipe?.sheet_sources || {}).every((id) => validIds.get(path).has(id));
      if (!valid) delete state.mixes[path];
    }
    if (!valid) {
      delete state.selections[path];
      changed += 1;
    }
  }

  for (const path of Object.keys(state.mixes)) {
    if (!slotByPath.has(path)) {
      delete state.mixes[path];
      changed += 1;
    }
  }
  if (changed) saveState();
  return changed;
}

async function exportMods() {
  const outputDir = prompt("输入导出目录（必须不存在）：", "");
  if (!outputDir) return;
  const staleCount = pruneInvalidSelections();
  if (staleCount) toast(`已清理 ${staleCount} 个失效选择。`);
  if (!(await confirmOperation("导出", `导出目录：${outputDir}`))) return;
  const scope = operationScope();
  try {
    const result = await runOperation("/api/export", {
      output_dir: outputDir,
      selections: scope.selections,
      mixes: scope.mixes,
      sync_base_to_dlc: $("syncBaseToDlc").checked,
      clear_redundancies: $("clearRedundanciesOnApply").checked,
      include_vanilla_only: $("includeVanillaOnly").checked,
      include_backup_only: $("includeBackupOnly").checked,
    }, "正在导出整理后的 Mod 文件夹…");
    toast(`导出完成：${result.output_dir}；${remainingText(result.stats)}${staleSourceText(result.manifest)}`);
  } catch (error) {
    toast(error.message, true);
  }
}

async function applyMods() {
  const backupDir = $("backupEnabled").checked ? $("backupDir").value.trim() : "";
  const staleCount = pruneInvalidSelections();
  if (staleCount) toast(`已清理 ${staleCount} 个失效选择。`);
  const detail = `将直接修改当前 Mod 目录。${backupDir ? `会先把当前整个 Mods 目录原样复制到：${backupDir}` : '未设置备份，无法自动回退！'}`;
  if (!(await confirmOperation("应用", detail))) return;
  const scope = operationScope();
  try {
    const result = await runOperation("/api/apply", {
      selections: scope.selections,
      mixes: scope.mixes,
      backup_dir: backupDir,
      sync_base_to_dlc: $("syncBaseToDlc").checked,
      clear_redundancies: $("clearRedundanciesOnApply").checked,
      include_vanilla_only: $("includeVanillaOnly").checked,
      include_backup_only: $("includeBackupOnly").checked,
    }, "正在应用资源选择…");
    renderStats(result.stats);
    state.selections = {};
    state.mixes = {};
    saveState(false);
    await loadConflicts();
    const backupNote = result.manifest.backup_dir ? `，备份：${result.manifest.backup_dir}` : "";
    toast(`应用完成：已处理 ${result.manifest.processed} 个资源槽，${remainingText(result.stats)}${staleSourceText(result.manifest)}${backupNote}`);
  } catch (error) {
    toast(error.message, true);
  }
}

document.querySelectorAll("[data-browse]").forEach((button) => {
  button.addEventListener("click", () => chooseFolder(button.dataset.browse));
});
$("scanBtn").addEventListener("click", scan);
$("clearAllSelectionsBtn").addEventListener("click", clearAllSelections);
$("backupDir").addEventListener("change", saveRuntimeConfig);
$("backupEnabled").addEventListener("change", saveRuntimeConfig);
UI_OPTION_IDS.filter((id) => id !== "backupEnabled").forEach((id) => {
  $(id).addEventListener("change", saveRuntimeConfig);
});
$("searchBox").addEventListener("input", () => { state.detailOverridePath = null; refreshVisibleGroup(); });
$("categoryFilter").addEventListener("change", () => { state.detailOverridePath = null; refreshVisibleGroup(); });
$("typeFilter").addEventListener("change", () => { state.detailOverridePath = null; refreshVisibleGroup(); });
$("compatibilityFilter").addEventListener("change", () => { state.detailOverridePath = null; refreshVisibleGroup(); });
$("onlyUnselected").addEventListener("change", () => { state.detailOverridePath = null; refreshVisibleGroup(); });
$("hideSameContent").addEventListener("change", () => { state.detailOverridePath = null; refreshVisibleGroup(); });
$("closeImageModal").addEventListener("click", closeImageModal);
$("zoomIn").addEventListener("click", () => zoomModal(1.25));
$("zoomOut").addEventListener("click", () => zoomModal(0.8));
$("zoomFit").addEventListener("click", fitModalImage);
$("zoomActual").addEventListener("click", () => { modalScale = 1; applyModalZoom(); });
$("toggleWhiteBg").addEventListener("click", () => {
  modalWhiteBg = !modalWhiteBg;
  $("modalViewport").classList.toggle("white-bg", modalWhiteBg);
  $("toggleWhiteBg").classList.toggle("active", modalWhiteBg);
});
$("modalViewport").addEventListener("wheel", (event) => {
  if ($("imageModal").classList.contains("hidden")) return;
  event.preventDefault();
  zoomModal(event.deltaY < 0 ? 1.2 : 1 / 1.2);
}, { passive: false });
$("modalImage").addEventListener("dblclick", () => {
  modalScale = Math.abs(modalScale - 1) < 0.01 ? modalFitScale : 1;
  applyModalZoom();
});
$("modalImage").addEventListener("pointerdown", (event) => {
  if (event.button !== 0) return;
  const viewport = $("modalViewport");
  modalDrag = { x: event.clientX, y: event.clientY, left: viewport.scrollLeft, top: viewport.scrollTop };
  event.target.setPointerCapture(event.pointerId);
  event.target.classList.add("dragging");
});
$("modalImage").addEventListener("pointermove", (event) => {
  if (!modalDrag) return;
  const viewport = $("modalViewport");
  viewport.scrollLeft = modalDrag.left - (event.clientX - modalDrag.x);
  viewport.scrollTop = modalDrag.top - (event.clientY - modalDrag.y);
});
$("modalImage").addEventListener("pointerup", (event) => {
  modalDrag = null;
  event.target.classList.remove("dragging");
});
$("modalImage").addEventListener("pointercancel", (event) => {
  modalDrag = null;
  event.target.classList.remove("dragging");
});
window.addEventListener("resize", () => {
  if (!$("imageModal").classList.contains("hidden")) fitModalImage();
});
$("imageModal").addEventListener("click", (event) => {
  if (event.target === $("imageModal")) closeImageModal();
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") closeImageModal();
});
$("detailPanel").addEventListener("click", (event) => {
  if (event.target.matches(".previews img, .anm2-sheets img, .mix-result-sheets img")) {
    event.preventDefault();
    event.stopPropagation();
    openImageModal(event.target.src);
  }
});
loadStatus();
$("groupList").addEventListener("click", (event) => {
  const item = event.target.closest("[data-group]");
  if (item) selectGroup(item.dataset.group);
});
$("detailPanel").addEventListener("click", (event) => {
  const jump = event.target.closest("[data-jump-slot]");
  if (jump) {
    jumpToSlot(jump.dataset.jumpSlot);
    return;
  }
  const item = event.target.closest("[data-slot]");
  if (item) {
    state.detailOverridePath = null;
    state.activeSlotPath = item.dataset.slot;
    renderDetail(false, true);
  }
});
$("detailPanel").addEventListener("click", (event) => {
  const group = state.groups.find((item) => item.group_key === state.activeGroup);
  const slot = group?.slots.find((item) => item.path === state.activeSlotPath);
  if (!slot) return;
  const sourceButton = event.target.closest("[data-mix-source]");
  if (sourceButton) {
    assignMixSource(slot, sourceButton.dataset.mixSource);
    return;
  }
  const sheetButton = event.target.closest("[data-mix-sheet]");
  if (sheetButton) {
    state.mixActiveSheet = sheetButton.dataset.mixSheet;
    renderDetail();
    return;
  }
  const action = event.target.closest("[data-mix-action]")?.dataset.mixAction;
  if (action === "start") startMixMode(slot);
  if (action === "finish") finishMixMode(slot);
  if (action === "cancel") {
    state.mixSlotPath = null;
    state.mixActiveSheet = null;
    renderDetail();
  }
  if (action === "clear") {
    delete state.mixes[slot.path];
    if (state.selections[slot.path] === "__mix_anm2__") delete state.selections[slot.path];
    state.mixSlotPath = null;
    state.mixActiveSheet = null;
    saveState();
    renderGroupList();
    renderDetail();
  }
});
$("detailPanel").addEventListener("click", (event) => {
  const input = event.target.closest('input[type="radio"]');
  if (!input || !input.name.startsWith("slot:")) return;
  const path = input.name.slice(5);
  if (state.selections[path] !== input.value) return;
  event.preventDefault();
  delete state.selections[path];
  delete state.mixes[path];
  saveState();
  if (state.detailOverridePath) {
    renderStats(state.stats);
    renderGroupList();
    renderDetail(true, true, state.detailOverridePath);
  } else {
    refreshVisibleGroup(true, true);
  }
});
$("detailPanel").addEventListener("change", (event) => {
  if (event.target.matches('input[type="radio"]')) {
    const group = state.groups.find((g) => g.group_key === state.activeGroup);
    const slot = group?.slots.find((s) => `slot:${s.path}` === event.target.name);
    if (slot) {
      state.selections[slot.path] = event.target.value;
      delete state.mixes[slot.path];
      saveState();
      if ($("autoNextSlot").checked) {
        const next = nextUnselectedVisible(group.group_key, slot.path);
        state.detailOverridePath = null;
        if (next) {
          state.activeGroup = next.group.group_key;
          state.activeSlotPath = next.slot.path;
        }
      }
      if (state.detailOverridePath) {
        renderStats(state.stats);
        renderGroupList();
        renderDetail(true, true, state.detailOverridePath);
      } else {
        refreshVisibleGroup(true, true);
        centerActiveGroup();
      }
    }
  }
});
$("detailPanel").addEventListener("input", (event) => {
  if (event.target.matches("[data-note-group]")) {
    state.notes[event.target.dataset.noteGroup] = event.target.value;
    saveState();
  }
});
$("detailPanel").addEventListener("click", (event) => {
  const button = event.target.closest("[data-action]");
  if (!button) return;
  const group = state.groups.find((g) => g.group_key === state.activeGroup);
  if (!group) return;
  if (button.dataset.action === "prev-slot" || button.dataset.action === "next-slot") {
    const navigation = allVisibleSlots();
    const currentIndex = navigation.findIndex((item) => item.group.group_key === state.activeGroup && item.slot.path === state.activeSlotPath);
    const nextIndex = button.dataset.action === "prev-slot" ? currentIndex - 1 : currentIndex + 1;
    if (navigation[nextIndex]) {
      state.detailOverridePath = null;
      state.activeGroup = navigation[nextIndex].group.group_key;
      state.activeSlotPath = navigation[nextIndex].slot.path;
      renderGroupList();
      centerActiveGroup();
      renderDetail(false, true);
    }
    return;
  }
  if (button.dataset.action === "all-vanilla") setGroupSources(group, "vanilla");
  if (button.dataset.action === "all-first-mod") setGroupSources(group, "mod");
  if (button.dataset.action === "clear-group") {
    group.slots.forEach((slot) => {
      delete state.selections[slot.path];
      delete state.mixes[slot.path];
    });
    delete state.notes[group.group_key];
    saveState();
    refreshVisibleGroup();
  }
});
$("exportJsonBtn").addEventListener("click", exportSelections);
$("clearRedundanciesBtn").addEventListener("click", clearAllRedundancies);
$("mergeSameContentBtn").addEventListener("click", mergeSameContentSources);
$("importJsonBtn").addEventListener("click", () => $("importFile").click());
$("importFile").addEventListener("change", (event) => {
  const file = event.target.files[0];
  if (file) importSelections(file);
  event.target.value = "";
});
$("exportModsBtn").addEventListener("click", exportMods);
$("applyModsBtn").addEventListener("click", applyMods);
