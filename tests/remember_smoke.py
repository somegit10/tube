# Headless smoke test for the Remember features (cards, warm-up, explain-it-back import, review, goal, backup nudge,
# shortcut, no horizontal overflow) on desktop and phone sizes.
# Run from the repo root:  python3 -m http.server 8765 &   then   python3 tests/remember_smoke.py mathtube   (and physicstube)
# Needs: pip install playwright && playwright install chromium   (or edit executable_path below to your Chrome).
import asyncio, json, sys
from playwright.async_api import async_playwright
SITE=sys.argv[1]
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch()
        out={"site":SITE}; errs=[]
        for mode,vp in [("desktop",{"width":1280,"height":900}),("phone",{"width":390,"height":844})]:
            ctx=await b.new_context(viewport=vp, is_mobile=mode=="phone", has_touch=mode=="phone")
            pg=await ctx.new_page()
            pg.on("pageerror",lambda e:errs.append(mode+":"+str(e)))
            base=f"http://localhost:8765/{SITE}/"
            await pg.goto(base); await pg.wait_for_selector(".side a",state="attached")
            # seed: a series video seen, two topic cards already reviewed & due, goal set, rlog for stickiness
            info=await pg.evaluate("""(()=>{
              const P=PL.find(p=>(p.kind==='series'||p.kind==='course')&&p.ids.length>3&&p.ids.every(id=>byId.has(id)));
              const v=byId.get(P.ids[0]); markSeen(v.id);
              const same=V.filter(x=>x.tp.length&&x.tp[0]===(v.tp[0]??-1)&&x.id!==v.id)[0]||V.find(x=>x.tp.length);
              const tv=v.tp.length?v:same;
              cards=[0,1].map(i=>({id:'w'+i,v:tv.id,q:'Warm Q'+i,a:'Warm A'+i,s:3,d:5,due:Date.now()-1,n:1,lapses:0,t:Date.now()}));saveCards();
              rlog=Array.from({length:8},(_,i)=>[Date.now()-i*1000,'w0',i<7?3:1,tv.ch]);store.set('rlog',rlog);
              backup={at:0,changes:40};store.set('backup',backup);
              const goalT=Object.keys(JSONV['paths.json']?JSONV['paths.json'].needs:{})[5]||TOP[3].id;
              goal=TOP.find(t=>t.id==='calculus'||t.id==='quantum-mechanics')?.id||TOP[3].id;store.set('goal',goal);
              return {series:P.title,first:v.title,watchVid:tv.id,goal};})()""")
            await pg.goto(base+"#/"); await pg.wait_for_selector(".goalbox .gitem",timeout=60000); await pg.wait_for_timeout(800)
            out[mode+"_home"]=" ".join((await pg.text_content(".goalbox")).split())[:260]
            await pg.screenshot(path=f"/tmp/{SITE}-{mode}-home.png")
            await pg.goto(base+"#/watch/"+info["watchVid"]); await pg.wait_for_selector("#warmupBox .warm",timeout=60000)
            out[mode+"_warm"]=" ".join((await pg.text_content("#warmupBox")).split())[:90]
            await pg.click("#wShow .pill"); await pg.click("[data-wg='3']"); await pg.wait_for_timeout(100)
            await pg.click("#wShow .pill"); await pg.click("[data-wg='4']"); await pg.wait_for_timeout(100)
            out[mode+"_warm_after"]=" ".join((await pg.text_content("#warmupBox")).split())[:60]
            # explain back: too short -> toast; long -> opens tab or copies
            await pg.fill("#noteText","short"); await pg.click("#explainBack")
            await pg.fill("#noteText","The main idea is that a linear map has special directions it only stretches, and finding them simplifies everything.")
            prompt=await pg.evaluate("explainPrompt(byId.get(location.hash.split('/')[2]), document.querySelector('#noteText').value)")
            out[mode+"_explain_prompt_ok"]= "Grade: 0" in prompt and "<<<" in prompt
            await pg.evaluate("document.querySelector('#rememberBox details').open=true")
            await pg.fill("#cardsPaste","Good start.\nGrade: 1\nQ: What is an eigenvector? || A: A direction only stretched by the map.")
            await pg.click("#cardsImport"); await pg.wait_for_timeout(200)
            out[mode+"_after_import"]=await pg.evaluate("[cards.length, selfcheck[location.hash.split('/')[2]], backup.changes]")
            await pg.screenshot(path=f"/tmp/{SITE}-{mode}-watch.png", full_page=True)
            await pg.goto(base+"#/review"); await pg.wait_for_selector(".review",timeout=60000)
            out[mode+"_review"]=" ".join((await pg.text_content(".review")).split())[:330]
            out[mode+"_nudge"]=await pg.evaluate("!!document.querySelector('#doBackup')")
            await pg.screenshot(path=f"/tmp/{SITE}-{mode}-review.png", full_page=True)
            await pg.goto(base+"#/path/"+info["goal"]+"?step=x"); await pg.wait_for_selector("#goalBtn",timeout=60000)
            out[mode+"_goalbtn"]=await pg.text_content("#goalBtn")
            await pg.goto(base+"#/"); await pg.wait_for_selector("#goalBox",state="attached")
            await pg.keyboard.press("r"); await pg.wait_for_timeout(300); out[mode+"_r_key"]=await pg.evaluate("location.hash")
            sw=await pg.evaluate("document.documentElement.scrollWidth"); out[mode+"_overflow_px"]=sw-vp["width"]
            await ctx.close()
        out["errors"]=errs
        print(json.dumps(out,indent=1)); await b.close()
asyncio.run(main())
