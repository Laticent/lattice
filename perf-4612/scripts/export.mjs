// node export.mjs <engine> <port:name>… : five palettes opened, then the deck saved as a webpage and a player from Share; files are written.
import {createRequire} from 'node:module';import fs from 'node:fs';import crypto from 'node:crypto';
const D=createRequire('/home/user/feybon/docs/');let pw;try{pw=D('playwright')}catch{pw=D('@playwright/test')}
const [eng,...S]=process.argv.slice(2);const F='[aria-label="Live deck preview"] iframe.live';const b=await pw[eng].launch();
const deck=(p,t,m='light')=>`---\npalette: ${p}\ncolor-mode: ${m}\ntitle: Export check\n---\n\n<!-- @meta{layout=list-steps} -->\n\n## ${t}\n\n1. Scope\n   - Agree\n2. Build\n   - Ship\n\n---\n\n## Panes ${t}\n\n### Left\n\nOne.\n\n<!-- @meta{pane=list} -->\n\n### Right\n\n- two\n`;
const plain=(p,t)=>`---\npalette: ${p}\n---\n\n## ${t}\n\n- one\n`;
for(const s of S){const[port,name]=s.split(':');const c=await b.newContext({viewport:{width:1440,height:900},ignoreHTTPSErrors:true,acceptDownloads:true,serviceWorkers:'block'});const p=await c.newPage();
await p.addInitScript(()=>{localStorage.setItem('feybon-studio-settings',JSON.stringify({posture:'craft',editMode:'source'}));localStorage.setItem('feybon-studio-settings-tier','"advanced"')});
await p.goto(`https://localhost:${port}/studio/`);await p.waitForFunction(F=>document.querySelector(F)?.contentDocument?.querySelector('section')&&document.querySelector('.cm-content'),F,{timeout:90000});await p.waitForTimeout(4000);
const put=async(text,t)=>{await p.evaluate(async text=>{const el=document.querySelector('.cm-content');el.focus();document.execCommand('selectAll');await new Promise(r=>setTimeout(r,60));const ev=new Event('paste',{bubbles:true,cancelable:true}),dt=new DataTransfer();dt.setData('text/plain',text);Object.defineProperty(ev,'clipboardData',{value:dt});el.dispatchEvent(ev)},text);await p.waitForFunction(([F,t])=>document.querySelector(F)?.contentDocument?.querySelector('section')?.textContent.includes(t),[F,t],{timeout:20000}).catch(async e=>{await p.screenshot({path:"ex-fail.png"});throw new Error("no slide "+t)});await p.waitForTimeout(2500)};
for(const q of['cuoio','indaco','onyx','carta','laguna'])await put(plain(q,'Visit '+q),'Visit '+q);
for(const[q,m]of[['indaco','light'],['onyx','dark']]){await put(deck(q,'Export '+q,m),'Export '+q);
for(const[k,row,go]of JSON.parse(process.env.KINDS)){await p.getByRole('button',{name:"Share",exact:true}).click();const dlg=p.getByRole('dialog');await dlg.getByRole('button',{name:new RegExp(row)}).click();
const[d]=await Promise.all([p.waitForEvent('download',{timeout:180000}),go?dlg.getByRole('button',{name:new RegExp(go)}).click():0]);const f=`ex-${eng}-${name}-${q}-${k}`;await d.saveAs(f);const t=fs.readFileSync(f);console.log(f,t.length,crypto.createHash('md5').update(t).digest('hex'));await p.keyboard.press('Escape');await p.waitForTimeout(500);await p.keyboard.press('Escape');await p.waitForTimeout(1000)}}
await c.close()}await b.close();
