// 금칙어 확인: node test/words.mjs
import { badCard } from '../src/words.js';
const pass = ['촛불이 꺼져도', '내 새끼들 사랑해', 'I wish it would snow', '다시 발견한 행복', '역시 발걸음이 가볍다', '시발점이 된 만남', '어려움이 닥쳐도 함께', '추위가 닥쳐온다', '엄마를 졸라 산 선물', '산에서 감을 따먹던 시절', 'Dear Dick and Jane', 'Merry Christmas.Love you', 'Scunthorpe에서', '글씨 발전했네', '병 신경 쓰지 마', '2026.12.25 만나요', '아기 새끼손가락', '지난 일은 다 잊자', '메리 크리스마스!! 🎄👨‍👩‍👧', 'shiitake mushroom', '고생 많았어. 존경해', '개새싹', '떡치는 소리가 정겹다'];
const block = ['씨발', '씨1발', '씨.발', '시발 뭐야', '이 개새끼야', 'FUCK you', 'what the fucking', '병신', '씨​발', '닥쳐!', '닥쳐라', '여기 https://a.com', 'abc.com 오세요', 'open.kakao.com/x', 'ｆｕｃｋ', '조건만남'];
let bad = 0; pass.forEach(s => { if (badCard(s)){ bad++; console.log('막히면 안 됨:', s); } }); block.forEach(s => { if (!badCard(s)){ bad++; console.log('막혀야 함:', s); } });
console.log(bad ? `FAIL ${bad}` : `ok ${pass.length + block.length}`); process.exit(bad ? 1 : 0);
