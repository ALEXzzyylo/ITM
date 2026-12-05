const $ = (id) => document.getElementById(id);
const state = {
  groups: [],
  stats: {},
  activeGroup: null,
  selections: {},
  notes: {},
  mixes: {},
  anm2Edits: {},
  textureEdits: {},
  anm2EditSlotPath: null,
  textureEditSlotPath: null,
  mixSlotPath: null,
  mixActiveSheet: null,
  storageKey: "",
  modsDir: "",
  activeSlotPath: null,
  detailOverridePath: null,
  uiOptions: {},
};

let editSession = null;
let textureEditSession = null;
let imageRevision = Date.now();

function imageUrl(path) {
  return `/api/image?path=${encodeURIComponent(path)}&v=${imageRevision}`;
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function badge(className, text, hintKey) {
  const title = hintKey ? ` title="${escapeHtml(t(hintKey))}"` : "";
  return `<span class="badge ${className}"${title}>${text}</span>`;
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
    headers: { "Content-Type": "application/json", "X-ITM-Language": I18N.lang || "en", ...(options.headers || {}) },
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
    JSON.stringify({ selections: state.selections, notes: state.notes, mixes: state.mixes, anm2_edits: state.anm2Edits, texture_edits: state.textureEdits, dirty })
  );
  const payload = JSON.stringify({
    selections: state.selections,
    notes: state.notes,
    mixes: state.mixes,
    anm2_edits: state.anm2Edits,
    texture_edits: state.textureEdits,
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
  "includeBackupCompare",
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
        language: $("languageSelect").value,
        ui_options: state.uiOptions,
      }),
    });
  } catch (_) {}
}

function loadState() {
  state.selections = {};
  state.notes = {};
  state.mixes = {};
  state.anm2Edits = {};
  state.textureEdits = {};
  if (!state.storageKey) return;
  try {
    const saved = JSON.parse(localStorage.getItem(state.storageKey) || "{}");
    state.notes = saved.notes || {};
    state.selections = saved.dirty ? (saved.selections || {}) : {};
    state.mixes = saved.dirty ? (saved.mixes || {}) : {};
    state.anm2Edits = saved.dirty ? (saved.anm2_edits || {}) : {};
    state.textureEdits = saved.dirty ? (saved.texture_edits || {}) : {};
  } catch (_) {}
}

async function loadStatus(statusArg = null) {
  try {
    const status = statusArg || await api("/api/status");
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
        state.anm2Edits = status.anm2_edits || {};
        state.textureEdits = status.texture_edits || {};
      }
      $("status").textContent = t("status.ready");
      if (status.cache_time) toast(t("toast.cacheLoaded"), false, true);
      await loadConflicts();
    } else {
      $("status").textContent = t("status.notScanned");
      $("scanBtn").disabled = false;
      $("statsBar").classList.add("hidden");
      $("detailPanel").innerHTML = `<div class="empty-state">${escapeHtml(t("empty.scanFirst"))}</div>`;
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
      body: JSON.stringify({ title: inputId === "backupDir" ? t("backend.dialog.chooseBackupParent") : t("backend.dialog.chooseFolder") }),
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

async function scan(options = {}) {
  const quiet = Boolean(options && options.quiet === true);
  const modsDir = $("modsDir").value.trim();
  const gameDir = inferGameDir(modsDir);
  const vanillaDir = $("vanillaDir").value.trim();
  if (!modsDir) {
    toast(t("toast.needModsDir"), true);
    return;
  }
  $("scanBtn").disabled = true;
  $("scanSpinner").classList.remove("hidden");
  $("scanBtnLabel").textContent = t("status.scanning");
  $("scanBtn").setAttribute("aria-busy", "true");
  $("status").textContent = t("status.scanning");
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
        include_backup_compare: $("includeBackupCompare").checked,
      }),
    });
    imageRevision += 1;
    state.modsDir = result.status?.mods_dir || modsDir;
    state.storageKey = `itm:${result.status?.game_dir || gameDir}:${state.modsDir}`;
    loadState();
    if (result.status?.selection_key === state.storageKey) {
      state.selections = result.status.selections || {};
      state.notes = result.status.notes || {};
      state.mixes = result.status.mixes || {};
      state.anm2Edits = result.status.anm2_edits || {};
      state.textureEdits = result.status.texture_edits || {};
    }
    $("status").textContent = t("status.scanDone");
    renderStats(result.stats);
    await loadConflicts();
    if (!quiet) toast(t("toast.scanDone"));
  } catch (error) {
    $("status").textContent = t("status.scanFailed");
    toast(error.message, true);
  } finally {
    $("scanBtn").disabled = false;
    $("scanSpinner").classList.add("hidden");
    $("scanBtnLabel").textContent = t("setup.scan");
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
  const isRedundant = isRedundantOnly();
  const visibleGroups = state.groups.length
    ? new Set((isRedundant ? allSlots.filter((slot) => slot.conflict_type === "redundant_copies") : visibleConflicts).map((slot) => slot.group_key)).size
    : (stats.conflict_groups || 0);
  $("mergeSameContentBtn").textContent = sameContentCount
    ? t("stats.mergeSameContentCount", { n: sameContentCount })
    : t("stats.mergeSameContent");
  const summary = selectionSummary(isRedundant ? "redundant" : "conflicts");
  const selectedTotal = Object.keys(state.selections).length;
  const selectionLabel = summary.total === 0
    ? t(isRedundant ? "stats.noRedundant" : "stats.noUnresolved")
    : `<b>${summary.selected}/${summary.total}</b> ${t(isRedundant ? "stats.summaryRedundant" : "stats.summaryConflict")}${summary.unresolved ? t("stats.unresolvedSuffix", { n: summary.unresolved }) : t("stats.completeSuffix")}`;
  state.stats = stats || {};
  const detailStats = `
    <span><b>${stats.mod_dirs ?? 0}</b> ${t("stats.mods", { n: stats.mod_dirs ?? 0 })}</span>
    <span><b>${stats.visual_files ?? 0}</b> ${t("stats.visualFiles", { n: stats.visual_files ?? 0 })}</span>
    <span><b>${visibleGroups}</b> ${t("stats.groups", { n: visibleGroups })}</span>
    <span><b>${backupOnlyCount}</b> ${t("stats.backupOnly", { n: backupOnlyCount })}</span>
    <span><b>${backupCompareCount}</b> ${t("stats.backupCompare", { n: backupCompareCount })}</span>
    <span><b>${stats.vanilla_only_paths ?? 0}</b> ${t("stats.vanillaOnly", { n: stats.vanilla_only_paths ?? 0 })}</span>
    <span><b>${stats.source_options ?? 0}</b> ${t("stats.sourceOptions", { n: stats.source_options ?? 0 })}</span>
    <span><b>${stats.case_variant_paths ?? 0}</b> ${t("stats.caseVariants", { n: stats.case_variant_paths ?? 0 })}</span>
    <span><b>${stats.copy_suffix_files ?? 0}</b> ${t("stats.copyFiles", { n: stats.copy_suffix_files ?? 0 })}</span>
    <span><b>${stats.redundant_paths ?? 0}</b> ${t("stats.redundantGroups", { n: stats.redundant_paths ?? 0 })}</span>
    <span><b>${types.cross_mod_same_namespace ?? 0}</b> ${t("stats.samePath", { n: types.cross_mod_same_namespace ?? 0 })}</span>
    <span><b>${types.cross_mod_dlc_override ?? 0}</b> ${t("stats.crossDlc", { n: types.cross_mod_dlc_override ?? 0 })}</span>
    <span><b>${types.intra_mod_dlc_fallback ?? 0}</b> ${t("stats.intraFallback", { n: types.intra_mod_dlc_fallback ?? 0 })}</span>
    <span><b>${hiddenSameContent}</b> ${t("stats.hiddenSameContent", { n: hiddenSameContent })}</span>
    <span><b>${stats.anm2_dependency_errors ?? 0}</b> ${t("stats.anm2DepErrors", { n: stats.anm2_dependency_errors ?? 0 })}</span>
    <span><b>${stats.anm2_dependency_mixes ?? 0}</b> ${t("stats.anm2MixHints", { n: stats.anm2_dependency_mixes ?? 0 })}</span>
    <span><b>${stats.anm2_structure_diffs ?? 0}</b> ${t("stats.anm2StructureDiffs", { n: stats.anm2_structure_diffs ?? 0 })}</span>
    <span><b>${stats.anm2_crop_hints ?? 0}</b> ${t("stats.anm2CropHints", { n: stats.anm2_crop_hints ?? 0 })}</span>
  `;
  bar.innerHTML = `
    <div class="stats-primary">
      <span class="selection-summary ${summary.unresolved ? "attention" : "complete"}">${selectionLabel}</span>
      <span><b>${selectedTotal}</b> ${t("stats.selected", { n: selectedTotal })}</span>
      <button type="button" class="stats-link" data-real-conflicts title="${escapeHtml(t("stats.realConflictsHint"))}"><b>${realConflicts}</b> ${t("stats.realConflicts", { n: realConflicts })}</button>
      <span><b>${visibleGroups}</b> ${t("stats.groups", { n: visibleGroups })}</span>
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
  $("categoryFilter").innerHTML = `<option value="">${escapeHtml(t("filter.allCategories"))}</option>` +
    categories.map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join("");
  renderGroupList();
  const first = filteredGroups()[0]?.group_key || null;
  selectGroup(state.activeGroup && filteredGroups().some((g) => g.group_key === state.activeGroup) ? state.activeGroup : first);
  if (editSession) closeAnm2Edit();
  if (textureEditSession) closeTextureEdit(false);
}

function isHiddenSameContent(slot) {
  return $("hideSameContent").checked && slot.same_content_only;
}

const REAL_CONFLICT_TYPES = new Set([
  "cross_mod_same_namespace",
  "cross_mod_dlc_override",
  "intra_mod_dlc_fallback",
  "intra_mod_override",
]);
const ALL_CONFLICT_TYPES = [...REAL_CONFLICT_TYPES, "redundant_copies", "backup_only", "backup_compare"];

function selectedTypes() {
  return new Set([...document.querySelectorAll("[data-type-filter]:checked")].map((input) => input.value));
}

function setSelectedTypes(values) {
  const types = new Set(values);
  document.querySelectorAll("[data-type-filter]").forEach((input) => {
    input.checked = types.has(input.value);
  });
}

function isDefaultTypeSelection() {
  const types = selectedTypes();
  return types.size === REAL_CONFLICT_TYPES.size && [...REAL_CONFLICT_TYPES].every((type) => types.has(type));
}

function isRedundantOnly() {
  const types = selectedTypes();
  return types.size === 1 && types.has("redundant_copies");
}

function slotMatchesTypeFilter(slot) {
  const types = selectedTypes();
  return !types.size || types.has(slot.conflict_type);
}

function slotMatchesActiveCompatibility(slot) {
  const filter = $("compatibilityFilter").value;
  return !filter || slotMatchesCompatibilityFilter(slot, filter);
}

function visibleSlots(group, respectSelectionFilters = true) {
  const onlySelected = $("onlySelected").checked;
  return group.slots.filter((slot) => {
    if (isHiddenSameContent(slot) || !slotMatchesTypeFilter(slot) || !slotMatchesActiveCompatibility(slot)) return false;
    if (respectSelectionFilters) {
      const selected = Boolean(state.selections[slot.path]);
      if ($("onlyUnselected").checked && selected) return false;
      if (onlySelected && !selected) return false;
    }
    return true;
  });
}

function filteredGroups(respectOnlyUnselected = true) {
  const query = $("searchBox").value.trim().toLowerCase();
  const category = $("categoryFilter").value;
  return state.groups.filter((group) => {
    const slots = visibleSlots(group, respectOnlyUnselected);
    if (!slots.length) return false;
    if (category && group.category !== category) return false;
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
  if (!isDefaultTypeSelection()) count += 1;
  if ($("compatibilityFilter").value) count += 1;
  if ($("onlyUnselected").checked) count += 1;
  if ($("onlySelected").checked) count += 1;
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
    const completionSlots = visibleSlots(group, false);
    const selectedCount = completionSlots.filter((slot) => state.selections[slot.path]).length;
    const complete = selectedCount === completionSlots.length && selectedCount > 0;
    const hasEdit = group.slots.some((slot) => state.anm2Edits[slot.path]);
    return `<button class="group-item ${group.group_key === state.activeGroup ? "active" : ""} ${selectedCount ? "has-selection" : ""} ${complete ? "complete" : ""}" data-group="${escapeHtml(group.group_key)}">
      <span class="title">${escapeHtml(group.title)}${hasEdit ? ` <span class="badge edit">${t("group.pendingEdit")}</span>` : ""}</span>
      <span class="meta">${escapeHtml(group.category)} · ${escapeHtml(t("group.slotCount", { n: completionSlots.length }))}</span>
      <span class="selection-state">${complete ? t("group.allSelected") : selectedCount ? escapeHtml(t("group.selectedCount", { selected: selectedCount, total: completionSlots.length })) : escapeHtml(t("group.noneSelected"))}</span>
    </button>`;
  }).join("") || `<div class="empty-state">${escapeHtml(t("group.empty"))}</div>`;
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
    toast(t("detail.jumpMissing"), true);
    return;
  }
  state.activeGroup = target.group.group_key;
  state.activeSlotPath = target.slot.path;
  state.detailOverridePath = target.slot.path;
  renderGroupList();
  renderDetail(false, true, target.slot.path);
}

function displaySourceLabel(source) {
  if (source.is_vanilla) return t("source.vanilla");
  let label = source.label || "";
  if (source.is_backup && label.startsWith("备份/")) label = t("source.backupPrefix") + label.slice(3);
  if (source.matches_vanilla) label = label.replace("（与原版相同）", "").trim();
  return label;
}

function sourceMediaMarkup(source) {
  const previews = (source.previews || []).map((path) =>
    `<img loading="lazy" src="${imageUrl(path)}" alt="">`
  ).join("");
  return source.anm2_path
    ? `<div class="anm2-preview" data-path="${escapeHtml(source.anm2_path)}" data-mode="sheets">
        <div class="preview-mode"><button type="button" data-preview-mode="sheets" class="active">${t("source.sheetTab")}</button><button type="button" data-preview-mode="animation">${t("source.animationTab")}</button><button type="button" data-preview-mode="regions">${t("source.regionTab")}</button><button type="button" data-preview-speed>0.5×</button><button type="button" data-preview-step title="${escapeHtml(t("source.stepFramesHint"))}">${t("source.stepFrames")}</button></div>
        <div class="anm2-sheets">${previews || `<span class="hash">${t("source.noTextures")}</span>`}</div>
        <div class="anm2-stage hidden"><select data-animation-select aria-label="${escapeHtml(t("source.chooseAnimation"))}"></select><canvas width="180" height="180"></canvas><span>${t("source.animationPreview")}</span></div>
        <div class="anm2-regions hidden">
          <div class="region-toolbar"><select data-region-animation aria-label="${escapeHtml(t("source.chooseAnimation"))}"></select></div>
          <div class="region-legend"></div>
          <div class="region-sheets"></div>
          <div class="region-note">${t("source.regionHint")}</div>
        </div>
      </div>`
    : `<div class="previews">${previews || `<span class="hash">${t("source.noPreview")}</span>`}</div>`;
}

function sourceCard(slot, source) {
  const selected = state.selections[slot.path] === source.id;
  const currentVanilla = slot.conflict_type === "backup_only" && source.is_vanilla;
  const dependencyErrors = source.is_backup ? [] : (source.dependency_issues || []).filter((issue) => !["cross_mod_dependency", "crop_out_of_bounds"].includes(issue.code));
  const dependencyInfos = source.is_backup ? [] : (source.dependency_issues || []).filter((issue) => ["cross_mod_dependency", "crop_out_of_bounds"].includes(issue.code));
  const structureDiff = source.structure_diff || {};
  const hasStructureDiff = Boolean(structureDiff.missing_layers?.length || structureDiff.missing_animations?.length);
  const restoreIssueCount = source.is_backup ? (source.dependency_issues || []).length + (hasStructureDiff ? 1 : 0) : 0;
  const media = sourceMediaMarkup(source);
  return `<label class="source-card ${selected ? "selected" : ""} ${source.is_effective ? "effective" : ""} ${currentVanilla ? "current" : ""}" data-source-card="${escapeHtml(source.id)}">
    <div class="source-head">
      <input type="radio" name="slot:${escapeHtml(slot.path)}" value="${escapeHtml(source.id)}" ${selected ? "checked" : ""} ${currentVanilla ? "disabled" : ""}>
      <div>
        <div class="source-title">${escapeHtml(displaySourceLabel(source))}${source.is_vanilla ? badge("vanilla", t("source.vanilla"), "source.hint.vanilla") : ""}${source.is_backup ? badge("backup", t("source.backupRecoverable"), "source.hint.backup") : ""}${currentVanilla ? badge("current", t("source.currentState"), "source.hint.current") : ""}${source.is_effective ? badge("effective", t("source.effective"), "source.hint.effective") : ""}${restoreIssueCount ? badge("info", t("source.restoreCheck"), "source.hint.restoreCheck") : ""}${dependencyErrors.length ? badge("error", t("source.dependencyError"), "source.hint.dependencyError") : ""}${dependencyInfos.some((issue) => issue.code === "cross_mod_dependency") ? badge("info", t("source.mixHint"), "source.hint.mix") : ""}${hasStructureDiff && !source.is_backup ? badge("info", t("source.structureDiff"), "source.hint.structure") : ""}${source.matches_vanilla ? badge("vanilla", t("source.sameAsVanilla"), "source.hint.sameVanilla") : ""}${source.is_copy ? badge("copy", t("source.copy"), "source.hint.copy") : ""}${slot.dlc_priority_source === source.id ? badge("dlc-priority", t("source.dlcPriority"), "source.hint.dlcPriority") : ""}${state.anm2Edits[slot.path]?.target_source_id === source.id ? badge("edit", t("source.pendingEdit"), "source.hint.pendingEdit") : ""}${state.textureEdits[slot.path]?.target_source_id === source.id ? badge("edit", t("detail.pendingTextureEdit"), "source.hint.pendingEdit") : ""}</div>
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
    img.onerror = () => reject(new Error(t("preview.imageLoadFailed")));
    img.src = imageUrl(path);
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
    if (!animation) throw new Error(t("preview.noAnimation"));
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
    const stepMode = element.dataset.stepMode !== "0";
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
    label.textContent = t("preview.animationLabelFormat", {
      name: animation.name || t("source.animationPreview"),
      layers: animation.tracks.length,
      sheets: usedSheets.size,
      speed,
    });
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
          if (!stepMode && frame.interpolated && index > 0) {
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
    label.textContent = t("preview.failed", { error: error.message });
  }
}

function regionLayerColor(index) {
  const hue = (index * 67) % 360;
  return { solid: `hsl(${hue} 85% 62%)`, fill: `hsl(${hue} 85% 62% / 0.18)` };
}

function collectRegionData(desc, animationName) {
  const layerMap = Object.fromEntries(desc.layers.map((layer) => [layer.id, layer]));
  const animations = animationName ? desc.animations.filter((animation) => animation.name === animationName) : desc.animations;
  const byLayer = new Map(desc.layers.map((layer) => [layer.id, { layer, rects: new Map(), animations: new Set() }]));
  for (const animation of animations) {
    for (const track of animation.tracks) {
      let info = byLayer.get(track.layer_id);
      if (!info) {
        info = {
          layer: layerMap[track.layer_id] || { id: track.layer_id, name: "", spritesheet_id: "" },
          rects: new Map(),
          animations: new Set(),
        };
        byLayer.set(track.layer_id, info);
      }
      info.animations.add(animation.name);
      for (const frame of track.frames) {
        if (!(frame.width > 0 && frame.height > 0)) continue;
        const key = `${frame.crop_x},${frame.crop_y},${frame.width},${frame.height}`;
        let rect = info.rects.get(key);
        if (!rect) {
          rect = {
            x: frame.crop_x,
            y: frame.crop_y,
            width: frame.width,
            height: frame.height,
            count: 0,
            animations: new Set(),
          };
          info.rects.set(key, rect);
        }
        rect.count += 1;
        rect.animations.add(animation.name);
      }
    }
  }
  return [...byLayer.values()];
}

function renderRegionContent(element) {
  const box = element.querySelector(".anm2-regions");
  const desc = element._regionDesc;
  if (!box || !desc) return;
  const animationName = element.dataset.regionAnimation || "";
  const infos = collectRegionData(desc, animationName);
  const hiddenLayers = element._hiddenRegionLayers || (element._hiddenRegionLayers = new Set());
  const colors = new Map();
  infos.forEach((info, index) => colors.set(info.layer.id, regionLayerColor(index)));
  const legend = infos.map((info) => {
    const id = info.layer.id;
    const color = colors.get(id);
    const layerName = info.layer.name || `#${id}`;
    const sheetText = info.layer.spritesheet_id ? t("source.regionSheetLabel", { id: info.layer.spritesheet_id }) : "";
    const countText = info.rects.size ? t("source.regionAreaCount", { n: info.rects.size }) : t("source.regionNoFrames");
    return `<button type="button" class="region-legend-row ${hiddenLayers.has(id) ? "off" : ""}" data-region-layer="${escapeHtml(id)}" style="--region-color:${color.solid}" title="${escapeHtml(t("source.regionLegendHint"))}">
      <span class="region-swatch"></span>
      <span class="region-name">${escapeHtml(layerName)}</span>
      <span class="region-meta">${escapeHtml(sheetText)}${sheetText ? " · " : ""}${escapeHtml(countText)}</span>
    </button>`;
  }).join("") || `<div class="hash">${escapeHtml(t("source.regionEmpty"))}</div>`;
  const sheets = (desc.spritesheets || []).filter((sheet) => sheet.exists);
  const sheetHtml = sheets.map((sheet) => {
    const rects = [];
    for (const info of infos) {
      if (!info.rects.size || info.layer.spritesheet_id !== sheet.id || !(sheet.width > 0 && sheet.height > 0)) continue;
      const color = colors.get(info.layer.id);
      for (const rect of info.rects.values()) {
        const title = t("source.regionRectLabel", {
          layer: info.layer.name || `#${info.layer.id}`,
          animation: [...rect.animations].join(", "),
          width: rect.width,
          height: rect.height,
          x: rect.x,
          y: rect.y,
        });
        rects.push(`<span class="region-rect ${hiddenLayers.has(info.layer.id) ? "hidden" : ""}" data-region-layer="${escapeHtml(info.layer.id)}" style="left:${(rect.x / sheet.width) * 100}%;top:${(rect.y / sheet.height) * 100}%;width:${(rect.width / sheet.width) * 100}%;height:${(rect.height / sheet.height) * 100}%;--region-color:${color.solid};--region-fill:${color.fill};" title="${escapeHtml(title)}"></span>`);
      }
    }
    return `<div class="annotated-sheet" data-sheet-id="${escapeHtml(sheet.id)}">
      <img src="${imageUrl(sheet.path)}" alt="">
      ${rects.length ? `<div class="sheet-overlay">${rects.join("")}</div>` : ""}
    </div>`;
  }).join("");
  box.querySelector(".region-legend").innerHTML = legend;
  box.querySelector(".region-sheets").innerHTML = sheetHtml || `<div class="hash">${escapeHtml(t("source.regionEmpty"))}</div>`;
  box.querySelectorAll(".region-legend-row[data-region-layer]").forEach((row) => {
    const id = row.dataset.regionLayer;
    const layerRects = () => [...box.querySelectorAll(".region-rect")].filter((rect) => rect.dataset.regionLayer === id);
    row.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (hiddenLayers.has(id)) hiddenLayers.delete(id); else hiddenLayers.add(id);
      row.classList.toggle("off", hiddenLayers.has(id));
      layerRects().forEach((rect) => rect.classList.toggle("hidden", hiddenLayers.has(id)));
    });
    row.addEventListener("mouseenter", () => layerRects().forEach((rect) => rect.classList.add("highlight")));
    row.addEventListener("mouseleave", () => layerRects().forEach((rect) => rect.classList.remove("highlight")));
  });
}

async function renderAnm2Regions(element) {
  const box = element.querySelector(".anm2-regions");
  if (!box || element.dataset.regionsLoading === "1") return;
  element.dataset.regionsLoading = "1";
  const select = box.querySelector("[data-region-animation]");
  try {
    const desc = element._regionDesc || await api(`/api/anm2?path=${encodeURIComponent(element.dataset.path)}`);
    element._regionDesc = desc;
    select.innerHTML = `<option value="">${escapeHtml(t("source.regionAllAnimations"))}</option>` +
      desc.animations.map((animation) => `<option value="${escapeHtml(animation.name)}">${escapeHtml(animation.name)}</option>`).join("");
    select.value = element.dataset.regionAnimation || "";
    if (!select.dataset.bound) {
      select.addEventListener("change", () => {
        element.dataset.regionAnimation = select.value;
        renderRegionContent(element);
      });
      select.dataset.bound = "1";
    }
    renderRegionContent(element);
    element.dataset.regionsLoaded = "1";
  } catch (error) {
    box.querySelector(".region-note").textContent = t("preview.failed", { error: error.message });
  } finally {
    element.dataset.regionsLoading = "0";
  }
}

function editLayerSummary(desc, layerId) {
  const animations = new Set();
  const rects = new Set();
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const animation of desc.animations || []) {
    for (const track of animation.tracks || []) {
      if (track.layer_id !== layerId) continue;
      animations.add(animation.name);
      for (const frame of track.frames || []) {
        if (!(frame.width > 0 && frame.height > 0)) continue;
        rects.add(`${frame.crop_x},${frame.crop_y},${frame.width},${frame.height}`);
        minX = Math.min(minX, frame.crop_x);
        minY = Math.min(minY, frame.crop_y);
        maxX = Math.max(maxX, frame.crop_x + frame.width);
        maxY = Math.max(maxY, frame.crop_y + frame.height);
      }
    }
  }
  return {
    animations: [...animations],
    regions: rects.size,
    box: rects.size ? `${minX},${minY} ${maxX - minX}×${maxY - minY}` : "—",
  };
}

function editCandidateItems(role) {
  const items = [];
  const seen = new Set();
  const groups = role === "target" ? [editSession.targetGroup].filter(Boolean) : state.groups;
  for (const group of groups) {
    for (const slot of group.slots) {
      if (role === "target" && slot.path !== editSession.targetSlot.path) continue;
      const isTexture = [".png", ".jpg", ".jpeg"].some((ext) => slot.path.toLowerCase().endsWith(ext));
      if (role === "texture" ? !isTexture : !slot.path.toLowerCase().endsWith(".anm2")) continue;
      for (const source of slot.sources) {
        if (role === "target" && (source.is_vanilla || source.is_copy || source.is_backup)) continue;
        if (role !== "target" && source.is_copy) continue;
        if (role === "source" && editSession?.target && source.file === editSession.target.source.file) continue;
        const key = `${slot.path}|${source.id}`;
        if (seen.has(key)) continue;
        seen.add(key);
        items.push({ group, slot, source });
      }
    }
  }
  return items;
}

function closeAnm2Edit() {
  const wasActive = Boolean(state.anm2EditSlotPath);
  editSession = null;
  state.anm2EditSlotPath = null;
  $("anm2EditModal").classList.add("hidden");
  $("anm2EditBody").innerHTML = "";
  if (wasActive && state.groups.length) refreshVisibleGroup();
}

function openAnm2EditMode(slotPath) {
  if (!state.groups.length) {
    toast(t("empty.scanFirst"), true);
    return;
  }
  if (state.anm2EditSlotPath === slotPath && editSession) {
    closeAnm2Edit();
    return;
  }
  const group = state.groups.find((entry) => entry.slots.some((slot) => slot.path === slotPath));
  const slot = group?.slots.find((entry) => entry.path === slotPath);
  if (!group || !slot) return;
  state.anm2EditSlotPath = slotPath;
  editSession = {
    step: "target",
    pickerRole: "target",
    targetSlotPath: slotPath,
    targetSlot: slot,
    targetGroup: group,
    target: null,
    mode: "remove",
    kind: "layers",
    source: null,
    selected: new Set(),
    query: "",
    category: "",
    previewItem: null,
    warning: null,
    loading: false,
  };
  $("anm2EditModal").classList.remove("hidden");
  renderAnm2Edit();
}

function renderAnm2Edit() {
  if (!editSession) return;
  const windowEl = $("anm2EditModal").querySelector(".anm2-edit-window");
  if (windowEl) windowEl.classList.toggle("picker", editSession.step === "target" || editSession.step === "source");
  if (editSession.step === "target") renderEditPicker("target");
  else if (editSession.step === "source") renderEditPicker(editSession.pickerRole || "source");
  else if (editSession.step === "actions") renderEditActions();
  else if (editSession.step === "sheets") renderEditSheets();
  else if (editSession.step === "layers") renderEditLayers();
  else if (editSession.step === "animations") renderEditAnimations();
  else if (editSession.step === "warning") renderEditWarning();
}

function renderEditPicker(role) {
  editSession.pickerRole = role;
  const body = $("anm2EditBody");
  const hint = role === "target"
    ? t("anm2edit.targetHint")
    : role === "texture"
      ? t("anm2edit.textureHint", { sheet: editSession.sheetId || "" })
      : t("anm2edit.sourceHint", { target: editSession.target?.source?.original_rel || "" });
  const candidates = editCandidateItems(role);
  if (role === "target" && !editSession.previewItem && candidates.length === 1) {
    editSession.previewItem = candidates[0];
  }
  const categories = [...new Set(candidates.map((item) => item.group.category).filter(Boolean))].sort();
  body.innerHTML = `
    <div class="edit-step-title">${escapeHtml(role === "target" ? t("anm2edit.chooseTarget") : role === "texture" ? t("anm2edit.chooseTexture") : t("anm2edit.chooseSource"))}</div>
    <div class="edit-step-hint">${escapeHtml(hint)}</div>
    <div class="edit-picker">
      <div class="edit-picker-left">
        <div class="edit-filter-row">
          <input id="anm2EditSearch" class="edit-search" placeholder="${escapeHtml(t("anm2edit.searchPlaceholder"))}" value="${escapeHtml(editSession.query || "")}">
          <select id="anm2EditCategory" aria-label="${escapeHtml(t("anm2edit.categoryLabel"))}">
            <option value="">${escapeHtml(t("anm2edit.allCategories"))}</option>
            ${categories.map((category) => `<option value="${escapeHtml(category)}">${escapeHtml(category)}</option>`).join("")}
          </select>
        </div>
        <div id="anm2EditCount" class="edit-count"></div>
        <div id="anm2EditList" class="edit-list"></div>
      </div>
      <div id="anm2EditPreview" class="edit-picker-right"></div>
    </div>
  `;
  const input = $("anm2EditSearch");
  input.focus();
  input.addEventListener("input", () => {
    editSession.query = input.value;
    renderEditList(role);
  });
  const category = $("anm2EditCategory");
  category.value = editSession.category || "";
  category.addEventListener("change", () => {
    editSession.category = category.value;
    renderEditList(role);
  });
  renderEditList(role, candidates);
  renderEditPreview(role);
}

function renderEditList(role, candidates = null) {
  const list = $("anm2EditList");
  const count = $("anm2EditCount");
  if (!list) return;
  const query = (editSession.query || "").trim().toLowerCase();
  const category = editSession.category || "";
  const items = (candidates || editCandidateItems(role)).filter((item) => {
    if (category && item.group.category !== category) return false;
    if (!query) return true;
    return [item.group.title, item.slot.path, item.source.label, item.source.original_rel, item.source.target_rel]
      .some((value) => String(value || "").toLowerCase().includes(query));
  });
  count.textContent = items.length > 300 ? t("anm2edit.resultLimit", { n: items.length }) : t("anm2edit.resultCount", { n: items.length });
  if (!items.length) {
    list.innerHTML = `<div class="hash">${escapeHtml(t("anm2edit.noResults"))}</div>`;
    return;
  }
  list.innerHTML = items.slice(0, 300).map((item) => {
    const active = editSession.previewItem
      && editSession.previewItem.slot.path === item.slot.path
      && editSession.previewItem.source.id === item.source.id;
    return `<button type="button" class="edit-pick-row ${active ? "active" : ""}" data-edit-path="${escapeHtml(item.slot.path)}" data-edit-source="${escapeHtml(item.source.id)}">
      <span class="edit-pick-title">${escapeHtml(item.group.title)} · ${escapeHtml(item.slot.kind || "")}</span>
      <span class="edit-pick-path">${escapeHtml(item.slot.path)}</span>
      <span class="edit-pick-source">${escapeHtml(displaySourceLabel(item.source))} · ${escapeHtml(item.source.original_rel || "")}</span>
    </button>`;
  }).join("");
  list.querySelectorAll(".edit-pick-row").forEach((button) => {
    button.addEventListener("click", () => {
      const item = items.find((entry) => entry.slot.path === button.dataset.editPath && entry.source.id === button.dataset.editSource);
      if (!item) return;
      editSession.previewItem = item;
      list.querySelectorAll(".edit-pick-row").forEach((row) => row.classList.toggle("active", row === button));
      renderEditPreview(role);
    });
  });
}

function renderEditPreview(role) {
  const pane = $("anm2EditPreview");
  if (!pane) return;
  const item = editSession.previewItem;
  if (!item) {
    pane.innerHTML = `<div class="hash">${escapeHtml(t("anm2edit.previewHint"))}</div>`;
    return;
  }
  pane.innerHTML = `
    <div class="edit-preview-card">
      <div class="edit-preview-head">
        <div class="edit-target-name">${escapeHtml(displaySourceLabel(item.source))}</div>
        <div class="hash">${escapeHtml(item.slot.path)}</div>
        <div class="hash">${escapeHtml(item.source.original_rel || item.source.file || "")}</div>
      </div>
      <div class="edit-preview-media">${sourceMediaMarkup(item.source)}</div>
      <div class="edit-actions">
        <button type="button" class="primary" data-edit-pick-confirm="1">${escapeHtml(role === "target" ? t("anm2edit.confirmTarget") : role === "texture" ? t("anm2edit.confirmTexture") : t("anm2edit.confirmSource"))}</button>
      </div>
    </div>
  `;
  setupAnm2Previews(pane);
  pane.querySelector("[data-edit-pick-confirm]").addEventListener("click", () => {
    if (role === "target") selectEditTarget(item);
    else if (role === "texture") selectEditTexture(item);
    else selectEditSource(item);
  });
}

function selectEditTarget(item) {
  editSession.target = item;
  editSession.mode = "remove";
  editSession.source = null;
  editSession.selected = new Set();
  editSession.warning = null;
  editSession.step = "actions";
  renderAnm2Edit();
}

function selectEditSource(item) {
  editSession.source = item;
  editSession.selected = new Set();
  editSession.step = editSession.kind === "animations" ? "animations" : "layers";
  prepareEditLayers();
}

async function ensureEditDescriptions() {
  const targetFile = editSession.target.source.file;
  if (!editSession.target.desc) {
    editSession.target.desc = await api(`/api/anm2?path=${encodeURIComponent(targetFile)}`);
  }
  if (editSession.mode === "add" && editSession.source && !editSession.source.desc) {
    editSession.source.desc = await api(`/api/anm2?path=${encodeURIComponent(editSession.source.source.file)}`);
  }
}

async function prepareEditLayers() {
  editSession.loading = true;
  renderAnm2Edit();
  try {
    await ensureEditDescriptions();
  } catch (error) {
    toast(error.message, true);
    editSession.step = editSession.mode === "add" ? "source" : "actions";
  } finally {
    editSession.loading = false;
    if (editSession) renderAnm2Edit();
  }
}

function renderEditActions() {
  const target = editSession.target;
  const edit = state.anm2Edits[target.slot.path];
  if (!target.desc) {
    $("anm2EditBody").innerHTML = `<div class="hash">${escapeHtml(t("anm2edit.loading"))}</div>`;
    ensureEditDescriptions().then(() => {
      if (editSession) renderAnm2Edit();
    }).catch((error) => toast(error.message, true));
    return;
  }
  const pending = edit ? edit.operations.map((operation) => {
    if (operation.op === "set_sheet") {
      return t("anm2edit.pendingSheet", {
        sheet: operation.sheet_id,
        source: operation.source_label || operation.source_logical || "",
      });
    }
    if (operation.op === "remove") {
      return t("anm2edit.pendingRemove", { names: (operation.layers || []).map((layer) => layer.name || `#${layer.id}`).join(", ") });
    }
    if (operation.op === "add_animation") {
      return t("anm2edit.pendingAddAnimation", {
        names: (operation.animations || []).map((animation) => animation.name).join(", "),
        source: operation.source_label || "",
      });
    }
    if (operation.op === "remove_animation") {
      return t("anm2edit.pendingRemoveAnimation", {
        names: (operation.animations || []).map((animation) => animation.name).join(", "),
      });
    }
    return t("anm2edit.pendingAdd", {
      names: (operation.layers || []).map((layer) => layer.name || `#${layer.id}`).join(", "),
      source: operation.source_label || "",
    });
  }).map((line) => `<div>${escapeHtml(line)}</div>`).join("") : "";
  $("anm2EditBody").innerHTML = `
    <div class="edit-step-title">${escapeHtml(t("anm2edit.targetChosen"))}</div>
    <div class="edit-target-card">
      <div class="edit-target-name">${escapeHtml(displaySourceLabel(target.source))}</div>
      <div class="hash">${escapeHtml(target.slot.path)}</div>
      <div class="hash">${escapeHtml(target.source.original_rel || target.source.file || "")}</div>
    </div>
    <div class="edit-sheet-list">
      <div class="edit-pending-title">${escapeHtml(t("anm2edit.sheetRefTitle"))}</div>
      ${(target.desc.spritesheets || []).map((sheet) => `<div class="edit-sheet-row">
        <b>#${escapeHtml(sheet.id)}</b>
        <span>${escapeHtml(sheet.logical || sheet.path)}</span>
        <span class="hash">${sheet.exists ? `${sheet.width || "?"}×${sheet.height || "?"}` : escapeHtml(t("anm2edit.sheetMissing"))}</span>
      </div>`).join("") || `<div class="hash">${escapeHtml(t("anm2edit.noSheets"))}</div>`}
    </div>
    ${edit ? `<div class="edit-pending"><div class="edit-pending-title">${escapeHtml(t("anm2edit.pending"))}</div>${pending}</div>` : ""}
    <div class="edit-actions">
      <button type="button" data-edit-action="add-layers">${escapeHtml(t("anm2edit.addLayer"))}</button>
      <button type="button" data-edit-action="remove-layers">${escapeHtml(t("anm2edit.removeLayer"))}</button>
      <button type="button" data-edit-action="add-animations">${escapeHtml(t("anm2edit.addAnimation"))}</button>
      <button type="button" data-edit-action="remove-animations">${escapeHtml(t("anm2edit.removeAnimation"))}</button>
      <button type="button" data-edit-action="sheets">${escapeHtml(t("anm2edit.changeSheet"))}</button>
      <button type="button" data-edit-action="change">${escapeHtml(t("anm2edit.changeTarget"))}</button>
      ${edit ? `<button type="button" class="danger" data-edit-action="clear">${escapeHtml(t("anm2edit.clearEdit"))}</button>` : ""}
    </div>
    <div class="edit-step-hint">${escapeHtml(t("anm2edit.pendingHint"))}</div>
  `;
  $("anm2EditBody").querySelectorAll("[data-edit-action]").forEach((button) => {
    button.addEventListener("click", () => {
      const action = button.dataset.editAction;
      if (action === "add-layers" || action === "add-animations") {
        editSession.kind = action === "add-layers" ? "layers" : "animations";
        editSession.mode = "add";
        editSession.source = null;
        editSession.selected = new Set();
        editSession.query = "";
        editSession.category = "";
        editSession.previewItem = null;
        editSession.pickerRole = "source";
        editSession.step = "source";
        renderAnm2Edit();
      } else if (action === "remove-layers" || action === "remove-animations") {
        editSession.kind = action === "remove-layers" ? "layers" : "animations";
        editSession.mode = "remove";
        editSession.source = target;
        editSession.selected = new Set();
        editSession.step = editSession.kind === "animations" ? "animations" : "layers";
        prepareEditLayers();
      } else if (action === "sheets") {
        editSession.step = "sheets";
        editSession.sheetId = null;
        renderAnm2Edit();
      } else if (action === "change") {
        editSession.step = "target";
        editSession.query = "";
        editSession.category = "";
        editSession.previewItem = null;
        renderAnm2Edit();
      } else if (action === "clear") {
        delete state.anm2Edits[target.slot.path];
        saveState();
        refreshVisibleGroup();
        renderAnm2Edit();
      }
    });
  });
}

function renderEditLayers() {
  if (editSession.loading) {
    $("anm2EditBody").innerHTML = `<div class="hash">${escapeHtml(t("anm2edit.loading"))}</div>`;
    return;
  }
  const source = editSession.mode === "add" ? editSession.source : editSession.target;
  const desc = source?.desc;
  if (!desc) {
    $("anm2EditBody").innerHTML = `<div class="hash">${escapeHtml(t("anm2edit.loading"))}</div>`;
    return;
  }
  const targetAnims = new Set((editSession.target.desc?.animations || []).map((animation) => animation.name));
  const layers = desc.layers || [];
  const rows = layers.map((layer, index) => {
    const summary = editLayerSummary(desc, layer.id);
    const skipped = editSession.mode === "add" ? summary.animations.filter((name) => !targetAnims.has(name)) : [];
    const checked = editSession.selected.has(layer.id) ? "checked" : "";
    return `<label class="edit-layer-row">
      <input type="checkbox" data-edit-layer="${escapeHtml(layer.id)}" ${checked}>
      <span class="edit-swatch" style="--swatch:${regionLayerColor(index).solid}"></span>
      <span class="edit-layer-name">${escapeHtml(layer.name || `#${layer.id}`)}</span>
      <span class="edit-layer-meta">${escapeHtml(t("anm2edit.layerMeta", {
        sheet: layer.spritesheet_id || "?",
        regions: summary.regions,
        animations: summary.animations.length,
        box: summary.box,
      }))}</span>
      ${skipped.length ? `<span class="edit-skip">${escapeHtml(t("anm2edit.layerSkip", { names: skipped.join(", ") }))}</span>` : ""}
    </label>`;
  }).join("") || `<div class="hash">${escapeHtml(t("anm2edit.noLayers"))}</div>`;
  const title = editSession.mode === "add"
    ? t("anm2edit.addFrom", { source: displaySourceLabel(source.source) })
    : t("anm2edit.removeFrom", { target: displaySourceLabel(editSession.target.source) });
  $("anm2EditBody").innerHTML = `
    <div class="edit-step-title">${escapeHtml(title)}</div>
    <div class="edit-layer-list">${rows}</div>
    <div class="edit-actions">
      <button type="button" data-edit-back="1">${escapeHtml(t("anm2edit.back"))}</button>
      <button type="button" class="primary" data-edit-confirm="1" ${editSession.selected.size ? "" : "disabled"}>${escapeHtml(editSession.mode === "add" ? t("anm2edit.confirmAddShort") : t("anm2edit.confirmRemoveShort"))}</button>
    </div>
    <div class="edit-step-hint">${escapeHtml(t("anm2edit.layerHint"))}</div>
  `;
  $("anm2EditBody").querySelectorAll("[data-edit-layer]").forEach((input) => {
    input.addEventListener("change", () => {
      if (input.checked) editSession.selected.add(input.dataset.editLayer);
      else editSession.selected.delete(input.dataset.editLayer);
      const confirm = $("anm2EditBody").querySelector("[data-edit-confirm]");
      if (confirm) confirm.disabled = !editSession.selected.size;
    });
  });
  $("anm2EditBody").querySelector("[data-edit-back]").addEventListener("click", () => {
    editSession.step = editSession.mode === "add" ? "source" : "actions";
    renderAnm2Edit();
  });
  $("anm2EditBody").querySelector("[data-edit-confirm]").addEventListener("click", confirmEditLayers);
}

function renderEditAnimations() {
  if (editSession.loading) {
    $("anm2EditBody").innerHTML = `<div class="hash">${escapeHtml(t("anm2edit.loading"))}</div>`;
    return;
  }
  const source = editSession.mode === "add" ? editSession.source : editSession.target;
  const desc = source?.desc;
  if (!desc) {
    $("anm2EditBody").innerHTML = `<div class="hash">${escapeHtml(t("anm2edit.loading"))}</div>`;
    return;
  }
  const targetAnims = new Set((editSession.target.desc?.animations || []).map((animation) => animation.name));
  const animations = desc.animations || [];
  const rows = animations.map((animation) => {
    const exists = editSession.mode === "add" && targetAnims.has(animation.name);
    const checked = editSession.selected.has(animation.name) ? "checked" : "";
    return `<label class="edit-layer-row ${exists ? "disabled" : ""}">
      <input type="checkbox" data-edit-animation="${escapeHtml(animation.name)}" ${checked} ${exists ? "disabled" : ""}>
      <span class="edit-swatch" style="--swatch:#38bdf8"></span>
      <span class="edit-layer-name">${escapeHtml(animation.name)}</span>
      <span class="edit-layer-meta">${escapeHtml(t("anm2edit.animationMeta", {
        frames: animation.frame_num,
        layers: (animation.tracks || []).length,
      }))}</span>
      ${exists ? `<span class="edit-skip">${escapeHtml(t("anm2edit.animationExists"))}</span>` : ""}
    </label>`;
  }).join("") || `<div class="hash">${escapeHtml(t("anm2edit.noAnimations"))}</div>`;
  const title = editSession.mode === "add"
    ? t("anm2edit.addAnimationFrom", { source: displaySourceLabel(source.source) })
    : t("anm2edit.removeAnimationFrom", { target: displaySourceLabel(editSession.target.source) });
  $("anm2EditBody").innerHTML = `
    <div class="edit-step-title">${escapeHtml(title)}</div>
    <div class="edit-layer-list">${rows}</div>
    <div class="edit-actions">
      <button type="button" data-edit-back="1">${escapeHtml(t("anm2edit.back"))}</button>
      <button type="button" class="primary" data-edit-confirm="1" ${editSession.selected.size ? "" : "disabled"}>${escapeHtml(editSession.mode === "add" ? t("anm2edit.confirmAddAnimation") : t("anm2edit.confirmRemoveAnimation"))}</button>
    </div>
    <div class="edit-step-hint">${escapeHtml(t("anm2edit.animationHint"))}</div>
  `;
  $("anm2EditBody").querySelectorAll("[data-edit-animation]").forEach((input) => {
    input.addEventListener("change", () => {
      if (input.checked) editSession.selected.add(input.dataset.editAnimation);
      else editSession.selected.delete(input.dataset.editAnimation);
      const confirm = $("anm2EditBody").querySelector("[data-edit-confirm]");
      if (confirm) confirm.disabled = !editSession.selected.size;
    });
  });
  $("anm2EditBody").querySelector("[data-edit-back]").addEventListener("click", () => {
    editSession.step = editSession.mode === "add" ? "source" : "actions";
    renderAnm2Edit();
  });
  $("anm2EditBody").querySelector("[data-edit-confirm]").addEventListener("click", confirmEditAnimations);
}

function confirmEditAnimations() {
  const source = editSession.mode === "add" ? editSession.source : editSession.target;
  const desc = source?.desc;
  const selected = (desc?.animations || []).filter((animation) => editSession.selected.has(animation.name));
  if (!selected.length) {
    toast(t("anm2edit.needAnimations"), true);
    return;
  }
  const names = selected.map((animation) => animation.name).join(", ");
  if (editSession.mode === "remove") {
    if (!confirm(t("anm2edit.confirmRemoveAnimations", { count: selected.length, names }))) return;
    commitEditOperation({ op: "remove_animation", animations: selected.map((animation) => ({ name: animation.name })) });
    return;
  }
  const targetAnims = new Set((editSession.target.desc?.animations || []).map((animation) => animation.name));
  const missingLayers = new Set();
  const targetLayers = new Set((editSession.target.desc?.layers || []).map((layer) => layer.name));
  const sourceLayers = Object.fromEntries((editSession.source.desc?.layers || []).map((layer) => [layer.id, layer]));
  for (const animation of selected) {
    if (targetAnims.has(animation.name)) continue;
    for (const track of animation.tracks || []) {
      const layer = sourceLayers[track.layer_id];
      if (!layer || !targetLayers.has(layer.name)) missingLayers.add(layer?.name || track.layer_id);
    }
  }
  const operation = {
    op: "add_animation",
    source_file: editSession.source.source.file,
    source_id: editSession.source.source.id,
    source_label: displaySourceLabel(editSession.source.source),
    animations: selected.filter((animation) => !targetAnims.has(animation.name)).map((animation) => ({ name: animation.name })),
    force: false,
  };
  if (!operation.animations.length) {
    toast(t("anm2edit.animationExists"), true);
    return;
  }
  if (missingLayers.size) {
    editSession.warning = { kind: "animation", operation, skipped: [...missingLayers] };
    editSession.step = "warning";
    renderAnm2Edit();
    return;
  }
  if (!confirm(t("anm2edit.confirmAddAnimations", { count: operation.animations.length, names, source: operation.source_label }))) return;
  commitEditOperation(operation);
}

function renderEditSheets() {
  const target = editSession.target;
  const sheets = target.desc?.spritesheets || [];
  const rows = sheets.map((sheet) => `<label class="edit-layer-row">
    <span class="edit-layer-name">#${escapeHtml(sheet.id)}</span>
    <span class="edit-layer-meta">${escapeHtml(sheet.logical || sheet.path)} · ${sheet.exists ? `${sheet.width || "?"}×${sheet.height || "?"}` : escapeHtml(t("anm2edit.sheetMissing"))}</span>
    <button type="button" data-edit-sheet="${escapeHtml(sheet.id)}">${escapeHtml(t("anm2edit.chooseTexture"))}</button>
  </label>`).join("") || `<div class="hash">${escapeHtml(t("anm2edit.noSheets"))}</div>`;
  $("anm2EditBody").innerHTML = `
    <div class="edit-step-title">${escapeHtml(t("anm2edit.sheetRefTitle"))}</div>
    <div class="edit-step-hint">${escapeHtml(t("anm2edit.sheetRefHint"))}</div>
    <div class="edit-layer-list">${rows}</div>
    <div class="edit-actions">
      <button type="button" data-edit-back="1">${escapeHtml(t("anm2edit.back"))}</button>
    </div>
  `;
  $("anm2EditBody").querySelector("[data-edit-back]").addEventListener("click", () => {
    editSession.step = "actions";
    renderAnm2Edit();
  });
  $("anm2EditBody").querySelectorAll("[data-edit-sheet]").forEach((button) => {
    button.addEventListener("click", () => {
      editSession.sheetId = button.dataset.editSheet;
      editSession.pickerRole = "texture";
      editSession.query = "";
      editSession.category = "";
      editSession.previewItem = null;
      editSession.step = "source";
      renderAnm2Edit();
    });
  });
}

function selectEditTexture(item) {
  const operation = {
    op: "set_sheet",
    sheet_id: editSession.sheetId,
    source_file: item.source.file,
    source_logical: item.slot.path,
    source_id: item.source.id,
    source_label: displaySourceLabel(item.source),
  };
  if (!confirm(t("anm2edit.confirmSheet", { sheet: editSession.sheetId, path: item.slot.path }))) return;
  commitEditOperation(operation);
}

function editSelectedLayers() {
  const source = editSession.mode === "add" ? editSession.source : editSession.target;
  const desc = source?.desc;
  return (desc?.layers || []).filter((layer) => editSession.selected.has(layer.id));
}

function confirmEditLayers() {
  const selected = editSelectedLayers();
  if (!selected.length) {
    toast(t("anm2edit.needLayers"), true);
    return;
  }
  const names = selected.map((layer) => layer.name || `#${layer.id}`).join(", ");
  if (editSession.mode === "remove") {
    if (!confirm(t("anm2edit.confirmRemove", { count: selected.length, names }))) return;
    commitEditOperation({
      op: "remove",
      layers: selected.map((layer) => ({ id: layer.id, name: layer.name || "" })),
    });
    return;
  }
  const targetAnims = new Set((editSession.target.desc?.animations || []).map((animation) => animation.name));
  const skipped = new Set();
  for (const layer of selected) {
    for (const animation of editLayerSummary(editSession.source.desc, layer.id).animations) {
      if (!targetAnims.has(animation)) skipped.add(animation);
    }
  }
  const operation = {
    op: "add",
    source_file: editSession.source.source.file,
    source_id: editSession.source.source.id,
    source_label: displaySourceLabel(editSession.source.source),
    layers: selected.map((layer) => ({ id: layer.id, name: layer.name || "" })),
    force: false,
  };
  if (skipped.size) {
    editSession.warning = { operation, skipped: [...skipped] };
    editSession.step = "warning";
    renderAnm2Edit();
    return;
  }
  if (!confirm(t("anm2edit.confirmAdd", { count: selected.length, names, source: operation.source_label }))) return;
  commitEditOperation(operation);
}

function renderEditWarning() {
  const warning = editSession.warning;
  if (!warning) {
    editSession.step = editSession.kind === "animations" ? "animations" : "layers";
    renderAnm2Edit();
    return;
  }
  const isAnimation = warning.kind === "animation";
  const skipped = warning.skipped.join(", ");
  const titleKey = isAnimation ? "anm2edit.animationWarningTitle" : "anm2edit.warningTitle";
  const bodyKey = isAnimation ? "anm2edit.animationWarningBody" : "anm2edit.warningBody";
  const skipKey = isAnimation ? "anm2edit.animationWarningSkip" : "anm2edit.warningSkip";
  $("anm2EditBody").innerHTML = `
    <div class="edit-warning-box">
      <h4>${escapeHtml(t(titleKey))}</h4>
      <p>${escapeHtml(t(bodyKey, { animations: skipped, layers: skipped }))}</p>
      <p>${escapeHtml(t(skipKey, { animations: skipped, layers: skipped }))}</p>
      <div class="edit-actions">
        <button type="button" data-edit-warning="cancel">${escapeHtml(t("anm2edit.cancel"))}</button>
        <button type="button" class="danger" data-edit-warning="force">${escapeHtml(t("anm2edit.forceAdd"))}</button>
      </div>
    </div>
  `;
  $("anm2EditBody").querySelector('[data-edit-warning="cancel"]').addEventListener("click", () => {
    editSession.warning = null;
    editSession.step = isAnimation ? "animations" : "layers";
    renderAnm2Edit();
  });
  $("anm2EditBody").querySelector('[data-edit-warning="force"]').addEventListener("click", () => {
    const operation = { ...warning.operation, force: true };
    if (!confirm(t(isAnimation ? "anm2edit.confirmForceAnimations" : "anm2edit.confirmForce", { animations: skipped, layers: skipped }))) return;
    commitEditOperation(operation);
  });
}

function commitEditOperation(operation) {
  const path = editSession.target.slot.path;
  const edit = state.anm2Edits[path] || { target_source_id: editSession.target.source.id, operations: [] };
  edit.target_source_id = editSession.target.source.id;
  edit.operations.push(operation);
  state.anm2Edits[path] = edit;
  state.selections[path] = editSession.target.source.id;
  delete state.mixes[path];
  saveState();
  refreshVisibleGroup();
  editSession.step = "actions";
  editSession.warning = null;
  editSession.selected = new Set();
  renderAnm2Edit();
  toast(t("anm2edit.saved"));
}

function canTextureEdit(slot) {
  if (!slot || !slot.path.toLowerCase().endsWith(".png")) return false;
  return slot.sources.length > 1 && slot.sources.some((source) => !source.is_vanilla);
}

function textureEditTargetSources(slot) {
  return (slot?.sources || []).filter((source) => !source.is_vanilla);
}

function textureEditTarget(slot) {
  const draft = state.textureEdits[slot.path];
  const targets = textureEditTargetSources(slot);
  return targets.find((source) => source.id === draft?.target_source_id)
    || targets.find((source) => source.id === state.selections[slot.path])
    || targets.find((source) => !source.is_backup && !source.is_copy)
    || targets[0]
    || null;
}

function textureEditSource(slot, target) {
  const draft = state.textureEdits[slot.path];
  const lastOperation = draft?.operations?.[draft.operations.length - 1];
  return slot.sources.find((source) => source.id === lastOperation?.source_id)
    || slot.sources.find((source) => source.id !== target?.id)
    || target
    || null;
}

function textureImageUrl(source) {
  return imageUrl(source?.file || "");
}

function textureRegionStyle(region, width, height) {
  if (!width || !height) return "";
  return `left:${(region.x / width) * 100}%;top:${(region.y / height) * 100}%;width:${(region.width / width) * 100}%;height:${(region.height / height) * 100}%;`;
}

function openTextureEditMode(slotPath) {
  const group = state.groups.find((entry) => entry.slots.some((slot) => slot.path === slotPath));
  const slot = group?.slots.find((entry) => entry.path === slotPath);
  if (!slot || !canTextureEdit(slot)) {
    toast(t("textureedit.needTarget"), true);
    return;
  }
  if (state.textureEditSlotPath === slotPath && textureEditSession) {
    closeTextureEdit();
    return;
  }
  const target = textureEditTarget(slot);
  const source = textureEditSource(slot, target);
  if (!target || !source) {
    toast(t("textureedit.needTarget"), true);
    return;
  }
  state.textureEditSlotPath = slotPath;
  textureEditSession = {
    slotPath,
    targetId: target.id,
    sourceId: source.id,
    mode: "replace",
    invert: false,
    zoom: 0,
    syncScroll: true,
    syncingScroll: false,
    whiteBg: false,
    regions: [],
    drawing: null,
    dragging: null,
    resizing: null,
    editingIndex: null,
    loading: true,
    error: "",
    targetUrl: textureImageUrl(target),
    sourceUrl: textureImageUrl(source),
    targetWidth: 0,
    targetHeight: 0,
    sourceWidth: 0,
    sourceHeight: 0,
  };
  $("textureEditModal").classList.remove("hidden");
  renderTextureEdit();
  loadTextureEditImages();
}

function closeTextureEdit(refresh = true) {
  textureEditSession = null;
  state.textureEditSlotPath = null;
  $("textureEditModal").classList.add("hidden");
  $("textureEditBody").innerHTML = "";
  if (refresh) refreshVisibleGroup();
}

async function loadTextureEditImages() {
  const session = textureEditSession;
  if (!session) return;
  const group = state.groups.find((entry) => entry.slots.some((slot) => slot.path === session.slotPath));
  const slot = group?.slots.find((entry) => entry.path === session.slotPath);
  const target = slot?.sources.find((source) => source.id === session.targetId);
  const source = slot?.sources.find((source) => source.id === session.sourceId);
  if (!target?.file || !source?.file) {
    session.loading = false;
    session.error = t("textureedit.noPreview");
    renderTextureEdit();
    return;
  }
  const savedScroll = captureTextureEditScroll();
  session.targetUrl = textureImageUrl(target);
  session.sourceUrl = textureImageUrl(source);
  session.loading = true;
  session.error = "";
  renderTextureEdit();
  try {
    const [targetImage, sourceImage] = await Promise.all([
      loadPreviewImage(target.file),
      loadPreviewImage(source.file),
    ]);
    if (textureEditSession !== session) return;
    session.targetWidth = targetImage.naturalWidth;
    session.targetHeight = targetImage.naturalHeight;
    session.sourceWidth = sourceImage.naturalWidth;
    session.sourceHeight = sourceImage.naturalHeight;
    session.loading = false;
    renderTextureEdit(savedScroll);
  } catch (error) {
    if (textureEditSession !== session) return;
    session.loading = false;
    session.error = error.message || t("textureedit.noPreview");
    renderTextureEdit(savedScroll);
  }
}

function textureRegionMarkup(region, index, width, height, source = false) {
  const handles = ["nw", "ne", "sw", "se"].map((handle) =>
    `<span class="texture-resize-handle ${handle}" data-texture-handle="${handle}"></span>`
  ).join("");
  return `<span class="texture-region ${source ? "source-region" : ""}" data-texture-region-index="${index}" style="${textureRegionStyle(region, width, height)}"><span class="texture-region-label">${index + 1}</span>${handles}</span>`;
}

function captureTextureEditScroll() {
  const body = $("textureEditBody");
  const items = {};
  body.querySelectorAll("[data-texture-scroll]").forEach((element) => {
    items[element.dataset.textureScroll] = [element.scrollLeft, element.scrollTop];
  });
  return { body: body.scrollTop, items };
}

function renderTextureEdit(scrollState = null) {
  const session = textureEditSession;
  if (!session) return;
  const group = state.groups.find((entry) => entry.slots.some((slot) => slot.path === session.slotPath));
  const slot = group?.slots.find((entry) => entry.path === session.slotPath);
  const target = slot?.sources.find((source) => source.id === session.targetId);
  const source = slot?.sources.find((source) => source.id === session.sourceId);
  const draft = state.textureEdits[session.slotPath];
  const body = $("textureEditBody");
  body.classList.toggle("white-bg", session.whiteBg);
  const previous = scrollState || captureTextureEditScroll();
  const previousBodyScroll = previous.body;
  const previousScroll = previous.items;
  if (!slot || !target || !source) {
    body.innerHTML = `<div class="texture-edit-loading">${escapeHtml(t("textureedit.needTarget"))}</div>`;
    return;
  }
  const targetOptions = textureEditTargetSources(slot).map((item) =>
    `<option value="${escapeHtml(item.id)}" ${item.id === session.targetId ? "selected" : ""}>${escapeHtml(displaySourceLabel(item))}</option>`
  ).join("");
  const sourceOptions = slot.sources.map((item) =>
    `<option value="${escapeHtml(item.id)}" ${item.id === session.sourceId ? "selected" : ""}>${escapeHtml(displaySourceLabel(item))}</option>`
  ).join("");
  const targetRegions = session.regions.map((region, index) =>
    textureRegionMarkup(region, index, session.targetWidth, session.targetHeight)
  ).join("");
  const sourceRegions = session.regions.map((region, index) =>
    textureRegionMarkup(region, index, session.sourceWidth, session.sourceHeight, true)
  ).join("");
  const targetCanvasStyle = session.zoom ? `width:${Math.round(session.targetWidth * session.zoom)}px;height:${Math.round(session.targetHeight * session.zoom)}px;max-width:none;` : "";
  const sourceCanvasStyle = session.zoom ? `width:${Math.round(session.sourceWidth * session.zoom)}px;height:${Math.round(session.sourceHeight * session.zoom)}px;max-width:none;` : "";
  const zoomImageStyle = session.zoom ? "width:100%;height:100%;max-width:none;max-height:none;" : "";
  const regionList = session.regions.length
    ? session.regions.map((region, index) => `<span class="texture-region-chip"><b>${index + 1}</b> ${escapeHtml(t("textureedit.region", { x: region.x, y: region.y, w: region.width, h: region.height }))}<button type="button" data-texture-remove-region="${index}">×</button></span>`).join("")
    : `<span class="hash">${escapeHtml(t("textureedit.empty"))}</span>`;
  const pending = (draft?.operations || []).map((operation, index) => {
    const operationSource = slot.sources.find((item) => item.id === operation.source_id);
    return `<div class="texture-edit-operation">
      <span>${escapeHtml(t("textureedit.pendingOperation", { source: displaySourceLabel(operationSource), n: (operation.regions || []).length }))}${operation.invert ? ` · ${escapeHtml(t("textureedit.inverseShort"))}` : ""}</span>
      <span class="texture-edit-op-actions"><button type="button" data-texture-edit-operation="${index}">${escapeHtml(t("textureedit.editOperation"))}</button><button type="button" data-texture-remove-operation="${index}">${escapeHtml(t("textureedit.removeOperation"))}</button></span>
    </div>`;
  }).join("");
  body.innerHTML = `
    <div class="texture-edit-toolbar">
      <label>${escapeHtml(t("textureedit.target"))}<select data-texture-target>${targetOptions}</select></label>
      <label>${escapeHtml(t("textureedit.source"))}<select data-texture-source>${sourceOptions}</select></label>
      <label>${escapeHtml(t("textureedit.modeLabel"))}<select data-texture-mode>
        <option value="replace" ${session.mode === "replace" ? "selected" : ""}>${escapeHtml(t("textureedit.replace"))}</option>
        <option value="opaque" ${session.mode === "opaque" ? "selected" : ""}>${escapeHtml(t("textureedit.opaque"))}</option>
      </select></label>
      <label class="check"><input type="checkbox" data-texture-invert ${session.invert ? "checked" : ""}> ${escapeHtml(t("textureedit.invert"))}</label>
      <label class="check"><input type="checkbox" data-texture-sync-scroll ${session.syncScroll ? "checked" : ""}> ${escapeHtml(t("textureedit.syncScroll"))}</label>
      <div class="texture-edit-zoom">
        <button type="button" data-texture-zoom="out" title="${escapeHtml(t("modal.zoomOut"))}">−</button>
        <button type="button" data-texture-zoom="in" title="${escapeHtml(t("modal.zoomIn"))}">+</button>
        <button type="button" data-texture-zoom="fit">${escapeHtml(t("modal.fit"))}</button>
        <button type="button" data-texture-zoom="actual">1:1</button>
        <button type="button" data-texture-white-bg class="${session.whiteBg ? "active" : ""}">${escapeHtml(t("modal.whiteBg"))}</button>
      </div>
    </div>
    <div class="texture-edit-hint">${escapeHtml(t("textureedit.drawHint"))}</div>
    ${session.loading ? `<div class="texture-edit-loading">${escapeHtml(t("textureedit.loading"))}</div>` : session.error ? `<div class="texture-edit-error">${escapeHtml(session.error)}</div>` : `
      <div class="texture-edit-grid">
        <div class="texture-edit-panel">
          <div class="texture-edit-panel-title">${escapeHtml(t("textureedit.targetImage"))} · ${escapeHtml(displaySourceLabel(target))}<button type="button" class="texture-edit-view" data-texture-view="target">${escapeHtml(t("textureedit.viewLarge"))}</button></div>
          <div class="texture-edit-scroll" data-texture-scroll="target">
            <div class="texture-edit-image-wrap" style="${targetCanvasStyle}">
              <img class="texture-edit-image" style="${zoomImageStyle}" src="${escapeHtml(session.targetUrl)}" draggable="false" alt="">
              <div class="texture-edit-overlay" data-texture-stage="target">${targetRegions}</div>
            </div>
          </div>
        </div>
        <div class="texture-edit-panel">
          <div class="texture-edit-panel-title">${escapeHtml(t("textureedit.sourceImage"))} · ${escapeHtml(displaySourceLabel(source))}<button type="button" class="texture-edit-view" data-texture-view="source">${escapeHtml(t("textureedit.viewLarge"))}</button></div>
          <div class="texture-edit-scroll" data-texture-scroll="source">
            <div class="texture-edit-image-wrap" style="${sourceCanvasStyle}">
              <img class="texture-edit-image" style="${zoomImageStyle}" src="${escapeHtml(session.sourceUrl)}" draggable="false" alt="">
              <div class="texture-edit-overlay" data-texture-stage="source">${sourceRegions}</div>
            </div>
          </div>
        </div>
      </div>
    `}
    <div class="texture-edit-section">
      <div class="texture-edit-section-title">${escapeHtml(t("textureedit.regions"))}</div>
      <div class="texture-edit-region-list">${regionList}</div>
    </div>
    <div class="texture-edit-section">
      <div class="texture-edit-section-title">${escapeHtml(t("textureedit.pending"))}</div>
      ${pending || `<div class="hash">${escapeHtml(t("textureedit.emptyDraft"))}</div>`}
    </div>
    <div class="texture-edit-actions">
      <button type="button" class="primary" data-texture-save>${escapeHtml(session.editingIndex != null ? t("textureedit.update") : t("textureedit.save"))}</button>
      ${session.editingIndex != null ? `<button type="button" data-texture-cancel-edit>${escapeHtml(t("textureedit.cancelEdit"))}</button>` : ""}
      <button type="button" class="danger" data-texture-clear-draft>${escapeHtml(t("textureedit.clearDraft"))}</button>
    </div>
    <div class="texture-edit-hint">${escapeHtml(t("textureedit.pendingHint"))}</div>
  `;
  body.scrollTop = previousBodyScroll;
  body.querySelectorAll("[data-texture-scroll]").forEach((element) => {
    const saved = previousScroll[element.dataset.textureScroll];
    if (saved) {
      element.scrollLeft = saved[0];
      element.scrollTop = saved[1];
    }
  });
  bindTextureEditControls();
}

function bindTextureEditControls() {
  const session = textureEditSession;
  if (!session) return;
  const body = $("textureEditBody");
  if (!body.dataset.textureEditDelegation) {
    body.dataset.textureEditDelegation = "1";
    body.addEventListener("click", (event) => {
      const editOperationButton = event.target.closest("[data-texture-edit-operation]");
      if (editOperationButton) {
        event.preventDefault();
        beginTextureEditOperation(Number(editOperationButton.dataset.textureEditOperation));
      }
    });
  }
  const targetSelect = body.querySelector("[data-texture-target]");
  if (targetSelect) targetSelect.addEventListener("change", () => {
    session.targetId = targetSelect.value;
    session.regions = [];
    session.drawing = null;
    loadTextureEditImages();
  });
  const sourceSelect = body.querySelector("[data-texture-source]");
  if (sourceSelect) sourceSelect.addEventListener("change", () => {
    session.sourceId = sourceSelect.value;
    session.regions = [];
    session.drawing = null;
    loadTextureEditImages();
  });
  const modeSelect = body.querySelector("[data-texture-mode]");
  if (modeSelect) modeSelect.addEventListener("change", () => { session.mode = modeSelect.value; });
  const invertCheckbox = body.querySelector("[data-texture-invert]");
  if (invertCheckbox) invertCheckbox.addEventListener("change", () => { session.invert = invertCheckbox.checked; });
  body.querySelectorAll("[data-texture-zoom]").forEach((button) => {
    button.addEventListener("click", () => {
      const action = button.dataset.textureZoom;
      if (action === "fit") session.zoom = 0;
      else if (action === "actual") session.zoom = 1;
      else if (action === "in") session.zoom = Math.min(8, session.zoom ? session.zoom * 2 : 1);
      else if (action === "out") session.zoom = Math.max(0.25, session.zoom ? session.zoom / 2 : 0.5);
      renderTextureEdit();
    });
  });
  body.querySelectorAll("[data-texture-view]").forEach((button) => {
    button.addEventListener("click", () => {
      openImageModal(button.dataset.textureView === "target" ? session.targetUrl : session.sourceUrl);
    });
  });
  body.querySelectorAll("[data-texture-remove-region]").forEach((button) => {
    button.addEventListener("click", () => {
      session.regions.splice(Number(button.dataset.textureRemoveRegion), 1);
      renderTextureEdit();
    });
  });
  body.querySelectorAll("[data-texture-remove-operation]").forEach((button) => {
    button.addEventListener("click", () => {
      const edit = state.textureEdits[session.slotPath];
      if (!edit) return;
      const removedIndex = Number(button.dataset.textureRemoveOperation);
      edit.operations.splice(removedIndex, 1);
      if (session.editingIndex === removedIndex) {
        session.editingIndex = null;
        session.regions = [];
      } else if (session.editingIndex != null && removedIndex < session.editingIndex) {
        session.editingIndex -= 1;
      }
      if (!edit.operations.length) delete state.textureEdits[session.slotPath];
      saveState();
      renderTextureEdit();
      refreshVisibleGroup();
    });
  });
  const saveButton = body.querySelector("[data-texture-save]");
  if (saveButton) saveButton.addEventListener("click", saveTextureEditOperation);
  const clearButton = body.querySelector("[data-texture-clear-draft]");
  if (clearButton) clearButton.addEventListener("click", clearTextureEditDraft);
  const cancelEditButton = body.querySelector("[data-texture-cancel-edit]");
  if (cancelEditButton) cancelEditButton.addEventListener("click", () => {
    session.editingIndex = null;
    session.regions = [];
    session.invert = false;
    session.mode = "replace";
    renderTextureEdit();
  });
  const whiteBgButton = body.querySelector("[data-texture-white-bg]");
  if (whiteBgButton) whiteBgButton.addEventListener("click", () => {
    session.whiteBg = !session.whiteBg;
    body.classList.toggle("white-bg", session.whiteBg);
    whiteBgButton.classList.toggle("active", session.whiteBg);
  });
  const syncScrollCheckbox = body.querySelector("[data-texture-sync-scroll]");
  if (syncScrollCheckbox) syncScrollCheckbox.addEventListener("change", () => {
    session.syncScroll = syncScrollCheckbox.checked;
    if (session.syncScroll) {
      const target = body.querySelector('[data-texture-scroll="target"]');
      const source = body.querySelector('[data-texture-scroll="source"]');
      if (target && source) syncTextureScroll(target, source);
    }
  });
  bindTextureEditDrawing();
}

function syncTextureScroll(from, to) {
  const session = textureEditSession;
  if (!session || !session.syncScroll || session.syncingScroll) return;
  session.syncingScroll = true;
  const ratioX = from.scrollWidth ? to.scrollWidth / from.scrollWidth : 1;
  const ratioY = from.scrollHeight ? to.scrollHeight / from.scrollHeight : 1;
  to.scrollLeft = from.scrollLeft * ratioX;
  to.scrollTop = from.scrollTop * ratioY;
  requestAnimationFrame(() => { session.syncingScroll = false; });
}

function bindTextureEditDrawing() {
  const session = textureEditSession;
  if (!session) return;
  const body = $("textureEditBody");
  const updateRegionElements = (index) => {
    const region = session.regions[index];
    if (!region) return;
    body.querySelectorAll(`[data-texture-region-index="${index}"]`).forEach((element) => {
      const isSource = element.classList.contains("source-region");
      element.style.cssText = textureRegionStyle(
        region,
        isSource ? session.sourceWidth : session.targetWidth,
        isSource ? session.sourceHeight : session.targetHeight,
      );
    });
  };
  const bindStage = (overlay, stageWidth, stageHeight) => {
    if (!overlay || !stageWidth || !stageHeight) return;
    const toPoint = (event) => {
      const rect = overlay.getBoundingClientRect();
      return {
        x: Math.max(0, Math.min(stageWidth, Math.round((event.clientX - rect.left) / rect.width * stageWidth))),
        y: Math.max(0, Math.min(stageHeight, Math.round((event.clientY - rect.top) / rect.height * stageHeight))),
      };
    };
    const hitRegion = (point) => {
      for (let index = session.regions.length - 1; index >= 0; index -= 1) {
        const region = session.regions[index];
        if (point.x >= region.x && point.x <= region.x + region.width && point.y >= region.y && point.y <= region.y + region.height) {
          return index;
        }
      }
      return -1;
    };
    const hitHandle = (point) => {
      const rect = overlay.getBoundingClientRect();
      const toleranceX = Math.max(3, Math.round(10 / rect.width * stageWidth));
      const toleranceY = Math.max(3, Math.round(10 / rect.height * stageHeight));
      for (let index = session.regions.length - 1; index >= 0; index -= 1) {
        const region = session.regions[index];
        const corners = [
          ["nw", region.x, region.y],
          ["ne", region.x + region.width, region.y],
          ["sw", region.x, region.y + region.height],
          ["se", region.x + region.width, region.y + region.height],
        ];
        for (const [handle, x, y] of corners) {
          if (Math.abs(point.x - x) <= toleranceX && Math.abs(point.y - y) <= toleranceY) {
            return { index, handle };
          }
        }
      }
      return null;
    };
    const resizeCursor = (handle) => {
      if (!handle) return "crosshair";
      return handle === "nw" || handle === "se" ? "nwse-resize" : "nesw-resize";
    };
    const updatePreview = () => {
      if (!session.drawing?.element) return;
      const { start, current, element } = session.drawing;
      const x = Math.min(start.x, current.x);
      const y = Math.min(start.y, current.y);
      const width = Math.abs(current.x - start.x);
      const height = Math.abs(current.y - start.y);
      element.style.cssText = textureRegionStyle({ x, y, width, height }, stageWidth, stageHeight);
    };
    overlay.addEventListener("pointerdown", (event) => {
      if (event.button !== 0) return;
      event.preventDefault();
      const point = toPoint(event);
      const handle = hitHandle(point);
      if (handle) {
        session.resizing = { ...handle, start: point, original: { ...session.regions[handle.index] } };
        overlay.setPointerCapture(event.pointerId);
        overlay.style.cursor = resizeCursor(handle.handle);
        return;
      }
      const hit = hitRegion(point);
      if (hit >= 0) {
        session.dragging = { index: hit, start: point, original: { ...session.regions[hit] } };
        overlay.setPointerCapture(event.pointerId);
        overlay.style.cursor = "move";
        return;
      }
      const element = document.createElement("span");
      element.className = "texture-region preview";
      overlay.appendChild(element);
      session.drawing = { start: point, current: point, element };
      overlay.setPointerCapture(event.pointerId);
      updatePreview();
    });
    overlay.addEventListener("pointermove", (event) => {
      const point = toPoint(event);
      if (session.resizing) {
        const { index, handle, original } = session.resizing;
        const region = session.regions[index];
        let left = original.x;
        let top = original.y;
        let right = original.x + original.width;
        let bottom = original.y + original.height;
        if (handle.includes("w")) left = Math.max(0, Math.min(right - 1, point.x));
        if (handle.includes("e")) right = Math.min(stageWidth, Math.max(left + 1, point.x));
        if (handle.includes("n")) top = Math.max(0, Math.min(bottom - 1, point.y));
        if (handle.includes("s")) bottom = Math.min(stageHeight, Math.max(top + 1, point.y));
        region.x = left;
        region.y = top;
        region.width = right - left;
        region.height = bottom - top;
        updateRegionElements(index);
        overlay.style.cursor = resizeCursor(handle);
        return;
      }
      if (session.dragging) {
        const region = session.regions[session.dragging.index];
        const maxX = Math.max(0, stageWidth - region.width);
        const maxY = Math.max(0, stageHeight - region.height);
        region.x = Math.max(0, Math.min(maxX, session.dragging.original.x + point.x - session.dragging.start.x));
        region.y = Math.max(0, Math.min(maxY, session.dragging.original.y + point.y - session.dragging.start.y));
        updateRegionElements(session.dragging.index);
        overlay.style.cursor = "move";
        return;
      }
      if (session.drawing) {
        session.drawing.current = point;
        updatePreview();
        return;
      }
      const handle = hitHandle(point);
      overlay.style.cursor = handle ? resizeCursor(handle.handle) : (hitRegion(point) >= 0 ? "move" : "crosshair");
    });
    const finish = (event) => {
      if (session.resizing) {
        session.resizing = null;
        overlay.style.cursor = "crosshair";
        renderTextureEdit();
        return;
      }
      if (session.dragging) {
        session.dragging = null;
        overlay.style.cursor = "crosshair";
        renderTextureEdit();
        return;
      }
      if (!session.drawing) return;
      session.drawing.current = toPoint(event);
      const { start, current, element } = session.drawing;
      element.remove();
      const x = Math.min(start.x, current.x);
      const y = Math.min(start.y, current.y);
      const width = Math.abs(current.x - start.x);
      const height = Math.abs(current.y - start.y);
      session.drawing = null;
      if (width > 0 && height > 0) {
        session.regions.push({ x, y, width, height, mode: session.mode });
      }
      renderTextureEdit();
    };
    overlay.addEventListener("pointerup", finish);
    overlay.addEventListener("pointercancel", () => {
      if (session.drawing?.element) session.drawing.element.remove();
      session.drawing = null;
      session.dragging = null;
      session.resizing = null;
      renderTextureEdit();
    });
  };
  bindStage(body.querySelector('[data-texture-stage="target"]'), session.targetWidth, session.targetHeight);
  bindStage(body.querySelector('[data-texture-stage="source"]'), session.sourceWidth, session.sourceHeight);
  const targetScroll = body.querySelector('[data-texture-scroll="target"]');
  const sourceScroll = body.querySelector('[data-texture-scroll="source"]');
  if (targetScroll && sourceScroll) {
    targetScroll.addEventListener("scroll", () => syncTextureScroll(targetScroll, sourceScroll), { passive: true });
    sourceScroll.addEventListener("scroll", () => syncTextureScroll(sourceScroll, targetScroll), { passive: true });
  }
}

function beginTextureEditOperation(index) {
  const session = textureEditSession;
  if (!session) return;
  const draft = state.textureEdits[session.slotPath];
  const operation = draft?.operations?.[index];
  if (!operation) return;
  session.editingIndex = index;
  session.targetId = draft.target_source_id;
  session.sourceId = operation.source_id;
  session.mode = operation.mode || "replace";
  session.invert = Boolean(operation.invert);
  session.regions = (operation.regions || []).map((region) => ({ ...region }));
  session.dragging = null;
  session.resizing = null;
  session.drawing = null;
  loadTextureEditImages();
  const body = $("textureEditBody");
  if (body) body.scrollTop = 0;
}

function saveTextureEditOperation() {
  const session = textureEditSession;
  if (!session) return;
  if (!session.regions.length) {
    toast(t("textureedit.needRegion"), true);
    return;
  }
  const group = state.groups.find((entry) => entry.slots.some((slot) => slot.path === session.slotPath));
  const slot = group?.slots.find((entry) => entry.path === session.slotPath);
  const target = slot?.sources.find((source) => source.id === session.targetId);
  const source = slot?.sources.find((source) => source.id === session.sourceId);
  if (!slot || !target || !source) return;
  const edit = state.textureEdits[session.slotPath] || { target_source_id: target.id, operations: [] };
  edit.target_source_id = target.id;
  const operation = {
    source_id: source.id,
    mode: session.mode,
    invert: session.invert,
    regions: session.regions.map((region) => ({ ...region, mode: region.mode || session.mode })),
  };
  if (session.editingIndex != null) edit.operations[session.editingIndex] = operation;
  else edit.operations.push(operation);
  state.textureEdits[session.slotPath] = edit;
  state.selections[session.slotPath] = target.id;
  delete state.mixes[session.slotPath];
  session.regions = [];
  session.editingIndex = null;
  saveState();
  renderTextureEdit();
  refreshVisibleGroup();
  toast(t("textureedit.saved"));
}

function clearTextureEditDraft() {
  const session = textureEditSession;
  if (!session) return;
  delete state.textureEdits[session.slotPath];
  session.editingIndex = null;
  session.regions = [];
  saveState();
  renderTextureEdit();
  refreshVisibleGroup();
  toast(t("textureedit.cleared"));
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
        element.querySelector(".anm2-regions").classList.toggle("hidden", element.dataset.mode !== "regions");
        const speed = element.querySelector("[data-preview-speed]");
        if (speed) speed.classList.toggle("hidden", element.dataset.mode !== "animation");
        const step = element.querySelector("[data-preview-step]");
        if (step) step.classList.toggle("hidden", element.dataset.mode !== "animation");
        if (element.dataset.mode === "animation" && !element.dataset.loaded) renderAnm2Preview(element);
        if (element.dataset.mode === "regions" && !element.dataset.regionsLoaded) renderAnm2Regions(element);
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
      speedButton.classList.toggle("hidden", element.dataset.mode !== "animation");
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
    const stepButton = element.querySelector("[data-preview-step]");
    if (stepButton) {
      stepButton.classList.toggle("hidden", element.dataset.mode !== "animation");
      stepButton.classList.toggle("active", element.dataset.stepMode !== "0");
      stepButton.addEventListener("click", (event) => {
        event.preventDefault();
        element.dataset.stepMode = element.dataset.stepMode === "0" ? "1" : "0";
        stepButton.classList.toggle("active", element.dataset.stepMode !== "0");
        if (element.dataset.loaded) {
          delete element.dataset.loaded;
          renderAnm2Preview(element, element._mixedDesc || null);
        }
      });
    }
    const regionsBox = element.querySelector(".anm2-regions");
    if (regionsBox) {
      regionsBox.addEventListener("click", (event) => {
        if (event.target.closest(".region-rect, .annotated-sheet img, .region-legend-row")) {
          event.preventDefault();
          event.stopPropagation();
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
  if (!recipe.base_source_id) toast(t("mix.noBaseSource"), true);
  renderDetail();
}

function assignMixSource(slot, sourceId) {
  const source = slot.sources.find((item) => item.id === sourceId);
  const sheetId = state.mixActiveSheet;
  if (!source || sheetId === null) return;
  const sheet = (source.spritesheets || []).find((item) => item.id === sheetId && item.exists);
  if (!sheet) {
    toast(t("mix.sourceMissingSheet", { label: displaySourceLabel(source), id: sheetId }), true);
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
    toast(t("mix.baseMustBeMod"), true);
    return;
  }
  for (const sheet of base.spritesheets || []) {
    const source = slot.sources.find((item) => item.id === recipe.sheet_sources[sheet.id]);
    if (!source || !(source.spritesheets || []).some((item) => item.id === sheet.id && item.exists)) {
      toast(t("mix.sheetNeedsSource", { id: sheet.id }), true);
      return;
    }
  }
  state.selections[slot.path] = "__mix_anm2__";
  state.mixSlotPath = null;
  state.mixActiveSheet = null;
  saveState();
  renderGroupList();
  renderDetail();
  toast(t("mix.recipeSaved"));
}

function renderMixPanel(slot) {
  const recipe = ensureMixRecipe(slot);
  const base = slot.sources.find((source) => source.id === recipe.base_source_id) || mixBaseSource(slot);
  const sheets = base?.spritesheets || [];
  const activeSheet = sheets.find((sheet) => sheet.id === state.mixActiveSheet) || sheets[0];
  return `
    <div class="mix-panel">
      <div class="mix-warning">${t("mix.experimentalWarning")}</div>
      <div class="mix-tabs">
        ${sheets.map((sheet) => `<button type="button" data-mix-sheet="${escapeHtml(sheet.id)}" class="${sheet.id === activeSheet?.id ? "active" : ""}">${escapeHtml(t("mix.sheetTab", { id: sheet.id || t("mix.unnamedSheet") }))}</button>`).join("")}
      </div>
      ${activeSheet ? `
        <div class="mix-active-sheet">${t("mix.configuring", { id: `<b>${escapeHtml(activeSheet.id)}</b>` })}</div>
        <div class="mix-source-grid">
          ${slot.sources.map((source) => {
            const sheet = (source.spritesheets || []).find((item) => item.id === activeSheet.id && item.exists);
            const selected = recipe.sheet_sources[activeSheet.id] === source.id;
            return `<button type="button" class="mix-source-card ${selected ? "selected" : ""}" data-mix-source="${escapeHtml(source.id)}" ${sheet ? "" : "disabled"}>
              ${sheet ? `<img src="${imageUrl(sheet.path)}" alt="">` : `<span class="hash">${t("mix.missingSheet")}</span>`}
              <span class="source-title">${escapeHtml(displaySourceLabel(source))}</span>
              <span class="meta">${selected ? t("mix.currentSource") : sheet ? t("mix.assign") : t("mix.unavailable")}</span>
            </button>`;
          }).join("")}
        </div>
      ` : `<div class="empty-state">${t("mix.noSheets")}</div>`}
      <div class="mix-preview-row">
        <div class="anm2-preview mix-composite" data-mix-preview>
          <select data-animation-select aria-label="${escapeHtml(t("source.chooseAnimation"))}"></select>
          <canvas width="180" height="180"></canvas><span>${t("mix.compositePreview")}</span>
        </div>
        <div class="mix-actions">
          <button type="button" data-mix-action="finish" class="primary">${t("mix.saveClose")}</button>
          <button type="button" data-mix-action="cancel">${t("mix.cancel")}</button>
          <button type="button" data-mix-action="clear" class="danger">${t("mix.clearRecipe")}</button>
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
    if (label) label.textContent = t("preview.mixFailed", { error: error.message });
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
  const sheetSummary = sheetResults.map(({ sheet, source }) => t("mix.sheetSummaryItem", {
    id: sheet.id,
    source: source ? displaySourceLabel(source) : t("mix.notSelected"),
  })).join(" · ");
  return `
    <div class="mix-result">
      <div class="mix-result-head"><b>${t("mix.resultTitle")}</b><button type="button" data-mix-action="start">${t("mix.edit")}</button></div>
      <div class="mix-result-body">
        <div class="anm2-preview mix-composite" data-mix-preview>
          <select data-animation-select aria-label="${escapeHtml(t("source.chooseAnimation"))}"></select>
          <canvas width="180" height="180"></canvas><span>${t("mix.compositePreview")}</span>
        </div>
        <div class="mix-result-meta">
          <div>${t("mix.baseStructure", { label: escapeHtml(displaySourceLabel(base)) })}</div>
          <div>${escapeHtml(sheetSummary)}</div>
          <div class="hash">${t("mix.recipeOnly")}</div>
        </div>
      </div>
      <div class="mix-result-sheets">
        ${sheetResults.map(({ sheet, source, image }) => `
          <div class="mix-result-sheet">
            ${image ? `<img src="${imageUrl(image.path)}" alt="${escapeHtml(t("mix.sheetTab", { id: sheet.id }))}">` : `<span class="hash">${t("mix.noImage")}</span>`}
            <b>${escapeHtml(t("mix.sheetTab", { id: sheet.id }))}</b>
            <span>${escapeHtml(source ? displaySourceLabel(source) : t("mix.notSelected"))}</span>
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

const COMPAT_ISSUE_CODES = new Set([
  "missing_dependency",
  "invalid_anm2",
  "missing_layer_sheet",
  "missing_animation_layer",
  "cross_mod_dependency",
  "crop_out_of_bounds",
  "structure_diff",
  "dependency_mix",
  "missing_mix_base",
  "missing_mix_sheet",
]);

function compatibilityIssueInfo(code) {
  const key = `compat.issue.${COMPAT_ISSUE_CODES.has(code) ? code : "default"}`;
  return [t(`${key}.title`), t(`${key}.message`), t(`${key}.advice`)];
}

function sourceCompatibilityIssues(source) {
  const issues = [];
  const label = displaySourceLabel(source);
  for (const issue of source.dependency_issues || []) {
    const [title, message, advice] = compatibilityIssueInfo(issue.code);
    issues.push({
      code: issue.code,
      severity: ["cross_mod_dependency", "crop_out_of_bounds"].includes(issue.code) ? "info" : "error",
      title,
      message: t("compat.messagePrefix", { label, message }),
      advice,
    });
  }
  const diff = source.structure_diff || {};
  if (diff.missing_layers?.length || diff.missing_animations?.length) {
    const parts = [];
    if (diff.missing_layers?.length) parts.push(t("compat.missingLayers", { list: diff.missing_layers.join(", ") }));
    if (diff.missing_animations?.length) parts.push(t("compat.missingAnimations", { list: diff.missing_animations.join(", ") }));
    const [title, , advice] = compatibilityIssueInfo("structure_diff");
    issues.push({
      code: "structure_diff",
      severity: "info",
      title,
      message: t("compat.messagePrefix", { label, message: parts.join(t("compat.partsSeparator")) }),
      advice,
    });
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
  const conflictLabel = slot.conflict_type ? t(`conflict.${slot.conflict_type}`) : t("source.overrides");
  const canMix = slot.path.toLowerCase().endsWith(".anm2") && slot.sources.filter((source) => (source.spritesheets || []).length).length > 1;
  const canEditAnm2 = slot.path.toLowerCase().endsWith(".anm2") && slot.sources.some((source) => !source.is_vanilla && !source.is_copy && !source.is_backup);
  const canTexture = canTextureEdit(slot);
  const editActive = state.anm2EditSlotPath === slot.path;
  const textureActive = state.textureEditSlotPath === slot.path;
  const mixActive = state.mixSlotPath === slot.path;
  const selectedCompatibilityIssues = slotCompatibilityIssues(slot, true).filter((issue) => issue.severity !== "info");
  const candidateCompatibilityIssues = slotCompatibilityIssues(slot, false).filter((issue) => issue.severity !== "info");
  const infoIssueCount = slotCompatibilityIssues(slot, true).filter((issue) => issue.severity === "info").length;
  const cropIssueCount = slotCompatibilityIssues(slot, false).filter((issue) => issue.code === "crop_out_of_bounds").length;
  const relatedPaths = slot.related_paths || [];
  const namingVariants = slot.naming_variants || [];
  const namingReferences = slot.naming_references || [];
  return `
    <div class="slot-head">
      <h3>${escapeHtml(slot.kind)} ${slot.same_content_only ? `<span class="badge same-content">${t("source.sameContentDup")}</span>` : `<span class="badge ${escapeHtml(slot.conflict_type || "")}">${escapeHtml(conflictLabel)}</span>`}${slot.has_copies ? `<span class="badge copy">${t("source.hasCopies")}</span>` : ""}${state.selections[slot.path] === "__mix_anm2__" ? `<span class="badge mix">${t("detail.mixed")}</span>` : ""}${state.anm2Edits[slot.path] ? `<span class="badge edit">${t("detail.pendingEdit")}</span>` : ""}${state.textureEdits[slot.path] ? `<span class="badge edit">${t("detail.pendingTextureEdit")}</span>` : ""}${namingVariants.length ? `<span class="badge warning">${t("detail.namingVariantRisk")}</span>` : ""}</h3>
      <div class="slot-path">${escapeHtml(slot.path)}</div>
    </div>
    ${selectedCompatibilityIssues.length ? `<div class="compatibility-panel">
      <div class="compatibility-head">${t("compat.selectedAttention")}</div>
      ${selectedCompatibilityIssues.slice(0, 6).map((issue) => `<div class="compatibility-item ${issue.severity}">
        <b>${escapeHtml(issue.title)}</b>：${escapeHtml(issue.message)}
        <div class="compatibility-advice">${escapeHtml(issue.advice)}</div>
      </div>`).join("")}
    </div>` : candidateCompatibilityIssues.length ? `<details class="compatibility-candidates">
      <summary>${t("compat.candidateIssues", { n: candidateCompatibilityIssues.length })}</summary>
      ${candidateCompatibilityIssues.slice(0, 8).map((issue) => `<div class="compatibility-item ${issue.severity}"><b>${escapeHtml(issue.title)}</b>：${escapeHtml(issue.message)}</div>`).join("")}
    </details>` : ""}
    ${infoIssueCount ? `<details class="compatibility-lowrisk"><summary>${t("compat.infoHints", { n: infoIssueCount })}</summary>${slotCompatibilityIssues(slot, true).filter((issue) => issue.severity === "info").slice(0, 6).map((issue) => `<div class="hash"><b>${escapeHtml(issue.title)}</b>：${escapeHtml(issue.message)}</div>`).join("")}</details>` : ""}
    ${cropIssueCount ? `<details class="compatibility-lowrisk"><summary>${t("compat.cropHints", { n: cropIssueCount })}</summary><div class="hash">${t("compat.cropHintBody")}</div></details>` : ""}
    ${relatedPaths.length ? `<div class="related-resources">
      <div class="compatibility-head">${t("compat.related")}</div>
      <div class="related-buttons">${relatedPaths.map((path) => `<button type="button" data-jump-slot="${escapeHtml(path)}">${escapeHtml(path)}</button>`).join("")}</div>
    </div>` : ""}
    ${namingVariants.length ? `<div class="related-resources naming-variants">
      <div class="compatibility-head">${t("detail.namingVariants")}</div>
      <div class="related-buttons">${namingVariants.map((path) => `<button type="button" data-jump-slot="${escapeHtml(path)}">${escapeHtml(path)}</button>`).join("")}</div>
      <div class="naming-variant-row"><b>${t("detail.anm2References")}</b><div class="hash">${namingReferences.length ? namingReferences.map((ref) => escapeHtml(`${ref.mod} · ${ref.anm2}`)).join("<br>") : escapeHtml(t("detail.noAnm2Reference"))}</div></div>
      <div class="hash">${t("detail.namingVariantsHint")}</div>
    </div>` : ""}
    ${canMix ? `<div class="mix-toggle"><button type="button" data-mix-action="start" class="${mixActive ? "active" : ""}">⚠ ${mixActive ? t("compat.mixModeActive") : t("compat.mixMode")}</button><span>${t("compat.mixModeHint")}</span></div>` : ""}
    ${canEditAnm2 ? `<div class="mix-toggle edit-toggle"><button type="button" data-anm2-edit="start" class="${editActive ? "active" : ""}">⚠ ${editActive ? t("anm2edit.modeActive") : t("anm2edit.mode")}</button><span>${t("anm2edit.modeHint")}</span></div>` : ""}
    ${canTexture ? `<div class="mix-toggle texture-edit-toggle"><button type="button" data-texture-edit="start" class="${textureActive ? "active" : ""}">⚠ ${textureActive ? t("textureedit.modeActive") : t("textureedit.mode")}</button><span>${t("textureedit.modeHint")}</span></div>` : ""}
    ${!mixActive && state.selections[slot.path] === "__mix_anm2__" ? renderMixResult(slot) : ""}
    ${mixActive ? renderMixPanel(slot) : `<div class="source-grid">${slot.sources.map((source) => sourceCard(slot, source)).join("")}</div>`}
    <div class="group-note">
      <textarea data-note-group="${escapeHtml(group.group_key)}" placeholder="${escapeHtml(t("detail.notePlaceholder"))}">${escapeHtml(state.notes[group.group_key] || "")}</textarea>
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
    panel.innerHTML = `<div class="empty-state">${escapeHtml(t("detail.noConflicts"))}</div>`;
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
      <span class="title">${selected ? "✓ " : ""}${escapeHtml(slot.kind)}${issueCount ? ` <span class="badge warning">${escapeHtml(t("detail.issueCount", { n: issueCount }))}</span>` : ""}</span>
      <span class="meta">${escapeHtml(slot.path)}</span>
      <span class="meta">${selected === "__mix_anm2__" ? t("detail.mixed") : selected ? t("detail.selected") : t("detail.unselected")} · ${escapeHtml(t("detail.sourceCount", { n: slot.sources.length }))}</span>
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
          <button type="button" data-action="prev-slot" ${activeIndex <= 0 ? "disabled" : ""}>${t("detail.prev")}</button>
          <span>${navigation.length ? activeIndex + 1 : 0}/${navigation.length}</span>
          <button type="button" data-action="next-slot" ${activeIndex < 0 || activeIndex >= navigation.length - 1 ? "disabled" : ""}>${t("detail.next")}</button>
        </div>
        <button data-action="all-vanilla">${t("detail.allVanilla")}</button>
        <button data-action="all-first-mod">${t("detail.allFirstMod")}</button>
        <button data-action="clear-group" class="danger">${t("detail.clearGroup")}</button>
      </div>
    </div>
    <div class="detail-split">
      <div class="slot-list">${slotList}</div>
      <div class="slot-preview">${activeSlot ? renderSlotPreview(group, activeSlot) : `<div class="empty-state">${escapeHtml(t("detail.noSlots"))}</div>`}</div>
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
    delete state.anm2Edits[slot.path];
    delete state.textureEdits[slot.path];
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
    toast(t("toast.noSelections"));
    return;
  }
  if (!confirm(t("toast.clearAllConfirm"))) return;
  state.selections = {};
  state.mixes = {};
  state.anm2Edits = {};
  state.textureEdits = {};
  closeAnm2Edit();
  if (textureEditSession) closeTextureEdit(false);
  saveState();
  refreshVisibleGroup();
  toast(t("toast.cleared"));
}

async function exportSelections() {
  const payload = {
    version: 1,
    mods_dir: state.modsDir,
    selections: state.selections,
    notes: state.notes,
    mixes: state.mixes,
    anm2_edits: state.anm2Edits,
    texture_edits: state.textureEdits,
  };
  try {
    const result = await api("/api/save_json", { method: "POST", body: JSON.stringify({ payload }) });
    if (!result.cancelled) toast(t("toast.exportSelections", { path: result.path }));
  } catch (error) {
    toast(t("toast.exportSelectionsFailed", { error: error.message }), true);
  }
}

async function importSelections(file) {
  try {
    const data = JSON.parse(await file.text());
    state.selections = data.selections || {};
    state.notes = data.notes || {};
    state.mixes = data.mixes || {};
    state.anm2Edits = data.anm2_edits || {};
    state.textureEdits = data.texture_edits || {};
    saveState();
    refreshVisibleGroup();
    toast(t("toast.imported"));
  } catch (error) {
    toast(t("toast.importFailed", { error: error.message }), true);
  }
}

async function clearAllRedundancies() {
  const slots = state.groups.flatMap((group) => group.slots).filter((slot) => slot.conflict_type === "redundant_copies");
  if (!slots.length) { toast(t("toast.noRedundancies")); return; }
  const backupDir = $("backupEnabled").checked ? $("backupDir").value.trim() : "";
  const detail = t("confirm.redundancyDetail", { count: slots.length }) + (backupDir ? `\n${t("confirm.backupDetail", { path: backupDir })}` : `\n${t("confirm.noBackupWarning")}`);
  if (!confirm(`${detail}${t("confirm.continuePlain")}`)) return;
  const selections = Object.fromEntries(slots.map((slot) => [slot.path, "__remove_copies__"]));
  try {
    const result = await runOperation("/api/apply", {
      selections,
      backup_dir: backupDir,
      sync_base_to_dlc: $("syncBaseToDlc").checked,
      include_vanilla_only: $("includeVanillaOnly").checked,
      include_backup_only: $("includeBackupOnly").checked,
      include_backup_compare: $("includeBackupCompare").checked,
      clear_redundancies: false,
    }, t("ops.progressClearRedundant"));
    renderStats(result.stats);
    imageRevision += 1;
    await loadConflicts();
    toast(t("toast.redundancyDone", { count: result.manifest.processed, remaining: remainingText(result.stats) }));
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
  if (!targets.length) { toast(t("toast.noSameContent")); return; }
  const backupDir = $("backupEnabled").checked ? $("backupDir").value.trim() : "";
  const detail = t("confirm.mergeDetail", { count: targets.length }) + (backupDir ? `\n${t("confirm.backupDetail", { path: backupDir })}` : `\n${t("confirm.noBackupWarning")}`);
  if (!confirm(`${detail}${t("confirm.continuePlain")}`)) return;
  try {
    const result = await runOperation("/api/apply", {
      selections: Object.fromEntries(targets),
      backup_dir: backupDir,
      sync_base_to_dlc: $("syncBaseToDlc").checked,
      include_vanilla_only: $("includeVanillaOnly").checked,
      include_backup_only: $("includeBackupOnly").checked,
      include_backup_compare: $("includeBackupCompare").checked,
      clear_redundancies: false,
    }, t("ops.progressMerge"));
    renderStats(result.stats);
    imageRevision += 1;
    await loadConflicts();
    toast(t("toast.mergeDone", { count: result.manifest.processed, remaining: remainingText(result.stats) }));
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

function setOperationBusy(busy, label = t("progress.preparing")) {
  ["scanBtn", "applyModsBtn", "exportModsBtn", "clearRedundanciesBtn", "mergeSameContentBtn", "clearAllSelectionsBtn"].forEach((id) => { $(id).disabled = busy; });
  $("operationProgress").classList.toggle("hidden", !busy);
  if (busy) {
    $("operationLabel").textContent = label;
    $("operationPercent").textContent = "0%";
    $("progressBar").value = 0;
  }
}

function updateOperationProgress(job) {
  $("operationLabel").textContent = job.message || t("progress.processing");
  $("operationPercent").textContent = `${job.progress || 0}%`;
  $("progressBar").value = job.progress || 0;
}

async function waitForJob(jobId) {
  while (true) {
    const job = await api(`/api/progress?id=${encodeURIComponent(jobId)}`);
    if (job.status === "done") return job.result;
    if (job.status === "error") throw new Error(job.error || t("progress.failed"));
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
  const editPaths = new Set(
    Object.entries(state.anm2Edits)
      .filter(([path, edit]) => state.selections[path] === edit.target_source_id)
      .map(([path]) => path)
  );
  for (const [path, edit] of Object.entries(state.textureEdits)) {
    if (state.selections[path] === edit.target_source_id) editPaths.add(path);
  }
  const selections = Object.fromEntries(
    Object.entries(state.selections).filter(([path]) => !onlyVisible || visiblePaths.has(path) || editPaths.has(path))
  );
  const mixes = Object.fromEntries(
    Object.entries(state.mixes).filter(([path]) => selections[path] === "__mix_anm2__")
  );
  const anm2Edits = Object.fromEntries(
    Object.entries(state.anm2Edits).filter(([path, edit]) => selections[path] && selections[path] === edit.target_source_id)
  );
  const textureEdits = Object.fromEntries(
    Object.entries(state.textureEdits).filter(([path, edit]) => selections[path] && selections[path] === edit.target_source_id)
  );
  return { selections, mixes, anm2Edits, textureEdits, visiblePaths, count: Object.keys(selections).length, totalCount: Object.keys(state.selections).length };
}

async function confirmOperation(action, detail) {
  const scope = operationScope();
  if (!scope.count) {
    toast(t("toast.noScopedSelections"), true);
    return false;
  }
  let audit = { issues: [], summary: { errors: 0, warnings: 0, infos: 0 } };
  try {
    audit = await api("/api/audit", {
      method: "POST",
      body: JSON.stringify({ selections: scope.selections, mixes: scope.mixes, anm2_edits: scope.anm2Edits, texture_edits: scope.textureEdits }),
    });
  } catch (error) {
    toast(t("toast.auditFailed", { error: error.message }), true);
    return false;
  }
  if (audit.summary.errors) {
    const messages = audit.issues.filter((issue) => issue.severity === "error").slice(0, 3)
      .map((issue) => t("compat.messagePrefix", { label: compatibilityIssueInfo(issue.code)[0], message: issue.path || "" }))
      .join("\n");
    toast(t("toast.auditErrors", { count: audit.summary.errors, messages }), true);
    return false;
  }
  const summary = selectionSummary(
    isRedundantOnly() ? "redundant" : "conflicts",
    $("applyVisibleOnly").checked ? scope.visiblePaths : null
  );
  const backupNote = action === "apply" && $("backupCompareDir").value.trim() ? t("confirm.backupNote") : "";
  const clearNote = $("clearRedundanciesOnApply").checked ? t("confirm.clearNote") : "";
  const actionableWarnings = audit.issues.filter((issue) => issue.severity === "warning");
  const infoIssues = audit.issues.filter((issue) => issue.severity === "info");
  const warningItems = actionableWarnings.slice(0, 3)
    .map((issue) => `• ${compatibilityIssueInfo(issue.code)[0]}：${issue.path || issue.source_label || ""}`)
    .join("\n");
  const auditNote = actionableWarnings.length
    ? t("confirm.auditWarnings", { count: actionableWarnings.length, items: warningItems })
    : infoIssues.length
      ? t("confirm.auditInfos", { count: infoIssues.length })
      : t("confirm.auditOk");
  const actionLabel = t(action === "apply" ? "action.apply" : "action.export");
  return confirm(
    `${detail}\n\n` +
    t("confirm.scope", { count: scope.count, total: scope.totalCount, selected: summary.selected, conflicts: summary.total }) +
    (summary.unresolved ? t("confirm.unresolved", { count: summary.unresolved }) : t("confirm.allSelected")) +
    (summary.redundant ? t("confirm.redundant", { count: summary.redundant }) : "") +
    (summary.backup ? t("confirm.backup", { count: summary.backup, selected: summary.backupSelected }) : "") +
    clearNote +
    auditNote +
    backupNote +
    t("confirm.continue", { action: actionLabel })
  );
}

function staleSourceText(manifest) {
  const count = manifest?.stale_sources?.length || 0;
  return count ? t("remaining.stale", { count }) : "";
}

function remainingText(stats) {
  const redundant = stats?.conflict_types?.redundant_copies || 0;
  const backupOnly = stats?.conflict_types?.backup_only || 0;
  const backupCompare = stats?.conflict_types?.backup_compare || 0;
  const sameContent = stats?.same_content_conflicts || 0;
  const hiddenSameContent = $("hideSameContent").checked ? sameContent : 0;
  const remaining = Math.max(0, (stats?.conflict_paths || 0) - redundant - backupOnly - backupCompare - hiddenSameContent);
  const extra =
    (redundant ? t("remaining.redundant", { count: redundant }) : "") +
    (backupOnly ? t("remaining.backupOnly", { count: backupOnly }) : "") +
    (backupCompare ? t("remaining.backupCompare", { count: backupCompare }) : "") +
    (hiddenSameContent ? t("remaining.sameContent", { count: hiddenSameContent }) : "");
  return remaining
    ? t("remaining.conflictsLeft", { count: remaining, extra })
    : t("remaining.none", { extra });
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

  for (const [path, edit] of Object.entries(state.anm2Edits)) {
    const slot = slotByPath.get(path);
    const target = slot?.sources.find((source) => source.id === edit.target_source_id);
    if (!target || target.is_vanilla || target.is_copy || target.is_backup) {
      delete state.anm2Edits[path];
      changed += 1;
    }
  }

  for (const [path, edit] of Object.entries(state.textureEdits)) {
    const slot = slotByPath.get(path);
    const target = slot?.sources.find((source) => source.id === edit.target_source_id);
    if (!target || target.is_vanilla) {
      delete state.textureEdits[path];
      changed += 1;
      continue;
    }
    edit.operations = (edit.operations || []).filter((operation) =>
      (operation.regions || []).length
      && slot.sources.some((source) => source.id === operation.source_id)
    );
    if (!edit.operations.length) {
      delete state.textureEdits[path];
      changed += 1;
    }
  }
  if (changed) saveState();
  return changed;
}

async function exportMods() {
  const outputDir = prompt(t("confirm.exportPrompt"), "");
  if (!outputDir) return;
  const staleCount = pruneInvalidSelections();
  if (staleCount) toast(t("toast.staleCleared", { n: staleCount }));
  if (!(await confirmOperation("export", t("confirm.exportDetail", { path: outputDir })))) return;
  const scope = operationScope();
  try {
    const result = await runOperation("/api/export", {
      output_dir: outputDir,
      selections: scope.selections,
      mixes: scope.mixes,
      anm2_edits: scope.anm2Edits,
      texture_edits: scope.textureEdits,
      sync_base_to_dlc: $("syncBaseToDlc").checked,
      clear_redundancies: $("clearRedundanciesOnApply").checked,
      include_vanilla_only: $("includeVanillaOnly").checked,
      include_backup_only: $("includeBackupOnly").checked,
      include_backup_compare: $("includeBackupCompare").checked,
    }, t("ops.progressExport"));
    toast(t("toast.exportDone", { path: result.output_dir, remaining: remainingText(result.stats), stale: staleSourceText(result.manifest) }));
  } catch (error) {
    toast(error.message, true);
  }
}

async function applyMods() {
  const backupDir = $("backupEnabled").checked ? $("backupDir").value.trim() : "";
  const staleCount = pruneInvalidSelections();
  if (staleCount) toast(t("toast.staleCleared", { n: staleCount }));
  const detail = t("confirm.applyDetail", {
    backup: backupDir ? t("confirm.backupDetail", { path: backupDir }) : t("confirm.noBackupWarning"),
  });
  if (!(await confirmOperation("apply", detail))) return;
  const scope = operationScope();
  try {
    const result = await runOperation("/api/apply", {
      selections: scope.selections,
      mixes: scope.mixes,
      anm2_edits: scope.anm2Edits,
      texture_edits: scope.textureEdits,
      backup_dir: backupDir,
      sync_base_to_dlc: $("syncBaseToDlc").checked,
      clear_redundancies: $("clearRedundanciesOnApply").checked,
      include_vanilla_only: $("includeVanillaOnly").checked,
      include_backup_only: $("includeBackupOnly").checked,
      include_backup_compare: $("includeBackupCompare").checked,
    }, t("ops.progressApply"));
    renderStats(result.stats);
    state.selections = {};
    state.mixes = {};
    state.anm2Edits = {};
    state.textureEdits = {};
    imageRevision += 1;
    saveState(false);
    await loadConflicts();
    const backupNote = result.manifest.backup_dir ? t("remaining.backupDir", { path: result.manifest.backup_dir }) : "";
    toast(t("toast.applyDone", {
      count: result.manifest.processed,
      remaining: remainingText(result.stats),
      stale: staleSourceText(result.manifest),
      backup: backupNote,
    }));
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
document.querySelectorAll("[data-type-filter]").forEach((input) => {
  input.addEventListener("change", () => { state.detailOverridePath = null; refreshVisibleGroup(); });
});
document.querySelectorAll("[data-type-preset]").forEach((button) => {
  button.addEventListener("click", () => {
    const preset = button.dataset.typePreset;
    if (preset === "pending") setSelectedTypes(REAL_CONFLICT_TYPES);
    else if (preset === "all") setSelectedTypes(ALL_CONFLICT_TYPES);
    else if (preset === "backup") setSelectedTypes(["backup_only", "backup_compare"]);
    else if (preset === "redundant") setSelectedTypes(["redundant_copies"]);
    else setSelectedTypes([]);
    state.detailOverridePath = null;
    refreshVisibleGroup();
  });
});
$("compatibilityFilter").addEventListener("change", () => { state.detailOverridePath = null; refreshVisibleGroup(); });
$("onlyUnselected").addEventListener("change", () => {
  if ($("onlyUnselected").checked) $("onlySelected").checked = false;
  state.detailOverridePath = null;
  refreshVisibleGroup();
});
$("onlySelected").addEventListener("change", () => {
  if ($("onlySelected").checked) $("onlyUnselected").checked = false;
  state.detailOverridePath = null;
  refreshVisibleGroup();
});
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
function populateLanguageSelect(preference, languages) {
  const select = $("languageSelect");
  const options = [`<option value="">${escapeHtml(t("lang.system"))}</option>`];
  for (const language of languages) {
    options.push(`<option value="${escapeHtml(language.code)}">${escapeHtml(language.name || language.code)}</option>`);
  }
  select.innerHTML = options.join("");
  select.value = languages.some((item) => item.code === preference) ? preference : "";
}

async function init() {
  let status = null;
  let localeInfo = null;
  try { status = await api("/api/status"); } catch (_) {}
  try { localeInfo = await api("/api/locales"); } catch (_) {}
  const languages = localeInfo?.languages || [];
  const preference = status?.language || "";
  await loadLocale(preference, languages);
  populateLanguageSelect(preference, languages);
  applyStaticTranslations();
  await loadStatus(status);
}

$("languageSelect").addEventListener("change", async () => {
  await saveRuntimeConfig();
  location.reload();
});
$("statsBar").addEventListener("click", (event) => {
  if (!event.target.closest("[data-real-conflicts]")) return;
  $("searchBox").value = "";
  $("categoryFilter").value = "";
  $("compatibilityFilter").value = "";
  $("onlyUnselected").checked = false;
  $("onlySelected").checked = false;
  setSelectedTypes(REAL_CONFLICT_TYPES);
  state.detailOverridePath = null;
  refreshVisibleGroup();
});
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
  const textureButton = event.target.closest("[data-texture-edit]");
  if (textureButton) {
    const slotPath = state.detailOverridePath || state.activeSlotPath;
    if (slotPath) openTextureEditMode(slotPath);
    return;
  }
  const editButton = event.target.closest("[data-anm2-edit]");
  if (editButton) {
    const slotPath = state.detailOverridePath || state.activeSlotPath;
    if (slotPath) openAnm2EditMode(slotPath);
    return;
  }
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
      delete state.anm2Edits[slot.path];
      delete state.textureEdits[slot.path];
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
$("textureEditClose").addEventListener("click", () => closeTextureEdit());
$("textureEditModal").addEventListener("click", (event) => {
  if (event.target === $("textureEditModal")) closeTextureEdit();
});
$("anm2EditClose").addEventListener("click", closeAnm2Edit);
$("anm2EditModal").addEventListener("click", (event) => {
  if (event.target === $("anm2EditModal")) closeAnm2Edit();
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !$("textureEditModal").classList.contains("hidden")) closeTextureEdit();
  else if (event.key === "Escape" && !$("anm2EditModal").classList.contains("hidden")) closeAnm2Edit();
});
init();
