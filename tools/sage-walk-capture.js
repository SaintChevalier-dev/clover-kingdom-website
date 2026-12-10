// node walkcap.js <port> <target d|e|github|sit|none> <view side|front|wide> <tag> [maxFrames=600] [query] [every=1] [W=640] [H=400]
// Virtual clock: every rendered frame advances exactly 1/30 s, so the capture is smooth even on the slow software renderer.
const { chromium } = require('playwright-core');
const [,, port='8769', target='github', view='side', tag='cap', maxF='600', q='', every='1', W='640', H='400'] = process.argv;
const OUT=`/workspace/valhalla-realism/round3/${tag}/`; require('fs').mkdirSync(OUT,{recursive:true});
(async()=>{
 const b=await chromium.launch({executablePath:'/usr/bin/google-chrome',args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
 const ctx=await b.newContext({viewport:{width:+W,height:+H}});
 await ctx.addInitScript(()=>{
   let vt=performance.now(); const realNow=performance.now.bind(performance); let manual=false; const q=[];
   performance.now=()=>manual?vt:(vt=realNow());
   const rRAF=window.requestAnimationFrame.bind(window);
   window.requestAnimationFrame=(cb)=>{ if(manual){q.push(cb);return q.length;} return rRAF((t)=>cb(performance.now())); };
   window.__vclock=(on)=>{manual=on;};
   window.__step=(n,ms)=>{ for(let i=0;i<n;i++){ vt+=ms; const cbs=q.splice(0); for(const cb of cbs) cb(vt);} return q.length; };
 });
 const p=await ctx.newPage(); const errs=[];
 p.on('pageerror',e=>errs.push('pageerror: '+e.message)); p.on('console',m=>{if(m.type()==='error'&&!/auth\.cloverkingdom|ERR_FAILED|401|lease/.test(m.text()))errs.push(m.text().slice(0,200))});
 await p.goto(`http://localhost:${port}/?start=stand&nofree=1&research=0&govern=0${q}`); await p.waitForFunction(()=>window.__CKW_WALK&&window.__CKW_SHELVE&&window.__CKW_SAGE3D.gait,null,{timeout:120000}); await p.waitForTimeout(5000);
 // switch to the virtual clock (rAF callbacks queue until we step)
 await p.evaluate(()=>{window.__vclock(true);});
 await p.waitForTimeout(300); await p.evaluate(()=>window.__step(1,33.333));
 await p.evaluate(()=>window.__step(30,33.333));
 await p.evaluate(()=>window.__CKW_SAGE3D.gait('start'));
 if (target==='sit') await p.evaluate(()=>window.__CKW_SAGE3D.rigDo('sit'));
 else if (target!=='none') await p.evaluate((t)=>window.__CKW_SHELVE(t,'Walk test'),target);
 const cam=async()=>{ await p.evaluate((view)=>{ const A=window.__CKW_SAGE3D, w=A.where(), g=A.gait(); if(window.__vy==null||g.speed>0.4) window.__vy=w.yaw; else { let d=w.yaw-window.__vy; while(d>Math.PI)d-=2*Math.PI; while(d<-Math.PI)d+=2*Math.PI; if(g.speed>0.15) window.__vy+=d*0.1; } const vy=window.__vy; const f=[Math.sin(vy),Math.cos(vy)], l=[f[1],-f[0]];
   if(view==='side') A.cam(w.x+l[0]*3.4, 0.95, w.z+l[1]*3.4, w.x, 0.8, w.z);
   else if(view==='cside'){ const cl=Math.hypot(w.x,w.z)||1, c=[-w.x/cl,-w.z/cl]; const sg=(l[0]*c[0]+l[1]*c[1])>=0?1:-1; let d=[sg*l[0]*2.4+c[0]*1.2, sg*l[1]*2.4+c[1]*1.2]; const dl=Math.hypot(d[0],d[1]); d=[d[0]/dl,d[1]/dl]; let cx=w.x+d[0]*3.4, cz=w.z+d[1]*3.4; const r=Math.hypot(cx,cz); if(r>4.7){cx*=4.7/r;cz*=4.7/r;} A.cam(cx,1.0,cz,w.x,0.82,w.z); }
   else if(view==='cfront'){ let sg=1; let cx=w.x+f[0]*3.5, cz=w.z+f[1]*3.5; if(Math.hypot(cx,cz)>4.6) sg=-1; cx=w.x+sg*f[0]*3.5; cz=w.z+sg*f[1]*3.5; const r=Math.hypot(cx,cz); if(r>4.7){cx*=4.7/r;cz*=4.7/r;} A.cam(cx,1.0,cz,w.x,0.82,w.z); }
   else if(view==='sideR') A.cam(w.x-l[0]*3.4, 0.95, w.z-l[1]*3.4, w.x, 0.8, w.z);
   else if(view==='front') A.cam(w.x+f[0]*3.6, 1.0, w.z+f[1]*3.6, w.x, 0.82, w.z);
   else if(view==='feet') A.cam(w.x+l[0]*1.6+f[0]*0.6, 0.45, w.z+l[1]*1.6+f[1]*0.6, w.x, 0.3, w.z);
   else A.cam(0.4, 2.6, 4.6, 0.3, 0.6, -0.5); }, view); };
 let n=0, idle=0, saw=false; const states=[];
 for(let i=0;i<+maxF;i++){
  await cam(); await p.evaluate(()=>window.__step(1,33.333));
  if(i % +every===0){ await p.screenshot({path:`${OUT}f${String(n).padStart(4,'0')}.png`}); n++; }
  const st=await p.evaluate(()=>{const s=window.__CKW_SHELF_STATE(), g=window.__CKW_SAGE3D.gait(); const B=(n)=>window.__CKW_SAGE3D.bone(n); return {ph:s.ph,mode:s.mode,done:s.done,sp:g.speed,m:g.m,steps:g.steps,settle:g.settle,gph:g.ph,x:s.x,z:s.z,yaw:s.yaw,lf:B('LeftFoot'),rf:B('RightFoot'),lt:B('LeftToe_End'),rt:B('RightToe_End'),lk:B('LeftLeg'),rk:B('RightLeg')};});
  states.push(st);
  if(i>40 && st.mode==='standing' && st.sp<0.02 && !st.settle && (target!=='sit')) { idle++; if(idle>20) break; } else idle=0;
  if(target==='sit' && st.mode==='seated' && i>60) { idle++; if(idle>30) break; }
 }
 const g=await p.evaluate(()=>window.__CKW_SAGE3D.gait('take'));
 require('fs').writeFileSync(OUT+'gait.json', JSON.stringify({states, log:g.log, g:{...g,log:undefined}}));
 console.log(tag,'frames',n,'last',JSON.stringify(states[states.length-1]),'errs',JSON.stringify(errs));
 await b.close();})();
