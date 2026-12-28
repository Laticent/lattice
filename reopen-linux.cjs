const pw=require('/home/user/feybon/docs/node_modules/playwright'),fs=require('fs'),cp=require('child_process');const D=process.argv[2];
(async()=>{for(;;){const srv=await pw.webkit.launchServer();const b=await pw.webkit.connect(srv.wsEndpoint());const p=await b.newPage({viewport:{width:1280,height:720}});await p.goto(process.argv[3]);
while(!fs.existsSync(D+'/reopen')){if(!fs.existsSync(D+'/live'))process.exit();await new Promise(r=>setTimeout(r,500))}
const n=fs.readFileSync(D+'/reopen','utf8');fs.rmSync(D+'/reopen');const pid=srv.process().pid;const all=cp.execSync('ps -eo pid=,ppid=,args=').toString().split('\n').map(l=>l.trim().split(/\s+/));const kids=[];const w=q=>all.forEach(x=>{if(x[1]==q){kids.push(x);w(x[0])}});w(pid);
for(const x of kids)if(/WPEWebProcess/.test(x.join(' ')))try{fs.writeFileSync(`${D}/stack-${n}.txt`,cp.execSync(`timeout 60 gdb -p ${x[0]} -batch -ex "thread apply all bt 24" 2>/dev/null | grep -E "^#|^Thread"`,{maxBuffer:1e8}))}catch{}
srv.process().kill('SIGKILL')}})()
