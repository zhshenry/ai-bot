import {createRequire} from "node:module";
import {mkdirSync,writeFileSync} from "node:fs";
import {resolve,join} from "node:path";
import assert from "node:assert/strict";

const {chromium}=createRequire(import.meta.url)("playwright");
const dir=resolve(".aibot-scratch/verify-evidence/rel029-chart-design");
mkdirSync(dir,{recursive:true});
const browser=await chromium.launch({executablePath:process.env.BROWSER_PATH,headless:true});
const reports=[],errors=[];
try {
  for(const [width,height,dark] of [[1180,910,false],[390,844,false],[340,800,true]]){
    for(const option of ["a","b","c"]){
      const page=await browser.newPage({viewport:{width,height},reducedMotion:"reduce"});
      page.on("pageerror",e=>errors.push(e.message));
      page.on("request",r=>{if(!r.url().startsWith("file:"))errors.push("External request")});
      await page.route(/^https?:/,route=>route.abort());
      await page.goto(new URL("index.html#"+option,import.meta.url).href);
      if(dark)await page.click("#theme");
      const bar=h=>page.locator("#plot button").nth(h-1);
      const value=()=>page.inputValue("#hours");
      const focus=selector=>page.evaluate(s=>document.activeElement.matches(s),selector);
      const checkWidth=async()=>assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      await checkWidth();
      assert.equal(await value(),"5");
      assert.equal(await page.textContent("#rate"),"42%");
      assert.equal(await page.textContent("#last"),"2");
      if(option==="a")await bar(6).hover();
      await page.screenshot({path:join(dir,option+"-"+width+".png"),fullPage:true});
      await bar(7).hover();
      assert.equal(await page.textContent("#preview"),"7 小时/天 · 2 天");
      assert.equal(await value(),"5");
      await page.mouse.move(0,0);
      await bar(3).focus();
      assert.equal(await page.textContent("#preview"),"3 小时/天 · 4 天");
      assert.equal(await value(),"5");
      await page.keyboard.press("Enter");
      if(option==="b"){
        await bar(6).click();
        assert.match(await page.textContent(".rowdiff"),/缩短2天/);
        assert.equal(await value(),"5");
        await page.click(".two button");
      }
      assert.equal(await value(),"3");
      assert.equal(await page.textContent("#days"),"4");
      assert.equal(await page.textContent("#last"),"3");
      if(option==="c"){
        await page.keyboard.press("Escape");
        assert(await focus(".resume"));
        await page.fill("textarea","保留这条草稿。");
        await page.click(".resume");
        assert(await focus(".back"));
      }else{
        await page.fill("textarea","保留这条草稿。");
        await page.click(".maximize");
        assert(await focus(".shrink"));
        await checkWidth();
        await page.keyboard.press("Escape");
        assert(await focus(".maximize"));
      }
      assert.equal(await value(),"3");
      await page.click(".draft");
      assert.match(await page.inputValue("textarea"),/^保留这条草稿。\n按每天工作 3 小时/);
      assert(await focus("textarea"));
      if(option==="c")await page.click(".resume");
      await page.click("#reset");
      assert.equal(await value(),"5");
      assert.equal(await page.textContent("#days"),"3");
      await checkWidth();
      await page.close();
      reports.push({option,width,height,dark});
    }
  }
  assert.deepEqual(errors,[]);
  const evidence={browser:browser.version(),reports,errors};
  writeFileSync(join(dir,"results.json"),JSON.stringify(evidence,null,2));
  console.log(JSON.stringify(evidence));
} finally {await browser.close()}
