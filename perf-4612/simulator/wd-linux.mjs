// A stand-in safaridriver for the rehearsal: Playwright's WebKit at iPhone size behind the few WebDriver calls the run makes. TURN=<file>: when it exists, the phone turns.
import {createRequire} from 'node:module';import http from 'node:http';import fs from 'node:fs';const pw=createRequire(process.env.REPO+'/docs/')('playwright');const srv=await pw.webkit.launchServer({});fs.writeFileSync(process.env.TURN+'.pid',String(srv.process().pid));
const b=await pw.webkit.connect(srv.wsEndpoint());let side=false;const V=()=>side?{width:874,height:320}:{width:402,height:778};const c=await b.newContext({viewport:V(),hasTouch:true,isMobile:true,serviceWorkers:'allow'});const p=await c.newPage();const T=process.env.TURN;
http.createServer(async(q,s)=>{let d='';for await(const x of q)d+=x;const a=d?JSON.parse(d):{};let val=null,code=200;try{
if(fs.existsSync(T)){fs.rmSync(T);side=!side;await p.setViewportSize(V());await p.waitForTimeout(500)}
if(q.url==='/status')val={ready:true};else if(q.url==='/session')val={sessionId:'s',capabilities:{platformName:'iOS',platformVersion:'stand-in',browserVersion:'stand-in'}};
else if(q.url.endsWith('/url'))await p.goto(a.url,{waitUntil:'load',timeout:170000});
else if(q.url.endsWith('/execute/sync'))val=await p.evaluate(([f,g])=>new Function(f).apply(null,g),[a.script,a.args]);
else if(q.url.endsWith('/execute/async'))val=await p.evaluate(([f,g])=>new Promise(r=>new Function(f).apply(null,[...g,r])),[a.script,a.args]);
else if(q.url.endsWith('/actions')&&q.method==='POST'){const m=a.actions[0].actions.find(x=>x.type==='pointerMove');await p.touchscreen.tap(m.x,m.y)}
else if(q.url.endsWith('/screenshot'))val=(await p.screenshot()).toString('base64')}catch(e){code=500;val={error:'javascript error',message:String(e)}}
s.writeHead(code,{'content-type':'application/json'});s.end(JSON.stringify({value:val??null}))}).listen(4444);
