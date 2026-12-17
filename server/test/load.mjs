// 여러 명이 함께 있을 때의 부하 시험: npm run test:load  (시험용 서버를 스스로 띄웠다가 끈다)
// 방 3개를 20명씩 채우고 30초 동안 걷기·채팅·앉기를 하면서, 다른 사람들이 카드를 쓰고 읽고 초를 켠다.
// 내 컴퓨터의 서버라 실제 서버의 빠르기나 무료 한도는 알 수 없다. 신호가 빠지거나 끊기지 않는지, 요청을 얼마나 쓰는지 본다
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const dir = mkdtempSync(join(tmpdir(), 'starlight-load-')), PORT = 8802, BASE = `127.0.0.1:${PORT}`, ORIGIN = 'http://localhost:5183', SEC = 30, CAP = 20, ROOMS = 3;
const sleep = ms => new Promise(r => setTimeout(r, ms)), hex = n => Array.from(crypto.getRandomValues(new Uint8Array(n)), b => b.toString(16).padStart(2, '0')).join('');
const run = (...a) => new Promise((ok, no) => spawn('npx', ['wrangler', ...a, '--persist-to', dir], { stdio:'ignore', env:{ ...process.env, CI:'1' } }).on('exit', c => c ? no(new Error('wrangler ' + a[0])) : ok()));
const pct = (a, p) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.floor(s.length*p))] : 0; }, ms = a => `보통 ${pct(a, 0.5).toFixed(0)}ms, 느린 5% ${pct(a, 0.95).toFixed(0)}ms, 가장 느림 ${pct(a, 1).toFixed(0)}ms`;
let failed = 0, srv = null; const ok = (c, m) => { if (!c) failed++; console.log((c ? '  ok   ' : '  FAIL ') + m); };
const all = [], lag = [], sentAt = new Map(); let got = 0, want = 0, out = 0;
function join1(room){
  const c = { ws:new WebSocket(`ws://${BASE}/ws?room=${room}`, { headers:{ origin:ORIGIN } }), room, code:null, me:null, n:0 };
  c.send = m => { out++; c.ws.send(typeof m === 'string' ? m : JSON.stringify(m)); };
  c.ws.onopen = () => c.send({ t:'join', sid:hex(12), scarf:'gold', p:0, x:1, z:8, ry:3 });
  c.ws.onclose = e => { c.code = e.code; };
  c.ws.onmessage = e => { if (e.data === 'pong') return; const m = JSON.parse(e.data); if (m.t === 'welcome') c.me = m; else if (m.t === 'move'){ const t = sentAt.get(m.id + ':' + m.x); if (t){ got++; lag.push(performance.now() - t); } } };
  all.push(c); return c;
}
const post = (path, body) => fetch(`http://${BASE}${path}`, { method:'POST', headers:{ origin:ORIGIN, 'content-type':'application/json' }, body:JSON.stringify(body) });
try {
  await run('d1', 'migrations', 'apply', 'starlight-cards', '--local');
  srv = spawn('npx', ['wrangler', 'dev', '--port', PORT, '--persist-to', dir, '--var', 'SIGN_KEY:t', '--var', 'DEV:1', '--var', `ROOM_CAP:${CAP}`], { stdio:'ignore', detached:true });
  for (let i = 0; ; i++){ await sleep(400); try { if ((await fetch('http://' + BASE)).ok) break; } catch {} if (i > 80) throw new Error('서버가 뜨지 않음'); }
  console.log(`한꺼번에 입장 (${ROOMS*CAP}명)`); const t0 = performance.now(); for (let r = 1; r <= ROOMS; r++) for (let i = 0; i < CAP; i++) join1(r);
  while (all.some(c => !c.me && c.code === null) && performance.now() - t0 < 15000) await sleep(20);
  ok(all.every(c => c.me), `모두 들어옴 (${(performance.now() - t0).toFixed(0)}ms)`);
  const extra = join1(1); await sleep(1200); ok(extra.code === 4001, '21번째는 꽉 찼다고 안내'); all.pop();

  console.log(`${SEC}초 동안 걷기·채팅 + 카드`); let live = true; const http = [], codes = {};
  const note = async f => { const t = performance.now(); let s = 0; try { const r = await f(); s = r.status; await r.arrayBuffer(); } catch {} http.push(performance.now() - t); codes[s] = (codes[s] || 0) + 1; };
  const out0 = out, walkers = all.map(async (c, i) => { await sleep(Math.random()*2000); while (live){ c.n++; const x = +(((i*7 + c.n*13) % 2000)/100 - 9.5).toFixed(2); sentAt.set(c.me.id + ':' + x, performance.now()); want += CAP - 1; c.send({ t:'move', p:0, x, z:8, ry:3, to:[x, 5] }); if (c.n % 5 === 0) c.send({ t:'chat', text:'메리 크리스마스' }); if (c.n % 8 === 0) c.ws.send('ping'); await sleep(2500 + Math.random()*1500); } });
  const visitors = Array.from({ length:20 }, async () => { while (live){ const bid = hex(12); let id; await note(async () => { const r = await post('/card', { art:'tree', to:'너', msg:'따뜻한 겨울 보내', from:'나', tree:Math.random() < 0.3, bid }), j = await r.clone().json(); id = j.id; return r; }); if (id) for (let i = 0; i < 3 && live; i++) await note(() => fetch(`http://${BASE}/card/${id}`, { headers:{ origin:ORIGIN } })); await note(() => post('/candle', { bid })); await note(() => fetch(`http://${BASE}/tree`, { headers:{ origin:ORIGIN } })); await sleep(300); } });
  await sleep(SEC*1000); live = false; await Promise.all([...walkers, ...visitors]); await sleep(1000);
  ok(all.every(c => c.code === null), '끊긴 사람 없음'); ok(got >= want*0.999, `움직임 전달 ${got}/${want}`); ok(pct(lag, 0.95) < 250, '움직임: ' + ms(lag));
  const bad = Object.entries(codes).filter(([s]) => s !== '200' && s !== '429'); ok(!bad.length, `카드·초 요청 ${http.length}건, 응답 ${JSON.stringify(codes)} (429는 같은 주소에서 하루 횟수를 넘긴 것)`); ok(pct(http, 0.95) < 1000, '카드·초: ' + ms(http));
  const perHour = (out - out0)/(SEC/3600)/20; console.log(`  방 3개가 꽉 차서 계속 걷고 말하면 한 시간에 약 ${Math.round(perHour).toLocaleString('ko')}건(무료 하루 100,000건)`);
} catch (e){ failed++; console.error(e); } finally { all.forEach(c => { try { c.ws.close(); } catch {} }); if (srv) try { process.kill(-srv.pid, 'SIGTERM'); } catch {} await sleep(800); rmSync(dir, { recursive:true, force:true }); }
console.log(failed ? `실패 ${failed}` : '모두 통과'); process.exit(failed ? 1 : 0);
