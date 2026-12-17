// 카드·트리·초 API. 원본은 D1 한 곳. 응답은 [상태, 내용]
// POST /card           카드 만들기 → { id, key }   key = 보낸 사람만 받는 삭제 표(저장하지 않고 서명으로 만든다)
// GET  /card/:id       카드 읽기 → { card } 또는 0시 전이면 { card:{ art, locked } }
// POST /card/:id/del   { key }
// GET  /tree?before=no 트리에 건 카드, 새것부터
// POST /report         { id } 또는 { no }
// GET·POST /candle     오늘(서울) 켜진 초 합계 / 하나 켜기
import { badCard } from './words.js';

const ART = new Set(['church', 'crib', 'tree', 'star', 'angel', 'candle']);   // index.html ART와 같게
const MAX = { to:20, msg:300, from:20 }, MAX_BODY = 4096, PAGE = 12;
const DAY_LIMIT = { card:20, report:10, candle:30 };                  // 브라우저 하나가 하루에
const IP_LIMIT = { card:200, report:100, candle:1000 };               // 같은 IP가 하루에(학교·성당처럼 와이파이를 같이 쓰는 곳 때문에 넉넉히)
const unlockAt = env => +env.UNLOCK_AT || Date.UTC(2026, 11, 24, 10);   // 세계에서 가장 먼저 25일이 되는 시각. 그 전에는 글과 이름을 보내지 않는다
const closeAt = env => +env.CLOSE_AT || Date.UTC(2027, 0, 31, 15);      // 서울 1월 31일이 끝나는 시각
const seoulDay = (t = Date.now()) => new Date(t + 9*3600e3).toISOString().slice(0, 10);

const enc = new TextEncoder(), hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
async function sign(env, what){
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
async function slack(env, t){ if (env.SLACK_WEBHOOK) await fetch(env.SLACK_WEBHOOK, { method:'POST', headers:{ 'content-type':'application/json' }, body:JSON.stringify({ text:t }) }); }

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
    // 카드 내용은 슬랙에 보내지 않는다(보관 기간이 끝나도 슬랙에 남는다). 같은 카드로 알림이 쏟아지지 않게 1, 3, 10번째만
    if ([1, 3, 10].includes(reports)){ const link = `${url.origin}/op?no=${r.no}&s=${await sign(env, 'op:' + r.no)}`; ctx.waitUntil(slack(env, `:triangular_flag_on_post: 카드 신고 ${reports}건\n내용 보고 내리기: ${link}`).catch(() => {})); if (env.DEV === '1') return [200, { ok:true, op:link }]; }
    return [200, { ok:true }];
  }
  return [404, { error:'not found' }];
}

/* 운영자 화면: 신고 알림의 서명된 링크로만 열린다. 보기(GET)만으로는 아무것도 바뀌지 않는다 */
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
export async function operator(req, env, url){
  const head = { 'content-type':'text/html; charset=utf-8', 'Cache-Control':'no-store', 'X-Robots-Tag':'noindex', 'Referrer-Policy':'no-referrer', 'X-Frame-Options':'DENY', 'Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'" };
  const page = (body, status = 200) => new Response(`<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>카드 신고 확인</title><style>body{max-width:520px;margin:32px auto;padding:0 20px;font:16px/1.7 system-ui,sans-serif;color:#26253a;background:#f6f3ec}article{padding:18px 20px;background:#fff;border-radius:8px;white-space:pre-wrap;overflow-wrap:anywhere}button{min-height:44px;margin:16px 8px 0 0;padding:8px 18px;border:1px solid #26253a;border-radius:8px;background:#fff;font:inherit}button.main{background:#26253a;color:#fff}</style><h1 style="font-size:20px">카드 신고 확인</h1>${body}</html>`, { status, headers:head });
  const no = parseInt(url.searchParams.get('no'), 10);
  try {
    if (!no || !await signed(env, 'op:' + no, url.searchParams.get('s'))) return page('<p>열 수 없는 링크입니다.</p>', 403);
    if (req.method === 'POST'){
      const act = new URLSearchParams((await req.text()).slice(0, 200)).get('do');
      if (act === 'hide' || act === 'show') await env.DB.prepare('UPDATE card SET hidden = ?1 WHERE no = ?2').bind(act === 'hide' ? 1 : 0, no).run();
      else if (act === 'del') await env.DB.prepare('DELETE FROM card WHERE no = ?1').bind(no).run();
      return new Response(null, { status:303, headers:{ ...head, Location:url.pathname + url.search } });
    }
    const r = await env.DB.prepare('SELECT * FROM card WHERE no = ?1').bind(no).first(); if (!r) return page('<p>이미 지워진 카드입니다.</p>');
    return page(`<p>${r.tree ? '트리에 걸린 공개 카드' : '링크로만 보는 카드'} · 신고 ${r.reports}건 · 지금 ${r.hidden ? '<b>내려져 있음</b>' : '보이는 중'}</p><article>받는 사람: ${esc(r.to_name || '없음')}\n보내는 사람: ${esc(r.from_name || '없음')}\n\n${esc(r.msg)}</article>
      <form method="post"><button class="main" name="do" value="${r.hidden ? 'show' : 'hide'}">${r.hidden ? '다시 보이기' : '카드 내리기'}</button>${r.hidden ? '<button name="do" value="del">완전히 지우기</button>' : ''}</form><p>내린 카드는 링크와 트리에서 모두 보이지 않습니다.</p>`);
  } catch (e){ console.error('op', e && e.message); return page('<p>지금은 열 수 없습니다. 잠시 뒤 다시 열어 주세요.</p>', 503); }
}

export async function cleanup(env, now = Date.now()){
  await env.DB.prepare('DELETE FROM limits WHERE day < ?1').bind(seoulDay(now)).run();
  if (now >= closeAt(env)) await env.DB.prepare('DELETE FROM card').run();
}
