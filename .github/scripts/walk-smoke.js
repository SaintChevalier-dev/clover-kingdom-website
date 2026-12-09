// Walk smoke test: serve the repo (python3 -m http.server 8765) and run: node .github/scripts/walk-smoke.js http://localhost:8765/
// Software GL is slow (about 3 fps), so every check waits for the camera instead of a fixed time.
const { chromium } = require('playwright-core');
const URL = process.argv[2] || 'http://localhost:8765/';
const OUT = (process.env.OUT || require('os').tmpdir()) + '/';
const results = []; const ok = (n, c, d='') => { results.push([n, !!c, d]); console.log((c?'PASS ':'FAIL ')+n+' '+d); };
const ARGS = ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist'];
const until = async (p, fn, ms=15000) => { const t=Date.now(); while (Date.now()-t<ms) { const v=await st(p); if (fn(v)) return v; await p.waitForTimeout(150);} return await st(p); };
const st = (p) => p.evaluate(() => { const c = window.__CKW_SAGE3D.camera(); const d = new c.position.constructor(); c.getWorldDirection(d); return { x:c.position.x, y:c.position.y, z:c.position.z, dx:d.x, dz:d.z, dy:d.y, r:Math.hypot(c.position.x,c.position.z) }; });
(async () => {
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ARGS });
  const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
  const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type()==='error' && !/auth.cloverkingdom|ERR_FAILED/.test(m.text())) errs.push(m.text().slice(0,160)); });
  await p.goto(URL, { waitUntil: 'load' });
  await p.waitForFunction(() => window.__CKW_WALK && window.__CKW_SAGE3D, null, { timeout: 60000 });
  await p.waitForTimeout(6000);
  const info = await p.evaluate(() => window.__CKW_SAGE3D.walkInfo());
  console.log('walkInfo', JSON.stringify(info));
  const s0 = await st(p);
  ok('idle: camera untouched before any input', Math.abs(s0.x-0.4)<1e-6 && Math.abs(s0.z-4.8)<1e-6 && Math.abs(s0.y-1.7)<1e-6, JSON.stringify(s0));
  // 1 W walk for 2s
  await p.mouse.move(640, 300);
  await p.keyboard.down('w'); await until(p, v=>v.z<s0.z-2.0); await p.keyboard.up('w');
  await p.waitForTimeout(1500);
  const s1 = await st(p);
  ok('W moves forward (z decreases ~2-3 m)', s1.z < s0.z - 1.5 && s1.z > s0.z - 3.6, `z ${s0.z} -> ${s1.z.toFixed(2)}`);
  await p.screenshot({ path: OUT+'shot-walk-1-after-W.png' });
  // 2 keep walking into table: hold W 6s
  let minD = 99; 
  await p.keyboard.down('w');
  for (let i=0;i<60;i++){ await p.waitForTimeout(250); const s=await st(p); const o=info.table; const cx=(o.minX+o.maxX)/2, cz=(o.minZ+o.maxZ)/2; minD=Math.min(minD, Math.hypot(s.x-cx,s.z-cz)); }
  await p.keyboard.up('w');
  const tr = Math.max(info.table.maxX-info.table.minX, info.table.maxZ-info.table.minZ)/2;
  ok('table blocks: never inside table footprint', minD > tr, `closest ${minD.toFixed(2)} m, table radius ${tr.toFixed(2)}`);
  await p.screenshot({ path: OUT+'shot-walk-2-at-table.png' });
  // 3 turn with arrows + walk away backwards to wall
  await p.keyboard.down('s'); let maxR = 0;
  for (let i=0;i<60;i++){ await p.waitForTimeout(250); const s=await st(p); maxR=Math.max(maxR,s.r); }
  await p.keyboard.up('s');
  ok('wall blocks: stays inside hall (r <= 5.0)', maxR <= 5.001, `max radius ${maxR.toFixed(2)} m (stone wall is 5.6)`);
  // 4 strafe
  const a = await st(p); await p.keyboard.down('a'); const a2 = await until(p, v=>Math.hypot(v.x-a.x,v.z-a.z)>1.0); await p.keyboard.up('a');
  ok('A strafes (position changes sideways)', Math.hypot(a2.x-a.x, a2.z-a.z) > 0.8, `moved ${Math.hypot(a2.x-a.x,a2.z-a.z).toFixed(2)} m`);
  // 5 arrow turn
  const y0 = await st(p); await p.keyboard.down('ArrowRight'); const y1 = await until(p, v=>Math.abs(Math.atan2(v.dx,v.dz)-Math.atan2(y0.dx,y0.dz))>0.6); await p.keyboard.up('ArrowRight');
  ok('ArrowRight turns the view', Math.abs(Math.atan2(y1.dx,y1.dz)-Math.atan2(y0.dx,y0.dz))>0.5, '');
  // 6 drag look
  await p.keyboard.press('r'); const r0 = await until(p, v=>Math.abs(v.x-0.4)<0.05&&Math.abs(v.z-4.8)<0.05, 20000);
  ok('R returns to the start spot', Math.abs(r0.x-0.4)<0.05 && Math.abs(r0.z-4.8)<0.05, JSON.stringify([r0.x.toFixed(2), r0.z.toFixed(2)]));
  await p.mouse.move(300, 450); await p.mouse.down(); await p.mouse.move(420, 450, { steps: 8 }); await p.mouse.up();
  const d1 = await until(p, v=>Math.abs(Math.atan2(v.dx,v.dz)-Math.atan2(r0.dx,r0.dz))>0.2, 20000);
  ok('drag looks around (view turns, position same)', Math.abs(Math.atan2(d1.dx,d1.dz)-Math.atan2(r0.dx,r0.dz))>0.2 && Math.abs(d1.z-r0.z)<0.01, '');
  // 7 click to walk on floor (left foreground), start from reset
  await p.keyboard.press('r'); await until(p, v=>Math.abs(v.z-4.8)<0.05&&Math.abs(Math.atan2(v.dx,v.dz)-Math.atan2(r0.dx,r0.dz))<0.01, 20000);
  await p.mouse.click(260, 640); await p.waitForFunction(() => window.__CKW_WALK.state().path === 0, null, {timeout:40000}).catch(()=>{});
  await p.waitForTimeout(800); const c1 = await st(p);
  const wk = await p.evaluate(() => window.__CKW_WALK.state());
  ok('click floor walks there (moved, path finished)', Math.hypot(c1.x-0.4,c1.z-4.8) > 0.8 && wk.path === 0, JSON.stringify(wk));
  await p.screenshot({ path: OUT+'shot-walk-3-click-walk.png' });
  // 8 click on Sage keeps its own tap and does not walk
  await p.keyboard.press('r'); await until(p, v=>Math.abs(v.z-4.8)<0.05, 20000); await p.waitForTimeout(1500);
  const pk = await p.evaluate(() => ({ sage: window.__CKW_SAGE3D.walkPick(675, 380), floor: window.__CKW_SAGE3D.walkPick(260, 640) }));
  const before = await st(p);
  await p.mouse.click(675, 380); await p.waitForTimeout(4000);
  const after = await st(p); const wst = await p.evaluate(() => window.__CKW_WALK.state());
  ok('click on Sage is left to Sage (pick true, floor pick false, no walk started)', pk.sage === true && pk.floor === false && wst.path === 0 && Math.hypot(after.x-before.x, after.z-before.z) < 0.05, JSON.stringify(pk));
  // 9 typing guard
  const tb = await p.evaluate(() => { const i=document.createElement('input'); i.id='tst'; i.style.cssText='position:fixed;left:0;bottom:0;z-index:99'; document.body.appendChild(i); i.focus(); return true; });
  await p.waitForTimeout(1500); const t0 = await st(p); await p.keyboard.down('w'); await p.waitForTimeout(2500); await p.keyboard.up('w'); const t1 = await st(p);
  ok('typing in a field does not walk', Math.hypot(t1.x-t0.x,t1.z-t0.z) < 0.01, '');
  await p.evaluate(() => document.getElementById('tst').remove());
  // 10 UI present
  const ui = await p.evaluate(() => ({ login: !!document.getElementById('login-btn'), ess: !!document.getElementById('essence-tracks-btn'), edited: document.querySelector('.edited') && document.querySelector('.edited').textContent, clover: !!document.querySelector('#sage-book, .sage-crest, [id*=clover]') }));
  ok('Log in, Essence Tracks, Last edited still present', ui.login && ui.ess && /Dec 5, 2026/.test(ui.edited), JSON.stringify(ui));
  ok('no page errors', errs.length === 0, errs.join(' | '));
  await b.close();

  // Phone: touch + joystick
  const b2 = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ARGS });
  const ctx = await b2.newContext({ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2, userAgent: 'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36' });
  const m = await ctx.newPage(); const merrs=[]; m.on('pageerror', e => merrs.push(e.message));
  await m.goto(URL, { waitUntil: 'load' });
  await m.waitForFunction(() => window.__CKW_WALK, null, { timeout: 60000 }); await m.waitForTimeout(6000);
  const joyBox = await m.evaluate(() => { const j=document.querySelector('.ckw-walk-joy'); if(!j) return null; const r=j.getBoundingClientRect(); return {x:r.x,y:r.y,w:r.width,h:r.height, off: j.classList.contains('off')}; });
  ok('phone: thumb stick is shown', joyBox && !joyBox.off, JSON.stringify(joyBox));
  await m.screenshot({ path: OUT+'shot-phone-before.png' });
  const ms0 = await st(m);
  // drag joystick up using CDP touch
  const cdp = await ctx.newCDPSession(m);
  const cx = joyBox.x+joyBox.w/2, cy = joyBox.y+joyBox.h/2;
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: cx, y: cy, id: 1 }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: cx, y: cy-40, id: 1 }] });
  await m.waitForTimeout(2000);
  await m.screenshot({ path: OUT+'shot-phone-walking.png' });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await m.waitForTimeout(500);
  const ms1 = await st(m);
  ok('phone: stick pushes forward', ms1.z < ms0.z - 1.0, `z ${ms0.z.toFixed(2)} -> ${ms1.z.toFixed(2)}`);
  ok('phone: no page errors', merrs.length===0, merrs.join('|'));
  await b2.close();
  const failed = results.filter(r=>!r[1]).length; console.log(failed ? `${failed} FAILED` : 'ALL PASSED'); process.exit(failed?1:0);
})();
