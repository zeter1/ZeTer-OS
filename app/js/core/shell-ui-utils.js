(() => {
  "use strict";

  const coreUtils = window.ZETER_CORE_UTILS;
  if (!coreUtils) throw new Error("ZeTer OS shell UI utils require core utils.");

  const { $, $$, parseISO, escapeHtml } = coreUtils;
  let shellSettingsReader = () => ({});

  function desktopDeletionDialogHTML(model) {
    return `<section class="desktop-delete-dialog" data-desktop-delete-dialog role="dialog" aria-modal="true" aria-labelledby="desktop-delete-title" aria-describedby="desktop-delete-warning">
      <header><span class="desktop-delete-eyebrow">Управление рабочими столами</span><h2 id="desktop-delete-title">Удалить «${escapeHtml(model.name)}»?</h2></header>
      <div class="desktop-delete-body">
        <div class="desktop-delete-warning" id="desktop-delete-warning"><b>Выбранные данные будут удалены без корзины.</b><p>Отметьте только то, что хотите безвозвратно удалить из текущего состояния ZeTer OS. Невыбранные данные останутся в архиве в папке данных. На основной рабочий стол они не переносятся.</p></div>
        <p class="desktop-delete-scope">Существующие резервные копии сохраняются. Внешние файлы, папки Windows и сайты по сохранённым адресам остаются нетронутыми.</p>
        <div class="desktop-delete-groups">${model.groups.map(group => `<label class="desktop-delete-group"><input type="checkbox" value="${escapeHtml(group.id)}"><span><b>${escapeHtml(group.label)}</b><small>${escapeHtml(group.detail)}</small></span><strong class="desktop-delete-count" aria-label="Количество записей">${group.count}</strong></label>`).join("")}</div>
        <p class="desktop-delete-profile"><b>Из оболочки удаляются:</b> сам рабочий стол и его открытые окна. Сохранённые группы остаются в архиве вместе с исходными идентификаторами и настройками; автоматизация из архива не запускается. Связи с выбранными для удаления данными могут стать недоступными.</p>
        <p class="desktop-delete-scope">В Windows архив хранится в data/Архив рабочих столов и в основном файле данных. В браузере — в его локальном хранилище. До удаления можно скачать ZIP со всеми данными этого стола, независимо от галочек.</p>
      </div>
      <footer><p data-desktop-delete-summary aria-live="polite">Все группы сохранятся в архиве данных.</p><p data-desktop-delete-download-status aria-live="polite"></p><p class="desktop-delete-error" data-desktop-delete-error role="alert" hidden></p><div class="desktop-delete-actions"><button type="button" class="btn" data-desktop-delete-download>Скачать все данные стола</button><button type="button" class="btn" data-desktop-delete-cancel>Отмена</button><button type="button" class="btn danger" data-desktop-delete-confirm>Удалить рабочий стол</button></div></footer>
    </section>`;
  }

  function showDesktopDeletionDialog(model, execute, options = {}) {
    const doc = options.document || document;
    if (doc.querySelector("[data-desktop-delete-dialog]")) return Promise.resolve(false);
    const overlay = doc.createElement("div");
    overlay.className = "desktop-delete-overlay";
    overlay.innerHTML = desktopDeletionDialogHTML(model);
    const previousFocus = doc.activeElement;
    doc.body.appendChild(overlay);
    const cancel = overlay.querySelector("[data-desktop-delete-cancel]");
    const confirm = overlay.querySelector("[data-desktop-delete-confirm]");
    const download = overlay.querySelector("[data-desktop-delete-download]");
    const error = overlay.querySelector("[data-desktop-delete-error]");
    const inputs = [...overlay.querySelectorAll('input[type="checkbox"]')];
    let busy = false;
    return new Promise(resolve => {
      const close = result => {
        doc.removeEventListener("keydown", keydown, true);
        overlay.remove();
        if (previousFocus?.isConnected) previousFocus.focus();
        resolve(result);
      };
      const keydown = event => {
        if (event.key === "Escape") {
          event.preventDefault(); event.stopImmediatePropagation();
          if (!busy) close(false);
        } else if (event.key === "Tab") {
          const focusable = [...overlay.querySelectorAll("input, button")].filter(element => !element.disabled);
          if (!focusable.length) { event.preventDefault(); return; }
          const first = focusable[0], last = focusable.at(-1);
          if (event.shiftKey && (doc.activeElement === first || !overlay.contains(doc.activeElement))) { event.preventDefault(); last.focus(); }
          else if (!event.shiftKey && (doc.activeElement === last || !overlay.contains(doc.activeElement))) { event.preventDefault(); first.focus(); }
        }
      };
      doc.addEventListener("keydown", keydown, true);
      cancel.addEventListener("click", () => { if (!busy) close(false); });
      overlay.addEventListener("click", event => { if (event.target === overlay && !busy) close(false); });
      inputs.forEach(input => input.addEventListener("change", () => {
        const selected = inputs.filter(element => element.checked).map(element => element.value);
        const count = model.groups.filter(group => selected.includes(group.id)).reduce((sum, group) => sum + group.count, 0);
        overlay.querySelector("[data-desktop-delete-summary]").textContent = selected.length ? `Удалить записей: ${count}. Остальные группы сохранить в архиве данных.` : "Все группы сохранятся в архиве данных.";
      }));
      download.addEventListener("click", async () => {
        if (busy) return;
        busy = true; error.hidden = true;
        [...inputs, cancel, confirm, download].forEach(element => { element.disabled = true; });
        const status = overlay.querySelector("[data-desktop-delete-download-status]");
        status.textContent = "Подготовка архива…";
        try {
          const result = await options.download?.();
          if (result?.ok !== true) throw new Error(result?.error || "Не удалось скачать архив рабочего стола.");
          status.textContent = result.cancelled ? "Сохранение архива отменено. Рабочий стол не удалён." : result.browser ? "Архив передан в загрузки браузера. Проверьте скачанный ZIP перед удалением." : "Архив сохранён. Рабочий стол пока не удалён.";
        } catch (failure) {
          status.textContent = ""; error.textContent = failure?.message || String(failure); error.hidden = false;
        } finally {
          busy = false;
          [...inputs, cancel, confirm, download].forEach(element => { element.disabled = false; });
          cancel.focus();
        }
      });
      confirm.addEventListener("click", async () => {
        if (busy) return;
        busy = true; error.hidden = true;
        [...inputs, cancel, confirm, download].forEach(element => { element.disabled = true; });
        confirm.textContent = "Сохранение…";
        try {
          const result = await execute(inputs.filter(input => input.checked).map(input => input.value));
          if (result === true) { close(true); return; }
          throw new Error("Удаление не подтверждено.");
        } catch (failure) {
          error.textContent = failure?.message || String(failure); error.hidden = false;
        } finally {
          busy = false;
          [...inputs, cancel, confirm, download].forEach(element => { element.disabled = false; });
          confirm.textContent = "Удалить рабочий стол";
          if (overlay.isConnected) cancel.focus();
        }
      });
      cancel.focus();
    });
  }

  function formatDate(iso, full = false) {
    const d = typeof iso === "string" ? parseISO(iso) : iso;
    return d.toLocaleDateString(window.ZETER_LOCALIZATION?.language() || "ru-RU", full
      ? { calendar: "gregory", weekday: "long", day: "numeric", month: "long", year: "numeric" }
      : { calendar: "gregory", day: "2-digit", month: "2-digit", year: "numeric" });
  }

  function clockViewModel(settings = {}, now = new Date()) {
    const locale = window.ZETER_LOCALIZATION?.language() || "ru-RU";
    if (!/^ru(?:-|$)/i.test(locale)) {
      const format = {hour: "2-digit", minute: "2-digit", hourCycle: settings.format === "12h" ? "h12" : "h23"};
      const lockTime = new Intl.DateTimeFormat(locale, format).format(now);
      const time = settings.showSeconds ? new Intl.DateTimeFormat(locale, {...format, second: "2-digit"}).format(now) : lockTime;
      return {time, lockTime, date: now.toLocaleDateString(locale, {calendar: "gregory", day: "2-digit", month: "short"}), showDate: settings.showDate !== false};
    }
    const pad = value => String(value).padStart(2, "0");
    const hour = now.getHours();
    const short = `${pad(settings.format === "12h" ? (hour % 12 || 12) : hour)}:${pad(now.getMinutes())}`;
    const suffix = settings.format === "12h" ? (hour < 12 ? " AM" : " PM") : "";
    return { time: short + (settings.showSeconds ? `:${pad(now.getSeconds())}` : "") + suffix, lockTime: short + suffix, date: now.toLocaleDateString(locale, { calendar: "gregory", day: "2-digit", month: "short" }), showDate: settings.showDate !== false };
  }

  function updateClock(settings = shellSettingsReader().clock || {}, now = new Date()) {
    const view = clockViewModel(settings, now);
    $("#clock").textContent = view.time;
    $("#date-line").textContent = view.date;
    $("#date-line").hidden = !view.showDate;
    $("#lock-time").textContent = view.lockTime;
    $("#lock-date").textContent = now.toLocaleDateString(window.ZETER_LOCALIZATION?.language() || "ru-RU", { calendar: "gregory", weekday: "long", day: "numeric", month: "long" });
  }

  function toast(title, text = "", duration = shellSettingsReader().notifications?.popupDuration) {
    const t = document.createElement("div");
    t.className = "toast";
    t.innerHTML = `<b>${escapeHtml(title)}</b><span>${escapeHtml(text)}</span>`;
    $("#toast-stack").appendChild(t);
    const timeout = [3500, 5000, 8000, 12000].includes(Number(duration)) ? Number(duration) : 3500;
    setTimeout(() => t.remove(), timeout);
  }

  function createRunningTaskbarButton({ winId = "", name = "", icon = "" } = {}) {
    const button = document.createElement("button");
    button.className = "task-button taskbar-app";
    button.dataset.winId = winId;
    button.title = name;
    button.textContent = icon;
    return button;
  }

  function createPinnedTaskbarButton({ appId = "", name = "", icon = "" } = {}) {
    const button = document.createElement("button");
    button.className = "task-button taskbar-pinned-app";
    button.dataset.taskbarPinnedApp = appId;
    button.title = name;
    button.textContent = icon;
    return button;
  }

  function createTaskbarController(options = {}) {
    const getState = typeof options.getState === "function" ? options.getState : () => ({});
    const getApps = typeof options.getApps === "function" ? options.getApps : () => ({});
    const getWindows = typeof options.getWindows === "function" ? options.getWindows : () => new Map();
    const getActiveWindow = typeof options.getActiveWindow === "function" ? options.getActiveWindow : () => null;
    const minimizeWindow = typeof options.minimizeWindow === "function" ? options.minimizeWindow : () => {};
    const persistWindows = typeof options.persistWindows === "function" ? options.persistWindows : () => {};
    const saveState = typeof options.saveState === "function" ? options.saveState : () => {};
    const renderStart = typeof options.renderStart === "function" ? options.renderStart : () => {};
    const openByDataApp = typeof options.openByDataApp === "function" ? options.openByDataApp : () => {};
    const showContextNearElement = typeof options.showContextNearElement === "function" ? options.showContextNearElement : () => {};
    const focusWindow = typeof options.focusWindow === "function" ? options.focusWindow : () => {};
    const closeWindow = typeof options.closeWindow === "function" ? options.closeWindow : () => {};
    const closeFloating = typeof options.closeFloating === "function" ? options.closeFloating : () => {};
    const notify = typeof options.toast === "function" ? options.toast : toast;
    const normalizeTaskbarPinnedApps = typeof options.normalizeTaskbarPinnedApps === "function" ? options.normalizeTaskbarPinnedApps : list => list;
    const canPinAppToTaskbar = typeof options.canPinAppToTaskbar === "function" ? options.canPinAppToTaskbar : () => false;
    const lockedTaskbarItems = options.lockedTaskbarItems || new Set();
    const staticTaskbarAppIds = options.staticTaskbarAppIds || new Set();
    const buildLockedTaskbarMenuEntries = typeof options.buildLockedTaskbarMenuEntries === "function" ? options.buildLockedTaskbarMenuEntries : () => [];
    const buildTaskbarPinnedAppMenuEntries = typeof options.buildTaskbarPinnedAppMenuEntries === "function" ? options.buildTaskbarPinnedAppMenuEntries : () => [];
    const buildRunningTaskbarWindowMenuEntries = typeof options.buildRunningTaskbarWindowMenuEntries === "function" ? options.buildRunningTaskbarWindowMenuEntries : () => [];
    const buildStartAppContextMenuEntries = typeof options.buildStartAppContextMenuEntries === "function" ? options.buildStartAppContextMenuEntries : () => [];
    let overflowBound = false;
    let overflowFrame = null;

    function closeOverflow(restoreFocus = false) {
      const panel = $("#taskbar-overflow-panel");
      if (panel) panel.hidden = true;
      $("#taskbar-overflow-button")?.setAttribute("aria-expanded", "false");
      if (restoreFocus) $("#taskbar-overflow-button")?.focus();
    }

    function renderOverflow() {
      const list = $("[data-taskbar-overflow-list]");
      if (!list) return;
      const focusedKey = list.ownerDocument.activeElement?.dataset?.overflowKey;
      list.replaceChildren();
      const apps = getApps(), pinned = pinnedApps(), windows = [...getWindows().values()];
      const addRow = (appId, record = null) => {
        const app = apps[appId];
        if (!app) return;
        const button = list.ownerDocument.createElement("button");
        button.type = "button";
        button.dataset.overflowKey = record ? `window:${record.winId}` : `app:${appId}`;
        if (record) button.dataset.overflowWinId = record.winId;
        else button.dataset.overflowAppId = appId;
        const icon = list.ownerDocument.createElement("span");
        icon.className = "taskbar-overflow-icon";
        icon.setAttribute("aria-hidden", "true");
        icon.textContent = app.icon || "□";
        const text = list.ownerDocument.createElement("span");
        text.className = "taskbar-overflow-text";
        const title = list.ownerDocument.createElement("b");
        title.textContent = record?.el.querySelector(".window-title b, .win-title b")?.textContent || app.name;
        const detail = list.ownerDocument.createElement("small");
        detail.textContent = record
          ? `${app.name} · ${record.el.classList.contains("minimized") ? "Свернуто" : "Открыто"}${pinned.includes(appId) ? " · Закреплено" : ""}`
          : "Закреплено · Нажмите, чтобы открыть";
        if (record?.winId === getActiveWindow() && !record.el.classList.contains("minimized")) button.setAttribute("aria-current", "true");
        text.append(title, detail);
        button.append(icon, text);
        button.addEventListener("click", () => {
          closeFloating();
          if (!record) return openByDataApp(appId);
          const live = getWindows().get(record.winId);
          if (!live) return;
          live.el.classList.remove("minimized");
          focusWindow(live.winId);
          persistWindows();
        });
        list.appendChild(button);
      };
      pinned.forEach(appId => {
        const records = windows.filter(record => record.appId === appId);
        if (records.length) records.forEach(record => addRow(appId, record));
        else addRow(appId);
      });
      windows.filter(record => !pinned.includes(record.appId)).forEach(record => addRow(record.appId, record));
      [...list.children].find(button => button.dataset.overflowKey === focusedKey)?.focus({ preventScroll: true });
    }

    function updateOverflow() {
      const button = $("#taskbar-overflow-button"), switcher = $(".taskbar-switcher");
      if (!button || !switcher) return;
      const mobile = Boolean(coreUtils.isMobileLayout?.());
      // Move the existing bell: one badge and one notification event handler.
      const bell = $("#notifications-button"), header = $(".mobile-header"), tray = $("#tray");
      if (bell && header && tray) {
        if (mobile && bell.parentElement !== header) header.insertBefore(bell, header.querySelector('[data-top-action="search"]'));
        else if (!mobile && bell.parentElement !== tray.parentElement) tray.parentElement.insertBefore(bell, tray);
      }
      const gap = parseFloat(getComputedStyle(switcher.parentElement).columnGap) || 0;
      // Test against the room WITHOUT this button, avoiding a sticky overflow state.
      const available = switcher.clientWidth + (button.hidden ? 0 : button.offsetWidth + gap);
      const overflow = mobile && switcher.clientWidth > 0 && switcher.scrollWidth > available + 1;
      button.hidden = !overflow;
      if (!overflow) closeOverflow();
      else if (!$("#taskbar-overflow-panel").hidden) renderOverflow();
    }

    function scheduleOverflow() {
      if (overflowFrame != null) return;
      overflowFrame = window.requestAnimationFrame(() => { overflowFrame = null; updateOverflow(); });
    }

    function bindOverflow() {
      const button = $("#taskbar-overflow-button"), panel = $("#taskbar-overflow-panel"), switcher = $(".taskbar-switcher");
      if (!button || !panel || !switcher || overflowBound) return;
      overflowBound = true;
      button.addEventListener("click", () => {
        const willOpen = panel.hidden;
        closeFloating();
        if (!willOpen) return;
        renderOverflow();
        panel.hidden = false;
        button.setAttribute("aria-expanded", "true");
        $("button", $("[data-taskbar-overflow-list]"))?.focus({ preventScroll: true });
      });
      $("[data-close-taskbar-overflow]", panel).addEventListener("click", () => closeOverflow(true));
      const doc = panel.ownerDocument;
      doc.addEventListener("pointerdown", event => {
        if (!panel.hidden && !event.target.closest("#taskbar-overflow-panel,#taskbar-overflow-button")) closeOverflow();
      });
      doc.addEventListener("keydown", event => {
        if (event.key === "Escape" && !panel.hidden) { event.preventDefault(); closeOverflow(true); }
      });
      window.addEventListener("resize", scheduleOverflow);
      if (window.ResizeObserver) {
        const observer = new window.ResizeObserver(scheduleOverflow);
        [switcher, $("#taskbar-apps"), $("#taskbar-pinned-extra")].filter(Boolean).forEach(element => observer.observe(element));
      }
    }

    function ensurePinnedContainer() {
      let container = $("#taskbar-pinned-extra");
      if (container) return container;
      const taskbarApps = $("#taskbar-apps");
      const taskbar = $("#taskbar");
      if (!taskbar || !taskbarApps) return null;
      container = document.createElement("div");
      container.id = "taskbar-pinned-extra";
      container.className = "taskbar-pinned-extra";
      (taskbarApps.parentElement || taskbar).insertBefore(container, taskbarApps);
      return container;
    }

    function pinnedApps() {
      const state = getState();
      state.taskbarPinnedApps = normalizeTaskbarPinnedApps(state.taskbarPinnedApps);
      return state.taskbarPinnedApps;
    }

    function isPinned(appId) {
      return pinnedApps().includes(appId);
    }

    function appWindows(appId) {
      return [...getWindows().values()].filter(record => record.appId === appId);
    }

    function selectedWindow(appId) {
      const records = appWindows(appId);
      return records.find(record => record.winId === getActiveWindow()) || records[records.length - 1];
    }

    function activatePinned(appId) {
      const record = selectedWindow(appId);
      if (!record) return openByDataApp(appId);
      if (!record.el.classList.contains("minimized") && record.winId === getActiveWindow()) {
        return minimizeWindow(record.winId);
      }
      record.el.classList.remove("minimized");
      focusWindow(record.winId);
      persistWindows();
    }

    function syncWindows() {
      const pinned = pinnedApps();
      $$("#taskbar-apps .taskbar-app").forEach(button => {
        const record = getWindows().get(button.dataset.winId);
        button.classList.toggle("hidden", Boolean(record && pinned.includes(record.appId)));
      });
      $$("#taskbar .taskbar-pinned-static, #taskbar .taskbar-pinned-app").forEach(button => {
        const appId = button.dataset.app || button.dataset.taskbarPinnedApp;
        const records = pinned.includes(appId) ? appWindows(appId) : [];
        const running = records.length > 0;
        button.classList.toggle("taskbar-pinned-running", running);
        button.classList.toggle("active", records.some(record => record.winId === getActiveWindow() && !record.el.classList.contains("minimized")));
        button.classList.toggle("minimized", running && records.every(record => record.el.classList.contains("minimized")));
      });
      bindOverflow();
      if (overflowBound) scheduleOverflow();
    }

    function setPinned(appId, pinned) {
      const apps = getApps();
      const app = apps[appId];
      if (!app) return false;
      if (lockedTaskbarItems.has(appId)) {
        notify("Нельзя открепить", `${app.name} закреплён системно.`);
        return false;
      }
      if (!canPinAppToTaskbar(appId)) return false;
      const current = pinnedApps().filter(id => id !== appId);
      if (pinned) current.push(appId);
      getState().taskbarPinnedApps = normalizeTaskbarPinnedApps(current);
      saveState();
      renderPinned();
      renderStart($("#start-search-input")?.value || "");
      notify(pinned ? "Закреплено на панели" : "Откреплено от панели", app.name);
      return true;
    }

    function renderPinned() {
      const container = ensurePinnedContainer();
      if (!container) return false;
      const apps = getApps();
      const pinned = pinnedApps();
      container.innerHTML = "";

      $$("#taskbar [data-app]").forEach(button => {
        const appId = button.dataset.app;
        if (!apps[appId]) return;
        button.classList.add("taskbar-pinned-static");
        button.classList.toggle("hidden", !pinned.includes(appId));
        button.onclick = () => activatePinned(appId);
        button.oncontextmenu = event => showPinnedAppMenu(event, appId);
      });

      pinned
        .filter(appId => !staticTaskbarAppIds.has(appId))
        .forEach(appId => {
          const app = apps[appId];
          if (!app || !canPinAppToTaskbar(appId)) return;
          const button = createPinnedTaskbarButton({ appId, name: window.ZETER_LOCALIZATION?.t(app.name) ?? app.name, icon: app.icon });
          button.addEventListener("click", () => activatePinned(appId));
          button.addEventListener("contextmenu", event => showPinnedAppMenu(event, appId));
          container.appendChild(button);
        });
      syncWindows();
      return true;
    }

    function bindLockedContextMenus() {
      const start = $("#start-button");
      const search = $(".taskbar-search");
      start?.addEventListener("contextmenu", event => {
        event.preventDefault();
        const entries = buildLockedTaskbarMenuEntries("start").map(entry => [entry.icon, entry.label, () => notify("Нельзя открепить", "Меню Пуск всегда остаётся на панели.")]);
        showContextNearElement(event, entries);
      });
      search?.addEventListener("contextmenu", event => {
        event.preventDefault();
        const entries = buildLockedTaskbarMenuEntries("search").map(entry => [entry.icon, entry.label, () => notify("Нельзя открепить", "Поиск всегда остаётся на панели.")]);
        showContextNearElement(event, entries);
      });
    }

    function showPinnedAppMenu(event, appId) {
      const record = selectedWindow(appId);
      if (record) return showRunningWindowMenu(event, record.winId);
      event.preventDefault();
      event.stopPropagation();
      const app = getApps()[appId];
      if (!app) return false;
      const entries = buildTaskbarPinnedAppMenuEntries({ app }).map(entry => [entry.icon, entry.label, () => {
        if (entry.action.type === "open") return openByDataApp(appId);
        if (entry.action.type === "set-taskbar-pinned") return setPinned(appId, entry.action.pinned);
      }]);
      showContextNearElement(event, entries);
      return true;
    }

    function showRunningWindowMenu(event, winId) {
      event.preventDefault();
      event.stopPropagation();
      const record = getWindows().get(winId);
      if (!record) return false;
      const app = getApps()[record.appId];
      const entries = buildRunningTaskbarWindowMenuEntries({
        app,
        canPinToTaskbar: app && canPinAppToTaskbar(record.appId),
        taskbarPinned: app ? isPinned(record.appId) : false
      }).map(entry => {
        if (entry.type === "separator") return ["", "hr"];
        return [entry.icon, entry.label, () => {
          if (entry.action.type === "show-window") {
            record.el.classList.remove("minimized");
            return focusWindow(winId);
          }
          if (entry.action.type === "set-taskbar-pinned") return setPinned(record.appId, entry.action.pinned);
          if (entry.action.type === "close-window") return closeWindow(winId);
        }];
      });
      if (isPinned(record.appId) && appWindows(record.appId).length > 1) {
        const windowEntries = appWindows(record.appId).map(other => [app?.icon || "□",
          other.el.querySelector(".window-title b, .win-title b")?.textContent || app?.name || "Окно",
          () => {
            other.el.classList.remove("minimized");
            focusWindow(other.winId);
            persistWindows();
          }]);
        entries.unshift(...windowEntries, ["", "hr"]);
      }
      showContextNearElement(event, entries);
      return true;
    }

    function showStartAppMenu(event, appId) {
      event.preventDefault();
      event.stopPropagation();
      const app = getApps()[appId];
      if (!app) return false;
      const entries = buildStartAppContextMenuEntries({
        app,
        appId,
        taskbarPinned: appId === "search" ? false : isPinned(appId)
      }).map(entry => [entry.icon, entry.label, () => {
        if (entry.action.type === "open") {
          closeFloating();
          return openByDataApp(appId);
        }
        if (entry.action.type === "search-pinned") return notify("Поиск", "Поиск находится на панели постоянно.");
        if (entry.action.type === "set-taskbar-pinned") return setPinned(appId, entry.action.pinned);
      }]);
      showContextNearElement(event, entries, "auto");
      return true;
    }

    return Object.freeze({
      pinnedApps,
      isPinned,
      setPinned,
      renderPinned,
      syncWindows,
      bindLockedContextMenus,
      showPinnedAppMenu,
      showRunningWindowMenu,
      showStartAppMenu
    });
  }

  function createShellRuntimeController(options = {}) {
    const documentRef = options.documentRef || document;
    const windowRef = options.windowRef || window;
    const navigatorRef = options.navigatorRef || navigator;
    const locationRef = options.locationRef || location;
    const ElementCtor = options.ElementCtor || windowRef.Element;
    const getState = typeof options.getState === "function" ? options.getState : () => ({});
    const getRuntimeUi = typeof options.getRuntimeUi === "function" ? options.getRuntimeUi : () => ({});
    const getDesktopRoot = typeof options.getDesktopRoot === "function" ? options.getDesktopRoot : () => "desktop";
    const getDesktopName = typeof options.getDesktopName === "function" ? options.getDesktopName : id => String(id || "");
    const getSettings = typeof options.getSettings === "function" ? options.getSettings : () => ({});
    const getSystemSettings = typeof options.getSystemSettings === "function" ? options.getSystemSettings : () => ({});
    shellSettingsReader = getSystemSettings;
    const saveState = typeof options.saveState === "function" ? options.saveState : () => {};
    const renderDesktop = typeof options.renderDesktop === "function" ? options.renderDesktop : () => {};
    const renderFileSurfaces = typeof options.renderFileSurfaces === "function" ? options.renderFileSurfaces : () => {};
    const toastMessage = typeof options.toast === "function" ? options.toast : () => {};
    const openApp = typeof options.openApp === "function" ? options.openApp : () => {};
    const closeWindow = typeof options.closeWindow === "function" ? options.closeWindow : () => false;
    const exportData = typeof options.exportData === "function" ? options.exportData : () => {};
    const importData = typeof options.importData === "function" ? options.importData : () => {};
    const chooseExternalSaveFolder = typeof options.chooseExternalSaveFolder === "function" ? options.chooseExternalSaveFolder : () => {};
    const importNativeFiles = typeof options.importNativeFiles === "function" ? options.importNativeFiles : () => {};
    const startMenuController = options.startMenuController || {};
    const globalSearchOverlay = options.globalSearchOverlay || {};
    const notificationCenterController = options.notificationCenterController || {};
    const bindNotificationCenter = typeof options.bindNotificationCenter === "function" ? options.bindNotificationCenter : () => {};
    const openNotification = typeof options.openNotification === "function" ? options.openNotification : () => {};
    const showDesktopMenu = typeof options.showDesktopMenu === "function" ? options.showDesktopMenu : () => {};
    const bindDesktopSelectionBox = typeof options.bindDesktopSelectionBox === "function" ? options.bindDesktopSelectionBox : () => {};
    const cycleWindows = typeof options.cycleWindows === "function" ? options.cycleWindows : () => {};
    const openItem = typeof options.openItem === "function" ? options.openItem : () => {};
    const deleteItems = typeof options.deleteItems === "function" ? options.deleteItems : () => {};
    const renderNotifications = typeof options.renderNotifications === "function" ? options.renderNotifications : () => {};
    const keepWindowsInBounds = typeof options.keepWindowsInBounds === "function" ? options.keepWindowsInBounds : () => {};
    const normalizeVisualSettings = typeof options.normalizeVisualSettings === "function" ? options.normalizeVisualSettings : settings => settings;
    const normalizeSystemSettings = typeof options.normalizeSystemSettings === "function" ? options.normalizeSystemSettings : settings => settings;
    const hotkeyActionForEvent = typeof options.hotkeyActionForEvent === "function" ? options.hotkeyActionForEvent : () => "";
    const switchRelativeDesktop = typeof options.switchRelativeDesktop === "function" ? options.switchRelativeDesktop : () => false;
    const customWallpaperCssUrl = typeof options.customWallpaperCssUrl === "function" ? options.customWallpaperCssUrl : () => "none";
    const firstRunScreenHTML = typeof options.firstRunScreenHTML === "function" ? options.firstRunScreenHTML : () => "";
    const osVersion = String(options.osVersion || "");
    let firstRunLanguageDraft = null;
    function initialLanguage() {
      if (firstRunLanguageDraft === null && window.ZETER_LOCALIZATION) {
        firstRunLanguageDraft = window.ZETER_LOCALIZATION.detectLanguage([options.getFirstRunLanguage?.(), ...(navigatorRef.languages || []), navigatorRef.language]);
      }
      return firstRunLanguageDraft;
    }
    const initSteps = options.initSteps && typeof options.initSteps === "object" ? options.initSteps : {};
    const updateClockAction = typeof options.updateClock === "function" ? options.updateClock : () => {};
    const prepareCalendarForTray = typeof options.prepareCalendarForTray === "function" ? options.prepareCalendarForTray : () => {};
    const systemPulse = typeof options.systemPulse === "function" ? options.systemPulse : () => {};
    const setIntervalAction = typeof options.setInterval === "function" ? options.setInterval : setInterval;
    const setTimeoutAction = typeof options.setTimeout === "function" ? options.setTimeout : setTimeout;

    function registerPWA() {
      if (windowRef.ZETER_TRAINING_RUNTIME?.active) return;
      if (initSteps.shouldUseNativeStorage?.()) return;
      if (documentRef?.documentElement?.dataset?.zeterWebManaged === "true") return;
      if (!("serviceWorker" in navigatorRef)) return;
      if (!["http:", "https:"].includes(locationRef.protocol)) return;
      navigatorRef.serviceWorker.register("service-worker.js").catch(error => console.warn("[ZeTer OS PWA]", error));
    }

    function finishBoot() {
      window.ZETER_BOOT_GUARD?.markReady();
      $("#boot")?.classList.add("done");
    }

    function safeInitStep(label, action) {
      try {
        action();
      } catch (error) {
        console.error(`[ZeTer OS boot] ${label}:`, error);
        try { toastMessage("ZeTer OS", `Пропущена ошибка загрузки: ${label}`); } catch {}
      }
    }

    function showFirstRunScreen() {
      const state = getState();
      if (state.firstRunCompleted || documentRef.querySelector?.(".first-run-screen")) return;
      window.ZETER_LOCALIZATION?.setLanguage(initialLanguage());
      const overlay = documentRef.createElement("dialog");
      overlay.className = "first-run-screen";
      overlay.setAttribute("aria-labelledby", "first-run-title");
      overlay.setAttribute("aria-describedby", "first-run-description");
      overlay.innerHTML = firstRunScreenHTML(osVersion);
      documentRef.body.appendChild(overlay);
      overlay.addEventListener("cancel", event => event.preventDefault());
      overlay.showModal();
      const done = async (persist = true) => {
        if (persist) {
          if (typeof options.completeFirstRun === "function") await options.completeFirstRun();
          else { state.firstRunCompleted = true; saveState(); }
        }
        overlay.close();
        overlay.remove();
        $("#start-button")?.focus();
      };
      let pending = false;
      overlay.addEventListener("input", event => {
        if (!pending && event.target.hasAttribute?.("data-first-language-search")) {
          window.ZETER_LOCALIZATION?.filterLanguageOptions(overlay.querySelector("[data-first-language]"), event.target.value);
        }
      });
      overlay.addEventListener("change", async event => {
        if (!pending && event.target.hasAttribute?.("data-first-language")) {
          firstRunLanguageDraft = window.ZETER_LOCALIZATION?.setLanguage(event.target.value) || null;
          overlay.innerHTML = firstRunScreenHTML(osVersion);
          overlay.querySelector("[data-first-language]")?.focus();
          return;
        }
        if (pending || !event.target.matches("[data-first-import-file]") || !event.target.files?.length) return;
        pending = true;
        const controls = overlay.querySelectorAll("button");
        const status = overlay.querySelector("[data-first-error]");
        controls.forEach(button => { button.disabled = true; });
        status.hidden = false;
        status.textContent = (window.ZETER_LOCALIZATION?.t("Проверяем резервную копию…") ?? "Проверяем резервную копию…");
        try {
          const result = await importData(event, { firstRun: true });
          if (result?.ok) {
            status.textContent = (window.ZETER_LOCALIZATION?.t("Данные восстановлены. Открываем рабочий стол…") ?? "Данные восстановлены. Открываем рабочий стол…");
            return;
          }
          status.textContent = result?.cancelled ? (window.ZETER_LOCALIZATION?.t("Восстановление отменено.") ?? "Восстановление отменено.") : (result?.error?.message || (window.ZETER_LOCALIZATION?.t("Не удалось восстановить данные из этого файла.") ?? "Не удалось восстановить данные из этого файла."));
        } catch {
          status.textContent = (window.ZETER_LOCALIZATION?.t("Не удалось завершить восстановление. Выбери файл ещё раз.") ?? "Не удалось завершить восстановление. Выбери файл ещё раз.");
        }
        pending = false;
        controls.forEach(button => { button.disabled = false; });
        overlay.querySelector("[data-first-import]")?.focus();
      });
      overlay.addEventListener("click", async event => {
        if (pending) return;
        if (event.target.closest("[data-first-create]") && typeof options.startFirstRunSetup === "function") {
            options.startFirstRunSetup(overlay, async showTour => {
            await done(false);
            if (showTour) options.startFirstRunTour?.();
          });
          return;
        }
                if (event.target.closest("[data-first-import]")) {
          overlay.querySelector("[data-first-import-file]")?.click();
          return;
        }
        const action = event.target.closest("[data-first-quick], [data-first-create], [data-first-help]");
        if (!action) return;
        pending = true;
        overlay.querySelectorAll?.("button").forEach(button => { button.disabled = true; });
        try {
          await done();
          if (event.target.closest("[data-first-quick]")) options.startFirstRunTour?.();
          else if (event.target.closest("[data-first-help]")) openApp("help");
          else toastMessage("Рабочее пространство готово", getDesktopName(getDesktopRoot()));
        } catch (error) {
          const errorBox = overlay.querySelector("[data-first-error]");
          errorBox.textContent = `Не удалось сохранить начало работы. ${error?.message || "Повтори попытку."}`;
          errorBox.hidden = false;
          overlay.querySelectorAll("button").forEach(button => { button.disabled = false; });
          pending = false;
        }
      });
    }

    function applySettings() {
      const settings = normalizeVisualSettings(getSettings());
      const systemSettings = normalizeSystemSettings(getSystemSettings());
      window.ZETER_LOCALIZATION?.setLanguage(getState()?.firstRunCompleted === false ? (initialLanguage() || systemSettings.language?.locale) : systemSettings.language?.locale);
      const accessibility = systemSettings.accessibility || {};
      const activeWallpaper = settings.wallpaper === "custom" && settings.customWallpaper?.dataURL
        ? "custom"
        : (settings.wallpaper || "aurora");
      documentRef.body.classList.remove("wall-aurora", "wall-silk", "wall-mint", "wall-graphite", "wall-custom");
      documentRef.body.classList.add(`wall-${activeWallpaper}`);
      documentRef.documentElement.style.setProperty("--custom-wallpaper-image", customWallpaperCssUrl(settings.customWallpaper));
      documentRef.documentElement.style.setProperty("--custom-wallpaper-preview", customWallpaperCssUrl(settings.customWallpaper));
      const accent = window.ZETER_VISUAL_UTILS?.ACCENT_PRESETS?.find(preset => preset.id === settings.accent);
      if (accent) {
        for (const [property, value] of Object.entries({ "--accent": accent.color, "--button-primary": accent.primary, "--button-primary-hover": accent.hover, "--button-primary-active": accent.active })) documentRef.documentElement.style.setProperty(property, value);
      }
      documentRef.documentElement.style.setProperty("--blur", "0px");
      documentRef.documentElement.style.setProperty("--zeter-text-scale", String((Number(accessibility.textScale) || 100) / 100));
      documentRef.body.classList.toggle("zeter-large-controls", Boolean(accessibility.largeControls));
      documentRef.body.classList.toggle("zeter-high-contrast", Boolean(accessibility.highContrast));
      documentRef.body.classList.toggle("zeter-reduced-motion", Boolean(accessibility.reducedMotion));
      $("#os").style.filter = "brightness(100%)";
      const volumeControl = $("#volume");
      if (volumeControl) volumeControl.value = settings.volume || 74;
      updateClockAction();
      $$('[data-quick-wall]').forEach(button => button.classList.toggle("active", button.dataset.quickWall === activeWallpaper));
    }

    function init() {
      try {
        safeInitStep("ensureDesktops", initSteps.ensureDesktops || (() => {}));
        safeInitStep("applyStartupPreferences", initSteps.applyStartupPreferences || (() => {}));
        safeInitStep("removeWorkspaceDocumentsFolders", initSteps.removeWorkspaceDocumentsFolders || (() => {}));
        safeInitStep("normalizeNotesData", initSteps.normalizeNotesData || (() => {}));
        safeInitStep("sanitizeWorkspaceWindowSessions", initSteps.sanitizeWorkspaceWindowSessions || (() => {}));
        safeInitStep("sanitizeExplorerSpaces", initSteps.sanitizeExplorerSpaces || (() => {}));
        safeInitStep("removeExplorerAppShortcuts", initSteps.removeExplorerAppShortcuts || (() => {}));
        safeInitStep("initExternalSaveFolder", initSteps.initExternalSaveFolder || (() => {}));
        safeInitStep("registerPWA", registerPWA);
        safeInitStep("applySettings", applySettings);
        safeInitStep("renderDesktop", renderDesktop);
        safeInitStep("renderStart", initSteps.renderStart || (() => {}));
        safeInitStep("renderTaskbarPinnedApps", initSteps.renderTaskbarPinnedApps || (() => {}));
        safeInitStep("renderNotifications", renderNotifications);
        safeInitStep("startTaskReminderWatcher", initSteps.startTaskReminderWatcher || (() => {}));
        if (initSteps.shouldRestoreWindows?.() !== false) {
          safeInitStep("restoreWindowsForCurrentDesktop", initSteps.restoreWindowsForCurrentDesktop || (() => {}));
        }
        safeInitStep("bindGlobal", bindGlobal);
        safeInitStep("updateClock", updateClockAction);
        safeInitStep("firstRunScreen", showFirstRunScreen);
        setIntervalAction(() => safeInitStep("updateClock", updateClockAction), 1000);
        setIntervalAction(() => safeInitStep("systemPulse", systemPulse), 4000);
      } finally {
        setTimeoutAction(finishBoot, 1050);
        setTimeoutAction(finishBoot, 2500);
      }
    }

    function isTextInputTarget(target) {
      const element = ElementCtor && target instanceof ElementCtor ? target : null;
      if (!element) return false;
      if (element.closest(".desktop-icon")) return false;
      return Boolean(element.closest("input, textarea, select, button, [contenteditable]"));
    }

    function closeGlobalSearch() {
      return globalSearchOverlay.close?.();
    }

    function closeFloating() {
      const overflowPanel = $("#taskbar-overflow-panel");
      if (overflowPanel) overflowPanel.hidden = true;
      $("#taskbar-overflow-button")?.setAttribute("aria-expanded", "false");
      $("#top-menu")?.classList.remove("mobile-menu-open");
      $("#mobile-menu-button")?.setAttribute("aria-expanded", "false");
      $("#start-menu").classList.add("hidden");
      $("#quick-panel").classList.add("hidden");
      $("#notification-center").classList.add("hidden");
      closeGlobalSearch();
      $("#context-menu").classList.add("hidden");
      $("#start-button").classList.remove("active");
    }

    function toggleStart() {
      return startMenuController.toggle?.();
    }

    function togglePanel(which) {
      const quick = $("#quick-panel");
      const notifications = $("#notification-center");
      const target = which === "quick" ? quick : notifications;
      const willOpen = target.classList.contains("hidden");
      closeFloating();
      if (which === "notifications") renderNotifications();
      target.classList.toggle("hidden", !willOpen);
    }

    function openGlobalSearch(query = "", focus = true, placement = "top") {
      return globalSearchOverlay.open?.(query, focus, placement);
    }

    function toggleGlobalSearch() {
      return globalSearchOverlay.toggle?.();
    }

    function toggleCalendarFromTray() {
      closeFloating();
      const windows = getRuntimeUi()?.windows;
      const desktopId = getDesktopRoot();
      const existing = windows?.values
        ? Array.from(windows.values()).find(record => record?.appId === "calendar" && record.desktopId === desktopId)
        : null;
      if (existing) return closeWindow(existing.winId);
      prepareCalendarForTray();
      return openApp("calendar");
    }

    function handleTopMenuAction(action, event) {
      if (action !== "search") closeFloating();
      if (action === "desktop-menu") return showDesktopMenu(event);
      if (action === "export") return exportData();
      if (action === "import") return $("#import-file")?.click();
      if (action === "settings") return openApp("settings");
      if (action === "about") return openApp("about");
      if (action === "help") return openApp("help");
      if (action === "security") return openApp("security");
      if (action === "monitor") return openApp("monitor");
      if (action === "calendar") return openApp("calendar");
      if (action === "appcenter") return openApp("appcenter");
      if (action === "search") return toggleGlobalSearch();
    }

    function runConfiguredHotkey(action = "") {
      if (action === "search") return toggleGlobalSearch();
      if (action === "start") return toggleStart();
      if (action === "settings") return openApp("settings");
      if (action === "calendar") return toggleCalendarFromTray();
      if (action === "notifications") return togglePanel("notifications");
      if (action === "previousDesktop") return switchRelativeDesktop(-1);
      if (action === "nextDesktop") return switchRelativeDesktop(1);
      return false;
    }

    function openByDataApp(appId) {
      if (appId === "search") return toggleGlobalSearch();
      openApp(appId);
    }

    function restartShell() {
      $("#boot").classList.remove("done");
      closeFloating();
      setTimeoutAction(() => {
        $("#boot").classList.add("done");
        toastMessage("ZeTer OS", "Оболочка перезапущена");
      }, 800);
    }

    function lock() {
      closeFloating();
      $("#lock-screen").classList.remove("hidden");
    }

    function bindGlobal() {
      documentRef.addEventListener("pointerdown", event => {
        const menu = $("#context-menu");
        if (!menu || menu.classList.contains("hidden") || event.button !== 0) return;
        if (!event.target.closest("#context-menu")) menu.classList.add("hidden");
      }, true);

      $("#start-button").addEventListener("click", toggleStart);
      $("#mobile-desktop-switch")?.addEventListener("click", event => {
        event.stopPropagation();
        closeFloating();
        const current = getDesktopRoot();
        const entries = (getState().desktops || []).map(desktop => [
          desktop.id === current ? "✓" : "▦",
          `${getDesktopName(desktop.id)}${desktop.id === current ? " (текущий)" : ""}`,
          () => { closeFloating(); options.switchDesktop?.(desktop.id); }
        ]);
        options.showContext?.(event.clientX, event.clientY, entries, {
          title: "Рабочие столы", returnFocus: event.currentTarget
        });
      });
      $("#mobile-desktop-create")?.addEventListener("click", event => {
        event.stopPropagation();
        handleTopMenuAction("desktop-menu", event);
      });
      $("#mobile-menu-button")?.addEventListener("click", () => {
        const willOpen = !$("#top-menu").classList.contains("mobile-menu-open");
        closeFloating();
        $("#top-menu").classList.toggle("mobile-menu-open", willOpen);
        $("#mobile-menu-button").setAttribute("aria-expanded", String(willOpen));
      });
      $("#mobile-home-button")?.addEventListener("click", () => {
        closeFloating();
        options.showDesktop?.();
      });
      documentRef.addEventListener("click", event => {
        if (!event.target.closest("#top-menu,#mobile-menu-button") && $("#top-menu")?.classList.contains("mobile-menu-open")) {
          $("#top-menu").classList.remove("mobile-menu-open");
          $("#mobile-menu-button")?.setAttribute("aria-expanded", "false");
        }
      });
      $("#tray").addEventListener("click", toggleCalendarFromTray);
      $("#notifications-button").addEventListener("click", () => togglePanel("notifications"));
      bindNotificationCenter({
        notificationList: $("#notification-list"),
        notificationCenter: $("#notification-center"),
        controller: notificationCenterController,
        openNotification
      });
      startMenuController.bindControls?.();
      globalSearchOverlay.bind?.();
      $("#desktop").addEventListener("contextmenu", showDesktopMenu);
      $("#desktop").addEventListener("click", event => {
        if (!event.target.closest(".desktop-icon,.desktop-sticky,.context-menu,.start-menu,.quick-panel,.notification-center,.global-search,.window,.taskbar")) {
          getRuntimeUi().selectedDesktop = null;
          renderDesktop();
          closeFloating();
        }
      });
      bindDesktopSelectionBox();
      documentRef.addEventListener("keydown", event => {
        if (documentRef.body?.classList.contains("app-update-locked")) { event.preventDefault(); return; }
        // Modal controls retain their native Enter/Space behavior; the shell stays idle.
        if (documentRef.querySelector?.("[data-desktop-delete-dialog], [data-prompt-dialog][open], [data-task-project-dialog][open], .first-run-screen[open]")) return;
        const targetElement = ElementCtor && event.target instanceof ElementCtor ? event.target : null;
        if (event.altKey && event.key === "Tab") { event.preventDefault(); cycleWindows(event.shiftKey); return; }
        if (event.key === "Escape") closeFloating();
        if (isTextInputTarget(event.target)) return;
        const configuredAction = hotkeyActionForEvent(event, getSystemSettings());
        if (configuredAction) {
          event.preventDefault();
          runConfiguredHotkey(configuredAction);
          return;
        }
        if (event.key === "Enter" && getRuntimeUi().selectedDesktop) openItem(getRuntimeUi().selectedDesktop);
        if (event.key === "Delete") {
          if (targetElement?.closest(".window")) return;
          const runtimeUi = getRuntimeUi();
          const ids = runtimeUi.multiSelected?.size ? [...runtimeUi.multiSelected] : (runtimeUi.selectedDesktop ? [runtimeUi.selectedDesktop] : []);
          if (ids.length) { event.preventDefault(); deleteItems(ids); }
        }
      });
      $$("[data-close-panel]").forEach(button => button.addEventListener("click", closeFloating));
      $$("[data-app]").forEach(button => {
        if (!button.closest("#taskbar")) button.addEventListener("click", () => openByDataApp(button.dataset.app));
      });
      $$("[data-top-action]").forEach(button => button.addEventListener("click", event => handleTopMenuAction(button.dataset.topAction, event)));
      $("#top-menu")?.addEventListener("focusin", event => {
        event.target.closest("[data-top-action]")?.scrollIntoView({ block: "nearest", inline: "nearest" });
      });
      $("#lock-shortcut")?.addEventListener("click", lock);
      $("#restart-shortcut")?.addEventListener("click", restartShell);
      $("#export-shortcut")?.addEventListener("click", exportData);
      $("#quick-folder-save")?.addEventListener("click", chooseExternalSaveFolder);
      $("#quick-export")?.addEventListener("click", exportData);
      $("#quick-import")?.addEventListener("click", () => $("#import-file").click());
      $("#import-file").addEventListener("change", importData);
      $("#unlock").addEventListener("click", () => $("#lock-screen").classList.add("hidden"));
      $("#volume")?.addEventListener("input", event => {
        getSettings().volume = Number(event.target.value);
        applySettings();
        saveState();
      });
      $$('[data-quick-wall]').forEach(button => button.addEventListener("click", () => {
        getSettings().wallpaper = button.dataset.quickWall;
        applySettings();
        saveState();
      }));
      $("#desktop-items").addEventListener("dragover", event => { if (event.dataTransfer && event.dataTransfer.types.includes("Files")) event.preventDefault(); });
      $("#desktop-items").addEventListener("drop", event => {
        if (event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files.length) {
          event.preventDefault();
          importNativeFiles(event.dataTransfer.files, getDesktopRoot(), event.clientX, event.clientY);
        }
      });
      windowRef.addEventListener("resize", () => {
        keepWindowsInBounds();
        renderDesktop();
      });
    }

    return Object.freeze({
      registerPWA,
      finishBoot,
      safeInitStep,
      init,
      showFirstRunScreen,
      applySettings,
      bindGlobal,
      isTextInputTarget,
      closeGlobalSearch,
      closeFloating,
      toggleStart,
      togglePanel,
      openGlobalSearch,
      toggleGlobalSearch,
      toggleCalendarFromTray,
      handleTopMenuAction,
      runConfiguredHotkey,
      openByDataApp,
      restartShell,
      lock
    });
  }

  window.ZETER_SHELL_UI_UTILS = Object.freeze({
    formatDate,
    updateClock,
    clockViewModel,
    toast,
    desktopDeletionDialogHTML,
    showDesktopDeletionDialog,
    createRunningTaskbarButton,
    createPinnedTaskbarButton,
    createTaskbarController,
    createShellRuntimeController
  });
})();
