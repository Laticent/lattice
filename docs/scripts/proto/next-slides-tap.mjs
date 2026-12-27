#!/usr/bin/env node
// PROTOTYPE, NOT SHIPPED. Times a tap on Next during startup on an emulated phone: today, with next-slides-bake.mjs's file
// fetched on the tap, and with it fetched at low priority once the app has mounted. The page code is injected, so the build
// is untouched. Usage: BASE=https://localhost:4437 DIST=<the served copy of dist> OUT=out.jsonl RUNS=12 node scripts/proto/next-slides-tap.mjs
import fs from 'node:fs';
import { createRequire } from 'node:module'; 

const { chromium } = createRequire(import.meta.url)('@playwright/test');
const RUNS=+process.env.RUNS||10, OUT=process.env.OUT, BASE=process.env.BASE, DIST=process.env.DIST;
const NET={fast:{latency:80,down:6*1048576/8},slow:{latency:150,down:1.6*1048576/8}};
const HASH=fs.readdirSync(`${DIST}/playground/v`).find(h=>fs.existsSync(`${DIST}/playground/v/${h}/studio-newcomer/light.rest.json`));
const URLR=`/playground/v/${HASH}/studio-newcomer/light.rest.json`;
function proto({how,url}){
 const L=window.__t={}; const now=()=>performance.now(); let n=1,file=null;
 const get=()=>file??=(L.asked=now(),fetch(url,{priority:how==='idle'?'low':'high'}).then(r=>r.ok?r.json():null).then(j=>{L.got=now();return j}).catch(()=>null));
 const q=(s)=>document.querySelector(s); const appNext=()=>[...document.querySelectorAll('[aria-label="Next slide"]')].find(e=>!e.closest('#studio-ssr-shell')&&e.getBoundingClientRect().width>0);
 const show=async(k)=>{const f=await get();const box=q('#ssr-slidebox');if(!f||k!==n||!box?.isConnected)return;const s=f.slides[k-2];const olds=[...box.querySelectorAll('iframe.ssr-saved-slide')];const old=olds.at(-1);if(!old)return;
  const w=box.getBoundingClientRect().width;const i=document.createElement('iframe');i.className='ssr-saved-slide next';i.setAttribute('sandbox','allow-same-origin');i.dataset.sig=old.dataset.sig;i.style.cssText=old.style.cssText;i.style.opacity='0';i.style.background=s.bg||'transparent';i.style.transform=`scale(${w/f.w})`;
  i.onload=()=>requestAnimationFrame(()=>i.contentDocument.fonts.ready.then(()=>requestAnimationFrame(()=>{if(k!==n){i.remove();return}i.style.opacity='1';})));i.srcdoc=s.html.replace('%CSS%',()=>f.css).replaceAll('%O%',location.origin).replace('%K%',String(100/w));box.append(i)};
 addEventListener('click',(e)=>{const b=e.target.closest?.('[aria-label="Next slide"]');if(!b)return;L.tap??=e.timeStamp;L.handled??=now();n++;if(how!=='none')show(n)},true);
 let last=0;new PerformanceObserver(l=>{for(const e of l.getEntries())if(!e.name.includes('.rest.json'))last=Math.max(last,e.responseEnd)}).observe({type:'resource',buffered:true});
 const live=()=>{const f=q('[aria-label="Live deck preview"] iframe.live');if(!f||f.style.opacity!=='1'||getComputedStyle(f.parentElement).opacity!=='1')return null;try{return f.contentDocument.querySelector('h1,h2')?.textContent??null}catch{return null}};
 const tick=()=>{const b=appNext();if(b&&!b.disabled&&!L.usable){const r=b.getBoundingClientRect();if(b.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)))L.usable=now()}
  if(document.querySelector('#studio-ssr-shell')?.dataset.handoff)L.mount??=now();
  const c=q('iframe.ssr-saved-slide.next');if(c&&getComputedStyle(c).opacity==='1')L.copy??=now();
  if(how==='idle'&&L.mount&&document.readyState==='complete'&&now()-last>300&&!file)get();
  const t=live();if(t&&!q('#studio-ssr-shell')){L.liveText=t;const want=L.tap?'Spend the evening':'You tell the story';if(t.startsWith(want))L.live??=now();else if(L.tap)L.wrong=t}
  requestAnimationFrame(tick)};requestAnimationFrame(tick);
}
const b=await chromium.launch();
const ARMS=[['none',1],['tap',1],['idle',1],['none',0],['idle',0]];
for(let run=0;run<RUNS;run++)for(const net of ['fast','slow'])for(let a=0;a<ARMS.length;a++){const [how,tap]=ARMS[(a+run)%ARMS.length];
 const ctx=await b.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,ignoreHTTPSErrors:true,serviceWorkers:'block',colorScheme:'light'});
 const p=await ctx.newPage();const c=await ctx.newCDPSession(p);await c.send('Network.enable');await c.send('Network.emulateNetworkConditions',{offline:false,latency:NET[net].latency,downloadThroughput:NET[net].down,uploadThroughput:NET[net].down});await c.send('Emulation.setCPUThrottlingRate',{rate:4});
 await p.addInitScript(proto,{how,url:URLR});const rec={run,net,how,tap};
 try{await p.goto(BASE+'/studio/',{waitUntil:'commit'});
 if(tap){await p.waitForFunction(()=>window.__t?.usable,null,{timeout:40000});const r=await p.evaluate(()=>{const b=[...document.querySelectorAll('[aria-label="Next slide"]')].find(e=>!e.closest('#studio-ssr-shell')&&e.getBoundingClientRect().width>0).getBoundingClientRect();return [b.x+b.width/2,b.y+b.height/2]});await p.touchscreen.tap(...r)}
 await p.waitForFunction(()=>window.__t?.live,null,{timeout:40000});}catch(e){rec.err=String(e).slice(0,90)}
 Object.assign(rec,await p.evaluate(()=>Object.fromEntries(Object.entries(window.__t).map(([k,v])=>[k,typeof v==='number'?Math.round(v):v]))));
 fs.appendFileSync(OUT,JSON.stringify(rec)+'\n');await ctx.close();}
await b.close();
