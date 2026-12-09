"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const ROOT = path.resolve(__dirname, "..");
const escapeHtml = value => String(value ?? "").replace(/[&<>'"]/g, char => ({
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  "'": "&#39;",
  '"': "&quot;"
}[char]));

const sandbox = {
  console,
  Date,
  Intl,
  Math,
  Number,
  Promise,
  setInterval,
  clearInterval,
  performance: { now: () => 1000 },
  navigator: { onLine: true, platform: "Win32", language: "ru-RU" },
  screen: { width: 1920, height: 1080 },
  document: {
    createElement() {
      return { getContext: () => null };
    }
  },
  window: {
    innerWidth: 1280,
    innerHeight: 720,
    devicePixelRatio: 1,
    ZETER_CORE_UTILS: {
      escapeHtml,
      clamp: (value, min, max) => Math.min(max, Math.max(min, value)),
      pad: value => String(value).padStart(2, "0"),
      bytesToHuman(value) {
        const bytes = Number(value) || 0;
        if (bytes >= 1024 ** 3) return `${Math.round(bytes / 1024 ** 3 * 10) / 10} ГБ`;
        if (bytes >= 1024 ** 2) return `${Math.round(bytes / 1024 ** 2 * 10) / 10} МБ`;
        if (bytes >= 1024) return `${Math.round(bytes / 1024 * 10) / 10} КБ`;
        return `${bytes} Б`;
      }
    }
  }
};
sandbox.globalThis = sandbox;
vm.createContext(sandbox);
vm.runInContext(
  fs.readFileSync(path.join(ROOT, "app", "js", "core", "monitor-utils.js"), "utf8"),
  sandbox,
  { filename: "monitor-utils.js" }
);

async function main() {
  const monitor = sandbox.window.ZETER_MONITOR_UTILS;
  assert.ok(monitor, "monitor contract must load");
  assert.equal(monitor.formatDuration(61000), new Intl.NumberFormat("ru-RU",{style:"unit",unit:"minute",unitDisplay:"short"}).format(1)+" "+new Intl.NumberFormat("ru-RU",{style:"unit",unit:"second",unitDisplay:"short",minimumIntegerDigits:2}).format(1));

  // A high-refresh display must not be silently truncated to 60 FPS.
  const fast = monitor.createMonitorRuntime(0);
  for (let frame = 1; frame <= 144; frame++) monitor.tickMonitorFps(fast, frame * 1000 / 144);
  assert.equal(fast.history.fps.at(-1), 144);

  const samples = [];
  monitor.recordMonitorSample(samples, 1000, 10);
  monitor.recordMonitorSample(samples, 4000, 90);
  monitor.recordMonitorSample(samples, 20000, 30);
  const timeline = monitor.monitorTimelineModel(samples, { now: 21000, minutes: 1, gapMs: 7000 });
  assert.equal(timeline.min, 10);
  assert.equal(timeline.max, 90);
  assert.equal(timeline.average, 43.3);
  assert.equal(timeline.segments.length, 2, "missing measurements must break the graph");
  assert.equal(monitor.monitorTimelineModel([], { now: 21000 }).average, null);
  monitor.recordMonitorSample(samples, 20000, 99);
  assert.equal(samples.length, 3, "same sample is not duplicated by redraws");
  monitor.recordMonitorSample(samples, 930000, null);
  assert.equal(samples.length, 1, "history expires after fifteen minutes, including failed samples");
  assert.equal(samples[0].value, null, "unknown is never fabricated as zero");

  const tracker = monitor.createMonitorRuntime(0);
  const cpuAlert = { id: "cpu", type: "warn", title: "Высокая загрузка CPU", text: "85%" };
  const tracked = (alerts, at) => monitor.monitorStableAlerts(tracker, alerts, { now: at, systemAt: at, uiAt: at });
  assert.equal(tracked([cpuAlert], 1000).length, 0, "a single spike is not an incident");
  tracked([cpuAlert], 4000); tracked([cpuAlert], 7000);
  assert.equal(tracked([cpuAlert], 10000)[0].since, 1000);
  assert.equal(tracked([], 13000).length, 1, "recovery must also persist");
  tracked([], 16000);
  assert.equal(tracked([], 19000).length, 0);
  tracked([cpuAlert], 22000);
  assert.equal(tracked([cpuAlert], 50000).length, 0, "a sampling gap resets pending evidence");
  const fluctuating = monitor.createMonitorRuntime(0);
  let sustained = [];
  for (const [at, type] of [[1000, "warn"], [4000, "bad"], [7000, "warn"], [10000, "bad"]]) {
    sustained = monitor.monitorStableAlerts(fluctuating, [{ ...cpuAlert, type }], { now: at, systemAt: at });
  }
  assert.equal(sustained.length, 1, "continuous overload still warns when severity crosses its internal boundary");
  assert.equal(monitor.monitorFreshness({ nativeMode: true, system: { available: true, stale: true } }).label, "НЕТ СВЕЖИХ ДАННЫХ");
  assert.equal(monitor.monitorFreshness({ nativeMode: true, system: { available: false } }).live, false);
  const cpuAt78 = { cpuAveragePct: 78 };
  assert.equal(monitor.monitorAlerts({ online: true, system: cpuAt78 }).some(alert => alert.id === "cpu"), false);
  assert.equal(monitor.monitorAlerts({ online: true, system: cpuAt78, activeAlertIds: ["cpu"] }).some(alert => alert.id === "cpu"), true, "hysteresis keeps an active warning below its entry threshold");
  assert.equal(monitor.monitorAlerts({ online: true, system: { cpuAveragePct: 99, memoryPct: 99, stale: true } }).some(alert => ["cpu", "memory"].includes(alert.id)), false, "stale measurements must not claim current overload");
  const fps144 = monitor.monitorTimelineModel([{ at: 1000, value: 144 }], { now: 2000 });
  assert.equal(fps144.max, 144);
  const explicitGap = monitor.monitorTimelineModel([{ at: 1000, value: 10 }, { at: 2000, value: null }, { at: 3000, value: 20 }], { now: 4000 });
  assert.equal(explicitGap.segments.length, 2);
  assert.equal(explicitGap.average, 15);
  assert.equal(monitor.monitorTimelineModel([{ at: 1000, value: 90 }, { at: 4000, value: null }], { now: 5000 }).latest, null, "a failed latest measurement is not the previous good value");
  assert.equal(monitor.monitorTimelineModel([{ at: 1000, value: 90 }], { now: 20000 }).latest, null, "expired current value stays unavailable, while historical stats remain usable");

  const system = monitor.monitorSystemModel({
    sampledAt: Date.now(),
    cpuPercent: 95,
    logicalProcessors: 16,
    memoryTotalBytes: 16 * 1024 ** 3,
    memoryAvailableBytes: 1 * 1024 ** 3,
    memoryUsedBytes: 15 * 1024 ** 3,
    memoryPercent: 94,
    diskName: "G:\\",
    diskTotalBytes: 100 * 1024 ** 3,
    diskUsedBytes: 97 * 1024 ** 3,
    diskFreeBytes: 3 * 1024 ** 3,
    diskPercent: 97,
    processMemoryBytes: 300 * 1024 ** 2,
    processCpuPercent: 4,
    uptimeMs: 3_600_000,
    osName: "Windows 11",
    architecture: "AMD64",
    pythonVersion: "3.13"
  }, { systemCpu: [93, 94, 95] });
  assert.equal(system.available, true);
  assert.equal(system.cpuLevel, "bad");
  assert.equal(system.memoryLevel, "bad");
  assert.equal(system.diskLevel, "bad");
  assert.equal(Math.round(system.cpuAveragePct), 94);

  const alerts = monitor.monitorAlerts({
    nativeMode: true,
    online: true,
    fps: 60,
    lag: 0,
    system
  });
  assert.ok(alerts.some(alert => alert.title === "CPU перегружен"));
  assert.ok(alerts.some(alert => alert.title === "Почти закончилась RAM"));
  assert.ok(alerts.some(alert => alert.title === "На диске данных мало места"));
  const health = monitor.monitorHealthModel({ alerts, nativeMode: true, system });
  assert.equal(health.tone, "bad");

  const model = {
    nativeMode: true,
    alerts,
    health,
    system,
    resources: { fps: 60, lag: 2, fpsPct: 100, lagPct: 1 },
    storage: { stateBytes: 1024, dataFolderBytes: 2048 },
    overview: { uptimeText: "1м 00с" },
    device: {},
    network: { onlineText: "онлайн" },
    history: { systemCpu: [93, 94, 95], systemMemory: [92, 93, 94] }
  };
  const html = monitor.monitorAppHTML(model);
  assert.match(html, /Ресурсы Windows/);
  assert.match(html, /CPU Windows/);
  assert.match(html, /data-monitor-action="copy-report"/);
  assert.match(html, /data-monitor-action="open-logs"/);
  assert.doesNotMatch(html, /CPU Windows и полная RAM системы недоступны/, "native monitor must not claim that real Windows metrics are unavailable");

  const report = monitor.monitorDiagnosticReport(model, 1000);
  const initialPct = n => new Intl.NumberFormat("ru-RU", { style: "percent", maximumFractionDigits: 1 }).format(n / 100);
  assert.ok(report.includes("CPU Windows: " + initialPct(95)));
  assert.ok(report.includes("Оперативная память: " + initialPct(94)));
  assert.match(report, /Предупреждения:/);

  const runtime = monitor.createMonitorRuntime(0);
  await monitor.readMonitorAsyncMetrics(runtime, {
    nativeMode: true,
    readNativeSystemMetrics: async () => ({
      ok: true,
      sampledAt: 2000,
      cpuPercent: 25,
      memoryPercent: 50,
      memoryTotalBytes: 8 * 1024 ** 3,
      diskTotalBytes: 100 * 1024 ** 3
    })
  });
  assert.equal(runtime.live.system.cpuPercent, 25);
  assert.deepEqual(Array.from(runtime.history.systemCpu), [25]);
  assert.deepEqual(Array.from(runtime.history.systemMemory), [50]);
  assert.equal(runtime.live.systemError, "");

  const indexHtml = fs.readFileSync(path.join(ROOT, "app", "index.html"), "utf8");
  assert.match(indexHtml, /data-top-action="monitor">Монитор системы</);
  // The actual monitor renderer and alert state machine, on all supported locales.
  vm.runInContext(fs.readFileSync(path.join(ROOT, "app/js/core/localization-utils.js"), "utf8"), sandbox);
  const l = sandbox.window.ZETER_LOCALIZATION;
  const sentinel = "Настройки / <literal> / ملف";
  const testCases = [
    ["windows_unavailable", { nativeMode:true, systemError:sentinel }, "bad", null, sentinel],
    ["first_sample", { nativeMode:true, systemLoading:true }, "warn", "first_sample_detail"],
    ["stale", { nativeMode:true, system:{stale:true} }, "warn", "stale_detail"],
    ["cpu_critical", { system:{cpuAveragePct:94.6} }, "bad", "cpu_average", {pct:94.6}, "cpu_critical_advice"],
    ["cpu_high", { system:{cpuAveragePct:83.2} }, "warn", "cpu_average", {pct:83.2}, "cpu_high_advice"],
    ["memory_critical", { system:{memoryPct:94.2,memoryFreeText:sentinel} }, "bad", "memory_usage", {pct:94.2,free:sentinel}, "memory_critical_advice"],
    ["memory_high", { system:{memoryPct:86.4,memoryFreeText:sentinel} }, "warn", "memory_usage", {pct:86.4,free:sentinel}, "memory_high_advice"],
    ["disk_critical", { system:{diskLevel:"bad",diskFreeText:sentinel} }, "bad", "disk_critical_detail", {free:sentinel}],
    ["disk_high", { system:{diskLevel:"warn",diskFreeText:sentinel} }, "warn", "disk_high_detail", {free:sentinel}],
    ["offline", { online:false,nativeMode:true }, "warn", "offline_native"],
    ["offline", { online:false }, "warn", "offline_browser"],
    ["indexeddb", { storageFallback:true }, "bad", "indexeddb_detail"],
    ["origin_critical", { originPct:86.7 }, "bad", "origin_usage", {pct:86.7}],
    ["origin_high", { originPct:70.3 }, "warn", "origin_usage", {pct:70.3}],
    ["state_critical", { statePct:96.6 }, "bad", "state_usage", {pct:96.6}],
    ["state_high", { statePct:73.3 }, "warn", "state_usage", {pct:73.3}],
    ["heap_critical", { heapPct:91.9 }, "bad", "heap_usage", {pct:91.9}],
    ["heap_high", { heapPct:71.1 }, "warn", "heap_usage", {pct:71.1}],
    ["fps_critical", { fps:19 }, "bad", "fps_critical_detail", {fps:19}, "fps_critical_advice"],
    ["fps_low", { fps:34 }, "warn", "fps_low_detail", {fps:34}, "fps_low_advice"],
    ["lag_critical", { lag:210 }, "bad", "lag_critical_detail", {lag:210}, "lag_critical_advice"],
    ["lag_high", { lag:82 }, "warn", "lag_high_detail", {lag:82}, "lag_high_advice"]
  ];
  // Data panel: semantic values, three saving outcomes, and literal errors/names.
  let dataCases = 0;
  for (const code of Object.keys(l.languages)) {
    l.setLanguage(code);
    const d = JSON.parse(fs.readFileSync(path.join(ROOT,"locales",code+".json"),"utf8"));
    const t = key => d["monitor.data."+key];
    const byte = n => new Intl.NumberFormat(code,{style:"unit",unit:"byte",unitDisplay:"short",maximumFractionDigits:0}).format(n);
    const at = 1700000000000;
    for (const nativeMode of [true,false]) {
      for (const status of ["unknown","saved","error"]) {
        const storageRuntime={usage:0,lastSavedAt:status==="saved"?at:0,lastError:status==="error"?sentinel:"",fallback:true};
        const storage=monitor.monitorStorageModel({nativeMode,storage:{usage:0,quota:1024},storageRuntime,stateBytes:0,importedBytes:0,persisted:null,lastChangedAt:at,storageUpdatedAt:at});
        const system=monitor.monitorSystemModel({diskName:sentinel,diskTotalBytes:1024,diskUsedBytes:0,diskFreeBytes:1024});
        const model={nativeMode,storage,system,view:"data"};
        const before=JSON.stringify(model),html=monitor.monitorAppHTML(model);
        const section=html.split('data-monitor-panel="data"')[1].split('data-monitor-panel="device"')[0];
        assert.ok(section.includes(escapeHtml(t("intro"))),code);
        assert.ok(section.includes(escapeHtml(t(status==="saved"?"save_confirmed":status==="error"?"save_error":"save_unconfirmed"))),code+"/"+status);
        assert.ok(section.includes(escapeHtml(byte(0))),code+"/zero");
        assert.ok(section.includes(escapeHtml(t("primary"))));
        assert.ok(section.includes(escapeHtml(nativeMode?t("disk_title").replace("{name}",sentinel):t("site_space"))));
        assert.equal(storage.lastChangedText,new Date(at).toLocaleString(code));
        if(status==="saved")assert.ok(section.includes(escapeHtml(t("save_at").replace("{time}",new Date(at).toLocaleString(code)))));
        if(status==="error")assert.ok(section.includes(escapeHtml(sentinel)));
        assert.ok(!section.includes("<literal>"));assert.equal(JSON.stringify(model),before);
        if(nativeMode)assert.equal(storage.dataFolderBytes,0);
        else assert.equal(storage.primaryStorageText,t("fallback"));
        dataCases++;
      }
    }
    const absent=monitor.monitorStorageModel({storage:{}});
    assert.equal(absent.originText,t("unavailable")+" / "+t("unavailable"));
    assert.equal(monitor.monitorStorageModel({storage:{quota:1024}}).originPct,null);
    assert.equal(monitor.monitorStorageModel({storage:{usage:0,quota:1024}}).originPct,0);
    const zero=monitor.monitorStorageModel({storage:{usage:0,quota:0}});
    assert.equal(zero.originText,byte(0)+" / "+byte(0));
    dataCases+=2;
  }
  console.log("monitor data localization: "+dataCases+" synthetic cases, 13 locales: ok");
  let localizedCases = 0;
  for (const code of Object.keys(l.languages)) {
    l.setLanguage(code);
    const d = JSON.parse(fs.readFileSync(path.join(ROOT,"locales",code+".json"),"utf8"));
    const num = n => new Intl.NumberFormat(code,{maximumFractionDigits:1}).format(n);
    const pct = n => new Intl.NumberFormat(code,{style:"percent",maximumFractionDigits:0}).format(n/100);
    const expected = (key,params={}) => d[key].replace(/{([a-zA-Z0-9_]+)}/g, (_,k) => typeof params[k]==="number" ? (k==="pct"?pct(params[k]):num(params[k])) : String(params[k]));
    for (const [title,options,type,detail,params,advice] of testCases) {
      const before = JSON.stringify(options);
      const actual = monitor.monitorAlerts({online:true,...options});
      assert.equal(actual.length,1,code+"/"+title);
      const a = actual[0];
      assert.equal(a.type,type); assert.equal(a.title,d["monitor.alert."+title]);
      assert.equal(a.text,detail?expected("monitor.alert."+detail,params):params);
      if(advice) assert.equal(a.advice,d["monitor.alert."+advice]);
      const html = monitor.monitorAlertsHTML([{...a,since:1700000000000}]);
      assert.ok(html.includes(escapeHtml(a.title))); assert.ok(html.includes(escapeHtml(a.text)));
      assert.ok(!html.includes("<literal>")); assert.equal(JSON.stringify(options),before); localizedCases++;
    }
    for (const [options,key,tone] of [[{hidden:true},"paused","paused"],[{nativeMode:true,system:{error:true}},"error","error"],[{nativeMode:true,system:{stale:true}},"stale","paused"],[{nativeMode:true,system:{}},"first","paused"],[{},"current",""]]) {
      const freshness=monitor.monitorFreshness(options); assert.equal(freshness.label,d["monitor.freshness."+key]);assert.equal(freshness.tone,tone);localizedCases++;
    }
    // Confirm and retain the same alert across a language switch with no new sample.
    const rt=monitor.createMonitorRuntime(0);const other=code==="ru"?"en":"ru";
    l.setLanguage(other);let active;
    for(const at of [1000,4000,7000,10000]) active=monitor.monitorStableAlerts(rt,monitor.monitorAlerts({online:true,system:{cpuAveragePct:95}}),{now:at,systemAt:at});
    assert.equal(active.length,1);const beforeSince=active[0].since;
    l.setLanguage(code);const again=monitor.monitorStableAlerts(rt,[],{now:10000,systemAt:10000});
    assert.equal(again[0].since,beforeSince);assert.equal(again[0].title,d["monitor.alert.cpu_critical"]);assert.equal(again[0].text,expected("monitor.alert.cpu_average",{pct:95}));localizedCases++;
    const empty=monitor.monitorTimelineHTML(sentinel,[],{now:1700000000000});
    assert.ok(empty.includes(escapeHtml(sentinel)));assert.ok(!empty.includes("<literal>"));assert.ok(empty.includes(escapeHtml(d["monitor.chart.empty"])));localizedCases++;
    const graph=monitor.monitorTimelineHTML(sentinel,[{at:1700000000000,value:12.3}],{now:1700000000000});
    const value=new Intl.NumberFormat(code,{style:"percent",maximumFractionDigits:1}).format(.123);
    const desc=expected("monitor.chart.description",{label:sentinel,min:value,avg:value,max:value});
    assert.ok(graph.includes(escapeHtml(desc)));assert.ok(graph.includes(escapeHtml(value)));localizedCases++;
    for(const view of ["overview","resources","data","device"]){
      const html=monitor.monitorAppHTML({view,nativeMode:true,alerts:again,system:{available:true},series:{cpu:[{at:1700000000000,value:12.3}]},now:1700000000000,minutes:5});
      for(const key of ["title","actions","sections","refresh","copy_report","open_data","problem_logs","operations","security","overview","resources","data","device"])assert.ok(html.includes(escapeHtml(d["monitor.ui."+key])),code+"/"+key);
      assert.ok(html.includes(escapeHtml(d["monitor.ui.warning_count"].replace("{count}",num(1)))));
      assert.ok(html.includes(escapeHtml(d["monitor.chart.period"])));assert.ok(html.includes(escapeHtml(d["monitor.chart.minutes"].replace("{count}",num(5)))));
      localizedCases++;
    }
    // Literal external error with a catalog-looking string is not translated.
    const external=monitor.monitorAlerts({online:true,nativeMode:true,systemError:sentinel})[0];
    assert.equal(external.text,sentinel);assert.ok(monitor.monitorDiagnosticReport({alerts:[external]}).includes(sentinel));localizedCases++;
  }
  // Diagnostic report: build in a different language and copy the same immutable snapshot.
  let reportCases = 0;
  for (const code of Object.keys(l.languages)) {
    const other=code==="ru"?"en":"ru";
    l.setLanguage(other);
    const at=Date.now();
    const literal="C:\\Fixture\\Настройки <literal> {time} / ملف";
    const d=JSON.parse(fs.readFileSync(path.join(ROOT,"locales",code+".json"),"utf8"));
    const t=(key,p={})=>d[key].replace(/{([a-zA-Z0-9_]+)}/g,(_,k)=>String(p[k]));
    const r=(key,p)=>t("monitor.report."+key,p);
    const unavailable=d["monitor.data.unavailable"];
    const num=n=>new Intl.NumberFormat(code,{maximumFractionDigits:1}).format(n);
    const pct=n=>new Intl.NumberFormat(code,{style:"percent",maximumFractionDigits:1}).format(n/100);
    const unit=(n,u,opts={})=>new Intl.NumberFormat(code,{style:"unit",unit:u,unitDisplay:"short",...opts}).format(n);
    const bytes=n=>unit(n,"byte",{maximumFractionDigits:0});
    const ms=n=>unit(n,"millisecond",{maximumFractionDigits:1});
    const system=monitor.monitorSystemModel({sampledAt:at,cpuPercent:95.5,memoryPercent:96,memoryUsedBytes:10,memoryTotalBytes:20,memoryAvailableBytes:0,diskTotalBytes:100,diskUsedBytes:100,diskFreeBytes:0,processMemoryBytes:0,processCpuPercent:0,uptimeMs:0},{});
    const network=monitor.monitorNetworkModel();
    const storage=monitor.monitorStorageModel({storageRuntime:{lastError:literal},stateBytes:0});
    const alerts=monitor.monitorAlerts({nativeMode:true,online:true,system});
    const model={nativeMode:true,system,network,storage,alerts,resources:{fps:0,lag:0},overview:{openWindowsCount:0,unreadNotifications:0},minutes:5,series:{cpu:[{at,value:0},{at:at-1000,value:50},{at:at-2000,value:null}],lag:[{at,value:0}],fps:[{at,value:0}]}};
    const before=JSON.stringify(model);
    l.setLanguage(code);
    const text=monitor.monitorDiagnosticReport(model,at);
    const lines=text.split("\n");
    assert.equal(lines[0],r("title"),code);
    assert.ok(lines.includes(r("time",{time:new Date(at).toLocaleString(code)})));
    assert.ok(lines.includes(r("mode",{mode:r("native")})));
    assert.ok(lines.includes(r("cpu",{cpu:pct(95.5),avg:pct(95.5)})));
    assert.ok(lines.includes(r("memory",{pct:pct(96),used:bytes(10)+" / "+bytes(20),free:bytes(0)})));
    assert.ok(lines.includes(r("disk",{pct:unavailable,free:bytes(0)})));
    assert.ok(lines.includes(r("process",{ram:bytes(0),cpu:pct(0)})));
    assert.ok(lines.includes(r("uptime",{duration:unit(0,"second")})));
    assert.ok(lines.includes(r("fps",{fps:num(0),lag:ms(0)})));
    assert.ok(lines.includes(r("state",{size:bytes(0),error:literal})));
    assert.ok(lines.includes(r("windows",{windows:num(0),unread:num(0)})));
    assert.ok(lines.includes(r("network",{status:r("online")})));
    assert.ok(lines.includes(r("alerts")));
    assert.ok(text.includes(t("monitor.alert.memory_usage",{pct:new Intl.NumberFormat(code,{style:"percent",maximumFractionDigits:0}).format(.96),free:bytes(0)})));
    assert.ok(text.includes(t("monitor.alert.disk_critical_detail",{free:bytes(0)})));
    assert.ok(lines.includes(r("dynamics",{period:t("monitor.chart.minutes",{count:new Intl.NumberFormat(code).format(5)})})));
    assert.ok(lines.includes(r("stats",{label:d["monitor.chart.cpu"],min:pct(0),avg:pct(25),max:pct(50),samples:num(2)})));
    assert.ok(lines.includes(r("stats",{label:d["monitor.chart.lag"],min:ms(0),avg:ms(0),max:ms(0),samples:num(1)})));
    assert.equal(lines.at(-1),r("note"));
    assert.equal(JSON.stringify(model),before);reportCases++;
    for(const missing of [null,undefined,NaN,""]) {
      const absent=monitor.monitorSystemModel({memoryAvailableBytes:missing,processMemoryBytes:missing,uptimeMs:missing,cpuPercent:missing,memoryPercent:missing,diskPercent:missing,processCpuPercent:missing,diskTotalBytes:100,diskUsedBytes:missing,diskFreeBytes:missing});
      for(const field of ["memoryAvailableBytes","processMemoryBytes","uptimeMs","cpuPct","memoryPct","diskPct","processCpuPct","diskAvailableBytes","diskUsedBytes"])assert.equal(absent[field],null,code+"/"+field);
      assert.equal(absent.diskLevel,"ok");assert.equal(absent.diskFreeText,unavailable);assert.equal(absent.memoryFreeText,unavailable);
      assert.equal(system.diskLevel,"bad");assert.equal(system.diskAvailableBytes,0);
      const result=monitor.monitorDiagnosticReport({system:absent,resources:{fps:missing,lag:missing},storage:{stateBytes:missing},network:{online:null}},at);
      assert.ok(result.includes(r("fps",{fps:unavailable,lag:unavailable})));
      assert.ok(result.includes(r("uptime",{duration:unavailable})));
      assert.ok(result.includes(r("network",{status:unavailable})));
      assert.ok(result.includes(r("alerts_none")));
      assert.ok(result.includes(r("mode",{mode:r("browser")})));
      reportCases++;
    }
    const external=monitor.monitorDiagnosticReport({system:{memoryFreeText:literal,uptimeText:literal},network:{onlineText:literal},storage:{lastErrorText:literal},alerts:[{title:literal,text:literal}]},at);
    assert.ok(external.includes(r("network",{status:literal})));assert.ok(external.includes(r("uptime",{duration:literal})));
    assert.ok(external.includes("- "+literal+": "+literal));reportCases++;
    const saved=monitor.monitorDiagnosticReport({storage:{hasSaveError:false,lastErrorText:"нет",stateBytes:0},network:{online:false}},at);
    assert.ok(saved.includes(r("state",{size:bytes(0),error:d["monitor.data.none"]})));
    assert.ok(saved.includes(r("network",{status:r("offline")})));reportCases++;
  }
  console.log("monitor diagnostic report localization: "+reportCases+" synthetic cases, 13 locales: ok");
  // Overview/resources/device use explicit keys and raw measurements on the same snapshot.
  let detailCases=0;
  const navBefore={...sandbox.navigator},screenBefore={...sandbox.screen};
  const detailSentinel="G:\\Настройки <img src=x onerror=alert(1)> {value} / ملف";
  for(const code of Object.keys(l.languages)){
    const other=code==="ru"?"en":"ru";
    const d=JSON.parse(fs.readFileSync(path.join(ROOT,"locales",code+".json"),"utf8"));
    const k=key=>"monitor.detail."+key;
    const t=(key,p={})=>d[key].replace(/{([a-zA-Z0-9_]+)}/g,(_,name)=>String(p[name]));
    const tr=(key,p)=>t(k(key),p);
    const num=n=>new Intl.NumberFormat(code,{maximumFractionDigits:2}).format(n);
    const pct=n=>new Intl.NumberFormat(code,{style:"percent",maximumFractionDigits:1}).format(n/100);
    const unit=(n,u,opts={})=>new Intl.NumberFormat(code,{style:"unit",unit:u,unitDisplay:"short",...opts}).format(n);
    const bytes=n=>unit(n,"byte",{maximumFractionDigits:0});
    const kib=n=>unit(n,"kilobyte",{minimumFractionDigits:1,maximumFractionDigits:1});
    const lag=n=>unit(n,"millisecond",{maximumFractionDigits:1});
    const unavailable=d["monitor.data.unavailable"];
    const check=(html,value,label)=>assert.ok(html.includes(escapeHtml(value)),code+"/"+label+": "+value);
    const panel=(html,view)=>html.split("data-monitor-panel=\""+view+"\"")[1].split("data-monitor-panel=")[0];
    l.setLanguage(other);
    Object.assign(sandbox.navigator,{onLine:false,platform:detailSentinel,userAgent:"Chrome/1",hardwareConcurrency:0,deviceMemory:1.5,connection:{effectiveType:detailSentinel,downlink:0,rtt:0,saveData:true}});
    const at=Date.now();
    const system=monitor.monitorSystemModel({sampledAt:at,cpuPercent:0,memoryPercent:12.5,memoryAvailableBytes:0,memoryTotalBytes:1024,diskPercent:0,diskName:detailSentinel,diskTotalBytes:1024,diskFreeBytes:0,processMemoryBytes:0,processCpuPercent:0,logicalProcessors:0,uptimeMs:0,architecture:detailSentinel});
    const resources=monitor.monitorResourcesModel({fps:0,lag:0,mem:{usedJSHeapSize:0,totalJSHeapSize:1024,jsHeapSizeLimit:2048},uaMemory:0});
    const overview=monitor.monitorOverviewModel({visibleItems:[{type:"folder"},{type:"app"},{type:"file"}],tasks:[{status:"doing"},{status:"done"}],events:[{}],occursOn:()=>true,notifications:[{}, {read:true}],openWindows:[{appId:"fixture"}],apps:{fixture:{name:detailSentinel}},uptimeMs:0,domNodes:1234});
    const device=monitor.monitorDeviceModel({gpu:{renderer:detailSentinel}});
    const network=monitor.monitorNetworkModel({battery:{level:0,charging:false}});
    const storage=monitor.monitorStorageModel({storage:{usage:0,quota:2048}});
    const model={system,resources,overview,device,network,storage,now:at,series:{lag:[{at,value:181},{at:at-1,value:180}]}};
    const before=JSON.stringify(model);
    l.setLanguage(code);
    const html=monitor.monitorAppHTML({...model,nativeMode:true});
    const ov=panel(html,"overview"),res=panel(html,"resources"),dev=panel(html,"device");
    for(const [key,value] of [["average",tr("average",{value:pct(0)})],["free",tr("free",{value:bytes(0)})],["disk_space",tr("disk_space",{name:detailSentinel})],["disk_free",tr("disk_free",{value:bytes(0)})],["latency",tr("latency",{value:lag(0)})]])check(ov,value,key);
    check(ov,d["monitor.chart.cpu"],"cpu");check(ov,d["monitor.chart.ram"],"ram");check(ov,pct(12.5),"fractional percent");check(ov,num(0)+" fps","zero FPS");check(ov,tr("responsiveness"),"responsiveness");
    for(const key of ["native_resources","timing_note","native_note","python_process","python_memory","threads","windows_uptime","heap_allocated","slow_count"])check(res,tr(key),key);
    check(res,bytes(0)+" / "+kib(2),"heap");check(res,kib(1),"allocated");check(res,unit(0,"second"),"uptime");
    for(const key of ["device_title","device_hint","cpu_threads","from_windows","total_ram","system_app","native_environment","architecture","webview","app_uptime","language","timezone","graphics","graphics_hint","screen","app_window","gpu","gpu_note","workspace","workspace_hint","files","folders","shortcuts","tasks","calendar_today","notifications","dom","network_power","network_hint","network_status","connection_type","speed","rtt","save_data","battery","network_note"])check(dev,tr(key),key);
    check(dev,tr("tasks_count",{total:num(2),doing:num(1),done:num(1)}),"task counts");check(dev,tr("events_count",{value:num(1)}),"event count");check(dev,tr("notifications_count",{total:num(2),unread:num(1)}),"notifications count");check(dev,tr("nodes_count",{value:num(1234)}),"DOM count");
    check(dev,tr("speed_value",{value:num(0)}),"zero downlink");check(dev,lag(0),"zero RTT");check(dev,tr("data_saver_on"),"data saver");check(dev,tr("battery_state",{level:pct(0),state:tr("on_battery")}),"zero battery");check(dev,d["monitor.report.offline"],"offline");
    check(dev,detailSentinel,"literal GPU and names");assert.ok(!html.includes("<img src=x"),code+"/escaped literal");assert.equal(JSON.stringify(model),before);detailCases++;
    const browser=monitor.monitorAppHTML({...model,nativeMode:false});
    const bov=panel(browser,"overview"),bres=panel(browser,"resources"),bdev=panel(browser,"device");
    for(const key of ["js_memory","engine_data","windows","current_desktop","quota","responsiveness"])check(bov,tr(key),key);
    check(bov,bytes(0)+" / "+kib(2),"browser quota and heap");
    for(const key of ["browser_resources","browser_note","engine_memory"])check(bres,tr(key),key);
    for(const key of ["browser_platform","from_browser","browser_estimate","browser_environment","platform","browser"])check(bdev,tr(key),key);
    check(bdev,tr("approx_memory",{value:unit(1.5,"gigabyte",{maximumFractionDigits:2})}),"device memory");check(bdev,detailSentinel,"literal platform");assert.equal(JSON.stringify(model),before);detailCases++;
    // Actual model producers preserve missing values, not a fabricated zero.
    for(const missing of [null,undefined,NaN,""]){
      Object.assign(sandbox.navigator,{onLine:missing,hardwareConcurrency:missing,deviceMemory:missing,connection:{downlink:missing,rtt:missing,saveData:missing},platform:"",userAgent:""});
      const absentResources=monitor.monitorResourcesModel({fps:missing,lag:missing,mem:{usedJSHeapSize:missing,jsHeapSizeLimit:missing,totalJSHeapSize:missing},uaMemory:missing});
      const absentDevice=monitor.monitorDeviceModel();const absentNetwork=monitor.monitorNetworkModel({battery:{level:missing,charging:missing}});
      assert.equal(absentResources.heapUsedBytes,null);assert.equal(absentResources.heapTotalBytes,null);assert.equal(absentResources.uaMemoryBytes,null);
      for(const field of ["cpuThreadsValue","deviceMemoryGiB"])assert.equal(absentDevice[field],null,code+"/"+field);
      for(const field of ["online","connectionType","downlinkMbps","rttMs","dataSaver","batteryLevel","batteryCharging"])assert.equal(absentNetwork[field],null,code+"/"+field);
      const absentHTML=monitor.monitorAppHTML({device:absentDevice,network:absentNetwork,resources:absentResources});
      check(panel(absentHTML,"overview"),unavailable,"unavailable FPS/heap");check(panel(absentHTML,"resources"),unavailable,"unavailable heap");check(panel(absentHTML,"device"),unavailable,"unavailable network/device");
      check(panel(absentHTML,"device"),tr("unknown"),"unknown platform/browser");
      assert.ok(!panel(absentHTML,"device").includes(escapeHtml(tr("battery_state",{level:pct(0),state:tr("on_battery")}))));detailCases++;
    }
    Object.assign(sandbox.navigator,{onLine:true,connection:{downlink:10.25,rtt:1.5,saveData:false}});
    const charged=monitor.monitorNetworkModel({battery:{level:50,charging:true}});
    const hidden=monitor.monitorDeviceModel({gpu:{renderer:"old-language internal fallback",detailsHidden:true}});
    const ready=panel(monitor.monitorAppHTML({device:hidden,network:charged}),"device");
    check(ready,tr("gpu_hidden"),"hidden GPU");check(ready,tr("data_saver_off"),"disabled data saver");check(ready,tr("battery_state",{level:pct(50),state:tr("charging")}),"charging");check(ready,tr("speed_value",{value:num(10.25)}),"fractional downlink");check(ready,lag(1.5),"fractional RTT");detailCases++;
    const legacy={nativeMode:true,system:{memoryFreeText:detailSentinel,diskFreeText:detailSentinel,uptimeText:detailSentinel,processMemoryText:detailSentinel},resources:{heapUsedText:detailSentinel,heapTotalText:detailSentinel},network:{onlineText:detailSentinel,type:detailSentinel,downlink:detailSentinel,rtt:detailSentinel,saveData:detailSentinel,battery:detailSentinel},device:{gpu:detailSentinel,browser:detailSentinel},overview:{openWindowNamesText:detailSentinel}};
    const legacyHTML=monitor.monitorAppHTML(legacy);for(const view of ["overview","resources","device"])check(panel(legacyHTML,view),detailSentinel,"legacy "+view);assert.ok(!legacyHTML.includes("<img src=x"));detailCases++;
  }
  Object.assign(sandbox.navigator,navBefore);Object.assign(sandbox.screen,screenBefore);
  console.log("monitor overview/resources/device localization: "+detailCases+" synthetic cases, 13 locales: ok");
  // Active monitor fallback state and composed numeric values.
  let fallbackCases=0;
  const hkey="monitor.health.";
  const fallbackLiteral="<img src=x onerror=alert(1)> / ملف {value}";
  for(const code of Object.keys(l.languages)){
    const other=code==="ru"?"en":"ru";
    const d=JSON.parse(fs.readFileSync(path.join(ROOT,"locales",code+".json"),"utf8"));
    const alt=JSON.parse(fs.readFileSync(path.join(ROOT,"locales",other+".json"),"utf8"));
    const fmt=n=>new Intl.NumberFormat(code,{maximumFractionDigits:1}).format(n);
    const tr=(key,params={})=>d[hkey+key].replace(/{([a-zA-Z0-9_]+)}/g,(_,name)=>fmt(params[name]));
    const number=n=>new Intl.NumberFormat(code,{maximumFractionDigits:2}).format(n);
    const unit=(n,u,digits=1)=>new Intl.NumberFormat(code,{style:"unit",unit:u,unitDisplay:"short",minimumIntegerDigits:digits}).format(n);
    const bad={type:"bad"},warn={type:"warn"};
    l.setLanguage(code);
    for(const [input,tone,title,detail,badge] of [
      [{nativeMode:true,system:{available:false},alerts:[bad]},"checking","checking_title",tr("checking_detail"),tr("checking_badge")],
      [{alerts:[bad]},"bad","attention",tr("critical_summary",{critical:1}),tr("critical_badge",{critical:1})],
      [{alerts:[bad,bad,warn]},"bad","attention",tr("critical_with_recommendations",{critical:2,recommendations:1}),tr("critical_badge",{critical:2})],
      [{alerts:[warn,warn]},"warn","recommendations_title",tr("warning_summary",{recommendations:2}),tr("warning_badge",{recommendations:2})],
      [{nativeMode:true,system:{available:false,error:fallbackLiteral}},"checking","checking_title",fallbackLiteral,tr("checking_badge")],
      [{},"good","stable_title",tr("stable_detail"),d["monitor.ui.normal"]]
    ]){
      const before=JSON.stringify(input);const result=monitor.monitorHealthModel(input);
      assert.equal(result.tone,tone);assert.equal(result.title,tr(title));assert.equal(result.text,detail);assert.equal(result.badge,badge);assert.equal(JSON.stringify(input),before);fallbackCases++;
    }
    for(const [ms,expected] of [[0,unit(0,"second")],[61000,unit(1,"minute")+" "+unit(1,"second",2)],[3660000,unit(1,"hour")+" "+unit(1,"minute",2)],[null,d["monitor.data.unavailable"]],[undefined,d["monitor.data.unavailable"]],[NaN,d["monitor.data.unavailable"]],["",d["monitor.data.unavailable"]]]){
      assert.equal(monitor.formatDuration(ms),expected,code+"/duration");fallbackCases++;
    }
    const runtime=monitor.createMonitorRuntime(0);
    l.setLanguage(other);
    let reads=0;
    await monitor.readMonitorAsyncMetrics(runtime,{nativeMode:true,readNativeSystemMetrics:async()=>{reads++;throw null;}});
    assert.equal(runtime.live.systemErrorUnknown,true);
    assert.equal(runtime.live.systemError,alt[hkey+"unknown_error"]);
    assert.equal(runtime.live.systemLoading,false);
    const args={online:true,nativeMode:true,systemError:runtime.live.systemError,systemErrorUnknown:runtime.live.systemErrorUnknown,system:{cpuAveragePct:99,memoryPct:99}};
    const alerts=monitor.monitorAlerts(args);
    assert.equal(alerts.length,1,"failed measurement cannot generate a current overload");
    assert.equal(alerts[0].text,alt[hkey+"unknown_error"]);
    const before=JSON.stringify(runtime);
    l.setLanguage(code);
    assert.ok(monitor.monitorAlertsHTML(alerts).includes(escapeHtml(d[hkey+"unknown_error"])));
    assert.ok(monitor.monitorDiagnosticReport({nativeMode:true,alerts}).includes(d[hkey+"unknown_error"]));
    assert.equal(JSON.stringify(runtime),before);assert.equal(reads,1);fallbackCases++;
    // A real error, including one identical to our known fallback, must remain literal.
    for(const literal of [fallbackLiteral,alt[hkey+"unknown_error"]]){
      await monitor.readMonitorAsyncMetrics(runtime,{nativeMode:true,readNativeSystemMetrics:async()=>{throw Error(literal);}});
      assert.equal(runtime.live.systemErrorUnknown,false);assert.equal(runtime.live.systemError,literal);
      const external=monitor.monitorAlerts({nativeMode:true,online:true,systemError:runtime.live.systemError,systemErrorUnknown:runtime.live.systemErrorUnknown});
      l.setLanguage(other);const html=monitor.monitorAlertsHTML(external);assert.ok(html.includes(escapeHtml(literal)));assert.ok(!html.includes("<img src=x"));
      l.setLanguage(code);assert.equal(external[0].text,literal);fallbackCases++;
    }
    await monitor.readMonitorAsyncMetrics(runtime,{nativeMode:true,readNativeSystemMetrics:async()=>({cpuPercent:0,memoryTotalBytes:1024})});
    assert.equal(runtime.live.systemError,"");assert.equal(runtime.live.systemErrorUnknown,false);assert.equal(runtime.live.systemLoading,false);assert.equal(runtime.live.system.cpuPercent,0);fallbackCases++;
    const device={screenWidth:1920,screenHeight:1080,pixelRatio:1.25,windowWidth:390,windowHeight:844};
    const deviceBefore=JSON.stringify(device);
    const html=monitor.monitorAppHTML({device,view:"device"});
    const dim=(w,h)=>number(w)+"×"+number(h);
    const row=(key,dir,value)=>"<dt>"+escapeHtml(d["monitor.detail."+key])+"</dt><dd><bdi dir="+JSON.stringify(dir)+">"+escapeHtml(value)+"</bdi></dd>";
    assert.ok(html.includes(row("screen","ltr",dim(1920,1080)+" @"+number(1.25)+"x")),code+"/screen");
    assert.ok(html.includes(row("app_window","ltr",dim(390,844))),code+"/window");
    assert.equal(JSON.stringify(device),deviceBefore);fallbackCases++;
    const zero=monitor.monitorAppHTML({device:{screenWidth:0,screenHeight:0,pixelRatio:0,windowWidth:0,windowHeight:0}});
    assert.ok(zero.includes(row("screen","ltr",dim(0,0)+" @"+number(0)+"x")));fallbackCases++;
    for(const missing of [null,undefined,NaN,""]){
      const absent=monitor.monitorAppHTML({device:{screenWidth:missing,screenHeight:missing,pixelRatio:missing,windowWidth:missing,windowHeight:missing}});
      assert.ok(absent.includes(row("screen","auto",d["monitor.data.unavailable"])));
      assert.ok(absent.includes(row("app_window","auto",d["monitor.data.unavailable"])));fallbackCases++;
    }
    const partial=monitor.monitorAppHTML({device:{screenWidth:390,screenHeight:844,pixelRatio:null}});
    assert.ok(partial.includes(row("screen","ltr",dim(390,844)+" @"+d["monitor.data.unavailable"])));fallbackCases++;
    const legacy=monitor.monitorAppHTML({device:{screenText:fallbackLiteral,windowText:fallbackLiteral}});
    assert.ok(legacy.includes(row("screen","auto",fallbackLiteral)));assert.ok(!legacy.includes("<img src=x"));fallbackCases++;
  }
  console.log("monitor fallback state/dimensions localization: "+fallbackCases+" synthetic cases, 13 locales: ok");
  l.setLanguage("ru");
  console.log("monitor localization: "+localizedCases+" synthetic cases, 13 locales: ok");
  console.log("system monitor runtime smoke: ok");
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
