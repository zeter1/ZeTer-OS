(() => {
  "use strict";

  const assetUtils = window.ZETER_ASSET_UTILS;
  if (!assetUtils) throw new Error("ZeTer OS security protection utils require asset utils.");

  const JOURNAL_LIMIT = 120;
  const ENCRYPTED_MAGIC = "ZETERBAK1\n";
  const ENCRYPTED_FORMAT = "zeter-encrypted-backup";
  const MANIFEST_PATH = "zeter-backup-manifest.json";
  const STATE_PATH = "zeter-os-state.json";
  const DEFAULT_PBKDF2_ITERATIONS = 210000;
  const PROFILE_RULES = Object.freeze({
    standard: Object.freeze({ profile: "standard", label: "Стандартная", autoRestoreHours: 24, restoreLimit: 8, verifiedBackupMaxAgeDays: 7 }),
    enhanced: Object.freeze({ profile: "enhanced", label: "Усиленная", autoRestoreHours: 6, restoreLimit: 12, verifiedBackupMaxAgeDays: 2 }),
    manual: Object.freeze({ profile: "manual", label: "Ручная", autoRestoreHours: 0, restoreLimit: 5, verifiedBackupMaxAgeDays: 30 })
  });

  function protectionText(key, fallback, params = {}) {
    return window.ZETER_LOCALIZATION?.t(key, params) ?? fallback.replace(/\{([a-zA-Z][a-zA-Z0-9_]*)\}/g, (token, name) => Object.hasOwn(params, name) ? String(params[name]) : token);
  }

  // Allowlist for new diagnostic metadata; never infer a key from error text.
  const BACKUP_ERROR_PARAMS = Object.freeze({
    "security.import.workspace.archive_list_invalid": [],
    "security.import.workspace.external_wallpaper": [],
    "security.import.workspace.external_icon": ["label"],
    "security.import.workspace.archive_invalid": ["label"],
    "security.import.workspace.archive_duplicate": ["label"],
    "security.import.workspace.archive_managed_path": ["label"],
    "security.import.workspace.archive_asset_path": ["label"],
    "security.import.task_store.project_start_date": ["label"],
    "security.import.task_store.project_deadline": ["label"],
    "security.import.task_store.project_date_order": ["label"],
    "security.import.task_store.project_color": ["label"],
    "security.import.task_store.project_hide_completed": ["label"],
    "security.import.task_store.category_missing_id": ["label"],
    "security.import.task_store.category_empty_name": ["label"],
    "security.import.task_store.attachments_not_array": ["label"],
    "security.import.task_store.attachment_kind": ["label"],
    "security.import.task_store.attachment_missing_id": ["label"],
    "security.import.fs.invalid_record": ["label"],
    "security.import.fs.id_mismatch": ["label"],
    "security.import.fs.external_path": ["label"],
    "security.import.fs.appearance_invalid": ["label"],
    "security.import.fs.folder_color": ["label"],
    "security.import.fs.appearance_image_invalid": ["label"],
    "security.import.fs.appearance_path": ["label"],
    "security.import.fs.rich_limit": ["label"],
    "security.import.state.invalid": [],
    "security.import.state.missing_fs": [],
    "security.import.state.missing_settings": [],
    "security.import.state.invalid_system_settings": [],
    "security.import.state.invalid_desktops": [],
    "security.import.state.size_limit": ["bytes"],
    "security.import.state.fs_limit": ["count","max"],
    "security.import.calendar.event.end_date": ["label"],
    "security.import.calendar.event.repeat_until": ["label"],
    "security.import.calendar.event.date_order": ["label"],
    "security.import.calendar.event.all_day": ["label"],
    "security.import.calendar.event.repeat_interval": ["label"],
    "security.import.calendar.event.repeat_weekdays": ["label"],
    "security.import.calendar.event.excluded_dates": ["label"],
    "security.import.calendar.event.attachments_invalid": ["label"],
    "security.import.calendar.event.attachment_invalid": ["label"],
    "security.import.calendar.event.category_invalid": ["label","index"],
    "security.import.calendar.categories_invalid": ["calendarLabel"],
    "security.import.calendar.category_id": ["calendarLabel"],
    "security.import.calendar.category_name": ["calendarLabel"],
    "security.import.calendar.category_color": ["calendarLabel"],
    "security.import.calendar.category_description": ["calendarLabel"],
    "security.import.calendar.category_icon": ["calendarLabel"],
    "security.import.file_limit": ["label","bytes","maxBytes"],
    "security.import.state_limit": ["label","bytes"],
    "security.import.invalid_json": ["label"],
    "security.import.encrypted_cancelled": [],
    "security.import.zip_state_missing": [],
    "security.import.array_limit": ["label","count","max"],
    "security.import.long_text": ["label"],
    "security.import.missing_id": ["label"],
    "security.import.invalid_id": ["label"],
    "security.import.invalid_enum": ["label"],
    "security.import.image_limit": ["label"],
    "security.import.image_type": ["label"],
    "security.import.total_image_limit": [],
    "security.import.external_read": [],
    "security.import.archive_images": ["count"],
    "security.import.asset_folder_required": [],
    "security.import.missing_images": ["count"],
    "security.import.safety_failed": [],
    "security.import.readback_failed": [],
    "security.encrypt.crypto_unavailable": [],
    "security.encrypt.decrypt_failed": [],
    "security.encrypt.decrypt_unavailable": [],
    "security.encrypt.invalid_file": [],
    "security.encrypt.invalid_header": [],
    "security.encrypt.required": [],
    "security.encrypt.short": [],
    "security.encrypt.size_mismatch": [],
    "security.encrypt.unsupported_version": [],
    "security.manifest.checksum_mismatch": ["path"],
    "security.manifest.incomplete": [],
    "security.manifest.invalid_entries": [],
    "security.manifest.invalid_json": ["path"],
    "security.manifest.missing_file": ["path"],
    "security.manifest.missing_state": ["path"],
    "security.manifest.no_fs": [],
    "security.manifest.no_settings": [],
    "security.manifest.no_state": [],
    "security.manifest.size_mismatch": ["path"],
    "security.manifest.state_too_large": [],
    "security.manifest.too_large": [],
    "security.manifest.unsupported": [],
    "security.zip.ambiguous": [],
    "security.zip.corrupt_directory": [],
    "security.zip.crc_mismatch": [],
    "security.zip.decompression_unavailable": [],
    "security.zip.duplicate_path": [],
    "security.zip.entry_mismatch": [],
    "security.zip.expanded_limit": [],
    "security.zip.invalid_directory": [],
    "security.zip.invalid_expansion": [],
    "security.zip.invalid_size": [],
    "security.zip.missing_end": [],
    "security.zip.unsafe_path": [],
    "security.zip.unsupported_entry": []
  });

  // Explicit calendar contexts only. Literal labels and user names are never looked up.
  function calendarLabelFields(value) {
    if (typeof value === "string") return value.length <= 800 ? value : undefined;
    if (!value || typeof value !== "object" || Array.isArray(value) || !Object.hasOwn(value, "kind")) return undefined;
    const keys = Object.keys(value);
    if (value.kind === "root" && keys.length === 1) return { kind: "root" };
    if (value.kind === "desktopName" && keys.length === 2 && Object.hasOwn(value, "name") && typeof value.name === "string" && value.name.length <= 800) return { kind: "desktopName", name: value.name };
    if (value.kind === "desktopIndex" && keys.length === 2 && Object.hasOwn(value, "index") && Number.isSafeInteger(value.index) && value.index > 0) return { kind: "desktopIndex", index: value.index };
    return undefined;
  }
  function formatCalendarLabel(value) {
    if (typeof value === "string") return value;
    if (value?.kind === "root") return protectionText("security.import.calendar.label", "Календарь");
    const name = value?.kind === "desktopIndex" ? window.ZETER_LOCALIZATION?.formatNumber(value.index) ?? String(value.index) : String(value?.name ?? "");
    return protectionText("security.import.calendar.desktop_name", "Рабочий стол «{name}»: календарь", { name });
  }

  const FS_LABEL_FIELDS = Object.freeze({
    id: ["security.import.fs.field.id", "{itemLabel}: ID"],
    name: ["security.import.fs.field.name", "{itemLabel}: имя"],
    parent: ["security.import.fs.field.parent", "{itemLabel}: родитель"],
    original_parent: ["security.import.fs.field.original_parent", "{itemLabel}: исходная папка"],
    content: ["security.import.fs.field.content", "{itemLabel}: содержимое"],
    image: ["security.import.fs.field.image", "{itemLabel}: изображение"],
    icon: ["security.import.fs.field.icon", "{itemLabel}: значок"],
    background: ["security.import.fs.field.background", "{itemLabel}: фон папки"],
    rich_image: ["security.import.fs.field.rich_image", "{itemLabel}, картинка {index}"],
  });
  const FS_LABEL_ERROR_KEYS = new Set([
    "security.import.long_text", "security.import.missing_id", "security.import.invalid_id",
    "security.import.image_limit", "security.import.image_type",
    "security.import.fs.id_mismatch",
    "security.import.fs.external_path",
    "security.import.fs.appearance_invalid",
    "security.import.fs.folder_color",
    "security.import.fs.appearance_image_invalid",
    "security.import.fs.appearance_path",
    "security.import.fs.rich_limit",
  ]);
  const FS_LABEL_ONLY_KEYS = new Set([
    "security.import.fs.id_mismatch",
    "security.import.fs.external_path",
    "security.import.fs.appearance_invalid",
    "security.import.fs.folder_color",
    "security.import.fs.appearance_image_invalid",
    "security.import.fs.appearance_path",
    "security.import.fs.rich_limit",
  ]);

  function fsLabelFields(value, bounded = true) {
    if (!value || typeof value !== "object" || Array.isArray(value) ||
        !Object.hasOwn(value, "kind") || !Object.hasOwn(value, "name") ||
        typeof value.name !== "string" || (bounded && value.name.length > 800)) return undefined;
    const keys = Object.keys(value);
    const base = { kind: value.kind, name: value.name };
    if (value.kind === "fsKey") return keys.length === 2 ? base : undefined;
    if (value.kind !== "fsItem") return undefined;
    if (keys.length === 2) return base;
    if (!Object.hasOwn(value, "field") || typeof value.field !== "string" || !Object.hasOwn(FS_LABEL_FIELDS, value.field)) return undefined;
    if (value.field === "rich_image") {
      if (keys.length !== 4 || !Object.hasOwn(value, "index") || !Number.isSafeInteger(value.index) || value.index < 1) return undefined;
      return { ...base, field: value.field, index: value.index };
    }
    return keys.length === 3 ? { ...base, field: value.field } : undefined;
  }

  const TASK_STORE_FIELDS = Object.freeze({
    tasks: ["security.import.task_store.field.tasks", "{storeLabel}: задачи", "array_limit", 0],
    projects: ["security.import.task_store.field.projects", "{storeLabel}: проекты", "array_limit", 0],
    project_id: ["security.import.task_store.field.project_id", "{storeLabel}: ID проекта #{index}", "id", 1],
    project_name: ["security.import.task_store.field.project_name", "{storeLabel}: имя проекта #{index}", "long_text", 1],
    project_description: ["security.import.task_store.field.project_description", "{storeLabel}: описание проекта #{index}", "long_text", 1],
    project_goal: ["security.import.task_store.field.project_goal", "{storeLabel}: цель проекта #{index}", "long_text", 1],
    project_status: ["security.import.task_store.field.project_status", "{storeLabel}: статус проекта", "invalid_enum", 0],
    project_default_view: ["security.import.task_store.field.project_default_view", "{storeLabel}: настройка проекта defaultView", "invalid_enum", 0],
    project_sort_by: ["security.import.task_store.field.project_sort_by", "{storeLabel}: настройка проекта sortBy", "invalid_enum", 0],
    project_default_priority: ["security.import.task_store.field.project_default_priority", "{storeLabel}: настройка проекта defaultPriority", "invalid_enum", 0],
    project_categories: ["security.import.task_store.field.project_categories", "{storeLabel}: категории проекта #{index}", "array_limit", 1],
    category_id: ["security.import.task_store.field.category_id", "{storeLabel}: ID категории задачи", "id", 0],
    category_name: ["security.import.task_store.field.category_name", "{storeLabel}: название категории задачи", "long_text", 0],
    project_attachments: ["security.import.task_store.field.project_attachments", "{storeLabel}: связи проекта #{index}", "array_limit", 1],
    attachment_id: ["security.import.task_store.field.attachment_id", "{storeLabel}: ID связи проекта", "id", 0],
    task_id: ["security.import.task_store.field.task_id", "{storeLabel}: ID задачи #{index}", "id", 1],
    task_project_id: ["security.import.task_store.field.task_project_id", "{storeLabel}: ID проекта задачи #{index}", "id", 1],
    task_category_id: ["security.import.task_store.field.task_category_id", "{storeLabel}: ID категории задачи #{index}", "id", 1],
    task_status: ["security.import.task_store.field.task_status", "{storeLabel}: статус задачи #{index}", "invalid_enum", 1],
    task_priority: ["security.import.task_store.field.task_priority", "{storeLabel}: приоритет задачи #{index}", "invalid_enum", 1],
    task_title: ["security.import.task_store.field.task_title", "{storeLabel}: название задачи #{index}", "long_text", 1],
    task_description: ["security.import.task_store.field.task_description", "{storeLabel}: описание задачи #{index}", "long_text", 1],
    task_tag: ["security.import.task_store.field.task_tag", "{storeLabel}: тег задачи #{index}", "long_text", 1],
    task_checklist: ["security.import.task_store.field.task_checklist", "{storeLabel}: чек-лист задачи #{index}", "array_limit", 1],
    checklist_id: ["security.import.task_store.field.checklist_id", "{storeLabel}: ID подпункта #{index}.{subIndex}", "id", 2],
    checklist_text: ["security.import.task_store.field.checklist_text", "{storeLabel}: текст подпункта #{index}.{subIndex}", "long_text", 2],
  });
  const TASK_STORE_ERRORS = new Set([
    "security.import.task_store.project_start_date",
    "security.import.task_store.project_deadline",
    "security.import.task_store.project_date_order",
    "security.import.task_store.project_color",
    "security.import.task_store.project_hide_completed",
    "security.import.task_store.category_missing_id",
    "security.import.task_store.category_empty_name",
    "security.import.task_store.attachments_not_array",
    "security.import.task_store.attachment_kind",
    "security.import.task_store.attachment_missing_id"
  ]);
  function taskStoreLabelFields(value, bounded = true) {
    if (!value || typeof value !== "object" || Array.isArray(value) ||
        !Object.hasOwn(value, "kind") || value.kind !== "taskStore" || !Object.hasOwn(value, "scope")) return undefined;
    const keys = Object.keys(value);
    const base = { kind: "taskStore", scope: value.scope };
    const positive = n => Number.isSafeInteger(n) && n > 0;
    let size = 2;
    if (value.scope === "fsItem" || value.scope === "desktopName") {
      if (!Object.hasOwn(value, "name") || typeof value.name !== "string" || (bounded && value.name.length > 800)) return undefined;
      base.name = value.name; size++;
    } else if (value.scope === "desktopIndex") {
      if (!Object.hasOwn(value, "index") || !positive(value.index)) return undefined;
      base.index = value.index; size++;
    } else if (value.scope !== "root") return undefined;
    if (!Object.hasOwn(value, "field")) return keys.length === size ? base : undefined;
    if (typeof value.field !== "string" || !Object.hasOwn(TASK_STORE_FIELDS, value.field)) return undefined;
    const count = TASK_STORE_FIELDS[value.field][3];
    base.field = value.field; size++;
    // Desktop index and record index are distinct fields.
    if (count) {
      if (!Object.hasOwn(value, "recordIndex") || !positive(value.recordIndex)) return undefined;
      base.recordIndex = value.recordIndex; size++;
    }
    if (count === 2) {
      if (!Object.hasOwn(value, "subIndex") || !positive(value.subIndex)) return undefined;
      base.subIndex = value.subIndex; size++;
    }
    return keys.length === size ? base : undefined;
  }
  function taskStoreErrorLabel(errorKey, label) {
    if (!label.field) return TASK_STORE_ERRORS.has(errorKey) ? label : undefined;
    const rule = TASK_STORE_FIELDS[label.field][2];
    return (rule === "id" ? ["security.import.missing_id", "security.import.invalid_id"].includes(errorKey) : errorKey === "security.import." + rule) ? label : undefined;
  }
  function formatTaskStoreLabel(value) {
    const l = window.ZETER_LOCALIZATION;
    const number = n => l?.formatNumber(n) ?? String(n);
    const name = value.scope === "desktopIndex" ? number(value.index) : l?.language() === "ar" ? "\u2068" + value.name + "\u2069" : value.name;
    const storeLabel = value.scope === "root" ? protectionText("security.import.task_store.label.root", "Основные задачи") :
      value.scope === "fsItem" ? formatFsLabel({ kind: "fsItem", name: value.name }) :
      protectionText("security.import.task_store.label.desktop", "Рабочий стол «{name}»", { name });
    if (!value.field) return storeLabel;
    const [key, fallback, , count] = TASK_STORE_FIELDS[value.field];
    return protectionText(key, fallback, { storeLabel, index: count ? number(value.recordIndex) : undefined, subIndex: count === 2 ? number(value.subIndex) : undefined });
  }

  const WORKSPACE_LABEL_FIELDS = Object.freeze({
    desktop_list: ["security.import.workspace.desktop_list", "Рабочие столы", "none", ["security.import.array_limit"]],
    archive_list: ["security.import.workspace.archive_list", "Архив рабочих столов", "none", ["security.import.array_limit"]],
    current: ["security.import.workspace.current", "Текущий рабочий стол", "none", ["security.import.missing_id","security.import.invalid_id"]],
    startup: ["security.import.workspace.startup", "Стартовый рабочий стол", "none", ["security.import.missing_id","security.import.invalid_id"]],
    desktop_index: ["security.import.workspace.desktop_index", "Рабочий стол #{index}", "index", ["security.import.workspace.external_icon"]],
    desktop_id: ["security.import.workspace.desktop_id", "{desktop}: ID", "index", ["security.import.long_text","security.import.missing_id","security.import.invalid_id"]],
    desktop_name: ["security.import.workspace.desktop_name", "{desktop}: имя", "index", ["security.import.long_text"]],
    desktop_icon: ["security.import.workspace.desktop_icon", "Иконка рабочего стола #{index}", "index", ["security.import.image_limit","security.import.image_type"]],
    desktop_windows: ["security.import.workspace.desktop_windows", "{desktop}: окна", "nameOrIndex", ["security.import.array_limit"]],
    desktop_stickies: ["security.import.workspace.desktop_stickies", "{desktop}: стикеры", "nameOrIndex", ["security.import.array_limit"]],
    archive_index: ["security.import.workspace.archive_index", "Архив рабочего стола #{index}", "index", ["security.import.workspace.archive_invalid","security.import.workspace.archive_duplicate","security.import.workspace.archive_managed_path","security.import.workspace.archive_asset_path"]],
    archive_id: ["security.import.workspace.archive_id", "{archive}: ID", "index", ["security.import.missing_id","security.import.invalid_id"]],
    archive_date: ["security.import.workspace.archive_date", "{archive}: дата", "index", ["security.import.long_text"]],
    wallpaper_root: ["security.import.workspace.wallpaper_root", "Обои «Основной»", "none", ["security.import.image_limit","security.import.image_type"]],
    wallpaper_default: ["security.import.workspace.wallpaper_default", "Обои «Рабочий стол»", "none", ["security.import.image_limit","security.import.image_type"]],
    wallpaper_name: ["security.import.workspace.wallpaper_name", "Обои «{name}»", "name", ["security.import.image_limit","security.import.image_type"]],
  });
  function workspaceLabelFields(value, bounded = true) {
    if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
    const keys = Reflect.ownKeys(value);
    const descriptors = Object.getOwnPropertyDescriptors(value);
    if (!keys.every(key => typeof key === "string" && descriptors[key].enumerable && Object.hasOwn(descriptors[key], "value"))) return undefined;
    const kind = descriptors.kind?.value, field = descriptors.field?.value;
    if (!Object.hasOwn(descriptors, "kind") || kind !== "workspaceStructure" || !Object.hasOwn(descriptors, "field") || typeof field !== "string" || !Object.hasOwn(WORKSPACE_LABEL_FIELDS, field)) return undefined;
    const shape = WORKSPACE_LABEL_FIELDS[field][2];
    const base = { kind, field };
    if (shape === "none") return keys.length === 2 ? base : undefined;
    if (keys.length !== 3) return undefined;
    const name = descriptors.name?.value, index = descriptors.index?.value;
    if ((shape === "name" || shape === "nameOrIndex") && Object.hasOwn(descriptors, "name") && typeof name === "string" && (!bounded || name.length <= 800)) return { ...base, name };
    if ((shape === "index" || shape === "nameOrIndex") && Object.hasOwn(descriptors, "index") && Number.isSafeInteger(index) && index > 0) return { ...base, index };
    return undefined;
  }
  function formatWorkspaceLabel(value) {
    const l = window.ZETER_LOCALIZATION;
    const number = n => l?.formatNumber(n) ?? String(n);
    const literal = s => l?.language() === "ar" ? "\u2068" + s + "\u2069" : s;
    const [key, fallback, shape] = WORKSPACE_LABEL_FIELDS[value.field];
    const index = Object.hasOwn(value, "index") ? number(value.index) : undefined;
    const name = Object.hasOwn(value, "name") ? literal(value.name) : index;
    const desktop = shape === "nameOrIndex" ? protectionText("security.import.task_store.label.desktop", "Рабочий стол «{name}»", { name }) : value.field === "desktop_id" || value.field === "desktop_name" ? protectionText("security.import.workspace.desktop_index", "Рабочий стол #{index}", { index }) : undefined;
    const archive = value.field === "archive_id" || value.field === "archive_date" ? protectionText("security.import.workspace.archive_index", "Архив рабочего стола #{index}", { index }) : undefined;
    return protectionText(key, fallback, { index, name, desktop, archive });
  }

  function backupLabelFields(errorKey, value) {
    const workspaceLabel = workspaceLabelFields(value);
    if (workspaceLabel) return WORKSPACE_LABEL_FIELDS[workspaceLabel.field][3].includes(errorKey) ? workspaceLabel : undefined;
    const taskLabel = taskStoreLabelFields(value);
    if (taskLabel) return taskStoreErrorLabel(errorKey, taskLabel);
    if (typeof value === "string") return !errorKey.startsWith("security.import.workspace.") && !FS_LABEL_ONLY_KEYS.has(errorKey) && value.length <= 800 ? value : undefined;
    if (!FS_LABEL_ERROR_KEYS.has(errorKey)) return undefined;
    const label = fsLabelFields(value);
    if (!label) return undefined;
    if (FS_LABEL_ONLY_KEYS.has(errorKey)) return label.kind === "fsItem" && !Object.hasOwn(label, "field") ? label : undefined;
    if (errorKey === "security.import.long_text") return label.kind === "fsItem" && ["id", "name", "parent", "content"].includes(label.field) ? label : undefined;
    if (["security.import.missing_id", "security.import.invalid_id"].includes(errorKey)) return label.kind === "fsKey" || (label.kind === "fsItem" && ["id", "parent", "original_parent"].includes(label.field)) ? label : undefined;
    if (["security.import.image_limit", "security.import.image_type"].includes(errorKey)) return label.kind === "fsItem" && ["image", "icon", "background", "rich_image"].includes(label.field) ? label : undefined;
    return undefined;
  }

  function formatFsLabel(value) {
    const name = window.ZETER_LOCALIZATION?.language() === "ar" ? "\u2068" + value.name + "\u2069" : value.name;
    if (value.kind === "fsKey") return protectionText("security.import.fs.label.key", "Ключ файловой системы «{name}»", { name });
    const itemLabel = protectionText("security.import.fs.label.item", "Элемент «{name}»", { name });
    if (!Object.hasOwn(value, "field")) return itemLabel;
    const [key, fallback] = FS_LABEL_FIELDS[value.field];
    const index = value.field === "rich_image" ? window.ZETER_LOCALIZATION?.formatNumber(value.index) ?? String(value.index) : undefined;
    return protectionText(key, fallback, { itemLabel, index });
  }

  // Event import metadata is separate from the accepted calendar-category contract.
  const CALENDAR_EVENT_FIELDS = Object.freeze({
    events: [null, null, "array_limit", false],
    id: ["security.import.calendar.event_field.id", "{calendarLabel}: ID события #{index}", "id", true],
    title: ["security.import.calendar.event_field.title", "{calendarLabel}: название события #{index}", "long_text", true],
    location: ["security.import.calendar.event_field.location", "{calendarLabel}: место события #{index}", "long_text", true],
    description: ["security.import.calendar.event_field.description", "{calendarLabel}: описание события #{index}", "long_text", true],
    task_link: ["security.import.calendar.event_field.task_link", "{calendarLabel}: связь события (taskId)", "id", true],
    project_link: ["security.import.calendar.event_field.project_link", "{calendarLabel}: связь события (projectId)", "id", true],
    project_name: ["security.import.calendar.event_field.project_name", "{calendarLabel}: имя проекта события #{index}", "long_text", true],
    attachment_id: ["security.import.calendar.event_field.attachment_id", "{calendarLabel}: ID вложения события", "id", true],
    repeat: ["security.import.calendar.event_field.repeat", "{calendarLabel}: повтор события #{index}", "invalid_enum", true],
    reminder: ["security.import.calendar.event_field.reminder", "{calendarLabel}: напоминание события #{index}", "invalid_enum", true],
    reminder_notified: ["security.import.calendar.event_field.reminder_notified", "{calendarLabel}: отметка напоминания события #{index}", "long_text", true],
    end_date: [null, null, "security.import.calendar.event.end_date", true],
    repeat_until: [null, null, "security.import.calendar.event.repeat_until", true],
    date_order: [null, null, "security.import.calendar.event.date_order", true],
    all_day: [null, null, "security.import.calendar.event.all_day", true],
    repeat_interval: [null, null, "security.import.calendar.event.repeat_interval", true],
    repeat_weekdays: [null, null, "security.import.calendar.event.repeat_weekdays", true],
    excluded_dates: [null, null, "security.import.calendar.event.excluded_dates", true],
    attachments_invalid: [null, null, "security.import.calendar.event.attachments_invalid", true],
    attachment_invalid: [null, null, "security.import.calendar.event.attachment_invalid", true],
    category_invalid: [null, null, "security.import.calendar.event.category_invalid", true],
  });
  function ownEventData(value) {
    if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
    const keys = Reflect.ownKeys(value), descriptors = Object.getOwnPropertyDescriptors(value);
    if (!keys.every(key => typeof key === "string" && descriptors[key].enumerable && Object.hasOwn(descriptors[key], "value"))) return undefined;
    for (const key in value) if (!Object.hasOwn(value, key)) return undefined;
    return Object.fromEntries(keys.map(key => [key, descriptors[key].value]));
  }
  function exactEventFields(value, keys) {
    return value && Reflect.ownKeys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
  }
  function calendarEventLabelFields(value, bounded = true) {
    const data = ownEventData(value);
    if (!data || !Object.hasOwn(data, "kind") || data.kind !== "calendarEvent" ||
        !Object.hasOwn(data, "scope") || !Object.hasOwn(data, "field") ||
        typeof data.field !== "string" || !Object.hasOwn(CALENDAR_EVENT_FIELDS, data.field)) return undefined;
    const keys = ["kind", "scope", "field"];
    const positive = n => Number.isSafeInteger(n) && n > 0;
    if (data.scope === "desktopName") {
      if (!Object.hasOwn(data, "name") || typeof data.name !== "string" || (bounded && data.name.length > 800)) return undefined;
      keys.push("name");
    } else if (data.scope === "desktopIndex") {
      if (!Object.hasOwn(data, "index") || !positive(data.index)) return undefined;
      keys.push("index");
    } else if (data.scope !== "root") return undefined;
    if (CALENDAR_EVENT_FIELDS[data.field][3]) {
      if (!Object.hasOwn(data, "recordIndex") || !positive(data.recordIndex)) return undefined;
      keys.push("recordIndex");
    }
    return exactEventFields(data, keys) ? data : undefined;
  }
  function calendarEventErrorFields(message, key, params, keys) {
    const outer = ownEventData(message), data = ownEventData(params);
    if (!exactEventFields(outer, ["key", "params"]) || !exactEventFields(data, keys)) return undefined;
    const label = calendarEventLabelFields(data.label);
    if (!label) return undefined;
    const rule = CALENDAR_EVENT_FIELDS[label.field][2];
    const valid = rule === "id" ? ["security.import.missing_id", "security.import.invalid_id"].includes(key) :
      key === (rule.startsWith("security.") ? rule : "security.import." + rule);
    if (!valid) return undefined;
    if (label.field === "events" &&
        (!Number.isSafeInteger(data.count) || !Number.isSafeInteger(data.max) || data.max < 1 || data.count <= data.max)) return undefined;
    if (label.field === "category_invalid" && data.index !== label.recordIndex) return undefined;
    return { key, params: { ...data, label } };
  }
  function formatCalendarEventLabel(value) {
    const l = window.ZETER_LOCALIZATION;
    const number = n => l?.formatNumber(n) ?? String(n);
    const name = value.scope === "desktopIndex" ? number(value.index) :
      l?.language() === "ar" ? "\u2068" + value.name + "\u2069" : value.name;
    const calendarLabel = value.scope === "root" ? protectionText("security.import.calendar.label", "Календарь") :
      protectionText("security.import.calendar.desktop_name", "Рабочий стол «{name}»: календарь", { name });
    const [key, fallback] = CALENDAR_EVENT_FIELDS[value.field];
    return key ? protectionText(key, fallback, { calendarLabel, index: number(value.recordIndex) }) : calendarLabel;
  }

  function backupErrorFields(message) {
    if (!message || typeof message !== "object") return undefined;
    const keyDescriptor = Object.getOwnPropertyDescriptor(message, "key"), paramsDescriptor = Object.getOwnPropertyDescriptor(message, "params");
    // Never invoke accessors in diagnostic metadata, including a forged discriminator.
    if (!keyDescriptor || !Object.hasOwn(keyDescriptor, "value") || !paramsDescriptor || !Object.hasOwn(paramsDescriptor, "value")) return undefined;
    const errorKey = keyDescriptor.value;
    if (typeof errorKey !== "string" || !Object.hasOwn(BACKUP_ERROR_PARAMS, errorKey)) return undefined;
    const keys = BACKUP_ERROR_PARAMS[errorKey], params = paramsDescriptor.value;
    if (!params || typeof params !== "object" || Array.isArray(params) || Object.keys(params).length !== keys.length) return undefined;
    const labelDescriptor = Object.getOwnPropertyDescriptor(params, "label");
    if (labelDescriptor && !Object.hasOwn(labelDescriptor, "value")) return undefined;
    const labelValue = labelDescriptor?.value;
    const kindDescriptor = labelValue && typeof labelValue === "object" ? Object.getOwnPropertyDescriptor(labelValue, "kind") : undefined;
    if (kindDescriptor && !Object.hasOwn(kindDescriptor, "value")) return undefined;
    if (errorKey.startsWith("security.import.calendar.event.") || kindDescriptor?.value === "calendarEvent") {
      return calendarEventErrorFields(message, errorKey, params, keys);
    }
    const workspace = (typeof message.key === "string" && message.key.startsWith("security.import.workspace.")) ||
      (labelValue && typeof labelValue === "object" && Object.getOwnPropertyDescriptor(labelValue, "kind")?.value === "workspaceStructure");
    if (workspace) {
      const ownData = (object, key) => {
        const descriptor = Object.getOwnPropertyDescriptor(object, key);
        return descriptor?.enumerable && Object.hasOwn(descriptor, "value");
      };
      if (Reflect.ownKeys(message).length !== 2 || !ownData(message, "key") || !ownData(message, "params") || Reflect.ownKeys(params).length !== keys.length || !keys.every(key => ownData(params, key))) return undefined;
    }
    if (!keys.every(key => Object.hasOwn(params, key) && (key === "calendarLabel" ? calendarLabelFields(params[key]) !== undefined : key === "label" ? backupLabelFields(message.key, params[key]) !== undefined : key === "path" ? typeof params[key] === "string" && params[key].length <= 800 : Number.isSafeInteger(params[key]) && params[key] >= 0))) return undefined;
    return { key: message.key, params: Object.fromEntries(keys.map(key => [key, key === "calendarLabel" ? calendarLabelFields(params[key]) : key === "label" ? backupLabelFields(message.key, params[key]) : params[key]])) };
  }

  function formatBackupErrorParams(params) {
    const localizer = window.ZETER_LOCALIZATION;
    return Object.fromEntries(Object.entries(params).map(([key,value]) => {
      if (key === "calendarLabel") return [key, formatCalendarLabel(value)];
      if (key === "label") {
        const eventLabel = calendarEventLabelFields(value, false);
        if (eventLabel) return [key, formatCalendarEventLabel(eventLabel)];
        const workspaceLabel = workspaceLabelFields(value, false);
        if (workspaceLabel) return [key, formatWorkspaceLabel(workspaceLabel)];
        const taskLabel = taskStoreLabelFields(value, false);
        if (taskLabel) return [key, formatTaskStoreLabel(taskLabel)];
        const label = fsLabelFields(value, false);
        if (label) return [key, formatFsLabel(label)];
      }
      if (typeof value !== "number") return [key,value];
      if (!["bytes", "maxBytes"].includes(key)) return [key, localizer?.formatNumber(value) ?? String(value)];
      if (!localizer || !Number.isFinite(value)) return [key, window.ZETER_CORE_UTILS?.bytesToHuman?.(value) ?? String(value)];
      const units = ["byte", "kilobyte", "megabyte", "gigabyte", "terabyte"];
      let amount = Math.max(0,value), index = 0;
      while (amount >= 1024 && index < units.length - 1) { amount /= 1024; index++; }
      const digits = index && amount < 10 ? 1 : 0;
      return [key,new Intl.NumberFormat(localizer.language(), {style:"unit",unit:units[index],unitDisplay:"short",minimumFractionDigits:digits,maximumFractionDigits:digits}).format(amount)];
    }));
  }

  function localizedBackupError(message) {
    const valid = backupErrorFields(message);
    return valid && window.ZETER_LOCALIZATION?.t(valid.key, formatBackupErrorParams(valid.params));
  }

  function backupError(key, fallback, params = {}) {
    const error = new Error(protectionText(key, fallback, formatBackupErrorParams(params)));
    const message = backupErrorFields({ key, params });
    if (message) error.zeterMessage = message;
    return error;
  }

  function journalErrorFields(message) {
    const errorMessage = backupErrorFields(message);
    return errorMessage ? { errorMessage } : {};
  }

  function clampInt(value, min, max, fallback) {
    const parsed = Math.floor(Number(value));
    return Number.isFinite(parsed) ? Math.min(max, Math.max(min, parsed)) : fallback;
  }

  function normalizeProtectionPolicy(policy = {}) {
    const profile = Object.hasOwn(PROFILE_RULES, policy?.profile) ? policy.profile : "standard";
    const defaults = PROFILE_RULES[profile];
    return {
      profile,
      autoRestoreHours: clampInt(policy?.autoRestoreHours, 0, 24 * 30, defaults.autoRestoreHours),
      restoreLimit: clampInt(policy?.restoreLimit, 1, 12, defaults.restoreLimit),
      verifiedBackupMaxAgeDays: clampInt(policy?.verifiedBackupMaxAgeDays, 1, 365, defaults.verifiedBackupMaxAgeDays)
    };
  }

  function protectionProfile(profile = "standard") {
    return PROFILE_RULES[profile] || PROFILE_RULES.standard;
  }

  // Only new, explicitly versioned events may carry bounded translation data.
  // Never infer a translation from a legacy title or a user-supplied string.
  // Only newly created, explicitly tagged system names can be translated.
  // Never infer a name from its text or the point's reason.
  function restorePointNameFields(point) {
    if (point?.nameVersion !== 1) return {};
    const kind = point.nameKind;
    if (kind === "reset") {
      return ["settings", "workspace", "full"].includes(point.nameScope)
        ? { nameVersion: 1, nameKind: kind, nameScope: point.nameScope } : {};
    }
    return ["automatic", "safety", "selective", "restore", "import", "cleanup", "fix"].includes(kind)
      ? { nameVersion: 1, nameKind: kind } : {};
  }

  function journalMessageFields(entry) {
    if (entry?.messageVersion !== 1) return {};
    const p = entry.messageParams;
    if (!p || typeof p !== "object") return {};
    const count = value => Number.isSafeInteger(value) && value >= 0;
    let messageParams;
    if (entry.type === "integrity" && count(p.bad) && count(p.warn) && count(p.bad + p.warn)) {
      messageParams = { bad: p.bad, warn: p.warn };
    } else if (entry.type === "integrity-fix" && count(p.total) && typeof p.name === "string") {
      messageParams = { total: p.total, name: p.name.slice(0, 160), ...restorePointNameFields(p) };
    } else if (entry.type === "cleanup" && [p.keys, p.caches, p.databases, p.freedBytes].every(count)) {
      messageParams = { keys: p.keys, caches: p.caches, databases: p.databases, freedBytes: p.freedBytes };
    } else if (entry.type === "reset" && ["settings", "workspace", "full"].includes(p.scope)) {
      messageParams = { scope: p.scope };
    } else if (entry.type === "import" && p.outcome === "success" && typeof p.name === "string" && typeof p.encrypted === "boolean" && typeof p.verified === "boolean") {
      messageParams = { outcome: p.outcome, name: p.name.slice(0, 800), encrypted: p.encrypted, verified: p.verified };
    } else if (entry.type === "import" && ["rolled-back", "failed"].includes(p.outcome)) {
      messageParams = { outcome: p.outcome, ...journalErrorFields(p.errorMessage) };
    } else if (entry.type === "encrypted-backup" && typeof p.name === "string" && count(p.sizeBytes)) {
      messageParams = { name: p.name.slice(0, 800), sizeBytes: p.sizeBytes };
    } else if (entry.type === "recovery-test" && p.outcome === "verified" && count(p.count) && count(p.sizeBytes)) {
      messageParams = { outcome: p.outcome, count: p.count, sizeBytes: p.sizeBytes };
    } else if (entry.type === "recovery-test" && ["invalid-zip", "failed"].includes(p.outcome)) {
      messageParams = { outcome: p.outcome, ...(p.outcome === "failed" ? journalErrorFields(p.errorMessage) : {}) };
    } else if (entry.type === "backup" && ["manual", "pre-reset", "pre-cleanup"].includes(p.source) && typeof p.name === "string" && count(p.sizeBytes)) {
      messageParams = { source: p.source, name: p.name.slice(0, 800), sizeBytes: p.sizeBytes };
    } else if (typeof p.name === "string") {
      const nameFields = { name: p.name.slice(0, 800), ...restorePointNameFields(p) };
      if (["restore-point", "restore-export"].includes(entry.type) && count(p.sizeBytes)) {
        messageParams = { ...nameFields, sizeBytes: p.sizeBytes };
      } else if (entry.type === "restore-delete") {
        messageParams = nameFields;
      } else if (entry.type === "restore" && count(p.createdAt) && p.createdAt <= 8640000000000000) {
        messageParams = { ...nameFields, createdAt: p.createdAt };
      }
    }
    return messageParams ? { messageVersion: 1, messageParams } : {};
  }

  function normalizeJournal(entries = []) {
    return (Array.isArray(entries) ? entries : [])
      .filter(entry => entry && typeof entry === "object")
      .map(entry => ({
        id: String(entry.id || `security-${Number(entry.at || Date.now())}`),
        at: Number(entry.at || 0),
        type: String(entry.type || "system").slice(0, 60),
        tone: ["ok", "warn", "bad", "info"].includes(entry.tone) ? entry.tone : "info",
        title: String(entry.title || "Событие защиты").slice(0, 180),
        detail: String(entry.detail || "").slice(0, 800),
        code: String(entry.code || "").slice(0, 100),
        ...journalMessageFields(entry)
      }))
      .sort((a, b) => b.at - a.at)
      .slice(0, JOURNAL_LIMIT);
  }

  function recordSecurityEvent(meta = {}, event = {}, now = () => Date.now()) {
    const at = Number(event.at || now());
    const entry = {
      id: String(event.id || `security-${at}-${Math.random().toString(36).slice(2, 8)}`),
      at,
      type: event.type || "system",
      tone: event.tone || "info",
      title: event.title || "Событие защиты",
      detail: event.detail || "",
      code: event.code || "",
      ...journalMessageFields(event)
    };
    meta.journal = normalizeJournal([entry, ...(meta.journal || [])]);
    return meta.journal[0];
  }

  function stateSummary(state = {}) {
    const desktops = Array.isArray(state.desktops) ? state.desktops : [];
    const fs = state.fs && typeof state.fs === "object" ? Object.values(state.fs) : [];
    const desktopStores = desktops.map(desk => desk?.data || {});
    const countAll = key => (Array.isArray(state[key]) ? state[key].length : 0) + desktopStores.reduce((sum, store) => sum + (Array.isArray(store[key]) ? store[key].length : 0), 0);
    return {
      desktops: desktops.length,
      files: fs.length,
      folders: fs.filter(item => item?.type === "folder").length,
      notes: fs.filter(item => ["note", "text", "markdown"].includes(item?.type)).length,
      tables: fs.filter(item => item?.type === "table").length,
      images: fs.filter(item => item?.type === "image").length,
      tasks: countAll("tasks"),
      events: countAll("events"),
      notifications: countAll("notifications")
    };
  }

  function compareStateSummaries(current = {}, incoming = {}) {
    const keys = ["desktops", "files", "folders", "notes", "tables", "images", "tasks", "events", "notifications"];
    return keys.map(key => ({ key, current: Number(current[key] || 0), incoming: Number(incoming[key] || 0), delta: Number(incoming[key] || 0) - Number(current[key] || 0) }));
  }

  async function toBytes(value) {
    if (value instanceof Uint8Array) return value;
    if (value instanceof ArrayBuffer) return new Uint8Array(value);
    if (ArrayBuffer.isView(value)) return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
    if (value && typeof value.arrayBuffer === "function") return new Uint8Array(await value.arrayBuffer());
    return new TextEncoder().encode(String(value ?? ""));
  }

  function hex(bytes) {
    return [...bytes].map(value => value.toString(16).padStart(2, "0")).join("");
  }

  async function checksum(value, options = {}) {
    const bytes = await toBytes(value);
    const cryptoRef = options.crypto || globalThis.crypto;
    if (cryptoRef?.subtle?.digest) {
      const digest = await cryptoRef.subtle.digest("SHA-256", bytes);
      return { algorithm: "SHA-256", value: hex(new Uint8Array(digest)) };
    }
    const crc = assetUtils.crc32(bytes) >>> 0;
    return { algorithm: "CRC32", value: crc.toString(16).padStart(8, "0") };
  }

  async function verifyChecksum(value, expected = {}, options = {}) {
    const bytes = await toBytes(value);
    if (expected.algorithm === "CRC32") {
      return (assetUtils.crc32(bytes) >>> 0).toString(16).padStart(8, "0") === expected.value;
    }
    const actual = await checksum(bytes, options);
    return actual.algorithm === expected.algorithm && actual.value === expected.value;
  }

  async function createBackupManifest(entries = [], metadata = {}, options = {}) {
    const files = [];
    for (const entry of entries) {
      const bytes = await toBytes(entry.blob);
      const digest = await checksum(bytes, options);
      files.push({ path: String(entry.path || ""), bytes: bytes.byteLength, ...digest });
    }
    return {
      app: "ZeTer OS",
      format: "zeter-backup-manifest",
      formatVersion: 1,
      createdAt: metadata.createdAt || new Date().toISOString(),
      osVersion: metadata.osVersion || "",
      versionNumber: Number(metadata.versionNumber || 0),
      backupMode: metadata.backupMode || "zip-with-readable-folders",
      stateSummary: metadata.stateSummary || {},
      files
    };
  }

  function parseJsonBytes(bytes, label) {
    try { return JSON.parse(new TextDecoder().decode(bytes)); }
    catch { throw backupError("security.manifest.invalid_json", "{path} содержит повреждённый JSON.", { path: label }); }
  }

  function validateBackupStatePayload(payload = {}) {
    const state = payload?.state || payload;
    if (!state || typeof state !== "object" || Array.isArray(state)) throw backupError("security.manifest.no_state", "В бэкапе нет состояния ZeTer OS.");
    if (!state.fs || typeof state.fs !== "object" || Array.isArray(state.fs)) throw backupError("security.manifest.no_fs", "В бэкапе нет файловой системы ZeTer OS.");
    if (!state.settings || typeof state.settings !== "object" || Array.isArray(state.settings)) throw backupError("security.manifest.no_settings", "В бэкапе нет настроек ZeTer OS.");
    return state;
  }

  async function verifyBackupEntries(entries, options = {}) {
    const stateBytes = entries.get(STATE_PATH) || entries.get(`backup/${STATE_PATH}`);
    if (!stateBytes) throw backupError("security.manifest.missing_state", "В бэкапе не найден {path}.", { path: STATE_PATH });
    if (stateBytes.byteLength > (window.ZETER_OS_CONFIG?.BACKUP_IMPORT_MAX_STATE_BYTES || 50 * 1024 * 1024)) throw backupError("security.manifest.state_too_large", "Состояние в архиве превышает допустимый размер 50 МБ.");
    const payload = parseJsonBytes(stateBytes, STATE_PATH);
    const state = validateBackupStatePayload(payload);
    const manifestBytes = entries.get(MANIFEST_PATH);
    if (manifestBytes?.byteLength > 2 * 1024 * 1024) throw backupError("security.manifest.too_large", "Манифест архива превышает допустимый размер.");
    if (!manifestBytes) {
      return { ok: true, verified: false, legacy: true, status: "Совместимый старый бэкап без манифеста", payload, state, summary: stateSummary(state), manifest: null };
    }

    const manifest = parseJsonBytes(manifestBytes, MANIFEST_PATH);
    if (manifest?.format !== "zeter-backup-manifest" || Number(manifest?.formatVersion) !== 1 || !Array.isArray(manifest.files)) {
      throw backupError("security.manifest.unsupported", "Манифест бэкапа имеет неподдерживаемый формат.");
    }
    const declared = new Set();
    const statePath = entries.has(STATE_PATH) ? STATE_PATH : `backup/${STATE_PATH}`;
    for (const expected of manifest.files) {
      if (!expected || typeof expected.path !== "string" || declared.has(expected.path) || expected.path === MANIFEST_PATH || !Number.isSafeInteger(expected.bytes) || expected.bytes < 0) throw backupError("security.manifest.invalid_entries", "Манифест содержит неверный или повторяющийся состав.");
      declared.add(expected.path);
      const bytes = entries.get(expected.path);
      if (!bytes) throw backupError("security.manifest.missing_file", "В бэкапе отсутствует файл из манифеста: {path}.", { path: expected.path });
      if (Number(expected.bytes) !== bytes.byteLength) throw backupError("security.manifest.size_mismatch", "Размер файла {path} не совпадает с манифестом.", { path: expected.path });
      if (!(await verifyChecksum(bytes, expected, options))) throw backupError("security.manifest.checksum_mismatch", "Контрольная сумма файла {path} не совпадает.", { path: expected.path });
    }
    if (!declared.has(statePath) || [...entries.keys()].some(path => path !== MANIFEST_PATH && !declared.has(path))) throw backupError("security.manifest.incomplete", "Манифест не покрывает полный состав архива.");
    return { ok: true, verified: true, legacy: false, status: "Манифест и контрольные суммы проверены", payload, state, summary: stateSummary(state), manifest };
  }

  async function verifyBackupBlob(blob, options = {}) {
    const entries = await (options.readStoredZipEntries || assetUtils.readStoredZipEntries)(await blob.arrayBuffer());
    return verifyBackupEntries(entries, options);
  }

  function bytesToBase64(bytes) {
    let binary = "";
    const chunk = 0x8000;
    for (let offset = 0; offset < bytes.length; offset += chunk) binary += String.fromCharCode(...bytes.subarray(offset, offset + chunk));
    return btoa(binary);
  }

  function base64ToBytes(value) {
    const binary = atob(String(value || ""));
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
    return bytes;
  }

  function encryptedBackupSupported(cryptoRef = globalThis.crypto) {
    return Boolean(cryptoRef?.subtle?.importKey && cryptoRef?.getRandomValues);
  }

  async function deriveEncryptionKey(passphrase, salt, iterations, cryptoRef) {
    const material = await cryptoRef.subtle.importKey("raw", new TextEncoder().encode(passphrase), "PBKDF2", false, ["deriveKey"]);
    return cryptoRef.subtle.deriveKey(
      { name: "PBKDF2", salt, iterations, hash: "SHA-256" },
      material,
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"]
    );
  }

  async function encryptBackupBlob(blob, passphrase, options = {}) {
    const password = String(passphrase || "");
    if (password.length < 8) throw backupError("security.encrypt.short", "Парольная фраза должна содержать не менее 8 символов.");
    const cryptoRef = options.crypto || globalThis.crypto;
    if (!encryptedBackupSupported(cryptoRef)) throw backupError("security.encrypt.crypto_unavailable", "Шифрование недоступно в этом браузере. Используй актуальный Edge, Chrome или запуск через Python.");
    const salt = cryptoRef.getRandomValues(new Uint8Array(16));
    const iv = cryptoRef.getRandomValues(new Uint8Array(12));
    const iterations = clampInt(options.iterations, 10000, 1000000, DEFAULT_PBKDF2_ITERATIONS);
    const header = {
      format: ENCRYPTED_FORMAT,
      formatVersion: 1,
      createdAt: new Date().toISOString(),
      originalName: String(options.originalName || "ZeTer_OS_backup.zip").slice(0, 240),
      originalBytes: Number(blob?.size || 0),
      cipher: "AES-256-GCM",
      kdf: "PBKDF2-SHA-256",
      iterations,
      salt: bytesToBase64(salt),
      iv: bytesToBase64(iv)
    };
    const headerBytes = new TextEncoder().encode(JSON.stringify(header));
    const key = await deriveEncryptionKey(password, salt, iterations, cryptoRef);
    const encrypted = await cryptoRef.subtle.encrypt({ name: "AES-GCM", iv, additionalData: headerBytes }, key, await blob.arrayBuffer());
    const magic = new TextEncoder().encode(ENCRYPTED_MAGIC);
    const length = new Uint8Array(4);
    new DataView(length.buffer).setUint32(0, headerBytes.byteLength, true);
    return new Blob([magic, length, headerBytes, encrypted], { type: "application/x-zeter-backup" });
  }

  async function decryptBackupBlob(source, passphrase, options = {}) {
    const password = String(passphrase || "");
    if (!password) throw backupError("security.encrypt.required", "Для зашифрованного бэкапа нужна парольная фраза.");
    const cryptoRef = options.crypto || globalThis.crypto;
    if (!encryptedBackupSupported(cryptoRef)) throw backupError("security.encrypt.decrypt_unavailable", "Расшифровка недоступна в этом браузере.");
    const bytes = await toBytes(source);
    const magicBytes = new TextEncoder().encode(ENCRYPTED_MAGIC);
    if (bytes.byteLength < magicBytes.byteLength + 5 || !magicBytes.every((value, index) => bytes[index] === value)) throw backupError("security.encrypt.invalid_file", "Файл не является зашифрованным бэкапом ZeTer OS.");
    const headerLength = new DataView(bytes.buffer, bytes.byteOffset + magicBytes.byteLength, 4).getUint32(0, true);
    if (headerLength < 20 || headerLength > 64 * 1024 || magicBytes.byteLength + 4 + headerLength >= bytes.byteLength) throw backupError("security.encrypt.invalid_header", "Заголовок зашифрованного бэкапа повреждён.");
    const headerStart = magicBytes.byteLength + 4;
    const headerBytes = bytes.slice(headerStart, headerStart + headerLength);
    let header;
    try { header = JSON.parse(new TextDecoder().decode(headerBytes)); }
    catch { throw backupError("security.encrypt.invalid_header", "Заголовок зашифрованного бэкапа повреждён."); }
    if (header?.format !== ENCRYPTED_FORMAT || Number(header?.formatVersion) !== 1) throw backupError("security.encrypt.unsupported_version", "Версия зашифрованного бэкапа не поддерживается.");
    const salt = base64ToBytes(header.salt);
    const iv = base64ToBytes(header.iv);
    const key = await deriveEncryptionKey(password, salt, clampInt(header.iterations, 10000, 1000000, DEFAULT_PBKDF2_ITERATIONS), cryptoRef);
    let decrypted;
    try {
      decrypted = await cryptoRef.subtle.decrypt({ name: "AES-GCM", iv, additionalData: headerBytes }, key, bytes.slice(headerStart + headerLength));
    } catch {
      throw backupError("security.encrypt.decrypt_failed", "Не удалось расшифровать бэкап. Проверь парольную фразу и целостность файла.");
    }
    if (Number(header.originalBytes || 0) && decrypted.byteLength !== Number(header.originalBytes)) throw backupError("security.encrypt.size_mismatch", "Размер расшифрованного архива не совпадает.");
    const blob = new Blob([decrypted], { type: "application/zip" });
    return { blob, header };
  }

  function isEncryptedBackupFile(file) {
    return /\.zeterbak$/i.test(file?.name || "") || file?.type === "application/x-zeter-backup";
  }

  function describeRestorePoint(point = {}) {
    const summary = point.summary && typeof point.summary === "object" ? point.summary : stateSummary(point.state || {});
    return {
      id: String(point.id || ""),
      name: String(point.name || "Точка восстановления"),
      reason: String(point.reason || "manual"),
      createdAt: Number(point.createdAt || 0),
      osVersion: String(point.osVersion || ""),
      sizeBytes: Number(point.sizeBytes || 0),
      verified: point.verified !== false,
      summary
    };
  }

  window.ZETER_SECURITY_PROTECTION_UTILS = Object.freeze({
    JOURNAL_LIMIT,
    MANIFEST_PATH,
    STATE_PATH,
    PROFILE_RULES,
    normalizeProtectionPolicy,
    protectionProfile,
    normalizeJournal,
    recordSecurityEvent,
    stateSummary,
    compareStateSummaries,
    checksum,
    createBackupManifest,
    validateBackupStatePayload,
    verifyBackupEntries,
    verifyBackupBlob,
    encryptedBackupSupported,
    encryptBackupBlob,
    decryptBackupBlob,
    isEncryptedBackupFile,
    describeRestorePoint,
    restorePointNameFields,
    backupError,
    backupErrorFields,
    localizedBackupError
  });
})();
