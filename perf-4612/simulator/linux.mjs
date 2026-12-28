// The rehearsal: the same driver over Playwright's WebKit at iPhone size. node linux.mjs <repo> <main dist> <new dist> <out>
import {createRequire} from 'node:module';import fs from 'node:fs';import cp from 'node:child_process';import path from 'node:path';import {fileURLToPath} from 'node:url';
// WebKit on Linux reads /proc/meminfo to see whether memory is short: this process gets its own copy, and `warn` edits it.
if(!process.env.MEMINFO){const os=await import('node:os');const f=path.join(os.tmpdir(),`palettes-meminfo-${process.pid}`);fs.writeFileSync(f,fs.readFileSync('/proc/meminfo'));const r=cp.spawnSync('unshare',['--mount','--propagation','private','sh','-c','mount --bind "$MEMINFO" /proc/meminfo && exec "$@"','sh',process.execPath,...process.argv.slice(1)],{stdio:'inherit',env:{...process.env,MEMINFO:f}});fs.rmSync(f);process.exit(r.status??1)}
const warn=async()=>{const real=fs.readFileSync(process.env.MEMINFO,'utf8');fs.writeFileSync(process.env.MEMINFO,real.replace(/^MemAvailable:.*$/m,'MemAvailable:     200000 kB'));await new Promise(r=>setTimeout(r,12000));fs.writeFileSync(process.env.MEMINFO,real)};
const [root,mainDist,newDist,out]=process.argv.slice(2).map(x=>path.resolve(x));const here=path.dirname(fileURLToPath(import.meta.url));const D=createRequire(root+'/docs/');let pw;try{pw=D('playwright')}catch{pw=D('@playwright/test')}
fs.mkdirSync(out,{recursive:true});const V={width:402,height:778};let turned=false;const srv=await pw.webkit.launchServer({});const b=await pw.webkit.connect(srv.wsEndpoint());const c=await b.newContext({viewport:V,hasTouch:true,isMobile:true,serviceWorkers:'allow'});const p=await c.newPage();if(process.env.V)p.on('console',m=>m.type()==='error'&&console.log('   console',m.text().slice(0,200)));
const helper=fs.readFileSync(root+'/docs/scripts/ios-safari/show-editor.js','utf8')+'\n'+fs.readFileSync(here+'/palettes-page.js','utf8');
const js=s=>p.evaluate(s2=>new Function(s2)(),s);
const kids=()=>{const all=fs.readdirSync('/proc').filter(x=>/^\d+$/.test(x)),pp={};for(const q of all)try{pp[q]=fs.readFileSync(`/proc/${q}/stat`,'utf8').replace(/^.*\) /,'').split(' ')[1]}catch{}const o=[];const go=q=>{o.push(q);for(const r of all)if(pp[r]===String(q))go(r)};go(String(srv.process().pid));return o};
const {runAll}=await import('./palettes-driver.mjs');
const r=await runAll({js,call:(n,...a)=>p.evaluate(([src,n,a])=>{const f=new Function('n','a',src+'\nreturn globalThis[n](...a);');return f(n,a)},[helper,n,a]),
nav:u=>p.goto(u,{waitUntil:'load',timeout:120000}).then(()=>{},e=>{if(!/404/.test(String(e)))throw e}),tap:(x,y)=>p.touchscreen.tap(x,y),
sideways:async()=>{turned=true;await p.setViewportSize({width:874,height:320});await p.waitForTimeout(800);return{by:'the stand-in',notes:[]}},turnUp:async()=>{turned=false;await p.setViewportSize(V);await p.waitForTimeout(800)},
shot:n=>p.screenshot({path:`${out}/${n}.png`}),page:async n=>{const f=await p.screenshot();fs.writeFileSync(`${out}/${n}.png`,f);return f},warn,root,dist:{main:mainDist,new:newDist},out,
footprints:async()=>new Map(kids().map(q=>{try{const s=fs.readFileSync(`/proc/${q}/smaps_rollup`,'utf8');return[q,(+/^Private_Clean:\s+(\d+)/m.exec(s)[1]+ +/^Private_Dirty:\s+(\d+)/m.exec(s)[1])/1024]}catch{return[q,0]}}))});
await b.close();await srv.close();process.exit(r.ok?0:1);
