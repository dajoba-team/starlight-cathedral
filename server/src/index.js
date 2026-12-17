// 별빛 성당 서버의 입구
import { api, operator, cleanup } from './cards.js';
import { dayReport } from './visits.js';
export { Room } from './room.js';

const PROD_ORIGIN = 'https://starlight.dajoba.kr';
// 개발 중 맥(localhost)과 같은 와이파이의 폰(사설 IP)에서 여는 페이지. 배포한 서버에서는 DEV 값이 없어 허용하지 않는다
const DEV_ORIGIN = /^http:\/\/(localhost|127\.0\.0\.1|10\.\d+\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|192\.168\.\d+\.\d+)(:\d+)?$/;

export default {
  async fetch(req, env, ctx){
    const url = new URL(req.url);
    if (url.pathname === '/') return new Response('starlight-server ok');
    if (url.pathname === '/op') return operator(req, env, url);
    const origin = req.headers.get('Origin') || '';
    if (origin !== PROD_ORIGIN && !(env.DEV === '1' && DEV_ORIGIN.test(origin))) return new Response('forbidden origin', { status:403 });
    const cors = { 'Access-Control-Allow-Origin':origin, 'Vary':'Origin', 'Cache-Control':'no-store' };
    if (req.method === 'OPTIONS') return new Response(null, { status:204, headers:{ ...cors, 'Access-Control-Allow-Methods':'GET, POST', 'Access-Control-Allow-Headers':'content-type', 'Access-Control-Max-Age':'86400' } });
    const rooms = +env.MAX_ROOMS || 3, room = n => env.ROOMS.get(env.ROOMS.idFromName('room-' + n));
    if (url.pathname === '/ws'){
      if (req.headers.get('Upgrade') !== 'websocket') return new Response('websocket only', { status:426 });
      const n = Number(url.searchParams.get('room')); if (!Number.isInteger(n) || n < 1 || n > rooms) return new Response('no such room', { status:404 });
      return room(n).fetch(req);
    }
    if (url.pathname === '/rooms') return Response.json({ cap:+env.ROOM_CAP || 20, rooms:await Promise.all(Array.from({ length:rooms }, (_, i) => room(i + 1).fetch('https://room/count').then(r => r.json()).then(j => j.n).catch(() => null))) }, { headers:cors });
    let r;
    try { r = await api(req, env, ctx, url); } catch (e) { console.error('api', url.pathname, e && e.message); r = [503, { error:'busy' }]; }   // D1 한도 초과 포함
    return Response.json(r[1], { status:r[0], headers:cors });
  },
  async scheduled(event, env){ await dayReport(env).catch(e => console.error('report', e && e.message)); await cleanup(env); }   // 카드를 지우기 전에 어제 통계부터,
};
