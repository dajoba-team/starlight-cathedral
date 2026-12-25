// 방(실시간 접속) 확인. 시험용 서버를 스스로 띄웠다가 끈다: npm run test:room
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const dir = mkdtempSync(join(tmpdir(), 'starlight-')), PORT = 8800, BASE = `127.0.0.1:${PORT}`, ORIGIN = 'http://localhost:5183';
let failed = 0, n = 0; const ok = (c, m) => { n++; if (!c) failed++; console.log((c ? '  ok   ' : '  FAIL ') + m); }, sleep = ms => new Promise(r => setTimeout(r, ms));
const serve = (port, ...vars) => spawn('npx', ['wrangler', 'dev', '--port', port, '--persist-to', join(dir, String(port)), ...['SIGN_KEY:t', 'DEV:1', 'ROOM_CAP:4', 'IDLE_SEC:4', ...vars].flatMap(v => ['--var', v])], { stdio:'ignore', detached:true });
const up = async port => { for (let i = 0; ; i++){ await sleep(400); try { if ((await fetch('http://127.0.0.1:' + port)).ok) return; } catch {} if (i > 80) throw new Error('서버가 뜨지 않음'); } };
const procs = [serve(PORT)];
const sid = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), b => b.toString(16).padStart(2, '0')).join('');
const all = [];
function client(room = 1, origin = ORIGIN, base = BASE){
  const ws = new WebSocket(`ws://${base}/ws?room=${room}`, { headers:{ origin } }), box = [], c = { ws, box, code:null, send:m => ws.send(typeof m === 'string' ? m : JSON.stringify(m)),
    async next(t, ms = 1500){ const end = Date.now() + ms; while (Date.now() < end){ const i = box.findIndex(m => m.t === t); if (i >= 0) return box.splice(i, 1)[0]; await sleep(10); } return null; },
    async shut(ms = 2000){ const end = Date.now() + ms; while (Date.now() < end && c.code === null) await sleep(10); return c.code; } };
  ws.onmessage = e => box.push(e.data === 'pong' ? { t:'pong' } : JSON.parse(e.data)); ws.onclose = e => { c.code = e.code; }; ws.onerror = () => { c.err = true; };
  c.open = new Promise(r => { ws.onopen = () => r(true); ws.addEventListener('close', () => r(false)); }); all.push(c); return c;
}
const J = o => ({ t:'join', sid:sid(), scarf:'gold', p:0, x:1, z:8, ry:3, ...o });
async function enter(o, room){ const c = client(room); await c.open; c.send(J(o)); c.me = await c.next('welcome'); return c; }
try {
  await up(PORT);
  console.log('입장'); ok(!await client(1, 'https://evil.example').open, '다른 사이트 거절'); ok(!await client(4).open && !await client(0).open, '없는 방 거절');
  const a = await enter(), b = await enter({ scarf:'pole' }); ok(a.me && a.me.players.length === 0, '첫 입장'); ok(b.me.players.length === 1 && b.me.players[0].scarf === 'gold', '먼저 온 사람이 보임');
  const jb = await a.next('join'); ok(jb.p.id === b.me.id && jb.p.scarf === 'red', '새 사람 알림, 없는 목도리는 빨강'); ok(jb.p.body === 'girl' && b.me.players[0].body === 'girl', '모습을 안 보내면 여자'); ok(!JSON.stringify([jb, b.me]).includes('sid'), 'sid가 새지 않음'); ok(a.me.nick.join() !== b.me.nick.join(), '이름 안 겹침');
  const rooms = await (await fetch(`http://${BASE}/rooms`, { headers:{ origin:ORIGIN } })).json(); ok(rooms.cap === 4 && rooms.rooms.join() === '2,0,0', '방별 인원');

  console.log('움직임'); a.send({ t:'move', p:0, x:1, z:8, ry:3, to:[2, 5, 4, -9] }); const mv = await b.next('move'); ok(mv.id === a.me.id && mv.to.join() === '2,5,4,-9' && !mv.v, '길 전달');
  for (const bad of [{ x:99 }, { x:null }, { p:2 }, { to:[1] }, { to:[1, 999] }, { to:Array(40).fill(1) }, { to:[] }, { v:[9, 9] }, { v:['1', 0] }, { ry:1e9 }]) a.send({ t:'move', p:0, x:1, z:8, ry:3, ...bad });
  a.send({ t:'move', p:0, x:2, z:7, ry:1, v:[1, -1] }); const m2 = await b.next('move'); ok(m2.x === 2 && m2.v.join() === '1,-1' && !m2.to && !(await b.next('move', 300)), '이상한 값은 버리고 옳은 것만');
  await sleep(300); const c = await enter(); const pa = c.me.players.find(p => p.id === a.me.id); ok(pa.age >= 250 && pa.age < 3000 && pa.v, '걷는 중인 사람의 위치와 지난 시간');

  for (const scarf of ['pole', null, 'gold', 'green']) a.send({ t:'outfit', scarf }); const of = await b.next('outfit'); ok(of.id === a.me.id && of.scarf === 'green' && !await b.next('outfit', 300), '옷 바꾸기: 없는 색과 같은 색은 무시');
  a.send({ t:'outfit', scarf:'green', body:'boy' }); const ob = await b.next('outfit'); ok(ob.body === 'boy' && ob.scarf === 'green', '모습 바꾸기: 남자');
  for (const body of ['robot', undefined]) a.send({ t:'outfit', scarf:'green', body }); ok(!await b.next('outfit', 300), '모습: 없는 값과 빠진 값은 그대로');

  console.log('종'); a.send({ t:'bell' }); ok(!await b.next('bell', 300), '종루 밖에서는 못 침');
  a.send({ t:'move', p:0, x:13, z:-13.6, ry:0 }); await b.next('move'); a.send({ t:'bell' }); const bl = await b.next('bell'), bc = await c.next('bell'); ok(bl && bl.id === a.me.id && bc, '종루에서 치면 방 모두에게');
  a.send({ t:'bell' }); ok(!await b.next('bell', 300), '2.5초에 한 번'); a.send({ t:'move', p:0, x:1, z:8, ry:3 }); await b.next('move');
  console.log('얼음 낚시'); a.send({ t:'state', pose:'fish' }); ok(!await b.next('state', 300), '낚시터 밖에서는 낚시 자세 안 됨');
  a.send({ t:'move', p:0, x:-1.8, z:-45.4, ry:3 }); await b.next('move'); a.send({ t:'state', pose:'fish' }); ok((await b.next('state')).pose === 'fish', '낚시터에서 낚시 자세');
  a.send({ t:'state', pose:'stand' }); await b.next('state'); a.send({ t:'move', p:0, x:1, z:8, ry:3 }); await b.next('move');
  console.log('차 타기'); [b, c].forEach(x => x.send('ping')); a.send({ t:'ride', d:0 }); ok(!await b.next('ride', 300), '정류장에서 멀면 못 탐');
  a.send({ t:'move', p:0, x:9, z:92, ry:0 }); await b.next('move'); for (const d of [2, '0', null]) a.send({ t:'ride', d }); ok(!await b.next('ride', 300), '없는 정류장은 무시');
  a.send({ t:'ride', d:0 }); const rd = await b.next('ride'), rc = await c.next('ride'); ok(rd && rd.id === a.me.id && rd.d === 0 && rc, '마을 정류장에서 타면 방 모두에게');
  a.send({ t:'ride', d:0 }); ok(!await b.next('ride', 300), '가는 동안 다시 못 탐');
  { const e = await enter(), pa = e.me.players.find(p => p.id === a.me.id); ok(pa.x === 5.3 && pa.z === 341, '새로 온 사람에게는 내린 곳에 보임'); e.ws.close(); await b.next('leave'); await c.next('leave'); }
  [b, c].forEach(x => x.send('ping')); a.send({ t:'move', p:0, x:1, z:8, ry:3 }); await b.next('move');
  console.log('채팅'); a.send({ t:'chat', text:'  안녕\n하세요\u202e  ' }); const ch = await b.next('chat'); ok(a.me.chat === true && ch.id === a.me.id && ch.text === '안녕 하세요', '광장 사람에게 전달, 줄바꿈과 숨은 글자 정리');
  a.send({ t:'chat', text:'또' }); ok((await a.next('chat')).why === 'fast' && !await b.next('chat', 200), '1초에 하나'); await sleep(1100);
  a.send({ t:'chat', text:'이 새끼야' }); ok((await a.next('chat')).why === 'word', '나쁜 말 거절'); a.send({ t:'chat', text:'abc.com 와' }); ok((await a.next('chat')).why === 'link', '링크 거절');
  a.send({ t:'chat', text:'🎄'.repeat(80) }); ok([...(await b.next('chat')).text].length === 60, '60자까지'); a.send({ t:'chat', text:{} }); a.send({ t:'chat', text:'   ' });
  c.send({ t:'move', p:1, x:0, z:5, ry:3 }); await sleep(1200); c.box.length = 0; a.send({ t:'chat', text:'밖이에요' }); ok(await b.next('chat') && !await c.next('chat', 300), '성당 안에는 안 들림'); b.box.length = 0; c.send({ t:'chat', text:'안이에요' }); ok(!await b.next('chat', 300), '성당 안에서는 못 보냄');

  console.log('자리'); a.send({ t:'seat', i:3 }); ok(!await b.next('seat', 300), '광장에서는 못 앉음');
  [a, b].forEach(x => x.send({ t:'move', p:1, x:0, z:5, ry:3 })); a.send({ t:'state', pose:'pray' }); ok(!await b.next('state', 300), '앉지 않고 기도 자세 안 됨');
  a.send({ t:'seat', i:3 }); ok((await b.next('seat')).i === 3, '앉기'); b.box.length = 0; b.send({ t:'seat', i:3 }); ok((await b.next('seat')).ok === false, '이미 앉은 자리 거절'); a.send({ t:'seat', i:20 }); a.send({ t:'seat', i:'1' });
  a.send({ t:'state', pose:'pray' }); ok((await b.next('state')).pose === 'pray', '기도 자세'); b.box.length = 0; a.send({ t:'move', p:1, x:0, z:5, ry:3 }); ok(!await b.next('move', 300), '앉아 있는 동안 이동 무시');
  a.send({ t:'unseat' }); ok((await b.next('seat')).i === null, '일어나기'); b.send({ t:'seat', i:3 }); ok((await a.next('seat')).i === 3, '빈 자리에 앉기');
  [a, c].forEach(x => { x.box.length = 0; }); a.send({ t:'move', p:1, x:0, z:5, ry:3 }); a.send({ t:'seat', i:9 }); c.send({ t:'move', p:1, x:0, z:5, ry:3 }); await sleep(100); c.send({ t:'seat', i:9 }); await sleep(400); ok(c.box.some(m => m.t === 'seat' && m.ok === false) && !a.box.some(m => m.t === 'seat'), '동시에 앉으면 한 명만');

  console.log('카페 자리'); [a, c].forEach(x => { x.box.length = 0; }); c.send({ t:'move', p:0, x:0, z:5, ry:0 }); await sleep(100); c.send({ t:'seat', i:20 }); ok(!await a.next('seat', 300), '마을 밖에서는 카페 자리에 못 앉음');
  c.send({ t:'move', p:0, x:4.6, z:-113.6, ry:0 }); await sleep(100); c.send({ t:'seat', i:28 }); c.send({ t:'seat', i:20 }); ok((await a.next('seat')).i === 20, '마을에서 카페 자리에 앉기');
  c.send({ t:'state', pose:'pray' }); ok(!await a.next('state', 300), '카페에서는 기도 자세 안 됨'); c.send({ t:'unseat' }); ok((await a.next('seat')).i === null, '카페에서 일어나기');

  console.log('정원과 다시 들어오기'); const s = sid(), d = await enter({ sid:s, p:1, x:0, z:5 }); const e = client(); await e.open; e.send(J()); ok(await e.shut() === 4001, '5번째는 꽉 참');
  d.send({ t:'seat', i:12 }); await a.next('seat'); const d2 = await enter({ sid:s, p:1, x:0, z:5 }); ok(d2.me.nick.join() === d.me.nick.join(), '다시 와도 같은 이름'); ok(d2.me && await d.shut() === 4004, '같은 사람이 다시 오면 옛 접속을 치움'); d2.box.length = 0; d2.send({ t:'seat', i:12 }); ok(!await d2.next('seat', 300), '앉았던 자리에 다시 앉음');
  const oth = await enter({}, 2); ok(oth.me.players.length === 0, '다른 방은 따로');

  console.log('막아야 하는 것'); for (const [w, code, why] of [['{oops', 1007, '깨진 JSON'], ['null', 1007, 'null'], ['"x"'.padEnd(3000), 1009, '큰 메시지']]){ const x = client(2); await x.open; x.send(w); ok(await x.shut() === code, why + '이면 끊음'); }
  const bj = client(2); await bj.open; bj.send(J({ x:500 })); ok(await bj.shut() === 1007, '이상한 위치로 입장 거절'); const fl = await enter({}, 3); for (let i = 0; i < 70; i++) fl.send({ t:'state', pose:'stand' }); ok(await fl.shut() === 1008, '초당 30개 넘으면 끊음');

  console.log('나가기와 유령'); a.box.length = 0; b.ws.close(); ok((await a.next('leave')).id === b.me.id, '나가면 알림'); ok(await b.shut(1000) !== null, '닫기가 바로 끝남'); a.send({ t:'unseat' }); a.send({ t:'seat', i:3 }); ok(!(await a.next('seat', 300)), '나간 사람의 자리가 풀림');
  const t0 = Date.now(); while (Date.now() - t0 < 8500){ a.send('ping'); await sleep(1000); } ok(a.code === null && a.box.some(m => m.t === 'pong'), 'ping을 보내면 남아 있음'); ok(c.code === 4003 && d2.code === 4003, '조용한 접속은 내보냄');
  ok((await (await fetch(`http://${BASE}/rooms`, { headers:{ origin:ORIGIN } })).json()).rooms.join() === '1,0,0', '방이 비워짐');
  console.log('채팅 끄기'); procs.push(serve(8801, 'CHAT:off')); await up(8801); const q = []; for (let i = 0; i < 2; i++){ const x = client(1, ORIGIN, '127.0.0.1:8801'); await x.open; x.send(J()); x.me = await x.next('welcome'); q.push(x); } q[0].send({ t:'chat', text:'안녕' }); ok(q[0].me.chat === false && !await q[1].next('chat', 400), '서버에서 끄면 아무도 못 보냄');
} catch (e){ failed++; console.error(e); } finally { all.forEach(c => { try { c.ws.close(); } catch {} }); procs.forEach(p => { try { process.kill(-p.pid, 'SIGTERM'); } catch {} }); await sleep(800); rmSync(dir, { recursive:true, force:true }); }
console.log(failed ? `실패 ${failed}/${n}` : `모두 통과 ${n}`); process.exit(failed ? 1 : 0);
