// 방(실시간 접속) 확인. 시험용 서버를 스스로 띄웠다가 끈다: npm run test:room
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const dir = mkdtempSync(join(tmpdir(), 'starlight-')), PORT = 8800, BASE = `127.0.0.1:${PORT}`, ORIGIN = 'http://localhost:5183';
let failed = 0, n = 0; const ok = (c, m) => { n++; if (!c) failed++; console.log((c ? '  ok   ' : '  FAIL ') + m); }, sleep = ms => new Promise(r => setTimeout(r, ms));
const proc = spawn('npx', ['wrangler', 'dev', '--port', PORT, '--persist-to', dir, '--var', 'SIGN_KEY:t', '--var', 'DEV:1', '--var', 'ROOM_CAP:4', '--var', 'IDLE_SEC:4'], { stdio:'ignore', detached:true });
const sid = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), b => b.toString(16).padStart(2, '0')).join('');
const all = [];
function client(room = 1, origin = ORIGIN){
  const ws = new WebSocket(`ws://${BASE}/ws?room=${room}`, { headers:{ origin } }), box = [], c = { ws, box, code:null, send:m => ws.send(typeof m === 'string' ? m : JSON.stringify(m)),
    async next(t, ms = 1500){ const end = Date.now() + ms; while (Date.now() < end){ const i = box.findIndex(m => m.t === t); if (i >= 0) return box.splice(i, 1)[0]; await sleep(10); } return null; },
    async shut(ms = 2000){ const end = Date.now() + ms; while (Date.now() < end && c.code === null) await sleep(10); return c.code; } };
  ws.onmessage = e => box.push(e.data === 'pong' ? { t:'pong' } : JSON.parse(e.data)); ws.onclose = e => { c.code = e.code; }; ws.onerror = () => { c.err = true; };
  c.open = new Promise(r => { ws.onopen = () => r(true); ws.addEventListener('close', () => r(false)); }); all.push(c); return c;
}
const J = o => ({ t:'join', sid:sid(), scarf:'gold', p:0, x:1, z:8, ry:3, ...o });
async function enter(o, room){ const c = client(room); await c.open; c.send(J(o)); c.me = await c.next('welcome'); return c; }
try {
  for (let i = 0; ; i++){ await sleep(400); try { if ((await fetch('http://' + BASE)).ok) break; } catch {} if (i > 80) throw new Error('서버가 뜨지 않음'); }
  console.log('입장'); ok(!await client(1, 'https://evil.example').open, '다른 사이트 거절'); ok(!await client(4).open && !await client(0).open, '없는 방 거절');
  const a = await enter(), b = await enter({ scarf:'pole' }); ok(a.me && a.me.players.length === 0, '첫 입장'); ok(b.me.players.length === 1 && b.me.players[0].scarf === 'gold', '먼저 온 사람이 보임');
  const jb = await a.next('join'); ok(jb.p.id === b.me.id && jb.p.scarf === 'red', '새 사람 알림, 없는 목도리는 빨강'); ok(!JSON.stringify([jb, b.me]).includes('sid'), 'sid가 새지 않음'); ok(a.me.nick.join() !== b.me.nick.join(), '이름 안 겹침');
  const rooms = await (await fetch(`http://${BASE}/rooms`, { headers:{ origin:ORIGIN } })).json(); ok(rooms.cap === 4 && rooms.rooms.join() === '2,0,0', '방별 인원');

  console.log('움직임'); a.send({ t:'move', p:0, x:1, z:8, ry:3, to:[2, 5, 4, -9] }); const mv = await b.next('move'); ok(mv.id === a.me.id && mv.to.join() === '2,5,4,-9' && !mv.v, '길 전달');
  for (const bad of [{ x:99 }, { x:null }, { p:2 }, { to:[1] }, { to:[1, 999] }, { to:Array(40).fill(1) }, { to:[] }, { v:[9, 9] }, { v:['1', 0] }, { ry:1e9 }]) a.send({ t:'move', p:0, x:1, z:8, ry:3, ...bad });
  a.send({ t:'move', p:0, x:2, z:7, ry:1, v:[1, -1] }); const m2 = await b.next('move'); ok(m2.x === 2 && m2.v.join() === '1,-1' && !m2.to && !(await b.next('move', 300)), '이상한 값은 버리고 옳은 것만');
  await sleep(300); const c = await enter(); const pa = c.me.players.find(p => p.id === a.me.id); ok(pa.age >= 250 && pa.age < 3000 && pa.v, '걷는 중인 사람의 위치와 지난 시간');

  for (const scarf of ['pole', null, 'gold', 'green']) a.send({ t:'outfit', scarf }); const of = await b.next('outfit'); ok(of.id === a.me.id && of.scarf === 'green' && !await b.next('outfit', 300), '옷 바꾸기: 없는 색과 같은 색은 무시');

  console.log('자리'); a.send({ t:'seat', i:3 }); ok(!await b.next('seat', 300), '광장에서는 못 앉음');
  [a, b].forEach(x => x.send({ t:'move', p:1, x:0, z:5, ry:3 })); a.send({ t:'state', pose:'pray' }); ok(!await b.next('state', 300), '앉지 않고 기도 자세 안 됨');
  a.send({ t:'seat', i:3 }); ok((await b.next('seat')).i === 3, '앉기'); b.box.length = 0; b.send({ t:'seat', i:3 }); ok((await b.next('seat')).ok === false, '이미 앉은 자리 거절'); a.send({ t:'seat', i:28 }); a.send({ t:'seat', i:'1' });
  a.send({ t:'state', pose:'pray' }); ok((await b.next('state')).pose === 'pray', '기도 자세'); b.box.length = 0; a.send({ t:'move', p:1, x:0, z:5, ry:3 }); ok(!await b.next('move', 300), '앉아 있는 동안 이동 무시');
  a.send({ t:'unseat' }); ok((await b.next('seat')).i === null, '일어나기'); b.send({ t:'seat', i:3 }); ok((await a.next('seat')).i === 3, '빈 자리에 앉기');
  [a, c].forEach(x => { x.box.length = 0; }); a.send({ t:'move', p:1, x:0, z:5, ry:3 }); a.send({ t:'seat', i:9 }); c.send({ t:'move', p:1, x:0, z:5, ry:3 }); await sleep(100); c.send({ t:'seat', i:9 }); await sleep(400); ok(c.box.some(m => m.t === 'seat' && m.ok === false) && !a.box.some(m => m.t === 'seat'), '동시에 앉으면 한 명만');

  console.log('정원과 다시 들어오기'); const s = sid(), d = await enter({ sid:s, p:1, x:0, z:5 }); const e = client(); await e.open; e.send(J()); ok(await e.shut() === 4001, '5번째는 꽉 참');
  d.send({ t:'seat', i:20 }); await a.next('seat'); const d2 = await enter({ sid:s, p:1, x:0, z:5 }); ok(d2.me && await d.shut() === 4004, '같은 사람이 다시 오면 옛 접속을 치움'); d2.box.length = 0; d2.send({ t:'seat', i:20 }); ok(!await d2.next('seat', 300), '앉았던 자리에 다시 앉음');
  const oth = await enter({}, 2); ok(oth.me.players.length === 0, '다른 방은 따로');

  console.log('막아야 하는 것'); for (const [w, code, why] of [['{oops', 1007, '깨진 JSON'], ['null', 1007, 'null'], ['"x"'.padEnd(3000), 1009, '큰 메시지']]){ const x = client(2); await x.open; x.send(w); ok(await x.shut() === code, why + '이면 끊음'); }
  const bj = client(2); await bj.open; bj.send(J({ x:500 })); ok(await bj.shut() === 1007, '이상한 위치로 입장 거절'); const fl = await enter({}, 3); for (let i = 0; i < 70; i++) fl.send({ t:'state', pose:'stand' }); ok(await fl.shut() === 1008, '초당 30개 넘으면 끊음');

  console.log('나가기와 유령'); a.box.length = 0; b.ws.close(); ok((await a.next('leave')).id === b.me.id, '나가면 알림'); ok(await b.shut(1000) !== null, '닫기가 바로 끝남'); a.send({ t:'unseat' }); a.send({ t:'seat', i:3 }); ok(!(await a.next('seat', 300)), '나간 사람의 자리가 풀림');
  const t0 = Date.now(); while (Date.now() - t0 < 8500){ a.send('ping'); await sleep(1000); } ok(a.code === null && a.box.some(m => m.t === 'pong'), 'ping을 보내면 남아 있음'); ok(c.code === 4003 && d2.code === 4003, '조용한 접속은 내보냄');
  ok((await (await fetch(`http://${BASE}/rooms`, { headers:{ origin:ORIGIN } })).json()).rooms.join() === '1,0,0', '방이 비워짐');
} catch (e){ failed++; console.error(e); } finally { all.forEach(c => { try { c.ws.close(); } catch {} }); try { process.kill(-proc.pid, 'SIGTERM'); } catch {} await sleep(800); rmSync(dir, { recursive:true, force:true }); }
console.log(failed ? `실패 ${failed}/${n}` : `모두 통과 ${n}`); process.exit(failed ? 1 : 0);
