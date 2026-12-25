// 방 하나 = Room 하나(Durable Object). 광장과 성당을 합쳐 ROOM_CAP명.
// WebSocket Hibernation을 쓰므로 조용할 땐 잠들고(요금 없음) 메시지가 오면 깬다. 잠들면 메모리가 사라지니
// 접속자 정보는 소켓마다 serializeAttachment(최대 2KB)에 둔다. 타이머(setTimeout)는 잠들지 못하게 하므로 쓰지 않는다.
//
// 받는 것: join {sid, bid, scarf, body, p, x, z, ry} / move {p, x, z, ry, to?|v?} / state {pose} / seat {i}(0~19 장의자, 20~27 카페) / unseat / outfit {scarf, body} / chat {text} / bell / ride {d} / "ping"
// 보내는 것: welcome {id, nick, chat, players} / join {p} / leave {id} / move / state / outfit / seat {id, i} 또는 {ok:false, i} / full
//   chat {id, text} 또는 {ok:false, why: fast|word|link}. 광장에 있는 사람끼리만 전하고 어디에도 저장하지 않는다
//   bell {id}: 종루에서 종을 쳤다(12-25). 방 안 모두에게, 한 사람당 2.5초에 한 번
//   ride {id, d}: d번 정류장(0 마을, 1 도시)에서 차를 탔다(12-25 셋째). 받는 쪽이 15초 동안 같은 길을 그린다. 서버는 그 사람 위치를 내리는 곳으로 옮겨 둔다
//   p: 0 광장, 1 성당   to: 걸어갈 길의 꺾이는 점 [x, z, x, z…]   v: 방향키로 걸을 때 속도 [vx, vz]
import { DurableObject } from 'cloudflare:workers';
import { badChat } from './words.js';
import { visitKey, visitJoin, visitLeave } from './visits.js';

const SCARF = new Set(['red', 'green', 'gold']), BODY = new Set(['girl', 'boy']), POSES = new Set(['stand', 'sit', 'pray', 'light', 'fish']);   // index.html과 같게
// 12-22: 광장과 성당 안이 한 공간이 되어 걷는 범위가 같다(성당은 광장 북쪽 x -3.8~10.6, z -38~-13 안)
const WALK = [{ x0:-44, x1:38.5, z0:-184, z1:410 }, { x0:-44, x1:38.5, z0:-184, z1:410 }], SEATS = 20, CAFE = 8, CAFE_Z = -100;   // PLACES의 walk(담 안·산책로·성당을 모두 담는 네모), 장의자 자리 수, 강 건너 마을 카페 창가 자리 수(장의자 뒤 번호 20~27, 12-26)와 마을이 시작되는 z
const NICK = [20, 20];                              // 이름 낱말 수(꾸밈말, 이름말). 낱말은 index.html 문구표에
const CHAT_LEN = 60, CHAT_GAP = 1000;
const FISHING = { x0:-8.5, x1:2, z0:-52, z1:-42 };   // 호수 서쪽 얼음 낚시터(index.html의 P.fishIce를 넉넉히 감싼 네모). fish 자세는 여기서만
const nearFish = a => { const [x, z] = a.to ? a.to.slice(-2) : [a.x, a.z], F = FISHING; return a.p === 0 && x >= F.x0 && x <= F.x1 && z >= F.z0 && z <= F.z1; };
const BELFRY = { x0:11.8, x1:14.3, z0:-15.6, z1:-12.3 }, BELL_GAP = 2500;   // 종루 바닥(index.html의 CATH.tower). 마지막으로 받은 위치가 조금 늦을 수 있어 2m 넉넉히 본다
// 차 정류장(index.html의 RIDE.stops)과 내리는 곳(RIDE.exit). 정류장 차에서 8m 안에서만 탈 수 있고, 한 번 타면 다 갈 때까지(15초) 다시 못 탄다
const STOPS = [{ x:7.63, z:90 }, { x:10, z:339 }], EXIT = [{ x:5.3, z:341, ry:3.14 }, { x:11.93, z:87.5, ry:0 }], RIDE_MS = 15000;
const MAX_MSG = 2048, MAX_PER_SEC = 30, MAX_PATH = 16;
const num = v => typeof v === 'number' && Number.isFinite(v), r2 = v => Math.round(v*100)/100;
const inside = (p, x, z) => { const w = WALK[p]; return num(x) && num(z) && x >= w.x0 - 0.3 && x <= w.x1 + 0.3 && z >= w.z0 - 0.3 && z <= w.z1 + 0.3; };
const rand = n => crypto.getRandomValues(new Uint32Array(1))[0] % n;

// 위치 메시지를 검사해 a에 담는다. 이상하면 false
function putMove(a, m){
  if ((m.p !== 0 && m.p !== 1) || !inside(m.p, m.x, m.z) || !num(m.ry) || Math.abs(m.ry) > 10) return false;
  let to = null, v = null;
  if (Array.isArray(m.to)){ if (!m.to.length || m.to.length % 2 || m.to.length > MAX_PATH*2) return false; for (let i = 0; i < m.to.length; i += 2) if (!inside(m.p, m.to[i], m.to[i + 1])) return false; to = m.to.map(r2); }
  else if (Array.isArray(m.v)){ if (m.v.length !== 2 || !m.v.every(num) || Math.hypot(...m.v) > 3) return false; v = m.v.map(r2); }
  Object.assign(a, { p:m.p, x:r2(m.x), z:r2(m.z), ry:r2(m.ry), to, v, at:Date.now() }); return true;
}
const where = a => ({ p:a.p, x:a.x, z:a.z, ry:a.ry, ...(a.to && { to:a.to }), ...(a.v && { v:a.v }) });
const pub = a => ({ id:a.id, nick:a.nick, scarf:a.scarf, body:a.body || 'girl', pose:a.pose, seat:a.seat, age:Date.now() - a.at, ...where(a) });   // sid는 절대 내보내지 않는다

export class Room extends DurableObject {
  constructor(ctx, env){
    super(ctx, env); this.chat = env.CHAT !== 'off'; this.cap = +env.ROOM_CAP || 20;
    this.idleMs = (+env.IDLE_SEC || 60)*1000; this.sweepMs = Math.min(30000, this.idleMs/2);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));   // 방을 깨우지 않고 답한다
  }
  // 아직 내보내지 않은 소켓. joined면 입장까지 마친 사람만
  live(joined){ return this.ctx.getWebSockets().filter(ws => { const a = ws.deserializeAttachment(); return a && !a.gone && (!joined || a.joined); }); }
  tell(msg, except, p){ const s = JSON.stringify(msg); this.live(true).forEach(ws => { if (ws !== except && (p === undefined || ws.deserializeAttachment().p === p)) try { ws.send(s); } catch {} }); }

  async fetch(req){
    if (new URL(req.url).pathname === '/count') return Response.json({ n:this.live(true).length });
    const [client, server] = Object.values(new WebSocketPair());
    if (this.live().length >= this.cap + 3){ server.accept(); server.close(4001, 'full'); }   // 정원 검사는 입장(join)할 때. 여기서는 빈 접속이 쌓이는 것만 막는다
    else {
      this.ctx.acceptWebSocket(server); server.serializeAttachment({ joined:false, room:Number(new URL(req.url).searchParams.get('room')) || 1, rl:[0, 0], seen:Date.now() });
      if (await this.ctx.storage.getAlarm() == null) await this.ctx.storage.setAlarm(Date.now() + this.sweepMs);
    }
    return new Response(null, { status:101, webSocket:client });
  }
  /* 유령 정리: 앱을 내리거나 폰이 잠기면 소켓이 닫히지 않은 채 남는다. 마지막 메시지와 마지막 ping 중 늦은 쪽이 오래됐으면 내보낸다 */
  async alarm(){
    const now = Date.now();
    this.live().forEach(ws => { const a = ws.deserializeAttachment(); if (now - Math.max(a.seen, this.ctx.getWebSocketAutoResponseTimestamp(ws)?.getTime() || 0) >= this.idleMs) this.drop(ws, 4003, 'idle'); });
    if (this.live().length) await this.ctx.storage.setAlarm(now + this.sweepMs);   // 빈 방은 알람 없이 잠든다
  }
  drop(ws, code, why){
    const a = ws.deserializeAttachment(); if (!a || a.gone) return;
    ws.serializeAttachment({ ...a, gone:true }); if (a.joined){ this.tell({ t:'leave', id:a.id }, ws); if (a.vk) this.ctx.waitUntil(visitLeave(this.env, a.vk).catch(() => {})); }   // 자리는 leave로 함께 풀린다
    if (code) try { ws.close(code, why); } catch {}
  }
  webSocketClose(ws){ this.drop(ws); try { ws.close(1000, 'bye'); } catch {} }   // 답장을 보내야 상대 쪽 닫기가 끝난다
  webSocketError(ws){ this.drop(ws); }

  webSocketMessage(ws, raw){
    const a = ws.deserializeAttachment(); if (!a || a.gone) return;
    if (typeof raw !== 'string' || raw.length > MAX_MSG) return this.drop(ws, 1009, 'too big');
    const sec = Math.floor(Date.now()/1000); if (a.rl[0] !== sec) a.rl = [sec, 0]; a.seen = Date.now();
    if (++a.rl[1] > MAX_PER_SEC) return this.drop(ws, 1008, 'too many messages');
    let m; try { m = JSON.parse(raw); } catch { return this.drop(ws, 1007, 'bad json'); }
    if (!m || typeof m !== 'object') return this.drop(ws, 1007, 'bad json');
    if (!a.joined){ if (m.t === 'join') this.join(ws, a, m); else ws.serializeAttachment(a); return; }
    this.handle(ws, a, m); ws.serializeAttachment(a);
  }
  handle(ws, a, m){
    if (m.t === 'move'){ if (a.seat === null && putMove(a, m)) this.tell({ t:'move', id:a.id, ...where(a) }, ws); }
    else if (m.t === 'seat'){
      if (!Number.isInteger(m.i) || m.i < 0 || m.i >= SEATS + CAFE) return;
      if (m.i < SEATS ? a.p !== 1 : a.p !== 0 || (a.to ? a.to[a.to.length - 1] : a.z) > CAFE_Z) return;   // 장의자는 성당 안에서, 카페 자리는 강 건너 마을에서만
      if (this.live(true).some(w => w !== ws && w.deserializeAttachment().seat === m.i)){ ws.send(JSON.stringify({ t:'seat', ok:false, i:m.i })); return; }   // 먼저 앉은 사람이 일어나거나 나갈 때까지 잠금
      Object.assign(a, { seat:m.i, pose:'sit', to:null, v:null }); this.tell({ t:'seat', id:a.id, i:m.i }, ws);
    }
    else if (m.t === 'unseat'){ if (a.seat !== null){ a.seat = null; a.pose = 'stand'; this.tell({ t:'seat', id:a.id, i:null }, ws); } }
    else if (m.t === 'outfit'){   // 없는 값은 그대로 두고, 바뀐 게 있을 때만 알린다(옛 화면은 body를 안 보냄)
      const scarf = SCARF.has(m.scarf) ? m.scarf : a.scarf, body = BODY.has(m.body) ? m.body : a.body || 'girl';
      if (scarf !== a.scarf || body !== a.body){ Object.assign(a, { scarf, body }); this.tell({ t:'outfit', id:a.id, scarf, body }, ws); }
    }
    else if (m.t === 'chat'){
      if (!this.chat || a.p !== 0 || typeof m.text !== 'string') return;
      const text = [...m.text.replace(/[\p{Cc}\p{Zl}\p{Zp}\u200b\u202a-\u202e\u2060-\u2069\ufeff]/gu, ' ').replace(/\s+/g, ' ').trim()].slice(0, CHAT_LEN).join(''); if (!text) return;
      const now = Date.now(), why = now - (a.chatAt || 0) < CHAT_GAP ? 'fast' : badChat(text);
      if (why) return ws.send(JSON.stringify({ t:'chat', ok:false, why }));
      a.chatAt = now; this.tell({ t:'chat', id:a.id, text }, ws, 0);
    }
    else if (m.t === 'bell'){
      const now = Date.now(), [x, z] = a.to ? a.to.slice(-2) : [a.x, a.z], B = BELFRY;
      if (a.p !== 0 || now - (a.bellAt || 0) < BELL_GAP || x < B.x0 - 2 || x > B.x1 + 2 || z < B.z0 - 2 || z > B.z1 + 2) return;
      a.bellAt = now; this.tell({ t:'bell', id:a.id }, ws);
    }
    else if (m.t === 'ride'){
      const k = m.d, now = Date.now(); if ((k !== 0 && k !== 1) || a.p !== 0 || a.seat !== null || now - (a.rideAt || 0) < RIDE_MS) return;
      const [x, z] = a.to ? a.to.slice(-2) : [a.x, a.z], S = STOPS[k]; if (Math.hypot(x - S.x, z - S.z) > 8) return;
      const E = EXIT[k]; a.rideAt = now; Object.assign(a, { x:E.x, z:E.z, ry:E.ry, to:null, v:null, at:now }); this.tell({ t:'ride', id:a.id, d:k }, ws);
    }
    else if (m.t === 'state'){
      if (!POSES.has(m.pose) || m.pose === a.pose || (m.pose === 'sit' || m.pose === 'pray') !== (a.seat !== null) || (m.pose === 'pray' && a.seat >= SEATS) || (m.pose === 'light' && a.p !== 1) || (m.pose === 'fish' && !nearFish(a))) return;
      a.pose = m.pose; this.tell({ t:'state', id:a.id, pose:a.pose }, ws);
    }
  }
  join(ws, a, m){
    const sid = typeof m.sid === 'string' && /^[0-9a-f]{24}$/.test(m.sid) ? m.sid : null;
    if (sid) this.live(true).forEach(w => { if (w.deserializeAttachment().sid === sid) this.drop(w, 4004, 'replaced'); });   // 끊겼다 다시 온 같은 사람: 남아 있던 옛 접속을 치워 내 자리에 다시 앉을 수 있게
    const now = this.live(true).map(w => w.deserializeAttachment());
    if (now.length >= this.cap){ this.drop(ws, 4001, 'full'); return; }
    if (!putMove(a, m)) return this.drop(ws, 1007, 'bad join');
    const all = NICK[0]*NICK[1]; let no = sid ? parseInt(sid.slice(0, 8), 16) % all : rand(all), nick;   // 같은 화면이면 끊겼다 와도, 방을 옮겨도 같은 이름에서 시작한다
    while (now.some(o => o.nick.join() === (nick = [Math.floor(no/NICK[1]), no % NICK[1]]).join())) no = (no + 1) % all;
    nick = [Math.floor(no/NICK[1]), no % NICK[1]];
    Object.assign(a, { joined:true, sid, id:crypto.randomUUID().slice(0, 8), nick, scarf:SCARF.has(m.scarf) ? m.scarf : 'red', body:BODY.has(m.body) ? m.body : 'girl', pose:'stand', seat:null });
    ws.serializeAttachment(a); ws.send(JSON.stringify({ t:'welcome', id:a.id, nick, chat:this.chat, players:now.map(pub) })); this.tell({ t:'join', p:pub(a) }, ws);
    const bid = typeof m.bid === 'string' && /^[0-9a-f]{24}$/.test(m.bid) ? m.bid : sid;
    if (bid) this.ctx.waitUntil(this.visit(ws, bid, { room:a.room, nick, here:now.length + 1 }).catch(e => console.error('visit', e && e.message)));   // 알림이 늦거나 실패해도 입장에는 영향이 없다
  }
  async visit(ws, bid, info){
    const vk = await visitKey(this.env, bid), a = ws.deserializeAttachment(); if (a && !a.gone) ws.serializeAttachment({ ...a, vk });   // 브라우저 값은 남기지 않고 그날의 해시만 둔다
    await visitJoin(this.env, vk, info);
  }
}
