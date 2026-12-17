// 카드 서버 확인. 시험용 DB를 따로 쓰는 서버를 스스로 띄웠다가 끈다: npm run test:cards
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import http from 'node:http';

const dir = mkdtempSync(join(tmpdir(), 'starlight-')), PORT = 8800, BASE = `http://127.0.0.1:${PORT}`, ORIGIN = 'http://localhost:5183';
let failed = 0, n = 0; const ok = (c, m) => { n++; if (!c) failed++; console.log((c ? '  ok   ' : '  FAIL ') + m); };
const hooks = []; const hook = http.createServer((q, r) => { let s = ''; q.on('data', d => s += d); q.on('end', () => { hooks.push(JSON.parse(s).text); r.end('ok'); }); }).listen(8801);
execFileSync('npx', ['wrangler', 'd1', 'migrations', 'apply', 'starlight-cards', '--local', '--persist-to', dir], { stdio:'ignore', env:{ ...process.env, CI:'1' } });
let proc;
async function up(vars = {}){
  const all = { SIGN_KEY:'test-key', DEV:'1', SLACK_WEBHOOK:'http://127.0.0.1:8801/', ADMIN_KEY:'test-admin-key', VISIT_GAP_SEC:'3', ...vars };
  proc = spawn('npx', ['wrangler', 'dev', '--port', PORT, '--persist-to', dir, '--test-scheduled', ...Object.entries(all).flatMap(([k, v]) => ['--var', `${k}:${v}`])], { stdio:'ignore', detached:true });
  for (let i = 0; i < 80; i++){ await new Promise(r => setTimeout(r, 400)); try { if ((await fetch(BASE)).ok) return; } catch {} } throw new Error('서버가 뜨지 않음');
}
async function down(){ try { process.kill(-proc.pid, 'SIGTERM'); } catch {} for (let i = 0; i < 40; i++){ await new Promise(r => setTimeout(r, 250)); try { await fetch(BASE); } catch { return; } } }
let who = 0; const bid = () => `test-browser-${String(++who).padStart(6, '0')}`;
const call = async (path, body, origin = ORIGIN) => { const r = await fetch(BASE + path, { method:body ? 'POST' : 'GET', headers:{ origin, 'content-type':'application/json' }, body:body && (typeof body === 'string' ? body : JSON.stringify(body)) }); return { s:r.status, j:await r.json().catch(() => ({})) }; };
const card = (o = {}) => ({ art:'star', to:'엄마', msg:'고마워요', from:'막내', bid:bid(), ...o });

try {
  await up();
  console.log('입력 검사');
  ok((await call('/tree', null, 'https://evil.example')).s === 403, '다른 사이트 거절');
  ok((await call('/card', '{oops')).s === 400, '깨진 JSON 거절'); ok((await call('/card', 'null')).s === 400, 'null 거절');
  ok((await call('/card', card({ msg:'가'.repeat(3000) }))).s === 413, '너무 큰 내용 거절');
  ok((await call('/card', card({ msg:'  \n ' }))).s === 400, '빈 메시지 거절'); ok((await call('/card', card({ art:'pole' }))).s === 400, '없는 그림 거절');
  ok((await call('/card', card({ msg:'씨.발' }))).j.error === 'word', '금칙어 거절'); ok((await call('/card', card({ from:'a.com' }))).j.error === 'link', '이름의 링크 거절');
  ok((await call('/card', card({ msg:'촛불이 꺼져도 내 새끼들 사랑해. I wish it would snow' }))).s === 200, '멀쩡한 문장 통과');

  console.log('쓰기·읽기·지우기');
  const a = await call('/card', card({ to:'가'.repeat(30), msg:'첫 줄\n둘째 줄 <img src=x> 👨‍👩‍👧', from:'  막  내 ' })); ok(a.s === 200 && a.j.id.length === 22 && a.j.key.length === 32, '카드 만들기');
  const ra = (await call('/card/' + a.j.id)).j.card; ok(ra.msg === '첫 줄\n둘째 줄 <img src=x> 👨‍👩‍👧' && [...ra.to].length === 20 && ra.from === '막 내', '읽기: 줄바꿈·이모지 그대로, 이름 20자');
  ok(!JSON.stringify(ra).includes('key') && !('no' in ra) && !('reports' in ra), '읽기에 관리 값 없음');
  ok((await call('/card/' + 'A'.repeat(22))).s === 404, '없는 카드');
  ok((await call(`/card/${a.j.id}/del`, { key:'0'.repeat(32) })).s === 403 && (await call(`/card/${a.j.id}/del`, {})).s === 403, '표 없이 지우기 거절');
  const a2 = await call('/card', card()); ok((await call(`/card/${a.j.id}/del`, { key:a2.j.key })).s === 403, '다른 카드의 표로 지우기 거절');
  ok((await call(`/card/${a.j.id}/del`, { key:a.j.key })).s === 200 && (await call('/card/' + a.j.id)).s === 404, '보낸 사람이 지우기');

  console.log('트리');
  ok((await call('/tree')).j.items.length === 0, '트리에 걸지 않은 카드는 목록에 없음');
  const pub = []; for (let i = 0; i < 14; i++) pub.push((await call('/card', card({ msg:'공개 ' + i, tree:true }))).j);
  const p1 = (await call('/tree')).j, p2 = (await call('/tree?before=' + p1.items.at(-1).no)).j;
  ok(p1.items.length === 12 && p1.more && p1.items[0].msg === '공개 13', '새것부터 12장'); ok(p2.items.length === 2 && !p2.more && p2.items[1].msg === '공개 0', '이어서 2장');
  ok(!pub.some(c => JSON.stringify([p1, p2]).includes(c.id)), '목록에 링크용 ID 없음'); ok((await call('/tree?before=x%27')).s === 200, '이상한 번호도 안전');

  console.log('25일 0시');
  const x = (await call('/card', card({ msg:'비밀 편지', to:'비밀이름', xmas:true, tree:true }))).j, rx = await call('/card/' + x.id), tx = await call('/tree');
  ok(rx.j.card.locked && rx.j.card.art === 'star' && !JSON.stringify([rx.j, tx.j]).includes('비밀'), '그 전에는 글과 이름을 보내지 않음'); ok(tx.j.items[0].locked, '트리에는 그림만');

  console.log('신고와 운영자');
  const no = (await call('/tree')).j.items[1].no, rep = await call('/report', { no, bid:bid() }); ok(rep.s === 200, '공개 카드 신고');
  ok((await call('/report', { id:a2.j.id, bid:bid() })).s === 200, '링크 카드 신고'); ok((await call('/report', { no:no + 1000, bid:bid() })).s === 404, '없는 카드 신고');
  ok((await call('/report', { no:1, bid:bid() })).s === 404, '공개가 아닌 카드는 번호로 신고 못 함');
  await call('/report', { no, bid:bid() }); await new Promise(r => setTimeout(r, 500)); ok(hooks.length === 2, '알림은 1번째 신고에만'); ok(!hooks.join().includes('고마워요') && !hooks.join().includes('공개 13'), '알림에 카드 내용 없음'); ok(hooks[0].endsWith(`\n<${rep.j.op.replace('&', '&amp;')}|내용 보고 내리기>`), '알림의 글자에 링크');
  const op = rep.j.op, g = await fetch(op); ok(g.status === 200 && (await g.text()).includes('공개 13'), '운영자 화면 열기'); ok((await call('/tree')).j.items.some(i => i.no === no), '열기만 해서는 내려가지 않음');
  ok((await fetch(op.replace(/s=./, 's=z'))).status === 403 && (await fetch(op.replace(`no=${no}`, `no=${no + 1}`))).status === 403, '서명이 다르면 거절');
  const form = d => fetch(op, { method:'POST', headers:{ 'content-type':'application/x-www-form-urlencoded' }, body:'do=' + d });
  await form('hide'); ok(!(await call('/tree')).j.items.some(i => i.no === no) && (await call('/card/' + pub[13].id)).s === 404, '내리면 트리와 링크 모두 안 보임'); await form('show'); ok((await call('/card/' + pub[13].id)).s === 200, '다시 보이기');
  const evil = (await call('/card', card({ msg:'<script>alert(1)</script>' }))).j, er = await call('/report', { id:evil.id, bid:bid() }); ok(!(await (await fetch(er.j.op)).text()).includes('<script>alert'), '운영자 화면에서 태그가 실행되지 않음');

  console.log('운영자 카드 목록');
  const ad = async (path = '', { cookie, body } = {}) => { const r = await fetch(BASE + '/op' + path, { method:body === undefined ? 'GET' : 'POST', redirect:'manual', headers:{ ...(cookie && { cookie }), 'content-type':'application/x-www-form-urlencoded' }, body }); return { s:r.status, t:await r.text(), c:r.headers.get('set-cookie') || '', to:r.headers.get('location') }; };
  const lone = (await call('/card', card({ msg:'둘만의 편지' }))).j; ok(lone.id && !(await ad()).t.includes('공개 12') && (await ad()).t.includes('type="password"'), '비밀번호 없이는 목록이 안 보임');
  const wrong = await ad('', { body:'key=test-admin-kex' }); ok(wrong.s === 403 && !wrong.c, '틀린 비밀번호 거절');
  const inn = await ad('', { body:'key=test-admin-key' }), cookie = inn.c.split(';')[0]; ok(inn.s === 303 && /HttpOnly; Secure; SameSite=Strict/.test(inn.c), '들어가기');
  ok((await ad('', { cookie:cookie.replace(/.$/, c => c === '0' ? '1' : '0') })).t.includes('type="password"') && (await ad('', { cookie:cookie.replace(/op=\d/, 'op=9') })).t.includes('type="password"'), '고친 로그인 표 거절');
  const lr = await ad('', { cookie }), lt = await ad('?v=tree', { cookie }); ok(lr.t.includes('공개 13') && lr.t.includes('신고 2건') && !lr.t.includes('공개 12'), '신고된 카드'); ok(lt.t.includes('공개 12') && lt.t.includes('공개 0'), '트리에 걸린 카드');
  ok(![lr, lt, await ad('?v=hidden', { cookie })].some(r => r.t.includes('둘만의 편지') || r.t.includes(lone.id)), '링크로만 보낸 카드는 목록에 없음'); ok(!lr.t.includes('<script>'), '목록에서 태그가 실행되지 않음');
  const nos = [...Array(60).keys()].slice(1), seen = await Promise.all(nos.map(i => ad('?no=' + i, { cookie }))); ok(!seen.some(r => r.t.includes('둘만의 편지')), '번호를 바꿔 가며 열어도 개인 편지는 안 보임'); ok(!(await ad('?no=' + no)).t.includes('공개 13'), '들어가지 않으면 카드도 안 보임');
  await ad('?no=' + no, { cookie, body:'do=hide' }); ok((await ad('?v=hidden', { cookie })).t.includes('공개 13') && !(await call('/tree')).j.items.some(i => i.no === no), '목록에서 내리기'); await ad('?no=' + no, { cookie, body:'do=show' });
  const mine = nos.filter((i, k) => seen[k].s === 403)[0]; ok(mine && (await ad('?no=' + mine, { cookie, body:'do=hide' })).s === 403 && (await call('/card/' + lone.id)).s === 200, '개인 편지는 번호로 내릴 수도 없음');
  ok((await ad("?v=x'%20OR%201=1", { cookie })).s === 200 && (await ad('?v=constructor', { cookie })).s === 200, '이상한 값도 안전'); ok(/Max-Age=0/.test((await ad('', { cookie, body:'' })).c), '나가기');
  for (let i = 0; i < 9; i++) await ad('', { body:'key=bad' }); ok((await ad('', { body:'key=test-admin-key' })).s === 429, '한 곳에서 하루 10번 틀리면 막음');

  console.log('방문 알림');
  const hx = () => [...crypto.getRandomValues(new Uint8Array(12))].map(b => b.toString(16).padStart(2, '0')).join(''), zz = ms => new Promise(r => setTimeout(r, ms)), vis = () => hooks.filter(t => t.startsWith(':wave:'));
  const go = async (bid, room = 1) => { const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws?room=${room}`, { headers:{ origin:ORIGIN } }); await new Promise(r => { ws.onopen = r; }); ws.send(JSON.stringify({ t:'join', sid:hx(), bid, scarf:'red', p:0, x:1, z:8, ry:3 })); await zz(500); return ws; };
  const v1 = hx(), w1 = await go(v1, 2); ok(vis().length === 1 && /^:wave: \*[가-힣 ]+\* 님이 2번 방에 들어왔어요 \(지금 이 방에 1명, 오늘 전체 1번째 방문\)$/.test(vis()[0]), '새 방문 알림: ' + vis()[0]); ok(!hooks.join().includes(v1), '알림에 브라우저 값 없음');
  w1.close(); await zz(300); const w2 = await go(v1, 1); ok(vis().length === 1, '바로 다시 오거나 방을 옮기면 알리지 않음'); const w3 = await go(hx(), 1); ok(vis().length === 2 && vis()[1].includes('지금 이 방에 2명, 오늘 전체 2번째'), '다른 사람은 알림');
  w2.close(); await zz(3400); const w4 = await go(v1, 3); ok(vis().length === 3 && vis()[2].includes('3번 방'), '한참 뒤에 다시 오면 새 방문'); w3.close(); w4.close(); await zz(300);
  const sw = d => ad('', { cookie, body:'do=' + d }), pg = async () => (await ad('', { cookie })).t; ok((await pg()).includes('입장 알림 켜짐') && (await pg()).includes('하루 통계 켜짐'), '처음에는 둘 다 켜짐');
  await ad('', { body:'do=visit:off' }); ok((await pg()).includes('입장 알림 켜짐'), '로그인 없이는 못 끔');
  const off = await sw('visit:off'); ok(off.s === 303 && !off.c && (await pg()).includes('입장 알림 꺼짐') && (await pg()).includes('하루 통계 켜짐'), '입장 알림만 끄기, 로그인은 유지'); const before = vis().length, w5 = await go(hx(), 1); ok(vis().length === before, '끄면 입장 알림이 안 옴'); w5.close();
  await sw('visit:on'); await sw('toString:off'); const w6 = await go(hx(), 1); ok(vis().length === before + 1 && vis().at(-1).includes('오늘 전체 5번째'), '다시 켜면 오고, 꺼진 동안의 방문도 세었음'); w6.close(); await zz(300);

  console.log('횟수 제한');
  const me = bid(); let last; for (let i = 0; i < 21; i++) last = await call('/card', card({ bid:me })); ok(last.s === 429, '브라우저당 하루 20장');
  ok((await call('/card', card({ bid:me, msg:'병신' }))).s === 422, '거절된 카드는 이유를 먼저 알려 줌');

  console.log('초');
  ok((await call('/candle')).j.n === 0, '처음 0개'); const cb = bid(); await call('/candle', { bid:cb }); ok((await call('/candle', { bid:bid() })).j.n === 2 && (await call('/candle')).j.n === 2, '모두의 합계');
  for (let i = 0; i < 31; i++) last = await call('/candle', { bid:cb }); ok(last.j.n === 31, '한 브라우저는 하루 30개까지만 셈');
  await Promise.all(Array.from({ length:10 }, () => call('/candle', { bid:bid() }))); ok((await call('/candle')).j.n === 41, '동시에 켜도 빠짐없음');
  await down();

  execFileSync('npx', ['wrangler', 'd1', 'execute', 'starlight-cards', '--local', '--persist-to', dir, '--command', "UPDATE limits SET n = 0 WHERE k LIKE 'login:i:%'; UPDATE limits SET n = 100 WHERE k LIKE 'login:all:%'"], { stdio:'ignore', env:{ ...process.env, CI:'1' } });
  await up({ ADMIN_KEY:'123456' }); ok((await ad('', { body:'key=123456' })).s === 429, '모두 합쳐 하루 100번 틀리면 막음'); await down();

  console.log('25일이 된 뒤'); await up({ UNLOCK_AT:'1000' }); ok((await call('/card/' + x.id)).j.card.msg === '비밀 편지', '잠긴 카드가 열림'); await down();
  console.log('하루 통계'); const D = (o => new Date(Date.now() + 9*3600e3 + o).toISOString().slice(0, 10)), sql = c => execFileSync('npx', ['wrangler', 'd1', 'execute', 'starlight-cards', '--local', '--persist-to', dir, '--command', c], { stdio:'ignore', env:{ ...process.env, CI:'1' } });
  sql(`UPDATE stat SET day = '${D(-864e5)}'; UPDATE candle SET day = '${D(-864e5)}'; UPDATE card SET at = at - 86400000`); await up(); hooks.length = 0; await fetch(BASE + '/__scheduled?cron=5+15+*+*+*'); await new Promise(r => setTimeout(r, 600)); const rep1 = hooks[0] || '';
  console.log(rep1.replace(/^/gm, '       ')); ok(hooks.length === 1 && rep1.includes('방문 5회* (브라우저 기준 4명)') && rep1.includes('1번 3 · 2번 1 · 3번 1') && /트리에 공개 1\d장\) · 켜진 초 41개 · 카드 신고 \d건/.test(rep1), '어제 통계 한 건'); ok((await call('/card/' + x.id)).s === 200, '통계를 보내도 카드는 그대로'); await down(); sql("INSERT INTO setting(k, v) VALUES('alarm:daily', 'off') ON CONFLICT(k) DO UPDATE SET v = 'off'"); await up(); hooks.length = 0; await fetch(BASE + '/__scheduled?cron=5+15+*+*+*'); await new Promise(r => setTimeout(r, 600)); ok(hooks.length === 0, '하루 통계를 끄면 안 옴'); await down();
  console.log('보관 기간이 끝난 뒤'); await up({ CLOSE_AT:'1000' });
  ok((await call('/card/' + x.id)).s === 410 && (await call('/card', card())).s === 410 && (await call('/tree')).s === 410, '카드는 닫힘'); ok((await call('/candle')).s === 200, '초는 그대로');
  await fetch(BASE + '/__scheduled?cron=5+15+*+*+*'); await down(); await up(); ok((await call('/card/' + x.id)).s === 404 && (await call('/tree')).j.items.length === 0, '매일 정리가 카드를 지움'); await down();
  console.log('배포 설정'); await up({ DEV:'0', ADMIN_KEY:'12345' }); ok((await fetch(BASE + '/op')).status === 403, '짧은 비밀번호로는 목록을 안 엶'); ok((await call('/tree')).s === 403, '배포한 서버는 개발 주소 거절'); ok((await call('/tree', null, 'https://starlight.dajoba.kr')).s === 200, '실제 주소는 허용');
} catch (e){ failed++; console.error(e); } finally { await down(); hook.close(); rmSync(dir, { recursive:true, force:true }); }
console.log(failed ? `실패 ${failed}/${n}` : `모두 통과 ${n}`); process.exit(failed ? 1 : 0);
