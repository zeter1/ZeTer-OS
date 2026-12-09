(() => {
  "use strict";

  const config = window.ZETER_OS_CONFIG;
  const coreUtils = window.ZETER_CORE_UTILS;
  const protectionUtils = window.ZETER_SECURITY_PROTECTION_UTILS;
  if (!config || !coreUtils || !protectionUtils) throw new Error("ZeTer OS security utils require config, core and protection utils.");

  const { pad, isSafeId } = coreUtils;
  const LEGACY_DELETED_ROOT = config.LEGACY_DELETED_ROOT;
  const CALENDAR_CATEGORY_IDS = new Set(config.CALENDAR_CATEGORY_IDS || []);
  const CALENDAR_REPEAT_IDS = new Set(config.CALENDAR_REPEAT_IDS || []);
  const { normalizeProtectionPolicy, normalizeJournal } = protectionUtils;

  function normalizeSecurityMeta(meta = {}) {
    const lastIntegrityStatus = String(meta?.lastIntegrityStatus || "");
    let lastIntegrityOutcome = ["not_checked", "ok", "warn", "bad"].includes(meta?.lastIntegrityOutcome)
      ? meta.lastIntegrityOutcome
      : "not_checked";
    if (lastIntegrityOutcome === "not_checked" && Number(meta?.lastIntegrityCheckAt || 0)) {
      lastIntegrityOutcome = /^Проверка завершена\. Ошибок не найдено\.?$/i.test(lastIntegrityStatus.trim()) ? "ok" : "warn";
    }
    return {
      lastFullBackupAt: Number(meta?.lastFullBackupAt || 0),
      lastFullBackupSize: Number(meta?.lastFullBackupSize || 0),
      lastFullBackupName: String(meta?.lastFullBackupName || ""),
      lastBackupVerifiedAt: Number(meta?.lastBackupVerifiedAt || 0),
      lastBackupVerified: Boolean(meta?.lastBackupVerified),
      lastBackupChecksum: String(meta?.lastBackupChecksum || ""),
      lastBackupChecksumAlgorithm: String(meta?.lastBackupChecksumAlgorithm || ""),
      lastEncryptedBackupAt: Number(meta?.lastEncryptedBackupAt || 0),
      lastRecoveryTestAt: Number(meta?.lastRecoveryTestAt || 0),
      lastRecoveryTestStatus: String(meta?.lastRecoveryTestStatus || ""),
      lastIntegrityCheckAt: Number(meta?.lastIntegrityCheckAt || 0),
      lastIntegrityStatus,
      lastIntegrityOutcome,
      lastIntegrityBad: Number(meta?.lastIntegrityBad || 0),
      lastIntegrityWarn: Number(meta?.lastIntegrityWarn || 0),
      lastAutoRestorePointAt: Number(meta?.lastAutoRestorePointAt || 0),
      lastImportAt: Number(meta?.lastImportAt || 0),
      lastCleanupAt: Number(meta?.lastCleanupAt || 0),
      protectionPolicy: normalizeProtectionPolicy(meta?.protectionPolicy),
      journal: normalizeJournal(meta?.journal)
    };
  }

  function securityBackupFileName(date = new Date()) {
    const d = date instanceof Date ? date : new Date(date);
    const safe = Number.isNaN(d.getTime()) ? new Date() : d;
    return `ZeTer_OS_full_backup_${safe.getFullYear()}-${pad(safe.getMonth() + 1)}-${pad(safe.getDate())}_${pad(safe.getHours())}-${pad(safe.getMinutes())}.zip`;
  }

  function formatSecurityTime(value, empty = "Ещё не выполнялось") {
    const n = Number(value || 0);
    return n ? new Date(n).toLocaleString("ru-RU") : empty;
  }

  // Keep the persisted diagnostic format independent of interface language.
  function securityIntegrityStatusText(total, bad, warn) {
    return total ? "Найдено проблем: {total} ({bad} критичных, {warn} предупреждений).".replace("{total}", String(total)).replace("{bad}", String(bad)).replace("{warn}", String(warn)) : "Проверка завершена. Ошибок не найдено.";
  }

  // Recognize only our own canonical persisted summary, with matching numeric metadata.
  // Unknown historical diagnostic text stays verbatim; nothing is migrated or rewritten.
  function securityStoredIntegrityDisplay(meta = {}, status = meta?.lastIntegrityStatus) {
    if (!meta || typeof meta !== "object") return {};
    const bad = Number(meta.lastIntegrityBad || 0), warn = Number(meta.lastIntegrityWarn || 0);
    if (!Number.isSafeInteger(bad) || !Number.isSafeInteger(warn) || bad < 0 || warn < 0 || !Number.isSafeInteger(bad + warn)) return {};
    const total = bad + warn;
    const outcome = bad ? "bad" : warn ? "warn" : "ok";
    const canonical = securityIntegrityStatusText(total, bad, warn);
    if (meta.lastIntegrityOutcome !== outcome || status !== canonical) return {};
    return { textKey: total ? "security.check.problems" : "security.check.success", textParams: { total, bad, warn } };
  }

  function securityStatusLabel(snapshot = {}, storageError = "") {
    if (storageError) return { label: "Требуется внимание", labelKey: "security.status.attention", tone: "bad", text: storageError };
    if (snapshot.risk?.tone === "bad") return { label: "Есть риск переполнения", labelKey: "security.status.storage_risk", tone: "bad", text: snapshot.risk.text, textKey: snapshot.risk.textKey, textParams: snapshot.risk.textParams };
    const outcome = snapshot.meta?.lastIntegrityOutcome || "not_checked";
    const display = securityStoredIntegrityDisplay(snapshot.meta, snapshot.lastIntegrityStatus);
    if (outcome === "bad") return { label: "Найдены критичные проблемы", labelKey: "security.status.critical", tone: "bad", text: snapshot.lastIntegrityStatus || "Требуется проверка и безопасное исправление данных.", textKey: snapshot.lastIntegrityStatus ? null : "security.status.critical_detail", ...display };
    if (outcome === "warn") return { label: "Есть замечания", labelKey: "security.status.warning", tone: "warn", text: snapshot.lastIntegrityStatus || "Проверка нашла предупреждения.", textKey: snapshot.lastIntegrityStatus ? null : "security.status.warning_detail", ...display };
    if (outcome === "not_checked") return { label: "Целостность не проверялась", labelKey: "security.status.unchecked", tone: "warn", text: "Выполни полную проверку, чтобы подтвердить состояние данных.", textKey: "security.status.unchecked_detail" };
    return { label: "Данные в порядке", labelKey: "security.status.ok", tone: "ok", text: snapshot.lastIntegrityStatus || "Последняя проверка завершилась без ошибок.", textKey: snapshot.lastIntegrityStatus ? null : "security.status.ok_detail", ...display };
  }

  function securityProtectionReadiness(snapshot = {}, now = () => Date.now()) {
    const policy = normalizeProtectionPolicy(snapshot.meta?.protectionPolicy);
    const data = snapshot.status || securityStatusLabel(snapshot, "");
    const verifiedAt = Number(snapshot.meta?.lastBackupVerifiedAt || 0);
    const maxAgeMs = policy.verifiedBackupMaxAgeDays * 24 * 60 * 60 * 1000;
    const backup = !verifiedAt
      ? { label: "Нет проверенного бэкапа", labelKey: "security.backup.none", tone: "warn", text: "Создай переносимый ZIP-бэкап и сохрани его отдельно от папки программы.", textKey: "security.backup.none_detail" }
      : now() - verifiedAt > maxAgeMs
        ? { label: "Бэкап устарел", labelKey: "security.backup.stale", tone: "warn", text: `Последний проверенный бэкап старше ${policy.verifiedBackupMaxAgeDays} дн.`, textKey: "security.backup.stale_detail", textParams: { days: policy.verifiedBackupMaxAgeDays } }
        : { label: "Бэкап готов", labelKey: "security.backup.ready", tone: "ok", text: "Последний переносимый бэкап прошёл проверку манифеста и контрольных сумм.", textKey: "security.backup.ready_detail" };
    const recovery = Number(snapshot.restoreCount || 0) > 0
      ? { label: "Восстановление готово", labelKey: "security.recovery.ready", tone: "ok", text: `Доступно точек восстановления: ${snapshot.restoreCount}.`, textKey: "security.recovery.available", textParams: { total: snapshot.restoreCount } }
      : { label: "Нет точки восстановления", labelKey: "security.recovery.none", tone: "warn", text: "Создай точку перед крупными изменениями или импортом.", textKey: "security.recovery.none_detail" };
    const tones = [data.tone, backup.tone, recovery.tone];
    const tone = tones.includes("bad") ? "bad" : tones.includes("warn") ? "warn" : "ok";
    const label = tone === "ok" ? "Защита настроена" : tone === "bad" ? "Требуется срочное действие" : "Защиту можно усилить";
    const score = Math.max(0, 100 - tones.filter(value => value === "warn").length * 20 - tones.filter(value => value === "bad").length * 45);
    return { label, labelKey: tone === "ok" ? "security.protection.ok" : tone === "bad" ? "security.protection.bad" : "security.protection.warn", tone, score, data, backup, recovery, policy };
  }

  function securityRiskFromPercent(pct, options = {}) {
    if (!Number.isFinite(pct)) {
      return {
        level: "low",
        label: "Низкий", labelKey: "security.risk.low",
        text: options.nativeMode ? "Данные лежат в папке data; квота браузера не используется." : "Браузер не отдал квоту хранилища, но размер данных считается реально.",
        textKey: options.nativeMode ? "security.risk.native_detail" : "security.risk.unknown_quota",
        tone: "ok"
      };
    }
    if (pct >= 90) return { level: "critical", label: "Критический", labelKey: "security.risk.critical", text: "Есть риск проблем с сохранением. Срочно сделай полный бэкап.", textKey: "security.risk.critical_detail", tone: "bad" };
    if (pct >= 75) return { level: "high", label: "Высокий", labelKey: "security.risk.high", text: "Хранилище почти заполнено. Сделай бэкап и очисти лишние данные.", textKey: "security.risk.high_detail", tone: "bad" };
    if (pct >= 40) return { level: "medium", label: "Средний", labelKey: "security.risk.medium", text: "Данных становится больше. Рекомендуется периодически делать бэкап.", textKey: "security.risk.medium_detail", tone: "warn" };
    return { level: "low", label: "Низкий", labelKey: "security.risk.low", text: "Хранилище работает стабильно.", textKey: "security.risk.low_detail", tone: "ok" };
  }

  function securityStorageRiskModel(options = {}) {
    const nativeMode = Boolean(options.nativeMode);
    const stateBytes = Number(options.stateBytes || 0);
    const usage = Number(options.usage || 0);
    const quota = Number(options.quota || 0);
    const fallbackLimit = Number(options.fallbackLimit || 5 * 1024 * 1024);
    const percent = typeof options.percent === "function" ? options.percent : (used, total) => total > 0 ? (used / total) * 100 : null;
    if (nativeMode) {
      return {
        usagePct: null,
        statePct: null,
        riskPct: null,
        risk: { level: "low", label: "Низкий", labelKey: "security.risk.low", text: "Основное состояние хранится в папке data рядом с программой, квота браузера не используется.", textKey: "security.risk.native_state", tone: "ok" }
      };
    }

    const usagePct = quota > 0 ? percent(usage, quota) : null;
    const statePct = quota > 0 ? percent(stateBytes, quota) : percent(stateBytes, fallbackLimit);
    const riskPct = Number.isFinite(usagePct) ? Math.max(usagePct, statePct || 0) : statePct;
    return {
      usagePct,
      statePct,
      riskPct,
      risk: securityRiskFromPercent(riskPct, { nativeMode })
    };
  }

  async function collectExternalSaveSnapshotModel(options = {}) {
    const {
      workspace = {},
      nativeMode = false,
      supportsExternalFolderSave = () => false,
      externalDirectoryHandle = null,
      nativeStorageCall = async () => ({})
    } = options;
    const supported = nativeMode ? true : supportsExternalFolderSave();
    const statusText = String(workspace.externalSaveStatus || "").trim();
    const result = {
      supported,
      enabled: Boolean(workspace.externalSaveEnabled),
      hasHandle: Boolean(externalDirectoryHandle),
      permission: "",
      folderName: externalDirectoryHandle?.name || "",
      label: "Папка не выбрана",
      labelKey: "security.folder.unselected",
      noteKey: statusText ? undefined : "security.folder.select_detail",
      tone: "warn",
      note: statusText || "Выбери папку, чтобы ZeTer OS автоматически обновляла резервную копию на компьютере."
    };
    if (nativeMode) {
      try {
        const info = Object.hasOwn(options, "nativeInfo") ? options.nativeInfo : await nativeStorageCall("get_storage_info");
        if (!info) {
          const error = new Error(options.nativeError || "Не удалось прочитать папку data.");
          if (!options.nativeError) error.securityMessageKey = "security.folder.native_read_failed";
          throw error;
        }
        result.enabled = true;
        result.hasHandle = true;
        result.permission = "granted";
        result.folderName = info?.dataDir || "data";
        result.label = "Папка data подключена";
        result.labelKey = "security.folder.native_ready";
        result.noteKey = "security.folder.native_detail";
        result.noteParams = { path: result.folderName };
        result.tone = "ok";
        result.note = `Данные автоматически сохраняются рядом с программой: ${info?.dataDir || "data"}.`;
        return result;
      } catch (error) {
        result.label = "Python-хранилище недоступно";
        result.labelKey = "security.folder.native_unavailable";
        result.noteKey = error?.securityMessageKey === "security.folder.native_read_failed" ? "security.folder.native_read_failed" : error?.message ? undefined : "security.folder.native_launch";
        result.tone = "warn";
        result.note = error?.message || "Запусти ZeTer OS через run_zeter_os.py.";
        return result;
      }
    }
    if (!supported) {
      result.label = "Не поддерживается";
      result.labelKey = "security.folder.unsupported";
      result.noteKey = "security.folder.unsupported_detail";
      result.tone = "warn";
      result.note = "Автосохранение в папку доступно в Chrome, Edge или Brave через File System Access API.";
      return result;
    }
    if (!externalDirectoryHandle) {
      result.enabled = false;
      return result;
    }
    try {
      result.permission = await externalDirectoryHandle.queryPermission({ mode: "readwrite" });
    } catch {
      result.permission = "unknown";
    }
    if (result.permission === "granted") {
      result.label = workspace.externalSaveEnabled ? "Папка подключена" : "Папка выбрана";
      result.labelKey = workspace.externalSaveEnabled ? "security.folder.connected" : "security.folder.selected";
      result.noteKey = statusText ? undefined : "security.folder.selected_detail";
      result.noteParams = { name: result.folderName };
      result.tone = "ok";
      result.note = statusText || `Выбрана папка: ${result.folderName || "без имени"}.`;
    } else if (result.permission === "denied") {
      result.label = "Нет разрешения";
      result.labelKey = "security.folder.denied";
      result.noteKey = "security.folder.denied_detail";
      result.tone = "bad";
      result.note = "Браузер запретил запись в выбранную папку. Выбери папку заново или разреши доступ.";
    } else {
      result.label = "Нужно разрешение";
      result.labelKey = "security.folder.permission_needed";
      result.noteKey = statusText ? undefined : "security.folder.permission_detail";
      result.tone = "warn";
      result.note = statusText || "Папка была выбрана ранее, но браузер попросит подтвердить доступ при следующем сохранении.";
    }
    return result;
  }

  async function collectSecuritySnapshotModel(options = {}) {
    const {
      meta = {},
      stateBytes = 0,
      storageRuntime = {},
      byteSize = value => String(value || "").length,
      readSmallSettings = () => "",
      readRestorePoints = async () => [],
      nativeMode = false,
      nativeStorageCall = async () => ({}),
      getStorageEstimate = async () => null,
      percent = (used, total) => total > 0 ? (used / total) * 100 : null,
      collectExternalSaveSnapshot = async () => ({})
      , collectCleanupPreview = async () => ({}), includeCleanup = true, restoreReadResult = null
    } = options;
    let localSettingsBytes = Number(storageRuntime.localSettingsBytes || 0);
    try {
      if (!localSettingsBytes) localSettingsBytes = byteSize(readSmallSettings() || "");
    } catch {}

    // Independent reads start together. The same results feed all status cards.
    const [restoreResult, storageResult, browserExternal] = await Promise.all([
      restoreReadResult || Promise.resolve().then(readRestorePoints).then(points => ({points}), error => ({points:[],error:error?.message || "Не удалось прочитать точки восстановления", errorKey: error?.message ? "" : "security.restore.list_read_failed"})),
      Promise.resolve().then(() => nativeMode ? nativeStorageCall("get_storage_info") : getStorageEstimate()).then(info => ({info}), error => ({info:null,error:error?.message || "Не удалось прочитать папку data"})),
      nativeMode ? null : collectExternalSaveSnapshot()
    ]);
    const restorePoints = restoreResult.points, restoreCount = restorePoints.length;
    let restoreError = restoreResult.error || "";
    const restoreErrorKey = restoreResult.errorKey === "security.restore.list_read_failed" ? restoreResult.errorKey : "";
    let nativeInfo = null;
    let usage = 0;
    let quota = 0;
    if (nativeMode) {
      if (storageResult.info) {
        nativeInfo = storageResult.info;
        usage = Number(nativeInfo?.dataBytes || stateBytes || 0);
        storageRuntime.usage = usage;
        storageRuntime.quota = null;
        storageRuntime.pressurePct = null;
      } else restoreError = restoreError || storageResult.error;
    } else {
      const estimate = storageResult.info;
      usage = Number(estimate?.usage || storageRuntime.usage || 0);
      quota = Number(estimate?.quota || storageRuntime.quota || 0);
    }

    const { usagePct, statePct, riskPct, risk } = securityStorageRiskModel({
      nativeMode,
      stateBytes,
      usage,
      quota,
      percent
    });
    const externalSave = nativeMode ? await collectExternalSaveSnapshot({nativeInfo, nativeError:storageResult.error}) : browserExternal;
    let cleanupPreview = {};
    if (includeCleanup) { try { cleanupPreview = await collectCleanupPreview({restorePoints, restoreError:restoreResult.error}); } catch {} }
    const snapshot = {
      meta,
      stateBytes,
      localSettingsBytes,
      restoreCount,
      restorePoints,
      restoreError,
      restoreErrorKey,
      usage,
      quota,
      usagePct,
      statePct,
      riskPct,
      risk,
      nativeInfo,
      externalSave,
      cleanupPreview,
      lastAutosaveAt: storageRuntime.lastSavedAt || 0,
      lastLoadedAt: storageRuntime.lastLoadedAt || 0,
      lastIntegrityStatus: meta.lastIntegrityStatus || ""
    };
    snapshot.status = securityStatusLabel(snapshot, storageRuntime.lastError);
    snapshot.protection = securityProtectionReadiness(snapshot);
    return snapshot;
  }

  function addIntegrityProblem(list, level, message, code = "", target = "", messageKey = "", messageParams = {}, messageParamKeys = {}) {
    list.push({ level, message, code, target, ...(messageKey ? { messageKey, messageParams, messageParamKeys } : {}) });
  }

  function validateSecurityTaskStore(store, label, problems, scope = null) {
    const projects = Array.isArray(store?.taskProjects) ? store.taskProjects : [];
    projects.forEach((project, index) => {
      if (!project || typeof project !== "object") return addIntegrityProblem(problems, "bad", `${label}: найден повреждённый проект #${index + 1}.`, "bad-project", "", "security.integrity.bad_project", { scope: String(label), index: index + 1 }, { scope });
      if (project.id && !isSafeId(String(project.id))) addIntegrityProblem(problems, "bad", `${label}: небезопасный ID проекта ${project.id}.`, "project-unsafe-id", project.id, "security.integrity.project_unsafe_id", { scope: String(label), id: String(project.id) }, { scope });
    });
    const tasks = Array.isArray(store?.tasks) ? store.tasks : [];
    const ids = new Set();
    tasks.forEach((task, index) => {
      if (!task || typeof task !== "object") return addIntegrityProblem(problems, "bad", `${label}: найдена повреждённая задача #${index + 1}.`, "bad-task", "", "security.integrity.bad_task", { scope: String(label), index: index + 1 }, { scope });
      if (!task.id) addIntegrityProblem(problems, "warn", `${label}: у задачи «${task.title || "Без названия"}» нет ID.`, "task-missing-id", task.id || "", "security.integrity.task_missing_id", { scope: String(label), title: String(task.title || "") }, { scope, title: task.title ? null : { key: "security.integrity.untitled" } });
      if (task.id && !isSafeId(String(task.id))) addIntegrityProblem(problems, "bad", `${label}: небезопасный ID задачи ${task.id}.`, "task-unsafe-id", task.id, "security.integrity.task_unsafe_id", { scope: String(label), id: String(task.id) }, { scope });
      if (task.projectId && !isSafeId(String(task.projectId))) addIntegrityProblem(problems, "bad", `${label}: небезопасный ID проекта у задачи «${task.title || "Без названия"}».`, "task-project-unsafe-id", task.id || "", "security.integrity.task_project_unsafe_id", { scope: String(label), title: String(task.title || "") }, { scope, title: task.title ? null : { key: "security.integrity.untitled" } });
      if (task.id && ids.has(task.id)) addIntegrityProblem(problems, "bad", `${label}: дубликат ID задачи ${task.id}.`, "task-duplicate-id", task.id, "security.integrity.task_duplicate_id", { scope: String(label), id: String(task.id) }, { scope });
      if (task.id) ids.add(task.id);
      if (!String(task.title || "").trim()) addIntegrityProblem(problems, "warn", `${label}: есть задача без названия.`, "task-missing-title", task.id || "", "security.integrity.task_missing_title", { scope: String(label) }, { scope });
      (Array.isArray(task.checklist) ? task.checklist : []).forEach((sub, subIndex) => {
        if (sub?.id && !isSafeId(String(sub.id))) addIntegrityProblem(problems, "bad", `${label}: небезопасный ID подпункта #${index + 1}.${subIndex + 1}.`, "task-sub-unsafe-id", task.id || "", "security.integrity.task_sub_unsafe_id", { scope: String(label), index: index + 1, sub: subIndex + 1 }, { scope });
      });
    });
  }

  function validateSecurityEventStore(events, label, problems, scope = null) {
    const list = Array.isArray(events) ? events : [];
    if (!Array.isArray(events)) addIntegrityProblem(problems, "bad", `${label}: список событий не является массивом.`, "events-not-array", "", "security.integrity.events_not_array", { scope: String(label) }, { scope });
    const eventIds = new Set();
    list.forEach((event, index) => {
      if (!event || typeof event !== "object") return addIntegrityProblem(problems, "bad", `${label}: повреждённое событие #${index + 1}.`, "event-bad", "", "security.integrity.event_bad", { scope: String(label), index: index + 1 }, { scope });
      if (!event.id) addIntegrityProblem(problems, "warn", `${label}: у события «${event.title || "Без названия"}» нет ID.`, "event-missing-id", "", "security.integrity.event_missing_id", { scope: String(label), title: String(event.title || "") }, { scope, title: event.title ? null : { key: "security.integrity.untitled" } });
      if (event.id && !isSafeId(String(event.id))) addIntegrityProblem(problems, "bad", `${label}: небезопасный ID события ${event.id}.`, "event-unsafe-id", event.id, "security.integrity.event_unsafe_id", { scope: String(label), id: String(event.id) }, { scope });
      if (event.id && eventIds.has(event.id)) addIntegrityProblem(problems, "bad", `${label}: дубликат ID события ${event.id}.`, "event-duplicate-id", event.id, "security.integrity.event_duplicate_id", { scope: String(label), id: String(event.id) }, { scope });
      if (event.id) eventIds.add(event.id);
      if (!String(event.title || "").trim()) addIntegrityProblem(problems, "warn", `${label}: есть событие без названия.`, "event-missing-title", event.id || "", "security.integrity.event_missing_title", { scope: String(label) }, { scope });
      if (!event.date) addIntegrityProblem(problems, "warn", `${label}: у события «${event.title || "Без названия"}» нет даты.`, "event-missing-date", event.id || "", "security.integrity.event_missing_date", { scope: String(label), title: String(event.title || "") }, { scope, title: event.title ? null : { key: "security.integrity.untitled" } });
      if (event.category && !CALENDAR_CATEGORY_IDS.has(String(event.category))) addIntegrityProblem(problems, "bad", `${label}: небезопасная категория события «${event.title || "Без названия"}».`, "event-unsafe-category", event.id || "", "security.integrity.event_unsafe_category", { scope: String(label), title: String(event.title || "") }, { scope, title: event.title ? null : { key: "security.integrity.untitled" } });
      if (event.repeat && !CALENDAR_REPEAT_IDS.has(String(event.repeat))) addIntegrityProblem(problems, "bad", `${label}: небезопасный повтор события «${event.title || "Без названия"}».`, "event-unsafe-repeat", event.id || "", "security.integrity.event_unsafe_repeat", { scope: String(label), title: String(event.title || "") }, { scope, title: event.title ? null : { key: "security.integrity.untitled" } });
    });
  }

  function normalizeRootSet(values = []) {
    const roots = new Set();
    if (values instanceof Set) values.forEach(value => { if (value) roots.add(value); });
    else if (Array.isArray(values)) values.forEach(value => { if (value) roots.add(value); });
    roots.add("desktop");
    return roots;
  }

  function validateSecurityFileSystem(fs, options = {}, problems = []) {
    if (!fs || typeof fs !== "object") {
      addIntegrityProblem(problems, "bad", "Файловая система ZeTer OS отсутствует или повреждена.", "fs-missing", "", "security.integrity.fs_missing", {});
      return problems;
    }
    const ids = new Set();
    const desktopRoots = normalizeRootSet(options.desktopRoots);
    Object.entries(fs).forEach(([key, item]) => {
      if (!item || typeof item !== "object") return addIntegrityProblem(problems, "bad", `Повреждённая запись файловой системы: ${key}.`, "fs-bad-record", key, "security.integrity.fs_bad_record", { id: String(key) });
      if (!item.id) addIntegrityProblem(problems, "warn", `Элемент «${item.name || key}» не имеет ID.`, "fs-missing-id", key, "security.integrity.fs_missing_id", { name: String(item.name || key) });
      if (item.id && !isSafeId(String(item.id))) addIntegrityProblem(problems, "bad", `Небезопасный ID в файловой системе: ${item.id}.`, "fs-unsafe-id", item.id, "security.integrity.fs_unsafe_id", { id: String(item.id) });
      if (key && !isSafeId(String(key))) addIntegrityProblem(problems, "bad", `Небезопасный ключ файловой системы: ${key}.`, "fs-unsafe-key", key, "security.integrity.fs_unsafe_key", { id: String(key) });
      if (item.id && key && item.id !== key) addIntegrityProblem(problems, "bad", `ID элемента «${item.name || key}» не совпадает с ключом файловой системы.`, "fs-id-key-mismatch", key, "security.integrity.fs_id_key_mismatch", { name: String(item.name || key) });
      if (item.id && ids.has(item.id)) addIntegrityProblem(problems, "bad", `Дубликат ID в файловой системе: ${item.id}.`, "fs-duplicate-id", item.id, "security.integrity.fs_duplicate_id", { id: String(item.id) });
      if (item.id) ids.add(item.id);
      if (!String(item.name || "").trim()) addIntegrityProblem(problems, "warn", `Элемент ${item.id || key} не имеет имени.`, "fs-missing-name", key, "security.integrity.fs_missing_name", { id: String(item.id || key) });
      const parent = item.parent;
      if (parent && !isSafeId(String(parent))) addIntegrityProblem(problems, "bad", `У элемента «${item.name || item.id || key}» небезопасный ID родителя.`, "fs-unsafe-parent", key, "security.integrity.fs_unsafe_parent", { name: String(item.name || item.id || key) });
      const parentOk = parent === LEGACY_DELETED_ROOT || desktopRoots.has(parent) || Boolean((Object.getOwnPropertyDescriptor(fs ?? {}, parent)?.value));
      if (!parentOk) addIntegrityProblem(problems, "warn", `У элемента «${item.name || item.id || key}» битая ссылка на родительскую папку.`, "fs-bad-parent", key, "security.integrity.fs_bad_parent", { name: String(item.name || item.id || key) });
      if (item.deletedAt && item.parent === LEGACY_DELETED_ROOT && !item.originalParent) addIntegrityProblem(problems, "warn", `У старой удалённой записи «${item.name || item.id || key}» нет исходного пути.`, "trash-missing-origin", key, "security.integrity.trash_missing_origin", { name: String(item.name || item.id || key) });
      if (item.type === "tasklist") validateSecurityTaskStore(item, `Список задач «${item.name || item.id || key}»`, problems, { key: "security.integrity.scope_tasklist", params: { name: String(item.name || item.id || key) } });
    });
    return problems;
  }

  function validateSecurityDesktopStores(desktops = [], problems = []) {
    (Array.isArray(desktops) ? desktops : []).forEach((desk, index) => {
      if (desk?.id && !isSafeId(String(desk.id))) addIntegrityProblem(problems, "bad", `Рабочий стол #${index + 1}: небезопасный ID ${desk.id}.`, "desktop-unsafe-id", desk.id, "security.integrity.desktop_unsafe_id", { index: index + 1, id: String(desk.id) });
      validateSecurityTaskStore(desk?.data, `Рабочий стол «${desk?.name || index + 1}»`, problems, { key: "security.integrity.scope_desktop", params: { name: desk?.name ? String(desk.name) : index + 1 } });
      validateSecurityEventStore(desk?.data?.events, `Рабочий стол «${desk?.name || index + 1}»: календарь`, problems, { key: "security.integrity.scope_desktop_calendar", params: { name: desk?.name ? String(desk.name) : index + 1 } });
    });
    return problems;
  }

  function securityIntegritySummary(problems = []) {
    const bad = problems.filter(p => p.level === "bad").length;
    const warn = problems.filter(p => p.level !== "bad").length;
    const status = securityIntegrityStatusText(problems.length, bad, warn);
    const outcome = bad ? "bad" : warn ? "warn" : "ok";
    return { bad, warn, status, outcome, statusKey: problems.length ? "security.check.problems" : "security.check.success", statusParams: { total: problems.length, bad, warn } };
  }

  async function runSecurityIntegrityModel(options = {}) {
    const {
      state = {},
      nativeMode = false,
      readPrimaryStateRecord = async () => null,
      readSmallSettings = () => null,
      readLegacyState = () => null,
      readRestorePoints = async () => [],
      collectSecuritySnapshot = async () => ({}),
      persist = false,
      persistStatus = () => {},
      now = () => Date.now()
    } = options;
    const problems = [];
    try {
      const record = await readPrimaryStateRecord();
      if (!record?.state) addIntegrityProblem(problems, "bad", nativeMode ? "Основная запись ZeTer OS в data/zeter-os-state.json не найдена или пуста." : "Основная запись ZeTer OS в IndexedDB не найдена или пуста.", "primary-missing", "", nativeMode ? "security.integrity.primary_missing_native" : "security.integrity.primary_missing_browser", {});
      else {
        try { JSON.stringify(record.state); }
        catch { addIntegrityProblem(problems, "bad", "Основное состояние ОС невозможно сериализовать для бэкапа.", "primary-json", "", "security.integrity.primary_json", {}); }
      }
    } catch (err) {
      addIntegrityProblem(problems, "bad", `${nativeMode ? "Не удалось прочитать data/zeter-os-state.json" : "Не удалось прочитать основное хранилище IndexedDB"}: ${err?.message || err}.`, "primary-read", "", nativeMode ? "security.integrity.primary_read_native" : "security.integrity.primary_read_browser", { error: String(err?.message || err) });
    }

    try {
      const small = readSmallSettings();
      if (small) JSON.parse(small);
    } catch {
      addIntegrityProblem(problems, "warn", "Служебные маленькие настройки в localStorage повреждены.", "small-settings-json", "", "security.integrity.small_settings_json", {});
    }
    try {
      const legacy = readLegacyState();
      if (legacy) JSON.parse(legacy);
    } catch {
      addIntegrityProblem(problems, "warn", "Старый ключ полного состояния в localStorage повреждён.", "legacy-json", "", "security.integrity.legacy_json", {});
    }

    validateSecurityFileSystem(state.fs, {
      desktopRoots: (state.desktops || []).map(desk => desk?.id).filter(Boolean)
    }, problems);
    validateSecurityTaskStore(state, "Приложение «Задачи»", problems, { key: "security.integrity.scope_tasks" });
    validateSecurityEventStore(state.events, "Календарь", problems, { key: "security.integrity.scope_calendar" });
    validateSecurityDesktopStores(state.desktops, problems);

    let restoreReadResult;
    try {
      const points = await readRestorePoints();
      restoreReadResult = {points};
      points.forEach((point, index) => {
        if (!point?.state || !point.state.fs) addIntegrityProblem(problems, "warn", `Точка восстановления #${index + 1} повреждена или не содержит состояние ОС.`, "restore-bad", point?.id || "", "security.integrity.restore_bad", { index: index + 1 });
      });
    } catch (err) {
      restoreReadResult = {points:[],error:err?.message || String(err)};
      addIntegrityProblem(problems, "warn", `Не удалось прочитать точки восстановления: ${err?.message || err}.`, "restore-read", "", "security.integrity.restore_read", { error: String(err?.message || err) });
    }

    const snapshot = await collectSecuritySnapshot({includeCleanup:false,restoreReadResult});
    if (snapshot.risk?.tone === "bad") addIntegrityProblem(problems, "bad", `Риск переполнения хранилища: ${snapshot.risk.label}. ${snapshot.risk.text}`, "storage-risk", "", "security.integrity.storage_risk", { risk: snapshot.risk.label, detail: snapshot.risk.text }, { risk: { key: snapshot.risk.labelKey }, detail: { key: snapshot.risk.textKey, params: snapshot.risk.textParams } });
    else if (snapshot.risk?.tone === "warn") addIntegrityProblem(problems, "warn", `Риск переполнения хранилища: ${snapshot.risk.label}. ${snapshot.risk.text}`, "storage-risk", "", "security.integrity.storage_risk", { risk: snapshot.risk.label, detail: snapshot.risk.text }, { risk: { key: snapshot.risk.labelKey }, detail: { key: snapshot.risk.textKey, params: snapshot.risk.textParams } });

    const { bad, warn, status, outcome, statusKey, statusParams } = securityIntegritySummary(problems);
    const checkedAt = now();
    if (persist) persistStatus(status, checkedAt, outcome, bad, warn);
    return { problems, bad, warn, status, outcome, checkedAt, statusKey, statusParams };
  }

  function repairSafeSecurityState(targetState, options = {}) {
    const {
      trashRoot = LEGACY_DELETED_ROOT,
      isDesktopRoot = () => false,
      desktopRoot = "desktop",
      uid = prefix => `${prefix}-${Date.now()}`,
      todayISO = () => new Date().toISOString().slice(0, 10),
      normalizeTaskStore = () => {},
      normalizeCalendarStore = () => {},
      normalizeNotificationStore = () => {},
      now = () => Date.now()
    } = options;
    let changed = 0;
    const state = targetState || {};
    const fs = state.fs || {};
    Object.entries(fs).forEach(([key, item]) => {
      if (!item || typeof item !== "object") return;
      if (!item.id) { item.id = key; changed++; }
      if (!String(item.name || "").trim()) { item.name = item.type === "folder" ? "Новая папка" : "Без названия"; changed++; }
      const parent = item.parent;
      const parentOk = parent === trashRoot || isDesktopRoot(parent) || Boolean((Object.getOwnPropertyDescriptor(fs ?? {}, parent)?.value));
      if (!parentOk) { item.parent = item.deletedAt ? trashRoot : desktopRoot; changed++; }
      if (item.deletedAt && item.parent === trashRoot && !item.originalParent) { item.originalParent = desktopRoot; changed++; }
    });

    const fixTask = task => {
      if (!task || typeof task !== "object") return;
      if (!task.id) { task.id = uid("task"); changed++; }
      if (!String(task.title || "").trim()) { task.title = "Без названия"; changed++; }
      task.updatedAt = now();
    };
    (Array.isArray(state.tasks) ? state.tasks : []).forEach(fixTask);
    Object.values(fs).forEach(item => {
      if (item?.type === "tasklist" && Array.isArray(item.tasks)) item.tasks.forEach(fixTask);
    });
    const normalizeStoreAndCount = store => {
      if (!store || typeof store !== "object") return;
      const before = JSON.stringify({ tasks: store.tasks, taskProjects: store.taskProjects, activeTaskProjectId: store.activeTaskProjectId, events: store.events, notifications: store.notifications });
      normalizeTaskStore(store);
      normalizeCalendarStore(store);
      normalizeNotificationStore(store);
      const after = JSON.stringify({ tasks: store.tasks, taskProjects: store.taskProjects, activeTaskProjectId: store.activeTaskProjectId, events: store.events, notifications: store.notifications });
      if (before !== after) changed++;
    };
    normalizeStoreAndCount(state);
    Object.values(fs).forEach(item => {
      if (item?.type === "tasklist") normalizeStoreAndCount(item);
    });
    (state.desktops || []).forEach(desk => normalizeStoreAndCount(desk?.data));

    const fixEvent = event => {
      if (!event || typeof event !== "object") return;
      if (!event.id) { event.id = uid("event"); changed++; }
      if (!String(event.title || "").trim()) { event.title = "Без названия"; changed++; }
      if (!event.date) { event.date = todayISO(); changed++; }
      event.updatedAt = now();
    };
    (Array.isArray(state.events) ? state.events : []).forEach(fixEvent);
    return changed;
  }

  window.ZETER_SECURITY_UTILS = Object.freeze({
    normalizeSecurityMeta,
    securityBackupFileName,
    formatSecurityTime,
    securityStoredIntegrityDisplay,
    securityStatusLabel,
    securityProtectionReadiness,
    securityRiskFromPercent,
    securityStorageRiskModel,
    collectExternalSaveSnapshotModel,
    collectSecuritySnapshotModel,
    addIntegrityProblem,
    validateSecurityTaskStore,
    validateSecurityEventStore,
    validateSecurityFileSystem,
    validateSecurityDesktopStores,
    securityIntegritySummary,
    runSecurityIntegrityModel,
    repairSafeSecurityState
  });
})();
