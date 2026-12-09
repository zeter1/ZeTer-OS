(() => {
  "use strict";

  const config = window.ZETER_OS_CONFIG;
  const coreUtils = window.ZETER_CORE_UTILS;
  const assetUtils = window.ZETER_ASSET_UTILS;
  const importUtils = window.ZETER_IMPORT_UTILS;
  const dataNormalizers = window.ZETER_DATA_NORMALIZERS;
  const richTextUtils = window.ZETER_RICH_TEXT_UTILS;
  const itemCustomizationUtils = window.ZETER_ITEM_CUSTOMIZATION_UTILS;

  if (!config || !coreUtils || !assetUtils || !importUtils || !dataNormalizers || !richTextUtils || !itemCustomizationUtils) {
    throw new Error("ZeTer OS state import validator requires core modules.");
  }

  const {
    BACKUP_IMPORT_MAX_STATE_BYTES,
    BACKUP_IMPORT_MAX_FS_ITEMS,
    BACKUP_IMPORT_MAX_DESKTOPS,
    BACKUP_IMPORT_MAX_TEXT_CHARS,
    BACKUP_IMPORT_MAX_DATA_URL_CHARS,
    BACKUP_IMPORT_MAX_TASK_CHECKLIST_ITEMS,
    BACKUP_IMPORT_MAX_TASK_PROJECTS,
    BACKUP_IMPORT_MAX_TASKS,
    CALENDAR_MAX_EVENTS,
    NOTIFICATION_MAX_ITEMS,
    OPEN_WINDOWS_MAX
  } = config;

  const CALENDAR_CATEGORY_IDS = new Set(config.CALENDAR_CATEGORY_IDS || []);
  const CALENDAR_REPEAT_IDS = new Set(config.CALENDAR_REPEAT_IDS || []);
  const CALENDAR_REMINDER_IDS = new Set(config.CALENDAR_REMINDER_IDS || []);
  const AUTOMATION_TYPE_IDS = new Set([
    "weekly", "daily", "monthly", "event_before", "event_relative", "file_added",
    "task_completed", "task_overdue", "note_created", "note_changed", "event_created", "startup"
  ]);
  const AUTOMATION_CONDITION_IDS = new Set([
    "file_name_contains", "file_extension", "file_size", "file_source_folder",
    "event_title_contains", "event_category", "event_datetime", "object_exists",
    "task_title_contains", "task_project", "task_status", "note_name_contains", "note_content_contains"
  ]);
  const AUTOMATION_ACTION_IDS = new Set(["notify", "create_note", "move_file", "link_objects"]);
  const AUTOMATION_CONDITION_MODE_IDS = new Set(["all", "any"]);
  const AUTOMATION_ERROR_POLICY_IDS = new Set(["stop", "continue"]);
  const AUTOMATION_COLLISION_POLICY_IDS = new Set(["skip", "rename", "replace"]);
  const AUTOMATION_HISTORY_STATUS_IDS = new Set(["success", "skipped", "warning", "error"]);
  const AUTOMATION_QUEUE_STATUS_IDS = new Set(["pending", "retry"]);
  const OBJECT_LINK_ENDPOINT_KIND_IDS = new Set(["fs", "event"]);
  const AUTOMATION_MAX_ITEMS = 1000;
  const AUTOMATION_MAX_CONDITIONS = 20;
  const AUTOMATION_MAX_ACTIONS = 20;
  const AUTOMATION_QUEUE_MAX_ITEMS = 500;
  const AUTOMATION_HISTORY_MAX_ITEMS = 200;
  const AUTOMATION_CHECKPOINT_MAX_ITEMS = 500;
  const AUTOMATION_KNOWN_FILE_MAX_ITEMS = 5000;
  const OBJECT_LINK_MAX_ITEMS = 5000;

  const { byteSize } = coreUtils;
  const { isExternalAssetPath } = assetUtils;
  const {
    validateImportArrayLimit,
    validateImportString,
    validateImportSafeId,
    validateImportEnum,
    validateImportDataImage
  } = importUtils;
  const {
    TASK_TITLE_MAX_CHARS,
    TASK_TAG_MAX_CHARS,
    TASK_CHECKLIST_TEXT_MAX_CHARS
  } = dataNormalizers;
  const { cleanRichHtml } = richTextUtils;
  const { isItemAssetPath } = itemCustomizationUtils;

  const structureLabel = (field, extra = {}) => ({ kind: "workspaceStructure", field, ...extra });
  const desktopStructureLabel = (field, name, index) => structureLabel(field, name ? { name: `${name}` } : { index });
  const structureError = (key, fallback, label) => window.ZETER_SECURITY_PROTECTION_UTILS.backupError(key, fallback, label ? { label } : {});

  function collectVisualSettingsHolders(target = {}) {
    const holders = [];
    if (target?.settings) holders.push({ settings: target.settings, desktopId: "desktop", title: "Основной", labelField: "wallpaper_root" });
    (target?.desktops || []).forEach(desk => {
      if (desk?.data?.settings) {
        let title;
        holders.push({
          settings: desk.data.settings,
          desktopId: desk.id || "desktop",
          title: (title = desk.name || desk.id) || "Рабочий стол",
          labelField: title ? "wallpaper_name" : "wallpaper_default"
        });
      }
    });
    return holders;
  }

  function sanitizeImportedRichContent(item, label, usage, context) {
    if (typeof item.richContent !== "string") return;
    if (item.richContent.length > BACKUP_IMPORT_MAX_TEXT_CHARS + BACKUP_IMPORT_MAX_DATA_URL_CHARS) {
      if (context) throw window.ZETER_SECURITY_PROTECTION_UTILS.backupError("security.import.fs.rich_limit", "{label}: HTML-документ слишком большой.", { label: context });
      throw new Error(`${label}: HTML-документ слишком большой.`);
    }
    item.richContent = cleanRichHtml(item.richContent);
    const box = document.createElement("div");
    box.innerHTML = item.richContent;
    [...box.querySelectorAll("img")].forEach((img, index) => {
      const src = img.getAttribute("src") || "";
      if (isExternalAssetPath(src)) return;
      validateImportDataImage(src, context ? { ...context, field: "rich_image", index: index + 1 } : `${label}, картинка ${index + 1}`, usage);
    });
    item.richContent = box.innerHTML;
  }

  function validateImportedTaskStore(store, label, context) {
    const field = (field, fallback, index, subIndex) => context ? {
      ...context, field, ...(index === undefined ? {} : { recordIndex: index }), ...(subIndex === undefined ? {} : { subIndex })
    } : fallback;
    const failure = (key, fallback) => window.ZETER_SECURITY_PROTECTION_UTILS.backupError(key, fallback, { label: context || label });
    validateImportArrayLimit(store?.tasks, field("tasks", `${label}: задачи`), BACKUP_IMPORT_MAX_TASKS);
    validateImportArrayLimit(store?.taskProjects, field("projects", `${label}: проекты`), BACKUP_IMPORT_MAX_TASK_PROJECTS);
    (Array.isArray(store?.taskProjects) ? store.taskProjects : []).forEach((project, index) => {
      if (project?.id) validateImportSafeId(project.id, field("project_id", `${label}: ID проекта #${index + 1}`, index + 1));
      validateImportString(project?.name, field("project_name", `${label}: имя проекта #${index + 1}`, index + 1), 160);
      validateImportString(project?.description, field("project_description", `${label}: описание проекта #${index + 1}`, index + 1), 2000);
      validateImportString(project?.goal, field("project_goal", `${label}: цель проекта #${index + 1}`, index + 1), 1000);
      if (project?.status !== undefined) validateImportEnum(project.status, new Set(["planned", "active", "paused", "completed"]), field("project_status", `${label}: статус проекта`));
      for (const key of ["startDate", "deadline"]) if (project?.[key] !== undefined && project[key] !== "" && !dataNormalizers.isCalendarDate(project[key])) throw (key === "startDate" ? failure("security.import.task_store.project_start_date", "{label}: неверная дата проекта startDate.") : failure("security.import.task_store.project_deadline", "{label}: неверная дата проекта deadline."));
      if (project?.startDate && project?.deadline && project.startDate > project.deadline) throw failure("security.import.task_store.project_date_order", "{label}: срок проекта раньше даты начала.");
      if (project?.color !== undefined && !["default", "blue", "green", "orange", "pink", "purple"].includes(project.color) && !(typeof project.color === "string" && /^#[0-9a-fA-F]{6}$/.test(project.color))) throw failure("security.import.task_store.project_color", "{label}: неверный цвет проекта.");
      for (const [key, values] of Object.entries({ defaultView: ["overview", "board", "list"], sortBy: ["created", "due", "priority", "title"], defaultPriority: ["low", "medium", "high"] })) {
        if (project?.[key] !== undefined) validateImportEnum(project[key], new Set(values), field(({ defaultView: "project_default_view", sortBy: "project_sort_by", defaultPriority: "project_default_priority" })[key], `${label}: настройка проекта ${key}`));
      }
      if (project?.hideCompleted !== undefined && typeof project.hideCompleted !== "boolean") throw failure("security.import.task_store.project_hide_completed", "{label}: настройка скрытия выполненных задач должна быть логическим значением.");
      validateImportArrayLimit(project?.categories, field("project_categories", `${label}: категории проекта #${index + 1}`, index + 1), 200);
      (project?.categories || []).forEach(category => {
        if (!category?.id) throw failure("security.import.task_store.category_missing_id", "{label}: отсутствует ID категории задачи.");
        validateImportSafeId(category.id, field("category_id", `${label}: ID категории задачи`));
        validateImportString(category.name, field("category_name", `${label}: название категории задачи`), 160);
        if (typeof category.name !== "string" || !category.name.trim()) throw failure("security.import.task_store.category_empty_name", "{label}: пустое название категории задачи.");
      });
      if (project?.attachments !== undefined) {
        if (!Array.isArray(project.attachments)) throw failure("security.import.task_store.attachments_not_array", "{label}: связи проекта должны быть массивом.");
        validateImportArrayLimit(project.attachments, field("project_attachments", `${label}: связи проекта #${index + 1}`, index + 1), 200);
        project.attachments.forEach(ref => {
          if (!ref || typeof ref !== "object" || !["fs", "event"].includes(ref.kind)) throw failure("security.import.task_store.attachment_kind", "{label}: неверный тип связи проекта.");
          if (!ref.id) throw failure("security.import.task_store.attachment_missing_id", "{label}: отсутствует ID связи проекта.");
          validateImportSafeId(ref.id, field("attachment_id", `${label}: ID связи проекта`));
        });
      }
    });
    (Array.isArray(store?.tasks) ? store.tasks : []).forEach((task, index) => {
      if (task?.id) validateImportSafeId(task.id, field("task_id", `${label}: ID задачи #${index + 1}`, index + 1));
      if (task?.projectId) validateImportSafeId(task.projectId, field("task_project_id", `${label}: ID проекта задачи #${index + 1}`, index + 1));
      if (task?.categoryId) validateImportSafeId(task.categoryId, field("task_category_id", `${label}: ID категории задачи #${index + 1}`, index + 1));
      validateImportEnum(task?.status || "todo", new Set(["todo", "doing", "review", "done"]), field("task_status", `${label}: статус задачи #${index + 1}`, index + 1));
      validateImportEnum(task?.priority || "medium", new Set(["low", "medium", "high"]), field("task_priority", `${label}: приоритет задачи #${index + 1}`, index + 1));
      validateImportString(task?.title, field("task_title", `${label}: название задачи #${index + 1}`, index + 1), TASK_TITLE_MAX_CHARS);
      validateImportString(task?.description, field("task_description", `${label}: описание задачи #${index + 1}`, index + 1));
      validateImportString(task?.tag, field("task_tag", `${label}: тег задачи #${index + 1}`, index + 1), TASK_TAG_MAX_CHARS);
      validateImportArrayLimit(task?.checklist, field("task_checklist", `${label}: чек-лист задачи #${index + 1}`, index + 1), BACKUP_IMPORT_MAX_TASK_CHECKLIST_ITEMS);
      (Array.isArray(task?.checklist) ? task.checklist : []).forEach((sub, subIndex) => {
        if (sub?.id) validateImportSafeId(sub.id, field("checklist_id", `${label}: ID подпункта #${index + 1}.${subIndex + 1}`, index + 1, subIndex + 1));
        validateImportString(sub?.text, field("checklist_text", `${label}: текст подпункта #${index + 1}.${subIndex + 1}`, index + 1, subIndex + 1), TASK_CHECKLIST_TEXT_MAX_CHARS);
      });
    });
  }

  function validateImportedEvents(events, label, context = undefined) {
    const field = (field, fallback, recordIndex) => context ? { ...context, field, ...(recordIndex === undefined ? {} : { recordIndex }) } : fallback;
    const failure = (key, fallback, recordIndex) => {
      if (!context) return new Error(fallback.replace(/\{(label|index)\}/g, (_, name) => name === "label" ? `${label}` : String(recordIndex)));
      const params = { label: field(key.slice("security.import.calendar.event.".length), label, recordIndex) };
      if (key === "security.import.calendar.event.category_invalid") params.index = recordIndex;
      return window.ZETER_SECURITY_PROTECTION_UTILS.backupError(key, fallback, params);
    };
    validateImportArrayLimit(events, field("events", label), CALENDAR_MAX_EVENTS);
    (Array.isArray(events) ? events : []).forEach((event, index) => {
      if (event?.id) validateImportSafeId(event.id, field("id", `${label}: ID события #${index + 1}`, index + 1));
      validateImportString(event?.title, field("title", `${label}: название события #${index + 1}`, index + 1), 500);
      validateImportString(event?.location, field("location", `${label}: место события #${index + 1}`, index + 1), 500);
      validateImportString(event?.description, field("description", `${label}: описание события #${index + 1}`, index + 1));
      for (const key of ["endDate", "repeatUntil"]) {
        if (event?.[key] !== undefined && event[key] !== "" && !dataNormalizers.isCalendarDate(event[key])) throw (key === "endDate" ? failure("security.import.calendar.event.end_date", "{label}: неверная дата события (endDate).", index + 1) : failure("security.import.calendar.event.repeat_until", "{label}: неверная дата события (repeatUntil).", index + 1));
      }
      if (event?.endDate && dataNormalizers.isCalendarDate(event.date) && event.endDate < event.date) throw failure("security.import.calendar.event.date_order", "{label}: окончание события раньше начала.", index + 1);
      if (event?.allDay !== undefined && typeof event.allDay !== "boolean") throw failure("security.import.calendar.event.all_day", "{label}: признак «Весь день» должен быть логическим значением.", index + 1);
      if (event?.repeatInterval !== undefined && (!Number.isInteger(event.repeatInterval) || event.repeatInterval < 1 || event.repeatInterval > 365)) throw failure("security.import.calendar.event.repeat_interval", "{label}: неверный интервал повторения.", index + 1);
      if (event?.repeatWeekdays !== undefined && (!Array.isArray(event.repeatWeekdays) || event.repeatWeekdays.length > 7 || event.repeatWeekdays.some(day => !Number.isInteger(day) || day < 0 || day > 6))) throw failure("security.import.calendar.event.repeat_weekdays", "{label}: неверные дни недели повторения.", index + 1);
      if (event?.excludedDates !== undefined && (!Array.isArray(event.excludedDates) || event.excludedDates.length > 1000 || event.excludedDates.some(date => !dataNormalizers.isCalendarDate(date)))) throw failure("security.import.calendar.event.excluded_dates", "{label}: неверные исключения повторения.", index + 1);
      for (const key of ["taskId", "projectId"]) if (event?.[key]) validateImportSafeId(event[key], field(key === "taskId" ? "task_link" : "project_link", `${label}: связь события (${key})`, index + 1));
      validateImportString(event?.projectName, field("project_name", `${label}: имя проекта события #${index + 1}`, index + 1), 160);
      if (event?.attachments !== undefined) {
        if (!Array.isArray(event.attachments) || event.attachments.length > 200) throw failure("security.import.calendar.event.attachments_invalid", "{label}: неверный список вложений события.", index + 1);
        event.attachments.forEach(ref => {
          if (!ref || typeof ref !== "object" || ref.kind !== "fs" || typeof ref.id !== "string" || !ref.id) throw failure("security.import.calendar.event.attachment_invalid", "{label}: неверное вложение события.", index + 1);
          validateImportSafeId(ref.id, field("attachment_id", `${label}: ID вложения события`, index + 1));
        });
      }
      if (event?.category && !CALENDAR_CATEGORY_IDS.has(event.category) && !(typeof event.category === "string" && /^calcat_[A-Za-z0-9_-]{1,180}$/.test(event.category))) throw failure("security.import.calendar.event.category_invalid", "{label}: неверная категория события #{index}.", index + 1);
      if (event?.repeat) validateImportEnum(event.repeat, CALENDAR_REPEAT_IDS, field("repeat", `${label}: повтор события #${index + 1}`, index + 1));
      if (event?.reminder) validateImportEnum(String(event.reminder), CALENDAR_REMINDER_IDS, field("reminder", `${label}: напоминание события #${index + 1}`, index + 1));
      validateImportString(event?.reminderNotifiedOccurrence, field("reminder_notified", `${label}: отметка напоминания события #${index + 1}`, index + 1), 80);
    });
  }

  function validateImportedCalendarCategories(categories, label) {
    if (categories === undefined) return;
    const calendarLabel = typeof label === "object" && label ? label : String(label);
    const error = (key, fallback) => window.ZETER_SECURITY_PROTECTION_UTILS.backupError(key, fallback, { calendarLabel });
    if (!Array.isArray(categories) || categories.length > 100) throw error("security.import.calendar.categories_invalid", "{calendarLabel}: неверный список категорий календаря.");
    const seen = new Set();
    for (const category of categories) {
      if (!category || typeof category !== "object" || typeof category.id !== "string" || !/^calcat_[A-Za-z0-9_-]{1,180}$/.test(category.id) || seen.has(category.id)) throw error("security.import.calendar.category_id", "{calendarLabel}: неверный или повторный ID категории календаря.");
      if (typeof category.name !== "string" || !category.name.trim() || category.name.length > 80) throw error("security.import.calendar.category_name", "{calendarLabel}: название категории должно содержать от 1 до 80 символов.");
      if (category.color !== undefined && (typeof category.color !== "string" || !/^#[0-9a-f]{6}$/i.test(category.color))) throw error("security.import.calendar.category_color", "{calendarLabel}: неверный цвет категории календаря.");
      if (typeof category.description === "string" && category.description.length > 1000) throw error("security.import.calendar.category_description", "{calendarLabel}: описание категории календаря: слишком длинный текст.");
      if (category.icon !== undefined && !dataNormalizers.CALENDAR_CATEGORY_ICONS.includes(category.icon)) throw error("security.import.calendar.category_icon", "{calendarLabel}: неверный значок категории календаря.");
      seen.add(category.id);
    }
  }

  function validateImportedNotifications(notifications, label) {
    validateImportArrayLimit(notifications, label, NOTIFICATION_MAX_ITEMS);
    (Array.isArray(notifications) ? notifications : []).forEach((notification, index) => {
      if (notification?.id) validateImportSafeId(notification.id, `${label}: ID уведомления #${index + 1}`);
      validateImportString(notification?.title, `${label}: заголовок уведомления #${index + 1}`, 500);
      validateImportString(notification?.text, `${label}: текст уведомления #${index + 1}`, 1000);
      if (notification?.taskId) validateImportSafeId(notification.taskId, `${label}: ID задачи уведомления #${index + 1}`);
      if (notification?.taskProjectId) validateImportSafeId(notification.taskProjectId, `${label}: ID проекта уведомления #${index + 1}`);
      if (notification?.taskListItemId) validateImportSafeId(notification.taskListItemId, `${label}: ID списка задач уведомления #${index + 1}`);
      if (notification?.calendarEventId) validateImportSafeId(notification.calendarEventId, `${label}: ID события уведомления #${index + 1}`);
      validateImportString(notification?.calendarDate, `${label}: дата события уведомления #${index + 1}`, 10);
      const linkedObjectKind = String(notification?.linkedObjectKind || "").trim();
      const linkedObjectId = String(notification?.linkedObjectId || "").trim();
      if (linkedObjectKind || linkedObjectId) {
        validateImportEnum(linkedObjectKind, OBJECT_LINK_ENDPOINT_KIND_IDS, `${label}: тип связанного объекта #${index + 1}`);
        validateImportSafeId(linkedObjectId, `${label}: ID связанного объекта #${index + 1}`);
      }
      validateImportString(notification?.linkedEventDate, `${label}: дата связанного события #${index + 1}`, 10);
    });
  }

  function assertImportInteger(value, min, max, label) {
    if (!Number.isInteger(value) || value < min || value > max) throw new Error(`${label}: значение вне диапазона.`);
  }

  function validateAutomationReference(ref, label) {
    if (!ref || typeof ref !== "object" || Array.isArray(ref)) throw new Error(`${label}: повреждена ссылка на объект.`);
    validateImportEnum(ref.mode || "trigger", new Set(["trigger", "selected", "previous_note"]), `${label}: режим ссылки`);
    if (ref.mode === "selected") {
      validateImportEnum(ref.kind, new Set(["fs", "event", "task"]), `${label}: тип объекта`);
      validateImportSafeId(ref.id, `${label}: ID объекта`);
    }
  }

  function validateAutomationAction(action, automation, label) {
    if (!action || typeof action !== "object" || Array.isArray(action)) throw new Error(`${label}: повреждено действие.`);
    if (action.id) validateImportSafeId(action.id, `${label}: ID действия`);
    validateImportEnum(action.type, AUTOMATION_ACTION_IDS, `${label}: тип действия`);
    validateImportEnum(action.onError || "stop", AUTOMATION_ERROR_POLICY_IDS, `${label}: поведение при ошибке`);
    if (action.type === "move_file" && automation.type !== "file_added") {
      throw new Error(`${label}: перемещение файла допустимо только для триггера добавления файла.`);
    }
    if (action.type === "notify") {
      validateImportString(action.title, `${label}: заголовок уведомления`, 160);
      validateImportString(action.text, `${label}: текст уведомления`, 1000);
      return;
    }
    if (action.type === "create_note") {
      validateImportString(action.name, `${label}: имя заметки`, 300);
      validateImportString(action.content, `${label}: текст заметки`);
      if (action.parentId) validateImportSafeId(action.parentId, `${label}: папка заметки`);
      return;
    }
    if (action.type === "move_file") {
      validateImportSafeId(action.targetFolderId, `${label}: целевая папка`);
      validateImportEnum(action.collisionPolicy || "skip", AUTOMATION_COLLISION_POLICY_IDS, `${label}: политика совпадения имён`);
      if (action.replaceAcknowledged != null && typeof action.replaceAcknowledged !== "boolean") {
        throw new Error(`${label}: подтверждение замены должно быть логическим.`);
      }
      return;
    }
    validateAutomationReference(action.left || { mode: "trigger" }, `${label}: левый объект`);
    validateAutomationReference(action.right, `${label}: правый объект`);
    validateImportString(action.label, `${label}: подпись связи`, 160);
  }

  function validateAutomationCategoryId(id, label, optional = false) {
    if (optional && (id == null || id === "")) return;
    if (typeof id !== "string" || id !== id.trim()) throw new Error(`${label}: ID категории должен быть строкой без пробелов по краям.`);
    validateImportSafeId(id, label);
  }

  function validateImportedAutomationCategories(categories, label) {
    validateImportArrayLimit(categories, label, 200);
    const ids = new Set();
    (categories || []).forEach(category => {
      if (!category || typeof category !== "object" || Array.isArray(category)) throw new Error(`${label}: повреждена категория.`);
      if (typeof category.name !== "string") throw new Error(`${label}: название категории должно быть текстом.`);
      validateAutomationCategoryId(category.id, `${label}: ID`);
      validateImportString(category.name, `${label}: название`, 160);
      if (!String(category.name || "").trim() || ids.has(category.id)) throw new Error(`${label}: пустое имя или повтор ID.`);
      ids.add(category.id);
    });
  }

  function validateImportedAutomations(automations, label) {
    validateImportArrayLimit(automations, label, AUTOMATION_MAX_ITEMS);
    (Array.isArray(automations) ? automations : []).forEach((automation, index) => {
      const automationLabel = `${label}: автоматизация #${index + 1}`;
      if (!automation || typeof automation !== "object" || Array.isArray(automation)) throw new Error(`${automationLabel} повреждена.`);
      validateImportSafeId(automation.id, `${automationLabel}: ID`);
      validateAutomationCategoryId(automation.categoryId, `${automationLabel}: категория`, true);
      validateImportString(automation.name, `${automationLabel}: имя`, 160);
      validateImportEnum(automation.type, AUTOMATION_TYPE_IDS, `${automationLabel}: тип`);
      if (automation.condition != null && automation.condition !== "always") throw new Error(`${automationLabel}: legacy-условие недопустимо.`);
      validateImportEnum(automation.conditionMode || "all", AUTOMATION_CONDITION_MODE_IDS, `${automationLabel}: режим условий`);
      validateImportString(automation.lastRunKey, `${automationLabel}: ключ запуска`, 220);
      validateImportString(automation.pausedReason, `${automationLabel}: причина паузы`, 160);
      validateImportString(automation.lastError, `${automationLabel}: последняя ошибка`, 500);
      if (automation.enabled != null && typeof automation.enabled !== "boolean") throw new Error(`${automationLabel}: флаг должен быть логическим.`);

      if (["weekly", "daily", "monthly"].includes(automation.type)) {
        validateImportString(automation.time, `${automationLabel}: время`, 5);
        if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(String(automation.time || ""))) throw new Error(`${automationLabel}: некорректное время.`);
      }
      if (automation.type === "weekly") assertImportInteger(automation.weekday, 0, 6, `${automationLabel}: день недели`);
      if (automation.type === "monthly") assertImportInteger(automation.monthday, 1, 31, `${automationLabel}: день месяца`);
      if (["event_before", "event_relative"].includes(automation.type)) validateImportSafeId(automation.eventId, `${automationLabel}: ID события`);
      if (automation.type === "event_before") assertImportInteger(automation.minutesBefore, 0, 7 * 24 * 60, `${automationLabel}: интервал до события`);
      if (automation.type === "event_relative") assertImportInteger(automation.offsetMinutes, -7 * 24 * 60, 7 * 24 * 60, `${automationLabel}: смещение события`);
      if (automation.folderId) validateImportSafeId(automation.folderId, `${automationLabel}: ID папки`);
      if (automation.projectId) validateImportSafeId(automation.projectId, `${automationLabel}: ID проекта`);
      if (automation.noteFolderId) validateImportSafeId(automation.noteFolderId, `${automationLabel}: ID папки заметок`);

      validateImportArrayLimit(automation.conditions, `${automationLabel}: условия`, AUTOMATION_MAX_CONDITIONS);
      (Array.isArray(automation.conditions) ? automation.conditions : []).forEach((condition, conditionIndex) => {
        const conditionLabel = `${automationLabel}: условие #${conditionIndex + 1}`;
        if (!condition || typeof condition !== "object" || Array.isArray(condition)) throw new Error(`${conditionLabel} повреждено.`);
        if (condition.id) validateImportSafeId(condition.id, `${conditionLabel}: ID`);
        validateImportEnum(condition.type, AUTOMATION_CONDITION_IDS, `${conditionLabel}: тип`);
        validateImportString(condition.value, `${conditionLabel}: значение`, 500);
        if (condition.type === "file_size" && (!Number.isFinite(Number(condition.number ?? condition.value)) || Number(condition.number ?? condition.value) < 0)) {
          throw new Error(`${conditionLabel}: размер файла должен быть неотрицательным числом.`);
        }
        if (["file_source_folder", "task_project"].includes(condition.type) && condition.value) validateImportSafeId(condition.value, `${conditionLabel}: ID`);
        if (condition.type === "object_exists" && condition.mode === "selected") {
          validateImportEnum(condition.kind, new Set(["fs", "event", "task"]), `${conditionLabel}: тип объекта`);
          validateImportSafeId(condition.value, `${conditionLabel}: ID объекта`);
        }
      });

      const actions = Array.isArray(automation.actions) && automation.actions.length ? automation.actions : [automation.action];
      validateImportArrayLimit(actions, `${automationLabel}: действия`, AUTOMATION_MAX_ACTIONS);
      if (!actions.length || !actions[0]) throw new Error(`${automationLabel}: отсутствует действие.`);
      actions.forEach((action, actionIndex) => validateAutomationAction(action, automation, `${automationLabel}: действие #${actionIndex + 1}`));
    });
  }

  function validateAutomationActionResults(results, label) {
    validateImportArrayLimit(results, label, AUTOMATION_MAX_ACTIONS);
    (Array.isArray(results) ? results : []).forEach((result, index) => {
      if (!result || typeof result !== "object" || Array.isArray(result)) throw new Error(`${label}: повреждён результат #${index + 1}.`);
      validateImportSafeId(result.actionId, `${label}: ID действия #${index + 1}`);
      validateImportEnum(result.actionType, AUTOMATION_ACTION_IDS, `${label}: тип действия #${index + 1}`);
      validateImportEnum(result.status, AUTOMATION_HISTORY_STATUS_IDS, `${label}: статус #${index + 1}`);
      validateImportString(result.message, `${label}: сообщение #${index + 1}`, 500);
      if (result.objectId) validateImportSafeId(result.objectId, `${label}: ID объекта #${index + 1}`);
    });
  }

  function validateImportedAutomationRuntime(runtime, label) {
    if (runtime == null) return;
    if (!runtime || typeof runtime !== "object" || Array.isArray(runtime)) throw new Error(`${label}: повреждено состояние выполнения.`);
    if (runtime.paused != null && typeof runtime.paused !== "boolean") throw new Error(`${label}: общая пауза должна быть логической.`);
    if (runtime.baselineSeeded != null && typeof runtime.baselineSeeded !== "boolean") throw new Error(`${label}: флаг baseline должен быть логическим.`);
    validateImportArrayLimit(runtime.knownFileIds, `${label}: известные файлы`, AUTOMATION_KNOWN_FILE_MAX_ITEMS);
    (Array.isArray(runtime.knownFileIds) ? runtime.knownFileIds : []).forEach((id, index) => validateImportSafeId(id, `${label}: ID известного файла #${index + 1}`));
    validateImportArrayLimit(runtime.queue, `${label}: очередь`, AUTOMATION_QUEUE_MAX_ITEMS);
    (Array.isArray(runtime.queue) ? runtime.queue : []).forEach((entry, index) => {
      const entryLabel = `${label}: очередь #${index + 1}`;
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) throw new Error(`${entryLabel} повреждена.`);
      validateImportSafeId(entry.id, `${entryLabel}: ID`);
      validateImportSafeId(entry.automationId, `${entryLabel}: ID автоматизации`);
      validateImportString(entry.runKey, `${entryLabel}: ключ запуска`, 220);
      validateImportEnum(entry.triggerType, AUTOMATION_TYPE_IDS, `${entryLabel}: триггер`);
      validateImportEnum(entry.status || "pending", AUTOMATION_QUEUE_STATUS_IDS, `${entryLabel}: статус`);
      if (entry.triggerId) validateImportSafeId(entry.triggerId, `${entryLabel}: ID объекта`);
      assertImportInteger(entry.attempts || 0, 0, 5, `${entryLabel}: число попыток`);
      assertImportInteger(entry.chainDepth || 0, 0, 9, `${entryLabel}: глубина цепочки`);
      validateImportArrayLimit(entry.chainAutomationIds, `${entryLabel}: цепочка`, 9);
    });
    validateImportArrayLimit(runtime.history, `${label}: история`, AUTOMATION_HISTORY_MAX_ITEMS);
    (Array.isArray(runtime.history) ? runtime.history : []).forEach((entry, index) => {
      const entryLabel = `${label}: история #${index + 1}`;
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) throw new Error(`${entryLabel} повреждена.`);
      validateImportSafeId(entry.id, `${entryLabel}: ID`);
      if (entry.automationId) validateImportSafeId(entry.automationId, `${entryLabel}: ID автоматизации`);
      validateAutomationCategoryId(entry.categoryId, `${entryLabel}: категория`, true);
      validateImportEnum(entry.status, AUTOMATION_HISTORY_STATUS_IDS, `${entryLabel}: статус`);
      validateImportString(entry.message, `${entryLabel}: сообщение`, 500);
      validateAutomationActionResults(entry.actionResults, `${entryLabel}: результаты действий`);
    });
    validateImportArrayLimit(runtime.checkpoints, `${label}: checkpoints`, AUTOMATION_CHECKPOINT_MAX_ITEMS);
    (Array.isArray(runtime.checkpoints) ? runtime.checkpoints : []).forEach((entry, index) => {
      const entryLabel = `${label}: checkpoint #${index + 1}`;
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) throw new Error(`${entryLabel} повреждён.`);
      validateImportSafeId(entry.id, `${entryLabel}: ID`);
      validateImportSafeId(entry.queueId, `${entryLabel}: ID очереди`);
      validateImportArrayLimit(entry.completedActionIds, `${entryLabel}: выполненные действия`, AUTOMATION_MAX_ACTIONS);
      validateAutomationActionResults(entry.actionResults, `${entryLabel}: результаты действий`);
    });
    validateImportArrayLimit(runtime.rateLog, `${label}: журнал частоты`, 30);
  }

  function validateImportedObjectLinks(objectLinks, label) {
    validateImportArrayLimit(objectLinks, label, OBJECT_LINK_MAX_ITEMS);
    (Array.isArray(objectLinks) ? objectLinks : []).forEach((link, index) => {
      if (!link || typeof link !== "object" || Array.isArray(link)) {
        throw new Error(`${label}: повреждена связь #${index + 1}.`);
      }
      validateImportSafeId(link.id, `${label}: ID связи #${index + 1}`);
      validateImportString(link.label, `${label}: подпись связи #${index + 1}`, 160);
      const endpoints = [link.a || link.from || link.source, link.b || link.to || link.target];
      endpoints.forEach((endpoint, endpointIndex) => {
        if (!endpoint || typeof endpoint !== "object" || Array.isArray(endpoint)) {
          throw new Error(`${label}: повреждена сторона ${endpointIndex + 1} связи #${index + 1}.`);
        }
        validateImportEnum(endpoint.kind || endpoint.type, OBJECT_LINK_ENDPOINT_KIND_IDS, `${label}: тип стороны ${endpointIndex + 1} связи #${index + 1}`);
        validateImportSafeId(endpoint.id, `${label}: ID стороны ${endpointIndex + 1} связи #${index + 1}`);
      });
      const leftKey = `${endpoints[0].kind || endpoints[0].type}:${endpoints[0].id}`;
      const rightKey = `${endpoints[1].kind || endpoints[1].type}:${endpoints[1].id}`;
      if (leftKey === rightKey) throw new Error(`${label}: связь #${index + 1} не может ссылаться на тот же объект.`);
    });
  }

  function validateImportedStateForImport(incoming) {
    if (!incoming || typeof incoming !== "object" || Array.isArray(incoming)) throw window.ZETER_SECURITY_PROTECTION_UTILS.backupError("security.import.state.invalid", "Файл не похож на состояние ZeTer OS.");
    if (!incoming.fs || typeof incoming.fs !== "object" || Array.isArray(incoming.fs)) throw window.ZETER_SECURITY_PROTECTION_UTILS.backupError("security.import.state.missing_fs", "В бэкапе нет файловой системы ZeTer OS.");
    if (!incoming.settings || typeof incoming.settings !== "object" || Array.isArray(incoming.settings)) throw window.ZETER_SECURITY_PROTECTION_UTILS.backupError("security.import.state.missing_settings", "В бэкапе нет настроек ZeTer OS.");
    if (incoming.systemSettings != null && (typeof incoming.systemSettings !== "object" || Array.isArray(incoming.systemSettings))) {
      throw window.ZETER_SECURITY_PROTECTION_UTILS.backupError("security.import.state.invalid_system_settings", "В бэкапе повреждены системные настройки ZeTer OS.");
    }
    if (incoming.desktops != null && !Array.isArray(incoming.desktops)) throw window.ZETER_SECURITY_PROTECTION_UTILS.backupError("security.import.state.invalid_desktops", "В бэкапе повреждён список рабочих столов.");
    if (incoming.currentDesktop) validateImportSafeId(incoming.currentDesktop, structureLabel("current"));
    if (incoming.systemSettings?.startup?.desktop && incoming.systemSettings.startup.desktop !== "last") {
      validateImportSafeId(incoming.systemSettings.startup.desktop, structureLabel("startup"));
    }
    Object.entries(incoming.systemSettings?.hotkeys || {}).forEach(([action, hotkey]) => {
      validateImportString(action, "Действие горячей клавиши", 80);
      validateImportString(hotkey, `Горячая клавиша «${action}»`, 80);
    });

    const stateSize = byteSize(JSON.stringify(incoming));
    if (stateSize > BACKUP_IMPORT_MAX_STATE_BYTES) throw window.ZETER_SECURITY_PROTECTION_UTILS.backupError("security.import.state.size_limit", "Состояние ОС слишком большое: {bytes}.", { bytes: stateSize });

    const usage = { totalDataUrlChars: 0 };
    const fsEntries = Object.entries(incoming.fs);
    if (fsEntries.length > BACKUP_IMPORT_MAX_FS_ITEMS) {
      throw window.ZETER_SECURITY_PROTECTION_UTILS.backupError("security.import.state.fs_limit", "В бэкапе слишком много элементов: {count}. Максимум: {max}.", { count: fsEntries.length, max: BACKUP_IMPORT_MAX_FS_ITEMS });
    }

    fsEntries.forEach(([key, item]) => {
      validateImportSafeId(key, { kind: "fsKey", name: key });
      if (!item || typeof item !== "object" || Array.isArray(item)) throw window.ZETER_SECURITY_PROTECTION_UTILS.backupError("security.import.fs.invalid_record", "Повреждённая запись файловой системы: {label}.", { label: key });
      const name = `${item.name || item.id || key}`;
      const label = "Элемент «{name}»".replace("{name}", () => name);
      const context = { kind: "fsItem", name };
      const field = field => ({ ...context, field });
      if (!item.id) item.id = key;
      validateImportString(item.id, field("id"), 220);
      validateImportSafeId(item.id, field("id"));
      if (item.id !== key) throw window.ZETER_SECURITY_PROTECTION_UTILS.backupError("security.import.fs.id_mismatch", "{label}: ID не совпадает с ключом файловой системы.", { label: context });
      validateImportString(item.name, field("name"), 300);
      validateImportString(item.parent, field("parent"), 220);
      validateImportSafeId(item.parent, field("parent"), { optional: !item.parent });
      validateImportSafeId(item.originalParent, field("original_parent"), { optional: !item.originalParent });
      validateImportString(item.content, field("content"));
      validateImportDataImage(item.dataURL, field("image"), usage);
      sanitizeImportedRichContent(item, label, usage, context);
      if (item.externalImage?.path && !isExternalAssetPath(item.externalImage.path)) throw window.ZETER_SECURITY_PROTECTION_UTILS.backupError("security.import.fs.external_path", "{label}: небезопасный путь внешней картинки.", { label: context });
      if (item.appearance != null && (typeof item.appearance !== "object" || Array.isArray(item.appearance))) {
        throw window.ZETER_SECURITY_PROTECTION_UTILS.backupError("security.import.fs.appearance_invalid", "{label}: повреждены настройки оформления.", { label: context });
      }
      if (item.appearance?.color != null && !/^#[0-9a-f]{6}$/i.test(String(item.appearance.color))) {
        throw window.ZETER_SECURITY_PROTECTION_UTILS.backupError("security.import.fs.folder_color", "{label}: некорректный цвет папки.", { label: context });
      }
      ["icon", "background"].forEach(kind => {
        const image = item.appearance?.[kind];
        if (image == null) return;
        if (typeof image !== "object" || Array.isArray(image)) throw window.ZETER_SECURITY_PROTECTION_UTILS.backupError("security.import.fs.appearance_image_invalid", "{label}: повреждено изображение оформления.", { label: context });
        validateImportDataImage(image.dataURL, field(kind), usage);
        if (image.assetPath && !isItemAssetPath(image.assetPath)) {
          throw window.ZETER_SECURITY_PROTECTION_UTILS.backupError("security.import.fs.appearance_path", "{label}: небезопасный путь изображения оформления.", { label: context });
        }
      });
      if (item.type === "tasklist") validateImportedTaskStore(item, label, { kind: "taskStore", scope: "fsItem", name });
    });

    if (incoming.library != null) {
      if (!window.ZETER_LINK_LIBRARY_UTILS) throw new Error("Модуль проверки библиотеки ссылок недоступен.");
      window.ZETER_LINK_LIBRARY_UTILS.validateLinkLibrary(incoming.library);
    }
    if (incoming.legacyLinkLibrary != null) window.ZETER_LINK_LIBRARY_UTILS.validateLinkLibrary(incoming.legacyLinkLibrary);
    validateImportedTaskStore(incoming, "Основные задачи", { kind: "taskStore", scope: "root" });
    validateImportedEvents(incoming.events, "Календарь", { kind: "calendarEvent", scope: "root" });
    validateImportedCalendarCategories(incoming.calendarCategories, { kind: "root" });
    validateImportedNotifications(incoming.notifications, "Уведомления");
    validateImportedAutomations(incoming.automations, "Автоматизации");
    validateImportedAutomationCategories(incoming.automationCategories, "Категории автоматизаций");
    validateImportedAutomationRuntime(incoming.automationRuntime, "Автоматизации: выполнение");
    validateImportedObjectLinks(incoming.objectLinks, "Связи объектов");
    validateImportArrayLimit(incoming.desktops, structureLabel("desktop_list"), BACKUP_IMPORT_MAX_DESKTOPS);

    collectVisualSettingsHolders(incoming).forEach(holder => {
      const wallpaper = holder.settings?.customWallpaper;
      validateImportDataImage(wallpaper?.dataURL, holder.labelField === "wallpaper_name"
        ? structureLabel(holder.labelField, { name: `${holder.title}` })
        : structureLabel(holder.labelField), usage);
      if (wallpaper?.externalWallpaper?.path && !isExternalAssetPath(wallpaper.externalWallpaper.path)) {
        throw structureError("security.import.workspace.external_wallpaper", "В бэкапе найден небезопасный путь внешних обоев.");
      }
    });

    (Array.isArray(incoming.desktops) ? incoming.desktops : []).forEach((desk, index) => {
      if (desk?.data?.library != null) window.ZETER_LINK_LIBRARY_UTILS.validateLinkLibrary(desk.data.library);
      if (desk?.data?.calculations != null) window.ZETER_BUSINESS_CALCULATIONS_UTILS.validateBusinessCalculations(desk.data.calculations);
      if (desk?.data?.promptLibrary != null) window.ZETER_PROMPT_LIBRARY_UTILS.validatePromptLibrary(desk.data.promptLibrary);
      if (desk?.data?.contacts != null) window.ZETER_CONTACTS_UTILS.validateContacts(desk.data.contacts);
      if (desk?.data?.shopping != null) window.ZETER_SHOPPING_UTILS.validateShopping(desk.data.shopping);
      if (desk?.data?.expenses != null) window.ZETER_EXPENSES_UTILS.validateExpenses(desk.data.expenses);
      if (desk?.data?.timeTracking != null) window.ZETER_TIME_TRACKING_UTILS.validateTimeTracking(desk.data.timeTracking);
      validateImportString(desk?.id, structureLabel("desktop_id", { index: index + 1 }), 220);
      validateImportSafeId(desk?.id, structureLabel("desktop_id", { index: index + 1 }));
      validateImportString(desk?.name, structureLabel("desktop_name", { index: index + 1 }), 300);
      validateImportDataImage(desk?.icon?.dataURL, structureLabel("desktop_icon", { index: index + 1 }), usage);
      if (desk?.icon?.externalDesktopIcon?.path && !isExternalAssetPath(desk.icon.externalDesktopIcon.path)) {
        throw structureError("security.import.workspace.external_icon", "{label}: небезопасный путь внешней иконки.", structureLabel("desktop_index", { index: index + 1 }));
      }
      validateImportedTaskStore(desk?.data, `Рабочий стол «${desk?.name || index + 1}»`, desk?.name ? { kind: "taskStore", scope: "desktopName", name: String(desk.name) } : { kind: "taskStore", scope: "desktopIndex", index: index + 1 });
      const calendarEvents = desk?.data?.events;
      const calendarDesktopName = desk?.name;
      const calendarName = `${calendarDesktopName || index + 1}`;
      validateImportedEvents(calendarEvents, calendarName, calendarDesktopName ? { kind: "calendarEvent", scope: "desktopName", name: calendarName } : { kind: "calendarEvent", scope: "desktopIndex", index: index + 1 });
      validateImportedCalendarCategories(desk?.data?.calendarCategories, desk?.name ? { kind: "desktopName", name: String(desk.name) } : { kind: "desktopIndex", index: index + 1 });
      validateImportedNotifications(desk?.data?.notifications, `Рабочий стол «${desk?.name || index + 1}»: уведомления`);
      validateImportedAutomations(desk?.data?.automations, `Рабочий стол «${desk?.name || index + 1}»: автоматизации`);
      validateImportedAutomationCategories(desk?.data?.automationCategories, `Рабочий стол «${desk?.name || index + 1}»: категории автоматизаций`);
      validateImportedAutomationRuntime(desk?.data?.automationRuntime, `Рабочий стол «${desk?.name || index + 1}»: выполнение автоматизаций`);
      validateImportedObjectLinks(desk?.data?.objectLinks, `Рабочий стол «${desk?.name || index + 1}»: связи объектов`);
      validateImportArrayLimit(desk?.data?.openWindows, desktopStructureLabel("desktop_windows", desk?.name, index + 1), OPEN_WINDOWS_MAX);
      if (desk?.data?.stickyLibrary != null) {
        const library = desk.data.stickyLibrary;
        validateImportArrayLimit(library.projects, "Проекты стикеров", 200);
        validateImportArrayLimit(library.categories, "Категории стикеров", 1000);
        if (library.preferences != null) window.ZETER_STICKER_LIBRARY_UTILS.validateStickerPreferences(library.preferences);
        for (const project of library.projects || []) {
          if (["description", "iconId", "iconDataURL", "color"].some(key => Object.prototype.hasOwnProperty.call(project || {}, key))) window.ZETER_STICKER_LIBRARY_UTILS.validateProjectAppearance(project);
          if (project?.iconDataURL) validateImportDataImage(project.iconDataURL, "Иконка проекта стикеров", usage);
        }
        for (const row of [...(library.projects || []), ...(library.categories || [])]) {
          validateImportSafeId(row?.id, "ID раздела стикеров");
          validateImportString(row?.name, "Название раздела стикеров", 120);
        }
      }
      validateImportArrayLimit(desk?.data?.noteStickies, desktopStructureLabel("desktop_stickies", desk?.name, index + 1), 1000);
    });

    if (incoming.archivedDesktops != null) {
      validateImportArrayLimit(incoming.archivedDesktops, structureLabel("archive_list"), 500);
      const archiveIds = new Set();
      const archives = incoming.archivedDesktops;
      const forEach = archives.forEach;
      // Preserve the historical TypeError and rejection order, including callable custom collections.
      if (typeof forEach !== "function") {
        const error = structureError("security.import.workspace.archive_list_invalid", "В бэкапе повреждён список архивов рабочих столов.");
        const typedError = new TypeError(error.message);
        if (error.zeterMessage) typedError.zeterMessage = error.zeterMessage;
        throw typedError;
      }
      Reflect.apply(forEach, archives, [(archive, index) => {
        const label = structureLabel("archive_index", { index: index + 1 });
        if (!archive || typeof archive !== "object" || !archive.desktop || !archive.fs) throw structureError("security.import.workspace.archive_invalid", "{label}: повреждён архив.", label);
        validateImportSafeId(archive.id, structureLabel("archive_id", { index: index + 1 }));
        if (archiveIds.has(archive.id)) throw structureError("security.import.workspace.archive_duplicate", "{label}: повтор ID.", label);
        archiveIds.add(archive.id);
        validateImportString(archive.archivedAt, structureLabel("archive_date", { index: index + 1 }), 80);
        const validateArchivePaths = value => {
          if (!value || typeof value !== "object") return;
          Object.entries(value).forEach(([key, entry]) => {
            if (key === "managedPath") {
              const parts = String(entry).replace(/\\/g, "/").split("/");
              if (typeof entry !== "string" || parts[0].toLocaleLowerCase("ru-RU") !== "файлы zeter os" || parts.length < 2 || parts.some(part => !part || part === "." || part === ".." || /[\0<>:"|?*]/.test(part))) throw structureError("security.import.workspace.archive_managed_path", "{label}: небезопасный путь вложения.", label);
            } else if (key === "assetPath" && !isItemAssetPath(entry)) throw structureError("security.import.workspace.archive_asset_path", "{label}: небезопасный путь оформления.", label);
            else if (typeof entry === "object") validateArchivePaths(entry);
          });
        };
        validateArchivePaths(archive);
        validateImportedStateForImport({ fs: archive.fs, settings: archive.desktop.data?.settings || {}, desktops: [archive.desktop] });
      }]);
    }
    return incoming;
  }

  window.ZETER_STATE_IMPORT_VALIDATOR = Object.freeze({
    sanitizeImportedRichContent,
    validateImportedTaskStore,
    validateImportedEvents,
    validateImportedCalendarCategories,
    validateImportedNotifications,
    validateImportedAutomations,
    validateImportedAutomationCategories,
    validateImportedAutomationRuntime,
    validateImportedObjectLinks,
    validateImportedStateForImport
  });
})();
