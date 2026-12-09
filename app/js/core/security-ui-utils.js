(() => {
  "use strict";

  const coreUtils = window.ZETER_CORE_UTILS;
  const securityUtils = window.ZETER_SECURITY_UTILS;
  const protectionUtils = window.ZETER_SECURITY_PROTECTION_UTILS;
  if (!coreUtils || !securityUtils || !protectionUtils) throw new Error("ZeTer OS security UI utils require core, security and protection utils.");

  const { escapeHtml } = coreUtils;
  // Translate only trusted UI literals, never snapshot or user-provided data.
  function securityText(key, fallback, params = {}) {
    const localizer = window.ZETER_LOCALIZATION;
    const formatted = Object.fromEntries(Object.entries(params).map(([name, value]) => [
      name, localizer && typeof value === "number" ? localizer.formatNumber(value) : value
    ]));
    return localizer ? localizer.t(key, formatted) : fallback.replace(/\{([a-zA-Z][a-zA-Z0-9_]*)\}/g,
      (token, name) => Object.hasOwn(formatted, name) ? String(formatted[name]) : token);
  }
  const securityHTML = (key, fallback) => escapeHtml(securityText(key, fallback));
  const localizedModelLabel = model => model?.labelKey ? securityText(model.labelKey, model.label) : model?.label;
  const localizedModelDetail = model => {
    if (!model?.textKey || !window.ZETER_LOCALIZATION) return model?.text;
    const params = Object.fromEntries(Object.entries(model.textParams || {}).map(([key, value]) => [
      key, typeof value === "number" ? window.ZETER_LOCALIZATION.formatNumber(value) : value
    ]));
    return window.ZETER_LOCALIZATION.t(model.textKey, params);
  };
  const {
    normalizeSecurityMeta,
    collectExternalSaveSnapshotModel,
    collectSecuritySnapshotModel,
    runSecurityIntegrityModel,
    repairSafeSecurityState
  } = securityUtils;
  const {
    normalizeProtectionPolicy,
    protectionProfile,
    recordSecurityEvent,
    stateSummary,
    compareStateSummaries,
    encryptedBackupSupported,
    describeRestorePoint
  } = protectionUtils;

  function securityActionButtonHTML(attribute, icon, title, detail, tone = "") {
    return `<button class="security-action-card ${escapeHtml(tone)}" ${attribute}>
      <span><i aria-hidden="true">${escapeHtml(icon)}</i><b>${escapeHtml(title)}</b></span>
      <small>${escapeHtml(detail)}</small>
    </button>`;
  }

  function restorePayloadPreflightMessage(result = {}) {
    const groups = [
      [securityText("security.restore.preflight_files", "Файлы ZeTer OS"), result.missingManagedFiles],
      [securityText("security.restore.preflight_assets", "Значки и фоны"), result.missingItemAssets],
      [securityText("security.restore.preflight_invalid_files", "Небезопасные пути файлов"), result.invalidManagedPaths],
      [securityText("security.restore.preflight_invalid_assets", "Небезопасные пути оформления"), result.invalidItemAssetPaths]
    ];
    const details = groups
      .filter(([, values]) => Array.isArray(values) && values.length)
      .map(([label, values]) => `${label}: ${values.join(", ")}`);
    const reason = details.length
      ? details.join(". ")
      : String(result.message || securityText("security.restore.preflight_missing", "Не найдены необходимые файлы точки восстановления.")).trim();
    return securityText("security.restore.preflight_detail", "Точка не применена. {reason} Восстанови недостающие данные из проверенного ZIP-бэкапа и повтори операцию.", { reason });
  }

  function securityCenterShellHTML(nativeMode = false) {
    return `
      <header class="security-hero">
        <div class="security-hero-copy">
          <span class="security-eyebrow">${securityHTML("security.hero.eyebrow", "СОХРАННОСТЬ И ВОССТАНОВЛЕНИЕ")}</span>
          <h2>${securityHTML("legacy.data_security_center", "Центр безопасности данных")}</h2>
          <p class="muted">${securityHTML("security.hero.description", "Проверяй сохранность, создавай копии и возвращайся к нужному состоянию.")}</p>
          <span class="security-mode">${nativeMode ? securityHTML("security.hero.native", "На компьютере · папка data") : securityHTML("security.hero.browser", "В браузере · отдельное хранилище")}</span>
        </div>
        <div class="security-hero-side">
          <div class="security-hero-badge" data-security-main-badge>${securityHTML("security.hero.loading", "Считываем состояние…")}</div>
          <div class="security-score-line"><span>${securityHTML("security.hero.score", "Оценка защиты")}</span><b data-security-score dir="ltr">— / 100</b></div>
          <progress class="security-score-meter" data-security-score-meter max="100" value="0" aria-label="${securityHTML("security.hero.score_aria", "Оценка защиты данных")}"></progress>
          <small>${securityHTML("security.hero.score_note", "По проверкам, копиям и готовности отката")}</small>
        </div>
      </header>
      <div class="security-toolbar">
        <nav class="security-nav" aria-label="${securityHTML("security.nav.aria", "Разделы Центра безопасности")}">
          <button type="button" data-security-view="overview" aria-pressed="true">${securityHTML("legacy.overview", "Обзор")}</button>
          <button type="button" data-security-view="backups" aria-pressed="false">${securityHTML("security.nav.backups", "Копии и восстановление")}</button>
          <button type="button" data-security-view="storage" aria-pressed="false">${securityHTML("legacy.storage", "Хранилище")}</button>
          <button type="button" data-security-view="maintenance" aria-pressed="false">${securityHTML("security.nav.maintenance", "Обслуживание")}</button>
        </nav>
        <button type="button" class="security-refresh" data-security-refresh>↻ ${securityHTML("legacy.refresh", "Обновить")}</button>
      </div>
      <div class="security-operation" data-security-operation role="status" aria-live="polite" hidden></div>
      <div class="security-banner" data-security-banner><b>${securityHTML("security.overview.loading_title", "Загрузка статусов")}</b><span>${securityHTML("security.overview.loading_detail", "Считываем состояние хранилища, копий и точек восстановления.")}</span></div>

      <div class="security-view" data-security-panel="overview">
        <section class="security-recommendation">
        <div><span class="security-eyebrow">${securityHTML("security.overview.next_step", "Следующий шаг")}</span><b data-security-primary-title>${securityHTML("security.overview.check_status", "Проверить состояние")}</b><small data-security-primary-detail>${securityHTML("security.overview.next_detail", "Центр выбирает следующий безопасный шаг по реальным данным.")}</small></div>
        <button data-security-primary data-action="check">${securityHTML("security.action.execute", "Выполнить →")}</button>
      </section>
<div class="security-summary-grid" data-security-stats aria-label="${securityHTML("security.overview.stats_aria", "Основные показатели защиты")}"></div><section class="security-section"><div class="security-section-head"><h3>${securityHTML("security.overview.steps", "Три шага к сохранности данных")}</h3><p class="muted">${securityHTML("security.overview.steps_detail", "Проверь данные, сохрани копию отдельно от программы и убедись, что она читается.")}</p></div><div class="security-action-grid">          ${securityActionButtonHTML("data-security-check", "✅", securityText("security.action.integrity", "Проверить целостность ОС"), securityText("security.action.integrity_detail", "Проверяет файловую систему, задачи, календарь, совместимость старых данных, точки восстановления и хранилище."))}
          ${securityActionButtonHTML("data-security-backup", "📦", securityText("security.action.verified_backup", "Создать проверенный ZIP-бэкап"), securityText("security.action.verified_backup_detail", "Собирает полную переносимую копию, добавляет манифест и проверяет контрольные суммы до сохранения."))}
          ${securityActionButtonHTML("data-security-recovery-test", "🧪", securityText("security.action.recovery_test", "Проверить восстановление"), securityText("security.action.recovery_test_detail", "Создаёт временный архив в памяти, читает его обратно и проверяет, не изменяя текущие данные."))}</div></section>
      <section class="security-section security-check-panel">
        <div class="security-section-head"><h3>${securityHTML("security.overview.result", "Результат проверки")}</h3><p class="muted">${securityHTML("security.overview.result_detail", "Проверка файловой системы, задач, календаря, совместимости старых данных, точек восстановления и хранилища.")}</p></div>
        <div data-security-check-result>${securityCheckIdleHTML()}</div>
      </section>
</div>

      <div class="security-view" data-security-panel="backups" hidden>
        <section class="security-section security-simple-backups">
          <div class="security-section-head">
            <h3>${securityHTML("security.backups.heading", "Резервные копии данных")}</h3>
            <p class="muted">${securityHTML("security.backups.description", "Создай полный ZIP со всеми данными ZeTer OS или выбери сохранённый архив для проверки и восстановления. Данные не заменяются без подтверждения.")}</p>
          </div>
          <div class="security-inline-actions">
            <button type="button" data-security-backup>${securityHTML("security.backups.download", "Скачать резервную копию данных")}</button>
            <button type="button" data-security-import>${securityHTML("security.backups.upload", "Загрузить резервную копию данных")}</button>
          </div>
        </section>
      </div>

      <div class="security-view" data-security-panel="storage" hidden><div class="security-summary-grid" data-security-storage-stats></div>
        <section class="security-section security-folder-panel">
        <div class="security-section-head"><h3>${nativeMode ? securityHTML("security.storage.native_heading", "Папка данных ZeTer OS") : securityHTML("security.storage.browser_heading", "Автосохранение бэкапа в папку")}</h3><p class="muted">${nativeMode ? securityHTML("security.storage.native_description", "Папку выбирать не нужно: ZeTer OS автоматически сохраняет состояние, точки восстановления, логи, резервные копии и Windows-открываемые файлы рядом с программой.") : securityHTML("security.storage.browser_description", "Выбери одну папку на компьютере. ZeTer OS будет обновлять там zeter-os-state.json, изображения и человекочитаемые данные.")}</p></div>
        <div class="security-folder-status" data-security-folder-status></div>
        <p class="muted">${nativeMode ? securityHTML("security.storage.native_paths", "Основные файлы: data/zeter-os-state.json, data/restore-points.json, data/backups/, data/logs/ и data/Рабочие столы/. В data/Рабочие столы лежит по одному .docx-файлу на заметку/задачу, CSV/ICS для таблиц и календаря, а также обычные изображения. Не запускай app/index.html напрямую, если хочешь использовать эту папку data.") : securityHTML("security.storage.browser_permission", "Браузер не разрешает сохранить сам доступ к папке внутри ZIP-бэкапа. После переноса ОС на другой браузер или компьютер папку нужно выбрать заново.")}</p>
      </section>
<section class="security-section"><div class="security-action-grid">          ${securityActionButtonHTML("data-security-folder-save", "📁", nativeMode ? securityText("security.storage.open_folder", "Открыть папку data") : securityText("security.storage.choose_folder", "Выбрать папку автосохранения"), nativeMode ? securityText("security.storage.open_folder_detail", "Открывает реальную папку состояния, резервных копий, журналов и Windows-файлов.") : securityText("security.storage.choose_folder_detail", "Разрешает ZeTer OS автоматически обновлять JSON, изображения и читаемые данные в выбранной папке."))}
${nativeMode ? securityActionButtonHTML("data-security-readable-folder", "🗂️", securityText("security.storage.open_readable", "Открыть Windows-копии"), securityText("security.storage.open_readable_detail", "Открывает папку с DOCX, CSV, ICS, изображениями и другими обычными файлами для чтения вне ZeTer OS.")) : ""}
          ${securityActionButtonHTML("data-security-folder-save-now", "💾", securityText("security.storage.save_now", "Сохранить состояние сейчас"), nativeMode ? securityText("security.storage.save_native_detail", "Немедленно обновляет data/zeter-os-state.json и Windows-читаемые копии.") : securityText("security.storage.save_browser_detail", "Немедленно записывает и перечитывает резервную копию в выбранной внешней папке."))}</div></section>
<div class="security-main-layout">
        <section class="security-section">
          <div class="security-section-head"><h3>${securityHTML("security.storage.risk_heading", "Хранилище и риск")}</h3><p class="muted">${nativeMode ? securityHTML("security.storage.risk_native", "Размер состояния и папки data рядом с программой.") : securityHTML("security.storage.risk_browser", "Объём данных, квота браузера и риск переполнения.")}</p></div>
          <div class="security-storage-stack" data-security-storage></div>
        </section>
      <section class="security-section">
          <div class="security-section-head"><h3>${securityHTML("security.storage.service_data", "Служебные данные")}</h3><p class="muted">${securityHTML("security.storage.service_detail", "Последние системные события и текущий режим хранения.")}</p></div>
          <div class="monitor-kv" data-security-kv></div>
        </section>
</div></div>

      <div class="security-view" data-security-panel="maintenance" hidden>
        <section class="security-section">
        <div class="security-section-head"><h3>${securityHTML("security.maintenance.cleanup", "Безопасная очистка")}</h3><p class="muted">${securityHTML("security.maintenance.cleanup_warning", "Сначала рассчитывается объём и количество объектов. Следы удаления из старых версий, история и точки восстановления никогда не выбраны заранее.")}</p></div>
        <div class="security-cleanup-grid">
          <label><input type="checkbox" data-security-clean="legacy" checked> ${securityHTML("security.maintenance.legacy", "Старые ключи и базы ZeTer OS")}</label>
          <label><input type="checkbox" data-security-clean="cache" checked> ${securityHTML("security.maintenance.cache", "Устаревшие PWA-кеши")}</label>
          <label><input type="checkbox" data-security-clean="temporary" ${nativeMode ? "checked" : "disabled"}> ${securityHTML("security.maintenance.temp", "Служебные временные файлы")}${nativeMode ? "" : securityHTML("security.maintenance.native_only", " · только при запуске через Python")}</label>
          <label><input type="checkbox" data-security-clean="logs" ${nativeMode ? "" : "disabled"}> ${securityHTML("security.maintenance.logs", "Старые части журналов")}${nativeMode ? "" : securityHTML("security.maintenance.native_only", " · только при запуске через Python")}</label>
          <label><input type="checkbox" data-security-clean="backups" ${nativeMode ? "" : "disabled"}> ${securityHTML("security.maintenance.old_backups", "Автокопии старше 90 дней")}${nativeMode ? "" : securityHTML("security.maintenance.native_only", " · только при запуске через Python")}</label>
          <label><input type="checkbox" data-security-clean="history"> ${securityHTML("security.maintenance.history", "История отмены действий")}</label>
        </div>
        <div class="security-cleanup-summary" data-security-cleanup-summary>${securityHTML("security.maintenance.calculating", "Выполняю предварительный расчёт…")}</div>
                  ${securityActionButtonHTML("data-security-clean-old", "🧹", securityText("security.maintenance.cleanup_action", "Рассчитать и очистить выбранное"), securityText("security.maintenance.cleanup_detail", "Показывает точный план, запрашивает подтверждение и сообщает фактически освобождённое место."), "warn")}
      </section>
      <section class="security-section">
        <div class="security-section-head"><h3>${securityHTML("security.maintenance.journal", "Журнал защиты")}</h3><p class="muted">${securityHTML("security.maintenance.journal_detail", "Последние проверки, бэкапы, восстановления, очистки и ошибки. Содержимое документов и парольные фразы сюда не записываются.")}</p></div>
        <div class="security-journal" data-security-journal><p class="muted">${securityHTML("security.maintenance.journal_empty", "Событий пока нет.")}</p></div>
                  ${securityActionButtonHTML("data-security-diagnostic", "🧾", securityText("security.maintenance.diagnostic", "Сохранить диагностический отчёт"), securityText("security.maintenance.diagnostic_detail", "Экспортирует безопасную техническую сводку без текстов документов, изображений и паролей."))}
      </section>
      <details class="security-section security-danger-zone"><summary>${securityHTML("security.maintenance.reset_heading", "Сброс данных и настроек")}</summary><div class="security-danger-content">
        <div class="security-section-head"><h3>${securityHTML("security.maintenance.danger", "Опасная зона")}</h3><p class="muted">${securityHTML("security.maintenance.reset_warning", "Перед сбросом создаются проверенный ZIP и аварийная точка. Полный сброс требует ввода слова СБРОС.")}</p></div>
        <label class="security-reset-scope"><span>${securityHTML("security.maintenance.reset_scope", "Что сбросить")}</span><select data-security-reset-scope><option value="settings">${securityHTML("security.maintenance.reset_appearance", "Только настройки оформления")}</option><option value="workspace">${securityHTML("security.maintenance.reset_workspace", "Пользовательские данные, сохранив настройки")}</option><option value="full">${securityHTML("security.maintenance.reset_full", "Полный сброс ZeTer OS")}</option></select></label>
                  ${securityActionButtonHTML("data-security-reset", "⚠️", securityText("security.maintenance.reset_prepare", "Подготовить безопасный сброс"), securityText("security.maintenance.reset_detail", "Создаёт страховочные копии, показывает точный состав операции и только затем запрашивает подтверждение."), "danger")}
      </div></details></div>
    `;
  }

  function securitySummaryCardHTML(label, value, note, tone = "") {
    return `<article class="security-summary-card ${escapeHtml(tone)}"><span class="security-summary-label">${escapeHtml(label)}</span><b class="security-summary-value">${escapeHtml(value)}</b><small class="security-summary-note">${escapeHtml(note)}</small></article>`;
  }

  function securitySummaryCardsHTML(cards = []) {
    return cards.map(card => securitySummaryCardHTML(card.label, card.value, card.note, card.tone)).join("");
  }

  function securityBannerHTML(title, text) {
    return `<b>${escapeHtml(title)}</b><span>${escapeHtml(text)}</span>`;
  }

  function securityFolderStatusHTML(status = {}) {
    const params = status.noteKey === "security.folder.selected_detail"
      ? { name: status.noteParams?.name || securityText("security.folder.unnamed", "без имени") } : status.noteParams;
    const note = status.noteKey ? securityText(status.noteKey, status.note, params) : status.note;
    return `<div class="security-folder-card ${escapeHtml(status.tone)}">
        <b>${escapeHtml(localizedModelLabel(status))}</b>
        <span dir="auto">${escapeHtml(note)}</span>
      </div>`;
  }

  function restorePointCardHTML(point = {}, bytesToHuman = value => String(value || 0)) {
    const item = describeRestorePoint(point);
    const summary = item.summary || {};
    const when = item.createdAt ? new Date(item.createdAt).toLocaleString("ru-RU") : "Дата неизвестна";
    const reasonLabels = { manual: "Создана вручную", automatic: "Автоматическая защита", "pre-import": "Перед импортом", "pre-restore": "Перед восстановлением", "pre-reset": "Перед сбросом", "pre-fix": "Перед исправлением" };
    return `<article class="security-restore-card">
      <div class="security-restore-head"><div><b>${escapeHtml(item.name)}</b><small>${escapeHtml(reasonLabels[item.reason] || item.reason)} · ${escapeHtml(when)}</small></div>${securityBadgeHTML(item.verified ? "Проверена" : "Не проверена", item.verified ? "ok" : "warn")}</div>
      <div class="security-restore-summary"><span>Файлы: <b>${Number(summary.files || 0)}</b></span><span>Задачи: <b>${Number(summary.tasks || 0)}</b></span><span>События: <b>${Number(summary.events || 0)}</b></span><span>Размер: <b>${escapeHtml(bytesToHuman(item.sizeBytes))}</b></span></div>
      <div class="security-inline-actions">
        <button data-security-restore-id="${escapeHtml(item.id)}"><b>Восстановить</b><small>Заменит текущее состояние после создания страховочной точки.</small></button>
        <button data-security-export-restore-id="${escapeHtml(item.id)}"><b>Экспортировать</b><small>Создаст отдельный проверенный ZIP из этой точки.</small></button>
        <button class="danger-btn" data-security-delete-restore-id="${escapeHtml(item.id)}"><b>Удалить</b><small>Удалит только выбранную точку после подтверждения.</small></button>
      </div>
    </article>`;
  }

  function localizedSecurityBytes(bytes, fallback) {
    const localizer = window.ZETER_LOCALIZATION;
    if (!localizer || !Number.isFinite(bytes)) return fallback(bytes);
    const units = ["byte", "kilobyte", "megabyte", "gigabyte", "terabyte"];
    let value = Math.max(0, bytes), index = 0;
    while (value >= 1024 && index < units.length - 1) { value /= 1024; index++; }
    const digits = index && value < 10 ? 1 : 0;
    return new Intl.NumberFormat(localizer.language(), { style: "unit", unit: units[index], unitDisplay: "short", minimumFractionDigits: digits, maximumFractionDigits: digits }).format(value);
  }

  function resetScopeText(scope) {
    switch (scope) {
      case "settings": return securityText("security.reset.scope_settings", "только настройки оформления");
      case "workspace": return securityText("security.reset.scope_workspace", "пользовательские данные с сохранением настроек");
      case "full": return securityText("security.reset.scope_full", "всё текущее состояние ZeTer OS");
      default: return scope;
    }
  }

  function restorePointDisplayName(point = {}, fallback) {
    const original = point?.name || fallback || securityText("security.restore.default_name", "Точка восстановления");
    if (!window.ZETER_LOCALIZATION) return original;
    const metadata = protectionUtils.restorePointNameFields(point);
    switch (metadata.nameKind) {
      case "automatic": return securityText("security.restore.automatic_name", "Автоматическая точка");
      case "safety": return securityText("security.restore.safety_name", "Страховочная точка");
      case "selective": return securityText("security.restore.before_selective", "Перед выборочным восстановлением");
      case "restore": return securityText("security.restore.before_restore", "Перед восстановлением");
      case "import": return securityText("security.restore.before_import", "Перед импортом");
      case "cleanup": return securityText("security.restore.before_cleanup", "Перед очисткой");
      case "fix": return securityText("security.restore.before_fix", "Перед безопасным исправлением");
      case "reset": return securityText("security.restore.before_reset", "Перед сбросом: {scope}", { scope: resetScopeText(metadata.nameScope) });
      default: return original;
    }
  }

  function restorePointJournalParams(point) {
    return { name: String(point.name || point.id || ""), ...protectionUtils.restorePointNameFields(point) };
  }

  function restorePointDate(timestamp) {
    return new Date(timestamp).toLocaleString(window.ZETER_LOCALIZATION?.language() || "ru-RU", { calendar: "gregory" });
  }

  function localizedJournalEntry(entry, bytesToHuman) {
    const original = { title: entry.title || securityText("security.journal.event", "Событие защиты"), detail: entry.detail };
    if (!window.ZETER_LOCALIZATION || entry.messageVersion !== 1) return original;
    const normalized = protectionUtils.normalizeJournal([entry])[0];
    const p = normalized?.messageParams;
    if (!p) return original;
    if (entry.type === "integrity") {
      const total = p.bad + p.warn;
      return {
        title: total ? securityText("security.journal.integrity_warn", entry.title) : securityText("security.journal.integrity_ok", entry.title),
        detail: total ? securityText("security.check.problems", entry.detail, { total, bad: p.bad, warn: p.warn }) : securityText("security.check.success", entry.detail)
      };
    }
    if (entry.type === "integrity-fix") return {
      title: securityText("security.journal.integrity_fix", entry.title),
      detail: p.name ? securityText("security.journal.integrity_fix_detail", entry.detail, { ...p, name: restorePointDisplayName(p) }) : securityText("security.journal.integrity_fix_no_name", entry.detail, { total: p.total })
    };
    if (entry.type === "cleanup") return {
      title: securityText("security.journal.cleanup_done", entry.title),
      detail: securityText("security.cleanup.result", entry.detail, { ...p, size: localizedSecurityBytes(p.freedBytes, bytesToHuman) })
    };
    if (entry.type === "reset") return {
      title: securityText("security.journal.reset_prepared", entry.title),
      detail: resetScopeText(p.scope)
    };
    const knownError = protectionUtils.localizedBackupError(p.errorMessage);
    if (entry.type === "import") return p.outcome === "success" ? {
      title: securityText("security.import.success", entry.title),
      detail: [p.name || securityText("security.import.journal_name", "бэкап"), p.encrypted ? securityText("security.import.journal_encrypted", "зашифрован") : "", p.verified ? securityText("security.import.journal_verified", "контрольные суммы проверены") : securityText("security.import.journal_legacy", "legacy-формат")].filter(Boolean).join(" · ")
    } : {
      title: p.outcome === "rolled-back" ? securityText("security.import.rollback", entry.title) : securityText("security.import.failed", entry.title), detail: knownError || entry.detail
    };
    if (entry.type === "encrypted-backup") return {
      title: securityText("security.encrypt.created", entry.title),
      detail: [p.name, localizedSecurityBytes(p.sizeBytes, bytesToHuman)].join(" · ")
    };
    if (entry.type === "recovery-test") return p.outcome === "verified" ? {
      title: securityText("security.recovery.test_ok", entry.title),
      detail: securityText("security.recovery.test_files", entry.detail, { count: p.count, size: localizedSecurityBytes(p.sizeBytes, bytesToHuman) })
    } : {
      title: securityText("security.recovery.test_failed", entry.title),
      detail: p.outcome === "invalid-zip" ? securityText("security.recovery.test_invalid", entry.detail) : knownError || entry.detail
    };
    if (entry.type === "backup") return {
      title: p.source === "pre-reset" ? securityText("security.journal.backup_reset", entry.title) : p.source === "pre-cleanup" ? securityText("security.journal.backup_cleanup", entry.title) : securityText("security.journal.backup", entry.title),
      detail: [p.name, localizedSecurityBytes(p.sizeBytes, bytesToHuman)].join(" · ")
    };
    if (entry.type === "restore-point" || entry.type === "restore-export") return {
      title: entry.type === "restore-point" ? securityText("security.restore.created", entry.title) : securityText("security.restore.exported", entry.title),
      detail: [restorePointDisplayName(p), localizedSecurityBytes(p.sizeBytes, bytesToHuman)].join(" · ")
    };
    if (entry.type === "restore-delete") return {
      title: securityText("security.restore.deleted", entry.title),
      detail: restorePointDisplayName(p)
    };
    if (entry.type === "restore") return {
      title: securityText("security.restore.applied", entry.title),
      detail: [restorePointDisplayName(p), restorePointDate(p.createdAt)].join(" · ")
    };
    return original;
  }

  function securityJournalHTML(entries = [], bytesToHuman = value => String(value || 0)) {
    const items = Array.isArray(entries) ? entries.slice(0, 16) : [];
    if (!items.length) {
      const message = securityHTML("security.journal.empty", "Событий защиты пока нет. После первой проверки или бэкапа здесь появится запись.");
      return `<p class="muted">${message}</p>`;
    }
    return items.map(entry => {
      const { title, detail } = localizedJournalEntry(entry, bytesToHuman);
      return `<article class="security-journal-entry ${escapeHtml(entry.tone || "info")}">
      <time>${escapeHtml(new Date(Number(entry.at || 0)).toLocaleString(window.ZETER_LOCALIZATION?.language() || "ru-RU", { calendar: "gregory" }))}</time>
      <div><b dir="auto">${escapeHtml(title)}</b>${detail ? `<small dir="auto">${escapeHtml(detail)}</small>` : ""}</div>
    </article>`;
    }).join("");
  }

  function cleanupSummaryHTML(preview = {}, bytesToHuman = value => String(value || 0)) {
    const totalBytes = Number(preview.reclaimBytes || 0) + Number(preview.estimatedBrowserBytes || 0);
    const summary = securityText("security.cleanup.summary", "Старые записи удаления: {deleted} · история: {history} · точки: {points} · старые ключи: {keys} · служебные файлы: {files} · можно освободить не менее {size}.", {
      deleted: Number(preview.legacyDeletedItems || 0), history: Number(preview.historyItems || 0),
      points: Number(preview.restorePoints || 0), keys: Number(preview.legacyKeys || 0),
      files: Number(preview.nativeFiles || 0), size: bytesToHuman(totalBytes)
    });
    const heading = securityHTML("security.cleanup.heading", "Предварительный расчёт");
    return `<b>${heading}</b><span>${escapeHtml(summary)}</span>`;
  }

  function recommendedSecurityAction(snapshot = {}) {
    if (snapshot.status?.tone === "bad") return { action: "check", title: securityText("security.recommendation.critical", "Проверить критичную проблему"), detail: localizedModelDetail(snapshot.status) || securityText("security.recommendation.critical_detail", "Нужно уточнить причину риска перед другими действиями.") };
    if (snapshot.meta?.lastIntegrityOutcome === "not_checked") return { action: "check", title: securityText("security.recommendation.first_check", "Выполнить первую проверку"), detail: securityText("security.recommendation.first_check_detail", "Подтвердит целостность файловой системы, задач, календаря и хранилища.") };
    if (!snapshot.meta?.lastBackupVerifiedAt) return { action: "backup", title: securityText("security.recommendation.first_backup", "Создать первый проверенный бэкап"), detail: securityText("security.recommendation.first_backup_detail", "Это даст переносимую копию, которую можно восстановить на другом компьютере.") };
    // No user-visible manual restore-point creation; prefer portable ZIP.
    if (snapshot.protection?.backup?.tone === "warn") return { action: "backup", title: securityText("security.recommendation.stale", "Обновить устаревший бэкап"), detail: localizedModelDetail(snapshot.protection.backup) };
    return { action: "backup", title: securityText("security.recommendation.refresh", "Обновить проверенный бэкап"), detail: securityText("security.recommendation.refresh_detail", "Текущая защита работает; свежая переносимая копия уменьшит возможную потерю данных.") };
  }

  function securityBadgeHTML(label, tone = "ok") {
    return `<span class="security-badge ${escapeHtml(tone)}">${escapeHtml(label)}</span>`;
  }

  function securityProblemHTML(problem = {}, index = 0) {
    const tone = problem.level === "bad" ? "bad" : "warn";
    const localizer = window.ZETER_LOCALIZATION;
    let message = problem.message || "";
    if (localizer && problem.messageKey) {
      const params = { ...problem.messageParams };
      for (const [name, descriptor] of Object.entries(problem.messageParamKeys || {})) {
        if (!descriptor?.key) continue;
        const translated = securityText(descriptor.key, "", descriptor.params);
        if (translated !== descriptor.key) params[name] = translated;
      }
      const translated = securityText(problem.messageKey, "", params);
      if (translated !== problem.messageKey) message = translated;
    }
    const number = localizer ? localizer.formatNumber(index + 1) : index + 1;
    return `<li class="${tone}"><b>${escapeHtml(number)}.</b> <span dir="auto">${escapeHtml(message)}</span></li>`;
  }

  function securityCheckResultHTML(check = {}, fixedCount = null) {
    const problems = Array.isArray(check.problems) ? check.problems : [];
    const status = check.statusKey ? securityText(check.statusKey, check.status, check.statusParams) : check.status || securityText("security.check.completed", "Проверка завершена.");
    const checkedAt = new Date(check.checkedAt || Date.now()).toLocaleString(window.ZETER_LOCALIZATION?.language() || "ru-RU", { calendar: "gregory" });
    const fixedMessage = fixedCount != null ? securityText("security.check.fixed", "Автоматически исправлено безопасных записей: {total}.", { total: fixedCount }) : "";
    const fixedText = fixedMessage ? `<p class="muted">${escapeHtml(fixedMessage)}</p>` : "";
    const fixLabel = escapeHtml(securityText("security.check.fix", "Исправить безопасные проблемы"));
    const okDetail = escapeHtml(securityText("security.check.ok_detail", "Файловая система, задачи, календарь, точки восстановления и хранилище читаются нормально."));
    const body = problems.length
      ? `<ul>${problems.map(securityProblemHTML).join("")}</ul><div class="choice-row"><button data-security-fix>${fixLabel}</button></div>`
      : `<p class="muted">${okDetail}</p>`;
    return `<div class="security-check-box ${problems.length ? "has-problems" : "ok"}">
      <div class="security-check-head"><b>${escapeHtml(status)}</b><span>${escapeHtml(checkedAt)}</span></div>
      ${fixedText}
      ${body}
    </div>`;
  }

  function securityCheckIdleHTML() {
    const message = securityHTML("security.overview.idle", "Нажми «Проверить целостность ОС», чтобы выполнить полную проверку данных.");
    return `<p class="muted">${message}</p>`;
  }

  function securityCenterAction(target) {
    const recovery = target?.closest?.("[data-recovery-action]");
    if (recovery) return { type: "recovery", name: recovery.dataset.recoveryAction, id: recovery.dataset.id, pinned: recovery.dataset.pinned };
    const primary = target?.closest?.("[data-security-primary]");
    if (primary) return { type: primary.dataset.action || "check" };
    if (target?.closest?.("[data-security-backup]")) return { type: "backup" };
    if (target?.closest?.("[data-security-encrypted-backup]")) return { type: "encrypted-backup" };
    if (target?.closest?.("[data-security-import]")) return { type: "import" };
    if (target?.closest?.("[data-security-recovery-test]")) return { type: "recovery-test" };
    if (target?.closest?.("[data-security-refresh]")) return { type: "refresh" };
    // Restore points are created internally before destructive recovery only.
    if (target?.closest?.("[data-security-restore-latest]")) return { type: "restore-latest" };
    if (target?.closest?.("[data-security-folder-save]")) return { type: "folder-save" };
    if (target?.closest?.("[data-security-readable-folder]")) return { type: "readable-folder" };
    if (target?.closest?.("[data-security-folder-save-now]")) return { type: "folder-save-now" };
    if (target?.closest?.("[data-security-clean-old]")) return { type: "clean-old" };
    if (target?.closest?.("[data-security-reset]")) return { type: "reset" };
    if (target?.closest?.("[data-security-check]")) return { type: "check" };
    if (target?.closest?.("[data-security-fix]")) return { type: "fix" };
    if (target?.closest?.("[data-security-policy-save]")) return { type: "policy-save" };
    if (target?.closest?.("[data-security-diagnostic]")) return { type: "diagnostic" };
    const restore = target?.closest?.("[data-security-restore-id]");
    if (restore) return { type: "restore-id", id: restore.dataset.securityRestoreId || "" };
    const exportRestore = target?.closest?.("[data-security-export-restore-id]");
    if (exportRestore) return { type: "export-restore-id", id: exportRestore.dataset.securityExportRestoreId || "" };
    const deleteRestore = target?.closest?.("[data-security-delete-restore-id]");
    if (deleteRestore) return { type: "delete-restore-id", id: deleteRestore.dataset.securityDeleteRestoreId || "" };
    return null;
  }

  function renderSecurityCheckResult(node, check, fixedCount = null) {
    if (!node) return;
    node.innerHTML = securityCheckResultHTML(check, fixedCount);
  }

  function renderSecuritySnapshot(root, snapshot, options = {}) {
    if (!root || !snapshot) return;
    const {
      nativeMode = false,
      formatSecurityTime = value => String(value || ""),
      bytesToHuman = value => String(value || 0),
      restoreLimit = 0,
      storageRuntime = {},
      browserPersistenceAvailable = false,
      securityStorageMetersHTML = () => "",
      securityKvRowsHTML = () => ""
    } = options;
    const find = selector => root.querySelector?.(selector);
    const overall = snapshot.protection || { ...snapshot.status, score: 0 };
    const badge = find("[data-security-main-badge]");
    if (badge) {
      badge.className = `security-hero-badge ${overall.tone}`;
      badge.textContent = localizedModelLabel(overall);
    }
    const score = find("[data-security-score]");
    const scoreValue = Math.max(0, Math.min(100, Number(overall.score) || 0));
    if (score) score.textContent = `${scoreValue} / 100`;
    const scoreMeter = find("[data-security-score-meter]");
    if (scoreMeter) scoreMeter.value = scoreValue;
    const recommendation = recommendedSecurityAction(snapshot);
    const primary = find("[data-security-primary]");
    if (primary) {
      primary.dataset.action = recommendation.action;
      primary.textContent = ({ check: securityText("security.action.check_data", "Проверить данные →"), backup: securityText("security.action.create_backup", "Создать бэкап →"), "restore-point": securityText("security.action.create_point", "Создать точку →") })[recommendation.action] || securityText("security.action.execute", "Выполнить →");
    }
    const primaryTitle = find("[data-security-primary-title]");
    if (primaryTitle) primaryTitle.textContent = recommendation.title;
    const primaryDetail = find("[data-security-primary-detail]");
    if (primaryDetail) primaryDetail.textContent = recommendation.detail;
    const banner = find("[data-security-banner]");
    if (banner) {
      let title = localizedModelLabel(overall);
      let text = [overall.data, overall.backup, overall.recovery].map(localizedModelDetail).filter(Boolean).join(" ") || localizedModelDetail(snapshot.status);
      let tone = overall.tone;
      if (snapshot.restoreError) {
        title = securityText("security.restore.heading", "Точки восстановления");
        text = snapshot.restoreErrorKey === "security.restore.list_read_failed" ? securityText("security.restore.list_read_failed", snapshot.restoreError) : snapshot.restoreError;
        tone = "warn";
      } else if (snapshot.risk?.tone !== "ok") {
        title = securityText("security.card.risk_title", "Риск переполнения: {level}", { level: localizedModelLabel(snapshot.risk) });
        text = localizedModelDetail(snapshot.risk);
        tone = snapshot.risk.tone;
      }
      banner.className = `security-banner ${tone}`;
      banner.innerHTML = securityBannerHTML(title, text);
    }
    const policy = normalizeProtectionPolicy(snapshot.meta?.protectionPolicy);
    const effectiveLimit = Math.min(restoreLimit || 12, policy.restoreLimit);
    const stats = find("[data-security-stats]");
    const cards = [
      { label: securityText("security.card.integrity", "Целостность данных"), value: localizedModelLabel(overall.data) || localizedModelLabel(snapshot.status), note: localizedModelDetail(overall.data) || localizedModelDetail(snapshot.status), tone: overall.data?.tone || snapshot.status.tone },
      { label: securityText("security.card.portable", "Переносимый бэкап"), value: localizedModelLabel(overall.backup) || securityText("security.card.unknown", "Неизвестно"), note: localizedModelDetail(overall.backup) || "", tone: overall.backup?.tone || "warn" },
      { label: securityText("security.card.recovery", "Готовность отката"), value: localizedModelLabel(overall.recovery) || securityText("security.card.unknown", "Неизвестно"), note: localizedModelDetail(overall.recovery) || "", tone: overall.recovery?.tone || "warn" },
      { label: securityText("security.card.autosave", "Автосохранение"), value: formatSecurityTime(snapshot.lastAutosaveAt), note: nativeMode ? securityText("security.card.native_save", "JSON + Windows-копии: data/Рабочие столы") : (storageRuntime.fallback ? securityText("security.card.fallback", "Аварийный режим через localStorage") : securityText("security.card.indexeddb", "Основное состояние хранится в IndexedDB")) },
      { label: "ZIP-бэкап", value: formatSecurityTime(snapshot.meta.lastFullBackupAt, "Бэкап ещё не создавался"), note: snapshot.meta.lastFullBackupSize ? `${bytesToHuman(snapshot.meta.lastFullBackupSize)} · ${snapshot.meta.lastFullBackupName || "ZIP"}` : "ZIP-файл ещё не создавался" },
      { label: securityText("security.restore.heading", "Точки восстановления"), value: String(window.ZETER_LOCALIZATION?.formatNumber(Number(snapshot.restoreCount || 0)) ?? snapshot.restoreCount), note: snapshot.restoreCount ? `Доступно до ${effectiveLimit} последних точек` : "Точек восстановления пока нет" },
      { label: nativeMode ? "Папка данных" : "Папка бэкапа", value: snapshot.externalSave.label, note: snapshot.externalSave.folderName ? snapshot.externalSave.folderName : snapshot.externalSave.note, tone: snapshot.externalSave.tone },
      { label: securityText("security.card.state_size", "Размер состояния"), value: bytesToHuman(snapshot.stateBytes), note: nativeMode ? securityText("security.card.state_native", "Файл состояния в папке data") : securityText("security.card.state_browser", "Доп. настройки в localStorage: {size}", { size: bytesToHuman(snapshot.localSettingsBytes) }) },
      { label: securityText("security.card.storage_risk", "Риск переполнения"), value: localizedModelLabel(snapshot.risk), note: localizedModelDetail(snapshot.risk), tone: snapshot.risk.tone }
    ];
    if (stats) stats.innerHTML = securitySummaryCardsHTML(cards.slice(0, 3));
    const copyStats = find("[data-security-copy-stats]");
    if (copyStats) copyStats.innerHTML = securitySummaryCardsHTML([cards[4], cards[5]]);
    const storageStats = find("[data-security-storage-stats]");
    if (storageStats) storageStats.innerHTML = securitySummaryCardsHTML([cards[3], cards[7], cards[8]]);
    const storage = find("[data-security-storage]");
    if (storage) storage.innerHTML = securityStorageMetersHTML({
      nativeMode,
      stateBytes: snapshot.stateBytes,
      dataUsageBytes: snapshot.usage,
      readableBytes: snapshot.nativeInfo?.readableBytes || 0,
      readableFiles: snapshot.nativeInfo?.readableFiles || 0,
      localSettingsBytes: snapshot.localSettingsBytes,
      quota: snapshot.quota,
      usage: snapshot.usage,
      statePct: snapshot.statePct,
      usagePct: snapshot.usagePct,
      riskTone: snapshot.risk.tone
    });
    const kvBox = find("[data-security-kv]");
    if (kvBox) kvBox.innerHTML = securityKvRowsHTML({
      nativeMode,
      dataFolder: snapshot.externalSave.folderName || "data",
      backupDir: snapshot.nativeInfo?.backupDir || "data/backups",
      readableDir: snapshot.nativeInfo?.readableDir || "data/Рабочие столы",
      logFile: snapshot.nativeInfo?.logFile || "data/logs/zeter-os.log",
      lastLoadedText: formatSecurityTime(snapshot.lastLoadedAt, "После запуска ещё не фиксировалась"),
      lastCheckText: formatSecurityTime(snapshot.meta.lastIntegrityCheckAt, "Ещё не выполнялась"),
      integrityStatus: localizedModelDetail({ text: snapshot.meta.lastIntegrityStatus, ...securityUtils.securityStoredIntegrityDisplay(snapshot.meta) }) || "Проверка ещё не выполнялась",
      lastError: storageRuntime.lastError || "Нет",
      browserStorageText: storageRuntime.fallback ? "localStorage · аварийный режим" : "IndexedDB",
      backupFolderText: snapshot.externalSave.folderName || localizedModelLabel(snapshot.externalSave),
      persistenceText: browserPersistenceAvailable ? "Разрешено браузером" : "Обычный режим браузера"
    });
    const folderStatus = find("[data-security-folder-status]");
    if (folderStatus) folderStatus.innerHTML = securityFolderStatusHTML(snapshot.externalSave);
    const restoreList = find("[data-security-restore-list]");
    if (restoreList) restoreList.innerHTML = snapshot.restorePoints?.length
      ? snapshot.restorePoints.map(point => restorePointCardHTML(point, bytesToHuman)).join("")
      : `<p class="muted">Точек пока нет. Создай первую точку перед крупным изменением.</p>`;
    const policySelect = find("[data-security-policy]");
    if (policySelect) policySelect.value = policy.profile;
    const profile = protectionProfile(policy.profile);
    const policyStatus = find("[data-security-policy-status]");
    if (policyStatus) policyStatus.textContent = policy.autoRestoreHours
      ? `${profile.label}: автоматическая точка раз в ${policy.autoRestoreHours} ч., хранится до ${policy.restoreLimit}, проверенный бэкап считается свежим ${policy.verifiedBackupMaxAgeDays} дн.`
      : `${profile.label}: автоматические точки отключены; ручные точки и проверка бэкапов продолжают работать.`;
    const cleanup = find("[data-security-cleanup-summary]");
    if (cleanup) cleanup.innerHTML = cleanupSummaryHTML(snapshot.cleanupPreview, bytesToHuman);
    const journal = find("[data-security-journal]");
    if (journal) journal.innerHTML = securityJournalHTML(snapshot.meta?.journal, bytesToHuman);
  }

  function createSecurityCenterApp(integration = {}) {
    const {
      document,
      nativeMode = false,
      collectSecuritySnapshot = async () => ({}),
      collectCleanupPreview = async () => ({}),
      readTimeoutMs = 15000,
      scheduleReadTimeout = (callback, delay) => setTimeout(callback, delay),
      clearReadTimeout = timer => clearTimeout(timer),
      renderOptions = {},
      exportBackup = async () => {},
      exportEncryptedBackup = async () => {},
      openImport = () => {},
      toast = () => {},
      createRestorePoint = async () => {},
      restoreLatestPoint = async () => {},
      chooseExternalSaveFolder = async () => {},
      openReadableFolder = async () => ({}),
      writeExternalBackup = async () => {},
      cleanOldData = async () => {},
      resetOs = async () => {},
      runIntegrityCheck = async () => ({ problems: [] }),
      fixSafeProblems = async () => {},
      runRecoveryTest = async () => {},
      restorePointById = async () => {},
      exportRestorePoint = async () => {},
      deleteRestorePoint = async () => {},
      setProtectionProfile = async () => {},
      exportDiagnosticReport = async () => {},
      recoveryController = null,
      driveController = null
    } = integration;
    if (!document?.createElement) throw new Error("Security center requires a document.");
    const root = document.createElement("div");
    root.className = "app-shell security-center-app";
    root.innerHTML = securityCenterShellHTML(nativeMode);

    let currentView = "overview";
    const showView = view => {
      currentView = view;
      for (const panel of root.querySelectorAll("[data-security-panel]")) panel.hidden = panel.dataset.securityPanel !== view;
      for (const button of root.querySelectorAll("[data-security-view]")) button.setAttribute("aria-pressed", String(button.dataset.securityView === view));
      root.scrollTop = 0;
    };
    const operation = root.querySelector("[data-security-operation]");
    const report = (message, failed = false) => {
      operation.hidden = !message;
      operation.textContent = message;
      operation.classList.toggle("bad", failed);
    };
    let statusLoading = false, actionBusy = false, readRevision = 0, extrasRevision = 0;
    const setBusy = busy => {
      root.setAttribute("aria-busy", String(busy || statusLoading));
      for (const button of root.querySelectorAll("button:not([data-security-view])")) button.disabled = busy || (button.dataset.recoveryAction === "configure" && !root.dataset.vaultInitialized);
      for (const input of root.querySelectorAll(".security-vault-settings input")) input.disabled = busy || !root.dataset.vaultInitialized;
      // No Google Drive panel to refresh while changing buttons.
    };

    // Deadlines apply only to read-only presentation work. An unresolved native
    // read keeps its slot, so retry never starts a stack of abandoned requests.
    const pendingReads = new Map(), extraJobs = new Map(), loadedExtras = new Set(), queuedExtras = new Set();
    function drainExtras() {
      if (actionBusy) return;
      for (const view of queuedExtras) {
        if (currentView === view && !pendingReads.has(view) && !extraJobs.has(view)) {
          queuedExtras.delete(view);
          loadExtras(view, true);
        }
      }
    }
    function queueExtras(view) {
      if (queuedExtras.has(view)) return;
      queuedExtras.add(view);
      const pending = pendingReads.get(view);
      if (pending) pending.then(drainExtras, drainExtras);
      else drainExtras();
    }
    let queuedSnapshot = false, queuedReadTimer = null;
    function drainSnapshotRefresh() {
      if (!queuedSnapshot || actionBusy || pendingReads.has("snapshot")) return;
      queuedSnapshot = false;
      clearReadTimeout(queuedReadTimer);
      refresh().catch(error => report(securityText("security.operation.status_unavailable", "Статусы недоступны: {error}. Повтори чтение кнопкой «Обновить».", { error: error?.message || error }), true));
    }
    function queueSnapshotRefresh() {
      if (queuedSnapshot) return;
      queuedSnapshot = true;
      const banner = root.querySelector("[data-security-banner]");
      banner.className = "security-banner warn";
      banner.innerHTML = securityBannerHTML(securityText("security.read.queued", "Обновление статусов ожидает чтения"), securityText("security.read.queued_detail", "Действие завершено. Свежие показатели появятся после завершения предыдущего чтения; остальные действия доступны."));
      queuedReadTimer = scheduleReadTimeout(() => {
        if (queuedSnapshot) banner.innerHTML = securityBannerHTML(securityText("security.read.slow", "Чтение занимает слишком долго"), securityText("security.read.slow_detail", "Проверь доступность папки или диска. После завершения чтения показатели обновятся автоматически; остальные действия доступны."));
      }, readTimeoutMs);
      pendingReads.get("snapshot")?.then(drainSnapshotRefresh, drainSnapshotRefresh);
    }
    function readStatus(key, task) {
      if (pendingReads.has(key)) return Promise.reject(new Error(securityText("security.read.pending", "Предыдущее чтение ещё выполняется. Другие действия доступны; повтори обновление после его завершения.")));
      const raw = Promise.resolve().then(task);
      pendingReads.set(key, raw);
      raw.then(() => pendingReads.delete(key), () => pendingReads.delete(key));
      return new Promise((resolve, reject) => {
        const timer = scheduleReadTimeout(() => reject(new Error(securityText("security.read.timeout", "Чтение занимает слишком долго. Проверь доступность папки или диска и повтори обновление."))), readTimeoutMs);
        raw.then(resolve, reject).finally(() => clearReadTimeout(timer));
      });
    }
    function loadExtras(view, force = false) {
      // Backups now has only local import/export; no history/cloud reads.
      if (view === "backups") return Promise.resolve();
      if (!["maintenance"].includes(view) || (!force && loadedExtras.has(view))) return Promise.resolve();
      if (extraJobs.has(view)) return extraJobs.get(view);
      if (pendingReads.has(view)) { queueExtras(view); return Promise.resolve(); }
      queuedExtras.delete(view);
      const revision = extrasRevision;
      const box = root.querySelector(view === "backups" ? "[data-vault-status]" : "[data-security-cleanup-summary]");
      if (box) box.textContent = view === "backups" ? "Читаем историю копий… Остальные действия доступны." : securityText("security.cleanup.loading", "Рассчитываем объём очистки… Остальные действия доступны.");
      const job = readStatus(view, () => view === "backups" ? recoveryController?.refresh(root) : collectCleanupPreview()).then(preview => {
        if (revision !== extrasRevision) return;
        if (view === "maintenance" && box) box.innerHTML = cleanupSummaryHTML(preview, renderOptions.bytesToHuman);
        loadedExtras.add(view);
      }).catch(error => {
        if (revision !== extrasRevision) return;
        if (box) box.textContent = securityText("security.cleanup.failed", "Расчёт очистки недоступен: {error}. Нажми «Обновить» или открой раздел повторно.", { error: error?.message || error });
      }).finally(() => {
        extraJobs.delete(view); setBusy(actionBusy);
        if (revision !== extrasRevision) queueExtras(view);
      });
      extraJobs.set(view, job);
      return job;
    }
    root.querySelector("[data-security-cleanup-summary]").textContent = securityText("security.cleanup.waiting", "Расчёт доступен в разделе «Обслуживание».");
    let snapshotFailed = false;
    const refresh = async ({deferIfPending = true} = {}) => {
      if (deferIfPending && pendingReads.has("snapshot")) { queueSnapshotRefresh(); return; }
      const revision = ++readRevision;
      statusLoading = true;
      setBusy(actionBusy);
      try {
        const snapshot = await readStatus("snapshot", () => collectSecuritySnapshot({includeCleanup:false}));
        if (revision !== readRevision) return;
        renderSecuritySnapshot(root, snapshot, { ...renderOptions, nativeMode });
        if (loadedExtras.has("maintenance")) loadedExtras.delete("maintenance");
        loadExtras(currentView, true);
        snapshotFailed = false;
      } catch (error) {
        if (revision !== readRevision) return;
        snapshotFailed = true;
        const banner = root.querySelector("[data-security-banner]");
        banner.className = "security-banner bad";
        banner.innerHTML = securityBannerHTML(securityText("security.operation.status_title", "Статусы не обновлены"), securityText("security.operation.status_detail", "Не удалось прочитать состояние: {error}. Нажми «Обновить», чтобы повторить. Показатели предыдущего чтения могут быть устаревшими.", { error: error?.message || securityText("security.operation.unknown_error", "неизвестная ошибка") }));
        const badge = root.querySelector("[data-security-main-badge]");
        badge.className = "security-hero-badge warn";
        badge.textContent = securityText("security.operation.status_unconfirmed", "Состояние не подтверждено");
        root.querySelector("[data-security-score]").textContent = "— / 100";
        root.querySelector("[data-security-score-meter]").removeAttribute("value");
        throw error;
      } finally {
        if (revision === readRevision) statusLoading = false;
        setBusy(actionBusy);
      }
    };

    root.addEventListener("click", async event => {
      const navigation = event.target?.closest?.("[data-security-view]");
      if (navigation) { showView(navigation.dataset.securityView); if (!actionBusy) loadExtras(currentView); return; }
      const action = securityCenterAction(event.target);
      if (!action || actionBusy) return;
      const trigger = event.target?.closest?.("button");
      actionBusy = true;
      ++readRevision;
      ++extrasRevision;
      statusLoading = false;
      recoveryController?.invalidateRefresh?.(root);
      snapshotFailed = false;
      setBusy(true);
      report(securityText("security.operation.working", "Выполняется: {action}. Дождись результата.", { action: trigger?.querySelector("b")?.textContent || trigger?.textContent || securityText("security.operation.generic", "операция") }));
      try {
        if (action.type === "recovery") { await recoveryController?.action(action, root); return; }
        if (action.type === "backup") { await exportBackup(); await refresh(); return; }
        if (action.type === "encrypted-backup") { await exportEncryptedBackup(); await refresh(); return; }
        if (action.type === "import") { await openImport(); return; }
        if (action.type === "recovery-test") { await runRecoveryTest(); await refresh(); return; }
        if (action.type === "refresh") { await refresh({deferIfPending:false}); toast(securityText("security.operation.refreshed", "Статусы обновлены"), securityText("security.operation.refreshed_detail", "Центр безопасности перечитал состояние ZeTer OS.")); return; }
        // Manual restore-point creation is intentionally not exposed.
        if (action.type === "restore-latest") { await restoreLatestPoint(); return; }
        if (action.type === "restore-id") { await restorePointById(action.id); return; }
        if (action.type === "export-restore-id") { await exportRestorePoint(action.id); await refresh(); return; }
        if (action.type === "delete-restore-id") { await deleteRestorePoint(action.id); await refresh(); return; }
        if (action.type === "folder-save") { await chooseExternalSaveFolder(); await refresh(); return; }
        if (action.type === "readable-folder") {
          try {
            const info = await openReadableFolder();
            toast("Windows-папки открыты", info?.readableDir || "data/Рабочие столы");
          } catch (err) {
            toast("Не удалось открыть Windows-папки", err?.message || "Проверь запуск через run_zeter_os.py.");
          }
          await refresh();
          return;
        }
        if (action.type === "folder-save-now") { await writeExternalBackup(); await refresh(); return; }
        if (action.type === "clean-old") { await cleanOldData(root); await refresh(); return; }
        if (action.type === "reset") { await resetOs(root); return; }
        if (action.type === "policy-save") { await setProtectionProfile(root.querySelector?.("[data-security-policy]")?.value || "standard"); await refresh(); return; }
        if (action.type === "diagnostic") { await exportDiagnosticReport(); return; }
        if (action.type === "check") {
          showView("overview");
          const box = root.querySelector?.("[data-security-check-result]");
          if (box) {
            const message = escapeHtml(securityText("security.operation.checking", "Проверяю данные ZeTer OS…"));
            box.innerHTML = `<p class="muted">${message}</p>`;
          }
          const check = await runIntegrityCheck({ persist: true });
          renderSecurityCheckResult(box, check);
          await refresh();
          toast(securityText("security.operation.check_completed_title", "Проверка завершена"), check.problems.length ? securityText("security.operation.check_count", "Найдено проблем: {total}", { total: check.problems.length }) : securityText("security.operation.check_no_errors", "Ошибок не найдено."));
          return;
        }
        if (action.type === "fix") { await fixSafeProblems(root); await refresh(); }
      } catch (error) {
        if (snapshotFailed) {
          report(securityText("security.operation.status_failed", "Статусы не обновлены: {error}. Выполненное действие могло завершиться. Проверь его результат и нажми «Обновить».", { error: error?.message || securityText("security.operation.unknown_error", "неизвестная ошибка") }), true);
        } else {
          report(securityText("security.operation.failed", "Операция не завершена: {error}. Можно повторить действие.", { error: error?.message || securityText("security.operation.unknown_error", "неизвестная ошибка") }), true);
          if (action.type === "check") {
            const message = escapeHtml(securityText("security.operation.check_failed", "Проверка не завершена: {error}. Повтори проверку целостности.", { error: error?.message || securityText("security.operation.unknown_error", "неизвестная ошибка") }));
            root.querySelector("[data-security-check-result]").innerHTML = `<p class="muted">${message}</p>`;
          }
        }
        toast(snapshotFailed ? securityText("security.operation.refresh_failed", "Не удалось обновить статусы") : securityText("security.operation.action_failed", "Не удалось завершить действие"), error?.message || securityText("security.operation.unknown_error", "неизвестная ошибка"));
      } finally {
        actionBusy = false;
        setBusy(false);
        drainSnapshotRefresh();
        drainExtras();
        if (currentView !== "overview") loadExtras(currentView);
        if (!operation.classList.contains("bad")) report("");
      }
    });
    // Legacy Drive and ZIP-history panels are not mounted in the simplified UI.
    setBusy(false);
    refresh().catch(error => report(securityText("security.operation.status_unavailable", "Статусы недоступны: {error}. Повтори чтение кнопкой «Обновить».", { error: error?.message || securityText("security.operation.unknown_error", "неизвестная ошибка") }), true));
    return root;
  }

  function createSecurityRuntimeController(options = {}) {
    const {
      getState = () => ({}),
      currentWorkspace = () => ({}),
      shouldUseNativeStorage = () => false,
      supportsExternalFolderSave = () => false,
      getExternalDirectoryHandle = () => null,
      nativeStorageCall = async () => ({}),
      storedStateSizeBytes = () => 0,
      storageRuntime = {},
      storageWarningRatio = 0.9,
      storageWarningCooldownMs = 15 * 60 * 1000,
      storageCheckDebounceMs = 1200,
      byteSize = value => String(value || "").length,
      readSmallSettings = () => "",
      readLegacyState = () => null,
      getStorageEstimate = async () => null,
      percent = (used, total) => total > 0 ? (used / total) * 100 : null,
      readPrimaryStateRecord = async () => null,
      saveState = async () => {},
      confirmUser = () => false,
      promptUser = () => null,
      clearLegacyLocalStorageDataCore = () => 0,
      oldLocalStorageKeys = [],
      smallSettingsKey = "",
      storageKey = "",
      clearOldIndexedDbDataCore = async () => 0,
      oldRestoreDbNames = [],
      externalDbName = "",
      primaryStateDbName = "",
      deleteIndexedDatabaseByName = async () => false,
      clearOldPwaCachesCore = async () => 0,
      activeCacheName = "",
      localStorageRef = window.localStorage,
      indexedDbAvailable = () => Boolean(window.indexedDB),
      clearNativeState = async () => {},
      clearExternalRuntimeState = () => {},
      clearIndexedDbStore = async () => {},
      externalStoreName = "",
      clearNativeRestorePoints = async () => {},
      restoreDbName = "",
      restoreStoreName = "",
      openIndexedDb = async () => null,
      transactionDone = async () => {},
      readIndexedDbRecord = async () => null,
      getAllIndexedDbRecords = async () => [],
      loadNativeRestorePoints = async () => ({ points: [] }),
      preflightNativeRestorePoint = async () => ({ ready: true }),
      saveNativeRestorePoint = async () => {},
      deleteNativeRestorePoint = async () => ({}),
      cleanupNativeArtifacts = async () => ({}),
      syncLiveEditorsBeforeExport = () => {},
      cloneForBackup = value => value,
      defaultState = () => ({}),
      osVersion = "",
      replaceStateFromRestore = () => {},
      reload = () => {},
      trashRoot = "trash",
      isDesktopRoot = () => false,
      getDesktopRoot = () => "desktop",
      uid = prefix => `${prefix}-${Date.now()}`,
      todayISO = () => new Date().toISOString().slice(0, 10),
      normalizeTaskStore = () => {},
      normalizeCalendarStore = () => {},
      normalizeNotificationStore = () => {},
      renderAllFileSurfaces = () => {},
      toast = () => {},
      documentRef = document,
      refreshWindow = () => {},
      schedule = (callback, delay) => setTimeout(callback, delay),
      clearScheduled = timer => clearTimeout(timer),
      navigatorRef = window.navigator,
      now = () => Date.now(),
      consoleRef = console,
      formatSecurityTime = value => String(value || ""),
      bytesToHuman = value => String(value || 0),
      restoreLimit = 0,
      browserPersistenceAvailable = () => false,
      securityStorageMetersHTML = () => "",
      securityKvRowsHTML = () => "",
      exportBackup = async () => {},
      buildBackupForState = async () => null,
      verifyBackup = async () => ({ ok: false }),
      encryptBackup = async () => null,
      downloadBlob = async () => {},
      backupFileName = () => "ZeTer_OS_full_backup.zip",
      validateImportedState = value => value,
      openImport = () => {},
      chooseExternalSaveFolder = async () => {},
      openReadableFolder = async () => ({}),
      writeExternalBackup = async () => {},
      createSecurityApp = createSecurityCenterApp
    } = options;
    let storagePressureTimer = null;
    let protectionCheckTimer = null;

    function addJournalEvent(event, persist = false) {
      const entry = recordSecurityEvent(securityMeta(), event, now);
      if (persist) saveState({ skipExternalBackup: true, skipProtectionCheck: true, silentStorageError: true });
      return entry;
    }

    function scheduleStoragePressureCheck() {
      clearScheduled(storagePressureTimer);
      storagePressureTimer = schedule(() => checkStoragePressure(), storageCheckDebounceMs);
    }

    async function checkStoragePressure() {
      try {
        if (shouldUseNativeStorage()) {
          const info = await nativeStorageCall("get_storage_info");
          const usage = Number(info?.dataBytes || 0);
          storageRuntime.usage = usage;
          storageRuntime.quota = null;
          storageRuntime.pressurePct = null;
          storageRuntime.stateBytes = Number(info?.stateBytes || storageRuntime.stateBytes || 0);
          return { usage, quota: null, pressurePct: null, statePct: null, dataDir: info?.dataDir || "" };
        }
        if (!navigatorRef?.storage?.estimate) return null;
        const estimate = await navigatorRef.storage.estimate();
        const usage = Number(estimate.usage || 0);
        const quota = Number(estimate.quota || 0);
        const pressurePct = quota > 0 ? (usage / quota) * 100 : null;
        storageRuntime.usage = usage;
        storageRuntime.quota = quota;
        storageRuntime.pressurePct = pressurePct;
        const statePct = quota > 0 ? percent(storedStateSizeBytes(), quota) : null;
        const almostFull = (pressurePct != null && pressurePct >= storageWarningRatio * 100) || (statePct != null && statePct >= storageWarningRatio * 100);
        const checkedAt = now();
        if (almostFull && checkedAt - storageRuntime.warningShownAt > storageWarningCooldownMs) {
          storageRuntime.warningShownAt = checkedAt;
          toast(securityText("security.operation.storage_almost_full", "Хранилище почти заполнено"), securityText("security.operation.storage_almost_full_detail", "Скачай бэкап ZeTer OS и удали лишние большие файлы или картинки."));
        }
        return { usage, quota, pressurePct, statePct };
      } catch (error) {
        consoleRef.warn("[ZeTer OS storage estimate]", error);
        return null;
      }
    }

    function clearLegacyLocalStorageData() {
      return clearLegacyLocalStorageDataCore({
        oldKeys: oldLocalStorageKeys,
        smallSettingsKey,
        storageKey,
        keepStorageKey: storageRuntime.fallback
      });
    }

    async function clearOldIndexedDbData() {
      return clearOldIndexedDbDataCore({
        names: oldRestoreDbNames,
        excludeNames: [externalDbName, primaryStateDbName],
        deleteDatabase: deleteIndexedDatabaseByName
      });
    }

    async function clearOldPwaCaches() {
      return clearOldPwaCachesCore({ activeCacheName });
    }

    async function collectCleanupPreview(known = {}) {
      const target = getState();
      const fs = Object.values(target?.fs || {});
      const oldKeys = oldLocalStorageKeys.filter(key => key !== smallSettingsKey && key !== storageKey && localStorageRef?.getItem?.(key) != null);
      let estimatedBrowserBytes = 0;
      oldKeys.forEach(key => { try { estimatedBrowserBytes += byteSize(localStorageRef.getItem(key) || ""); } catch {} });
      let native = {};
      if (shouldUseNativeStorage()) {
        try { native = await cleanupNativeArtifacts({ dryRun: true, logs: true, backups: true, temporary: true }); } catch {}
      }
      let restorePoints = 0;
      try { restorePoints = (known.restorePoints || await readRestorePointSummaries()).length; } catch {}
      return {
        legacyDeletedItems: fs.filter(item => item && (item.deletedAt || item.parent === trashRoot)).length,
        historyItems: Array.isArray(target?.actionHistory) ? target.actionHistory.length : 0,
        restorePoints,
        legacyKeys: oldKeys.length,
        estimatedBrowserBytes,
        reclaimBytes: Number(native?.reclaimBytes || 0),
        nativeFiles: Number(native?.backupFiles || 0) + Number(native?.temporaryFiles || 0) + (Number(native?.logBytes || 0) ? 1 : 0),
        native
      };
    }

    function selectedCleanupOptions(root) {
      const selected = new Set([...(root?.querySelectorAll?.("[data-security-clean]:checked") || [])].map(input => input.dataset.securityClean));
      return Object.fromEntries(["legacy", "cache", "temporary", "logs", "backups", "history", "restore"].map(key => [key, selected.has(key)]));
    }

    async function cleanOldOsBrowserData(root = documentRef) {
      const selection = selectedCleanupOptions(root);
      const labels = {
        legacy: securityText("security.maintenance.legacy", "старые ключи и базы"),
        cache: securityText("security.maintenance.cache", "PWA-кеши"),
        temporary: securityText("security.maintenance.temp", "временные файлы"),
        logs: securityText("security.maintenance.logs", "старые части журналов"),
        backups: securityText("security.maintenance.old_backups", "автокопии старше 90 дней"),
        history: securityText("security.maintenance.history", "история отмены"),
        restore: securityText("security.cleanup.restore_points", "точки восстановления")
      };
      const names = Object.entries(selection).filter(([, enabled]) => enabled).map(([key]) => labels[key]);
      if (!names.length) return toast(securityText("security.cleanup.none", "Нечего очищать"), securityText("security.cleanup.none_detail", "Выбери хотя бы одну категорию."));
      const preview = await collectCleanupPreview();
      const categories = window.ZETER_LOCALIZATION ? new Intl.ListFormat(window.ZETER_LOCALIZATION.language(), { style: "long", type: "conjunction" }).format(names) : names.join(", ");
      const warning = securityText("security.cleanup.confirm", "Будут очищены: {categories}. История: {history}, точки восстановления: {points}, служебные файлы: {files}. Продолжить?", { categories, history: preview.historyItems, points: preview.restorePoints, files: preview.nativeFiles });
      if (!await confirmUser(warning)) return false;

      const destructive = selection.history || selection.restore;
      if (destructive) {
        const backup = await exportBackup({ source: "pre-cleanup" });
        if (!backup) return toast(securityText("security.cleanup.cancelled", "Очистка отменена"), securityText("security.cleanup.cancelled_detail", "Не удалось создать проверенный страховочный ZIP-бэкап."));
        if (!selection.restore) await createRestorePoint(null, { name: "Перед очисткой", nameKind: "cleanup", reason: "pre-cleanup", silent: true });
      }

      const before = storedStateSizeBytes();
      if (selection.history) getState().actionHistory = [];
      const legacyKeys = selection.legacy ? clearLegacyLocalStorageData() : 0;
      const oldCaches = selection.cache ? await clearOldPwaCaches() : 0;
      const oldDbs = selection.legacy ? await clearOldIndexedDbData() : 0;
      if (selection.restore) {
        if (shouldUseNativeStorage()) await clearNativeRestorePoints();
        else if (indexedDbAvailable()) await deleteIndexedDatabaseByName(restoreDbName);
      }
      let nativeResult = {};
      if (shouldUseNativeStorage() && (selection.logs || selection.backups || selection.temporary)) {
        nativeResult = await cleanupNativeArtifacts({ dryRun: false, logs: selection.logs, backups: selection.backups, temporary: selection.temporary });
      }
      securityMeta().lastCleanupAt = now();
      const after = storedStateSizeBytes();
      const freed = Math.max(0, before - after) + Number(nativeResult?.reclaimBytes || 0);
      const details = `старых ключей: ${legacyKeys} · кешей: ${oldCaches} · баз: ${oldDbs} · освобождено не менее ${bytesToHuman(freed)}`;
      addJournalEvent({ type: "cleanup", tone: "ok", title: "Безопасная очистка завершена", detail: details, messageVersion: 1, messageParams: { keys: legacyKeys, caches: oldCaches, databases: oldDbs, freedBytes: freed } });
      await saveState({ skipProtectionCheck: true });
      renderAllFileSurfaces();
      toast(securityText("security.cleanup.done", "Очистка завершена"), securityText("security.cleanup.result", details, { keys: legacyKeys, caches: oldCaches, databases: oldDbs, size: localizedSecurityBytes(freed, bytesToHuman) }));
      return true;
    }

    function openRestoreDb() {
      return openIndexedDb(restoreDbName, restoreStoreName, {
        keyPath: "id",
        unavailableMessage: securityText("security.restore.db_unavailable", "IndexedDB недоступен в этом браузере.")
      });
    }

    async function readRestorePoints() {
      if (shouldUseNativeStorage()) {
        const result = await loadNativeRestorePoints();
        const points = Array.isArray(result?.points) ? result.points : [];
        return points.sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0));
      }
      const points = await getAllIndexedDbRecords(restoreDbName, restoreStoreName, {
        keyPath: "id",
        unavailableMessage: securityText("security.restore.db_unavailable", "IndexedDB недоступен в этом браузере.")
      });
      return points.sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0));
    }

    async function readRestorePointSummaries() {
      if (!shouldUseNativeStorage()) return (await readRestorePoints()).map(describeRestorePoint);
      const result = await loadNativeRestorePoints({summariesOnly:true});
      return (Array.isArray(result?.points) ? result.points : []).sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0));
    }

    function effectiveRestoreLimit() {
      return Math.min(restoreLimit || 12, normalizeProtectionPolicy(securityMeta().protectionPolicy).restoreLimit);
    }

    async function pruneRestorePoints(db, limit = effectiveRestoreLimit()) {
      const tx = db.transaction(restoreStoreName, "readwrite");
      const store = tx.objectStore(restoreStoreName);
      const request = store.getAll();
      request.onsuccess = () => {
        const points = request.result || [];
        points.sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0));
        points.slice(limit).forEach(point => store.delete(point.id));
      };
      await transactionDone(tx);
    }

    async function writeRestorePoint(point) {
      if (shouldUseNativeStorage()) {
        const receipt = await saveNativeRestorePoint(point);
        const points = await readRestorePoints();
        for (const old of points.slice(effectiveRestoreLimit())) await deleteNativeRestorePoint(old.id);
        return receipt;
      }
      const db = await openRestoreDb();
      try {
        const tx = db.transaction(restoreStoreName, "readwrite");
        tx.objectStore(restoreStoreName).put(point);
        await transactionDone(tx);
        await pruneRestorePoints(db);
      } finally {
        db.close();
      }
    }

    async function verifyRestorePointReadback(point, receipt) {
      const readback = (await readRestorePoints()).find(entry => entry.id === point.id);
      // Native storage canonicalizes machine-specific paths and legacy aliases.
      // Its on-disk readback receipt verifies those canonical bytes instead of
      // incorrectly comparing them with the unnormalized in-memory snapshot.
      const nativeVerified = shouldUseNativeStorage() && receipt?.stateVerified === true;
      if (!readback?.state || (!nativeVerified && JSON.stringify(readback.state) !== JSON.stringify(point.state))) throw new Error(securityText("security.restore.readback_failed", "Страховочная точка не прошла контрольное чтение."));
    }

    async function createRecoverySafetyPoint(snapshot) {
      const point = { id: uid("restore"), app: "ZeTer OS", osVersion, createdAt: now(), name: "Перед выборочным восстановлением", nameVersion: 1, nameKind: "selective", reason: "pre-restore", verified: true, summary: stateSummary(snapshot), sizeBytes: byteSize(JSON.stringify(snapshot)), state: cloneForBackup(snapshot) };
      const receipt = await writeRestorePoint(point);
      await verifyRestorePointReadback(point, receipt);
      return point;
    }

    async function createRestorePoint(root = documentRef, pointOptions = {}) {
      try {
        let name = String(pointOptions.name || "").trim();
        let nameKind = pointOptions.nameKind;
        const reason = pointOptions.reason || "manual";
        if (!name && reason === "manual") {
          const requested = await promptUser(securityText("security.restore.name_prompt", "Название точки восстановления:"), securityText("security.restore.manual_name", "Ручная точка {date}", { date: restorePointDate(now()) }));
          if (requested == null) return null;
          name = String(requested).trim();
          nameKind = undefined;
        }
        if (!name) {
          name = reason === "automatic" ? "Автоматическая точка" : "Страховочная точка";
          nameKind = reason === "automatic" ? "automatic" : "safety";
        }
        syncLiveEditorsBeforeExport();
        await saveState({ skipExternalBackup: true, skipProtectionCheck: true });
        const snapshot = cloneForBackup(getState());
        const point = {
          id: uid("restore"),
          app: "ZeTer OS",
          osVersion,
          createdAt: now(),
          name: name.slice(0, 160),
          ...protectionUtils.restorePointNameFields({ nameVersion: 1, nameKind, nameScope: pointOptions.nameScope }),
          reason,
          verified: true,
          summary: stateSummary(snapshot),
          sizeBytes: byteSize(JSON.stringify(snapshot)),
          state: snapshot
        };
        const receipt = await writeRestorePoint(point);
        await verifyRestorePointReadback(point, receipt);
        if (reason === "automatic") securityMeta().lastAutoRestorePointAt = point.createdAt;
        addJournalEvent({ type: "restore-point", tone: "ok", title: "Создана точка восстановления", detail: `${point.name} · ${bytesToHuman(point.sizeBytes)}`, messageVersion: 1, messageParams: { ...restorePointJournalParams(point), sizeBytes: point.sizeBytes } });
        await saveState({ skipExternalBackup: true, skipProtectionCheck: true, silentStorageError: true });
        const status = root?.querySelector?.("[data-restore-status]");
        if (status) status.textContent = securityText("security.restore.created_status", "Точка создана: {date}. Лимит хранения: {limit}.", { date: restorePointDate(point.createdAt), limit: effectiveRestoreLimit() });
        if (!pointOptions.silent) {
          const params = { name: restorePointDisplayName(point) };
          const detail = shouldUseNativeStorage()
            ? securityText("security.restore.stored_native", "«{name}» сохранена в data/restore-points.json.", params)
            : securityText("security.restore.stored_browser", "«{name}» сохранена в IndexedDB этого браузера.", params);
          toast(securityText("security.restore.created", "Точка восстановления создана"), detail);
        }
        return point;
      } catch (error) {
        consoleRef.error("[ZeTer OS restore point]", error);
        if (!pointOptions.silent) toast(securityText("security.restore.create_failed", "Не удалось создать точку"), error?.message || securityText("security.restore.db_unavailable", "IndexedDB недоступен в этом браузере."));
        return null;
      }
    }

    async function deleteRestorePointById(pointId, ask = true) {
      const points = await readRestorePoints();
      const point = points.find(item => item?.id === pointId);
      if (!point) return false;
      if (ask && !await confirmUser(securityText("security.restore.delete_confirm", "Удалить только точку «{name}»? Остальные точки и текущее состояние не изменятся.", { name: restorePointDisplayName(point) }), {
        title: securityText("dialog.delete_confirmation", "Подтверждение удаления"), action: securityText("legacy.delete", "Удалить"), danger: true
      })) return false;
      if (shouldUseNativeStorage()) await deleteNativeRestorePoint(pointId);
      else {
        const db = await openRestoreDb();
        try {
          const tx = db.transaction(restoreStoreName, "readwrite");
          tx.objectStore(restoreStoreName).delete(pointId);
          await transactionDone(tx);
        } finally { db.close(); }
      }
      addJournalEvent({ type: "restore-delete", tone: "warn", title: "Удалена точка восстановления", detail: point.name || pointId, messageVersion: 1, messageParams: restorePointJournalParams(point) });
      await saveState({ skipExternalBackup: true, skipProtectionCheck: true });
      toast(securityText("security.restore.deleted", "Точка удалена"), restorePointDisplayName(point));
      return true;
    }

    async function restorePointById(pointId) {
      let previousState = null;
      let stateWasReplaced = false;
      try {
        const points = await readRestorePoints();
        const point = points.find(item => item?.id === pointId);
        if (!point?.state) return toast(securityText("security.restore.unavailable", "Точка недоступна"), securityText("security.restore.missing", "Выбранная точка отсутствует или повреждена."));
        validateImportedState(cloneForBackup(point.state));
        if (shouldUseNativeStorage()) {
          const preflight = await preflightNativeRestorePoint(pointId);
          if (!preflight?.ready) {
            const detail = restorePayloadPreflightMessage(preflight);
            toast(securityText("security.restore.preflight_title", "Точка не применена"), detail);
            const question = securityText("security.restore.preflight_import", "Открыть импорт проверенного ZIP-бэкапа?");
            if (await confirmUser(`${detail}\n\n${question}`)) openImport();
            return false;
          }
        }
        const whenAt = Number(point.createdAt || now());
        const when = restorePointDate(whenAt);
        if (!await confirmUser(securityText("security.restore.apply_confirm", "Восстановить «{name}» от {date}? Сначала будет создана страховочная точка текущего состояния.", { name: restorePointDisplayName(point), date: when }))) return false;
        const safety = await createRestorePoint(null, { name: "Перед восстановлением", nameKind: "restore", reason: "pre-restore", silent: true });
        if (!safety) throw new Error(securityText("security.restore.safety_failed", "Не удалось создать страховочную точку текущего состояния."));
        previousState = cloneForBackup(getState());
        // A replacement callback may throw after changing part of the in-memory state.
        stateWasReplaced = true;
        replaceStateFromRestore(point.state);
        const legacyDate = new Date(whenAt).toLocaleString("ru-RU");
        addJournalEvent({ type: "restore", tone: "ok", title: "Состояние восстановлено", detail: `${point.name || point.id} · ${legacyDate}`, messageVersion: 1, messageParams: { ...restorePointJournalParams(point), createdAt: whenAt } });
        await saveState({ skipProtectionCheck: true });
        toast(securityText("security.restore.applied", "Восстановление выполнено"), securityText("security.restore.applied_detail", "Загружена точка «{name}». Предыдущее состояние сохранено отдельно.", { name: restorePointDisplayName(point, when) }));
        schedule(reload, 800);
        return true;
      } catch (error) {
        consoleRef.error("[ZeTer OS restore point]", error);
        let rollbackFailed = false;
        if (stateWasReplaced && previousState) {
          try { replaceStateFromRestore(previousState); }
          catch (rollbackError) {
            rollbackFailed = true;
            consoleRef.error("[ZeTer OS restore rollback]", rollbackError);
          }
        }
        const rollbackDetail = stateWasReplaced
          ? (rollbackFailed ? securityText("security.restore.rollback_failed", "Не удалось вернуть состояние в памяти — перезапусти ZeTer OS.") : securityText("security.restore.rollback_done", "Предыдущее состояние оставлено активным."))
          : "";
        const detail = error?.message || securityText("security.restore.missing", "Выбранная точка отсутствует или повреждена.");
        toast(securityText("security.restore.apply_failed", "Не удалось восстановить"), [detail, rollbackDetail].filter(Boolean).join(" "));
        return false;
      }
    }

    async function restoreLatestPoint() {
      const points = await readRestorePoints();
      if (!points[0]) return toast(securityText("security.restore.none", "Точек восстановления нет"), securityText("security.restore.create_first", "Сначала создай точку восстановления."));
      return restorePointById(points[0].id);
    }

    async function exportRestorePoint(pointId) {
      const point = (await readRestorePoints()).find(item => item?.id === pointId);
      if (!point?.state) return toast(securityText("security.restore.unavailable", "Точка недоступна"), securityText("security.restore.read_failed", "Не удалось прочитать выбранный снимок."));
      const zip = await buildBackupForState(point.state);
      const verification = zip?.zeterVerification || await verifyBackup(zip);
      if (!verification?.ok || !verification?.verified) throw new Error(securityText("security.restore.zip_failed", "ZIP точки не прошёл проверку."));
      const safeDate = new Date(point.createdAt || now()).toISOString().slice(0, 10);
      const name = `ZeTer_OS_restore_point_${safeDate}_${String(point.id).slice(-12)}.zip`;
      const result = await downloadBlob(name, zip);
      if (result?.cancelled) return false;
      addJournalEvent({ type: "restore-export", tone: "ok", title: "Точка экспортирована", detail: `${point.name || point.id} · ${bytesToHuman(zip.size)}`, messageVersion: 1, messageParams: { ...restorePointJournalParams(point), sizeBytes: zip.size } }, true);
      toast(securityText("security.restore.exported", "Точка экспортирована и проверена"), name);
      return true;
    }

    async function resetPrimaryStateStorage() {
      try { localStorageRef?.removeItem(storageKey); } catch {}
      try { localStorageRef?.removeItem(smallSettingsKey); } catch {}
      if (shouldUseNativeStorage()) {
        await clearNativeState();
        return;
      }
      if (!indexedDbAvailable()) return;
      await deleteIndexedDatabaseByName(primaryStateDbName);
    }

    async function clearExternalSaveHandleStorage() {
      clearExternalRuntimeState();
      if (!indexedDbAvailable()) return;
      try {
        await clearIndexedDbStore(externalDbName, externalStoreName);
      } catch (error) {
        consoleRef.warn("[ZeTer OS clear external save handle]", error);
      }
    }

    function openExternalDb() {
      return openIndexedDb(externalDbName, externalStoreName);
    }

    async function storeExternalHandle(handle) {
      const db = await openExternalDb();
      try {
        const tx = db.transaction(externalStoreName, "readwrite");
        const store = tx.objectStore(externalStoreName);
        store.clear();
        store.put(handle, "directory");
        await transactionDone(tx);
      } finally {
        db.close();
      }
    }

    async function loadExternalHandle() {
      const direct = await readIndexedDbRecord(externalDbName, externalStoreName, "directory");
      if (direct) return direct;
      const all = await getAllIndexedDbRecords(externalDbName, externalStoreName);
      return (all || []).find(handle => handle && handle.kind === "directory") || null;
    }

    async function verifyExternalPermission(handle, write = true) {
      const permissionOptions = { mode: write ? "readwrite" : "read" };
      if ((await handle.queryPermission(permissionOptions)) === "granted") return true;
      if ((await handle.requestPermission(permissionOptions)) === "granted") return true;
      return false;
    }

    async function resetZeTerOsFromUi(root = documentRef) {
      const scope = root?.querySelector?.("[data-security-reset-scope]")?.value || "settings";
      // Fail closed: an unknown scope must never fall through to full reset.
      if (!["settings", "workspace", "full"].includes(scope)) {
        toast(securityText("security.reset.failed", "Не удалось сбросить ОС"), securityText("security.reset.invalid_scope", "Недопустимая область сброса. Данные не изменены."));
        return false;
      }
      const scopeLabel = { settings: "только настройки оформления", workspace: "пользовательские данные с сохранением настроек", full: "всё текущее состояние ZeTer OS" }[scope];
      if (!await confirmUser(securityText("security.reset.confirm_prepare", "Подготовить сброс: {scope}? Сначала ZeTer OS создаст проверенный ZIP и аварийную точку. Пока страховка не готова, данные не изменятся.", { scope: resetScopeText(scope) }))) return false;
      try {
        const backup = await exportBackup({ source: "pre-reset" });
        if (!backup) throw new Error(securityText("security.reset.backup_missing", "Страховочный ZIP не был сохранён."));
        const safety = await createRestorePoint(null, { name: `Перед сбросом: ${scopeLabel}`, nameKind: "reset", nameScope: scope, reason: "pre-reset", silent: true });
        if (!safety) throw new Error(securityText("security.reset.point_failed", "Не удалось создать аварийную точку восстановления."));

        if (scope === "full") {
          const phrase = await promptUser(securityText("security.reset.confirm_full", "Проверенный ZIP и аварийная точка созданы. Для полного сброса введи слово СБРОС:"), "", {
            title: securityText("security.reset.token_title", "Подтверждение полного сброса"),
            action: securityText("security.reset.token_action", "Сбросить ZeTer OS"),
            danger: true
          });
          if (phrase !== "СБРОС") return toast(securityText("security.reset.cancelled", "Полный сброс отменён"), securityText("security.reset.cancelled_detail", "Контрольное слово не совпало. Страховочные копии сохранены.")), false;
        } else if (!await confirmUser(securityText("security.reset.confirm_execute", "Страховочные копии готовы. Выполнить сброс: {scope}?", { scope: resetScopeText(scope) }))) {
          return false;
        }

        addJournalEvent({ type: "reset", tone: "warn", title: "Подготовлен безопасный сброс", detail: scopeLabel, messageVersion: 1, messageParams: { scope } });
        if (scope === "settings") {
          const fresh = defaultState();
          getState().settings = cloneForBackup(fresh.settings || {});
          (getState().desktops || []).forEach(desk => {
            if (desk?.data) desk.data.settings = cloneForBackup(fresh.settings || {});
          });
          await saveState({ skipProtectionCheck: true });
        } else if (scope === "workspace") {
          const currentSettings = cloneForBackup(getState().settings || {});
          const currentSecurity = cloneForBackup(securityMeta());
          const fresh = defaultState();
          fresh.settings = currentSettings;
          fresh.security = currentSecurity;
          replaceStateFromRestore(fresh);
          await saveState({ skipProtectionCheck: true });
        } else {
          await clearExternalSaveHandleStorage();
          await resetPrimaryStateStorage();
        }
        toast(securityText("security.reset.done", "Безопасный сброс выполнен"), securityText("security.reset.done_detail", "Аварийная точка сохранена и останется доступна после перезапуска."));
        schedule(reload, 650);
        return true;
      } catch (error) {
        consoleRef.error("[ZeTer OS reset]", error);
        toast(securityText("security.reset.failed", "Не удалось сбросить ОС"), error?.message || securityText("security.reset.failed_detail", "Попробуй обновить страницу и повторить сброс."));
        return false;
      }
    }

    function securityMeta() {
      const state = getState();
      state.security = normalizeSecurityMeta(state.security);
      return state.security;
    }

    function scheduleProtectionCheck() {
      clearScheduled(protectionCheckTimer);
      protectionCheckTimer = schedule(() => maybeCreateAutomaticRestorePoint(), 2500);
    }

    async function maybeCreateAutomaticRestorePoint() {
      // Restore-point generation by timer is retired. Emergency safety points
      // for actual restore/reset/fix operations remain enabled and checked.
      return false;
    }

    async function setProtectionProfile(profileId) {
      const profile = protectionProfile(profileId);
      securityMeta().protectionPolicy = normalizeProtectionPolicy(profile);
      addJournalEvent({ type: "policy", tone: "ok", title: "Профиль защиты изменён", detail: `${profile.label}: автоматическая точка каждые ${profile.autoRestoreHours || 0} ч.` });
      await saveState({ skipExternalBackup: true, skipProtectionCheck: true });
      scheduleProtectionCheck();
      toast("Профиль защиты применён", profile.label);
      return securityMeta().protectionPolicy;
    }

    async function exportEncryptedBackup() {
      if (!encryptedBackupSupported()) return toast(securityText("security.encrypt.unavailable", "Шифрование недоступно"), securityText("security.encrypt.browser", "Используй актуальный Edge, Chrome или запуск ZeTer OS через Python.")), null;
      const first = await promptUser(securityText("security.encrypt.prompt", "Придумай парольную фразу не короче 8 символов. Она не сохраняется и не восстанавливается:"), "", { title: securityText("security.encrypt.passphrase", "Парольная фраза"), password: true });
      if (first == null) return null;
      const second = await promptUser(securityText("security.encrypt.repeat", "Повтори парольную фразу:"), "", { title: securityText("security.encrypt.passphrase", "Парольная фраза"), password: true });
      if (second == null) return null;
      if (first !== second) return toast(securityText("security.encrypt.mismatch", "Парольные фразы не совпали"), securityText("security.encrypt.not_created", "Зашифрованный бэкап не создан.")), null;
      const zipName = backupFileName();
      const zip = await buildBackupForState(getState());
      const verification = zip?.zeterVerification || await verifyBackup(zip);
      if (!verification?.ok || !verification?.verified) throw new Error(securityText("security.encrypt.invalid_zip", "Исходный ZIP не прошёл проверку."));
      const encrypted = await encryptBackup(zip, first, { originalName: zipName });
      const fileName = zipName.replace(/\.zip$/i, ".zeterbak");
      const result = await downloadBlob(fileName, encrypted);
      if (result?.cancelled) return null;
      const meta = securityMeta();
      meta.lastEncryptedBackupAt = now();
      addJournalEvent({ type: "encrypted-backup", tone: "ok", title: "Создан зашифрованный бэкап", detail: `${fileName} · ${bytesToHuman(encrypted.size)}`, messageVersion: 1, messageParams: { name: fileName, sizeBytes: encrypted.size } });
      await saveState({ skipExternalBackup: true, skipProtectionCheck: true });
      toast(securityText("security.encrypt.created", "Зашифрованный бэкап создан"), securityText("security.encrypt.created_detail", "Парольная фраза нигде не сохранена. Храни её отдельно от файла .zeterbak."));
      return { name: fileName, size: encrypted.size };
    }

    async function runRecoveryTest() {
      try {
        const zip = await buildBackupForState(getState());
        const verification = zip?.zeterVerification || await verifyBackup(zip);
        if (!verification?.ok || !verification?.verified) { const error = new Error("Временный ZIP не прошёл проверку."); error.code = "security-recovery-test-invalid-zip"; throw error; }
        validateImportedState(cloneForBackup(verification.state));
        const meta = securityMeta();
        meta.lastRecoveryTestAt = now();
        meta.lastRecoveryTestStatus = "Восстановление проверено в памяти";
        addJournalEvent({ type: "recovery-test", tone: "ok", title: "Тест восстановления пройден", detail: `Проверено файлов: ${verification.manifest?.files?.length || 0} · ${bytesToHuman(zip.size)}`, messageVersion: 1, messageParams: { outcome: "verified", count: verification.manifest?.files?.length || 0, sizeBytes: zip.size } });
        await saveState({ skipExternalBackup: true, skipProtectionCheck: true });
        toast(securityText("security.recovery.test_ok", "Восстановление проверено"), securityText("security.recovery.test_ok_detail", "ZIP прочитан обратно, манифест, контрольные суммы и структура состояния в порядке. Текущие данные не изменялись."));
        return verification;
      } catch (error) {
        const meta = securityMeta();
        meta.lastRecoveryTestAt = now();
        meta.lastRecoveryTestStatus = error?.message || "Тест не пройден";
        addJournalEvent({ type: "recovery-test", tone: "bad", title: "Тест восстановления не пройден", detail: error?.message || String(error), messageVersion: 1, messageParams: { outcome: error?.code === "security-recovery-test-invalid-zip" ? "invalid-zip" : "failed", errorMessage: error?.zeterMessage } });
        await saveState({ skipExternalBackup: true, skipProtectionCheck: true });
        toast(securityText("security.recovery.test_failed", "Проверка восстановления не пройдена"), error?.code === "security-recovery-test-invalid-zip" ? securityText("security.recovery.test_invalid", "Временный ZIP не прошёл проверку.") : error?.message || securityText("security.recovery.test_read_failed", "Не удалось прочитать временный бэкап."));
        return null;
      }
    }

    async function previewImport(incoming, context = {}) {
      const current = stateSummary(getState());
      const next = stateSummary(incoming);
      const changes = compareStateSummaries(current, next);
      const labels = { desktops: securityText("legacy.desktops", "рабочие столы"), files: securityText("legacy.files", "файлы"), folders: securityText("security.import.folders", "папки"), notes: securityText("legacy.notes", "заметки"), tables: securityText("security.import.tables", "таблицы"), images: securityText("security.import.images", "изображения"), tasks: securityText("legacy.tasks", "задачи"), events: securityText("legacy.events", "события"), notifications: securityText("legacy.notifications", "уведомления") };
      const number = value => window.ZETER_LOCALIZATION?.formatNumber(value) ?? String(value);
      const summary = changes.map(item => `${labels[item.key]}: ${number(item.current)} → ${number(item.incoming)}${item.delta ? ` (${item.delta > 0 ? "+" : ""}${number(item.delta)})` : ""}`).join("\n");
      const verification = context.backupMetadata?.verification;
      const protection = verification?.verified ? securityText("security.import.verified", "Манифест и контрольные суммы проверены.") : securityText("security.import.legacy", "Старая копия без манифеста: структура будет проверена, но происхождение отдельных файлов подтвердить нельзя.");
      const encryption = context.backupMetadata?.encrypted ? " " + securityText("security.import.decrypted", "Копия успешно расшифрована.") : "";
      const approved = await confirmUser(securityText("security.import.confirm", `Предварительная проверка завершена.
{protection}

{summary}

Текущее состояние будет заменено только после создания аварийной точки. Продолжить?`, { protection: protection + encryption, summary }), { title: securityText("legacy.import", "Импорт"), action: securityText("legacy.continue", "Продолжить") });
      return { approved, current, incoming: next, changes, verification };
    }

    async function verifyAppliedImport() {
      const record = await readPrimaryStateRecord();
      if (!record?.state) return false;
      validateImportedState(cloneForBackup(record.state));
      return true;
    }

    async function recordImportResult(success, details = {}) {
      if (success) securityMeta().lastImportAt = now();
      addJournalEvent({ type: "import", tone: success ? "ok" : (details.rolledBack ? "warn" : "bad"), title: success ? "Импорт проверен и выполнен" : (details.rolledBack ? "Неудачный импорт откачен" : "Ошибка импорта"), detail: String(details.detail || "").slice(0, 800), messageVersion: 1, messageParams: success ? { outcome: "success", name: details.name, encrypted: details.encrypted, verified: details.verified } : { outcome: details.rolledBack ? "rolled-back" : "failed", errorMessage: details.errorMessage } });
      await saveState({ skipExternalBackup: true, skipProtectionCheck: true, silentStorageError: true });
    }

    async function exportDiagnosticReport() {
      const snapshot = await collectSecuritySnapshot();
      const report = {
        app: "ZeTer OS",
        osVersion,
        createdAt: new Date(now()).toISOString(),
        storageMode: shouldUseNativeStorage() ? "python-data-folder" : (storageRuntime.fallback ? "localStorage-fallback" : "indexeddb-primary"),
        stateBytes: snapshot.stateBytes,
        dataUsageBytes: snapshot.usage,
        quotaBytes: snapshot.quota,
        protection: snapshot.protection,
        integrity: { checkedAt: snapshot.meta.lastIntegrityCheckAt, outcome: snapshot.meta.lastIntegrityOutcome, bad: snapshot.meta.lastIntegrityBad, warn: snapshot.meta.lastIntegrityWarn, status: snapshot.meta.lastIntegrityStatus },
        backups: { verifiedAt: snapshot.meta.lastBackupVerifiedAt, encryptedAt: snapshot.meta.lastEncryptedBackupAt, recoveryTestAt: snapshot.meta.lastRecoveryTestAt, recoveryTestStatus: snapshot.meta.lastRecoveryTestStatus },
        restorePoints: (snapshot.restorePoints || []).map(describeRestorePoint),
        cleanupPreview: snapshot.cleanupPreview,
        journal: snapshot.meta.journal
      };
      const name = `ZeTer_OS_security_report_${new Date(now()).toISOString().slice(0, 10)}.json`;
      await downloadBlob(name, new Blob([JSON.stringify(report, null, 2)], { type: "application/json;charset=utf-8" }));
      toast("Диагностический отчёт создан", "В отчёте нет текстов документов, изображений и парольных фраз.");
      return report;
    }

    async function collectExternalSaveSnapshot(known = {}) {
      return collectExternalSaveSnapshotModel({
        ...known,
        workspace: currentWorkspace(),
        nativeMode: shouldUseNativeStorage(),
        supportsExternalFolderSave,
        externalDirectoryHandle: getExternalDirectoryHandle(),
        nativeStorageCall
      });
    }

    async function collectSecuritySnapshot({includeCleanup = true, restoreReadResult = null} = {}) {
      return collectSecuritySnapshotModel({
        includeCleanup,
        restoreReadResult,
        meta: securityMeta(),
        stateBytes: storedStateSizeBytes(),
        storageRuntime,
        byteSize,
        readSmallSettings,
        readRestorePoints: readRestorePointSummaries,
        nativeMode: shouldUseNativeStorage(),
        nativeStorageCall,
        getStorageEstimate,
        percent,
        collectExternalSaveSnapshot,
        collectCleanupPreview
      });
    }

    async function runSecurityIntegrityCheck(checkOptions = {}) {
      return runSecurityIntegrityModel({
        state: getState(),
        nativeMode: shouldUseNativeStorage(),
        readPrimaryStateRecord,
        readSmallSettings,
        readLegacyState,
        readRestorePoints,
        collectSecuritySnapshot: known => collectSecuritySnapshot({...known,includeCleanup:false}),
        persist: Boolean(checkOptions.persist),
        persistStatus: (status, checkedAt, outcome, bad, warn) => {
          const meta = securityMeta();
          meta.lastIntegrityCheckAt = checkedAt;
          meta.lastIntegrityStatus = status;
          meta.lastIntegrityOutcome = outcome;
          meta.lastIntegrityBad = bad;
          meta.lastIntegrityWarn = warn;
          addJournalEvent({ type: "integrity", tone: outcome === "bad" ? "bad" : outcome === "warn" ? "warn" : "ok", title: outcome === "ok" ? "Проверка целостности пройдена" : "Проверка целостности нашла замечания", detail: status, messageVersion: 1, messageParams: { bad, warn } });
          saveState({ skipExternalBackup: true, skipProtectionCheck: true, silentStorageError: true });
        }
      });
    }

    async function fixSafeSecurityProblems(root = documentRef, winId = "") {
      const before = await runSecurityIntegrityCheck({ persist: false });
      let safety = null;
      if (before.problems?.length) {
        safety = await createRestorePoint(null, { name: "Перед безопасным исправлением", nameKind: "fix", reason: "pre-fix", silent: true });
        if (!safety) return toast(securityText("security.operation.fix_cancel", "Исправление отменено"), securityText("security.operation.fix_cancel_detail", "Не удалось создать страховочную точку.")), { changed: 0, check: before, before };
      }
      const changed = repairSafeSecurityState(getState(), {
        trashRoot,
        isDesktopRoot,
        desktopRoot: getDesktopRoot(),
        uid,
        todayISO,
        normalizeTaskStore,
        normalizeCalendarStore,
        normalizeNotificationStore
      });

      if (changed) {
        addJournalEvent({ type: "integrity-fix", tone: "ok", title: "Безопасные проблемы исправлены", detail: `Изменено записей: ${changed}. Страховочная точка: ${safety?.name || "создана"}.`, messageVersion: 1, messageParams: { total: changed, name: safety?.name || "", ...protectionUtils.restorePointNameFields(safety) } });
        await saveState({ skipExternalBackup: true, skipProtectionCheck: true, silentStorageError: true });
        renderAllFileSurfaces();
        toast(securityText("security.journal.integrity_fix", "Безопасные проблемы исправлены"), securityText("security.journal.integrity_fix_no_name", "Изменено записей: {total}.", { total: changed }));
      } else {
        toast(securityText("security.operation.fix_unneeded", "Исправление не требуется"), securityText("security.operation.fix_unneeded_detail", "Безопасных автоматических исправлений не найдено."));
      }
      const check = await runSecurityIntegrityCheck({ persist: true });
      const resultBox = root?.querySelector?.("[data-security-check-result]");
      if (resultBox) renderSecurityCheckResult(resultBox, check, changed);
      if (winId) schedule(() => refreshWindow(winId), 700);
      return { changed, check, before };
    }

    function renderSecurityCenterApp(params = {}, winId = "") {
      const nativeMode = shouldUseNativeStorage();
      const app = createSecurityApp({
        document: documentRef,
        nativeMode,
        collectSecuritySnapshot,
        collectCleanupPreview,
        renderOptions: {
          nativeMode,
          formatSecurityTime,
          bytesToHuman,
          restoreLimit,
          storageRuntime,
          browserPersistenceAvailable: Boolean(browserPersistenceAvailable()),
          securityStorageMetersHTML,
          securityKvRowsHTML
        },
        exportBackup,
        exportEncryptedBackup,
        openImport,
        toast,
        createRestorePoint,
        restoreLatestPoint,
        chooseExternalSaveFolder,
        openReadableFolder,
        writeExternalBackup,
        cleanOldData: cleanOldOsBrowserData,
        resetOs: resetZeTerOsFromUi,
        runIntegrityCheck: runSecurityIntegrityCheck,
        fixSafeProblems: root => fixSafeSecurityProblems(root, winId),
        runRecoveryTest,
        restorePointById,
        exportRestorePoint,
        deleteRestorePoint: deleteRestorePointById,
        setProtectionProfile,
        exportDiagnosticReport,
        recoveryController: options.getRecoveryController?.() || null,
        driveController: options.getDriveController?.() || null
      });
      scheduleProtectionCheck();
      return app;
    }

    return Object.freeze({
      scheduleStoragePressureCheck,
      scheduleProtectionCheck,
      maybeCreateAutomaticRestorePoint,
      checkStoragePressure,
      clearLegacyLocalStorageData,
      clearOldIndexedDbData,
      clearOldPwaCaches,
      cleanOldOsBrowserData,
      openRestoreDb,
      readRestorePoints,
      pruneRestorePoints,
      createRestorePoint,
      createRecoverySafetyPoint,
      restoreLatestPoint,
      restorePointById,
      exportRestorePoint,
      deleteRestorePointById,
      resetPrimaryStateStorage,
      clearExternalSaveHandleStorage,
      resetZeTerOsFromUi,
      openExternalDb,
      storeExternalHandle,
      loadExternalHandle,
      verifyExternalPermission,
      securityMeta,
      setProtectionProfile,
      exportEncryptedBackup,
      runRecoveryTest,
      previewImport,
      verifyAppliedImport,
      recordImportResult,
      exportDiagnosticReport,
      collectCleanupPreview,
      collectExternalSaveSnapshot,
      collectSecuritySnapshot,
      runSecurityIntegrityCheck,
      fixSafeSecurityProblems,
      renderSecurityCenterApp
    });
  }

  window.ZETER_SECURITY_UI_UTILS = Object.freeze({
    securityCenterShellHTML,
    securityCenterAction,
    securitySummaryCardHTML,
    securitySummaryCardsHTML,
    securityBannerHTML,
    securityFolderStatusHTML,
    securityBadgeHTML,
    securityProblemHTML,
    securityCheckResultHTML,
    securityCheckIdleHTML,
    renderSecurityCheckResult,
    renderSecuritySnapshot,
    restorePayloadPreflightMessage,
    createSecurityCenterApp,
    createSecurityRuntimeController
  });
})();
