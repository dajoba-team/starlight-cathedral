// 금칙어 확인: node test/words.mjs
import { readFileSync } from 'node:fs';
import { badCard, badChat } from '../src/words.js';
const pass = ['촛불이 꺼져도', '내 새끼들 사랑해', 'I wish it would snow', '다시 발견한 행복', '역시 발걸음이 가볍다', '시발점이 된 만남', '어려움이 닥쳐도 함께', '추위가 닥쳐온다', '엄마를 졸라 산 선물', '산에서 감을 따먹던 시절', 'Dear Dick and Jane', 'Merry Christmas.Love you', 'Scunthorpe에서', '글씨 발전했네', '병 신경 쓰지 마', '2026.12.25 만나요', '아기 새끼손가락', '지난 일은 다 잊자', '메리 크리스마스!! 🎄👨‍👩‍👧', 'shiitake mushroom', '고생 많았어. 존경해', '개새싹', '떡치는 소리가 정겹다', 'Giáng sinh an lành nhé các bạn', 'Mua lon bia và con cá', 'Đi đâu đó cũng được', 'Chúc mừng năm mới, dì ơi', 'Đêm đông ấm áp', 'Cây đàn đẹp quá', 'Con chó nhà mình dễ thương lắm', 'Đúng rồi', 'Mẹ mình nấu cơm ngon'];
const block = ['씨발', '씨1발', '씨.발', '시발 뭐야', '이 개새끼야', 'FUCK you', 'what the fucking', '병신', '씨​발', '닥쳐!', '닥쳐라', '여기 https://a.com', 'abc.com 오세요', 'open.kakao.com/x', 'ｆｕｃｋ', '조건만남', 'địt mẹ', 'Đéo cần', 'đồ lồn', 'vcl luôn', 'đm thằng kia', 'ĐỊT', 'đi\u0323t me\u0323'];
let bad = 0; pass.forEach(s => { if (badCard(s)){ bad++; console.log('막히면 안 됨:', s); } }); block.forEach(s => { if (!badCard(s)){ bad++; console.log('막혀야 함:', s); } });
const chatOK = ['안녕하세요', '촛불이 꺼져 가요', '불이 꺼져서 어두워요', '아기 새끼 고양이 봤어요', '저 새끼고양이 귀엽다', '코트 벗어 두고 왔어요', '감 따먹던 생각나요', '병 신경 쓰지 마세요', '7시 발 기차 타요', '메리 크리스마스~~', 'ㅋㅋㅋㅋ', 'Merry Christmas!', '추위가 닥쳐와요', '개 새로 데려왔어요', 'Xin chào mọi người', 'Chúc Giáng sinh vui vẻ'];
const chatNo = ['꺼져', '좀 꺼져라!', '닥쳐', '이 새끼야', '야 새끼야', '병 신', '개 새끼', '찐따', 'send nudes', '씨발', 'abc.com', 'óc chó', 'đụ má'];
chatOK.forEach(s => { if (badChat(s)){ bad++; console.log('채팅에서 막히면 안 됨:', s); } }); chatNo.forEach(s => { if (!badChat(s)){ bad++; console.log('채팅에서 막혀야 함:', s); } });
// 방문 알림의 이름 낱말이 화면과 같은지
const html = readFileSync(new URL('../../index.html', import.meta.url), 'utf8'), src = readFileSync(new URL('../src/visits.js', import.meta.url), 'utf8');
[['nickA', 'NICK_A'], ['nickB', 'NICK_B']].forEach(([a, b]) => { const x = html.match(new RegExp(a + ':(\\[.*?\\])'))[1], y = src.match(new RegExp(b + ' = (\\[.*?\\])'))[1]; if (x !== y){ bad++; console.log('이름 낱말이 다름:', a); } });
console.log(bad ? `FAIL ${bad}` : `ok ${pass.length + block.length + chatOK.length + chatNo.length}`); process.exit(bad ? 1 : 0);
