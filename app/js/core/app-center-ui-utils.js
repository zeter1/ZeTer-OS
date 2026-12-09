(() => {
  "use strict";

  const coreUtils = window.ZETER_CORE_UTILS;
  if (!coreUtils) throw new Error("ZeTer OS app center UI utils require core utils.");

  const { escapeHtml } = coreUtils;
  const safeAttr = escapeHtml;

  function appCenterCardHTML(entry = {}) {
    const installed = Boolean(entry.installed);
    return `<article class="app-center-card ${installed ? "installed" : ""}" data-catalog-app="${safeAttr(entry.id)}">
      <header class="app-center-card-heading"><span class="app-center-icon" aria-hidden="true">${escapeHtml(entry.icon)}</span><h2>${escapeHtml(entry.name)}</h2></header>
      <p class="app-center-description">${escapeHtml(entry.description || "")}</p>
      <div class="app-center-footer">
        <span class="app-center-status ${installed ? "installed" : "available"}"><i aria-hidden="true"></i>${installed ? "На рабочем столе" : "Доступно для установки"}</span>
        <div class="app-center-actions">${installed ? `<button type="button" class="app-btn primary" data-open-app="${safeAttr(entry.id)}">Открыть</button><button type="button" class="danger-btn" data-uninstall-app="${safeAttr(entry.id)}" aria-label="${safeAttr(`Удалить ярлык: ${entry.name || ""}`)}">Удалить</button>` : `<button type="button" class="app-btn primary" data-install-app="${safeAttr(entry.id)}">Установить</button>`}</div>
      </div>
    </article>`;
  }

  function appCenterEntries(appEntries = [], isInstalled = () => false) {
    return appEntries.map(([id, app]) => ({
      id,
      icon: app.icon,
      name: window.ZETER_LOCALIZATION?.t(app.name) ?? app.name,
      description: window.ZETER_LOCALIZATION?.staticText(app.description || "") ?? (app.description || ""),
      installed: Boolean(isInstalled(id))
    }));
  }

  function appCenterHTML(entries = []) {
    const installedCount = entries.filter(entry => entry.installed).length;
    return `<header class="app-center-heading">
      <div class="app-center-heading-copy"><span class="app-center-eyebrow">Каталог ZeTer OS</span><h1>Приложения</h1><p>Инструменты для работы, идей и планов.<br>Выберите, что добавить на этот рабочий стол.</p></div>
      <dl class="app-center-summary"><div><dt>В каталоге</dt><dd>${entries.length}</dd></div><div><dt>На рабочем столе</dt><dd>${installedCount}</dd></div></dl>
    </header>
    <p class="app-center-hint">Установка добавляет ярлык. Удаление ярлыка сохраняет ваши файлы и данные.</p>
    <div class="browser-cards app-center-grid">${entries.map(appCenterCardHTML).join("")}</div>`;
  }

  function appCenterAction(target) {
    const openBtn = target?.closest?.("[data-open-app]");
    if (openBtn) return { type: "open", appId: openBtn.dataset.openApp || "" };
    const installBtn = target?.closest?.("[data-install-app]");
    if (installBtn) return { type: "install", appId: installBtn.dataset.installApp || "" };
    const uninstallBtn = target?.closest?.("[data-uninstall-app]");
    if (uninstallBtn) return { type: "uninstall", appId: uninstallBtn.dataset.uninstallApp || "" };
    return null;
  }

  function createAppShortcutController(options = {}) {
    const getState = typeof options.getState === "function" ? options.getState : () => ({ fs: {} });
    const getApps = typeof options.getApps === "function" ? options.getApps : () => ({});
    const getRootId = typeof options.getRootId === "function" ? options.getRootId : () => "desktop";
    const itemInWorkspace = typeof options.itemInWorkspace === "function" ? options.itemInWorkspace : () => false;
    const addDesktopShortcut = typeof options.addDesktopShortcut === "function" ? options.addDesktopShortcut : () => null;
    const saveState = typeof options.saveState === "function" ? options.saveState : () => {};
    const renderAllFileSurfaces = typeof options.renderAllFileSurfaces === "function" ? options.renderAllFileSurfaces : () => {};
    const refreshWindows = typeof options.refreshWindows === "function" ? options.refreshWindows : () => {};
    const toast = typeof options.toast === "function" ? options.toast : () => {};
    let saveInFlight = false;

    function entries() {
      return Object.entries(getApps()).filter(([id, app]) => id !== "search" && !app.hidden);
    }

    function shortcutIds(appId, root = getRootId()) {
      const state = getState();
      return Object.values(state.fs || {})
        .filter(item => item?.type === "app" && item.appId === appId && itemInWorkspace(item, root))
        .map(item => item.id);
    }

    function isInstalled(appId, root = getRootId()) {
      return shortcutIds(appId, root).length > 0;
    }

    async function install(appId) {
      const app = getApps()[appId];
      if (!app || app.hidden || appId === "search") return false;
      if (saveInFlight) {
        toast("Сохранение выполняется", "Дождитесь завершения предыдущего изменения.");
        return false;
      }
      const root = getRootId();
      if (isInstalled(appId, root)) {
        toast("Уже установлено", app.name);
        refreshWindows();
        return false;
      }
      saveInFlight = true;
      const shortcutId = addDesktopShortcut(appId, root, null, null);
      if (!shortcutId) {
        saveInFlight = false;
        return false;
      }
      try {
        await Promise.resolve(saveState());
        renderAllFileSurfaces();
        refreshWindows();
        toast("Приложение установлено", app.name);
        return true;
      } catch (error) {
        const state = getState();
        if ((Object.getOwnPropertyDescriptor(state.fs ?? {}, shortcutId)?.value)) delete state.fs[shortcutId];
        renderAllFileSurfaces();
        refreshWindows();
        toast("Приложение не установлено", error?.message || "Не удалось сохранить изменения.");
        return false;
      } finally {
        saveInFlight = false;
      }
    }

    async function uninstall(appId) {
      const app = getApps()[appId];
      if (!app || app.hidden || appId === "search") return false;
      if (saveInFlight) {
        toast("Сохранение выполняется", "Дождитесь завершения предыдущего изменения.");
        return false;
      }
      const state = getState();
      const root = getRootId();
      const ids = shortcutIds(appId, root);
      if (!ids.length) {
        toast("Не установлено", app.name);
        refreshWindows();
        return false;
      }
      saveInFlight = true;
      const removed = ids.map(id => [id, (Object.getOwnPropertyDescriptor(state.fs ?? {}, id)?.value)]);
      ids.forEach(id => delete state.fs[id]);
      try {
        await Promise.resolve(saveState());
        renderAllFileSurfaces();
        refreshWindows();
        toast("Приложение удалено", app.name);
        return true;
      } catch (error) {
        removed.forEach(([id, item]) => { Object.defineProperty(state.fs, id, { value: item, enumerable: true, writable: true, configurable: true }); });
        renderAllFileSurfaces();
        refreshWindows();
        toast("Приложение не удалено", error?.message || "Не удалось сохранить изменения.");
        return false;
      } finally {
        saveInFlight = false;
      }
    }

    return Object.freeze({ entries, shortcutIds, isInstalled, install, uninstall });
  }

  function appCenterAppElement(options = {}) {
    const {
      getAppEntries = () => [],
      isInstalled = () => false,
      openApp = () => {},
      installApp = () => {},
      uninstallApp = () => {}
    } = options;
    const root = document.createElement("div");
    root.className = "browser-page app-center-page";
    root.innerHTML = appCenterHTML(appCenterEntries(getAppEntries(), isInstalled));
    root.addEventListener("click", event => {
      const action = appCenterAction(event.target);
      if (!action) return;
      if (action.type === "open") openApp(action.appId);
      if (action.type === "install") installApp(action.appId);
      if (action.type === "uninstall") uninstallApp(action.appId);
    });
    return root;
  }

  window.ZETER_APP_CENTER_UI_UTILS = Object.freeze({
    appCenterCardHTML,
    appCenterEntries,
    appCenterAction,
    appCenterHTML,
    appCenterAppElement,
    createAppShortcutController
  });
})();
