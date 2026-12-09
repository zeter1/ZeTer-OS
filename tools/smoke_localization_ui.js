"use strict";
// Optional real-browser layout fixture. No app bootstrap, native API or user state.
// Requires Playwright and a local Chromium executable.
const assert=require("node:assert/strict"), fs=require("node:fs"), path=require("node:path"), http=require("node:http");
const {chromium}=require("playwright");
const root=path.resolve(__dirname,"../app");
const out=path.resolve(__dirname,"../work/localization-ui-141");
const codes=["ru","en","es","pt","pl","de","fr","zh-CN","ja","ko","ar","cs","kk"];
const modules=["config","utils","asset-utils","localization-utils","system-settings-utils","visual-utils","settings-ui-utils","first-run-ui-utils"];
const mime={".css":"text/css",".js":"application/javascript",".svg":"image/svg+xml",".png":"image/png",".jpg":"image/jpeg",".webp":"image/webp",".woff2":"font/woff2"};
const server=http.createServer((req,res)=>{
 const url=new URL(req.url,"http://127.0.0.1");
 if(url.pathname==="/fixture") {res.setHeader("Content-Type","text/html; charset=utf-8");return res.end('<!doctype html><html lang="ru" dir="ltr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/css/style.css"></head><body></body></html>');}
 if(!/^\/(?:css|js\/core|assets)\/[a-zA-Z0-9_./-]+$/.test(url.pathname)) {res.writeHead(404);return res.end();}
 const file=path.resolve(root,"."+url.pathname);
 if(!file.startsWith(root+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile()||!fs.realpathSync(file).startsWith(fs.realpathSync(root)+path.sep)) {res.writeHead(404);return res.end();}
 res.setHeader("Content-Type",mime[path.extname(file)]||"application/octet-stream");res.end(fs.readFileSync(file));
});
(async()=>{
 fs.mkdirSync(out,{recursive:true});
 await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
 const origin="http://127.0.0.1:"+server.address().port;
 const executablePath=process.env.ZETER_TEST_BROWSER;
 let browser;
 const results=[];
 try {
  browser=await chromium.launch({executablePath,headless:true,args:["--disable-background-networking","--disable-sync","--no-first-run"]});
  for(const viewport of [{width:1440,height:900},{width:390,height:844},{width:320,height:568}]) {
   const context=await browser.newContext({viewport,serviceWorkers:"block"});
   await context.route("**/*",route=>route.request().url().startsWith(origin+"/")?route.continue():route.abort());
   const page=await context.newPage();
   const errors=[];page.on("pageerror",error=>errors.push(String(error)));
   await page.goto(origin+"/fixture");
   for(const name of modules)await page.addScriptTag({url:origin+"/js/core/"+name+".js"});
   for(const code of codes) {
    await page.evaluate(code=>{
     const l=window.ZETER_LOCALIZATION;l.setLanguage(code);
     document.body.replaceChildren();
     const dialog=document.createElement("dialog");dialog.className="first-run-screen";dialog.innerHTML=window.ZETER_FIRST_RUN_UI_UTILS.firstRunScreenHTML("4.0.141");document.body.append(dialog);dialog.showModal();
     const search=dialog.querySelector("[data-first-language-search]"),select=dialog.querySelector("[data-first-language]");
     search.addEventListener("input",()=>l.filterLanguageOptions(select,search.value));
    },code);
    const select=page.locator("[data-first-language]"),search=page.locator("[data-first-language-search]");
    assert.equal(await select.inputValue(),code);
    assert.equal(await select.locator("option").count(),13);
    await search.focus();await search.pressSequentially("Deutsch");
    assert.equal(await select.inputValue(),code);
    assert.equal(await select.locator('option[value="de"]').count(),1);
    assert.ok(await select.locator("option").count()<=2);
    await search.fill("");
    assert.equal(await select.locator("option").count(),13);
    const welcome=await page.evaluate(()=>{
     const d=document.querySelector(".first-run-screen"),s=d.querySelector("select"),b=s.getBoundingClientRect();
     return {lang:document.documentElement.lang,dir:document.documentElement.dir,clientWidth:d.clientWidth,scrollWidth:d.scrollWidth,selectWidth:b.width,left:b.left,right:b.right,viewport:innerWidth};
    });
    assert.equal(welcome.lang,code);assert.equal(welcome.dir,code==="ar"?"rtl":"ltr");
    await page.screenshot({path:path.join(out,"welcome-"+viewport.width+"-"+code+".png")});
    await page.evaluate(code=>{
     document.querySelector("dialog").close();document.body.replaceChildren();
     const root=document.createElement("div");root.className="settings";root.dataset.settingsRoot="";
     root.style.cssText="width:100%;height:100vh;overflow:auto";
     root.innerHTML=window.ZETER_SETTINGS_UI_UTILS.settingsAppHTML({activeSection:"language",systemSettings:window.ZETER_SYSTEM_SETTINGS_UTILS.normalizeSystemSettings({language:{locale:code}})});
     root.querySelectorAll("[data-settings-panel]").forEach(panel=>panel.hidden=panel.dataset.settingsPanel!=="language");
     document.body.append(root);
     const search=root.querySelector("[data-language-search]"),select=root.querySelector('[data-system-setting="language.locale"]');
     search.addEventListener("input",()=>window.ZETER_LOCALIZATION.filterLanguageOptions(select,search.value));
    },code);
    const setting=page.locator('[data-system-setting="language.locale"]');
    assert.equal(await setting.inputValue(),code);assert.equal(await setting.locator("option").count(),13);
    await page.locator("[data-language-search]").fill("Deutsch");assert.equal(await setting.inputValue(),code);
    assert.equal(await setting.locator('option[value="de"]').count(),1);
    await page.locator("[data-language-search]").fill("");
    const settings=await page.evaluate(()=>{
     const d=document.querySelector(".settings"),s=d.querySelector('[data-system-setting="language.locale"]'),b=s.getBoundingClientRect();
     return {clientWidth:d.clientWidth,scrollWidth:d.scrollWidth,selectWidth:b.width,left:b.left,right:b.right,viewport:innerWidth};
    });
    await page.screenshot({path:path.join(out,"settings-"+viewport.width+"-"+code+".png")});
    results.push({code,viewport:viewport.width,welcome,settings});
   }
   assert.deepEqual(errors,[]);
   await context.close();
  }
  fs.writeFileSync(path.join(out,"results.json"),JSON.stringify(results,null,2));
  const overflow=results.flatMap(r=>["welcome","settings"].filter(k=>{const m=r[k];return m.scrollWidth>m.clientWidth+2||m.left< -2||m.right>m.viewport+2||m.selectWidth<40;}).map(k=>({code:r.code,viewport:r.viewport,screen:k,...r[k]})));
  console.log("UI fixtures:",results.length,"locale/viewport combinations;",results.length*2,"screenshots; overflow:",JSON.stringify(overflow));
  if(overflow.length)process.exitCode=1;
 }finally{if(browser)await browser.close();await new Promise(resolve=>server.close(resolve));}
})().catch(error=>{console.error(error);process.exitCode=1;server.close();});
