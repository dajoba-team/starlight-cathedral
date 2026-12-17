// 카드·트리·초 API. 원본은 D1 한 곳. 응답은 [상태, 내용]
// POST /card           카드 만들기 → { id, key }   key = 보낸 사람만 받는 삭제 표(저장하지 않고 서명으로 만든다)
// GET  /card/:id       카드 읽기 → { card } 또는 0시 전이면 { card:{ art, locked } }
// POST /card/:id/del   { key }
// GET  /tree?before=no 트리에 건 카드, 새것부터
// POST /report         { id } 또는 { no }
// GET·POST /candle     오늘(서울) 켜진 초 합계 / 하나 켜기
import { badCard } from './words.js';
import { count, ALARMS, alarms, setAlarm } from './visits.js';

const ART = new Set(['church', 'crib', 'tree', 'star', 'angel', 'candle']);   // index.html ART와 같게
const MAX = { to:20, msg:300, from:20 }, MAX_BODY = 4096, PAGE = 12;
const DAY_LIMIT = { card:20, report:10, candle:30 };                  // 브라우저 하나가 하루에
const IP_LIMIT = { card:200, report:100, candle:1000 };               // 같은 IP가 하루에(학교·성당처럼 와이파이를 같이 쓰는 곳 때문에 넉넉히)
const unlockAt = env => +env.UNLOCK_AT || Date.UTC(2026, 11, 24, 10);   // 세계에서 가장 먼저 25일이 되는 시각. 그 전에는 글과 이름을 보내지 않는다
const closeAt = env => +env.CLOSE_AT || Date.UTC(2027, 0, 31, 15);      // 서울 1월 31일이 끝나는 시각
export const seoulDay = (t = Date.now()) => new Date(t + 9*3600e3).toISOString().slice(0, 10);

const enc = new TextEncoder(), hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
export async function sign(env, what){
  if (!env.SIGN_KEY) throw new Error('SIGN_KEY missing');
  const k = await crypto.subtle.importKey('raw', enc.encode(env.SIGN_KEY), { name:'HMAC', hash:'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', k, enc.encode(what))).slice(0, 32);
}
async function signed(env, what, got){ const want = enc.encode(await sign(env, what)), g = enc.encode(typeof got === 'string' ? got : ''); return g.length === want.length && crypto.subtle.timingSafeEqual(g, want); }

const cut = (v, n) => [...v].slice(0, n).join('');
const strip = v => typeof v === 'string' ? v.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f‪-‮⁦-⁩]/g, ' ') : '';
const line = (v, n) => cut(strip(v).replace(/\s+/g, ' ').trim(), n);
const text = (v, n) => cut(strip(v).replace(/\n{4,}/g, '\n\n\n').trim(), n).trim();

async function bump(env, key, day){ return (await env.DB.prepare('INSERT INTO limits(k, n, day) VALUES(?1, 1, ?2) ON CONFLICT(k) DO UPDATE SET n = n + 1 RETURNING n').bind(key, day).first()).n; }
// 하루 횟수를 넘으면 true. 브라우저 값이 없거나 이상하면 IP로 센다
async function over(env, req, what, bid){
  const day = seoulDay(), ip = req.headers.get('CF-Connecting-IP') || 'local', b = typeof bid === 'string' && /^[\w-]{16,40}$/.test(bid) ? bid : ip;
  if (await bump(env, `${what}:b:${await sign(env, `lim:${day}:${b}`)}`, day) > DAY_LIMIT[what]) return true;
  return await bump(env, `${what}:i:${await sign(env, `lim:${day}:${ip}`)}`, day) > IP_LIMIT[what];
}
// SLACK_VISIT을 넣으면 방문 알림과 통계는 그 채널로, 신고는 원래 채널로 간다
export async function slack(env, t, kind){ const to = (kind === 'visit' && env.SLACK_VISIT) || env.SLACK_WEBHOOK; if (to) await fetch(to, { method:'POST', headers:{ 'content-type':'application/json' }, body:JSON.stringify({ text:t }) }); }

const shape = (env, r) => r.xmas && Date.now() < unlockAt(env) ? { art:r.art, locked:true } : { art:r.art, to:r.to_name, msg:r.msg, from:r.from_name, xmas:!!r.xmas };

export async function api(req, env, ctx, url){
  const path = url.pathname, post = req.method === 'POST', now = Date.now(); let b = {}, m;
  if (!post && req.method !== 'GET') return [405, { error:'method' }];
  if (post){
    const raw = await req.text(); if (enc.encode(raw).length > MAX_BODY) return [413, { error:'big' }];
    try { b = JSON.parse(raw); } catch { return [400, { error:'json' }]; } if (!b || typeof b !== 'object') return [400, { error:'json' }];
  }

  if (path === '/candle'){
    const day = seoulDay();
    if (post && !await over(env, req, 'candle', b.bid)) return [200, { n:(await env.DB.prepare('INSERT INTO candle(day, n) VALUES(?1, 1) ON CONFLICT(day) DO UPDATE SET n = n + 1 RETURNING n').bind(day).first()).n }];
    return [200, { n:(await env.DB.prepare('SELECT n FROM candle WHERE day = ?1').bind(day).first())?.n || 0 }];
  }

  if (now >= closeAt(env)) return [410, { error:'closed' }];

  if (path === '/card' && post){
    const c = { to:line(b.to, MAX.to), msg:text(b.msg, MAX.msg), from:line(b.from, MAX.from) };
    if (!c.msg || !ART.has(b.art)) return [400, { error:'empty' }];
    const bad = badCard(c.to) || badCard(c.msg) || badCard(c.from); if (bad) return [422, { error:bad }];
    if (await over(env, req, 'card', b.bid)) return [429, { error:'limit' }];
    const id = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''), key = await sign(env, 'del:' + id);
    await env.DB.prepare('INSERT INTO card(id, art, to_name, msg, from_name, xmas, tree, at) VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)').bind(id, b.art, c.to, c.msg, c.from, b.xmas === true && now < Date.UTC(2026, 11, 25, 12) ? 1 : 0, b.tree === true ? 1 : 0, now).run();
    return [200, { id, key }];
  }

  if ((m = path.match(/^\/card\/([\w-]{22})$/)) && !post){
    const r = await env.DB.prepare('SELECT * FROM card WHERE id = ?1').bind(m[1]).first();
    return r && !r.hidden ? [200, { card:shape(env, r) }] : [404, { error:'missing' }];
  }
  if ((m = path.match(/^\/card\/([\w-]{22})\/del$/)) && post){
    if (!await signed(env, 'del:' + m[1], b.key)) return [403, { error:'denied' }];
    const r = await env.DB.prepare('DELETE FROM card WHERE id = ?1').bind(m[1]).run();
    return r.meta.changes ? [200, { ok:true }] : [404, { error:'missing' }];
  }

  if (path === '/tree' && !post){
    const before = parseInt(url.searchParams.get('before'), 10) || Number.MAX_SAFE_INTEGER;
    const { results:rows } = await env.DB.prepare('SELECT no, art, to_name, msg, from_name, xmas FROM card WHERE tree = 1 AND hidden = 0 AND no < ?1 ORDER BY no DESC LIMIT ?2').bind(before, PAGE + 1).all();
    return [200, { items:rows.slice(0, PAGE).map(r => ({ no:r.no, ...shape(env, r) })), more:rows.length > PAGE }];   // 링크에 쓰는 id는 보내지 않는다
  }

  if (path === '/report' && post){
    const r = typeof b.id === 'string' ? await env.DB.prepare('SELECT no FROM card WHERE id = ?1 AND hidden = 0').bind(b.id).first()
      : Number.isSafeInteger(b.no) ? await env.DB.prepare('SELECT no FROM card WHERE no = ?1 AND tree = 1 AND hidden = 0').bind(b.no).first() : null;
    if (!r) return [404, { error:'missing' }];
    if (await over(env, req, 'report', b.bid)) return [429, { error:'limit' }];
    const { reports } = await env.DB.prepare('UPDATE card SET reports = reports + 1 WHERE no = ?1 RETURNING reports').bind(r.no).first();
    ctx.waitUntil(count(env, 'reports').catch(() => {}));
    // 카드 내용은 슬랙에 보내지 않는다(보관 기간이 끝나도 슬랙에 남는다). 같은 카드로 알림이 쏟아지지 않게 1, 3, 10번째만
    if ([1, 3, 10].includes(reports)){ const link = `${url.origin}/op?no=${r.no}&s=${await sign(env, 'op:' + r.no)}`; ctx.waitUntil(slack(env, `:triangular_flag_on_post: 카드 신고 ${reports}건\n<${link.replace(/&/g, '&amp;')}|내용 보고 내리기>`).catch(() => {})); if (env.DEV === '1') return [200, { ok:true, op:link }]; }
    return [200, { ok:true }];
  }
  return [404, { error:'not found' }];
}

/* 운영자 화면(/op). 들어오는 길은 둘: 신고 알림의 서명된 링크(그 카드 하나만), 비밀번호로 여는 카드 목록.
   목록은 트리에 공개된 카드와 신고된 카드만 보여 준다. 링크로만 보낸 카드는 개인 편지라 개수만 센다.
   보기(GET)만으로는 아무것도 바뀌지 않는다. 비밀번호는 ADMIN_KEY, 없거나 6자보다 짧으면 목록을 열지 않는다.
   비밀번호가 짧아도 되게 틀리는 횟수를 주소마다, 그리고 모두 합쳐서도 막는다(주소를 바꿔 가며 찍는 것 대비) */
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const LOGIN_HOURS = 12, LOGIN_TRY = 10, LOGIN_TRY_ALL = 100, OP_PAGE = 30;
const VIEWS = { report:['신고된 카드', 'reports > 0 AND hidden = 0'], tree:['트리에 걸린 카드', 'tree = 1 AND hidden = 0'], hidden:['내린 카드', 'hidden = 1'] };
const adminOn = env => typeof env.ADMIN_KEY === 'string' && env.ADMIN_KEY.length >= 6;
// 로그인 표: 만료 시각과 서명. 비밀번호를 바꾸면 예전 표도 못 쓰게 된다
const ticket = (env, end) => sign(env, `admin:${end}:${env.ADMIN_KEY}`);
async function loggedIn(req, env){
  const m = (req.headers.get('Cookie') || '').match(/(?:^|;\s*)op=(\d{13})\.([0-9a-f]{32})(?:;|$)/); if (!m || !adminOn(env) || +m[1] < Date.now()) return false;
  const want = enc.encode(await ticket(env, m[1])), got = enc.encode(m[2]); return want.length === got.length && crypto.subtle.timingSafeEqual(want, got);
}
const seoulTime = t => new Date(t + 9*3600e3).toISOString().slice(5, 16).replace('-', '/').replace('T', ' ');
export async function operator(req, env, url){
  const head = { 'content-type':'text/html; charset=utf-8', 'Cache-Control':'no-store', 'X-Robots-Tag':'noindex', 'X-Content-Type-Options':'nosniff', 'Referrer-Policy':'no-referrer', 'X-Frame-Options':'DENY', 'Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'" };
  const page = (title, body, status = 200) => new Response(`<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title} | 별빛 성당 운영</title><style>body{max-width:620px;margin:28px auto;padding:0 20px 40px;font:16px/1.7 system-ui,sans-serif;color:#26253a;background:#f6f3ec;word-break:keep-all}h1{font-size:21px}h2{margin:32px 0 10px;font-size:18px}.set{display:flex;align-items:center;justify-content:space-between;gap:16px;margin-bottom:10px;padding:10px 18px;background:#fff;border-radius:8px}.set p{margin:0}.set small{display:block}.set button{flex:none;margin:0}a{color:#26253a}nav{display:flex;flex-wrap:wrap;gap:4px 20px}nav a{padding:8px 0}nav a[aria-current]{font-weight:700;text-decoration-thickness:3px}article{padding:18px 20px;background:#fff;border-radius:8px;white-space:pre-wrap;overflow-wrap:anywhere}ul{margin:16px 0;padding:0;list-style:none}li{margin-bottom:10px;background:#fff;border-radius:8px}li a{display:block;padding:14px 18px;text-decoration:none}li a:hover{background:#fbe9c3;border-radius:8px}li b,li small{display:block;overflow-wrap:anywhere}li span{display:block;white-space:pre-wrap;overflow-wrap:anywhere}small{font-size:14px;color:#5c5a70}input{box-sizing:border-box;display:block;width:100%;min-height:46px;margin:6px 0 0;padding:8px 12px;border:1px solid #26253a;border-radius:8px;background:#fff;font:inherit}button{min-height:44px;margin:16px 8px 0 0;padding:8px 18px;border:1px solid #26253a;border-radius:8px;background:#fff;font:inherit;cursor:pointer}button.main{background:#26253a;color:#fff}:focus-visible{outline:3px solid #c8872e;outline-offset:2px}</style><h1>${title}</h1>${body}</html>`, { status, headers:head });
  const go = (to, more = {}) => new Response(null, { status:303, headers:{ ...head, ...more, Location:to } });
  const no = parseInt(url.searchParams.get('no'), 10), s = url.searchParams.get('s');
  try {
    const admin = await loggedIn(req, env);
    if (no && (admin || await signed(env, 'op:' + no, s))){   // 카드 하나
      const back = admin ? '<nav><a href="/op">카드 목록으로</a></nav>' : '', r = await env.DB.prepare('SELECT * FROM card WHERE no = ?1').bind(no).first(); if (!r) return page('카드 확인', back + '<p>이미 지워진 카드입니다.</p>');
      if (!r.tree && !r.reports && !r.hidden && s === null) return page('카드 확인', back + '<p>링크로만 보낸 카드라 내용을 보여 주지 않습니다.</p>', 403);   // 내리기보다 먼저 막는다: 내린 카드는 내용이 보인다
      if (req.method === 'POST'){
        const act = new URLSearchParams((await req.text()).slice(0, 200)).get('do');
        if (act === 'hide' || act === 'show') await env.DB.prepare('UPDATE card SET hidden = ?1 WHERE no = ?2').bind(act === 'hide' ? 1 : 0, no).run();
        else if (act === 'del') await env.DB.prepare('DELETE FROM card WHERE no = ?1 AND hidden = 1').bind(no).run();
        return go(url.pathname + url.search);
      }
      return page('카드 확인', `${back}<p>${r.tree ? '트리에 걸린 공개 카드' : '링크로만 보는 카드'} · 신고 ${r.reports}건 · 지금 ${r.hidden ? '<b>내려져 있음</b>' : '보이는 중'}</p><article>받는 사람: ${esc(r.to_name || '없음')}\n보내는 사람: ${esc(r.from_name || '없음')}\n\n${esc(r.msg)}</article>
      <form method="post"><button class="main" name="do" value="${r.hidden ? 'show' : 'hide'}">${r.hidden ? '다시 보이기' : '카드 내리기'}</button>${r.hidden ? '<button name="do" value="del">완전히 지우기</button>' : ''}</form><p>내린 카드는 링크와 트리에서 모두 보이지 않습니다.${r.hidden ? ' 완전히 지우면 되돌릴 수 없습니다.' : ''}</p>`);
    }
    if (s !== null) return page('카드 확인', '<p>열 수 없는 링크입니다.</p>', 403);
    if (!adminOn(env)) return page('카드 목록', '<p>아직 비밀번호를 정하지 않아 목록을 열 수 없습니다.</p>', 403);
    if (!admin){
      const form = (note = '', status = 200) => page('카드 목록', `${note}<form method="post"><label>운영자 비밀번호<input type="password" name="key" autocomplete="current-password" required autofocus></label><button class="main">들어가기</button></form>`, status);
      if (req.method !== 'POST') return form();
      const got = new URLSearchParams((await req.text()).slice(0, 400)).get('key') || '', day = seoulDay(), ip = req.headers.get('CF-Connecting-IP') || 'local', k = `login:i:${await sign(env, `lim:${day}:${ip}`)}`;
      const used = async key => (await env.DB.prepare('SELECT n FROM limits WHERE k = ?1').bind(key).first())?.n || 0, all = 'login:all:' + day;
      if (await used(k) >= LOGIN_TRY || await used(all) >= LOGIN_TRY_ALL) return form('<p>오늘은 너무 많이 틀려서 들어갈 수 없습니다. 내일 다시 해 주세요.</p>', 429);
      // 길이가 드러나지 않게 서명한 값끼리 비교한다
      const [x, y] = await Promise.all([got, env.ADMIN_KEY].map(v => sign(env, 'pw:' + v))); if (!crypto.subtle.timingSafeEqual(enc.encode(x), enc.encode(y))){ await bump(env, k, day); await bump(env, all, day); return form('<p role="alert">비밀번호가 맞지 않습니다.</p>', 403); }
      const end = Date.now() + LOGIN_HOURS*3600e3; return go(no ? `/op?no=${no}` : '/op', { 'Set-Cookie':`op=${end}.${await ticket(env, end)}; Path=/op; Max-Age=${LOGIN_HOURS*3600}; HttpOnly; Secure; SameSite=Strict` });
    }
    if (req.method === 'POST'){
      const m = (new URLSearchParams((await req.text()).slice(0, 200)).get('do') || '').match(/^(\w+):(on|off)$/);
      if (m && Object.hasOwn(ALARMS, m[1])){ await setAlarm(env, m[1], m[2] === 'on'); return go('/op'); }
      return go('/op', { 'Set-Cookie':'op=; Path=/op; Max-Age=0; HttpOnly; Secure; SameSite=Strict' });   // 나가기
    }
    const view = Object.hasOwn(VIEWS, url.searchParams.get('v') || '') ? url.searchParams.get('v') : 'report', before = parseInt(url.searchParams.get('before'), 10) || Number.MAX_SAFE_INTEGER;
    const [on, c, { results:rows }] = await Promise.all([ alarms(env),
      env.DB.prepare(`SELECT COUNT(*) AS total, ${Object.entries(VIEWS).map(([k, v]) => `COALESCE(SUM(${v[1]}), 0) AS n_${k}`).join(', ')} FROM card`).first(),
      env.DB.prepare(`SELECT no, to_name, msg, from_name, tree, reports, xmas, at FROM card WHERE ${VIEWS[view][1]} AND no < ?1 ORDER BY no DESC LIMIT ?2`).bind(before, OP_PAGE + 1).all()]);
    const list = rows.slice(0, OP_PAGE);
    return page('카드 목록', `<nav>${Object.entries(VIEWS).map(([k, v]) => `<a href="/op?v=${k}"${k === view ? ' aria-current="page"' : ''}>${v[0]} ${c['n_' + k]}</a>`).join('')}</nav><p><small>지금까지 남아 있는 카드는 모두 ${c.total}장입니다. 링크로만 보낸 카드는 신고되기 전에는 내용을 볼 수 없습니다.</small></p>
      ${list.length ? `<ul>${list.map(r => `<li><a href="/op?no=${r.no}"><b>${esc(r.to_name || '받는 사람 없음')} ← ${esc(r.from_name || '보내는 사람 없음')}</b><span>${esc([...r.msg].slice(0, 80).join(''))}${[...r.msg].length > 80 ? '…' : ''}</span><small>${seoulTime(r.at)} · ${r.tree ? '트리 공개' : '링크만'}${r.xmas ? ' · 25일 0시 열림' : ''}${r.reports ? ` · 신고 ${r.reports}건` : ''}</small></a></li>`).join('')}</ul>` : '<p>카드가 없습니다.</p>'}
      ${rows.length > OP_PAGE ? `<nav><a href="/op?v=${view}&before=${list.at(-1).no}">더 보기</a></nav>` : ''}<h2>슬랙 알림</h2><form method="post" action="/op">${Object.entries(ALARMS).map(([k, v]) => `<div class="set"><p><b>${v[0]} ${on[k] ? '켜짐' : '꺼짐'}</b><small>${v[1]}</small></p><button name="do" value="${k}:${on[k] ? 'off' : 'on'}"${on[k] ? '' : ' class="main"'} aria-label="${v[0]} ${on[k] ? '끄기' : '켜기'}">${on[k] ? '끄기' : '켜기'}</button></div>`).join('')}</form><p><small>꺼도 방문 숫자는 계속 셉니다. 카드 신고 알림은 항상 옵니다.</small></p><form method="post"><button name="do" value="out">나가기</button></form>`);
  } catch (e){ console.error('op', e && e.message); return page('카드 확인', '<p>지금은 열 수 없습니다. 잠시 뒤 다시 열어 주세요.</p>', 503); }
}

export async function cleanup(env, now = Date.now()){
  await env.DB.prepare('DELETE FROM limits WHERE day < ?1').bind(seoulDay(now)).run();
  if (now >= closeAt(env)) await env.DB.prepare('DELETE FROM card').run();
}
