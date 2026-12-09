(() => {
  "use strict";

  const coreUtils = window.ZETER_CORE_UTILS;
  if (!coreUtils) throw new Error("ZeTer OS monitor utils require core utils.");

  const { escapeHtml, clamp, bytesToHuman } = coreUtils;
  const locale = () => window.ZETER_LOCALIZATION?.language() || "ru-RU";
  const monitorNumber = (value, options = {}) => new Intl.NumberFormat(locale(), options).format(value);
  // Match the existing binary size thresholds; localize only the display.
  function monitorBytes(value) {
    if (!Number.isFinite(value) || value < 0) return monitorText("monitor.data.unavailable", "Недоступно");
    const units = ["byte", "kilobyte", "megabyte", "gigabyte", "terabyte"];
    let n = value, i = 0;
    while (n >= 1024 && i < units.length - 1) { n /= 1024; i++; }
    const digits = n >= 10 || i === 0 ? 0 : 1;
    return monitorNumber(n, { style: "unit", unit: units[i], unitDisplay: "short", minimumFractionDigits: digits, maximumFractionDigits: digits });
  }
  function monitorText(key, fallback, params = {}) {
    const values = Object.fromEntries(Object.entries(params).map(([name, value]) => [
      name, typeof value === "number" ? (name === "pct" ? monitorNumber(value / 100, { style: "percent", maximumFractionDigits: 0 }) : name === "count" ? value : monitorNumber(value, { maximumFractionDigits: 1 })) : value
    ]));
    return window.ZETER_LOCALIZATION?.t(key, values) ?? fallback.replace(/{([a-zA-Z0-9_]+)}/g, (_, name) => name === "count" ? monitorNumber(values[name]) : String(values[name] ?? ""));
  }
  // Preserve actual zero; absent or malformed native metrics are not zero.
  function monitorRawNumber(value) {
    if (typeof value !== "number" && (typeof value !== "string" || !value.trim())) return null;
    const n = Number(value);
    return Number.isFinite(n) && n >= 0 ? n : null;
  }
  function monitorUnavailable() { return monitorText("monitor.data.unavailable", "Недоступно"); }
  function monitorMetricBytes(model, rawKey, textKey) {
    return Object.hasOwn(model, rawKey) ? monitorBytes(model[rawKey]) : model[textKey] || monitorUnavailable();
  }
  function monitorPercent(value) {
    return Number.isFinite(value) ? monitorNumber(value / 100, { style: "percent", maximumFractionDigits: 1 }) : monitorUnavailable();
  }
  function monitorLag(value) {
    return Number.isFinite(value) ? monitorNumber(value, { style: "unit", unit: "millisecond", unitDisplay: "short", maximumFractionDigits: 1 }) : monitorUnavailable();
  }
  // Format live numeric fields at render time; legacy text fields remain literal.
  function monitorValue(value, options = {}) {
    return Number.isFinite(value) ? monitorNumber(value, { maximumFractionDigits: 2, ...options }) : monitorUnavailable();
  }
  function monitorField(model, rawKey, textKey, format = monitorValue) {
    return Object.hasOwn(model, rawKey) ? format(model[rawKey]) : model[textKey] || monitorUnavailable();
  }
  function monitorHeapUsed(model) {
    return Object.hasOwn(model, "heapUsedBytes") ? Number.isFinite(model.heapUsedBytes) && Number.isFinite(model.heapLimitBytes) ? monitorBytes(model.heapUsedBytes) + " / " + monitorBytes(model.heapLimitBytes) : monitorUnavailable() : model.heapUsedText || monitorUnavailable();
  }
  function monitorDeviceMemory(value) {
    return Number.isFinite(value) ? monitorText("monitor.detail.approx_memory", "≈ {value}", { value: monitorValue(value, { style: "unit", unit: "gigabyte", unitDisplay: "short" }) }) : monitorUnavailable();
  }
  function monitorNetworkSpeed(value) {
    return Number.isFinite(value) ? monitorText("monitor.detail.speed_value", "≈ {value} Мбит/с", { value: monitorValue(value) }) : monitorUnavailable();
  }
  function monitorBattery(level, charging) {
    if (!Number.isFinite(level)) return monitorUnavailable();
    if (typeof charging !== "boolean") return monitorPercent(level);
    return monitorText("monitor.detail.battery_state", "{level} · {state}", { level: monitorPercent(level), state: charging ? monitorText("monitor.detail.charging", "заряжается") : monitorText("monitor.detail.on_battery", "от батареи") });
  }
  function monitorDataSaver(value) {
    return value === true ? monitorText("monitor.detail.data_saver_on", "включена") : value === false ? monitorText("monitor.detail.data_saver_off", "выключена") : monitorUnavailable();
  }
  function monitorScreen(width, height, ratio) {
    if (![width, height, ratio].some(Number.isFinite)) return monitorUnavailable();
    const dimensions = monitorValue(width) + "×" + monitorValue(height);
    return ratio === undefined ? dimensions : dimensions + " @" + monitorValue(ratio) + (Number.isFinite(ratio) ? "x" : "");
  }
  function monitorOnlineText(online) {
    return online === true ? monitorText("monitor.report.online", "онлайн") : online === false ? monitorText("monitor.report.offline", "оффлайн") : monitorUnavailable();
  }
  // Message descriptors are internal to live monitor alerts, never persisted or inferred from external text.
  const MONITOR_MESSAGES = Symbol("monitorMessages");
  function localizedMonitorAlert(alert) {
    if (!alert[MONITOR_MESSAGES]) return alert;
    const result = { ...alert };
    for (const [field, [key, fallback, params]] of Object.entries(alert[MONITOR_MESSAGES])) {
      result[field] = monitorText(key, fallback, typeof params === "function" ? params() : params);
    }
    return result;
  }
  function makeMonitorAlert(alert) {
    const monitorMessages = {};
    for (const field of ["title", "text", "advice"]) if (Array.isArray(alert[field])) monitorMessages[field] = alert[field];
    return localizedMonitorAlert({ ...alert, [MONITOR_MESSAGES]: monitorMessages });
  }

  function monitorAlerts({
    originPct,
    statePct,
    heapPct,
    fps,
    lag,
    online,
    nativeMode,
    storageFallback = false,
    system = {},
    systemError = "",
    systemErrorUnknown = false,
    systemLoading = false,
    activeAlertIds = []
  } = {}) {
    const alerts = [];
    if (nativeMode && systemError) alerts.push(makeMonitorAlert({ type: "bad", title: ["monitor.alert.windows_unavailable", "Метрики Windows недоступны"], text: systemErrorUnknown ? ["monitor.health.unknown_error", "Неизвестная ошибка чтения системных метрик."] : String(systemError) }));
    else if (nativeMode && !system.available && systemLoading) alerts.push(makeMonitorAlert({ type: "warn", title: ["monitor.alert.first_sample", "Идёт первый замер"], text: ["monitor.alert.first_sample_detail", "CPU Windows вычисляется по двум последовательным измерениям."] }));
    else if (nativeMode && system.stale) alerts.push(makeMonitorAlert({ type: "warn", title: ["monitor.alert.stale", "Системный замер устарел"], text: ["monitor.alert.stale_detail", "Автообновление задержалось более чем на 12 секунд. Нажми «Обновить сейчас»."] }));
    if (!system.stale && !systemError) {
      if (system.cpuAveragePct > 92) alerts.push(makeMonitorAlert({ id: "cpu", type: "bad", title: ["monitor.alert.cpu_critical", "CPU перегружен"], text: ["monitor.alert.cpu_average", "Средняя загрузка за последние замеры — {pct}.", { pct: system.cpuAveragePct }], advice: ["monitor.alert.cpu_critical_advice", "Посмотри график и открой диспетчер задач Windows (Ctrl+Shift+Esc), чтобы найти потребителя CPU."] }));
      else if (system.cpuAveragePct > (activeAlertIds.includes("cpu") ? 75 : 80)) alerts.push(makeMonitorAlert({ id: "cpu", type: "warn", title: ["monitor.alert.cpu_high", "Высокая загрузка CPU"], text: ["monitor.alert.cpu_average", "Средняя загрузка за последние замеры — {pct}.", { pct: system.cpuAveragePct }], advice: ["monitor.alert.cpu_high_advice", "Сверь время роста нагрузки с выполняемыми операциями. Список процессов доступен в диспетчере задач Windows (Ctrl+Shift+Esc)."] }));
      if (system.memoryPct > 92) alerts.push(makeMonitorAlert({ id: "memory", type: "bad", title: ["monitor.alert.memory_critical", "Почти закончилась RAM"], text: ["monitor.alert.memory_usage", "Windows использует {pct} памяти · свободно {free}.", () => ({ pct: system.memoryPct, free: Object.hasOwn(system, "memoryAvailableBytes") ? monitorBytes(system.memoryAvailableBytes) : system.memoryFreeText || "—" })], advice: ["monitor.alert.memory_critical_advice", "Открой диспетчер задач Windows (Ctrl+Shift+Esc) и отсортируй процессы по памяти. Сохрани работу перед закрытием ненужных программ."] }));
      else if (system.memoryPct > (activeAlertIds.includes("memory") ? 77 : 82)) alerts.push(makeMonitorAlert({ id: "memory", type: "warn", title: ["monitor.alert.memory_high", "Мало свободной RAM"], text: ["monitor.alert.memory_usage", "Windows использует {pct} памяти · свободно {free}.", () => ({ pct: system.memoryPct, free: Object.hasOwn(system, "memoryAvailableBytes") ? monitorBytes(system.memoryAvailableBytes) : system.memoryFreeText || "—" })], advice: ["monitor.alert.memory_high_advice", "Высокая занятость сама по себе не доказывает причину торможения. Проверь динамику и потребителей памяти в диспетчере задач (Ctrl+Shift+Esc)."] }));
    }
    if (system.diskLevel === "bad") alerts.push(makeMonitorAlert({ type: "bad", title: ["monitor.alert.disk_critical", "На диске данных мало места"], text: ["monitor.alert.disk_critical_detail", "Свободно {free}. Освободи место до создания бэкапа или импорта файлов.", () => ({ free: Object.hasOwn(system, "diskAvailableBytes") ? monitorBytes(system.diskAvailableBytes) : system.diskFreeText || monitorText("monitor.alert.disk_very_little", "очень мало") })] }));
    else if (system.diskLevel === "warn") alerts.push(makeMonitorAlert({ type: "warn", title: ["monitor.alert.disk_high", "Диск данных заполняется"], text: ["monitor.alert.disk_high_detail", "Свободно {free}.", () => ({ free: Object.hasOwn(system, "diskAvailableBytes") ? monitorBytes(system.diskAvailableBytes) : system.diskFreeText || monitorText("monitor.alert.disk_little", "мало места") })] }));
    if (!online) alerts.push(makeMonitorAlert({ type: "warn", title: ["monitor.alert.offline", "Нет сети"], text: nativeMode ? ["monitor.alert.offline_native", "Windows-приложение продолжит работать офлайн, но сетевые функции недоступны."] : ["monitor.alert.offline_browser", "Браузер считает подключение офлайн."] }));
    if (storageFallback && !nativeMode) alerts.push(makeMonitorAlert({ type: "bad", title: ["monitor.alert.indexeddb", "IndexedDB недоступен"], text: ["monitor.alert.indexeddb_detail", "ZeTer OS временно сохраняет полный бэкап в localStorage. Освободи место или проверь настройки браузера."] }));
    if (!nativeMode && originPct != null && originPct > 85) alerts.push(makeMonitorAlert({ type: "bad", title: ["monitor.alert.origin_critical", "Хранилище почти заполнено"], text: ["monitor.alert.origin_usage", "Использовано {pct} квоты браузера.", { pct: originPct }] }));
    else if (!nativeMode && originPct != null && originPct > 65) alerts.push(makeMonitorAlert({ type: "warn", title: ["monitor.alert.origin_high", "Хранилище растёт"], text: ["monitor.alert.origin_usage", "Использовано {pct} квоты браузера.", { pct: originPct }] }));
    if (!nativeMode && statePct != null && statePct > 85) alerts.push(makeMonitorAlert({ type: "bad", title: ["monitor.alert.state_critical", "Состояние ОС слишком большое"], text: ["monitor.alert.state_usage", "Данные ZeTer OS занимают {pct} доступной квоты.", { pct: statePct }] }));
    else if (!nativeMode && statePct != null && statePct > 65) alerts.push(makeMonitorAlert({ type: "warn", title: ["monitor.alert.state_high", "Состояние ОС растёт"], text: ["monitor.alert.state_usage", "Данные ZeTer OS занимают {pct} доступной квоты.", { pct: statePct }] }));
    if (heapPct != null && heapPct > 80) alerts.push(makeMonitorAlert({ type: "bad", title: ["monitor.alert.heap_critical", "Высокое потребление памяти вкладкой"], text: ["monitor.alert.heap_usage", "JS Heap использует {pct} лимита.", { pct: heapPct }] }));
    else if (heapPct != null && heapPct > 60) alerts.push(makeMonitorAlert({ type: "warn", title: ["monitor.alert.heap_high", "Память вкладки растёт"], text: ["monitor.alert.heap_usage", "JS Heap использует {pct} лимита.", { pct: heapPct }] }));
    if (fps != null && fps < 25) alerts.push(makeMonitorAlert({ id: "fps", type: "bad", title: ["monitor.alert.fps_critical", "Интерфейс тормозит"], text: ["monitor.alert.fps_critical_detail", "Частота кадровых callbacks: {fps} fps.", { fps }], advice: ["monitor.alert.fps_critical_advice", "Проверь график задержек. Сохрани работу и закрой ненужные окна ZeTer OS."] }));
    else if (fps != null && fps < (activeAlertIds.includes("fps") ? 50 : 45)) alerts.push(makeMonitorAlert({ id: "fps", type: "warn", title: ["monitor.alert.fps_low", "Низкая частота интерфейса"], text: ["monitor.alert.fps_low_detail", "Сейчас около {fps} fps.", { fps }], advice: ["monitor.alert.fps_low_advice", "Оцени вместе с задержками: частота зависит также от дисплея, видимости окна и энергосбережения."] }));
    if (lag > 180) alerts.push(makeMonitorAlert({ id: "lag", type: "bad", title: ["monitor.alert.lag_critical", "Большая задержка JS"], text: ["monitor.alert.lag_critical_detail", "Главный поток задерживается на {lag} мс.", { lag }], advice: ["monitor.alert.lag_critical_advice", "Посмотри график задержек и приложи отчёт, если зависания повторяются."] }));
    else if (lag > (activeAlertIds.includes("lag") ? 40 : 70)) alerts.push(makeMonitorAlert({ id: "lag", type: "warn", title: ["monitor.alert.lag_high", "Есть микрозависания"], text: ["monitor.alert.lag_high_detail", "Задержка JS около {lag} мс.", { lag }], advice: ["monitor.alert.lag_high_advice", "Сопоставь задержки с текущими операциями и нагрузкой Windows."] }));
    return alerts;
  }

  function monitorCard(label, value, sub, kind = "") {
    return `<div class="monitor-card ${kind}"><span>${escapeHtml(label)}</span><b>${escapeHtml(value)}</b><small>${escapeHtml(sub)}</small></div>`;
  }

  function monitorAlertsHTML(alerts = []) {
    if (!alerts.length) {
      const title = monitorText("monitor.alert.stable", "Стабильно");
      const text = monitorText("monitor.alert.no_critical", "Критичных проблем сейчас не видно.");
      return `<div class="monitor-alert good"><b>${escapeHtml(title)}</b><span>${escapeHtml(text)}</span></div>`;
    }
    return alerts.map(localizedMonitorAlert).map(alert => `<div class="monitor-alert ${escapeHtml(alert.type || "warn")}"><b>${escapeHtml(alert.title || "")}</b><span>${escapeHtml(alert.text || "")}</span>${alert.since != null ? `<small>${escapeHtml(monitorText("monitor.alert.since", "Наблюдается с {time}", { time: new Date(alert.since).toLocaleTimeString(locale()) }))}</small>` : ""}${alert.advice ? `<p>${escapeHtml(alert.advice)}</p><button type="button" data-monitor-action="resources">${escapeHtml(monitorText("monitor.alert.view_charts", "Посмотреть графики"))}</button>` : ""}</div>`).join("");
  }

  function meterBar(label, value, sub, pctValue, level = "ok", localized = false) {
    const p = Number.isFinite(pctValue) ? clamp(Math.round(pctValue), 0, 100) : 0;
    const percentText = Number.isFinite(pctValue) ? (localized ? monitorNumber(pctValue / 100, { style: "percent", maximumFractionDigits: 0 }) : `${Math.round(pctValue)}%`) : "";
    return `<div class="monitor-meter ${level}"><div class="monitor-meter-head"><b>${escapeHtml(label)}</b><span>${escapeHtml(value)} ${percentText ? `· ${percentText}` : ""}</span></div>${Number.isFinite(pctValue) ? `<div class="monitor-meter-track"><i style="width:${p}%"></i></div>` : ""}<small>${escapeHtml(sub)}</small></div>`;
  }

  function kv(k, v) {
    return `<div class="monitor-kv-row"><span>${escapeHtml(k)}</span><b>${escapeHtml(v)}</b></div>`;
  }

  function percent(used, total) {
    if (!Number.isFinite(used) || !Number.isFinite(total) || total <= 0) return null;
    return (used / total) * 100;
  }

  function formatDuration(ms) {
    if (!Number.isFinite(ms)) return monitorUnavailable();
    const s = Math.max(0, Math.floor(ms / 1000));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const sec = s % 60;
    const unit = (value, unit, digits = 1) => monitorNumber(value, { style: "unit", unit, unitDisplay: "short", minimumIntegerDigits: digits });
    if (h) return unit(h, "hour") + " " + unit(m, "minute", 2);
    if (m) return unit(m, "minute") + " " + unit(sec, "second", 2);
    return unit(sec, "second");
  }

  function pushHistory(arr, value, max, limit = 28) {
    if (!Number.isFinite(value)) return;
    arr.push(Math.min(max, Math.max(0, value)));
    while (arr.length > limit) arr.shift();
  }

  function createMonitorRuntime(startedAt = performance.now()) {
    return {
      live: {
        fps: null,
        lag: null,
        storage: null,
        battery: null,
        uaMemory: null,
        persisted: null,
        gpu: null,
        isBrave: null,
        storageUpdatedAt: null,
        system: null,
        systemError: "",
        systemErrorUnknown: false,
        systemUpdatedAt: null,
        systemLoading: false
      },
      history: { fps: [], lag: [], storage: [], systemCpu: [], systemMemory: [] },
      series: { cpu: [], memory: [], fps: [], lag: [] },
      alertStates: {},
      view: "overview",
      minutes: 1,
      startedAt,
      frameCount: 0,
      frameStarted: startedAt,
      lastLagTick: startedAt
    };
  }

  function recordMonitorSample(samples, at, value) {
    if (!Number.isFinite(at) || (samples.length && at <= samples[samples.length - 1].at)) return;
    samples.push({ at, value: Number.isFinite(value) && value >= 0 ? value : null });
    while (samples.length && (samples[0].at < at - 900000 || samples.length > 1200)) samples.shift();
  }

  function monitorTimelineModel(samples = [], { now = Date.now(), minutes = 1, gapMs = 7000 } = {}) {
    const duration = ([1, 5, 15].includes(Number(minutes)) ? Number(minutes) : 1) * 60000;
    const points = samples.filter(point => point.at >= now - duration && point.at <= now);
    const values = points.filter(point => Number.isFinite(point.value));
    const segments = [];
    let segment = null;
    let previous = null;
    for (const point of points) {
      if (!Number.isFinite(point.value)) { segment = null; previous = point; continue; }
      if (!segment || (previous && point.at - previous.at > gapMs)) { segment = []; segments.push(segment); }
      segment.push(point);
      previous = point;
    }
    return {
      points: values, segments, now, start: now - duration, duration,
      min: values.length ? Math.min(...values.map(point => point.value)) : null,
      max: values.length ? Math.max(...values.map(point => point.value)) : null,
      average: values.length ? Math.round(values.reduce((sum, point) => sum + point.value, 0) / values.length * 10) / 10 : null,
      latest: points.length && Number.isFinite(points[points.length - 1].value) && now - points[points.length - 1].at <= gapMs ? points[points.length - 1].value : null
    };
  }

  function monitorFreshness({ nativeMode = false, system = {}, hidden = false } = {}) {
    if (hidden) return { live: false, label: monitorText("monitor.freshness.paused", "ПАУЗА"), tone: "paused" };
    if (nativeMode && system.error) return { live: false, label: monitorText("monitor.freshness.error", "ОШИБКА ЗАМЕРА"), tone: "error" };
    if (nativeMode && system.stale) return { live: false, label: monitorText("monitor.freshness.stale", "НЕТ СВЕЖИХ ДАННЫХ"), tone: "paused" };
    if (nativeMode && !system.available) return { live: false, label: monitorText("monitor.freshness.first", "ПЕРВЫЙ ЗАМЕР"), tone: "paused" };
    return { live: true, label: monitorText("monitor.freshness.current", "ЗАМЕРЫ АКТУАЛЬНЫ"), tone: "" };
  }

  function monitorStableAlerts(runtime, candidates, { now = Date.now(), systemAt = 0, uiAt = 0, unavailable = false } = {}) {
    const states = runtime.alertStates;
    const ids = ["cpu", "memory", "fps", "lag"];
    const result = candidates.filter(alert => !ids.includes(alert.id));
    for (const id of ids) {
      const native = id === "cpu" || id === "memory";
      const at = native ? systemAt : uiAt;
      if ((native && unavailable) || !at) { delete states[id]; continue; }
      const candidate = candidates.find(alert => alert.id === id);
      const state = states[id] || (states[id] = { at: 0, since: at, active: null, pending: "", pendingSince: at });
      if (at !== state.at) {
        const gap = state.at && (at - state.at > (native ? 7000 : 3500) || at < state.at);
        // Continuity belongs to the resource, not its current severity: crossing
        // warn/bad must not indefinitely postpone a sustained overload warning.
        const next = candidate ? "load" : "clear";
        if (gap) { state.active = null; state.since = at; }
        if (gap || state.pending !== next) { state.pending = next; state.pendingSince = at; }
        if (candidate && !state.active && at - state.pendingSince >= 9000) state.since = state.pendingSince;
        if (at - state.pendingSince >= (candidate ? 9000 : 6000)) state.active = candidate ? { ...candidate, since: state.since } : null;
        else if (candidate && state.active?.type === candidate.type) state.active = { ...candidate, since: state.since };
        state.at = at;
      }
      if (state.active) result.push({ ...localizedMonitorAlert(state.active), elapsed: Math.max(0, now - state.active.since) });
    }
    return result;
  }

  function monitorTimelineHTML(label, samples, options = {}) {
    const timeline = monitorTimelineModel(samples, options);
    const unit = options.unit || "%";
    const scale = Math.max(options.max || 100, timeline.max || 0, 1);
    const x = at => ((at - timeline.start) / timeline.duration * 600).toFixed(1);
    const y = value => (110 - value / scale * 100).toFixed(1);
    const time = at => new Date(at).toLocaleTimeString(locale());
    const emptyText = monitorText("monitor.chart.empty", "Пока нет измерений за выбранный период.");
    const fmt = value => value == null ? "—" : unit === "%" ? monitorNumber(value / 100, { style: "percent", maximumFractionDigits: 1 }) : `${monitorNumber(value, { maximumFractionDigits: 1 })} ${unit}`;
    return `<div class="monitor-chart"><div class="monitor-panel-head"><h3>${escapeHtml(label)}</h3><b>${escapeHtml(fmt(timeline.latest))}</b></div>
      <div class="monitor-chart-scale"><span>${escapeHtml(monitorText("monitor.chart.scale", "Шкала: {min} — {max}", { min: monitorNumber(0), max: fmt(scale) }))}</span></div>
      <svg viewBox="-5 0 610 120" preserveAspectRatio="none" role="img" aria-label="${escapeHtml(monitorText("monitor.chart.description", "{label}: минимум {min}, среднее {avg}, пик {max}", { label, min: fmt(timeline.min), avg: fmt(timeline.average), max: fmt(timeline.max) }))}">
      <path class="monitor-chart-grid" d="M0 10H600 M0 60H600 M0 110H600"/>
      ${timeline.segments.map(segment => `<polyline points="${segment.map(point => `${x(point.at)},${y(point.value)}`).join(" ")}"/>`).join("")}
      ${timeline.points.map(point => `<circle cx="${x(point.at)}" cy="${y(point.value)}" r="3"><title>${escapeHtml(`${time(point.at)} · ${fmt(point.value)}`)}</title></circle>`).join("")}</svg>
      <div class="monitor-chart-axis"><span>${escapeHtml(time(timeline.start))}</span><span>${escapeHtml(time(timeline.now))}</span></div>
      <div class="monitor-chart-summary">${escapeHtml(monitorText("monitor.chart.summary", "Мин. {min} · среднее {avg} · пик {max}", { min: fmt(timeline.min), avg: fmt(timeline.average), max: fmt(timeline.max) }))}</div>
      ${!timeline.points.length ? `<p class="monitor-note">${escapeHtml(emptyText)}</p>` : ""}</div>`;
  }

  function tickMonitorFps(runtime = {}, now = performance.now()) {
    const live = runtime.live || {};
    const history = runtime.history || {};
    runtime.frameCount = (Number(runtime.frameCount) || 0) + 1;
    const frameStarted = Number.isFinite(Number(runtime.frameStarted)) ? Number(runtime.frameStarted) : now;
    if (now - frameStarted >= 1000) {
      live.fps = Math.round(runtime.frameCount * 1000 / (now - frameStarted));
      pushHistory(history.fps || [], live.fps, Infinity);
      recordMonitorSample(runtime.series?.fps || [], Date.now(), live.fps);
      runtime.frameCount = 0;
      runtime.frameStarted = now;
    }
    return live.fps;
  }

  function tickMonitorLag(runtime = {}, now = performance.now()) {
    const live = runtime.live || {};
    const history = runtime.history || {};
    const lastLagTick = Number.isFinite(Number(runtime.lastLagTick)) ? Number(runtime.lastLagTick) : now;
    live.lag = Math.max(0, Math.round(now - lastLagTick - 1000));
    pushHistory(history.lag || [], live.lag, 250);
    recordMonitorSample(runtime.series?.lag || [], Date.now(), live.lag);
    runtime.lastLagTick = now;
    return live.lag;
  }

  async function readMonitorAsyncMetrics(runtime = {}, options = {}) {
    const live = runtime.live || {};
    const history = runtime.history || {};
    const shouldReadNative = Boolean(options.nativeMode && typeof options.readNativeSystemMetrics === "function" && !live.systemLoading);
    if (shouldReadNative) live.systemLoading = true;
    try {
      if (navigator.storage?.estimate) {
        live.storage = await navigator.storage.estimate();
        live.storageUpdatedAt = Date.now();
        if (live.storage?.quota) pushHistory(history.storage || [], percent(live.storage.usage || 0, live.storage.quota) || 0, 100);
      }
    } catch {}
    try { if (navigator.storage?.persisted) live.persisted = await navigator.storage.persisted(); } catch {}
    try {
      if (navigator.getBattery) {
        const battery = await navigator.getBattery();
        live.battery = {
          level: monitorRawNumber(battery.level) === null ? null : Math.round(monitorRawNumber(battery.level) * 100),
          charging: typeof battery.charging === "boolean" ? battery.charging : null,
          chargingTime: battery.chargingTime,
          dischargingTime: battery.dischargingTime
        };
      }
    } catch {}
    try {
      if (performance.measureUserAgentSpecificMemory) {
        const mem = await performance.measureUserAgentSpecificMemory();
        live.uaMemory = mem?.bytes || null;
      }
    } catch {}
    try {
      if (navigator.brave?.isBrave) live.isBrave = await navigator.brave.isBrave();
    } catch {}
    if (!live.gpu) live.gpu = readGpuInfo();
    if (shouldReadNative) {
      try {
        const system = await options.readNativeSystemMetrics();
        live.system = system && typeof system === "object" ? system : null;
        live.systemError = "";
        live.systemErrorUnknown = false;
        live.systemUpdatedAt = Number(system?.sampledAt) || Date.now();
        pushHistory(history.systemCpu || [], system?.cpuPercent == null ? Number.NaN : Number(system.cpuPercent), 100);
        pushHistory(history.systemMemory || [], system?.memoryPercent == null ? Number.NaN : Number(system.memoryPercent), 100);
        recordMonitorSample(runtime.series?.cpu || [], live.systemUpdatedAt, system?.cpuPercent);
        recordMonitorSample(runtime.series?.memory || [], live.systemUpdatedAt, system?.memoryPercent);
      } catch (error) {
        const externalError = error?.message || error;
        live.systemErrorUnknown = !externalError;
        live.systemError = String(externalError || monitorText("monitor.health.unknown_error", "Неизвестная ошибка чтения системных метрик."));
        recordMonitorSample(runtime.series?.cpu || [], Date.now(), null);
        recordMonitorSample(runtime.series?.memory || [], Date.now(), null);
      } finally {
        live.systemLoading = false;
      }
    }
    return live;
  }

  function sparkline(values, max = 100, invert = false) {
    const list = values.length ? values : Array(14).fill(0);
    return `<div class="monitor-sparkline">${list.map(v => {
      const h = clamp(Math.round((v / max) * 100), 4, 100);
      return `<i style="height:${invert ? Math.max(4, h) : h}%"></i>`;
    }).join("")}</div>`;
  }

  function readGpuInfo() {
    try {
      const canvas = document.createElement("canvas");
      const gl = canvas.getContext("webgl") || canvas.getContext("experimental-webgl");
      if (!gl) return null;
      const ext = gl.getExtension("WEBGL_debug_renderer_info");
      if (ext) return { vendor: gl.getParameter(ext.UNMASKED_VENDOR_WEBGL), renderer: gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) };
      return { vendor: "WebGL", renderer: monitorText("monitor.detail.gpu_hidden", "WebGL доступен, подробности скрыты браузером"), detailsHidden: true };
    } catch {
      return null;
    }
  }

  function knownBrowserName(isBrave) {
    const viewNavigator = typeof navigator !== "undefined" ? navigator : {};
    const ua = viewNavigator.userAgent || "";
    if (isBrave) return "Brave / Chromium";
    if (/Edg\//.test(ua)) return "Microsoft Edge";
    if (/OPR\//.test(ua)) return "Opera";
    if (/Firefox\//.test(ua)) return "Firefox";
    if (/Chrome\//.test(ua)) return "Chromium/Chrome";
    if (/Safari\//.test(ua)) return "Safari";
    return null;
  }

  function browserName(isBrave) { return knownBrowserName(isBrave) || monitorText("monitor.detail.unknown", "неизвестно"); }

  function monitorDeviceModel(live = {}) {
    const root = typeof window !== "undefined" ? window : {};
    const viewScreen = typeof screen !== "undefined" ? screen : {};
    const viewNavigator = typeof navigator !== "undefined" ? navigator : {};
    const screenWidth = monitorRawNumber(viewScreen.width);
    const screenHeight = monitorRawNumber(viewScreen.height);
    const windowWidth = monitorRawNumber(root.innerWidth);
    const windowHeight = monitorRawNumber(root.innerHeight);
    const pixelRatio = monitorRawNumber(root.devicePixelRatio);
    const platformValue = viewNavigator.userAgentData?.platform || viewNavigator.platform || null;
    const browserValue = knownBrowserName(live.isBrave);
    const cpuThreadsValue = monitorRawNumber(viewNavigator.hardwareConcurrency);
    const deviceMemoryGiB = monitorRawNumber(viewNavigator.deviceMemory);
    const gpuRenderer = live.gpu?.renderer || null;
    const gpuHidden = live.gpu?.detailsHidden === true;
    return {
      platformValue, browserValue, cpuThreadsValue, deviceMemoryGiB, gpuRenderer, gpuHidden,
      screenWidth, screenHeight, windowWidth, windowHeight, pixelRatio,
      platform: platformValue || monitorText("monitor.detail.unknown", "неизвестно"),
      browser: browserName(live.isBrave),
      cpuThreads: monitorValue(cpuThreadsValue),
      deviceMemory: monitorDeviceMemory(deviceMemoryGiB),
      screenText: monitorScreen(screenWidth, screenHeight, pixelRatio),
      windowText: monitorScreen(windowWidth, windowHeight),
      language: viewNavigator.language || "—",
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || "—",
      gpu: gpuHidden ? monitorText("monitor.detail.gpu_hidden", "WebGL доступен, подробности скрыты браузером") : gpuRenderer || monitorUnavailable()
    };
  }

  function monitorNetworkModel(live = {}) {
    const viewNavigator = typeof navigator !== "undefined" ? navigator : {};
    const conn = viewNavigator.connection || viewNavigator.mozConnection || viewNavigator.webkitConnection;
    const connectionType = conn?.effectiveType || conn?.type || null;
    const downlinkMbps = monitorRawNumber(conn?.downlink);
    const rttMs = monitorRawNumber(conn?.rtt);
    const dataSaver = typeof conn?.saveData === "boolean" ? conn.saveData : null;
    const batteryLevel = monitorRawNumber(live.battery?.level);
    const batteryCharging = typeof live.battery?.charging === "boolean" ? live.battery.charging : null;
    return {
      online: typeof viewNavigator.onLine === "boolean" ? viewNavigator.onLine : null,
      onlineText: monitorOnlineText(viewNavigator.onLine),
      connectionType, downlinkMbps, rttMs, dataSaver, batteryLevel, batteryCharging,
      type: connectionType || monitorUnavailable(),
      downlink: monitorNetworkSpeed(downlinkMbps),
      rtt: monitorLag(rttMs),
      saveData: monitorDataSaver(dataSaver),
      battery: monitorBattery(batteryLevel, batteryCharging)
    };
  }

  function recentAverage(values = [], count = 3) {
    const recent = (Array.isArray(values) ? values : [])
      .slice(-count)
      .filter(Number.isFinite);
    if (!recent.length) return null;
    return recent.reduce((sum, value) => sum + value, 0) / recent.length;
  }

  function highUsageLevel(value, warnAt, badAt) {
    if (!Number.isFinite(value)) return "ok";
    if (value >= badAt) return "bad";
    if (value >= warnAt) return "warn";
    return "ok";
  }

  function monitorSystemModel(system = null, history = {}, options = {}) {
    const source = system && typeof system === "object" ? system : {};
    const memoryPct = monitorRawNumber(source.memoryPercent);
    const diskPct = monitorRawNumber(source.diskPercent);
    const cpuPct = monitorRawNumber(source.cpuPercent);
    const cpuAveragePct = recentAverage(history.systemCpu || [], 3);
    const diskTotalBytes = monitorRawNumber(source.diskTotalBytes);
    const diskFreeBytes = monitorRawNumber(source.diskFreeBytes);
    const diskFreePct = diskTotalBytes > 0 ? percent(diskFreeBytes, diskTotalBytes) : null;
    const diskLevel = (
      diskTotalBytes > 0 && diskFreeBytes !== null && (diskFreeBytes < 2 * 1024 ** 3 || diskFreePct < 5)
        ? "bad"
        : diskTotalBytes > 0 && diskFreeBytes !== null && (diskFreeBytes < 10 * 1024 ** 3 || diskFreePct < 10)
          ? "warn"
          : "ok"
    );
    const memoryUsedBytes = monitorRawNumber(source.memoryUsedBytes);
    const memoryTotalBytes = monitorRawNumber(source.memoryTotalBytes);
    const memoryAvailableBytes = monitorRawNumber(source.memoryAvailableBytes);
    const processMemoryBytes = monitorRawNumber(source.processMemoryBytes);
    const uptimeMs = monitorRawNumber(source.uptimeMs);
    const diskUsedBytes = diskTotalBytes > 0 ? monitorRawNumber(source.diskUsedBytes) : null;
    const diskAvailableBytes = diskTotalBytes > 0 ? diskFreeBytes : null;
    const sampledAt = Number(source.sampledAt) || Number(options.updatedAt) || 0;
    return {
      available: Boolean(system && (Number(source.memoryTotalBytes) > 0 || Number(source.diskTotalBytes) > 0)),
      loading: Boolean(options.loading),
      error: String(options.error || ""),
      cpuPct: Number.isFinite(cpuPct) ? cpuPct : null,
      cpuAveragePct: Number.isFinite(cpuAveragePct) ? cpuAveragePct : (Number.isFinite(cpuPct) ? cpuPct : null),
      cpuLevel: highUsageLevel(Number.isFinite(cpuAveragePct) ? cpuAveragePct : cpuPct, 80, 92),
      logicalProcessors: Number(source.logicalProcessors) || 0,
      logicalProcessorsRaw: monitorRawNumber(source.logicalProcessors),
      memoryPct,
      memoryUsedBytes,
      memoryTotalBytes,
      memoryAvailableBytes,
      processMemoryBytes,
      uptimeMs,
      memoryLevel: highUsageLevel(memoryPct, 82, 92),
      memoryUsedText: memoryTotalBytes !== null ? monitorBytes(memoryUsedBytes) + " / " + monitorBytes(memoryTotalBytes) : monitorUnavailable(),
      memoryFreeText: monitorBytes(memoryAvailableBytes),
      memoryTotalText: monitorBytes(memoryTotalBytes),
      diskPct,
      diskLevel,
      diskName: String(source.diskName || ""),
      diskCapacityBytes: diskTotalBytes > 0 ? diskTotalBytes : null,
      diskUsedBytes,
      diskAvailableBytes,
      diskUsedText: diskTotalBytes > 0 ? monitorBytes(diskUsedBytes) + " / " + monitorBytes(diskTotalBytes) : monitorUnavailable(),
      diskFreeText: monitorBytes(diskAvailableBytes),
      processMemoryText: monitorBytes(processMemoryBytes),
      processCpuPct: monitorRawNumber(source.processCpuPercent),
      uptimeText: formatDuration(uptimeMs),
      osText: String(source.osName || "Windows"),
      osVersion: String(source.osVersion || "—"),
      architecture: String(source.architecture || "—"),
      architectureValue: source.architecture ? String(source.architecture) : null,
      pythonVersion: String(source.pythonVersion || "—"),
      sampledAt,
      stale: Boolean(sampledAt && Date.now() - sampledAt > 12000),
      updatedAtText: sampledAt ? new Date(sampledAt).toLocaleTimeString(locale()) : "—"
    };
  }

  // Distinguish an internal fallback from external text; never translate by matching a string.
  function monitorSystemError(live) {
    return live.systemErrorUnknown ? monitorText("monitor.health.unknown_error", "Неизвестная ошибка чтения системных метрик.") : live.systemError;
  }

  function monitorHealthModel({ alerts = [], nativeMode = false, system = {} } = {}) {
    const badCount = alerts.filter(alert => alert?.type === "bad").length;
    const warnCount = alerts.filter(alert => alert?.type === "warn").length;
    const checking = () => ({
      tone: "checking",
      title: monitorText("monitor.health.checking_title", "Собираем данные"),
      text: monitorText("monitor.health.checking_detail", "Первый системный замер ещё не завершён."),
      badge: monitorText("monitor.health.checking_badge", "ЗАМЕР")
    });
    if (nativeMode && !system.available && !system.error) return checking();
    if (badCount) {
      return {
        tone: "bad",
        title: monitorText("monitor.health.attention", "Нужно внимание"),
        text: warnCount
          ? monitorText("monitor.health.critical_with_recommendations", "Серьёзные предупреждения: {critical} · рекомендации: {recommendations}.", { critical: badCount, recommendations: warnCount })
          : monitorText("monitor.health.critical_summary", "Серьёзные предупреждения: {critical}.", { critical: badCount }),
        badge: monitorText("monitor.health.critical_badge", "Критических: {critical}", { critical: badCount })
      };
    }
    if (warnCount) {
      return {
        tone: "warn",
        title: monitorText("monitor.health.recommendations_title", "Есть рекомендации"),
        text: monitorText("monitor.health.warning_summary", "Предупреждения без немедленной угрозы данным: {recommendations}.", { recommendations: warnCount }),
        badge: monitorText("monitor.health.warning_badge", "Предупреждения: {recommendations}", { recommendations: warnCount })
      };
    }
    if (nativeMode && !system.available) {
      const result = checking();
      return { ...result, text: system.error || result.text };
    }
    return {
      tone: "good",
      title: monitorText("monitor.health.stable_title", "Система работает стабильно"),
      text: monitorText("monitor.health.stable_detail", "По текущим измерениям критичных проблем не видно."),
      badge: monitorText("monitor.ui.normal", "НОРМА")
    };
  }

  function monitorDiagnosticReport(model = {}, now = Date.now()) {
    const system = model.system || {};
    const resources = model.resources || {};
    const storage = model.storage || {};
    const network = model.network || {};
    const overview = model.overview || {};
    const alerts = Array.isArray(model.alerts) ? model.alerts.map(localizedMonitorAlert) : [];
    const date = value => Number.isFinite(value) && Number.isFinite(new Date(value).getTime()) ? new Date(value).toLocaleString(locale()) : monitorUnavailable();
    const number = value => Number.isFinite(value) ? monitorNumber(value, { maximumFractionDigits: 1 }) : monitorUnavailable();
    const bytes = (rawKey, textKey) => monitorMetricBytes(system, rawKey, textKey);
    const memory = Object.hasOwn(system, "memoryTotalBytes") && Object.hasOwn(system, "memoryUsedBytes")
      ? bytes("memoryUsedBytes", "memoryUsedText") + " / " + bytes("memoryTotalBytes", "memoryTotalText")
      : system.memoryUsedText || monitorUnavailable();
    const uptime = Object.hasOwn(system, "uptimeMs") ? formatDuration(system.uptimeMs) : system.uptimeText || monitorUnavailable();
    const error = storage.hasSaveError === false ? monitorText("monitor.data.none", "нет") : storage.lastErrorText || monitorText("monitor.data.none", "нет");
    const lines = [
      monitorText("monitor.report.title", "ZeTer OS — диагностический отчёт"),
      monitorText("monitor.report.time", "Время: {time}", { time: date(now) }),
      monitorText("monitor.report.mode", "Режим: {mode}", { mode: model.nativeMode ? monitorText("monitor.report.native", "Windows-приложение") : monitorText("monitor.report.browser", "браузер") }),
      monitorText("monitor.report.measurements", "Измерения: {freshness} · последний замер Windows: {time}", { freshness: monitorFreshness(model).label, time: system.sampledAt > 0 ? date(system.sampledAt) : monitorUnavailable() }),
      "",
      monitorText("monitor.report.system", "Система"),
      monitorText("monitor.report.cpu", "CPU Windows: {cpu} (среднее: {avg})", { cpu: monitorPercent(system.cpuPct), avg: monitorPercent(system.cpuAveragePct) }),
      monitorText("monitor.report.memory", "Оперативная память: {pct} · {used} · свободно {free}", { pct: monitorPercent(system.memoryPct), used: memory, free: bytes("memoryAvailableBytes", "memoryFreeText") }),
      monitorText("monitor.report.disk", "Место на диске данных: занято {pct} · свободно {free}", { pct: monitorPercent(system.diskPct), free: bytes("diskAvailableBytes", "diskFreeText") }),
      monitorText("monitor.report.process", "Python-процесс ZeTer OS (без WebView): RAM {ram} · CPU {cpu}", { ram: bytes("processMemoryBytes", "processMemoryText"), cpu: monitorPercent(system.processCpuPct) }),
      monitorText("monitor.report.uptime", "Время работы Windows: {duration}", { duration: uptime }),
      "",
      monitorText("monitor.report.interface", "Интерфейс ZeTer OS"),
      monitorText("monitor.report.fps", "FPS: {fps} · задержка: {lag}", { fps: number(resources.fps), lag: monitorLag(resources.lag) }),
      monitorText("monitor.report.state", "Состояние: {size} · ошибка сохранения: {error}", { size: monitorBytes(storage.stateBytes), error }),
      monitorText("monitor.report.windows", "Открыто окон: {windows} · непрочитанных уведомлений: {unread}", { windows: number(overview.openWindowsCount), unread: number(overview.unreadNotifications) }),
      monitorText("monitor.report.network", "Сеть: {status}", { status: Object.hasOwn(network, "online") ? monitorOnlineText(network.online) : network.onlineText || monitorUnavailable() }),
      "",
      alerts.length ? monitorText("monitor.report.alerts", "Предупреждения:") : monitorText("monitor.report.alerts_none", "Предупреждения: нет"),
      ...alerts.map(alert => "- " + alert.title + ": " + alert.text)
    ];
    const minutes = [1, 5, 15].includes(Number(model.minutes)) ? Number(model.minutes) : 1;
    lines.push("", monitorText("monitor.report.dynamics", "Динамика за {period} (с момента открытия окна):", { period: monitorText("monitor.chart.minutes", "{count} мин", { count: minutes }) }));
    for (const [key, label, value] of [
      ["cpu", monitorText("monitor.chart.cpu", "CPU Windows"), monitorPercent],
      ["memory", monitorText("monitor.chart.ram", "Оперативная память"), monitorPercent],
      ["fps", monitorText("monitor.chart.fps", "Частота интерфейса"), n => Number.isFinite(n) ? number(n) + " fps" : monitorUnavailable()],
      ["lag", monitorText("monitor.chart.lag", "Задержка интерфейса"), monitorLag]
    ]) {
      const stats = monitorTimelineModel(model.series?.[key] || [], { now, minutes });
      lines.push(monitorText("monitor.report.stats", "{label}: мин. {min} · среднее {avg} · пик {max} · замеров {samples}", {
        label, min: value(stats.min), avg: value(stats.average), max: value(stats.max), samples: number(stats.points.length)
      }));
    }
    lines.push(monitorText("monitor.report.note", "FPS измеряет кадровые callbacks, а не реально показанные кадры. Пропуски измерений не считаются нулевой нагрузкой."));
    return lines.join("\n");
  }

  function monitorVisibleItems(items = []) {
    return (Array.isArray(items) ? items : []).filter(item => item && !item.hiddenFromDesktop && !item.hiddenInExplorer && !item.systemRole);
  }

  function monitorImportedBytes(items = []) {
    return (Array.isArray(items) ? items : []).reduce((sum, item) => sum + (Number(item?.size) || 0), 0);
  }

  function monitorLastChangedAt(items = [], tasks = [], events = []) {
    return Math.max(
      0,
      ...(Array.isArray(items) ? items : []).map(item => Number(item?.updatedAt || item?.createdAt || 0)),
      ...(Array.isArray(tasks) ? tasks : []).map(task => Number(task?.updatedAt || task?.createdAt || 0)),
      ...(Array.isArray(events) ? events : []).map(event => Number(event?.updatedAt || event?.createdAt || 0))
    );
  }

  function monitorOverviewModel(options = {}) {
    const {
      visibleItems = [],
      tasks = [],
      events = [],
      notifications = [],
      openWindows = [],
      apps = {},
      today = "",
      occursOn = () => false,
      uptimeMs = 0,
      domNodes = 0
    } = options;
    const safeItems = Array.isArray(visibleItems) ? visibleItems : [];
    const safeTasks = Array.isArray(tasks) ? tasks : [];
    const safeEvents = Array.isArray(events) ? events : [];
    const safeNotifications = Array.isArray(notifications) ? notifications : [];
    const safeOpenWindows = Array.isArray(openWindows) ? openWindows : [];
    return {
      visibleItems: safeItems.length,
      files: safeItems.filter(item => !["folder", "app"].includes(item.type)).length,
      folders: safeItems.filter(item => item.type === "folder").length,
      appsCount: safeItems.filter(item => item.type === "app").length,
      openWindowsCount: safeOpenWindows.length,
      openWindowNamesText: safeOpenWindows.length ? safeOpenWindows.map(win => apps[win.appId]?.name || win.appId).join(", ") : "",
      tasksCount: safeTasks.length,
      tasksDone: safeTasks.filter(task => task.status === "done").length,
      tasksDoing: safeTasks.filter(task => task.status === "doing").length,
      todayEvents: safeEvents.filter(event => occursOn(event, today)).length,
      eventsTotal: safeEvents.length,
      notificationsTotal: safeNotifications.length,
      unreadNotifications: safeNotifications.filter(notification => !notification.read).length,
      uptimeMs,
      uptimeText: formatDuration(uptimeMs),
      domNodes
    };
  }

  function monitorResourcesModel(options = {}) {
    const {
      fps = null,
      lag = null,
      mem = null,
      uaMemory = null,
      nativeMode = false
    } = options;
    const heapUsedBytes = monitorRawNumber(mem?.usedJSHeapSize);
    const heapLimitBytes = monitorRawNumber(mem?.jsHeapSizeLimit);
    const heapTotalBytes = monitorRawNumber(mem?.totalJSHeapSize);
    const uaMemoryBytes = monitorRawNumber(uaMemory);
    const heapPct = percent(heapUsedBytes, heapLimitBytes);
    const committedPct = percent(heapTotalBytes, heapLimitBytes);
    return {
      fps,
      fpsPct: Math.min(100, Math.round((fps / 60) * 100)),
      fpsLevel: fps == null ? "unknown" : fps < 25 ? "bad" : fps < 45 ? "warn" : "ok",
      lag,
      lagPct: Math.min(100, Math.round((lag / 250) * 100)),
      lagLevel: lag > 180 ? "bad" : lag > 70 ? "warn" : "ok",
      heapUsedBytes, heapLimitBytes, heapTotalBytes, uaMemoryBytes,
      heapUsedText: monitorHeapUsed({ heapUsedBytes, heapLimitBytes }),
      heapUsedSub: mem ? monitorText("monitor.detail.heap_used_hint", "реальная память вкладки из performance.memory") : nativeMode ? monitorText("monitor.detail.heap_webview_missing", "WebView не отдаёт эту метрику") : monitorText("monitor.detail.heap_browser_missing", "браузер не отдаёт эту метрику"),
      heapPct,
      heapLevel: heapPct > 80 ? "bad" : heapPct > 60 ? "warn" : "ok",
      heapTotalText: monitorBytes(heapTotalBytes),
      heapTotalSub: uaMemoryBytes !== null ? monitorText("monitor.detail.heap_tab", "память вкладки: {value}", { value: monitorBytes(uaMemoryBytes) }) : monitorText("monitor.detail.heap_reserved", "зарезервированная память JS-движка"),
      committedPct,
      committedLevel: committedPct > 80 ? "bad" : committedPct > 60 ? "warn" : "ok"
    };
  }

  function monitorStorageModel(options = {}) {
    const {
      nativeMode = false,
      storage = null,
      storageUpdatedAt = 0,
      storageRuntime = {},
      stateBytes = 0,
      importedBytes = 0,
      lastChangedAt = 0
    } = options;
    const quota = storage?.quota || 0;
    const statePct = nativeMode ? null : (quota ? percent(stateBytes, quota) : null);
    const originPct = nativeMode ? null : (quota ? percent(storage?.usage, quota) : null);
    return {
      dataFolderBytes: nativeMode ? Number(storageRuntime.usage ?? stateBytes ?? 0) : 0,
      originUsageBytes: monitorRawNumber(storage?.usage),
      originQuotaBytes: monitorRawNumber(storage?.quota),
      originText: storage ? `${monitorBytes(storage.usage)} / ${monitorBytes(storage.quota)}` : monitorText("monitor.data.unavailable", "Недоступно"),
      originPct,
      originLevel: originPct > 85 ? "bad" : originPct > 65 ? "warn" : "ok",
      stateBytes,
      statePct,
      stateLevel: statePct > 85 ? "bad" : statePct > 65 ? "warn" : "ok",
      localSettingsBytes: storageRuntime.localSettingsBytes || 0,
      localSettingsPct: (!nativeMode && quota) ? percent(storageRuntime.localSettingsBytes || 0, quota) : null,
      importedBytes,
      importedPct: (!nativeMode && quota) ? percent(importedBytes, quota) : null,
      primaryStorageText: nativeMode ? "data/zeter-os-state.json" : (storageRuntime.fallback ? monitorText("monitor.data.fallback", "localStorage, аварийный режим") : "IndexedDB"),
      lastSavedAtText: storageRuntime.lastSavedAt ? new Date(storageRuntime.lastSavedAt).toLocaleString(locale()) : monitorText("monitor.data.not_saved", "ещё не записано"),
      lastErrorText: storageRuntime.lastError || monitorText("monitor.data.none", "нет"),
      hasSaveError: Boolean(storageRuntime.lastError),
      hasSaved: Boolean(storageRuntime.lastSavedAt),
      persistenceText: nativeMode ? monitorText("monitor.data.native_persistence", "data рядом с программой") : (options.persisted === null ? monitorText("monitor.data.checking", "проверяется") : (options.persisted ? monitorText("monitor.data.enabled", "включено") : monitorText("monitor.data.ordinary", "обычный режим"))),
      lastChangedText: lastChangedAt ? new Date(lastChangedAt).toLocaleString(locale()) : monitorText("monitor.data.no_data", "нет данных"),
      updatedAtText: storageUpdatedAt ? new Date(storageUpdatedAt).toLocaleTimeString(locale()) : "—"
    };
  }

  function monitorAppHTML(model = {}) {
    const { nativeMode = false, alerts = [], health = {}, overview = {}, resources = {}, storage = {}, system = {}, device = {}, network = {}, history = {}, series = {}, view = "overview", minutes = 1, now = Date.now(), hidden = false } = model;
    const fresh = monitorFreshness({ nativeMode, system, hidden });
    const labels = {
      title: monitorText("monitor.ui.title", "Монитор системы"),
      actions: monitorText("monitor.ui.actions", "Действия монитора"),
      sections: monitorText("monitor.ui.sections", "Разделы монитора"),
      refresh: monitorText("monitor.ui.refresh", "Обновить сейчас"),
      copy_report: monitorText("monitor.ui.copy_report", "Скопировать отчёт"),
      open_data: monitorText("monitor.ui.open_data", "Папка data"),
      problem_logs: monitorText("monitor.ui.problem_logs", "Логи проблем"),
      operations: monitorText("monitor.ui.operations", "Журнал операций"),
      security: monitorText("monitor.ui.security", "Центр безопасности"),
      overview: monitorText("monitor.ui.overview", "Обзор"),
      resources: monitorText("monitor.ui.resources", "Ресурсы"),
      data: monitorText("monitor.ui.data", "Данные"),
      device: monitorText("monitor.ui.device", "Устройство"),
      open_charts: monitorText("monitor.ui.open_charts", "Открыть графики"),
      need_fresh: monitorText("monitor.ui.need_fresh", "Для актуальной оценки нужны свежие измерения."),
      pending_detail: monitorText("monitor.ui.pending_detail", "Подтверждаем устойчивость нагрузки; одиночный всплеск не вызывает тревогу."),
      no_new_alerts: monitorText("monitor.ui.no_new_alerts", "Новых предупреждений нет. Подробные показатели доступны в разделе «Ресурсы».")
    };
    const selected = ["overview", "resources", "data", "device"].includes(view) ? view : "overview";
    const number = (value, unit = "%") => unit === "%" ? monitorPercent(value) : unit === "fps" ? Number.isFinite(value) ? monitorValue(value) + " fps" : monitorUnavailable() : monitorLag(value);
    const memoryFree = monitorMetricBytes(system, "memoryAvailableBytes", "memoryFreeText");
    const memoryTotal = monitorMetricBytes(system, "memoryTotalBytes", "memoryTotalText");
    const diskFree = monitorMetricBytes(system, "diskAvailableBytes", "diskFreeText");
    const heapUsed = monitorHeapUsed(resources);
    const origin = Object.hasOwn(storage, "originUsageBytes") ? Number.isFinite(storage.originUsageBytes) && Number.isFinite(storage.originQuotaBytes) ? monitorBytes(storage.originUsageBytes) + " / " + monitorBytes(storage.originQuotaBytes) : monitorUnavailable() : storage.originText || monitorUnavailable();
    const threads = nativeMode && Object.hasOwn(system, "logicalProcessorsRaw") ? monitorValue(system.logicalProcessorsRaw) : nativeMode && system.logicalProcessors ? monitorValue(system.logicalProcessors) : monitorField(device, "cpuThreadsValue", "cpuThreads");
    const uptime = monitorField(system, "uptimeMs", "uptimeText", formatDuration);
    const devicePlatform = Object.hasOwn(device, "platformValue") ? device.platformValue || monitorText("monitor.detail.unknown", "неизвестно") : device.platform || monitorUnavailable();
    const deviceBrowser = Object.hasOwn(device, "browserValue") ? device.browserValue || monitorText("monitor.detail.unknown", "неизвестно") : device.browser || monitorUnavailable();
    const architecture = Object.hasOwn(system, "architectureValue") ? system.architectureValue || monitorText("monitor.detail.architecture_unknown", "Архитектура недоступна") : system.architecture || monitorText("monitor.detail.architecture_unknown", "Архитектура недоступна");
    const gpu = Object.hasOwn(device, "gpuRenderer") ? device.gpuHidden ? monitorText("monitor.detail.gpu_hidden", "WebGL доступен, подробности скрыты браузером") : device.gpuRenderer || monitorUnavailable() : device.gpu || monitorUnavailable();
    const screenText = Object.hasOwn(device, "screenWidth") ? monitorScreen(device.screenWidth, device.screenHeight, device.pixelRatio) : device.screenText || monitorUnavailable();
    const windowText = Object.hasOwn(device, "windowWidth") ? monitorScreen(device.windowWidth, device.windowHeight) : device.windowText || monitorUnavailable();
    const count = value => monitorValue(value);
    const chartOptions = { now, minutes };
    const charts = nativeMode && ["overview", "resources"].includes(selected) ? [
      monitorTimelineHTML(monitorText("monitor.chart.cpu", "CPU Windows"), series.cpu || [], chartOptions),
      monitorTimelineHTML(monitorText("monitor.chart.ram", "Оперативная память"), series.memory || [], chartOptions)
    ] : [];
    const uiCharts = (selected === "resources" || (!nativeMode && selected === "overview")) ? [
      monitorTimelineHTML(monitorText("monitor.chart.fps", "Частота интерфейса"), series.fps || [], { ...chartOptions, max: 60, unit: "fps", gapMs: 3500 }),
      monitorTimelineHTML(monitorText("monitor.chart.lag", "Задержка интерфейса"), series.lag || [], { ...chartOptions, max: 200, unit: monitorText("monitor.chart.milliseconds", "мс"), gapMs: 3500 })
    ] : [];
    const periodLabel = monitorText("monitor.chart.period", "Период графиков");
    const period = `<div class="monitor-period" role="group" aria-label="${escapeHtml(periodLabel)}">${[1, 5, 15].map(value => `<button type="button" data-monitor-period="${value}" aria-pressed="${Number(minutes) === value}">${escapeHtml(monitorText("monitor.chart.minutes", "{count} мин", { count: value }))}</button>`).join("")}</div>`;
    const card = (key, title, value, subtitle, tone = "") => `<button type="button" class="monitor-card ${escapeHtml(tone)}" data-monitor-card="${key}" data-monitor-action="resources"><span>${escapeHtml(title)}</span><b>${escapeHtml(value)}</b><small>${escapeHtml(subtitle)}</small><em>${escapeHtml(labels.open_charts)} →</em></button>`;
    const rawMainAlert = alerts.find(alert => alert.type === "bad") || alerts[0];
    const mainAlert = rawMainAlert ? localizedMonitorAlert(rawMainAlert) : undefined;
    const noteText = nativeMode
      ? monitorText("monitor.detail.native_note", "Метрики Windows читаются локально, без отправки в интернет. Память Python не включает отдельные процессы WebView. История хранится только пока открыто это окно.")
      : monitorText("monitor.detail.browser_note", "Браузер не даёт сайту загрузку CPU Windows и полную RAM системы. Здесь показаны только доступные данные браузера; характеристики сети являются оценкой браузера, а не проверкой доступа к серверу.");
    const pending = Object.values(model.alertStates || {}).some(state => state.pending !== "clear" && !state.active);
    const detailMetric = (icon, label, value, hint) => `<div class="monitor-detail-metric"><span class="monitor-detail-icon" aria-hidden="true">${icon}</span><div><span>${escapeHtml(label)}</span><b>${escapeHtml(value)}</b><small>${escapeHtml(hint)}</small></div></div>`;
    const detailTitle = (icon, title, subtitle) => `<div class="monitor-detail-title"><span class="monitor-detail-icon" aria-hidden="true">${icon}</span><div><h3>${escapeHtml(title)}</h3><p>${escapeHtml(subtitle)}</p></div></div>`;
    const facts = entries => `<dl class="monitor-facts">${entries.map(([label, value, direction]) => `<div><dt>${escapeHtml(label)}</dt><dd>${direction ? `<bdi dir="${direction}">${escapeHtml(value)}</bdi>` : escapeHtml(value)}</dd></div>`).join("")}</dl>`;
    const saveState = storage.hasSaveError ? "error" : storage.hasSaved ? "saved" : "unknown";
    const diskAvailableText = Object.hasOwn(system, "diskAvailableBytes") ? monitorBytes(system.diskAvailableBytes) : system.diskFreeText;
    const diskCapacityText = Object.hasOwn(system, "diskCapacityBytes") ? `${monitorBytes(system.diskUsedBytes)} / ${monitorBytes(system.diskCapacityBytes)}` : system.diskUsedText;
    const dataLabels = {
      unavailable: monitorText("monitor.data.unavailable", "Недоступно"),
      none: monitorText("monitor.data.none", "нет"),
      no_data: monitorText("monitor.data.no_data", "нет данных"),
      not_saved: monitorText("monitor.data.not_saved", "ещё не записано"),
      fallback: monitorText("monitor.data.fallback", "localStorage, аварийный режим"),
      native_persistence: monitorText("monitor.data.native_persistence", "data рядом с программой"),
      checking: monitorText("monitor.data.checking", "проверяется"),
      enabled: monitorText("monitor.data.enabled", "включено"),
      ordinary: monitorText("monitor.data.ordinary", "обычный режим"),
      intro: monitorText("monitor.data.intro", "Данные и сохранение"),
      intro_hint: monitorText("monitor.data.intro_hint", "Объём хранилища, последняя запись и доступное место."),
      save_error: monitorText("monitor.data.save_error", "Есть ошибка сохранения"),
      save_confirmed: monitorText("monitor.data.save_confirmed", "Последняя запись подтверждена"),
      save_unconfirmed: monitorText("monitor.data.save_unconfirmed", "Сохранение ещё не подтверждено"),
      save_pending_hint: monitorText("monitor.data.save_pending_hint", "В этом запуске пока нет подтверждённой записи. Подробности доступны ниже."),
      known_size: monitorText("monitor.data.known_size", "Известный объём данных"),
      site_storage: monitorText("monitor.data.site_storage", "Хранилище сайта"),
      last_estimate: monitorText("monitor.data.last_estimate", "Последняя оценка, без нового обхода папки"),
      quota_usage: monitorText("monitor.data.quota_usage", "Занято / квота браузера"),
      state: monitorText("monitor.data.state", "Состояние ZeTer OS"),
      state_hint: monitorText("monitor.data.state_hint", "Основной файл рабочего пространства"),
      imported: monitorText("monitor.data.imported", "Импортированные файлы"),
      imported_hint: monitorText("monitor.data.imported_hint", "Сумма исходных размеров"),
      settings: monitorText("monitor.data.settings", "Настройки интерфейса"),
      settings_hint: monitorText("monitor.data.settings_hint", "Лёгкие настройки и диагностика"),
      storage_title: monitorText("monitor.data.storage_title", "Сохранение и хранилище"),
      storage_hint: monitorText("monitor.data.storage_hint", "Где находятся данные и когда они обновлялись"),
      primary: monitorText("monitor.data.primary", "Основное хранилище"),
      last_save: monitorText("monitor.data.last_save", "Последнее сохранение"),
      write_error: monitorText("monitor.data.write_error", "Ошибка записи"),
      data_folder: monitorText("monitor.data.data_folder", "Папка данных"),
      persistent: monitorText("monitor.data.persistent", "Постоянное хранилище"),
      last_change: monitorText("monitor.data.last_change", "Последнее изменение"),
      updated: monitorText("monitor.data.updated", "Сведения обновлены"),
      disk_default: monitorText("monitor.data.disk_default", "с папкой data"),
      site_space: monitorText("monitor.data.site_space", "Место для данных сайта"),
      disk_free_hint: monitorText("monitor.data.disk_free_hint", "Свободное место на диске с папкой data"),
      quota_hint: monitorText("monitor.data.quota_hint", "Квота предоставляется браузером для этого сайта"),
      free: monitorText("monitor.data.free", "Свободно"),
      quota_used: monitorText("monitor.data.quota_used", "Занято из квоты"),
      disk_used: monitorText("monitor.data.disk_used", "Занято на диске"),
      disk_used_hint: monitorText("monitor.data.disk_used_hint", "Процент занятой ёмкости, не активность диска"),
      quota_meter: monitorText("monitor.data.quota_meter", "Использование квоты"),
      quota_meter_hint: monitorText("monitor.data.quota_meter_hint", "IndexedDB, localStorage и кэш сайта"),
      estimate_note: monitorText("monitor.data.estimate_note", "Размер данных слева — последняя известная оценка. Этот экран не запускает повторное сканирование папки data."),
      quota_note: monitorText("monitor.data.quota_note", "Браузер может менять доступную квоту. Размер импортированных файлов и размер состояния показаны отдельно и не являются непересекающимися частями общего объёма."),
      history: monitorText("monitor.data.history", "Использование квоты · последние замеры"),
      history_empty: monitorText("monitor.data.history_empty", "История появится после первых измерений.")
    };

    return `
      <div class="monitor-top"><div><h2>${escapeHtml(labels.title)}</h2><p class="muted">${escapeHtml(nativeMode ? monitorText("monitor.ui.subtitle_native", "Windows · ZeTer OS · сохранение данных") : monitorText("monitor.ui.subtitle_browser", "Интерфейс · хранилище · рабочее пространство"))}</p></div></div>
      <div class="monitor-health ${fresh.live ? escapeHtml(health.tone || "checking") : "checking"}" data-monitor-status="${fresh.live ? "current" : hidden ? "paused" : system.error ? "error" : system.stale ? "stale" : "checking"}">
        <div class="monitor-health-icon" aria-hidden="true">${!fresh.live ? "…" : mainAlert ? "!" : "✓"}</div>
        <div><b>${escapeHtml(!fresh.live ? (system.error ? monitorText("monitor.ui.failed_measurement", "Не удалось обновить измерения") : fresh.label) : mainAlert?.title || (pending ? monitorText("monitor.ui.pending_title", "Проверяем устойчивость нагрузки") : monitorText("monitor.ui.normal_title", "По текущим замерам отклонений не видно")))}</b><span>${escapeHtml(!fresh.live ? monitorText("monitor.ui.stale_hint", "Последние значения могут быть устаревшими. Обнови замер или дождись восстановления.") : mainAlert?.text || (pending ? monitorText("monitor.ui.pending_hint", "Краткий всплеск ещё не считается устойчивой проблемой.") : monitorText("monitor.ui.normal_hint", "Выбери показатель, чтобы посмотреть его динамику.")))}</span></div>
        <strong>${escapeHtml(!fresh.live ? monitorText("monitor.ui.checking", "ПРОВЕРКА") : mainAlert ? monitorText("monitor.ui.warning_count", "Предупреждения: {count}", { count: alerts.length }) : pending ? monitorText("monitor.ui.watching", "НАБЛЮДЕНИЕ") : monitorText("monitor.ui.normal", "НОРМА"))}</strong>
      </div>
      <div class="monitor-actions" aria-label="${escapeHtml(labels.actions)}">
        <button type="button" class="primary" data-monitor-action="refresh"${system.loading ? " disabled" : ""}>↻ ${escapeHtml(labels.refresh)}</button>
        <button type="button" data-monitor-action="copy-report">${escapeHtml(labels.copy_report)}</button>
        ${nativeMode ? `<button type="button" data-monitor-action="open-data">${escapeHtml(labels.open_data)}</button><button type="button" data-monitor-action="open-problem-logs">${escapeHtml(labels.problem_logs)}</button><button type="button" data-monitor-action="open-logs">${escapeHtml(labels.operations)}</button>` : ""}
        <button type="button" data-monitor-action="security">${escapeHtml(labels.security)}</button>
      </div>
      <nav class="monitor-tabs" aria-label="${escapeHtml(labels.sections)}">${[["overview", labels.overview], ["resources", labels.resources], ["data", labels.data], ["device", labels.device]].map(([id, label]) => `<button type="button" data-monitor-view="${id}" aria-pressed="${selected === id}">${escapeHtml(label)}</button>`).join("")}</nav>
      <div data-monitor-panel="overview"${selected !== "overview" ? " hidden" : ""}>
        <div class="monitor-stat-grid">
          ${nativeMode ? card("cpu", monitorText("monitor.chart.cpu", "CPU Windows"), number(system.cpuPct), Number.isFinite(system.cpuAveragePct) ? monitorText("monitor.detail.average", "Среднее последних замеров: {value}", { value: monitorPercent(system.cpuAveragePct) }) : monitorText("monitor.detail.waiting", "Ожидание измерения"), system.cpuLevel) : card("heap", monitorText("monitor.detail.js_memory", "Память JavaScript"), heapUsed, monitorText("monitor.detail.engine_data", "Данные браузерного движка"))}
          ${nativeMode ? card("memory", monitorText("monitor.chart.ram", "Оперативная память"), number(system.memoryPct), monitorText("monitor.detail.free", "Свободно {value}", { value: memoryFree }), system.memoryLevel) : card("windows", monitorText("monitor.detail.windows", "Открытые окна"), count(overview.openWindowsCount), monitorText("monitor.detail.current_desktop", "На текущем рабочем столе"))}
          ${nativeMode ? card("disk", monitorText("monitor.detail.disk_space", "Место на диске {name}", { name: system.diskName || "data" }), number(system.diskPct), monitorText("monitor.detail.disk_free", "Занято · свободно {value}", { value: diskFree }), system.diskLevel) : card("storage", monitorText("monitor.data.site_storage", "Хранилище сайта"), origin, monitorText("monitor.detail.quota", "Использование квоты браузера"))}
          ${card("fps", monitorText("monitor.detail.responsiveness", "Отзывчивость"), number(resources.fps, "fps"), monitorText("monitor.detail.latency", "Задержка {value}", { value: monitorLag(resources.lag) }), resources.fpsLevel)}
        </div>
        <div class="monitor-alerts">${alerts.length ? monitorAlertsHTML(alerts) : `<p class="monitor-note">${escapeHtml(!fresh.live ? labels.need_fresh : pending ? labels.pending_detail : labels.no_new_alerts)}</p>`}</div>
        <section class="monitor-panel"><div class="monitor-panel-head"><h3>${escapeHtml(monitorText("monitor.chart.period_title", "Динамика за {period}", { period: monitorText("monitor.chart.minutes", "{count} мин", { count: Number(minutes) }) }))}</h3>${period}</div><div class="monitor-charts">${selected === "overview" ? (nativeMode ? charts : uiCharts).join("") : ""}</div><p class="monitor-note">${escapeHtml(monitorText("monitor.chart.note", "Наведи на точку графика, чтобы увидеть время и значение. Разрывы означают отсутствие замеров. История начинается при открытии окна."))}</p></section>
      </div>
      <div data-monitor-panel="resources"${selected !== "resources" ? " hidden" : ""}>
        <section class="monitor-panel"><div class="monitor-panel-head"><h3>${escapeHtml(nativeMode ? monitorText("monitor.detail.native_resources", "Ресурсы Windows и интерфейса") : monitorText("monitor.detail.browser_resources", "Ресурсы браузера"))}</h3>${period}</div><div class="monitor-charts">${selected === "resources" ? [...charts, ...uiCharts].join("") : ""}</div><p class="monitor-note">${escapeHtml(monitorText("monitor.detail.timing_note", "FPS — частота requestAnimationFrame, а не измерение реально показанных кадров. Скрытая вкладка не участвует в оценке торможения. Предупреждение о CPU, RAM или интерфейсе требует 9 секунд последовательных замеров; восстановление — 6 секунд с запасом по порогу."))}</p></section>
        <section class="monitor-panel"><h3>${escapeHtml(nativeMode ? monitorText("monitor.detail.python_process", "Python-процесс ZeTer OS") : monitorText("monitor.detail.engine_memory", "Память браузерного движка"))}</h3><div class="monitor-kv monitor-kv-compact">${nativeMode ? kv(monitorText("monitor.detail.python_memory", "Память Python"), monitorMetricBytes(system, "processMemoryBytes", "processMemoryText")) + kv("CPU Python", number(system.processCpuPct)) + kv(monitorText("monitor.detail.threads", "Логические потоки"), threads) + kv(monitorText("monitor.detail.windows_uptime", "Windows работает"), uptime) : ""}${kv("JS Heap", heapUsed)}${kv(monitorText("monitor.detail.heap_allocated", "Выделено JS Heap"), monitorField(resources, "heapTotalBytes", "heapTotalText", monitorBytes))}${kv(monitorText("monitor.detail.slow_count", "Задержек свыше 180 мс за минуту"), count((series.lag || []).filter(point => point.at >= now - 60000 && point.value > 180).length))}</div><p class="monitor-note">${escapeHtml(noteText)}</p></section>
      </div>
      <div data-monitor-panel="data"${selected !== "data" ? " hidden" : ""} class="monitor-detail-view">
        <div class="monitor-detail-intro"><h3>${escapeHtml(dataLabels.intro)}</h3><p>${escapeHtml(dataLabels.intro_hint)}</p></div>
        <div class="monitor-save-state ${saveState}" data-monitor-save-status="${saveState}">
          <span class="monitor-detail-icon" aria-hidden="true">${saveState === "error" ? "!" : saveState === "saved" ? "✓" : "…"}</span>
          <div><b>${escapeHtml(saveState === "error" ? dataLabels.save_error : saveState === "saved" ? dataLabels.save_confirmed : dataLabels.save_unconfirmed)}</b><p>${escapeHtml(saveState === "error" ? storage.lastErrorText : saveState === "saved" ? monitorText("monitor.data.save_at", "Сохранено {time}", { time: storage.lastSavedAtText }) : dataLabels.save_pending_hint)}</p></div>
        </div>
        <div class="monitor-detail-metrics">
          ${detailMetric("▣", nativeMode ? dataLabels.known_size : dataLabels.site_storage, nativeMode ? monitorBytes(storage.dataFolderBytes) : storage.originText || dataLabels.unavailable, nativeMode ? dataLabels.last_estimate : dataLabels.quota_usage)}
          ${detailMetric("▤", dataLabels.state, monitorBytes(storage.stateBytes), dataLabels.state_hint)}
          ${detailMetric("↧", dataLabels.imported, monitorBytes(storage.importedBytes), dataLabels.imported_hint)}
          ${detailMetric("⚙", dataLabels.settings, monitorBytes(storage.localSettingsBytes), dataLabels.settings_hint)}
        </div>
        <div class="monitor-details-grid">
          <section class="monitor-panel monitor-detail-panel">
            ${detailTitle("▤", dataLabels.storage_title, dataLabels.storage_hint)}
            ${facts([
              [dataLabels.primary, storage.primaryStorageText || "—"],
              [dataLabels.last_save, storage.lastSavedAtText || dataLabels.not_saved],
              [dataLabels.write_error, storage.lastErrorText || dataLabels.none],
              [nativeMode ? dataLabels.data_folder : dataLabels.persistent, storage.persistenceText || "—"],
              [dataLabels.last_change, storage.lastChangedText || dataLabels.no_data],
              [dataLabels.updated, storage.updatedAtText || "—"]
            ])}
          </section>
          <section class="monitor-panel monitor-detail-panel">
            ${detailTitle("◫", nativeMode ? monitorText("monitor.data.disk_title", "Диск {name}", { name: system.diskName || dataLabels.disk_default }) : dataLabels.site_space, nativeMode ? dataLabels.disk_free_hint : dataLabels.quota_hint)}
            <div class="monitor-capacity"><span>${escapeHtml(nativeMode ? dataLabels.free : dataLabels.quota_used)}</span><b>${escapeHtml(nativeMode ? diskAvailableText || dataLabels.unavailable : storage.originText || dataLabels.unavailable)}</b></div>
            ${nativeMode ? meterBar(dataLabels.disk_used, diskCapacityText || dataLabels.unavailable, dataLabels.disk_used_hint, system.diskPct, system.diskLevel || "ok", true) : meterBar(dataLabels.quota_meter, storage.originText || dataLabels.unavailable, dataLabels.quota_meter_hint, storage.originPct, storage.originLevel || "ok", true)}
            <p class="monitor-note">${escapeHtml(nativeMode ? dataLabels.estimate_note : dataLabels.quota_note)}</p>
            ${!nativeMode ? `<div class="monitor-storage-history"><b>${escapeHtml(dataLabels.history)}</b>${history.storage?.length ? sparkline(history.storage, 100) : `<p class="monitor-note">${escapeHtml(dataLabels.history_empty)}</p>`}</div>` : ""}
          </section>
        </div>
      </div>
      <div data-monitor-panel="device"${selected !== "device" ? " hidden" : ""} class="monitor-detail-view">
        <div class="monitor-detail-intro"><h3>${escapeHtml(monitorText("monitor.detail.device_title", "Устройство и окружение"))}</h3><p>${escapeHtml(monitorText("monitor.detail.device_hint", "Характеристики компьютера, рабочее пространство и подключение."))}</p></div>
        <div class="monitor-detail-metrics monitor-device-metrics">
          ${detailMetric("▣", monitorText("monitor.report.system", "Система"), nativeMode ? system.osText || "Windows" : devicePlatform, nativeMode ? architecture : monitorText("monitor.detail.browser_platform", "Платформа браузера"))}
          ${detailMetric("▥", monitorText("monitor.detail.cpu_threads", "Логические потоки CPU"), threads, nativeMode ? monitorText("monitor.detail.from_windows", "По данным Windows") : monitorText("monitor.detail.from_browser", "По данным браузера"))}
          ${detailMetric("▦", monitorText("monitor.chart.ram", "Оперативная память"), nativeMode ? memoryTotal : monitorField(device, "deviceMemoryGiB", "deviceMemory", monitorDeviceMemory), nativeMode ? monitorText("monitor.detail.total_ram", "Общий объём RAM Windows") : monitorText("monitor.detail.browser_estimate", "Приблизительная оценка браузера"))}
        </div>
        <div class="monitor-details-grid">
          <section class="monitor-panel monitor-detail-panel">
            ${detailTitle("▣", monitorText("monitor.detail.system_app", "Система и приложение"), nativeMode ? monitorText("monitor.detail.native_environment", "Windows и среда запуска ZeTer OS") : monitorText("monitor.detail.browser_environment", "Браузер и его окружение"))}
            ${facts([...(nativeMode ? [["Windows", system.osText || "—"], [monitorText("monitor.detail.architecture", "Архитектура"), architecture], ["Python", system.pythonVersion || "—"], [monitorText("monitor.detail.windows_uptime", "Windows работает"), uptime]] : [[monitorText("monitor.detail.platform", "Платформа"), devicePlatform]]), [nativeMode ? monitorText("monitor.detail.webview", "Движок WebView") : monitorText("monitor.detail.browser", "Браузер"), deviceBrowser], [monitorText("monitor.detail.app_uptime", "ZeTer OS работает"), monitorField(overview, "uptimeMs", "uptimeText", formatDuration)], [monitorText("monitor.detail.language", "Язык"), device.language || "—"], [monitorText("monitor.detail.timezone", "Часовой пояс"), device.timeZone || "—"]])}
          </section>
          <section class="monitor-panel monitor-detail-panel">
            ${detailTitle("◫", monitorText("monitor.detail.graphics", "Экран и графика"), monitorText("monitor.detail.graphics_hint", "Разрешение, масштаб и графический движок"))}
            ${facts([[monitorText("monitor.detail.screen", "Экран и масштаб"), screenText, Object.hasOwn(device, "screenWidth") && [device.screenWidth, device.screenHeight, device.pixelRatio].some(Number.isFinite) ? "ltr" : "auto"], [monitorText("monitor.detail.app_window", "Окно приложения"), windowText, Object.hasOwn(device, "windowWidth") && [device.windowWidth, device.windowHeight].some(Number.isFinite) ? "ltr" : "auto"], [monitorText("monitor.detail.gpu", "Графический адаптер"), gpu]])}
            <p class="monitor-note">${escapeHtml(monitorText("monitor.detail.gpu_note", "Сведения о графике передаёт браузерный движок. Некоторые характеристики могут быть скрыты."))}</p>
          </section>
          <section class="monitor-panel monitor-detail-panel">
            ${detailTitle("▤", monitorText("monitor.detail.workspace", "Рабочее пространство"), monitorText("monitor.detail.workspace_hint", "Содержимое текущего рабочего стола"))}
            <div class="monitor-workspace-counts"><div><b>${escapeHtml(count(overview.files))}</b><span>${escapeHtml(monitorText("monitor.detail.files", "Файлы"))}</span></div><div><b>${escapeHtml(count(overview.folders))}</b><span>${escapeHtml(monitorText("monitor.detail.folders", "Папки"))}</span></div><div><b>${escapeHtml(count(overview.appsCount))}</b><span>${escapeHtml(monitorText("monitor.detail.shortcuts", "Ярлыки"))}</span></div></div>
            ${facts([[monitorText("monitor.detail.windows", "Открытые окна"), overview.openWindowNamesText || monitorText("monitor.data.none", "нет")], [monitorText("monitor.detail.tasks", "Задачи"), monitorText("monitor.detail.tasks_count", "Всего: {total} · в работе: {doing} · готово: {done}", { total: count(overview.tasksCount), doing: count(overview.tasksDoing), done: count(overview.tasksDone) })], [monitorText("monitor.detail.calendar_today", "Календарь сегодня"), monitorText("monitor.detail.events_count", "События: {value}", { value: count(overview.todayEvents) })], [monitorText("monitor.detail.notifications", "Уведомления"), monitorText("monitor.detail.notifications_count", "Всего: {total} · непрочитанных: {unread}", { total: count(overview.notificationsTotal), unread: count(overview.unreadNotifications) })], [monitorText("monitor.detail.dom", "Элементы DOM"), monitorText("monitor.detail.nodes_count", "Узлы: {value}", { value: count(overview.domNodes) })]])}
          </section>
          <section class="monitor-panel monitor-detail-panel">
            ${detailTitle("↔", monitorText("monitor.detail.network_power", "Сеть и питание"), monitorText("monitor.detail.network_hint", "Доступные сведения браузерного движка"))}
            ${facts([[monitorText("monitor.detail.network_status", "Статус сети"), monitorField(network, "online", "onlineText", monitorOnlineText)], [monitorText("monitor.detail.connection_type", "Тип подключения"), monitorField(network, "connectionType", "type", value => value || monitorUnavailable())], [monitorText("monitor.detail.speed", "Оценка скорости"), monitorField(network, "downlinkMbps", "downlink", monitorNetworkSpeed)], [monitorText("monitor.detail.rtt", "Оценка задержки RTT"), monitorField(network, "rttMs", "rtt", monitorLag)], [monitorText("monitor.detail.save_data", "Экономия трафика"), monitorField(network, "dataSaver", "saveData", monitorDataSaver)], [monitorText("monitor.detail.battery", "Батарея"), Object.hasOwn(network, "batteryLevel") ? monitorBattery(network.batteryLevel, network.batteryCharging) : network.battery || monitorUnavailable()]])}
            <p class="monitor-note">${escapeHtml(monitorText("monitor.detail.network_note", "Статус «онлайн» не проверяет доступ к конкретному сайту. Скорость и RTT — оценки движка, а не отдельный тест сети."))}</p>
          </section>
        </div>
      </div>`;
  }

  function securityStorageMetersHTML(model = {}) {
    const {
      nativeMode = false,
      stateBytes = 0,
      dataUsageBytes = 0,
      readableBytes = 0,
      readableFiles = 0,
      localSettingsBytes = 0,
      quota = 0,
      usage = 0,
      statePct = null,
      usagePct = null,
      riskTone = "ok"
    } = model;
    if (nativeMode) {
      return `
        ${meterBar("Состояние ZeTer OS", bytesToHuman(stateBytes), "data/zeter-os-state.json", null, "ok")}
        ${meterBar("Папка data", bytesToHuman(dataUsageBytes), "Суммарный размер data: состояние, точки восстановления, логи, backups и Windows-копии", null, "ok")}
        ${meterBar("Windows-открываемые файлы", bytesToHuman(readableBytes), `${readableFiles || 0} файлов · data/Рабочие столы`, null, "ok")}
        ${meterBar("Маленькие настройки интерфейса", bytesToHuman(localSettingsBytes), "localStorage используется только для лёгкой диагностики интерфейса", null, "ok")}`;
    }
    return `
      ${meterBar("Состояние ZeTer OS", bytesToHuman(stateBytes), "Реальный размер основного состояния ОС", statePct, riskTone)}
      ${meterBar("Всё хранилище сайта", quota ? `${bytesToHuman(usage)} / ${bytesToHuman(quota)}` : "Квота браузером не отдана", "IndexedDB, localStorage, кеш PWA и служебные данные", usagePct, riskTone)}
      ${meterBar("Маленькие настройки", bytesToHuman(localSettingsBytes), "localStorage используется только для небольших настроек и диагностики", quota ? percent(localSettingsBytes, quota) : null, "ok")}`;
  }

  function securityKvRowsHTML(model = {}) {
    const {
      nativeMode = false,
      dataFolder = "data",
      backupDir = "data/backups",
      readableDir = "data/Рабочие столы",
      logFile = "data/logs/zeter-os.log",
      lastLoadedText = "После запуска ещё не фиксировалась",
      lastCheckText = "Ещё не выполнялась",
      integrityStatus = "Проверка ещё не выполнялась",
      lastError = "Нет",
      browserStorageText = "IndexedDB",
      backupFolderText = "",
      persistenceText = "Обычный режим браузера"
    } = model;
    if (nativeMode) {
      return `
        ${kv("Основное хранилище", "data/zeter-os-state.json")}
        ${kv("Папка данных", dataFolder || "data")}
        ${kv("Точки восстановления", "data/restore-points.json")}
        ${kv("Резервные копии", backupDir || "data/backups")}
        ${kv("Windows-копии", readableDir || "data/Рабочие столы")}
        ${kv("Форматы", ".docx, .csv, .ics, изображения")}
        ${kv("Логи", logFile || "data/logs/zeter-os.log")}
        ${kv("Последняя загрузка", lastLoadedText)}
        ${kv("Последняя проверка", lastCheckText)}
        ${kv("Итог проверки", integrityStatus || "Проверка ещё не выполнялась")}
        ${kv("Последняя ошибка", lastError || "Нет")}`;
    }
    return `
      ${kv("Основное хранилище", browserStorageText)}
      ${kv("Последняя загрузка", lastLoadedText)}
      ${kv("Последняя проверка", lastCheckText)}
      ${kv("Итог проверки", integrityStatus || "Проверка ещё не выполнялась")}
      ${kv("Последняя ошибка", lastError || "Нет")}
      ${kv("Папка автосохранения", backupFolderText || "Папка не выбрана")}
      ${kv("Постоянство данных", persistenceText)}`;
  }

  // Keep existing controls and focus alive across periodic metric updates.
  function patchMonitorDOM(root, html) {
    const template = root.ownerDocument.createElement("template");
    template.innerHTML = html;
    const sync = (target, source) => {
      if (target.nodeType === 3) {
        if (target.nodeValue !== source.nodeValue) target.nodeValue = source.nodeValue;
        return;
      }
      if (target.nodeType === 1 && source.nodeType === 1) {
        for (const attribute of Array.from(target.attributes)) if (!source.hasAttribute(attribute.name)) target.removeAttribute(attribute.name);
        for (const attribute of Array.from(source.attributes)) if (target.getAttribute(attribute.name) !== attribute.value) target.setAttribute(attribute.name, attribute.value);
      }
      let index = 0;
      for (const child of Array.from(source.childNodes)) {
        const current = target.childNodes[index];
        if (!current) target.append(child.cloneNode(true));
        else if (current.nodeType !== child.nodeType || current.nodeName !== child.nodeName) current.replaceWith(child.cloneNode(true));
        else sync(current, child);
        index++;
      }
      while (target.childNodes.length > index) target.lastChild.remove();
    };
    sync(root, template.content);
  }

  function createMonitorApp(api) {
    const {
      document,
      requestAnimationFrame,
      setInterval,
      performance,
      navigator,
      apps,
      ui,
      getDesktopRoot,
      workspaceItems,
      deskTasks,
      deskEvents,
      deskNotifications,
      shouldUseNativeStorage,
      storedStateSizeBytes,
      storageRuntime,
      todayISO,
      occursOn
    } = api;
    const readNativeSystemMetrics = typeof api.readNativeSystemMetrics === "function" ? api.readNativeSystemMetrics : null;
    const openDataFolder = typeof api.openDataFolder === "function" ? api.openDataFolder : async () => {};
    const openLogsFolder = typeof api.openLogsFolder === "function" ? api.openLogsFolder : async () => {};
    const openProblemLogsFolder = typeof api.openProblemLogsFolder === "function" ? api.openProblemLogsFolder : async () => {};
    const openApp = typeof api.openApp === "function" ? api.openApp : () => {};
    const copyText = typeof api.copyText === "function" ? api.copyText : async () => false;
    const toast = typeof api.toast === "function" ? api.toast : () => {};
    const root = document.createElement("div");
    root.className = "monitor-app";
    const runtime = createMonitorRuntime();
    const { live, history } = runtime;
    let lastModel = {};
    let asyncRead = null;

    const buildModel = () => {
      const rootId = getDesktopRoot();
      const visibleItems = monitorVisibleItems(workspaceItems(rootId));
      const tasks = deskTasks();
      const events = deskEvents();
      const openWins = Array.from(ui.windows.values()).filter(windowRecord => windowRecord.desktopId === rootId);
      const nativeMode = shouldUseNativeStorage();
      const stateBytes = storedStateSizeBytes();
      const resources = monitorResourcesModel({ fps: live.fps, lag: live.lag, mem: performance.memory || null, uaMemory: live.uaMemory, nativeMode });
      const storage = monitorStorageModel({ nativeMode, storage: live.storage, storageUpdatedAt: live.storageUpdatedAt, storageRuntime, stateBytes, importedBytes: monitorImportedBytes(visibleItems), lastChangedAt: monitorLastChangedAt(visibleItems, tasks, events), persisted: live.persisted });
      const system = monitorSystemModel(live.system, history, {
        loading: live.systemLoading,
        error: monitorSystemError(live),
        updatedAt: live.systemUpdatedAt
      });
      const overview = monitorOverviewModel({
        visibleItems,
        tasks,
        events,
        notifications: deskNotifications(),
        openWindows: openWins,
        apps,
        today: todayISO(),
        occursOn,
        uptimeMs: performance.now() - runtime.startedAt,
        domNodes: document.querySelectorAll("*").length
      });
      const candidates = monitorAlerts({
        originPct: storage.originPct,
        statePct: storage.statePct,
        heapPct: resources.heapPct,
        fps: document.hidden ? null : live.fps,
        lag: document.hidden ? null : live.lag,
        online: navigator.onLine,
        nativeMode,
        storageFallback: storageRuntime.fallback,
        system,
        systemError: live.systemError,
        systemErrorUnknown: live.systemErrorUnknown,
        systemLoading: live.systemLoading,
        activeAlertIds: Object.keys(runtime.alertStates).filter(id => runtime.alertStates[id].active)
      });
      const alerts = monitorStableAlerts(runtime, candidates, {
        systemAt: live.systemUpdatedAt,
        uiAt: runtime.series.lag.at(-1)?.at || 0,
        unavailable: system.stale || Boolean(system.error),
        now: Date.now()
      });
      return {
        nativeMode,
        alerts,
        health: monitorHealthModel({ alerts, nativeMode, system }),
        overview,
        resources,
        storage,
        system,
        device: monitorDeviceModel(live),
        network: monitorNetworkModel(live),
        history,
        series: runtime.series,
        alertStates: runtime.alertStates,
        view: runtime.view,
        minutes: runtime.minutes,
        now: Date.now(),
        hidden: document.hidden
      };
    };

    const draw = () => {
      lastModel = buildModel();
      patchMonitorDOM(root, monitorAppHTML(lastModel));
    };
    const raf = now => {
      if (!root.isConnected) return;
      if (document.hidden) { runtime.frameCount = 0; runtime.frameStarted = now; live.fps = null; }
      else tickMonitorFps(runtime, now);
      requestAnimationFrame(raf);
    };
    requestAnimationFrame(raf);
    const update = () => { if (!root.isConnected) return false; draw(); return true; };
    const lagTimer = setInterval(() => {
      if (!root.isConnected) return clearInterval(lagTimer);
      if (document.hidden) {
        runtime.lastLagTick = performance.now();
        runtime.frameCount = 0;
        runtime.frameStarted = performance.now();
        live.fps = null;
        recordMonitorSample(runtime.series.fps, Date.now(), null);
        recordMonitorSample(runtime.series.lag, Date.now(), null);
        delete runtime.alertStates.fps;
        delete runtime.alertStates.lag;
      } else tickMonitorLag(runtime);
    }, 1000);
    const drawTimer = setInterval(() => { if (!update()) clearInterval(drawTimer); }, 1000);
    const readAsync = async () => {
      if (!root.isConnected) return;
      if (asyncRead) return asyncRead;
      asyncRead = readMonitorAsyncMetrics(runtime, {
        nativeMode: shouldUseNativeStorage(),
        readNativeSystemMetrics
      }).finally(() => { asyncRead = null; });
      await asyncRead;
      if (root.isConnected) draw();
    };

    root.addEventListener("click", async event => {
      const viewButton = event.target.closest("[data-monitor-view]");
      const periodButton = event.target.closest("[data-monitor-period]");
      if (viewButton) { runtime.view = viewButton.dataset.monitorView; draw(); return; }
      if (periodButton) { runtime.minutes = Number(periodButton.dataset.monitorPeriod); draw(); return; }
      const button = event.target.closest("[data-monitor-action]");
      if (!button || button.disabled) return;
      const action = button.dataset.monitorAction;
      try {
        if (action === "resources") {
          runtime.view = "resources";
          draw();
          root.querySelector('[data-monitor-view="resources"]')?.focus();
        } else if (action === "refresh") {
          button.disabled = true;
          await readAsync();
          if (live.systemError) toast(monitorText("monitor.ui.refresh_failed", "Монитор не обновлён"), monitorSystemError(live));
          else toast(monitorText("monitor.ui.refreshed", "Монитор обновлён"), shouldUseNativeStorage() ? monitorText("monitor.ui.refreshed_native", "Получен новый замер Windows.") : monitorText("monitor.ui.refreshed_browser", "Получены свежие метрики браузера."));
        } else if (action === "copy-report") {
          const copied = await copyText(monitorDiagnosticReport(lastModel));
          if (copied) toast(monitorText("monitor.ui.copied", "Отчёт скопирован"), monitorText("monitor.ui.copied_hint", "Его можно вставить в сообщение или сохранить в заметки."));
          else toast(monitorText("monitor.ui.copy_failed", "Не удалось скопировать"), monitorText("monitor.ui.copy_failed_hint", "Разреши доступ к буферу обмена и повтори попытку."));
        } else if (action === "open-data") {
          await openDataFolder();
        } else if (action === "open-logs") {
          await openLogsFolder();
        } else if (action === "open-problem-logs") {
          await openProblemLogsFolder();
        } else if (action === "security") {
          openApp("security");
        }
      } catch (error) {
        toast(monitorText("monitor.ui.action_failed", "Действие не выполнено"), error?.message || String(error));
      } finally {
        if (button.isConnected) button.disabled = false;
      }
    });

    // The owner inserts the returned root synchronously; read after that insertion.
    Promise.resolve().then(readAsync);
    const asyncTimer = setInterval(() => { if (!root.isConnected) return clearInterval(asyncTimer); readAsync(); }, 3000);
    draw();
    return root;
  }

  window.ZETER_MONITOR_UTILS = Object.freeze({
    monitorAlerts,
    monitorAlertsHTML,
    monitorAppHTML,
    securityStorageMetersHTML,
    securityKvRowsHTML,
    monitorCard,
    meterBar,
    kv,
    percent,
    formatDuration,
    pushHistory,
    createMonitorRuntime,
    recordMonitorSample,
    monitorTimelineModel,
    monitorTimelineHTML,
    monitorStableAlerts,
    monitorFreshness,
    tickMonitorFps,
    tickMonitorLag,
    readMonitorAsyncMetrics,
    sparkline,
    readGpuInfo,
    browserName,
    monitorDeviceModel,
    monitorNetworkModel,
    recentAverage,
    highUsageLevel,
    monitorSystemModel,
    monitorHealthModel,
    monitorDiagnosticReport,
    monitorVisibleItems,
    monitorImportedBytes,
    monitorLastChangedAt,
    monitorOverviewModel,
    monitorResourcesModel,
    monitorStorageModel
    ,createMonitorApp
  });
})();
