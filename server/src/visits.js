// 운영자 슬랙: 새 방문 알림과 하루 통계
// 방문 = 같은 브라우저가 나간 뒤 30분(VISIT_GAP_SEC) 안에 다시 오거나 방을 옮긴 것은 하나로 묶은 것.
// 브라우저는 날짜와 비밀값을 섞은 해시로만 알아보고, 그 해시는 다음 날 새벽에 지운다(limits). 남는 것은 숫자뿐(stat)
import { sign, seoulDay, slack } from './cards.js';

// 이름 낱말: index.html 문구표의 한국어 nickA, nickB와 같게(test/words.mjs가 확인)
export const NICK_A = ['고요한', '포근한', '반짝이는', '따뜻한', '은은한', '다정한', '맑은', '하얀', '잔잔한', '느긋한', '수줍은', '환한', '겨울밤의', '눈 맞은', '새벽의', '기쁜', '작은', '푸른', '졸린', '노래하는'];
export const NICK_B = ['촛불', '종소리', '별', '눈송이', '트리', '리스', '솔방울', '호랑가시', '오르간', '등불', '벽난로', '양초', '눈사람', '사슴', '별빛', '장갑', '목도리', '창문', '캐럴', '코코아'];
const ALERTS = 300;   // 하루 알림 수. 넘으면 통계만 센다(장난으로 채널이 넘치는 것도 막는다)

// 관리자 페이지에서 켜고 끄는 슬랙 알림. 꺼도 숫자는 계속 센다. 카드 신고 알림은 끌 수 없다
export const ALARMS = { visit:['입장 알림', '누가 들어올 때마다'], daily:['하루 통계', '매일 밤 0시 5분에 어제 숫자'] };
export async function alarms(env){ const off = new Set((await env.DB.prepare("SELECT k FROM setting WHERE v = 'off'").all()).results.map(r => r.k)); return Object.fromEntries(Object.keys(ALARMS).map(k => [k, !off.has('alarm:' + k)])); }
export const setAlarm = (env, k, on) => env.DB.prepare('INSERT INTO setting(k, v) VALUES(?1, ?2) ON CONFLICT(k) DO UPDATE SET v = ?2').bind('alarm:' + k, on ? 'on' : 'off').run();

export async function count(env, k, day = seoulDay()){ return (await env.DB.prepare('INSERT INTO stat(day, k, n) VALUES(?1, ?2, 1) ON CONFLICT(day, k) DO UPDATE SET n = n + 1 RETURNING n').bind(day, k).first()).n; }

// 입장. who: 브라우저 값. 돌려주는 값은 나갈 때 visitLeave에 그대로 넘긴다
export const visitKey = async (env, who, day = seoulDay()) => `visit:${await sign(env, `visit:${day}:${who}`)}`;
export async function visitJoin(env, key, { room, nick, here }){
  const now = Date.now(), day = seoulDay(now), gap = (+env.VISIT_GAP_SEC || 1800)*1000;
  const last = (await env.DB.prepare('SELECT n FROM limits WHERE k = ?1').bind(key).first())?.n;
  await env.DB.prepare('INSERT INTO limits(k, n, day) VALUES(?1, ?2, ?3) ON CONFLICT(k) DO UPDATE SET n = ?2').bind(key, now, day).run();
  if (last && now - last < gap) return;
  if (!last) await count(env, 'people', day);
  await count(env, 'room' + room, day); const n = await count(env, 'visits', day);
  if (!(await alarms(env)).visit) return;
  if (n < ALERTS) await slack(env, `:wave: *${NICK_A[nick[0]]} ${NICK_B[nick[1]]}* 님이 ${room}번 방에 들어왔어요 (지금 이 방에 ${here}명, 오늘 전체 ${n}번째 방문)`, 'visit');
  else if (n === ALERTS) await slack(env, `:wave: 오늘 방문이 ${n}회를 넘어 입장 알림을 쉽니다. 하루 통계는 그대로 보내 드려요.`, 'visit');
}
// 오래 머문 사람이 나갔다가 바로 다시 와도 한 방문이 되게 마지막 시각을 고친다
export const visitLeave = (env, key) => env.DB.prepare('UPDATE limits SET n = ?2 WHERE k = ?1').bind(key, Date.now()).run();

// 하루 통계. 00:05에 돌기 때문에 방금 끝난 어제 것을 보낸다
export async function dayReport(env, now = Date.now()){
  if (!(await alarms(env)).daily) return;
  const day = seoulDay(now - 864e5), from = Date.parse(day + 'T00:00:00+09:00');
  const [{ results }, cards, candle] = await Promise.all([
    env.DB.prepare('SELECT k, n FROM stat WHERE day = ?1').bind(day).all(),
    env.DB.prepare('SELECT COUNT(*) AS n, COALESCE(SUM(tree), 0) AS tree FROM card WHERE at >= ?1 AND at < ?2').bind(from, from + 864e5).first(),
    env.DB.prepare('SELECT n FROM candle WHERE day = ?1').bind(day).first()]);
  const s = Object.fromEntries(results.map(r => [r.k, r.n])), [, m, d] = day.split('-').map(Number);
  await slack(env, `:bar_chart: *${m}월 ${d}일 방문 ${s.visits || 0}회* (브라우저 기준 ${s.people || 0}명)\n방별 입장 ${Array.from({ length:+env.MAX_ROOMS || 3 }, (_, i) => `${i + 1}번 ${s['room' + (i + 1)] || 0}`).join(' · ')}\n카드 ${cards.n}장(트리에 공개 ${cards.tree}장) · 켜진 초 ${candle?.n || 0}개 · 카드 신고 ${s.reports || 0}건`, 'visit');
}
