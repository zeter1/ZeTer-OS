(() => {
  "use strict";

  const coreUtils = window.ZETER_CORE_UTILS;
  if (!coreUtils) throw new Error("ZeTer OS context menu UI utils require core utils.");

  const { escapeHtml, clamp } = coreUtils;
  const tr = (key, fallback, params) => window.ZETER_LOCALIZATION?.t(key, params) ?? fallback;

  function contextMenuButtonHTML({ icon = "", label = "" } = {}) {
    return `<span>${icon} ${escapeHtml(label)}</span>`;
  }

  function contextMenuCloseButtonHTML() {
    return `<span>✕ ${escapeHtml(tr("legacy.close", "Закрыть"))}</span>`;
  }

  function buildItemContextMenuEntries({
    item,
    icon = "",
    canPinToStart = false,
    pinAppId = null,
    taskbarAppName = "",
    taskbarPinned = false,
    desktopRootId = null
  } = {}) {
    if (!item) return [];
    const entries = [
      { icon, label: tr("legacy.open", "Открыть"), action: { type: "open" } },
      { icon: "✏️", label: item.type === "folder" ? tr("context.rename_folder", "Переименовать папку") : tr("legacy.rename", "Переименовать"), action: { type: "rename" } },
      { icon: "📋", label: tr("context.duplicate", "Дублировать"), action: { type: "duplicate" } }
    ];

    if (item.type === "folder") entries.push({ icon: "⚙️", label: tr("context.folder_settings", "Настройка папки"), action: { type: "item-settings" } });
    if (item.type === "shortcut") entries.push({ icon: "⚙️", label: tr("context.shortcut_settings", "Настройка ярлыка"), action: { type: "item-settings" } });

    if (canPinToStart) {
      entries.push({
        icon: "⭐",
        label: item.pinnedInStart ? tr("context.unpin_start", "Открепить из Пуска") : tr("context.pin_start", "Закрепить в Пуске"),
        action: { type: "set-start-pinned", pinned: !item.pinnedInStart }
      });
    }

    if (pinAppId) {
      entries.push({
        icon: "📌",
        label: taskbarPinned ? tr("context.unpin_named", `Открепить ${taskbarAppName} от нижней панели`, {name: taskbarAppName}) : tr("context.pin_named", `Закрепить ${taskbarAppName} на нижней панели`, {name: taskbarAppName}),
        action: { type: "set-taskbar-pinned", appId: pinAppId, pinned: !taskbarPinned }
      });
    }

    if (item.type === "folder") entries.push({ icon: "☑️", label: tr("context.create_tasklist_in_folder", "Создать список задач в папке"), action: { type: "create-task-list" } });
    if (item.type === "note") entries.push({ icon: "🗒️", label: tr("context.make_sticky", "Сделать стикером на рабочем столе"), action: { type: "make-sticky" } });
    if (item.parent !== desktopRootId) entries.push({ icon: "🖥️", label: tr("context.move_desktop", "На рабочий стол"), action: { type: "move-to-desktop" } });
    if (item.type !== "app") entries.push({ icon: "🔗", label: tr("context.copy_location", "Скопировать путь расположения"), action: { type: "copy-location" } });

    entries.push(
      { icon: "ℹ️", label: tr("context.properties", "Свойства"), action: { type: "properties" } },
      { type: "separator" },
      { icon: "🗑️", label: tr("legacy.delete", "Удалить"), action: { type: "delete" } }
    );
    return entries;
  }

  function buildStartAppContextMenuEntries({ app, appId = "", taskbarPinned = false } = {}) {
    if (!app) return [];
    const entries = [{ icon: app.icon, label: tr("legacy.open", "Открыть"), action: { type: "open" } }];
    if (appId === "search") {
      entries.push({ icon: "⌕", label: tr("context.search_already_pinned", "Поиск уже закреплён"), action: { type: "search-pinned" } });
    } else {
      entries.push({
        icon: "📌",
        label: taskbarPinned ? tr("context.unpin_taskbar", "Открепить от нижней панели") : tr("context.pin_taskbar", "Закрепить на нижней панели"),
        action: { type: "set-taskbar-pinned", pinned: !taskbarPinned }
      });
    }
    return entries;
  }

  function buildStartItemContextMenuEntries({ item, icon = "" } = {}) {
    if (!item) return [];
    return [
      { icon, label: tr("legacy.open", "Открыть"), action: { type: "open" } },
      { icon: "⭐", label: tr("context.unpin_start", "Открепить из Пуска"), action: { type: "set-start-pinned", pinned: false } }
    ];
  }

  function buildRunningTaskbarWindowMenuEntries({ app = null, canPinToTaskbar = false, taskbarPinned = false } = {}) {
    const entries = [{ icon: app?.icon || "□", label: tr("context.show_window", "Показать окно"), action: { type: "show-window" } }];
    if (app && canPinToTaskbar) {
      entries.push({
        icon: "📌",
        label: taskbarPinned ? tr("context.unpin_app", "Открепить приложение от панели") : tr("context.pin_app", "Закрепить приложение на панели"),
        action: { type: "set-taskbar-pinned", pinned: !taskbarPinned }
      });
    }
    entries.push({ type: "separator" }, { icon: "×", label: tr("legacy.close_window", "Закрыть окно"), action: { type: "close-window" } });
    return entries;
  }

  function buildTaskbarPinnedAppMenuEntries({ app = null } = {}) {
    if (!app) return [];
    return [
      { icon: app.icon, label: tr("legacy.open", "Открыть"), action: { type: "open" } },
      { icon: "📌", label: tr("context.unpin_taskbar", "Открепить от нижней панели"), action: { type: "set-taskbar-pinned", pinned: false } }
    ];
  }

  function buildSnapMenuEntries() {
    return [
      { icon: "◧", label: tr("legacy.left_half", "Левая половина"), action: { type: "snap", mode: "left" } },
      { icon: "◨", label: tr("legacy.right_half", "Правая половина"), action: { type: "snap", mode: "right" } },
      { icon: "▣", label: tr("legacy.full_screen", "На весь экран"), action: { type: "snap", mode: "max" } },
      { icon: "□", label: tr("context.restore_window", "Восстановить"), action: { type: "restore" } }
    ];
  }

  function buildLockedTaskbarMenuEntries(kind = "") {
    if (kind === "start") return [{ icon: "⊞", label: tr("context.start_pinned", "Меню Пуск закреплено"), action: { type: "locked-start" } }];
    if (kind === "search") return [{ icon: "⌕", label: tr("context.search_pinned", "Поиск закреплён"), action: { type: "locked-search" } }];
    return [];
  }

  function buildDesktopMenuEntries() {
    return [
      { icon: "🔄", label: tr("legacy.refresh", "Обновить"), action: { type: "refresh" } },
      { icon: "📁", label: tr("legacy.new_folder", "Новая папка"), action: { type: "create-folder" } },
      { icon: "📄", label: tr("context.create_file", "Создать файл"), action: { type: "create-file" } },
      { icon: "🔗", label: tr("context.create_shortcut", "Создать ярлык"), action: { type: "create-shortcut" } },
      { icon: "▦", label: tr("context.new_table", "Новая таблица"), action: { type: "create-table" } },
      { icon: "☑️", label: tr("context.create_tasklist", "Создать список задач"), action: { type: "create-task-list" } },
      { icon: "🗒️", label: tr("legacy.new_note", "Новая заметка"), action: { type: "create-note" } },
      { type: "separator" },
      { icon: "💾", label: tr("context.export_backup", "Экспорт ZIP-бэкапа"), action: { type: "export" } },
      { icon: "📥", label: tr("context.import_backup", "Импорт ZIP/JSON-бэкапа"), action: { type: "import" } },
      { icon: "⚙️", label: tr("legacy.settings", "Настройки"), action: { type: "settings" } }
    ];
  }

  function buildDesktopMenuActionEntries(actionHandlers = {}) {
    const handlers = actionHandlers && typeof actionHandlers === "object" ? actionHandlers : {};
    return buildDesktopMenuEntries().map(entry => {
      if (entry.type === "separator") return ["", "hr"];
      return [entry.icon, entry.label, () => handlers[entry.action.type]?.(entry.action)];
    });
  }

  function mapContextActionEntries(entries = [], onAction = () => {}) {
    return entries.map(entry => {
      if (entry.type === "separator") return ["", "hr"];
      return [entry.icon, entry.label, () => onAction(entry.action)];
    });
  }

  function createDesktopContextMenuController(options = {}) {
    const getDesktopRoot = typeof options.getDesktopRoot === "function" ? options.getDesktopRoot : () => "desktop";
    const getItem = typeof options.getItem === "function" ? options.getItem : () => null;
    const itemIcon = typeof options.itemIcon === "function" ? options.itemIcon : () => "";
    const canPinToStart = typeof options.canPinToStart === "function" ? options.canPinToStart : () => false;
    const itemTaskbarAppId = typeof options.itemTaskbarAppId === "function" ? options.itemTaskbarAppId : () => null;
    const getAppName = typeof options.getAppName === "function" ? options.getAppName : () => "";
    const isTaskbarPinned = typeof options.isTaskbarPinned === "function" ? options.isTaskbarPinned : () => false;
    const showContext = typeof options.showContext === "function" ? options.showContext : () => {};
    const refreshDesktop = typeof options.refreshDesktop === "function" ? options.refreshDesktop : () => {};
    const createFolder = typeof options.createFolder === "function" ? options.createFolder : () => {};
    const createFile = typeof options.createFile === "function" ? options.createFile : () => {};
    const createShortcut = typeof options.createShortcut === "function" ? options.createShortcut : () => {};
    const createTable = typeof options.createTable === "function" ? options.createTable : () => {};
    const createTaskList = typeof options.createTaskList === "function" ? options.createTaskList : () => {};
    const createNote = typeof options.createNote === "function" ? options.createNote : () => {};
    const exportData = typeof options.exportData === "function" ? options.exportData : () => {};
    const openImport = typeof options.openImport === "function" ? options.openImport : () => {};
    const openSettings = typeof options.openSettings === "function" ? options.openSettings : () => {};
    const itemActions = options.itemActions && typeof options.itemActions === "object" ? options.itemActions : {};

    function showDesktopMenu(event) {
      if (event.target.closest(".desktop-icon,.desktop-sticky,.window,.taskbar,.start-menu")) return false;
      event.preventDefault();
      const desktopRoot = getDesktopRoot();
      const point = { x: event.clientX, y: event.clientY };
      const entries = buildDesktopMenuActionEntries({
        refresh: refreshDesktop,
        "create-folder": () => createFolder(desktopRoot, point),
        "create-file": () => createFile(desktopRoot, point),
        "create-shortcut": () => createShortcut(desktopRoot, point),
        "create-table": () => createTable(desktopRoot, point),
        "create-task-list": () => createTaskList(desktopRoot, point),
        "create-note": () => createNote(desktopRoot, point),
        export: exportData,
        import: openImport,
        settings: openSettings
      });
      showContext(event.clientX, event.clientY, entries);
      return true;
    }

    function showItemMenu(event, itemId) {
      event.preventDefault();
      event.stopPropagation();
      const item = getItem(itemId);
      if (!item) return false;
      const pinAppId = itemTaskbarAppId(item);
      const entries = mapContextActionEntries(buildItemContextMenuEntries({
        item,
        icon: itemIcon(item),
        canPinToStart: canPinToStart(item),
        pinAppId,
        taskbarAppName: pinAppId ? getAppName(pinAppId) : "",
        taskbarPinned: pinAppId ? isTaskbarPinned(pinAppId) : false,
        desktopRootId: getDesktopRoot()
      }), action => itemActions[action.type]?.(itemId, action, item));
      showContext(event.clientX, event.clientY, entries, { title: item.name });
      return true;
    }

    return Object.freeze({ showDesktopMenu, showItemMenu });
  }

  function buildExplorerEmptyAreaMenuEntries({ showInExplorerTree = false } = {}) {
    return [
      { icon: "🔄", label: tr("legacy.refresh", "Обновить"), action: { type: "refresh" } },
      { icon: "☑️", label: tr("legacy.select_all", "Выделить всё"), action: { type: "select-all" } },
      { icon: "📁", label: tr("legacy.new_folder", "Новая папка"), action: { type: "create-folder", showInExplorerTree } },
      { icon: "📄", label: tr("context.create_file", "Создать файл"), action: { type: "create-file" } },
      { icon: "🔗", label: tr("context.create_shortcut", "Создать ярлык"), action: { type: "create-shortcut" } },
      { icon: "▦", label: tr("context.new_table", "Новая таблица"), action: { type: "create-table" } },
      { icon: "☑️", label: tr("context.create_tasklist", "Создать список задач"), action: { type: "create-task-list" } },
      { icon: "🗒️", label: tr("legacy.new_note", "Новая заметка"), action: { type: "create-note" } },
      { icon: "📘", label: tr("context.markdown_file", "Markdown файл"), action: { type: "create-markdown" } }
    ];
  }

  function buildExplorerFolderMenuEntries() {
    return [
      { icon: "📂", label: tr("legacy.open", "Открыть"), action: { type: "open" } },
      { icon: "＋", label: tr("context.open_tab", "Открыть во вкладке"), action: { type: "open-in-tab" } },
      { icon: "🪟", label: tr("context.open_window", "Открыть отдельным окном"), action: { type: "open-in-window" } },
      { icon: "✏️", label: tr("context.rename_folder", "Переименовать папку"), action: { type: "rename" } },
      { icon: "📋", label: tr("context.duplicate", "Дублировать"), action: { type: "duplicate" } },
      { icon: "⚙️", label: tr("context.folder_settings", "Настройка папки"), action: { type: "item-settings" } },
      { icon: "☑️", label: tr("context.create_tasklist_in_folder", "Создать список задач в папке"), action: { type: "create-task-list" } },
      { icon: "🔗", label: tr("context.copy_location", "Скопировать путь расположения"), action: { type: "copy-location" } },
      { icon: "ℹ️", label: tr("context.properties", "Свойства"), action: { type: "properties" } },
      { type: "separator" },
      { icon: "🗑️", label: tr("legacy.delete", "Удалить"), action: { type: "delete" } }
    ];
  }

  function renderContextMenu({ menu, x, y, entries = [], anchorEl = null, placement, title = "", returnFocus = null, viewport = window } = {}) {
    if (!menu) return false;
    const documentRef = menu.ownerDocument || document;
    const safeEntries = Array.isArray(entries) ? entries : [];
    menu.innerHTML = "";
    if (title) {
      const heading = documentRef.createElement("div");
      heading.className = "context-menu-title";
      heading.textContent = String(title);
      menu.appendChild(heading);
    }
    menu.setAttribute("role", "dialog");
    menu.setAttribute("aria-label", title ? String(title) : "Действия");
    const close = () => {
      menu.classList.add("hidden");
      if (returnFocus?.isConnected) returnFocus.focus({ preventScroll: true });
    };
    menu.onkeydown = event => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        close();
      }
    };
    const items = documentRef.createElement("div");
    items.className = "context-menu-items";
    menu.appendChild(items);

    for (const entry of safeEntries) {
      if (entry?.[1] === "hr") {
        items.appendChild(documentRef.createElement("hr"));
        continue;
      }

      const button = documentRef.createElement("button");
      button.innerHTML = contextMenuButtonHTML({ icon: entry?.[0], label: entry?.[1] });
      button.addEventListener("click", () => {
        close();
        entry?.[2]?.();
      });
      items.appendChild(button);
    }

    menu.appendChild(documentRef.createElement("hr"));

    const closeButton = documentRef.createElement("button");
    closeButton.className = "context-close-btn";
    closeButton.innerHTML = contextMenuCloseButtonHTML();
    closeButton.addEventListener("click", close);
    menu.appendChild(closeButton);

    menu.style.left = "0px";
    menu.style.top = "0px";
    menu.style.visibility = "hidden";
    menu.classList.remove("hidden");

    const gap = 8;
    const menuWidth = menu.offsetWidth || 250;
    const menuHeight = menu.offsetHeight || 180;
    let left = Number.isFinite(x) ? x : gap;
    let top = Number.isFinite(y) ? y : gap;

    if (anchorEl) {
      const rect = anchorEl.getBoundingClientRect();
      left = rect.left + rect.width / 2 - menuWidth / 2;

      const placeAbove = placement === "above" || (placement !== "below" && rect.top > viewport.innerHeight / 2);
      if (placeAbove) {
        top = rect.top - menuHeight - gap;
        if (top < gap) top = rect.bottom + gap;
      } else {
        top = rect.bottom + gap;
        if (top + menuHeight > viewport.innerHeight - gap) top = rect.top - menuHeight - gap;
      }
    }

    left = clamp(left, gap, Math.max(gap, viewport.innerWidth - menuWidth - gap));
    top = clamp(top, gap, Math.max(gap, viewport.innerHeight - menuHeight - gap));

    menu.style.left = `${left}px`;
    menu.style.top = `${top}px`;
    menu.style.visibility = "";
    if (returnFocus) items.querySelector?.("button")?.focus({ preventScroll: true });
    return true;
  }

  window.ZETER_CONTEXT_MENU_UI_UTILS = Object.freeze({
    contextMenuButtonHTML,
    contextMenuCloseButtonHTML,
    buildItemContextMenuEntries,
    buildStartAppContextMenuEntries,
    buildStartItemContextMenuEntries,
    buildRunningTaskbarWindowMenuEntries,
    buildTaskbarPinnedAppMenuEntries,
    buildSnapMenuEntries,
    buildLockedTaskbarMenuEntries,
    buildDesktopMenuEntries,
    buildDesktopMenuActionEntries,
    mapContextActionEntries,
    createDesktopContextMenuController,
    buildExplorerEmptyAreaMenuEntries,
    buildExplorerFolderMenuEntries,
    renderContextMenu
  });
})();
