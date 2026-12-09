"use strict";
// Local isolated Chromium fixture; no app bootstrap, real data, native bridge, or service worker.
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),http=require("node:http");
const {chromium}=require("playwright");
const root=path.resolve(__dirname,"../app");
const out=path.resolve(process.env.ZETER_TEST_OUTPUT||path.join(__dirname,"../work/localization-security-ui-142"));
const codes=["ru","en","es","pt","pl","de","fr","zh-CN","ja","ko","ar","cs","kk"];
const modules=["config","utils","asset-utils","localization-utils","security-protection-utils","security-utils","security-ui-utils","dialog-utils"];
const mime={".css":"text/css",".js":"application/javascript",".svg":"image/svg+xml",".png":"image/png",".jpg":"image/jpeg",".webp":"image/webp",".woff2":"font/woff2"};
const server=http.createServer((req,res)=>{
 const url=new URL(req.url,"http://127.0.0.1");
 if(url.pathname==="/fixture"){res.setHeader("Content-Type","text/html; charset=utf-8");return res.end('<!doctype html><html lang="ru" dir="ltr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/css/style.css"></head><body></body></html>');}
 if(!/^\/(?:css|js\/core|assets)\/[a-zA-Z0-9_./-]+$/.test(url.pathname)){res.writeHead(404);return res.end();}
 const file=path.resolve(root,"."+url.pathname);
 if(!file.startsWith(root+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile()||!fs.realpathSync(file).startsWith(fs.realpathSync(root)+path.sep)){res.writeHead(404);return res.end();}
 res.setHeader("Content-Type",mime[path.extname(file)]||"application/octet-stream");res.end(fs.readFileSync(file));
});
(async()=>{
 fs.mkdirSync(out,{recursive:true});
 await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
 const origin="http://127.0.0.1:"+server.address().port;
 let browser;const results=[],issues=[];
 try{
  browser=await chromium.launch({executablePath:process.env.ZETER_TEST_BROWSER,headless:true,args:["--disable-background-networking","--disable-sync","--no-first-run"]});
  for(const viewport of [{width:1440,height:900},{width:1024,height:768},{width:760,height:720},{width:390,height:844},{width:320,height:568}]){
   const context=await browser.newContext({viewport,serviceWorkers:"block"});
   await context.route("**/*",route=>route.request().url().startsWith(origin+"/")?route.continue():route.abort());
   const page=await context.newPage(); const errors=[];
   page.on("pageerror",error=>errors.push(String(error)));
   await page.goto(origin+"/fixture");
   for(const name of modules)await page.addScriptTag({url:origin+"/js/core/"+name+".js"});
   for(const code of codes){
    const d=JSON.parse(fs.readFileSync(path.join(__dirname,"../locales",code+".json"),"utf8"));
    await page.evaluate(async code=>{
     const l=window.ZETER_LOCALIZATION,s=window.ZETER_SECURITY_UTILS,u=window.ZETER_SECURITY_UI_UTILS;
     l.setLanguage(code);
     const sentinel="Настройки / <literal> / ملف";
     const folder=await s.collectExternalSaveSnapshotModel({nativeMode:true,nativeInfo:{dataDir:sentinel}});
     const cleanup={legacyDeletedItems:1234,historyItems:2,restorePoints:3,legacyKeys:4,nativeFiles:5,reclaimBytes:6,estimatedBrowserBytes:7};
     const snap={meta:{lastIntegrityOutcome:"not_checked",journal:[{at:1700000000000,detail:sentinel,tone:"info"},{at:1700000000001,type:"integrity-fix",tone:"ok",title:"legacy fix",detail:"legacy detail",messageVersion:1,messageParams:{total:1234,name:sentinel}},{at:1700000000002,type:"cleanup",tone:"ok",title:"legacy cleanup",detail:"legacy detail",messageVersion:1,messageParams:{keys:2,caches:3,databases:4,freedBytes:2048}}]},risk:s.securityRiskFromPercent(80),restoreCount:2,externalSave:folder,cleanupPreview:cleanup};
     snap.status=s.securityStatusLabel(snap);snap.protection=s.securityProtectionReadiness(snap);
     window.fixture={calls:0,imports:0,checks:0,toasts:[],snap,before:JSON.stringify(snap),sentinel};
     const f=window.fixture;
     const dialogs=window.ZETER_DIALOG_UTILS.createDialogs(document);
     const resetState={settings:{theme:"fixture"},desktops:[],fs:{fixture:{name:sentinel}},security:{journal:[]}};
     const points=[];
     f.resetCalls=[];f.resetToasts=[];f.resetState=resetState;
     const runtime=u.createSecurityRuntimeController({
      getState:()=>resetState,cloneForBackup:v=>JSON.parse(JSON.stringify(v)),
      shouldUseNativeStorage:()=>true,localStorageRef:{removeItem:()=>{throw Error("forbidden storage write");}},
      saveState:async()=>{f.resetCalls.push("save");},
      exportBackup:async()=>{f.resetCalls.push("backup");return true;},
      loadNativeRestorePoints:async()=>({points:[...points]}),
      saveNativeRestorePoint:async p=>{f.resetCalls.push("point");points.push(p);},
      deleteNativeRestorePoint:async()=>{throw Error("forbidden prune");},
      clearNativeState:async()=>{throw Error("forbidden native clear");},
      clearExternalRuntimeState:()=>{throw Error("forbidden clear");},
      replaceStateFromRestore:()=>{throw Error("forbidden replace");},
      schedule:()=>{throw Error("forbidden reload");},
      confirmUser:dialogs.confirm,promptUser:dialogs.prompt,toast:(title,detail)=>f.resetToasts.push({title,detail}),
      documentRef:document,uid:()=>"fixture-reset-point",now:()=>1700000000000
     });
     const app=u.createSecurityCenterApp({document,resetOs:runtime.resetZeTerOsFromUi,toast:(title,detail)=>f.toasts.push({title,detail}),collectSecuritySnapshot:async()=>snap,collectCleanupPreview:async()=>cleanup,renderOptions:{bytesToHuman:n=>String(n)+" <bytes>"},exportBackup:async()=>{if(++f.calls===1)throw Error(sentinel);},openImport:async()=>{f.imports++;},runIntegrityCheck:async()=>{f.checks++;if(f.checks===1)return {...s.securityIntegritySummary([]),problems:[],checkedAt:1700000000000};const state={fs:{fixture:{id:"fixture",name:sentinel,parent:"../invalid"}},tasks:[{title:sentinel}],events:[]};const before=JSON.stringify(state);const result=await s.runSecurityIntegrityModel({state,readPrimaryStateRecord:async()=>({state}),now:()=>1700000000000});f.integrityUnchanged=before===JSON.stringify(state);return result;}});
     app.style.cssText="width:100%;height:100vh;overflow:auto;box-sizing:border-box";
     document.body.replaceChildren(app);
    },code);
    const app=page.locator(".security-center-app");
    await page.waitForFunction(()=>document.querySelector(".security-center-app")?.getAttribute("aria-busy")==="false");
    assert.equal(await page.locator("html").getAttribute("dir"),code==="ar"?"rtl":"ltr");
    const score=app.locator("[data-security-score]");
    assert.equal(await score.textContent(),"35 / 100");
    assert.equal(await score.evaluate(el=>getComputedStyle(el).direction),"ltr");
    const border=await app.locator("[data-security-banner]").evaluate(el=>({left:getComputedStyle(el).borderLeftWidth,right:getComputedStyle(el).borderRightWidth}));
    assert.equal(code==="ar"?border.right:border.left,"3px");
    assert.equal(code==="ar"?border.left:border.right,"1px");
    assert.equal(await app.locator("[data-security-main-badge]").textContent(),d["security.protection.bad"]);
    const panels=[];
    for(const view of ["overview","backups","storage","maintenance"]){
     await app.locator('[data-security-view="'+view+'"]').click();
     const panel=app.locator('[data-security-panel="'+view+'"]');
     assert.ok(await panel.isVisible());assert.equal(await app.locator('[data-security-view="'+view+'"]').getAttribute("aria-pressed"),"true");
     if(view==="storage"){
      const folder=panel.locator("[data-security-folder-status]");
      assert.equal(await folder.locator("b").textContent(),d["security.folder.native_ready"]);
      assert.equal(await folder.locator("span").textContent(),d["security.folder.native_detail"].replace("{path}","Настройки / <literal> / ملف"));
      assert.equal(await folder.locator("literal").count(),0);
     }
     if(view==="maintenance"){
      const cleanup=panel.locator("[data-security-cleanup-summary]");
      await cleanup.locator("b").waitFor();
      assert.equal(await cleanup.locator("b").textContent(),d["security.cleanup.heading"]);
      const expected=await page.evaluate(()=>window.ZETER_LOCALIZATION.t("security.cleanup.summary",{deleted:window.ZETER_LOCALIZATION.formatNumber(1234),history:window.ZETER_LOCALIZATION.formatNumber(2),points:window.ZETER_LOCALIZATION.formatNumber(3),keys:window.ZETER_LOCALIZATION.formatNumber(4),files:window.ZETER_LOCALIZATION.formatNumber(5),size:"13 <bytes>"}));
      assert.equal(await cleanup.locator("span").textContent(),expected);
      assert.equal(await cleanup.locator("bytes").count(),0);
      const journal=panel.locator("[data-security-journal]");
      assert.equal(await journal.locator("b").first().textContent(),d["security.journal.event"]);
      assert.equal(await journal.locator("small").first().textContent(),"Настройки / <literal> / ملف");
      const fixDetail=await page.evaluate(()=>window.ZETER_LOCALIZATION.t("security.journal.integrity_fix_detail",{total:window.ZETER_LOCALIZATION.formatNumber(1234),name:window.fixture.sentinel}));
      assert.equal(await journal.locator("b").nth(1).textContent(),d["security.journal.integrity_fix"]);
      assert.equal(await journal.locator("small").nth(1).textContent(),fixDetail);
      assert.equal(await journal.locator("b").nth(2).textContent(),d["security.journal.cleanup_done"]);
      const cleanupDetail=await page.evaluate(()=>{const l=window.ZETER_LOCALIZATION;return l.t("security.cleanup.result",{keys:l.formatNumber(2),caches:l.formatNumber(3),databases:l.formatNumber(4),size:new Intl.NumberFormat(l.language(),{style:"unit",unit:"kilobyte",unitDisplay:"short",minimumFractionDigits:1,maximumFractionDigits:1}).format(2)});});
      assert.equal(await journal.locator("small").nth(2).textContent(),cleanupDetail);
      const date=await page.evaluate(()=>new Date(1700000000000).toLocaleString(window.ZETER_LOCALIZATION.language(),{calendar:"gregory"}));
      assert.equal(await journal.locator("time").first().textContent(),date);
      assert.equal(await journal.locator("literal").count(),0);
     }
     const geometry=await panel.evaluate(p=>{const a=p.closest(".security-center-app");return {panelWidth:p.clientWidth,panelScroll:p.scrollWidth,appWidth:a.clientWidth,appScroll:a.scrollWidth};});
     panels.push({view,...geometry});
     if(geometry.panelScroll>geometry.panelWidth+2||geometry.appScroll>geometry.appWidth+2)issues.push({code,width:viewport.width,view,...geometry});
     if(view==="overview")await page.screenshot({path:path.join(out,code+"-"+viewport.width+"-"+view+".png")});
     if(view!=="overview")await panel.screenshot({path:path.join(out,code+"-"+viewport.width+"-"+view+".png")});
    }
    await app.locator('[data-security-view="backups"]').click();
    const backup=app.locator('[data-security-panel="backups"] [data-security-backup]');
    assert.equal(await backup.textContent(),d["security.backups.download"]);
    await backup.click();
    await page.waitForFunction(()=>window.fixture.calls===1&&document.querySelector(".security-center-app").getAttribute("aria-busy")==="false");
    const error=await app.locator("[data-security-operation]").textContent();
    assert.equal(error,d["security.operation.failed"].replace("{error}","Настройки / <literal> / ملف"));
    assert.equal(await app.locator("[data-security-operation] literal").count(),0);
    await backup.click();
    await page.waitForFunction(()=>window.fixture.calls===2&&document.querySelector(".security-center-app").getAttribute("aria-busy")==="false");
    assert.ok(await app.locator("[data-security-operation]").isHidden());
    await app.locator("[data-security-import]").click();
    await page.waitForFunction(()=>window.fixture.imports===1&&document.querySelector(".security-center-app").getAttribute("aria-busy")==="false");
    await app.locator('[data-security-view="overview"]').click();
    await app.locator("[data-security-check]").click();
    await page.waitForFunction(()=>window.fixture.checks===1&&document.querySelector(".security-center-app").getAttribute("aria-busy")==="false");
    assert.ok((await app.locator("[data-security-check-result]").textContent()).includes(d["security.check.success"]));
    assert.deepEqual(await page.evaluate(()=>window.fixture.toasts.at(-1)),{title:d["security.operation.check_completed_title"],detail:d["security.operation.check_no_errors"]});
    await app.locator("[data-security-check]").click();
    await page.waitForFunction(()=>window.fixture.checks===2&&document.querySelector(".security-center-app").getAttribute("aria-busy")==="false");
    const result=app.locator("[data-security-check-result]");
    const expectedToast=await page.evaluate(()=>({title:window.ZETER_LOCALIZATION.t("security.operation.check_completed_title"),detail:window.ZETER_LOCALIZATION.t("security.operation.check_count",{total:window.ZETER_LOCALIZATION.formatNumber(document.querySelectorAll("[data-security-check-result] li").length)})}));
    assert.deepEqual(await page.evaluate(()=>window.fixture.toasts.at(-1)),expectedToast);
    const expectedTask=d["security.integrity.task_missing_id"].replace("{scope}",d["security.integrity.scope_tasks"]).replace("{title}","Настройки / <literal> / ملف");
    const expectedParent=d["security.integrity.fs_unsafe_parent"].replace("{name}","Настройки / <literal> / ملف");
    assert.ok((await result.locator("li span").allTextContents()).includes(expectedTask));
    assert.ok((await result.locator("li span").allTextContents()).includes(expectedParent));
    assert.equal(await result.locator("literal").count(),0);
    assert.ok(await page.evaluate(()=>window.fixture.integrityUnchanged));
    const integrityGeometry=await result.evaluate(p=>({width:p.clientWidth,scroll:p.scrollWidth}));
    if(integrityGeometry.scroll>integrityGeometry.width+2)issues.push({code,width:viewport.width,view:"integrity",...integrityGeometry});
    await result.screenshot({path:path.join(out,code+"-"+viewport.width+"-integrity.png")});
    await app.locator('[data-security-view="maintenance"]').click();
    const zone=app.locator(".security-danger-zone");
    await zone.locator("summary").click();
    const dialog=page.locator("dialog.zeter-dialog");
    const resetButton=zone.locator("[data-security-reset]");
    const resetScope=zone.locator("[data-security-reset-scope]");
    for(const scope of ["settings","workspace","full"]){
     await resetScope.selectOption(scope);
     await resetButton.click();
     await dialog.waitFor({state:"visible"});
     assert.equal(await dialog.locator("#zeter-dialog-message").textContent(),d["security.reset.confirm_prepare"].replace("{scope}",d["security.reset.scope_"+scope]));
     const geo=await dialog.evaluate(e=>({width:e.clientWidth,scroll:e.scrollWidth,rect:e.getBoundingClientRect().toJSON()}));
     if(geo.scroll>geo.width+2||geo.rect.left<0||geo.rect.right>viewport.width+1)issues.push({code,width:viewport.width,view:"reset-"+scope,...geo});
     assert.equal(await dialog.locator("[data-dialog-cancel]").evaluate(el=>document.activeElement===el),true);
     await dialog.screenshot({path:path.join(out,code+"-"+viewport.width+"-reset-"+scope+".png")});
     if(scope==="full"){
      await dialog.locator("[data-dialog-submit]").click();
      await dialog.locator("input").waitFor({state:"visible"});
      assert.equal(await dialog.locator("#zeter-dialog-message").textContent(),d["security.reset.confirm_full"]);
     assert.equal(await dialog.locator("#zeter-dialog-title").textContent(),d["security.reset.token_title"]);
     assert.equal(await dialog.locator("[data-dialog-submit]").textContent(),d["security.reset.token_action"]);
     assert.equal(await dialog.getAttribute("data-danger"),"");
      assert.ok((await dialog.locator("#zeter-dialog-message").textContent()).includes("СБРОС"));
      const promptGeo=await dialog.evaluate(e=>({width:e.clientWidth,scroll:e.scrollWidth,rect:e.getBoundingClientRect().toJSON()}));
      if(promptGeo.scroll>promptGeo.width+2||promptGeo.rect.left<0||promptGeo.rect.right>viewport.width+1)issues.push({code,width:viewport.width,view:"reset-token",...promptGeo});
      await dialog.screenshot({path:path.join(out,code+"-"+viewport.width+"-reset-token.png")});
      await dialog.locator("input").fill("RESET");
      await dialog.locator("[data-dialog-submit]").click();
      await dialog.waitFor({state:"hidden"});
      assert.deepEqual(await page.evaluate(()=>window.fixture.resetToasts.at(-1)),{title:d["security.reset.cancelled"],detail:d["security.reset.cancelled_detail"]});
     }else{
      await page.keyboard.press("Escape");
      await dialog.waitFor({state:"hidden"});
      assert.deepEqual(await page.evaluate(()=>window.fixture.resetCalls),[]);
     }
     await page.waitForFunction(()=>document.querySelector(".security-center-app").getAttribute("aria-busy")==="false");
    }
    assert.deepEqual(await page.evaluate(()=>window.fixture.resetCalls),["backup","save","point","save"]);
    assert.equal(await page.evaluate(()=>window.fixture.resetState.fs.fixture.name), "Настройки / <literal> / ملف");
    assert.ok(await page.evaluate(()=>JSON.stringify(window.fixture.snap)===window.fixture.before));
    assert.deepEqual(errors,[]);
    results.push({code,width:viewport.width,panels,backupFailureRetry:true,importDispatch:true,integrity:true,dynamicIntegrity:true,integrityGeometry,folderStatus:true,cleanupEstimate:true,journal:true,versionedJournal:true,checkToasts:true,unchangedSnapshot:true,resetDialogs:true});
   }
   await context.close();
  }
  assert.deepEqual(issues,[],"horizontal overflow");
 }finally{
  fs.writeFileSync(path.join(out,"results.json"),JSON.stringify({results,issues},null,2));
  if(browser)await browser.close();await new Promise(resolve=>server.close(resolve));
 }
 console.log("Security browser fixture:",results.length,"locale/viewport cases;",results.length*4,"panel visits; failure/retry/import/check; no overflow");
})().catch(err=>{console.error(err);process.exitCode=1;});
