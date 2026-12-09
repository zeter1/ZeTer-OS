"use strict";
// Isolated VM fixture; no real user data, browser storage, network or launcher.
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),vm=require("node:vm");
const corePath=path.join(__dirname,"../app/js/core"),doc={documentElement:{}};
const sandbox={document:doc,window:{ZETER_CORE_UTILS:{clamp:(n,a,b)=>Math.max(a,Math.min(b,n)),uid:()=>"fixture",escapeHtml:String},ZETER_ASSET_UTILS:{},ZETER_OS_CONFIG:{}}};
for(const name of ["localization-utils","system-settings-utils","visual-utils","settings-ui-utils","first-run-ui-utils"])vm.runInNewContext(fs.readFileSync(path.join(corePath,name+".js"),"utf8"),sandbox);
const {ZETER_LOCALIZATION:l,ZETER_SYSTEM_SETTINGS_UTILS:s,ZETER_SETTINGS_UI_UTILS:u,ZETER_VISUAL_UTILS:v,ZETER_FIRST_RUN_UI_UTILS:f}=sandbox.window;
const choices={ru:"Начать быстро",en:"Quick start",es:"Inicio rápido",pt:"Início rápido",pl:"Szybki start",de:"Schnellstart",fr:"Démarrage rapide","zh-CN":"快速开始",ja:"クイックスタート",ko:"빠른 시작",ar:"بدء سريع",cs:"Rychlý start",kk:"Жылдам бастау"};
const settingLabels={ru:"Язык интерфейса",en:"Interface language",es:"Idioma de la interfaz",pt:"Idioma da interface",pl:"Język interfejsu",de:"Oberflächensprache",fr:"Langue de l’interface","zh-CN":"界面语言",ja:"表示言語",ko:"인터페이스 언어",ar:"لغة الواجهة",cs:"Jazyk rozhraní",kk:"Интерфейс тілі"};
const data={settings:v.baseDesktopSettings(),systemSettings:s.normalizeSystemSettings(),desktop:{name:"Настройки",data:{notes:[{text:"Начать быстро"}]}}};
assert.deepEqual(Object.keys(l.languages),Object.keys(choices));
const source=fs.readFileSync(path.join(corePath,"localization-utils.js"),"utf8");
const table=JSON.parse(source.match(/const messageRows = (\[[\s\S]*?\]);/)[1]);
for(const row of table) assert.equal(row.length,14,"complete locale row: "+row[0]);
for(const [code,index] of Object.keys(choices).map((code,index)=>[code,index])) {
 const dictionary=JSON.parse(fs.readFileSync(path.join(__dirname,"../locales",code+".json"),"utf8"));
 for(const row of table) assert.deepEqual(row[index+1],dictionary[row[0]],code+"/"+row[0]);
 l.setLanguage(code);
 // Exercise production lookup, not just serialized source parity.
 for(const row of table) {
  const key=row[0], expected=dictionary[key];
  if(typeof expected!=="string") continue;
  const params=Object.fromEntries(Array.from(expected.matchAll(/\{([a-zA-Z][a-zA-Z0-9_]*)\}/g),m=>[m[1],"<literal> $& {name}"]));
  assert.equal(l.t(key,params),expected.replace(/\{([a-zA-Z][a-zA-Z0-9_]*)\}/g,(_,name)=>params[name]),code+"/"+key);
  assert.equal(l.t(key),expected,code+"/"+key+" missing params");
  if(key.startsWith("legacy.")) assert.equal(l.t(row[1]),expected,code+"/"+key+" legacy alias");
 }
 for(const n of [0,1,2,3,5,11,21,101,1.5,1000000]) {
  const form=new Intl.PluralRules(code).select(n);
  assert.equal(l.pluralCategory(n),form);
  assert.equal(l.t("explorer.folder.item_count",{count:n}),dictionary["explorer.folder.item_count"][form].replace("{count}",new Intl.NumberFormat(code).format(n)));
 }
 assert.equal(l.formatNumber(1234.5),new Intl.NumberFormat(code).format(1234.5));
 assert.equal(l.t("dialog.enter_value"),dictionary["dialog.enter_value"]);
 assert.equal(l.t("missing.semantic.key"),"missing.semantic.key");
}
assert.throws(()=>l.t("explorer.folder.item_count",{count:NaN}),/finite count/);
for(const [code,label] of Object.entries(choices)){
 l.setLanguage(code);
 assert.equal(doc.documentElement.lang,code);assert.equal(doc.documentElement.dir,code==="ar"?"rtl":"ltr");
 const html=f.firstRunScreenHTML("4.0.140");
 assert.ok(html.includes('value="'+code+'" selected'),code+" selection");assert.equal((html.match(/<option value="/g)||[]).length,13);assert.ok(html.includes(label),code+" welcome label");
 assert.equal(l.t("Язык интерфейса"),settingLabels[code]);
 const next=u.applySettingsPreferencePatch(data,{"system.language.locale":code});
 const settings=u.settingsAppHTML({activeSection:"language",systemSettings:next.systemSettings});
 assert.ok(settings.includes('value="'+code+'" selected'),code+" settings selection");assert.ok(settings.includes(settingLabels[code]),code+" settings label");
 assert.equal(s.normalizeSystemSettings(JSON.parse(JSON.stringify(next.systemSettings))).language.locale,code);assert.equal(next.desktop.name,"Настройки");assert.equal(next.desktop.data.notes[0].text,"Начать быстро");assert.equal(u.settingsPreferences(next)["system.language.locale"],code);
}
for(const [prefs,expected] of [[["de-DE","en-US"],"de"],[["fr-CA"],"fr"],[["zh-Hans-CN"],"zh-CN"],[["zh_TW"],"zh-CN"],[["ja-JP"],"ja"],[["ko-KR"],"ko"],[["ar-SA"],"ar"],[["cs-CZ"],"cs"],[["kk-KZ"],"kk"],[["it-IT","en-GB"],"en"],[["it-IT",null],"ru"],[["PT-br"],"pt"],[[],"ru"],["de_AT","de"]])assert.equal(l.detectLanguage(prefs),expected);
l.setLanguage("ru");
for (const query of ["Deutsch","German","немецкий","de"]) assert.ok(Array.from(l.matchingLanguages(query)).includes("de"),query);
assert.deepEqual(Array.from(l.matchingLanguages("несуществующий язык 123")),[]);
const fakeSelect={value:"ru",innerHTML:""};
l.filterLanguageOptions(fakeSelect,"Deutsch");
assert.equal(fakeSelect.value,"ru");assert.ok(fakeSelect.innerHTML.includes('value="ru" selected'));assert.ok(fakeSelect.innerHTML.includes('value="de"'));assert.ok(!fakeSelect.innerHTML.includes('value="ja"'));
l.setLanguage("kk");assert.equal(l.staticText("Настройки"),"Баптаулар");assert.equal(l.staticText("Неизвестная фраза"),"Неизвестная фраза");
l.setLanguage("en");const out=l.html(['<button data-id="Настройки" title="Настройки">Начать быстро</button><textarea>Настройки</textarea><span>','</span>'],"Начать быстро");
assert.ok(out.includes('data-id="Настройки" title="Settings">Quick start'));assert.ok(out.includes("<textarea>Настройки</textarea><span>Начать быстро</span>"));
assert.equal(s.normalizeSystemSettings({language:{locale:"invalid"}}).language.locale,"ru");assert.equal(l.setLanguage("invalid"),"ru");
// Actual context-menu and calendar builders (VM, no real data).
for(const name of ["config","utils","data-normalizers","context-menu-ui-utils","calendar-utils","calendar-ui-utils","shell-ui-utils"])vm.runInNewContext(fs.readFileSync(path.join(corePath,name+".js"),"utf8"),sandbox);
const ctx=sandbox.window.ZETER_CONTEXT_MENU_UI_UTILS, cal=sandbox.window.ZETER_CALENDAR_UTILS, calUI=sandbox.window.ZETER_CALENDAR_UI_UTILS;
const sentinel="Настройки / <literal> / ملف";
for (const code of Object.keys(choices)) {
 l.setLanguage(code);
 const dictionary=JSON.parse(fs.readFileSync(path.join(__dirname,"../locales",code+".json"),"utf8"));
 const menu=ctx.buildItemContextMenuEntries({item:{type:"folder",name:sentinel,parent:"desktop"},pinAppId:"notes",taskbarAppName:sentinel,desktopRootId:"desktop"});
 assert.equal(menu.find(entry=>entry.action?.type==="rename").label,dictionary["context.rename_folder"]);
 const pinned=menu.find(entry=>entry.action?.type==="set-taskbar-pinned");
 assert.equal(pinned.label,dictionary["context.pin_named"].replace("{name}",sentinel));
 assert.equal(pinned.action.appId,"notes");
 const date=new Date(2026,6,15,12);
 assert.equal(cal.calendarTitleText({view:"month",date:"2026-07-15"}),date.toLocaleDateString(code,{month:"long",year:"numeric",calendar:"gregory"}));
 const now=new Date(2026,6,15,13,5,9);
 if(code!=="ru") {
  const view=sandbox.window.ZETER_SHELL_UI_UTILS.clockViewModel({format:"12h",showSeconds:true},now);
  assert.equal(view.time,new Intl.DateTimeFormat(code,{hour:"2-digit",minute:"2-digit",hourCycle:"h12",second:"2-digit"}).format(now));
 }
 const weekdays=Array.from(calUI.calendarWeekdayNames());
 assert.equal(weekdays.length,7);
 assert.deepEqual(Array.from(calUI.calendarWeekdayNames("sunday")),[weekdays[6],...weekdays.slice(0,6)]);
 const shell=calUI.calendarShellHTML(sentinel);
 assert.ok(shell.includes(dictionary["calendar.create_event"]));
 assert.ok(shell.includes("Настройки / &lt;literal&gt; / ملف"));
}
// A malicious quote in a dictionary must stay text, not break out of a quoted attribute.
const modified=JSON.parse(JSON.stringify(table));
const settingsRow=modified.find(row=>row[0]==="legacy.settings");
settingsRow[2]='" onfocus="bad() & value';
const alteredSource=source.replace(/const messageRows = (\[[\s\S]*?\]);/,()=> "const messageRows = "+JSON.stringify(modified)+";");
const isolated={window:{}};
vm.runInNewContext(alteredSource,isolated);
const testLocalizer=isolated.window.ZETER_LOCALIZATION;
testLocalizer.setLanguage("en");
const escaped=testLocalizer.html(['<button title="Настройки">Настройки</button>']);
assert.ok(escaped.includes('title="&quot; onfocus=&quot;bad() &amp; value"'));
assert.ok(!escaped.includes('title="" onfocus='));
// Deliberately malformed generated data exercises defensive fallback, not a permitted catalog.
const fallbackRows=JSON.parse(JSON.stringify(table));
for(const key of ["dialog.enter_value","legacy.settings","explorer.folder.item_count"]) fallbackRows.find(row=>row[0]===key)[2]=null;
const fallbackSandbox={window:{}};
vm.runInNewContext(source.replace(/const messageRows = (\[[\s\S]*?\]);/,()=> "const messageRows = "+JSON.stringify(fallbackRows)+";"),fallbackSandbox);
const fallback=fallbackSandbox.window.ZETER_LOCALIZATION;
fallback.setLanguage("en");
const ruDictionary=JSON.parse(fs.readFileSync(path.join(__dirname,"../locales/ru.json"),"utf8"));
assert.equal(fallback.t("dialog.enter_value"),ruDictionary["dialog.enter_value"]);
assert.equal(fallback.t("legacy.settings"),ruDictionary["legacy.settings"]);
assert.equal(fallback.t(ruDictionary["legacy.settings"]),ruDictionary["legacy.settings"]);
assert.equal(fallback.t("explorer.folder.item_count",{count:2}),ruDictionary["explorer.folder.item_count"].few.replace("{count}",new Intl.NumberFormat("en").format(2)));
assert.equal(l.t("context.pin_named",Object.create({name:"inherited"})),l.t("context.pin_named"));
assert.equal(l.t(null),null);
const literalObject={name:"Settings"};
assert.equal(l.t(literalObject),literalObject);
// Security Center: production shell and model-to-view rendering, synthetic data only.
for(const name of ["asset-utils","security-protection-utils","security-utils","security-ui-utils"])vm.runInNewContext(fs.readFileSync(path.join(corePath,name+".js"),"utf8"),sandbox);
const sec=sandbox.window.ZETER_SECURITY_UTILS, secUI=sandbox.window.ZETER_SECURITY_UI_UTILS, esc=sandbox.window.ZETER_CORE_UTILS.escapeHtml;
const securitySentinel="Настройки / <literal> / ملف";
for(const code of Object.keys(choices)){
 l.setLanguage(code);
 const d=JSON.parse(fs.readFileSync(path.join(__dirname,"../locales",code+".json"),"utf8"));
 const shell=secUI.securityCenterShellHTML(false)+secUI.securityCenterShellHTML(true);
 for(const key of Object.keys(d).filter(k=>/^security\.(hero|nav|overview|storage|maintenance|backups)\./.test(k)))assert.ok(shell.includes(esc(d[key])),code+"/"+key);
 for(const view of ["overview","backups","storage","maintenance"])assert.ok(shell.includes('data-security-view="'+view+'"'));
 for(const pct of [0,45,80,95]){
  const risk=sec.securityRiskFromPercent(pct);
  const snapshot={meta:{lastIntegrityOutcome:"not_checked"},risk,restoreCount:2,externalSave:{label:securitySentinel,note:securitySentinel,tone:"ok"}};
  snapshot.status=sec.securityStatusLabel(snapshot);
  snapshot.protection=sec.securityProtectionReadiness(snapshot);
  const before=JSON.stringify(snapshot);
  const nodes=Object.fromEntries(["main-badge","primary","primary-title","banner","stats","storage-stats","folder-status"].map(n=>["[data-security-"+n+"]",{dataset:{}}]));
  secUI.renderSecuritySnapshot({querySelector:s=>nodes[s]},snapshot);
  assert.equal(nodes["[data-security-main-badge]"].textContent,d[snapshot.protection.labelKey]);
  assert.ok(nodes["[data-security-stats]"].innerHTML.includes(esc(d[snapshot.status.labelKey])));
  assert.ok(nodes["[data-security-storage-stats]"].innerHTML.includes(esc(d[risk.labelKey])));
  assert.ok(nodes["[data-security-folder-status]"].innerHTML.includes(esc(securitySentinel)));
  assert.equal(JSON.stringify(snapshot),before);
 }
 const preflight=secUI.restorePayloadPreflightMessage({missingManagedFiles:[securitySentinel],missingItemAssets:["asset"],invalidManagedPaths:["../bad"],invalidItemAssetPaths:["../asset"]});
 for(const key of ["files","assets","invalid_files","invalid_assets"])assert.ok(preflight.includes(d["security.restore.preflight_"+key]),code+"/preflight/"+key);
 assert.ok(preflight.includes(securitySentinel),code+"/literal restore path");
 assert.ok(secUI.restorePayloadPreflightMessage().includes(d["security.restore.preflight_missing"]));
 assert.ok(secUI.restorePayloadPreflightMessage({message:securitySentinel}).includes(securitySentinel));
 const folder=secUI.securityFolderStatusHTML({label:"legacy",labelKey:"security.folder.native_ready",note:"legacy",noteKey:"security.folder.native_detail",noteParams:{path:securitySentinel},tone:"ok"});
 assert.ok(folder.includes(esc(d["security.folder.native_ready"])));
 assert.ok(folder.includes(esc(l.t("security.folder.native_detail",{path:securitySentinel}))));
 assert.ok(!folder.includes("<literal>"));
 const problems=[{level:"bad",message:securitySentinel},{level:"warn",message:securitySentinel}];
 const summary=sec.securityIntegritySummary(problems);
 const stored={lastIntegrityStatus:summary.status,lastIntegrityOutcome:summary.outcome,lastIntegrityBad:summary.bad,lastIntegrityWarn:summary.warn};
 assert.equal(sec.securityStoredIntegrityDisplay(stored).textKey,summary.statusKey);
 assert.equal(sec.securityStatusLabel({meta:stored,lastIntegrityStatus:stored.lastIntegrityStatus}).textKey,summary.statusKey);
 assert.equal(sec.securityStoredIntegrityDisplay({...stored,lastIntegrityStatus:securitySentinel}).textKey,undefined);
 assert.equal(sec.securityStoredIntegrityDisplay({...stored,lastIntegrityWarn:99}).textKey,undefined);
 const result=secUI.securityCheckResultHTML({...summary,problems,checkedAt:1700000000000},3);
 assert.ok(result.includes(esc(l.t(summary.statusKey,{total:l.formatNumber(2),bad:l.formatNumber(1),warn:l.formatNumber(1)}))));
 assert.ok(result.includes(esc(securitySentinel)));
 assert.ok(!result.includes("<literal>"));
 assert.ok(result.includes(esc(d["security.check.fix"])));
 const ok=secUI.securityCheckResultHTML({...sec.securityIntegritySummary([]),problems:[]});
 assert.ok(ok.includes(esc(d["security.check.success"])));
 assert.ok(ok.includes(esc(d["security.check.ok_detail"])));
}
// Exercise every current integrity message through the actual model, not hand-built descriptors.
async function integrityLocalization() {
 const badId="../<literal>", literal="Настройки / <literal> / ملف", legacyRoot=sandbox.window.ZETER_OS_CONFIG.LEGACY_DELETED_ROOT;
 const state={
  fs:{broken:null,noid:{name:literal,parent:"desktop"},bad:{id:badId,parent:badId},[badId]:{id:"duplicate",name:literal,parent:"missing"},duplicate:{id:"duplicate",name:literal,parent:"desktop"},old:{id:"old",name:literal,parent:legacyRoot,deletedAt:1},list:{id:"list",name:literal,parent:"desktop",type:"tasklist",tasks:[{id:"listtask",title:literal,projectId:badId}]}},
  taskProjects:[null,{id:badId}],
  tasks:[null,{title:""},{id:badId,title:literal,projectId:badId,checklist:[{id:badId}]},{id:"dup",title:literal},{id:"dup",title:literal}],
  events:[null,{title:""},{id:badId,title:literal,category:badId,repeat:badId},{id:"dup",title:literal,date:"2026-01-01"},{id:"dup",title:literal,date:"2026-01-01"}],
  desktops:[{id:badId,name:literal,data:{tasks:[{title:literal}]}},{id:"desk",name:literal,data:{events:[{title:literal}]}}]
 };
 const snapshot=JSON.stringify(state);
 const circular={}; circular.self=circular;
 const first=await sec.runSecurityIntegrityModel({state,readPrimaryStateRecord:async()=>({state:circular}),readSmallSettings:()=>"{",readLegacyState:()=>"{",readRestorePoints:async()=>[{id:"restore"}],collectSecuritySnapshot:async()=>({risk:sec.securityRiskFromPercent(80)})});
 const variants=[first];
 for(const nativeMode of [false,true]){
  variants.push(await sec.runSecurityIntegrityModel({state:{fs:null,events:[]},nativeMode,collectSecuritySnapshot:async()=>({risk:sec.securityRiskFromPercent(45)})}));
  variants.push(await sec.runSecurityIntegrityModel({state:{fs:{},events:[]},nativeMode,readPrimaryStateRecord:async()=>{throw Error(literal)},readRestorePoints:async()=>{throw Error(literal)}}));
 }
 const all=variants.flatMap(result=>Array.from(result.problems));
 const expected=new Set(table.filter(row=>row[0].startsWith("security.integrity.")&&!/\.(?:scope_|untitled)/.test(row[0])).map(row=>row[0]));
 assert.deepEqual(new Set(all.map(p=>p.messageKey)),expected,"every integrity message variant is reached");
 assert.equal(JSON.stringify(state),snapshot);
 const before=JSON.stringify(all);
 const seen=new Set();
 for(const code of Object.keys(choices)){
  l.setLanguage(code);
  const d=JSON.parse(fs.readFileSync(path.join(__dirname,"../locales",code+".json"),"utf8"));
  const render=(key,params={})=>d[key].replace(/\{([a-zA-Z][a-zA-Z0-9_]*)\}/g,(token,name)=>{
   assert.ok(Object.hasOwn(params,name),key+"/"+name);
   const v=params[name];return typeof v==="number"?new Intl.NumberFormat(code).format(v):String(v);
  });
  for(const [index,p] of all.entries()){
   assert.ok(p.message&&p.code&&p.level&&Object.hasOwn(p,"target"));
   const params={...p.messageParams};
   for(const [name,descriptor] of Object.entries(p.messageParamKeys||{}))if(descriptor?.key){params[name]=render(descriptor.key,descriptor.params);seen.add(descriptor.key);}
   const expectedText=render(p.messageKey,params);
   const html=secUI.securityProblemHTML(p,index);
   assert.ok(html.includes(esc(expectedText)),code+"/"+p.messageKey);
   assert.ok(html.includes("<b>"+new Intl.NumberFormat(code).format(index+1)+".</b>"));
   assert.ok(!html.includes("<literal>"));
   if(code==="ru")assert.equal(expectedText,p.message,p.code+" legacy text compatibility");
  }
  assert.ok(secUI.securityProblemHTML({message:literal,messageKey:"security.integrity.unknown"}).includes(esc(literal)));
  const legacy=[];sec.addIntegrityProblem(legacy,"warn",literal,"legacy","id");
  assert.deepEqual(JSON.parse(JSON.stringify(legacy)),[{level:"warn",message:literal,code:"legacy",target:"id"}]);
  assert.ok(secUI.securityProblemHTML(legacy[0]).includes(esc(literal)));
  const custom=[];sec.validateSecurityTaskStore({tasks:[{title:literal}]},"Custom <literal>",custom);
  assert.ok(secUI.securityProblemHTML(custom[0]).includes(esc("Custom <literal>")));
 }
 assert.equal(JSON.stringify(all),before);
 assert.deepEqual(seen,new Set(table.filter(row=>/^security\.integrity\.(?:scope_|untitled)/.test(row[0])).map(row=>row[0]).concat(["security.risk.high","security.risk.high_detail","security.risk.medium","security.risk.medium_detail"])));
 l.setLanguage("ru");
 console.log("integrity localization: "+expected.size+" message keys, "+all.length+" problems x 13 locales; legacy, immutable fixture, escaped parameters: ok");
}
async function runtimeLocalization(){
 const protection=sandbox.window.ZETER_SECURITY_PROTECTION_UTILS;
 const legacy={id:"old",at:1,type:"cleanup",tone:"ok",title:securitySentinel,detail:securitySentinel,code:""};
 const bad={...legacy,id:"malformed",messageVersion:1,messageParams:{keys:-1,caches:0,databases:0,freedBytes:0}};
 assert.equal(protection.normalizeJournal([bad])[0].messageVersion,undefined);
 const root=(...keys)=>({querySelectorAll:()=>keys.map(securityClean=>({dataset:{securityClean}}))});
 for(const code of Object.keys(choices)){
  l.setLanguage(code);
  const state={fs:{},tasks:[],events:[],desktops:[],actionHistory:[{id:"fixture-history"}],security:{journal:[legacy]}};
  const toasts=[],confirms=[],calls=[];
  let approved=false,size=4096,clock=1700000000000;
  const runtime=secUI.createSecurityRuntimeController({
   getState:()=>state,readPrimaryStateRecord:async()=>({state}),getAllIndexedDbRecords:async()=>[],
   localStorageRef:{getItem:()=>null},navigatorRef:{storage:{estimate:async()=>({usage:950,quota:1000})}},
   storageRuntime:{warningShownAt:0},now:()=>++clock,storedStateSizeBytes:()=>size,
   saveState:async()=>{calls.push("save");},confirmUser:async message=>{confirms.push(message);return approved;},
   exportBackup:async()=>{calls.push("backup");return null;},
   clearLegacyLocalStorageDataCore:()=>{calls.push("legacy");size=2048;return 2;},
   clearOldIndexedDbDataCore:async()=>{calls.push("db");return 3;},
   clearOldPwaCachesCore:async()=>{calls.push("cache");return 4;},
   toast:(title,detail)=>toasts.push({title,detail}),documentRef:{},bytesToHuman:n=>String(n)
  });
  const expectToast=(key,detailKey)=>{assert.equal(toasts.at(-1).title,l.t(key),code+"/"+key);if(detailKey)assert.equal(toasts.at(-1).detail,l.t(detailKey));};
  await runtime.checkStoragePressure();
  expectToast("security.operation.storage_almost_full","security.operation.storage_almost_full_detail");
  await runtime.cleanOldOsBrowserData(root());expectToast("security.cleanup.none","security.cleanup.none_detail");
  assert.equal(await runtime.cleanOldOsBrowserData(root("legacy","cache")),false);
  const categories=new Intl.ListFormat(code,{style:"long",type:"conjunction"}).format([l.t("security.maintenance.legacy"),l.t("security.maintenance.cache")]);
  assert.equal(confirms.at(-1),l.t("security.cleanup.confirm",{categories,history:l.formatNumber(1),points:l.formatNumber(0),files:l.formatNumber(0)}));
  assert.deepEqual(calls,[]);
  approved=true;
  await runtime.cleanOldOsBrowserData(root("history"));expectToast("security.cleanup.cancelled","security.cleanup.cancelled_detail");
  assert.deepEqual(calls,["backup"]);assert.equal(state.actionHistory.length,1);
  assert.equal(await runtime.cleanOldOsBrowserData(root("legacy","cache")),true);expectToast("security.cleanup.done");
  assert.deepEqual(calls,["backup","legacy","cache","db","save"]);
  assert.equal(state.actionHistory.length,1);
  const cleaned=runtime.securityMeta().journal.find(e=>e.type==="cleanup"&&e.messageVersion===1);
  assert.deepEqual(JSON.parse(JSON.stringify(cleaned.messageParams)),{keys:2,caches:4,databases:3,freedBytes:2048});
  const result=await runtime.runSecurityIntegrityCheck({persist:true});
  const checked=runtime.securityMeta().journal.find(e=>e.type==="integrity");
  assert.equal(checked.messageVersion,1);
  assert.deepEqual(JSON.parse(JSON.stringify(checked.messageParams)),{bad:result.bad,warn:result.warn});
  protection.recordSecurityEvent(runtime.securityMeta(),{type:"integrity-fix",tone:"ok",title:"legacy fix",detail:"legacy detail",messageVersion:1,messageParams:{total:1234,name:securitySentinel}},()=>++clock);
  const journal=sec.normalizeSecurityMeta(JSON.parse(JSON.stringify(runtime.securityMeta()))).journal;
  const before=JSON.stringify(journal);
  const snapshot={meta:{journal},risk:sec.securityRiskFromPercent(0),restoreCount:0,externalSave:{}};
  snapshot.status=sec.securityStatusLabel(snapshot);snapshot.protection=sec.securityProtectionReadiness(snapshot);
  const node={dataset:{}};
  secUI.renderSecuritySnapshot({querySelector:s=>s==="[data-security-journal]"?node:undefined},snapshot);
  const html=node.innerHTML;
  assert.ok(html.includes(esc(l.t("security.journal.cleanup_done"))),code+"/journal cleanup");
  assert.ok(html.includes(esc(l.t("security.journal.integrity_fix_detail",{total:l.formatNumber(1234),name:securitySentinel}))),code+"/journal fix");
  assert.ok(html.includes(esc(securitySentinel))&&!html.includes("<literal>"));
  assert.equal(JSON.stringify(journal),before);
  assert.equal(journal.find(e=>e.id==="old").title,securitySentinel);
 }
 l.setLanguage("ru");
 console.log("security runtime localization: 13 locales; storage warning, cleanup empty/cancel/backup refusal/synthetic success, versioned journal, legacy and invalid metadata: ok");
}
async function resetLocalization(){
 const protection=sandbox.window.ZETER_SECURITY_PROTECTION_UTILS;
 const clone=value=>JSON.parse(JSON.stringify(value));
 for(const code of Object.keys(choices)){
  l.setLanguage(code);
  const invalidToasts=[];
  const forbidden=()=>{throw Error("invalid scope reached operation");};
  const invalidRuntime=secUI.createSecurityRuntimeController({
   getState:forbidden,confirmUser:forbidden,promptUser:forbidden,exportBackup:forbidden,
   saveState:forbidden,clearNativeState:forbidden,schedule:forbidden,documentRef:{},
   toast:(title,detail)=>invalidToasts.push({title,detail})
  });
  assert.equal(await invalidRuntime.resetZeTerOsFromUi({querySelector:()=>({value:"invalid-scope"})}),false);
  assert.deepEqual(invalidToasts,[{title:l.t("security.reset.failed"),detail:l.t("security.reset.invalid_scope")}]);
  for(const scope of ["settings","workspace","full"]){
   for(const scenario of ["initial-cancel","backup-fail","point-fail","final-cancel","success","external-error"]){
    const original={settings:{theme:"old"},desktops:[{data:{settings:{theme:"old-desk"},name:securitySentinel}}],fs:{sentinel:{name:securitySentinel}},security:{journal:[]}};
    let state=clone(original),points=[],confirmations=[],prompts=[],toasts=[],calls=[],clock=1700000000000;
    const runtime=secUI.createSecurityRuntimeController({
     getState:()=>state,cloneForBackup:clone,defaultState:()=>({settings:{theme:"new"},desktops:[],fs:{}}),
     shouldUseNativeStorage:()=>true,localStorageRef:{removeItem:key=>calls.push("remove:"+key)},
     storageKey:"fixture-primary",smallSettingsKey:"fixture-settings",indexedDbAvailable:()=>false,
     saveState:async()=>{calls.push("save");},
     exportBackup:async()=>{calls.push("backup");if(scenario==="external-error")throw Error(securitySentinel);return scenario!=="backup-fail";},
     loadNativeRestorePoints:async()=>({points:[...points]}),
     saveNativeRestorePoint:async point=>{calls.push("point");if(scenario==="point-fail")throw Error("fixture point failure");points.push(clone(point));},
     deleteNativeRestorePoint:async()=>{throw Error("unexpected prune");},
     confirmUser:async message=>{confirmations.push(message);return scenario!=="initial-cancel"&&(confirmations.length===1||scenario!=="final-cancel");},
     promptUser:async(message,value,options)=>{prompts.push({message,value,options});return scenario==="final-cancel"?"RESET":"СБРОС";},
     replaceStateFromRestore:value=>{calls.push("replace");state=clone(value);},
     clearNativeState:async()=>{calls.push("clear-native");},
     clearExternalRuntimeState:()=>{calls.push("clear-external");},
     schedule:()=>{calls.push("schedule");},reload:()=>{throw Error("real reload forbidden");},
     toast:(title,detail)=>toasts.push({title,detail}),consoleRef:{error:()=>{}},
     documentRef:{},now:()=>++clock,uid:()=>"fixture-point"
    });
    const result=await runtime.resetZeTerOsFromUi({querySelector:()=>({value:scope})});
    const label=l.t("security.reset.scope_"+scope);
    assert.equal(confirmations[0],l.t("security.reset.confirm_prepare",{scope:label}),code+"/"+scope+"/"+scenario);
    assert.equal(result,scenario==="success");
    if(scenario==="initial-cancel"){
     assert.deepEqual(calls,[]);assert.deepEqual(state,original);
    }else if(scenario==="backup-fail"||scenario==="external-error"){
     assert.deepEqual(calls,["backup"]);assert.deepEqual(state,original);
     assert.deepEqual(toasts.at(-1),{title:l.t("security.reset.failed"),detail:scenario==="backup-fail"?l.t("security.reset.backup_missing"):securitySentinel});
    }else if(scenario==="point-fail"){
     assert.deepEqual(calls,["backup","save","point"]);assert.deepEqual(state,original);
     assert.deepEqual(toasts.at(-1),{title:l.t("security.reset.failed"),detail:l.t("security.reset.point_failed")});
    }else{
     assert.equal(points.length,1);assert.deepEqual(points[0].state.fs,original.fs);
     assert.equal(points[0].reason,"pre-reset");assert.equal(calls[0],"backup");
     assert.ok(calls.includes("point"));
     if(scope==="full"){
      assert.equal(prompts[0].message,l.t("security.reset.confirm_full"));assert.ok(prompts[0].message.includes("СБРОС"));
      assert.equal(prompts[0].options.title,l.t("security.reset.token_title"));assert.equal(prompts[0].options.action,l.t("security.reset.token_action"));assert.equal(prompts[0].options.danger,true);
     }else assert.equal(confirmations[1],l.t("security.reset.confirm_execute",{scope:label}));
     if(scenario==="final-cancel"){
      assert.deepEqual(state.fs,original.fs);assert.deepEqual(state.settings,original.settings);
      assert.ok(!calls.some(c=>["replace","clear-native","clear-external","schedule"].includes(c)));
      if(scope==="full")assert.deepEqual(toasts.at(-1),{title:l.t("security.reset.cancelled"),detail:l.t("security.reset.cancelled_detail")});
     }else{
      assert.deepEqual(toasts.at(-1),{title:l.t("security.reset.done"),detail:l.t("security.reset.done_detail")});
      assert.equal(calls.at(-1),"schedule");
      if(scope==="settings"){
       assert.deepEqual(state.settings,{theme:"new"});assert.deepEqual(state.desktops[0].data.settings,{theme:"new"});assert.deepEqual(state.fs,original.fs);
      }else if(scope==="workspace"){
       assert.deepEqual(state.settings,original.settings);assert.deepEqual(state.fs,{});assert.ok(calls.includes("replace"));
      }else assert.deepEqual(calls.slice(-5),["clear-external","remove:fixture-primary","remove:fixture-settings","clear-native","schedule"]);
      const journal=runtime.securityMeta().journal;
      const event=journal.find(e=>e.type==="reset");
      assert.equal(event.messageVersion,1);assert.equal(event.messageParams.scope,scope);
      const old={...event,id:"legacy-reset",messageVersion:undefined,title:securitySentinel,detail:securitySentinel};
      const invalid={...event,id:"invalid-reset",messageParams:{scope:"bogus"},title:securitySentinel,detail:securitySentinel};
      const normalized=protection.normalizeJournal([event,old,invalid]);
      assert.equal(normalized.find(e=>e.id==="invalid-reset").messageVersion,undefined);
      const snapshot={meta:{journal:normalized},risk:sec.securityRiskFromPercent(0),restoreCount:0,externalSave:{}};
      snapshot.status=sec.securityStatusLabel(snapshot);snapshot.protection=sec.securityProtectionReadiness(snapshot);
      const node={dataset:{}},before=JSON.stringify(normalized);
      secUI.renderSecuritySnapshot({querySelector:s=>s==="[data-security-journal]"?node:undefined},snapshot);
      assert.ok(node.innerHTML.includes(esc(l.t("security.journal.reset_prepared"))));
      assert.ok(node.innerHTML.includes(esc(label)));assert.ok(node.innerHTML.includes(esc(securitySentinel)));
      assert.equal(JSON.stringify(normalized),before);
     }
    }
   }
  }
 }
 l.setLanguage("ru");
 console.log("reset localization: 13 locales x 3 scopes x 6 scenarios = 234 synthetic controller cases plus 13 invalid-scope cases; safeguards, token, rollback-free cancellation, errors and versioned journal: ok");
}
async function restorePointLocalization(){
 const protection=sandbox.window.ZETER_SECURITY_PROTECTION_UTILS;
 const clone=value=>JSON.parse(JSON.stringify(value));
 const stamp=1700000000000;
 const legacyName="Перед восстановлением";
 const oldState={settings:{marker:"original"},desktops:[],fs:{fixture:{name:securitySentinel}},security:clone(sec.normalizeSecurityMeta({journal:[]}))};
 const incoming={settings:{marker:"incoming"},desktops:[],fs:{incoming:{name:securitySentinel}},security:{journal:[]}};
 let cases=0;
 function fixture(scenario, browser=false){
  let state=clone(oldState),points=[{id:"existing",name:securitySentinel,createdAt:stamp-10000,state:clone(incoming),sizeBytes:1234567}],seq=0,saves=0,replaces=0;
  const calls=[],toasts=[],prompts=[],confirms=[],status={};
  if(scenario==="empty")points=[];
  if(scenario==="no-payload")delete points[0].state;
  if(scenario==="legacy-name")points[0].name=legacyName;
  if(scenario==="generated-name")Object.assign(points[0],{name:legacyName,nameVersion:1,nameKind:"restore"});
  if(scenario==="invalid-name")Object.assign(points[0],{name:legacyName,nameVersion:1,nameKind:"reset",nameScope:"unknown"});
  const stored=point=>{
   calls.push("point");
   if(scenario==="write-error")throw Error(securitySentinel);
   if(scenario==="missing-readback")return {stateVerified:true};
   const copy=clone(point);
   if(scenario==="wrong-readback"||scenario==="canonical-readback")copy.state.settings.marker="canonical";
   points.push(copy);
   return {stateVerified:scenario==="canonical-readback"};
  };
  const remove=id=>{calls.push("delete");if(scenario==="delete-error")throw Error(securitySentinel);points=points.filter(p=>p.id!==id);};
  const db={
   transaction:()=>{
    const tx={pending:[],request:null,objectStore:()=>({
     put:p=>tx.pending.push(()=>stored(p)),
     delete:id=>tx.pending.push(()=>remove(id)),
     getAll:()=>{tx.request={result:clone(points)};return tx.request;}
    })};
    return tx;
   },
   close:()=>{}
  };
  const api=secUI.createSecurityRuntimeController({
   getState:()=>state,cloneForBackup:clone,shouldUseNativeStorage:()=>!browser,
   loadNativeRestorePoints:async()=>({points:clone(points)}),
   saveNativeRestorePoint:async p=>stored(p),deleteNativeRestorePoint:async id=>remove(id),
   openIndexedDb:async()=>db,getAllIndexedDbRecords:async()=>clone(points),
   transactionDone:async tx=>{tx.request?.onsuccess?.();for(const op of tx.pending)op();},
   uid:()=> "fixture-new-"+(++seq),now:()=>stamp+seq,restoreLimit:8,byteSize:()=>1234567,
   syncLiveEditorsBeforeExport:()=>calls.push("sync"),
   saveState:async()=>{calls.push("save");saves++;if(scenario==="primary-error"&&saves===1||["rollback","rollback-fail"].includes(scenario)&&saves===3)throw Error(securitySentinel);return {saved:true};},
   confirmUser:async(message,options)=>{confirms.push({message,options});return scenario!=="cancel";},
   promptUser:async(message,value)=>{prompts.push({message,value});return scenario==="cancel"?null:securitySentinel;},
   preflightNativeRestorePoint:async()=>scenario==="preflight"?{ready:false,missingManagedFiles:[securitySentinel]}:{ready:true},
   openImport:()=>calls.push("import"),
   replaceStateFromRestore:value=>{
    calls.push("replace");replaces++;
    if(scenario==="rollback-fail"&&replaces===2)throw Error("fixture rollback failed");
    if(scenario==="replace-partial"&&replaces===1){state={};throw Error(securitySentinel);}
    state=clone(value);
   },
   validateImportedState:value=>{if(scenario==="invalid-state")throw Error(securitySentinel);return value;},
   buildBackupForState:async target=>{calls.push("zip");assert.deepEqual(target,incoming);return {size:1234567};},
   verifyBackup:async()=>{calls.push("verify");return {ok:scenario!=="bad-zip",verified:scenario!=="bad-zip"};},
   downloadBlob:async(name,blob)=>{calls.push("download");assert.match(name,/^ZeTer_OS_restore_point_\d{4}-\d{2}-\d{2}_existing\.zip$/);assert.equal(blob.size,1234567);return {cancelled:scenario==="export-cancel"};},
   toast:(title,detail)=>{toasts.push({title,detail});},
   schedule:()=>calls.push("schedule"),reload:()=>{throw Error("real reload forbidden");},
   consoleRef:{error:()=>{}},documentRef:{}
  });
  return {api,calls,toasts,prompts,confirms,status,root:{querySelector:s=>s==="[data-restore-status]"?status:undefined},state:()=>state,points:()=>points};
 }
 function renderJournal(entries){
  const snapshot={meta:{journal:entries},risk:sec.securityRiskFromPercent(0),restoreCount:0,externalSave:{}};
  snapshot.status=sec.securityStatusLabel(snapshot);snapshot.protection=sec.securityProtectionReadiness(snapshot);
  const node={dataset:{}};
  secUI.renderSecuritySnapshot({querySelector:s=>s==="[data-security-journal]"?node:undefined},snapshot);
  return node.innerHTML;
 }
 for(const code of Object.keys(choices)){
  l.setLanguage(code);
  const date=t=>new Date(t).toLocaleString(code,{calendar:"gregory"});
  for(const external of [false,true]){
   cases++;
   const snapshot=await sec.collectSecuritySnapshotModel({readRestorePoints:async()=>{throw external?Error(securitySentinel):Error();}});
   const banner={};secUI.renderSecuritySnapshot({querySelector:s=>s==="[data-security-banner]"?banner:undefined},snapshot);
   assert.ok(banner.innerHTML.includes(esc(l.t("security.restore.heading"))));
   assert.ok(banner.innerHTML.includes(esc(external?securitySentinel:l.t("security.restore.list_read_failed"))));
  }
  for(const browser of [false,true]){
   for(const scenario of ["success","cancel","write-error","missing-readback","wrong-readback","primary-error"]){
    cases++;
    const f=fixture(scenario,browser);
    const point=await f.api.createRestorePoint(f.root);
    assert.deepEqual(f.prompts,[{message:l.t("security.restore.name_prompt"),value:l.t("security.restore.manual_name",{date:date(stamp)})}]);
    if(scenario==="success"){
     assert.equal(point.name,securitySentinel);
     assert.equal(point.nameVersion,undefined);
     assert.deepEqual(f.points().find(p=>p.id===point.id).state,point.state);
     assert.equal(f.status.textContent,l.t("security.restore.created_status",{date:date(point.createdAt),limit:l.formatNumber(8)}));
     assert.deepEqual(f.toasts.at(-1),{title:l.t("security.restore.created"),detail:l.t(browser?"security.restore.stored_browser":"security.restore.stored_native",{name:securitySentinel})});
     const event=f.state().security.journal.find(e=>e.type==="restore-point");
     assert.equal(event.messageVersion,1);assert.equal(event.messageParams.name,securitySentinel);
     const old={...clone(event),id:"legacy",messageVersion:undefined,title:"LEGACY <TITLE>",detail:securitySentinel};
     const invalid={...clone(event),id:"bad",messageParams:{name:securitySentinel,sizeBytes:-1},title:"INVALID <TITLE>",detail:securitySentinel};
     const entries=protection.normalizeJournal([event,old,invalid]);const before=JSON.stringify(entries),html=renderJournal(entries);
     assert.ok(html.includes(esc(l.t("security.restore.created"))));assert.ok(html.includes(esc(securitySentinel)));assert.ok(html.includes("LEGACY &lt;TITLE&gt;"));assert.ok(html.includes("INVALID &lt;TITLE&gt;"));
     assert.ok(html.includes(esc(new Intl.NumberFormat(code,{style:"unit",unit:"megabyte",unitDisplay:"short",minimumFractionDigits:1,maximumFractionDigits:1}).format(1234567/1048576))));
     assert.equal(JSON.stringify(entries),before);assert.equal(f.points().length,2);
    }else{
     assert.equal(point,null);
     assert.equal(f.state().security.journal.length,0);
     if(scenario==="cancel"){assert.deepEqual(f.calls,[]);assert.deepEqual(f.toasts,[]);}
     else{
      assert.deepEqual(f.toasts.at(-1),{title:l.t("security.restore.create_failed"),detail:["wrong-readback","missing-readback"].includes(scenario)?l.t("security.restore.readback_failed"):securitySentinel});
      assert.equal(f.calls.includes("schedule"),false);
     }
    }
   }
   for(const scenario of ["success","cancel","delete-error"]){
    cases++;
    const f=fixture(scenario,browser);
    if(scenario==="delete-error")await assert.rejects(f.api.deleteRestorePointById("existing"),e=>e.message===securitySentinel);
    else assert.equal(await f.api.deleteRestorePointById("existing"),scenario==="success");
    assert.equal(f.confirms[0].message,l.t("security.restore.delete_confirm",{name:securitySentinel}));
    assert.equal(f.confirms[0].options.danger,true);
    assert.equal(f.confirms[0].options.action,l.t("legacy.delete"));
    assert.equal(f.points().length,scenario==="success"?0:1);
    assert.deepEqual(f.state().fs,oldState.fs);
    if(scenario==="success"){
     const event=f.state().security.journal.find(e=>e.type==="restore-delete");
     assert.equal(event.messageVersion,1);assert.ok(renderJournal([event]).includes(esc(l.t("security.restore.deleted"))));
     assert.equal(f.toasts.at(-1).detail,securitySentinel);
    }else assert.equal(f.state().security.journal.length,0);
   }
  }
  for(const scenario of ["success","cancel","write-error","missing-readback","wrong-readback","primary-error","rollback","rollback-fail","replace-partial","no-payload","preflight","invalid-state","legacy-name","generated-name","invalid-name"]){
   cases++;
   const f=fixture(scenario);
   const result=await f.api.restorePointById("existing");
   const success=["success","legacy-name","generated-name","invalid-name"].includes(scenario);
   if(success){
    assert.equal(result,true);assert.equal(f.state().settings.marker,"incoming");assert.equal(f.calls.at(-1),"schedule");
    const display=scenario==="generated-name"?l.t("security.restore.before_restore"):["legacy-name","invalid-name"].includes(scenario)?legacyName:securitySentinel;
    assert.equal(f.confirms[0].message,l.t("security.restore.apply_confirm",{name:display,date:date(stamp-10000)}));
    assert.deepEqual(f.toasts.at(-1),{title:l.t("security.restore.applied"),detail:l.t("security.restore.applied_detail",{name:display})});
    const event=f.state().security.journal.find(e=>e.type==="restore");assert.equal(event.messageVersion,1);
    assert.ok(renderJournal([event]).includes(esc(display)));assert.ok(renderJournal([event]).includes(esc(date(stamp-10000))));
    const safety=f.points().find(p=>p.id.startsWith("fixture-new"));assert.equal(safety.name,legacyName);assert.equal(safety.nameKind,"restore");assert.deepEqual(safety.state.fs,oldState.fs);
   }else{
    assert.ok(!result);assert.ok(!f.calls.includes("schedule"));
    if(scenario==="rollback-fail"){assert.equal(f.state().settings.marker,"incoming");assert.ok(f.toasts.at(-1).detail.includes(l.t("security.restore.rollback_failed")));}
    else assert.equal(f.state().settings.marker,"original");
    if(["write-error","missing-readback","wrong-readback","primary-error"].includes(scenario)){
     assert.deepEqual(f.toasts.at(-1),{title:l.t("security.restore.apply_failed"),detail:l.t("security.restore.safety_failed")});assert.ok(!f.calls.includes("replace"));
    }
    if(["rollback","replace-partial"].includes(scenario)){
     assert.equal(f.calls.filter(c=>c==="replace").length,2);
     assert.deepEqual(f.toasts.at(-1),{title:l.t("security.restore.apply_failed"),detail:securitySentinel+" "+l.t("security.restore.rollback_done")});
    }
    if(scenario==="no-payload")assert.deepEqual(f.toasts.at(-1),{title:l.t("security.restore.unavailable"),detail:l.t("security.restore.missing")});
    if(scenario==="preflight"){assert.ok(f.calls.includes("import"));assert.ok(f.toasts.at(-1).detail.includes(securitySentinel));assert.ok(!f.calls.includes("point"));}
    if(scenario==="cancel"||scenario==="invalid-state")assert.ok(!f.calls.includes("point"));
   }
  }
  for(const scenario of ["success","export-cancel","bad-zip","no-payload"]){
   cases++;
   const f=fixture(scenario);
   if(scenario==="bad-zip")await assert.rejects(f.api.exportRestorePoint("existing"),e=>e.message===l.t("security.restore.zip_failed"));
   else assert.equal(Boolean(await f.api.exportRestorePoint("existing")),scenario==="success");
   assert.deepEqual(f.state().fs,oldState.fs);
   if(scenario==="success"){
    const event=f.state().security.journal.find(e=>e.type==="restore-export");
    assert.equal(event.messageVersion,1);assert.ok(renderJournal([event]).includes(esc(l.t("security.restore.exported"))));
    assert.equal(f.toasts.at(-1).title,l.t("security.restore.exported"));
   }else assert.equal(f.state().security.journal.length,0);
   if(scenario==="bad-zip"||scenario==="no-payload")assert.ok(!f.calls.includes("download"));
  }
  {
   cases++;
   const f=fixture("empty");
   await f.api.restoreLatestPoint();
   assert.deepEqual(f.toasts.at(-1),{title:l.t("security.restore.none"),detail:l.t("security.restore.create_first")});
  }
  for(const scenario of ["canonical-readback","wrong-readback","missing-readback"]){
   cases++;
   const f=fixture(scenario);
   if(scenario==="canonical-readback"){
    const point=await f.api.createRecoverySafetyPoint(clone(oldState));
    assert.equal(point.nameKind,"selective");assert.equal(point.nameVersion,1);assert.equal(point.state.settings.marker,"original");
   }else await assert.rejects(f.api.createRecoverySafetyPoint(clone(oldState)),e=>e.message===l.t("security.restore.readback_failed"));
   assert.deepEqual(clone(f.state()),oldState);
  }
  {
   cases++;
   const f=fixture("success");
   const point=await f.api.createRestorePoint(null,{name:"Перед импортом",reason:"pre-import",nameKind:"import",silent:true});
   const event=f.state().security.journal[0],before=JSON.stringify(event);
   assert.equal(point.name,"Перед импортом");assert.equal(point.nameVersion,1);
   assert.ok(renderJournal([event]).includes(esc(l.t("security.restore.before_import"))));
   l.setLanguage(code==="en"?"de":"en");
   assert.ok(renderJournal([event]).includes(esc(l.t("security.restore.before_import"))));
   assert.equal(JSON.stringify(event),before);assert.equal(point.name,"Перед импортом");
   l.setLanguage(code);
  }
 }
 l.setLanguage("ru");
 console.log("restore localization: "+cases+" production controller scenarios, 13 locales; native/browser stubs, readback/rollback, verified export, legacy and generated names, immutable/escaped journal: ok");
}
async function backupLocalization(){
 for(const name of ["export-utils","import-utils"])vm.runInNewContext(fs.readFileSync(path.join(corePath,name+".js"),"utf8"),sandbox);
 const exportAction=sandbox.window.ZETER_EXPORT_UTILS.runDownloadBackupAction;
 const clone=value=>JSON.parse(JSON.stringify(value));
 const original={settings:{marker:"original"},desktops:[],fs:{fixture:{name:securitySentinel}},security:{journal:[]}};
 const renderJournal=entries=>{
  const snapshot={meta:{journal:entries},risk:sec.securityRiskFromPercent(0),restoreCount:0,externalSave:{}};
  snapshot.status=sec.securityStatusLabel(snapshot);snapshot.protection=sec.securityProtectionReadiness(snapshot);
  const node={dataset:{}};secUI.renderSecuritySnapshot({querySelector:s=>s==="[data-security-journal]"?node:undefined},snapshot);return node.innerHTML;
 };
 let cases=0;
 for(const code of Object.keys(choices)){
  l.setLanguage(code);
  for(const scenario of ["success","invalid","cancel","external","empty-error"]){
   cases++;
   const calls=[],toasts=[];
   const result=await exportAction({buildZip:async()=>{if(scenario==="external")throw Error(securitySentinel);if(scenario==="empty-error")throw Error();return {size:1234,zeterVerification:{ok:scenario!=="invalid",verified:scenario!=="invalid"}};},fileName:()=>securitySentinel+".zip",download:async()=>{calls.push("download");return {cancelled:scenario==="cancel"};},markBackup:()=>calls.push("mark"),persistBackup:async()=>calls.push("save"),formatBytes:String,notify:(title,detail)=>toasts.push({title,detail})});
   if(scenario==="success"){assert.equal(result.name,securitySentinel+".zip");assert.deepEqual(calls,["download","mark","save"]);assert.equal(toasts[0].title,l.t("security.backup.export_verified"));}
   else {assert.equal(result,null);assert.deepEqual(calls,scenario==="cancel"?["download"]:[]);if(scenario==="cancel")assert.equal(toasts.length,0);else{assert.equal(toasts[0].title,l.t("security.backup.export_failed"));assert.equal(toasts[0].detail,scenario==="external"?securitySentinel:l.t(scenario==="invalid"?"security.backup.export_invalid":"security.backup.build_failed"));}}
  }
  for(const scenario of ["unsupported","cancel-first","cancel-second","mismatch","invalid","download-cancel","success","recovery-ok","recovery-invalid","recovery-external","preview-verified","preview-legacy","import-ok","import-rollback","import-failed"]){
   cases++;
   const state=clone(original),calls=[],toasts=[],prompts=[],confirms=[];
   sandbox.crypto=scenario==="unsupported"?undefined:{subtle:{importKey(){}},getRandomValues(){}};
   const runtime=secUI.createSecurityRuntimeController({
    getState:()=>state,cloneForBackup:clone,documentRef:{},now:()=>1700000000000,
    buildBackupForState:async()=>{calls.push("zip");if(scenario==="recovery-external")throw Error(securitySentinel);return {size:1234};},
    verifyBackup:async()=>({ok:!["invalid","recovery-invalid"].includes(scenario),verified:!["invalid","recovery-invalid"].includes(scenario),state:clone(original),manifest:{files:[{}]}}),
    validateImportedState:()=>calls.push("validate"),backupFileName:()=>securitySentinel+".zip",
    encryptBackup:async()=>{calls.push("encrypt");return {size:2345};},
    downloadBlob:async name=>{assert.equal(name,securitySentinel+".zeterbak");calls.push("download");return {cancelled:scenario==="download-cancel"};},
    saveState:async()=>calls.push("save"),toast:(title,detail)=>toasts.push({title,detail}),
    promptUser:async(message,value,options)=>{prompts.push({message,value,options});if(scenario==="cancel-first"||scenario==="cancel-second"&&prompts.length===2)return null;return scenario==="mismatch"&&prompts.length===2?"fixture-other":"fixture-phrase";},
    confirmUser:async(message,options)=>{confirms.push({message,options});return scenario==="preview-verified";}
   });
   if(scenario.startsWith("recovery-")){
    const result=await runtime.runRecoveryTest();assert.equal(Boolean(result),scenario==="recovery-ok");
    assert.equal(toasts.at(-1).title,l.t(scenario==="recovery-ok"?"security.recovery.test_ok":"security.recovery.test_failed"));
    if(scenario==="recovery-external")assert.equal(toasts.at(-1).detail,securitySentinel);
    if(scenario==="recovery-invalid")assert.equal(toasts.at(-1).detail,l.t("security.recovery.test_invalid"));
    assert.equal(state.security.journal[0].messageVersion,1);
   }else if(scenario.startsWith("preview-")){
    const verified=scenario==="preview-verified";
    const result=await runtime.previewImport(clone(original),{backupMetadata:{verification:{verified},encrypted:verified}});
    assert.equal(result.approved,verified);assert.equal(confirms[0].options.title,l.t("legacy.import"));assert.ok(confirms[0].message.includes(l.t(verified?"security.import.verified":"security.import.legacy")));if(verified)assert.ok(confirms[0].message.includes(l.t("security.import.decrypted")));assert.deepEqual(calls,[]);
   }else if(scenario.startsWith("import-")){
    await runtime.recordImportResult(scenario==="import-ok",{name:securitySentinel,encrypted:true,verified:true,rolledBack:scenario==="import-rollback",detail:securitySentinel});
    const event=state.security.journal[0],before=JSON.stringify(event);assert.equal(event.messageVersion,1);assert.equal(event.detail,securitySentinel);
    const html=renderJournal([event]);assert.ok(html.includes(esc(securitySentinel)));assert.ok(!html.includes("<literal>"));
    l.setLanguage(code==="en"?"de":"en");assert.ok(renderJournal([event]).includes(esc(securitySentinel)));assert.equal(JSON.stringify(event),before);l.setLanguage(code);
   }else{
    if(scenario==="invalid")await assert.rejects(runtime.exportEncryptedBackup(),e=>e.message===l.t("security.encrypt.invalid_zip"));
    else {const result=await runtime.exportEncryptedBackup();assert.equal(Boolean(result),scenario==="success");}
    if(scenario==="unsupported"){assert.equal(toasts[0].title,l.t("security.encrypt.unavailable"));assert.equal(prompts.length,0);}
    else {assert.equal(prompts[0].message,l.t("security.encrypt.prompt"));assert.equal(prompts[0].options.password,true);if(prompts.length===2)assert.equal(prompts[1].message,l.t("security.encrypt.repeat"));}
    if(scenario==="mismatch")assert.equal(toasts[0].title,l.t("security.encrypt.mismatch"));
    if(scenario==="success"){assert.equal(toasts[0].title,l.t("security.encrypt.created"));assert.deepEqual(calls,["zip","encrypt","download","save"]);assert.equal(state.security.journal[0].messageVersion,1);}
    else {assert.equal(calls.includes("save"),false);assert.equal(state.security.journal.length,0);}
   }
   assert.deepEqual(clone(state.fs),original.fs);assert.deepEqual(clone(state.settings),original.settings);
  }
 }
 delete sandbox.crypto;l.setLanguage("ru");
 console.log("backup localization: "+cases+" synthetic production scenarios, 13 locales, ZIP/encryption/recovery/preview/journal, cancellation and unchanged user data: ok");
}
// Exercise the actual manifest verifier, with synthetic bytes and no storage.
async function manifestLocalization(){
 const protection=sandbox.window.ZETER_SECURITY_PROTECTION_UTILS;
 sandbox.TextDecoder=TextDecoder;
 sandbox.TextEncoder=TextEncoder;
 // All synthetic byte arrays are created in the verifier's realm.
 const bytes=text=>vm.runInNewContext("new Uint8Array(new TextEncoder().encode("+JSON.stringify(text)+"))",sandbox);
 const statePath="zeter-os-state.json",manifestPath="zeter-backup-manifest.json",filePath="synthetic/<literal>/{path}/ملف.txt";
 const state=bytes(JSON.stringify({state:{fs:{},settings:{}}}));
 const content=bytes("synthetic fixture");
 const {webcrypto}=require("node:crypto");
 const options={crypto:webcrypto};
 const original=await protection.createBackupManifest([{path:statePath,blob:state},{path:filePath,blob:content}],{},options);
 const make=(mutate,changeEntries)=>{const m=JSON.parse(JSON.stringify(original));mutate?.(m);const e=new Map([[statePath,state],[filePath,content],[manifestPath,bytes(JSON.stringify(m))]]);changeEntries?.(e);return e;};
 const errors=[
  ["missing_state",()=>new Map(),{path:statePath}],
  ["state_too_large",()=>new Map([[statePath,{byteLength:50*1024*1024+1}]])],
  ["invalid_json",()=>new Map([[statePath,bytes("{")]]),{path:statePath}],
  ["no_state",()=>new Map([[statePath,bytes("null")]])],
  ["no_fs",()=>new Map([[statePath,bytes("{}")]])],
  ["no_settings",()=>new Map([[statePath,bytes('{"fs":{}}')]])],
  ["too_large",()=>make(null,e=>e.set(manifestPath,{byteLength:2*1024*1024+1}))],
  ["invalid_json",()=>make(null,e=>e.set(manifestPath,bytes("{"))),{path:manifestPath}],
  ["unsupported",()=>make(m=>m.formatVersion=2)],
  ["invalid_entries",()=>make(m=>m.files.push(m.files[0]))],
  ["invalid_entries",()=>make(m=>m.files[0].bytes=-1)],
  ["missing_file",()=>make(null,e=>e.delete(filePath)),{path:filePath}],
  ["size_mismatch",()=>make(m=>m.files[1].bytes++),{path:filePath}],
  ["checksum_mismatch",()=>make(m=>m.files[1].value="0".repeat(64)),{path:filePath}],
  ["incomplete",()=>make(m=>m.files.pop())],
  ["incomplete",()=>make(m=>m.files.shift())]
 ];
 let cases=0;
 for(const code of Object.keys(choices)){
  l.setLanguage(code);
  for(const [key,fixture,params] of errors){
   await assert.rejects(()=>protection.verifyBackupEntries(fixture(),options),error=>error.message===l.t("security.manifest."+key,params||{}),code+"/"+key);cases++;
  }
  assert.equal((await protection.verifyBackupEntries(make(),options)).verified,true);cases++;
  const legacy=await protection.verifyBackupEntries(new Map([[statePath,state]]),options);
  assert.equal(legacy.legacy,true);assert.equal(legacy.verified,false);cases++;
  const nested=await protection.verifyBackupEntries(new Map([["backup/"+statePath,state]]),options);
  assert.equal(nested.legacy,true);cases++;
 }
 l.setLanguage("ru");
 console.log("manifest localization: "+cases+" synthetic verifier scenarios, 13 locales: ok");
}
// Exercise the real ZIP parser on synthetic in-memory archives.
async function zipErrorLocalization(){
 const assets=sandbox.window.ZETER_ASSET_UTILS;
 sandbox.Blob=Blob;
 sandbox.TextEncoder=TextEncoder;
 sandbox.TextDecoder=TextDecoder;
 const zip=async entries=>(await assets.createZipBlob(entries.map(([path,text])=>({path,blob:new Blob([text])})))).arrayBuffer();
 const good=await zip([["a.txt","abc"]]);
 const duplicate=await zip([["a.txt","abc"],["A.txt","def"]]);
 const compressed=await zip([["a.txt",require("node:zlib").deflateRawSync(Buffer.from("synthetic expansion"))]]);
 const mutate=(source,change)=>{
  const b=source.slice(0),v=new DataView(b),end=b.byteLength-22,central=v.getUint32(end+16,true);
  change(v,end,central);return b;
 };
 const deflated=mutate(compressed,(v,e,c)=>{v.setUint16(8,8,true);v.setUint16(c+10,8,true);v.setUint32(22,1,true);v.setUint32(c+24,1,true);});
 const failures=[
  ["invalid_size",()=>new ArrayBuffer(21)],
  ["missing_end",()=>new ArrayBuffer(22)],
  ["invalid_directory",()=>mutate(good,(v,e)=>v.setUint16(e+4,1,true))],
  ["corrupt_directory",()=>mutate(good,(v,e,c)=>v.setUint32(c,0,true))],
  ["unsupported_entry",()=>mutate(good,(v,e,c)=>v.setUint16(c+8,1,true))],
  ["unsafe_path",()=>mutate(good,(v,e,c)=>v.setUint8(c+46,47))],
  ["duplicate_path",()=>duplicate.slice(0)],
  ["invalid_expansion",()=>mutate(good,(v,e,c)=>v.setUint32(c+42,1,true))],
  ["entry_mismatch",()=>mutate(good,v=>v.setUint16(6,1,true))],
  ["crc_mismatch",()=>mutate(good,v=>v.setUint8(35,0))],
  ["ambiguous",()=>mutate(good,(v,e)=>{v.setUint16(e+8,0,true);v.setUint16(e+10,0,true);})],
  ["decompression_unavailable",()=>deflated.slice(0)]
 ];
 let cases=0;
 for(const code of Object.keys(choices)){
  l.setLanguage(code);
  for(const [key,fixture] of failures){
   await assert.rejects(()=>assets.readStoredZipEntries(fixture()),error=>error.message===l.t("security.zip."+key),code+"/"+key);cases++;
  }
  sandbox.window.DecompressionStream=DecompressionStream;sandbox.DecompressionStream=DecompressionStream;
  try {
   await assert.rejects(()=>assets.readStoredZipEntries(deflated.slice(0)),error=>error.message===l.t("security.zip.expanded_limit"),code+"/expanded_limit");cases++;
  } finally {delete sandbox.window.DecompressionStream;delete sandbox.DecompressionStream;}
  const result=await assets.readStoredZipEntries(good.slice(0));assert.equal(new TextDecoder().decode(result.get("a.txt")),"abc");cases++;
 }
 l.setLanguage("ru");
 console.log("ZIP localization: "+cases+" synthetic parser scenarios, 13 locales: ok");
}
async function importErrorLocalization(){
 const w=sandbox.window,p=w.ZETER_SECURITY_PROTECTION_UTILS,i=w.ZETER_IMPORT_UTILS,c=w.ZETER_OS_CONFIG;
 const clone=v=>JSON.parse(JSON.stringify(v)), label=securitySentinel+" {count}", image="data:image/png;base64,AAAA";
 const {webcrypto}=require("node:crypto");
 Object.assign(sandbox,{Blob,TextEncoder,TextDecoder,atob,btoa});
 const original={settings:{marker:"old"},fs:{fixture:{name:label}},security:{journal:[]}};
 const incoming={settings:{marker:"new"},fs:{fixture:{name:label}}};
 const good=await p.encryptBackupBlob(new Blob(["fixture"]),"fixture-phrase",{crypto:webcrypto,iterations:10000});
 const fakeCrypto={getRandomValues:a=>a,subtle:{importKey:async()=>({}),deriveKey:async()=>({}),decrypt:async()=>new Uint8Array([1]).buffer}};
 const pack=header=>{const bytes=new TextEncoder().encode(header),len=new Uint8Array(4);new DataView(len.buffer).setUint32(0,bytes.length,true);return new Blob(["ZETERBAK1\n",len,bytes,new Uint8Array([1])]);};
 const keyError=(key,e)=>{assert.equal(e.zeterMessage?.key,key);assert.equal(e.message,p.localizedBackupError(e.zeterMessage));return true;};
 const errors=[
 ["file_limit",()=>i.assertImportFileSize({size:2048},1024,label)],
 ["state_limit",()=>i.parseBackupJsonBytes({byteLength:c.BACKUP_IMPORT_MAX_STATE_BYTES+1},label)],
 ["invalid_json",()=>i.parseBackupJsonText("{",label)],
 ["array_limit",()=>i.validateImportArrayLimit([1,2],label,1)],
 ["long_text",()=>i.validateImportString("ab",label,1)],
 ["missing_id",()=>i.validateImportSafeId("",label)],
 ["invalid_id",()=>i.validateImportSafeId("../x",label)],
 ["invalid_enum",()=>i.validateImportEnum("bad",new Set(["ok"]),label)],
 ["image_limit",()=>i.validateImportDataImage("a".repeat(c.BACKUP_IMPORT_MAX_DATA_URL_CHARS+1),label,{totalDataUrlChars:0})],
 ["image_type",()=>i.validateImportDataImage("not image",label,{totalDataUrlChars:0})],
 ["total_image_limit",()=>i.validateImportDataImage(image,label,{totalDataUrlChars:c.BACKUP_IMPORT_MAX_TOTAL_DATA_URL_CHARS})]
 ];
 const cryptoErrors=[
 ["short",()=>p.encryptBackupBlob(new Blob(),"x",{crypto:webcrypto})],
 ["crypto_unavailable",()=>p.encryptBackupBlob(new Blob(),"fixture-phrase",{crypto:{}})],
 ["required",()=>p.decryptBackupBlob(good,"",{crypto:webcrypto})],
 ["decrypt_unavailable",()=>p.decryptBackupBlob(good,"fixture-phrase",{crypto:{}})],
 ["invalid_file",()=>p.decryptBackupBlob(new Blob(["bad"]),"fixture-phrase",{crypto:webcrypto})],
 ["invalid_header",()=>p.decryptBackupBlob(pack("{}"),"fixture-phrase",{crypto:webcrypto})],
 ["invalid_header",()=>p.decryptBackupBlob(pack("{".repeat(25)),"fixture-phrase",{crypto:webcrypto})],
 ["unsupported_version",()=>p.decryptBackupBlob(pack(JSON.stringify({format:"wrong",formatVersion:2})),"fixture-phrase",{crypto:webcrypto})],
 ["decrypt_failed",()=>p.decryptBackupBlob(good,"wrong-phrase",{crypto:webcrypto})],
 ["size_mismatch",()=>p.decryptBackupBlob(good,"fixture-phrase",{crypto:fakeCrypto})]
 ];
 let cases=0;
 for(const code of Object.keys(choices)){
  l.setLanguage(code);
  for(const [key,run] of errors){assert.throws(run,e=>keyError("security.import."+key,e),code+"/"+key);cases++;}
  for(const [key,run] of cryptoErrors){await assert.rejects(run,e=>keyError("security.encrypt."+key,e),code+"/"+key);cases++;}
  assert.equal(await (await p.decryptBackupBlob(good,"fixture-phrase",{crypto:webcrypto})).blob.text(),"fixture");cases++;
  for(const scenario of ["success","preflight-cancel","encrypted-cancel","invalid-json","external","missing-images","safety-fail","write-fail","replace-partial","readback-fail","rollback-fail"]){
   let state=clone(original),saves=0,failed,notices=[],calls=[];
   const file={name:scenario==="encrypted-cancel"?"fixture.zeterbak":label+".json",size:256,text:async()=>scenario==="invalid-json"?"{":JSON.stringify({state:incoming})};
   const target={files:[file],value:"fixture"};
   const result=await i.runOsImportAction({target},{
    requestPassphrase:async()=>null,
    validateImportedState:v=>{if(scenario==="external")throw Error(label);return v;},
    preflightImport:async()=>({approved:scenario!=="preflight-cancel"}),
    hydrateExternalAssets:async()=>({total:1,restored:scenario==="missing-images"?0:1,missing:scenario==="missing-images"?1:0}),
    captureCurrentState:()=>clone(state),createSafetyPoint:async()=>scenario==="safety-fail"?null:{id:"synthetic"},requireSafetyPoint:true,
    replaceState:v=>{calls.push("replace");state=clone(v);if(scenario==="replace-partial"){state={};throw Error(label);}},
    saveState:async()=>{if(++saves===1&&scenario==="write-fail")throw Error(label);if(scenario==="rollback-fail"&&saves===2)throw Error(label);},
    verifyAppliedState:async()=>!["readback-fail","rollback-fail"].includes(scenario),
    rollbackState:v=>{calls.push("rollback");state=clone(v);},
    onImportFailed:async(e,info)=>{failed={e,info};},notify:(title,detail)=>notices.push({title,detail}),scheduleReload:()=>calls.push("reload")
   });
   assert.equal(target.value,"");assert.equal(result.ok,scenario==="success");
   if(scenario==="success"){assert.deepEqual(state,incoming);assert.deepEqual(calls,["replace","reload"]);}
   else {assert.deepEqual(state,original);assert.ok(!calls.includes("reload"));}
   if(["write-fail","replace-partial","readback-fail","rollback-fail"].includes(scenario)){assert.deepEqual(calls,["replace","rollback"]);assert.equal(failed.info.rolledBack,scenario!=="rollback-fail");}
   else if(scenario!=="success")assert.deepEqual(calls,[]);
   if(scenario==="preflight-cancel"||scenario==="encrypted-cancel"){assert.equal(result.cancelled,true);assert.equal(notices.length,0);}
   const expected={"invalid-json":"invalid_json","missing-images":"missing_images","safety-fail":"safety_failed","readback-fail":"readback_failed","rollback-fail":"readback_failed","encrypted-cancel":"encrypted_cancelled"}[scenario];
   if(expected)keyError("security.import."+expected,failed.e);
   if(scenario==="external")assert.equal(notices[0].detail,label);
   cases++;
  }
  const state=clone(original),rt=secUI.createSecurityRuntimeController({getState:()=>state,saveState:async()=>{},now:()=>1700000000000});
  const err=p.backupError("security.manifest.checksum_mismatch","fallback",{path:label});
  await rt.recordImportResult(false,{detail:err.message,errorMessage:err.zeterMessage});
  const entry=state.security.journal[0],before=JSON.stringify(entry);
  assert.equal(entry.messageParams.errorMessage.params.path,label);
  const legacy={...entry,id:"old",messageVersion:undefined,detail:label},invalid={...entry,id:"bad",detail:label,messageParams:{errorMessage:{key:"security.manifest.checksum_mismatch",params:{path:12}}}};
  l.setLanguage(code==="en"?"de":"en");
  const journal=p.normalizeJournal([entry,legacy,invalid]),snapshot={meta:{journal},risk:sec.securityRiskFromPercent(0),restoreCount:0,externalSave:{}};
  snapshot.status=sec.securityStatusLabel(snapshot);snapshot.protection=sec.securityProtectionReadiness(snapshot);
  const node={dataset:{}};secUI.renderSecuritySnapshot({querySelector:s=>s==="[data-security-journal]"?node:undefined},snapshot);
  assert.ok(node.innerHTML.includes(esc(p.localizedBackupError(err.zeterMessage))));assert.ok(node.innerHTML.includes(esc(label)));assert.ok(!node.innerHTML.includes("<literal>"));assert.equal(JSON.stringify(entry),before);cases++;
 }
 l.setLanguage("ru");console.log("Import/crypto/journal localization: "+cases+" synthetic cases, 13 locales: ok");
}
async function calendarCategoryImportLocalization(){
 const w=sandbox.window,p=w.ZETER_SECURITY_PROTECTION_UTILS;
 for(const name of ["shortcut-utils","rich-text-utils","item-customization-utils","state-import-validator"])vm.runInNewContext(fs.readFileSync(path.join(corePath,name+".js"),"utf8"),sandbox);
 const validator=w.ZETER_STATE_IMPORT_VALIDATOR, clone=v=>JSON.parse(JSON.stringify(v)), sentinel=securitySentinel+" {name}";
 const good={id:"calcat_fixture",name:sentinel,color:"#abcdef",description:"user text",icon:"🏠"};
 const invalid=[["categories_invalid",null],["categories_invalid",{}],["categories_invalid",Array.from({length:101},(_,i)=>({...good,id:"calcat_"+i}))],["category_id",[null]],["category_id",[{...good,id:"unsafe/id"}]],["category_id",[{...good,id:12}]],["category_id",[good,good]],["category_name",[{...good,name:" "}]],["category_name",[{...good,name:12}]],["category_name",[{...good,name:"x".repeat(81)}]],["category_color",[{...good,color:"red"}]],["category_color",[{...good,color:12}]],["category_description",[{...good,description:"x".repeat(1001)}]],["category_icon",[{...good,icon:"invalid"}]]];
 const contexts=[
  [{kind:"root"},categories=>validator.validateImportedStateForImport({fs:{},settings:{},calendarCategories:categories})],
  [{kind:"desktopName",name:sentinel},categories=>validator.validateImportedStateForImport({fs:{},settings:{},desktops:[{id:"fixture",name:sentinel,data:{calendarCategories:categories}}]})],
  [{kind:"desktopIndex",index:1},categories=>validator.validateImportedStateForImport({fs:{},settings:{},desktops:[{id:"fixture",data:{calendarCategories:categories}}]})],
  [{kind:"desktopName",name:sentinel},categories=>validator.validateImportedStateForImport({fs:{},settings:{},archivedDesktops:[{id:"archive",fs:{},desktop:{id:"fixture",name:sentinel,data:{calendarCategories:categories}}}]})],
  [sentinel,categories=>validator.validateImportedCalendarCategories(categories,sentinel)]
 ];
 const prefix="security.import.calendar.";
 const expectedLabel=(context,locale)=>typeof context==="string"?context:context.kind==="root"?l.t(prefix+"label"):l.t(prefix+"desktop_name",{name:context.kind==="desktopIndex"?new Intl.NumberFormat(locale).format(context.index):context.name});
 let cases=0;
 for(const code of Object.keys(choices)){
  l.setLanguage(code);
  for(const [context,run] of contexts){
   for(const [suffix,fixture] of invalid){
    const data=clone(fixture),before=JSON.stringify(data);let e;
    assert.throws(()=>run(data),error=>{e=error;return error.zeterMessage?.key===prefix+suffix;},code+"/"+suffix);
    assert.deepEqual(clone(e.zeterMessage.params.calendarLabel),context);
    assert.equal(e.message,l.t(prefix+suffix,{calendarLabel:expectedLabel(context,code)}));
    assert.equal(JSON.stringify(data),before);
    const other=code==="ar"?"en":"ar";l.setLanguage(other);
    assert.equal(p.localizedBackupError(e.zeterMessage),l.t(prefix+suffix,{calendarLabel:expectedLabel(context,other)}));
    l.setLanguage(code);cases++;
   }
   for(const data of [undefined,[],[good],[{...good,description:"x".repeat(1000),name:"x".repeat(80)}]]){const before=JSON.stringify(data);run(data);assert.equal(JSON.stringify(data),before);cases++;}
  }
  const key=prefix+"category_id";
  for(const label of [null,12,[],{kind:"unknown"},{kind:"root",name:"bad"},{kind:"desktopName",name:12},{kind:"desktopName",name:"x".repeat(801)},{kind:"desktopIndex",index:0},{kind:"desktopIndex",index:1.5},{kind:"desktopIndex",index:1,extra:true}]){assert.equal(p.localizedBackupError({key,params:{calendarLabel:label}}),undefined);cases++;}
  const state={security:{journal:[]},fs:{},settings:{}}, rt=secUI.createSecurityRuntimeController({getState:()=>state,saveState:async()=>{},now:()=>1700000000000});
  let err;try{contexts[1][1]([{...good,icon:"bad"}]);}catch(e){err=e;}
  await rt.recordImportResult(false,{detail:err.message,errorMessage:err.zeterMessage});
  const entry=state.security.journal[0],before=JSON.stringify(entry);
  assert.deepEqual(clone(entry.messageParams.errorMessage),clone(err.zeterMessage));
  const next=code==="ar"?"en":"ar";l.setLanguage(next);
  const snapshot={meta:{journal:p.normalizeJournal([entry])},risk:sec.securityRiskFromPercent(0),restoreCount:0,externalSave:{}};
  snapshot.status=sec.securityStatusLabel(snapshot);snapshot.protection=sec.securityProtectionReadiness(snapshot);
  const node={dataset:{}};secUI.renderSecuritySnapshot({querySelector:s=>s==="[data-security-journal]"?node:undefined},snapshot);
  assert.ok(node.innerHTML.includes(esc(p.localizedBackupError(err.zeterMessage))));assert.ok(node.innerHTML.includes(esc(sentinel)));assert.ok(!node.innerHTML.includes("<literal>"));assert.equal(JSON.stringify(entry),before);cases++;
 }
 l.setLanguage("ru");console.log("Calendar category import localization: "+cases+" synthetic cases, 13 locales: ok");
}

async function rootStateImportLocalization(){
 const w=sandbox.window,p=w.ZETER_SECURITY_PROTECTION_UTILS,i=w.ZETER_IMPORT_UTILS;
 const prefix="security.import.state.",clone=v=>structuredClone(v),bytes=w.ZETER_CORE_UTILS.byteSize;
 // Only these two limits are scaled in this isolated VM; actual production predicates are used.
 const tiny={window:{ZETER_OS_CONFIG:{...w.ZETER_OS_CONFIG,BACKUP_IMPORT_MAX_STATE_BYTES:1024,BACKUP_IMPORT_MAX_FS_ITEMS:3}},document:doc,TextEncoder,Blob};
 for(const name of ["ZETER_CORE_UTILS","ZETER_ASSET_UTILS","ZETER_IMPORT_UTILS","ZETER_DATA_NORMALIZERS","ZETER_RICH_TEXT_UTILS","ZETER_ITEM_CUSTOMIZATION_UTILS","ZETER_SECURITY_PROTECTION_UTILS","ZETER_LOCALIZATION"]){assert.ok(w[name],"missing fixture dependency: "+name);tiny.window[name]=w[name];}
 vm.runInNewContext(fs.readFileSync(path.join(corePath,"state-import-validator.js"),"utf8"),tiny);
 const run=tiny.window.ZETER_STATE_IMPORT_VALIDATOR.validateImportedStateForImport;
 const full=w.ZETER_STATE_IMPORT_VALIDATOR.validateImportedStateForImport;
 const good=()=>({fs:{},settings:{}});
 const sized=n=>{const s={fs:{},settings:{padding:""}};s.settings.padding="x".repeat(n-bytes(JSON.stringify(s)));assert.equal(bytes(JSON.stringify(s)),n);return s;};
 const items=n=>({settings:{},fs:Object.fromEntries(Array.from({length:n},(_,j)=>["item_"+j,{id:"item_"+j,name:"<literal> / ملف / 日本語"}]))});
 const failures=[
  ["invalid",()=>undefined,{}],["invalid",()=>null,{}],["invalid",()=>0,{}],["invalid",()=>false,{}],["invalid",()=>"",{}],["invalid",()=>NaN,{}],["invalid",()=>[],{}],
  ["missing_fs",()=>({settings:{}}),{}],["missing_fs",()=>({fs:null,settings:{}}),{}],["missing_fs",()=>({fs:[],settings:{}}),{}],["missing_fs",()=>({fs:"",settings:{}}),{}],
  ["missing_settings",()=>({fs:{}}),{}],["missing_settings",()=>({fs:{},settings:null}),{}],["missing_settings",()=>({fs:{},settings:[]}),{}],["missing_settings",()=>({fs:{},settings:0}),{}],
  ["invalid_system_settings",()=>({...good(),systemSettings:[]}),{}],["invalid_system_settings",()=>({...good(),systemSettings:NaN}),{}],["invalid_system_settings",()=>({...good(),systemSettings:false}),{}],
  ["invalid_desktops",()=>({...good(),desktops:{}}),{}],["invalid_desktops",()=>({...good(),desktops:""}),{}],["invalid_desktops",()=>({...good(),desktops:0}),{}],
  ["size_limit",()=>sized(1025),{bytes:1025}],["fs_limit",()=>items(4),{count:4,max:3}],
  ["missing_fs",()=>({fs:[],settings:[],systemSettings:[]}),{}]
 ];
 const accepted=[good,()=>({...good(),systemSettings:null,desktops:null}),()=>({...good(),systemSettings:{},desktops:[]}),()=>({...good(),systemSettings:undefined,desktops:undefined}),()=>sized(1023),()=>sized(1024),()=>items(2),()=>items(3)];
 const expect=(key,params,code)=>{
  const d=JSON.parse(fs.readFileSync(path.join(__dirname,"../locales",code+".json"),"utf8"));
  const v=Object.fromEntries(Object.entries(params).map(([k,n])=>[k,k==="bytes"?new Intl.NumberFormat(code,{style:"unit",unit:"kilobyte",unitDisplay:"short",minimumFractionDigits:1,maximumFractionDigits:1}).format(n/1024):new Intl.NumberFormat(code).format(n)]));
  return d[key].replace(/\{(\w+)\}/g,(_,name)=>v[name]);
 };
 let cases=0;
 for(const code of Object.keys(choices)){
  l.setLanguage(code);
  for(const [suffix,fixture,params] of failures){
   const data=fixture(),before=clone(data),key=prefix+suffix;let err;
   assert.throws(()=>run(data),e=>{err=e;return e.zeterMessage?.key===key;},code+"/"+suffix);
   assert.deepEqual(JSON.parse(JSON.stringify(err.zeterMessage.params)),params);
   assert.equal(err.message,expect(key,params,code));
   assert.deepEqual(data,before);
   if(!["size_limit","fs_limit"].includes(suffix))assert.throws(()=>full(data),e=>e.zeterMessage?.key===key);
   const other=code==="ar"?"en":"ar";l.setLanguage(other);
   assert.equal(p.localizedBackupError(err.zeterMessage),expect(key,params,other));
   l.setLanguage(code);cases++;
  }
  for(const fixture of accepted){const data=fixture(),before=clone(data);assert.equal(run(data),data);assert.deepEqual(data,before);cases++;}
  // Existing deep errors remain unchanged and unsafe IDs/paths are still rejected.
  for(const fs of [{"../bad":{}},{ok:{id:"other"}},{ok:{id:"ok",externalImage:{path:"../bad"}}}]){
   const data={fs,settings:{}},before=clone(data);assert.throws(()=>run(data));assert.deepEqual(data,before);cases++;
  }
  for(const m of [
   {key:prefix+"invalid",params:{extra:"<literal>"}},
   {key:prefix+"size_limit",params:{bytes:"1025"}},
   {key:prefix+"size_limit",params:{bytes:-1}},
   {key:prefix+"size_limit",params:{bytes:NaN}},
   {key:prefix+"size_limit",params:{bytes:Infinity}},
   {key:prefix+"size_limit",params:{bytes:1.5}},
   {key:prefix+"size_limit",params:Object.create({bytes:1025})},
   {key:prefix+"fs_limit",params:{count:4,max:3,extra:1}},
   {key:prefix+"fs_limit",params:{count:4}},
   {key:prefix+"missing",params:{}}
  ]){assert.equal(p.localizedBackupError(m),undefined);cases++;}
  assert.equal(p.localizedBackupError({key:prefix+"fs_limit",params:{count:12345,max:0}}),expect(prefix+"fs_limit",{count:12345,max:0},code));cases++;
  let live={fs:{fixture:{id:"fixture",name:securitySentinel}},settings:{},security:{journal:[]}};
  const original=clone(live), notices=[],calls=[];
  const rt=secUI.createSecurityRuntimeController({getState:()=>live,saveState:async()=>{},now:()=>1700000000000});
  const options={validateImportedState:full,preflightImport:async()=>{calls.push("preview");return {approved:true};},captureCurrentState:()=>{calls.push("capture");return clone(live);},createSafetyPoint:async()=>{calls.push("safety");return {id:"synthetic"};},requireSafetyPoint:true,replaceState:v=>{calls.push("replace");live=clone(v);},saveState:async()=>calls.push("save"),scheduleReload:()=>calls.push("reload"),notify:(title,detail)=>notices.push({title,detail}),onImportFailed:(e,info)=>rt.recordImportResult(false,{rolledBack:info.rolledBack,detail:e.message,errorMessage:e.zeterMessage})};
  const bad={files:[{name:"fixture.json",size:30,text:async()=>JSON.stringify({fs:[],settings:{}})}],value:"fixture"};
  const result=await i.runOsImportAction({target:bad},options);
  assert.equal(result.ok,false);assert.equal(bad.value,"");assert.deepEqual(calls,[]);
  assert.equal(notices[0].detail,l.t(prefix+"missing_fs"));
  assert.deepEqual(live.fs,original.fs);assert.deepEqual(live.settings,original.settings);
  const entry=live.security.journal[0],entryBefore=JSON.stringify(entry);
  assert.equal(entry.messageParams.errorMessage.key,prefix+"missing_fs");
  const next=code==="ar"?"en":"ar",literal=entry.detail+" <literal>";
  const legacy={...entry,id:"old",messageVersion:undefined,detail:literal};
  const forged={...entry,id:"bad",detail:literal,messageParams:{outcome:"failed",errorMessage:{key:prefix+"missing_fs",params:{extra:true}}}};
  l.setLanguage(next);
  const snapshot={meta:{journal:p.normalizeJournal([entry,legacy,forged])},risk:sec.securityRiskFromPercent(0),restoreCount:0,externalSave:{}};
  snapshot.status=sec.securityStatusLabel(snapshot);snapshot.protection=sec.securityProtectionReadiness(snapshot);
  const node={dataset:{}};secUI.renderSecuritySnapshot({querySelector:s=>s==="[data-security-journal]"?node:undefined},snapshot);
  assert.ok(node.innerHTML.includes(esc(l.t(prefix+"missing_fs"))));assert.ok(node.innerHTML.includes(esc(literal)));assert.ok(!node.innerHTML.includes("<literal>"));assert.equal(JSON.stringify(entry),entryBefore);
  const retry={files:[{name:"fixture.json",size:30,text:async()=>JSON.stringify(good())}],value:"fixture"};
  const retryResult=await i.runOsImportAction({target:retry},options);
  assert.equal(retryResult.ok,true);assert.deepEqual(calls,["preview","capture","safety","replace","save","reload"]);assert.equal(retry.value,"");assert.deepEqual(live,good());cases++;
 }
 l.setLanguage("ru");console.log("Root state import localization: "+cases+" synthetic cases, 13 locales: ok");
}

async function fsImportLocalization(){
 const w=sandbox.window,p=w.ZETER_SECURITY_PROTECTION_UTILS,i=w.ZETER_IMPORT_UTILS;
 const P="security.import.",F=P+"fs.",clone=structuredClone;
 const name="Настройки / <literal> / ملف / 日本語 / {name} / {index} / $&";
 const cfg={...w.ZETER_OS_CONFIG,BACKUP_IMPORT_MAX_TEXT_CHARS:64,BACKUP_IMPORT_MAX_DATA_URL_CHARS:128,BACKUP_IMPORT_MAX_TOTAL_DATA_URL_CHARS:250};
 // Fake DOM only for exercising rich image index/limits; browser fixture must cover real sanitization.
 const fakeDoc={documentElement:{},createElement:()=>({innerHTML:"",children:[],querySelectorAll(selector){
  assert.equal(selector,"img");
  return [...this.innerHTML.matchAll(/<img src="([^"]*)">/g)].map(m=>({getAttribute:k=>k==="src"?m[1]:null}));
 }})};
 const small={window:{ZETER_OS_CONFIG:cfg},document:fakeDoc,TextEncoder,TextDecoder,Blob,atob,btoa};
 for(const name of ["ZETER_CORE_UTILS","ZETER_ASSET_UTILS","ZETER_DATA_NORMALIZERS","ZETER_ITEM_CUSTOMIZATION_UTILS","ZETER_SECURITY_PROTECTION_UTILS","ZETER_LOCALIZATION","ZETER_SHORTCUT_UTILS"]){assert.ok(w[name],"missing FS fixture dependency: "+name);small.window[name]=w[name];}
 for(const n of ["rich-text-utils","import-utils","state-import-validator"]) vm.runInNewContext(fs.readFileSync(path.join(corePath,n+".js"),"utf8"),small);
 const run=small.window.ZETER_STATE_IMPORT_VALIDATOR.validateImportedStateForImport, full=w.ZETER_STATE_IMPORT_VALIDATOR.validateImportedStateForImport;
 const item=(field,n=name)=>field?{kind:"fsItem",name:n,field}:{kind:"fsItem",name:n};
 const rich=(index)=>({...item("rich_image"),index});
 const keyLabel=name=>({kind:"fsKey",name});
 const base=fs=>({fs,settings:{}});
 const withItem=patch=>base({ok:{id:"ok",name,...patch}});
 const image=n=>"data:image/png;base64,"+"A".repeat(n-"data:image/png;base64,".length);
 const broken=[
  [P+"invalid_id",()=>base({"../<literal>":null}),keyLabel("../<literal>")],
  [P+"missing_id",()=>base({"":null}),keyLabel("")],
  [F+"invalid_record",()=>base({ok:null}),"ok"],
  [F+"invalid_record",()=>base({ok:[]}),"ok"],
  [F+"invalid_record",()=>base({ok:1}),"ok"],
  [P+"long_text",()=>withItem({id:"x".repeat(221)}),item("id")],
  [P+"invalid_id",()=>withItem({id:"../bad"}),item("id")],
  [F+"id_mismatch",()=>withItem({id:"other"}),item()],
  [F+"id_mismatch",()=>withItem({id:42}),item()],
  [P+"long_text",()=>withItem({name:"x".repeat(301)}),item("name","x".repeat(301))],
  [P+"long_text",()=>withItem({parent:"x".repeat(221)}),item("parent")],
  [P+"invalid_id",()=>withItem({parent:"../bad"}),item("parent")],
  [P+"invalid_id",()=>withItem({originalParent:"../bad"}),item("original_parent")],
  [P+"long_text",()=>withItem({content:"x".repeat(65)}),item("content")],
  [P+"image_type",()=>withItem({dataURL:"not image"}),item("image")],
  [P+"image_limit",()=>withItem({dataURL:image(129)}),item("image")],
  [F+"rich_limit",()=>withItem({richContent:"x".repeat(193)}),item()],
  [P+"image_limit",()=>withItem({richContent:'<img src="'+image(129)+'">'}),rich(1)],
  [P+"image_limit",()=>withItem({richContent:'<img src="'+image(22)+'"><img src="'+image(129)+'">'}),rich(2)],
  [F+"external_path",()=>withItem({externalImage:{path:"../bad"}}),item()],
  [F+"appearance_invalid",()=>withItem({appearance:[]}),item()],
  [F+"appearance_invalid",()=>withItem({appearance:"x"}),item()],
  [F+"folder_color",()=>withItem({appearance:{color:"red"}}),item()],
  [F+"appearance_image_invalid",()=>withItem({appearance:{icon:[]}}),item()],
  [F+"appearance_image_invalid",()=>withItem({appearance:{background:false}}),item()],
  [P+"image_type",()=>withItem({appearance:{icon:{dataURL:"not image"}}}),item("icon")],
  [P+"image_limit",()=>withItem({appearance:{background:{dataURL:image(129)}}}),item("background")],
  [F+"appearance_path",()=>withItem({appearance:{icon:{assetPath:"../bad"}}}),item()],
  [F+"appearance_path",()=>withItem({appearance:{background:{assetPath:"../bad"}}}),item()],
  [F+"id_mismatch",()=>base({a:{id:"same",name},same:{id:"same"}}),item()],
  [P+"invalid_id",()=>withItem({id:"../bad",appearance:[]}),item("id")],
  [F+"id_mismatch",()=>({...base({}),archivedDesktops:[{id:"arch",fs:{ok:{id:"other",name}},desktop:{id:"desktop"}}]}),item()],
 ];
 const accepted=[
  ()=>base({}),()=>withItem({}),()=>withItem({parent:"",originalParent:"",content:42,dataURL:42}),
  ()=>withItem({name:"x".repeat(300),content:"x".repeat(64),parent:"p".repeat(220)}),
  ()=>withItem({appearance:{color:"#AbC123",icon:{dataURL:image(128)},background:{dataURL:image(122)}}}),
  ()=>withItem({externalImage:{path:"zeter-os-assets/images/fixture.png"}}),
  ()=>withItem({richContent:"x".repeat(192)}),
  ()=>withItem({richContent:'<img src="'+image(128)+'">'}),
 ];
 const dictionaries=Object.fromEntries(Object.keys(choices).map(code=>[code,JSON.parse(fs.readFileSync(path.join(__dirname,"../locales",code+".json"),"utf8"))]));
 const interpolate=(s,v)=>s.replace(/\{(\w+)\}/g,(token,k)=>Object.hasOwn(v,k)?String(v[k]):token);
 function expected(errorKey,label,code){
  const d=dictionaries[code];
  let value=label;
  if(typeof label==="object"){
   const literal=code==="ar"?"\u2068"+label.name+"\u2069":label.name;
   value=interpolate(d[F+"label."+(label.kind==="fsKey"?"key":"item")],{name:literal});
   if(label.field)value=interpolate(d[F+"field."+label.field],{itemLabel:value,index:label.index==null?undefined:new Intl.NumberFormat(code).format(label.index)});
  }
  return interpolate(d[errorKey],{label:value});
 }
 let cases=0;
 for(const code of Object.keys(choices)){
  l.setLanguage(code);
  for(const [errorKey,fixture,label] of broken){
   const data=fixture(),before=clone(data);let err;
   assert.throws(()=>run(data),e=>{err=e;return e.name==="Error"&&e.zeterMessage?.key===errorKey;},code+"/"+errorKey);
   assert.deepEqual(JSON.parse(JSON.stringify(err.zeterMessage.params)),{label});
   assert.equal(err.message,expected(errorKey,label,code),code+"/"+errorKey);
   assert.deepEqual(data,before);
   const other=code==="ar"?"en":"ar";l.setLanguage(other);
   assert.equal(p.localizedBackupError(err.zeterMessage),expected(errorKey,label,other));
   l.setLanguage(code);cases++;
  }
  for(const fixture of accepted){const data=fixture(),before=clone(data);assert.equal(run(data),data);assert.deepEqual(data,before);cases++;}
  // Existing ID completion and order/side effects on detached input are preserved.
  const completion=base({ok:{name}});assert.equal(run(completion),completion);assert.equal(completion.fs.ok.id,"ok");cases++;
  const partial=base({first:{name},ok:{name,appearance:[]}});assert.throws(()=>run(partial),e=>e.zeterMessage?.key===F+"appearance_invalid");assert.equal(partial.fs.first.id,"first");assert.equal(partial.fs.ok.id,"ok");cases++;
  // Long invalid user names must not be truncated or stored as unbounded metadata.
  const longName="x".repeat(801);let longError;assert.throws(()=>run(withItem({name:longName})),e=>{longError=e;return e.message.includes(longName);});assert.equal(longError.zeterMessage,undefined);cases++;
  // Aggregate data limit retains its previous context-free error.
  assert.throws(()=>run(withItem({dataURL:image(100),appearance:{icon:{dataURL:image(100)},background:{dataURL:image(51)}}})),e=>e.zeterMessage?.key===P+"total_image_limit");cases++;
  // Forged, inherited, extra, cross-context or type-invalid journal fields fail closed.
  const bad=[
   [P+"invalid_id",null],[P+"invalid_id",[]],[P+"invalid_id",{kind:"unknown",name}],
   [P+"invalid_id",{kind:"fsKey",name,field:"id"}],[P+"invalid_id",{kind:"fsItem",name,field:"__proto__"}],
   [P+"invalid_id",{kind:"fsItem",name,field:"constructor"}],[P+"invalid_id",{kind:"fsItem",name,field:"content"}],
   [P+"long_text",{kind:"fsKey",name}],[P+"long_text",{kind:"fsItem",name,field:"image"}],
   [P+"image_limit",item("id")],[P+"image_type",{...rich(1),index:0}],[P+"image_type",{...rich(1),index:1.5}],
   [P+"image_type",{...rich(1),index:"1"}],[P+"image_type",{...rich(1),extra:true}],
   [P+"image_type",{...item("icon"),index:1}],[P+"image_type",Object.create(item("image"))],
   [P+"image_type",{kind:"fsItem",name:12,field:"image"}],
   [P+"image_type",item("image","x".repeat(801))],[P+"file_limit",item("image")],
   [F+"id_mismatch",item("id")],[F+"id_mismatch",keyLabel(name)],[F+"id_mismatch",name],
   [F+"invalid_record",item()],[F+"unknown",item()]
  ];
  for(const [key,label] of bad){const params=key===P+"file_limit"?{label,bytes:1,maxBytes:1}:{label};assert.equal(p.localizedBackupError({key,params}),undefined);cases++;}
  assert.equal(p.localizedBackupError({key:P+"invalid_id",params:{label:name}}),expected(P+"invalid_id",name,code));cases++;
  let live=base({fixture:{id:"fixture",name}});live.security={journal:[]};
  const original=clone(live),calls=[],notices=[];
  const rt=secUI.createSecurityRuntimeController({getState:()=>live,saveState:async()=>{},now:()=>1700000000000});
  const options={validateImportedState:full,preflightImport:async()=>{calls.push("preview");return {approved:true};},captureCurrentState:()=>{calls.push("capture");return clone(live);},createSafetyPoint:async()=>{calls.push("safety");return {id:"synthetic"};},requireSafetyPoint:true,replaceState:v=>{calls.push("replace");live=clone(v);},saveState:async()=>calls.push("save"),scheduleReload:()=>calls.push("reload"),notify:(title,detail)=>notices.push({title,detail}),onImportFailed:(e,info)=>rt.recordImportResult(false,{rolledBack:info.rolledBack,detail:e.message,errorMessage:e.zeterMessage})};
  const target=value=>({files:[{name:"fixture.json",size:256,text:async()=>JSON.stringify(value)}],value:"fixture"});
  const badInput=target(withItem({id:"other"}));const result=await i.runOsImportAction({target:badInput},options);
  assert.equal(result.ok,false);assert.equal(badInput.value,"");assert.deepEqual(calls,[]);assert.deepEqual(live.fs,original.fs);assert.deepEqual(live.settings,original.settings);
  assert.equal(notices[0].detail,expected(F+"id_mismatch",item(),code));
  const entry=live.security.journal[0],entryBefore=JSON.stringify(entry),literal=entry.detail+" <literal>";
  assert.deepEqual(JSON.parse(JSON.stringify(entry.messageParams.errorMessage)),{key:F+"id_mismatch",params:{label:item()}});
  const legacy={...entry,id:"old",messageVersion:undefined,detail:literal},forged={...entry,id:"bad",detail:literal,messageParams:{outcome:"failed",errorMessage:{key:F+"id_mismatch",params:{label:item("id")}}}};
  const next=code==="ar"?"en":"ar";l.setLanguage(next);
  const snapshot={meta:{journal:p.normalizeJournal([entry,legacy,forged])},risk:sec.securityRiskFromPercent(0),restoreCount:0,externalSave:{}};
  snapshot.status=sec.securityStatusLabel(snapshot);snapshot.protection=sec.securityProtectionReadiness(snapshot);
  const node={dataset:{}};secUI.renderSecuritySnapshot({querySelector:s=>s==="[data-security-journal]"?node:undefined},snapshot);
  assert.ok(node.innerHTML.includes(esc(expected(F+"id_mismatch",item(),next))));assert.ok(node.innerHTML.includes(esc(literal)));assert.ok(!node.innerHTML.includes("<literal>"));assert.equal(JSON.stringify(entry),entryBefore);
  const retry=target(base({}));assert.equal((await i.runOsImportAction({target:retry},options)).ok,true);assert.equal(retry.value,"");assert.deepEqual(calls,["preview","capture","safety","replace","save","reload"]);assert.deepEqual(live,base({}));cases++;
 }
 l.setLanguage("ru");
 console.log("File system import localization: "+cases+" synthetic cases, 13 locales: ok (rich image DOM stub; real DOM separate)");
}


// Nested task stores: actual production validation in all contexts and locales.
async function taskStoreLocalization(){
 const w=sandbox.window,p=w.ZETER_SECURITY_PROTECTION_UTILS,i=w.ZETER_IMPORT_UTILS;
 const run=w.ZETER_STATE_IMPORT_VALIDATOR.validateImportedStateForImport;
 const P="security.import.",T=P+"task_store.",cfg=w.ZETER_OS_CONFIG,norm=w.ZETER_DATA_NORMALIZERS;
 const name="Настройки / <literal> / ملف / 日本語 / {name} / {index} / $&";
 const repeat=(n)=>"x".repeat(n);
 const tooMany=(n)=>Array(n+1).fill(null);
 const project=patch=>({taskProjects:[{},patch]});
 const task=patch=>({tasks:[{},patch]});
 const fixtures=[
  ["array_limit","tasks",0,()=>({tasks:tooMany(cfg.BACKUP_IMPORT_MAX_TASKS)}),cfg.BACKUP_IMPORT_MAX_TASKS],
  ["array_limit","projects",0,()=>({taskProjects:tooMany(cfg.BACKUP_IMPORT_MAX_TASK_PROJECTS)}),cfg.BACKUP_IMPORT_MAX_TASK_PROJECTS],
  ["invalid_id","project_id",2,()=>project({id:"../bad"})],
  ["long_text","project_name",2,()=>project({name:repeat(161)})],
  ["long_text","project_description",2,()=>project({description:repeat(2001)})],
  ["long_text","project_goal",2,()=>project({goal:repeat(1001)})],
  ["invalid_enum","project_status",0,()=>project({status:"unknown"})],
  ["task_store.project_start_date",null,0,()=>project({startDate:"2026-02-30",deadline:"bad"})],
  ["task_store.project_deadline",null,0,()=>project({deadline:"2026-02-30"})],
  ["task_store.project_date_order",null,0,()=>project({startDate:"2026-12-09",deadline:"2026-12-08"})],
  ["task_store.project_color",null,0,()=>project({color:"#XYZABC"})],
  ["invalid_enum","project_default_view",0,()=>project({defaultView:"unknown"})],
  ["invalid_enum","project_sort_by",0,()=>project({sortBy:"unknown"})],
  ["invalid_enum","project_default_priority",0,()=>project({defaultPriority:"unknown"})],
  ["task_store.project_hide_completed",null,0,()=>project({hideCompleted:1})],
  ["array_limit","project_categories",2,()=>project({categories:tooMany(200)}),200],
  ["task_store.category_missing_id",null,0,()=>project({categories:[{name:"literal"}]})],
  ["invalid_id","category_id",0,()=>project({categories:[{id:"../bad",name:"literal"}]})],
  ["missing_id","category_id",0,()=>project({categories:[{id:" ",name:"literal"}]})],
  ["long_text","category_name",0,()=>project({categories:[{id:"ok",name:repeat(161)}]})],
  ["task_store.category_empty_name",null,0,()=>project({categories:[{id:"ok",name:" "}]})],
  ["task_store.category_empty_name",null,0,()=>project({categories:[{id:"ok",name:123}]})],
  ["task_store.attachments_not_array",null,0,()=>project({attachments:null})],
  ["array_limit","project_attachments",2,()=>project({attachments:tooMany(200)}),200],
  ["task_store.attachment_kind",null,0,()=>project({attachments:[{id:"ok",kind:"task"}]})],
  ["task_store.attachment_missing_id",null,0,()=>project({attachments:[{kind:"fs"}]})],
  ["invalid_id","attachment_id",0,()=>project({attachments:[{id:"../bad",kind:"event"}]})],
  ["missing_id","attachment_id",0,()=>project({attachments:[{id:" ",kind:"event"}]})],
  ["invalid_id","task_id",2,()=>task({id:"../bad",status:"unknown"})],
  ["missing_id","task_id",2,()=>task({id:" "})],
  ["invalid_id","task_project_id",2,()=>task({projectId:"../bad"})],
  ["invalid_id","task_category_id",2,()=>task({categoryId:"../bad"})],
  ["invalid_enum","task_status",2,()=>task({status:"unknown"})],
  ["invalid_enum","task_priority",2,()=>task({priority:"unknown"})],
  ["long_text","task_title",2,()=>task({title:repeat(norm.TASK_TITLE_MAX_CHARS+1)})],
  ["long_text","task_description",2,()=>task({description:repeat(cfg.BACKUP_IMPORT_MAX_TEXT_CHARS+1)})],
  ["long_text","task_tag",2,()=>task({tag:repeat(norm.TASK_TAG_MAX_CHARS+1)})],
  ["array_limit","task_checklist",2,()=>task({checklist:tooMany(cfg.BACKUP_IMPORT_MAX_TASK_CHECKLIST_ITEMS)}),cfg.BACKUP_IMPORT_MAX_TASK_CHECKLIST_ITEMS],
  ["invalid_id","checklist_id",2,()=>task({checklist:[{}, {id:"../bad"}]}),undefined,2],
  ["long_text","checklist_text",2,()=>task({checklist:[{}, {text:repeat(norm.TASK_CHECKLIST_TEXT_MAX_CHARS+1)}]}),undefined,2],
  ["invalid_id","project_id",2,()=>({...project({id:"../bad"}),...task({id:"../bad"})})],
 ];
 const base=()=>({fs:{},settings:{}});
 const desk=store=>({id:"desktop",name,data:store});
 const archived=(fs,desktop)=>({...base(),archivedDesktops:[{id:"archive",desktop,fs}]});
 const root={kind:"taskStore",scope:"root"},fsScope={kind:"taskStore",scope:"fsItem",name},deskScope={kind:"taskStore",scope:"desktopName",name},indexScope={kind:"taskStore",scope:"desktopIndex",index:2};
 const scopes=[
  [root,store=>({...base(),...store})],
  [fsScope,store=>({...base(),fs:{list:{id:"list",name,type:"tasklist",...store}}})],
  [deskScope,store=>({...base(),desktops:[desk(store)]})],
  [indexScope,store=>({...base(),desktops:[{id:"first"},{id:"second",name:"",data:store}]})],
  [fsScope,store=>archived({list:{id:"list",name,type:"tasklist",...store}},{id:"archiveDesk"})],
  [deskScope,store=>archived({},desk(store))]
 ];
 const dictionaries=Object.fromEntries(Object.keys(choices).map(code=>[code,JSON.parse(fs.readFileSync(path.join(__dirname,"../locales",code+".json"),"utf8"))]));
 const interpolate=(s,v)=>s.replace(/\{(\w+)\}/g,(token,k)=>Object.hasOwn(v,k)?String(v[k]):token);
 function expected(key,params,code){
  const d=dictionaries[code],label=params.label;
  const number=n=>new Intl.NumberFormat(code).format(n);
  const literal=code==="ar"?"\u2068"+label.name+"\u2069":label.name;
  let storeLabel=label.scope==="root"?d[T+"label.root"]:label.scope==="fsItem"?interpolate(d[P+"fs.label.item"],{name:literal}):interpolate(d[T+"label.desktop"],{name:label.scope==="desktopIndex"?number(label.index):literal});
  if(label.field)storeLabel=interpolate(d[T+"field."+label.field],{storeLabel,index:label.recordIndex?number(label.recordIndex):undefined,subIndex:label.subIndex?number(label.subIndex):undefined});
  return interpolate(d[key],{label:storeLabel,count:params.count===undefined?undefined:number(params.count),max:params.max===undefined?undefined:number(params.max)});
 }
 const accepted=[
  ()=>({}),()=>({tasks:null,taskProjects:null}),()=>({tasks:[null,0,false,{}],taskProjects:[null,0,false,{}]}),
  ()=>project({id:"valid",name:repeat(160),description:repeat(2000),goal:repeat(1000),status:"planned",startDate:"2026-12-09",deadline:"2026-12-09",color:"#AbC123",defaultView:"board",sortBy:"due",defaultPriority:"high",hideCompleted:false,categories:[{id:"category",name:repeat(160)}],attachments:[{kind:"fs",id:"ok"},{kind:"event",id:"event"}]}),
  ()=>task({id:"valid",projectId:"absent",categoryId:"absent",status:0,priority:"",title:repeat(norm.TASK_TITLE_MAX_CHARS),tag:repeat(norm.TASK_TAG_MAX_CHARS),description:repeat(cfg.BACKUP_IMPORT_MAX_TEXT_CHARS),checklist:[{id:"valid",text:repeat(norm.TASK_CHECKLIST_TEXT_MAX_CHARS)}]}),
  ()=>({tasks:Array(cfg.BACKUP_IMPORT_MAX_TASKS).fill(null),taskProjects:Array(cfg.BACKUP_IMPORT_MAX_TASK_PROJECTS).fill(null)}),
  ()=>project({categories:Array(200).fill({id:"ok",name:"literal"}),attachments:Array(200).fill({id:"ok",kind:"fs"})}),
  ()=>task({checklist:Array(cfg.BACKUP_IMPORT_MAX_TASK_CHECKLIST_ITEMS).fill(null),title:42,description:0,tag:false}),
  ()=>project({startDate:"",deadline:"",color:"default",hideCompleted:true}),
  ()=>({tasks:"not an array",taskProjects:"not an array"}),
 ];
 let cases=0;
 for(const code of Object.keys(choices)){
  l.setLanguage(code);
  for(const [scope,wrap] of scopes){
   for(const [suffix,field,index,make,max,subIndex] of fixtures){
    const key=P+suffix;
    const label={...scope,...(field?{field}:{}),...(index?{recordIndex:index}:{}),...(subIndex?{subIndex}:{})};
    const params={label,...(max!==undefined?{count:max+1,max}:{})};
    const input=wrap(make()),before=structuredClone(input);
    let error;
    assert.throws(()=>run(input),e=>{error=e;return e.name==="Error"&&e.zeterMessage?.key===key;},code+"/"+scope.scope+"/"+suffix+"/"+field);
    assert.deepEqual(JSON.parse(JSON.stringify(error.zeterMessage.params)),params);
    assert.equal(error.message,expected(key,params,code));
    assert.deepEqual(input,before);
    const other=code==="ar"?"en":"ar";l.setLanguage(other);
    assert.equal(p.localizedBackupError(error.zeterMessage),expected(key,params,other));
    l.setLanguage(code);cases++;
   }
   for(const make of accepted){const input=wrap(make()),before=structuredClone(input);assert.equal(run(input),input);assert.deepEqual(input,before);cases++;}
  }
  const invalid=[
   [P+"invalid_id",{...root,field:"task_id",recordIndex:0}],
   [P+"invalid_id",{...root,field:"task_id",recordIndex:1.5}],
   [P+"invalid_id",{...root,field:"task_id",recordIndex:"1"}],
   [P+"invalid_id",{...root,field:"task_id",recordIndex:1,subIndex:1}],
   [P+"invalid_id",{...root,field:"checklist_id",recordIndex:1}],
   [P+"invalid_id",{...root,field:"__proto__"}],
   [P+"invalid_id",{...root,field:"constructor"}],
   [P+"invalid_id",{...root,field:"task_title",recordIndex:1}],
   [P+"invalid_enum",{...root,field:"task_id",recordIndex:1}],
   [P+"invalid_enum",{...indexScope,field:"task_status",recordIndex:1,index:0}],
   [P+"invalid_enum",{...deskScope,field:"task_status",recordIndex:1,name:repeat(801)}],
   [P+"invalid_enum",{...deskScope,field:"task_status",recordIndex:1,extra:true}],
   [P+"invalid_enum",Object.create({...root,field:"task_status",recordIndex:1})],
   [P+"invalid_enum",{...root,scope:"unknown",field:"task_status",recordIndex:1}],
   [T+"project_color",{...root,field:"task_status",recordIndex:1}],
   [P+"fs.id_mismatch",root],
  ];
  for(const [key,label] of invalid){assert.equal(p.localizedBackupError({key,params:{label}}),undefined);cases++;}
  // Existing literal labels are not interpreted as semantic keys.
  const legacyLabel="security.import.task_store.label.root <literal>";
  assert.equal(p.localizedBackupError({key:P+"invalid_enum",params:{label:legacyLabel}}),interpolate(dictionaries[code][P+"invalid_enum"],{label:legacyLabel}));cases++;
  // Unbounded names are displayed verbatim, but never persisted as diagnostic metadata.
  const longName=repeat(801);
  const e=p.backupError(T+"project_color","{label}",{label:{...fsScope,name:longName}});
  assert.ok(e.message.includes(longName));assert.equal(e.zeterMessage,undefined);cases++;
  // JSON import rejects before any preview, safety point, state publication, save or reload.
  let live={...base(),security:{journal:[]}},original=structuredClone(live),calls=[],notices=[];
  const rt=secUI.createSecurityRuntimeController({getState:()=>live,saveState:async()=>{},now:()=>1700000000000});
  const options={validateImportedState:run,preflightImport:async()=>{calls.push("preview");return {approved:true};},captureCurrentState:()=>{calls.push("capture");return structuredClone(live);},createSafetyPoint:async()=>{calls.push("safety");return {id:"synthetic"};},requireSafetyPoint:true,replaceState:v=>{calls.push("replace");live=structuredClone(v);},saveState:async()=>calls.push("save"),scheduleReload:()=>calls.push("reload"),notify:(title,detail)=>notices.push({title,detail}),onImportFailed:(e,info)=>rt.recordImportResult(false,{rolledBack:info.rolledBack,detail:e.message,errorMessage:e.zeterMessage})};
  const target=value=>({files:[{name:"fixture.json",size:256,text:async()=>JSON.stringify(value)}],value:"fixture"});
  const badInput=target(scopes[1][1](task({status:"unknown"})));
  const result=await i.runOsImportAction({target:badInput},options),params={label:{...fsScope,field:"task_status",recordIndex:2}};
  assert.equal(result.ok,false);assert.equal(badInput.value,"");assert.deepEqual(calls,[]);assert.deepEqual(live.fs,original.fs);assert.deepEqual(live.settings,original.settings);
  assert.equal(notices[0].detail,expected(P+"invalid_enum",params,code));
  const entry=live.security.journal[0],entryBefore=JSON.stringify(entry),literal=entry.detail+" <literal>";
  assert.deepEqual(JSON.parse(JSON.stringify(entry.messageParams.errorMessage)),{key:P+"invalid_enum",params});
  const legacy={...entry,id:"old",messageVersion:undefined,detail:literal},forged={...entry,id:"bad",detail:literal,messageParams:{outcome:"failed",errorMessage:{key:P+"invalid_enum",params:{label:{...params.label,extra:true}}}}};
  const other=code==="ar"?"en":"ar";l.setLanguage(other);
  const snapshot={meta:{journal:p.normalizeJournal([entry,legacy,forged])},risk:sec.securityRiskFromPercent(0),restoreCount:0,externalSave:{}};
  snapshot.status=sec.securityStatusLabel(snapshot);snapshot.protection=sec.securityProtectionReadiness(snapshot);
  const node={dataset:{}};secUI.renderSecuritySnapshot({querySelector:s=>s==="[data-security-journal]"?node:undefined},snapshot);
  assert.ok(node.innerHTML.includes(esc(expected(P+"invalid_enum",params,other))));assert.ok(node.innerHTML.includes(esc(literal)));assert.ok(!node.innerHTML.includes("<literal>"));assert.equal(JSON.stringify(entry),entryBefore);
  const retry=target(base());assert.equal((await i.runOsImportAction({target:retry},options)).ok,true);assert.equal(retry.value,"");assert.deepEqual(calls,["preview","capture","safety","replace","save","reload"]);assert.deepEqual(live,base());cases++;
 }
 l.setLanguage("ru");
 console.log("Nested task store import localization: "+cases+" synthetic cases, 13 locales, 6 contexts: ok");
}

// LOC-043: production validators and diagnostics, synthetic data only.
async function workspaceStructureLocalization(){
 const w=sandbox.window,p=w.ZETER_SECURITY_PROTECTION_UTILS,i=w.ZETER_IMPORT_UTILS;
 const run=w.ZETER_STATE_IMPORT_VALIDATOR.validateImportedStateForImport,cfg=w.ZETER_OS_CONFIG;
 const P="security.import.",W=P+"workspace.",label=(field,extra={})=>({kind:"workspaceStructure",field,...extra});
 const literal="security.import.workspace.current <literal> {name} {index} $& ملف 🚀";
 const base=patch=>({fs:{},settings:{},...patch}),desk=patch=>base({desktops:[{id:"valid",...patch}]}),
  arc=patch=>({id:"archive",desktop:{id:"archived"},fs:{},...patch}),arch=patch=>base({archivedDesktops:[arc(patch)]}),
  many=n=>Array(n+1).fill(null),image={dataURL:"not an image"},badPath="../fixture";
 const I={index:1},N={name:literal};
 const fixtures=[
  ["invalid_id","current",{},()=>base({currentDesktop:badPath})],
  ["missing_id","current",{},()=>base({currentDesktop:" "})],
  ["invalid_id","startup",{},()=>base({systemSettings:{startup:{desktop:badPath}}})],
  ["missing_id","startup",{},()=>base({systemSettings:{startup:{desktop:" "}}})],
  ["array_limit","desktop_list",{},()=>base({desktops:many(cfg.BACKUP_IMPORT_MAX_DESKTOPS)}),cfg.BACKUP_IMPORT_MAX_DESKTOPS],
  ["long_text","desktop_id",I,()=>desk({id:"x".repeat(221)})],
  ["invalid_id","desktop_id",I,()=>desk({id:badPath,name:"x".repeat(301)})],
  ["missing_id","desktop_id",I,()=>desk({id:""})],
  ["long_text","desktop_name",I,()=>desk({name:"x".repeat(301)})],
  ["image_type","desktop_icon",I,()=>desk({icon:image})],
  ["image_limit","desktop_icon",I,()=>desk({icon:{dataURL:"x".repeat(cfg.BACKUP_IMPORT_MAX_DATA_URL_CHARS+1)}})],
  ["workspace.external_icon","desktop_index",I,()=>desk({icon:{externalDesktopIcon:{path:badPath}}})],
  ["image_type","wallpaper_root",{},()=>base({settings:{customWallpaper:image}})],
  ["image_limit","wallpaper_root",{},()=>base({settings:{customWallpaper:{dataURL:"x".repeat(cfg.BACKUP_IMPORT_MAX_DATA_URL_CHARS+1)}}})],
  ["image_type","wallpaper_name",N,()=>desk({name:literal,data:{settings:{customWallpaper:image}}})],
  ["image_type","wallpaper_name",{name:"valid"},()=>desk({name:"",data:{settings:{customWallpaper:image}}})],
  ["image_type","wallpaper_default",{},()=>desk({id:"",name:"",data:{settings:{customWallpaper:image}}})],
  ["image_type","wallpaper_name",{name:"[object Object]"},()=>desk({name:{},data:{settings:{customWallpaper:image}}})],
  ["workspace.external_wallpaper",null,{},()=>base({settings:{customWallpaper:{externalWallpaper:{path:badPath}}}})],
  ["workspace.external_wallpaper",null,{},()=>desk({data:{settings:{customWallpaper:{externalWallpaper:{path:badPath}}}}})],
  ["array_limit","desktop_windows",N,()=>desk({name:literal,data:{openWindows:many(cfg.OPEN_WINDOWS_MAX)}}),cfg.OPEN_WINDOWS_MAX],
  ["array_limit","desktop_windows",I,()=>desk({name:"",data:{openWindows:many(cfg.OPEN_WINDOWS_MAX)}}),cfg.OPEN_WINDOWS_MAX],
  ["array_limit","desktop_stickies",N,()=>desk({name:literal,data:{noteStickies:many(1000)}}),1000],
  ["array_limit","desktop_stickies",I,()=>desk({data:{noteStickies:many(1000)}}),1000],
  ["array_limit","archive_list",{},()=>base({archivedDesktops:many(500)}),500],
  ...[{},false,0,"bad",{forEach:42}].map(archivedDesktops=>["workspace.archive_list_invalid",null,{},()=>base({archivedDesktops})]),
  ["workspace.archive_invalid","archive_index",I,()=>base({archivedDesktops:[null]})],
  ["workspace.archive_invalid","archive_index",I,()=>arch({desktop:null})],
  ["workspace.archive_invalid","archive_index",I,()=>arch({fs:null})],
  ["missing_id","archive_id",I,()=>arch({id:""})],
  ["invalid_id","archive_id",I,()=>arch({id:badPath})],
  ["workspace.archive_duplicate","archive_index",{index:2},()=>base({archivedDesktops:[arc({}),arc({archivedAt:"x".repeat(81)})]})],
  ["long_text","archive_date",I,()=>arch({archivedAt:"x".repeat(81)})],
  ...["../bad","C:/bad","/bad","файлы zeter os/../bad","файлы zeter os//bad","файлы zeter os/bad?name",42].map(managedPath=>["workspace.archive_managed_path","archive_index",I,()=>arch({desktop:{id:"archived",nested:{managedPath}}})]),
  ["workspace.archive_asset_path","archive_index",I,()=>arch({desktop:{id:"archived",nested:{assetPath:badPath}}})],
  ["invalid_id","desktop_id",I,()=>arch({desktop:{id:badPath}})],
  ["array_limit","desktop_windows",N,()=>arch({desktop:{id:"archived",name:literal,data:{openWindows:many(cfg.OPEN_WINDOWS_MAX)}}}),cfg.OPEN_WINDOWS_MAX],
  ["image_type","wallpaper_root",{},()=>arch({desktop:{id:"archived",data:{settings:{customWallpaper:image}}}})]
 ];
 const accepted=[
  ()=>base({}),()=>base({desktops:null,archivedDesktops:null,currentDesktop:0}),()=>base({currentDesktop:"valid",systemSettings:{startup:{desktop:"last"}}}),
  ()=>desk({name:"x".repeat(300)}),()=>desk({id:"x".repeat(220),name:0}),()=>desk({name:{},data:{settings:{}}}),
  ()=>desk({data:{openWindows:Array(cfg.OPEN_WINDOWS_MAX).fill(null),noteStickies:Array(1000).fill(null)}}),
  ()=>base({desktops:Array.from({length:cfg.BACKUP_IMPORT_MAX_DESKTOPS},(_,i)=>({id:"desk"+i}))}),
  ()=>arch({archivedAt:"x".repeat(80)}),()=>arch({desktop:{id:"archived",nested:{managedPath:["Файлы ZeTer OS","folder","file.txt"].join(String.fromCharCode(92))}}}),
  ()=>base({desktops:[{id:"duplicate"},{id:"duplicate"}]})
 ];
 const dictionaries=Object.fromEntries(Object.keys(choices).map(code=>[code,JSON.parse(fs.readFileSync(path.join(__dirname,"../locales",code+".json"),"utf8"))]));
 const sub=(s,params)=>s.replace(/\{(\w+)\}/g,(token,key)=>Object.hasOwn(params,key)?String(params[key]):token);
 function expected(key,params,code){
  const d=dictionaries[code],num=n=>new Intl.NumberFormat(code).format(n),a=params.label;
  let text;
  if(a){
   const index=a.index===undefined?undefined:num(a.index);
   const name=a.name===undefined?index:code==="ar"?String.fromCharCode(8296)+a.name+String.fromCharCode(8297):a.name;
   const desktop=a.field==="desktop_windows"||a.field==="desktop_stickies"?sub(d[P+"task_store.label.desktop"],{name}):sub(d[W+"desktop_index"],{index});
   const archive=sub(d[W+"archive_index"],{index});
   text=sub(d[W+a.field],{index,name,desktop,archive});
  }
  return sub(d[key],{label:text,count:params.count===undefined?undefined:num(params.count),max:params.max===undefined?undefined:num(params.max)});
 }
 let cases=0;
 for(const code of Object.keys(choices)){
  l.setLanguage(code);
  // LOC-043 differential hook.
  for(const [suffix,field,extra,make,max] of fixtures){
   const key=P+suffix,params={...(field?{label:label(field,extra)}:{}),...(max===undefined?{}:{count:max+1,max})};
   const input=make(),before=structuredClone(input);let error;
   assert.throws(()=>run(input),e=>{error=e;return e.name===(suffix==="workspace.archive_list_invalid"?"TypeError":"Error")&&e.zeterMessage?.key===key;},code+"/"+suffix+"/"+field);
   assert.deepEqual(JSON.parse(JSON.stringify(error.zeterMessage)),{key,params});
   assert.equal(error.message,expected(key,params,code),code+"/"+field);
   assert.deepEqual(input,before);
   const other=code==="ar"?"en":"ar";l.setLanguage(other);
   assert.equal(p.localizedBackupError(error.zeterMessage),expected(key,params,other));
   l.setLanguage(code);cases++;
  }
  for(const make of accepted){const input=make(),before=structuredClone(input);assert.equal(run(input),input);assert.deepEqual(input,before);cases++;}
  const valid=label("desktop_windows",N),params={label:valid,count:201,max:200},key=P+"array_limit";
  const malformed=[
   {...valid,index:1},{...valid,extra:true},Object.create(valid),
   Object.defineProperty({...valid},"extra",{value:true}),
   Object.defineProperty({...valid},"index",{value:1}),
   Object.assign({...valid},{[Symbol("extra")]:true}),
   Object.defineProperty({...valid},"name",{value:literal,enumerable:false}),
   ...[0,-1,1.5,Infinity,NaN,Number.MAX_SAFE_INTEGER+1,"1"].map(index=>label("desktop_windows",{index})),
   ...[null,{},1,true,[]].map(name=>label("desktop_windows",{name})),
   ...["__proto__","constructor","prototype","unknown","wallpaper_root"].map(field=>label(field,N)),
   label("desktop_id",I),label("desktop_windows",{name:"x".repeat(801)})
  ];
  for(const bad of malformed){assert.equal(p.localizedBackupError({key,params:{...params,label:bad}}),undefined,code+"/forged workspace label");cases++;}
  assert.equal(p.localizedBackupError({key,params:Object.defineProperty({...params},"extra",{value:true})}),undefined);cases++;
  assert.equal(p.localizedBackupError(Object.create({key,params})),undefined);cases++;
  assert.equal(p.localizedBackupError({key:W+"archive_invalid",params:{label:"literal"}}),undefined);cases++;
  assert.equal(p.localizedBackupError({key:P+"invalid_id",params:{label:valid}}),undefined);cases++;
  for(const n of [799,800,801]){
   const name="🚀".repeat(Math.floor(n/2))+(n%2?"x":""),data={label:label("wallpaper_name",{name})},error=p.backupError(P+"image_type","{label}",data);
   assert.equal(error.message,expected(P+"image_type",data,code));assert.equal(!!error.zeterMessage,n<=800);cases++;
  }
  const empty={label:label("wallpaper_name",{name:""})};
  assert.equal(p.localizedBackupError({key:P+"image_type",params:empty}),expected(P+"image_type",empty,code));cases++;
  const legacy="security.import.workspace.current <literal>";
  assert.equal(p.localizedBackupError({key:P+"invalid_id",params:{label:legacy}}),sub(dictionaries[code][P+"invalid_id"],{label:legacy}));cases++;
  const old=w.ZETER_LOCALIZATION;
  try {delete w.ZETER_LOCALIZATION;const e=p.backupError(W+"archive_invalid","{label}: fixture",{label:label("archive_index",{index:1234})});assert.equal(e.message,"Архив рабочего стола #1234: fixture");} finally {w.ZETER_LOCALIZATION=old;}
  cases++;
  let live={...base({}),security:{journal:[]}},calls=[],notices=[];
  const rt=secUI.createSecurityRuntimeController({getState:()=>live,saveState:async()=>{},now:()=>1700000000000});
  const options={validateImportedState:run,preflightImport:async()=>{calls.push("preview");return {approved:true};},captureCurrentState:()=>{calls.push("capture");return structuredClone(live);},createSafetyPoint:async()=>{calls.push("safety");return {id:"synthetic"};},requireSafetyPoint:true,replaceState:v=>{calls.push("replace");live=structuredClone(v);},saveState:async()=>calls.push("save"),scheduleReload:()=>calls.push("reload"),notify:(title,detail)=>notices.push({title,detail}),onImportFailed:(e,info)=>rt.recordImportResult(false,{rolledBack:info.rolledBack,detail:e.message,errorMessage:e.zeterMessage})};
  const target=value=>({files:[{name:"fixture.json",size:256,text:async()=>JSON.stringify(value)}],value:"fixture"});
  const bad=target(desk({name:literal,data:{settings:{customWallpaper:image}}})),errKey=P+"image_type",errParams={label:label("wallpaper_name",N)};
  assert.equal((await i.runOsImportAction({target:bad},options)).ok,false);assert.equal(bad.value,"");assert.deepEqual(calls,[]);assert.equal(notices[0].detail,expected(errKey,errParams,code));
  const entry=live.security.journal[0],entryBefore=JSON.stringify(entry);
  assert.deepEqual(JSON.parse(JSON.stringify(entry.messageParams.errorMessage)),{key:errKey,params:errParams});
  const other=code==="ar"?"en":"ar";l.setLanguage(other);
  const oldEntry={...entry,id:"legacy",messageVersion:undefined,detail:literal};
  const forged={...entry,id:"forged",detail:literal,messageParams:{outcome:"failed",errorMessage:{key:errKey,params:{label:{...errParams.label,extra:true}}}}};
  const snapshot={meta:{journal:p.normalizeJournal([entry,oldEntry,forged])},risk:sec.securityRiskFromPercent(0),restoreCount:0,externalSave:{}};
  snapshot.status=sec.securityStatusLabel(snapshot);snapshot.protection=sec.securityProtectionReadiness(snapshot);
  const node={dataset:{}};secUI.renderSecuritySnapshot({querySelector:s=>s==="[data-security-journal]"?node:undefined},snapshot);
  assert.ok(node.innerHTML.includes(esc(expected(errKey,errParams,other))));assert.ok(node.innerHTML.includes(esc(literal)));assert.ok(!node.innerHTML.includes("<literal>"));assert.equal(JSON.stringify(entry),entryBefore);
  l.setLanguage(code);const retry=target(base({}));assert.equal((await i.runOsImportAction({target:retry},options)).ok,true);assert.deepEqual(calls,["preview","capture","safety","replace","save","reload"]);cases++;
 }
 l.setLanguage("ru");
 let coercions=0;
 const name={toString(){coercions++;throw new Error("unexpected title conversion");}};
 assert.throws(()=>run(base({settings:{customWallpaper:image},desktops:[{id:"valid",name,data:{settings:{}}}]})),e=>e.zeterMessage?.key===P+"image_type");
 assert.equal(coercions,0);cases++;
 const custom={forEach(callback){assert.equal(this,custom);callback(arc({}),0);}};
 const acceptedCustom=base({archivedDesktops:custom});assert.equal(run(acceptedCustom),acceptedCustom);cases++;
 const earlier=base({currentDesktop:"../bad",archivedDesktops:{}});
 assert.throws(()=>run(earlier),e=>e.zeterMessage?.key===P+"invalid_id");cases++;
 console.log("Workspace structure import localization: "+cases+" synthetic cases, 13 locales: ok");
}

async function calendarEventImportLocalization(){
 const w=sandbox.window,p=w.ZETER_SECURITY_PROTECTION_UTILS,i=w.ZETER_IMPORT_UTILS,v=w.ZETER_STATE_IMPORT_VALIDATOR,cfg=w.ZETER_OS_CONFIG;
 const P="security.import.",C=P+"calendar.",literal="Настройки / <literal> / ملف / {name}";
 const dictionaries=Object.fromEntries(Object.keys(choices).map(code=>[code,JSON.parse(fs.readFileSync(path.join(__dirname,"../locales",code+".json"),"utf8"))]));
 const sub=(text,params)=>text.replace(/\{([a-zA-Z][a-zA-Z0-9_]*)\}/g,(m,k)=>Object.hasOwn(params,k)?String(params[k]):m);
 const number=(n,code)=>new Intl.NumberFormat(code).format(n);
 const expected=(key,params,code)=>{
  const d=dictionaries[code],a=params.label;
  const name=a.scope==="desktopIndex"?number(a.index,code):code==="ar"?"\u2068"+a.name+"\u2069":a.name;
  const calendarLabel=a.scope==="root"?d[C+"label"]:sub(d[C+"desktop_name"],{name});
  const fieldKey=C+"event_field."+a.field;
  const label=Object.hasOwn(d,fieldKey)?sub(d[fieldKey],{calendarLabel,index:number(a.recordIndex,code)}):calendarLabel;
  return sub(d[key],{...Object.fromEntries(Object.entries(params).filter(([k])=>k!=="label").map(([k,n])=>[k,number(n,code)])),label});
 };
 const base=patch=>({fs:{},settings:{},...patch}),event=extra=>({id:"fixture",title:"Synthetic",date:"2027-01-04",...extra}),desk=(events,name)=>({id:"fixture",...(name===undefined?{}:{name}),data:{events}});
 const roots=[
  [{scope:"root"},e=>base({events:e})],
  [{scope:"desktopName",name:literal},e=>base({desktops:[desk(e,literal)]})],
  [{scope:"desktopIndex",index:1},e=>base({desktops:[desk(e)]})],
  [{scope:"desktopName",name:literal},e=>base({archivedDesktops:[{id:"archive",fs:{},desktop:desk(e,literal)}]})],
  [{scope:"desktopIndex",index:1},e=>base({archivedDesktops:[{id:"archive",fs:{},desktop:desk(e)}]})],
  [{scope:"desktopIndex",index:2},e=>base({desktops:[{id:"first"},desk(e)]})]
 ];
 const direct=(field,extra)=>[C+"event."+field,field,()=>[event(extra)]];
 const generic=(key,field,extra)=>[P+key,field,()=>[event(extra)]];
 const fixtures=[
  [P+"array_limit","events",()=>Array(cfg.CALENDAR_MAX_EVENTS+1).fill(null),{count:cfg.CALENDAR_MAX_EVENTS+1,max:cfg.CALENDAR_MAX_EVENTS}],
  generic("invalid_id","id",{id:"a/b"}),generic("missing_id","id",{id:" "}),
  generic("long_text","title",{title:"x".repeat(501)}),generic("long_text","location",{location:"x".repeat(501)}),
  generic("long_text","description",{description:"x".repeat(cfg.BACKUP_IMPORT_MAX_TEXT_CHARS+1)}),
  direct("end_date",{endDate:"2027-02-29"}),direct("repeat_until",{repeatUntil:"2027-02-29"}),direct("date_order",{endDate:"2027-01-03"}),
  direct("all_day",{allDay:1}),direct("repeat_interval",{repeatInterval:0}),direct("repeat_weekdays",{repeatWeekdays:[7]}),direct("excluded_dates",{excludedDates:["bad"]}),
  generic("invalid_id","task_link",{taskId:"a/b"}),generic("missing_id","task_link",{taskId:" "}),generic("invalid_id","project_link",{projectId:"a/b"}),
  generic("long_text","project_name",{projectName:"x".repeat(161)}),direct("attachments_invalid",{attachments:{}}),
  direct("attachment_invalid",{attachments:[null]}),generic("invalid_id","attachment_id",{attachments:[{kind:"fs",id:"a/b"}]}),
  [C+"event.category_invalid","category_invalid",()=>[event(),event({category:"bad"})],{index:2},2],
  generic("invalid_enum","repeat",{repeat:"bad"}),generic("invalid_enum","reminder",{reminder:"bad"}),
  generic("long_text","reminder_notified",{reminderNotifiedOccurrence:"x".repeat(81)}),
  [P+"long_text","title",()=>[event(),event({title:"x".repeat(501),endDate:"bad"})],{},2]
 ];
 let cases=0,replays=0,attacks=0,journals=0;
 for(const code of Object.keys(choices)){
  l.setLanguage(code);
  for(const [scope,make] of roots)for(const [key,field,events,extra={},recordIndex=1] of fixtures){
   const input=make(events()),before=JSON.stringify(input),params={label:{kind:"calendarEvent",...scope,field,...(field==="events"?{}:{recordIndex})},...extra};
   let error;assert.throws(()=>v.validateImportedStateForImport(input),e=>{error=e;return e.name==="Error";});
   assert.equal(JSON.stringify(input),before);assert.deepEqual(JSON.parse(JSON.stringify(error.zeterMessage)),{key,params});
   assert.equal(error.message,expected(key,params,code),code+"/"+field);
   const other=code==="ar"?"en":"ar";l.setLanguage(other);
   assert.equal(p.localizedBackupError(error.zeterMessage),expected(key,params,other));replays++;
   l.setLanguage(code);cases++;
  }
  const key=P+"long_text",label={kind:"calendarEvent",scope:"desktopName",name:literal,field:"title",recordIndex:1},params={label},valid={key,params};
  let getterCalls=0;const accessor=(object,prop)=>Object.defineProperty({...object},prop,{enumerable:true,get(){getterCalls++;throw new Error("forged getter");}});
  const malformed=[
   {...valid,extra:1},Object.defineProperty({...valid},"extra",{value:1}),Object.assign({...valid},{[Symbol("extra")]:1}),
   Object.create(valid),Object.assign(Object.create({extra:true}),valid),accessor(valid,"key"),accessor(valid,"params"),
   {...valid,params:accessor(params,"label")},{...valid,params:{...params,extra:1}},
   {...valid,params:Object.defineProperty({...params},"extra",{value:true})},
   ...[
    {...label,extra:1},Object.defineProperty({...label},"extra",{value:1}),Object.assign({...label},{[Symbol("extra")]:1}),
    Object.create(label),Object.assign(Object.create({extra:true}),label),accessor(label,"kind"),accessor(label,"recordIndex"),accessor(label,"name"),
    Object.defineProperty({...label},"name",{value:literal,enumerable:false}),
    ...[0,-1,1.5,NaN,Infinity,Number.MAX_SAFE_INTEGER+1,"1"].map(recordIndex=>({...label,recordIndex})),
    ...[null,1,{},[],"x".repeat(801)].map(name=>({...label,name})),
    ...["__proto__","constructor","unknown","id","category_invalid"].map(field=>({...label,field})),
    {...label,scope:"root"},{...label,scope:"desktopIndex",index:1},{...label,scope:"unknown"}
   ].map(bad=>({key,params:{label:bad}})),
   {key:C+"event.all_day",params},{key:C+"event.all_day",params:{label:literal}},
   {key:C+"event.category_invalid",params:{label:{...label,field:"category_invalid"},index:2}},
   ...[[0,1],[1,1],[2,0],[1.5,1],["2",1]].map(([count,max])=>({key:P+"array_limit",params:{label:{kind:"calendarEvent",scope:"root",field:"events"},count,max}}))
  ];
  for(const message of malformed){assert.equal(p.localizedBackupError(message),undefined,code+"/forged calendar event");attacks++;}
  assert.equal(getterCalls,0);
  for(const n of [799,800,801]){
   const name="\u{1F680}".repeat(Math.floor(n/2))+(n%2?"x":""),context={kind:"calendarEvent",scope:"desktopName",name};
   let error;assert.throws(()=>v.validateImportedEvents([event({allDay:1})],name,context),e=>{error=e;return e.name==="Error";});
   const data={label:{...context,field:"all_day",recordIndex:1}};
   assert.equal(error.message,expected(C+"event.all_day",data,code));assert.equal(!!error.zeterMessage,n<=800);cases++;
  }
  let live={...base({}),security:{journal:[]}},calls=[],notices=[];
  const rt=secUI.createSecurityRuntimeController({getState:()=>live,saveState:async()=>{},now:()=>1700000000000});
  const options={validateImportedState:v.validateImportedStateForImport,preflightImport:async()=>{calls.push("preview");return {approved:true};},captureCurrentState:()=>{calls.push("capture");return structuredClone(live);},createSafetyPoint:async()=>{calls.push("safety");return {id:"synthetic"};},requireSafetyPoint:true,replaceState:x=>{calls.push("replace");live=structuredClone(x);},saveState:async()=>calls.push("save"),scheduleReload:()=>calls.push("reload"),notify:(title,detail)=>notices.push({title,detail}),onImportFailed:(e,info)=>rt.recordImportResult(false,{rolledBack:info.rolledBack,detail:e.message,errorMessage:e.zeterMessage})};
  const target=value=>({files:[{name:"fixture.json",size:256,text:async()=>JSON.stringify(value)}],value:"fixture"});
  const bad=target(base({desktops:[desk([event({title:"x".repeat(501)})],literal)]}));
  assert.equal((await i.runOsImportAction({target:bad},options)).ok,false);assert.equal(bad.value,"");assert.deepEqual(calls,[]);assert.equal(notices[0].detail,expected(key,params,code));
  const entry=live.security.journal[0],entryBefore=JSON.stringify(entry);
  assert.deepEqual(JSON.parse(JSON.stringify(entry.messageParams.errorMessage)),valid);
  const other=code==="ar"?"en":"ar";l.setLanguage(other);
  const forged={...entry,id:"forged",detail:literal,messageParams:{outcome:"failed",errorMessage:{key,params:{label:{...label,extra:true}}}}};
  const legacy={...entry,id:"legacy",messageVersion:undefined,detail:literal};
  const snapshot={meta:{journal:p.normalizeJournal([entry,forged,legacy])},risk:sec.securityRiskFromPercent(0),restoreCount:0,externalSave:{}};
  snapshot.status=sec.securityStatusLabel(snapshot);snapshot.protection=sec.securityProtectionReadiness(snapshot);
  const node={dataset:{}};secUI.renderSecuritySnapshot({querySelector:s=>s==="[data-security-journal]"?node:undefined},snapshot);
  assert.ok(node.innerHTML.includes(esc(expected(key,params,other))));assert.ok(node.innerHTML.includes(esc(literal)));assert.ok(!node.innerHTML.includes("<literal>"));assert.equal(JSON.stringify(entry),entryBefore);
  l.setLanguage(code);const retry=target(base({events:[event()]}));assert.equal((await i.runOsImportAction({target:retry},options)).ok,true);assert.deepEqual(calls,["preview","capture","safety","replace","save","reload"]);journals++;
 }
 l.setLanguage("ru");
 console.log("Calendar event import localization: "+cases+" localized cases, "+replays+" language replays, "+attacks+" rejected forgeries, "+journals+" journal/retry flows, 13 locales: ok");
}

// Each suite shard has its own VM and the same production dependencies.
// Running this file without arguments still exercises every scenario in sequence.
const parts = {
 core: [integrityLocalization,runtimeLocalization,resetLocalization,restorePointLocalization,backupLocalization,manifestLocalization,zipErrorLocalization,importErrorLocalization,calendarCategoryImportLocalization,rootStateImportLocalization,fsImportLocalization],
 "task-store": [taskStoreLocalization],
 "workspace-calendar": [workspaceStructureLocalization,calendarEventImportLocalization]
};
const args=process.argv.slice(2);
const part=args.length===0?null:args.length===1&&args[0].startsWith("--part=")?args[0].slice(7):"";
assert.ok(part===null||Object.hasOwn(parts,part),"Unknown localization smoke part");
async function runLocalizationScenarios(){
 if(part!==null&&part!=="core"){
  for(const name of ["export-utils","import-utils","shortcut-utils","rich-text-utils","item-customization-utils","state-import-validator"])vm.runInNewContext(fs.readFileSync(path.join(corePath,name+".js"),"utf8"),sandbox);
  Object.assign(sandbox,{Blob,TextEncoder,TextDecoder,atob,btoa});
 }
 for(const scenario of part===null?Object.values(parts).flat():parts[part])await scenario();
}
runLocalizationScenarios().catch(error=>{console.error(error);process.exitCode=1;});
l.setLanguage("ru");
console.log("localization smoke: "+table.length+" keys, 13 locales, source parity, plural/number formats, welcome/settings picker, detection, RTL, persistence, Security Center and protected user text: ok");
