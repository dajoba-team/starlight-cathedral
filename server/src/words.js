// 카드 금칙어. 편지에는 긴 글이 오가므로 멀쩡한 문장을 막지 않는 쪽으로 좁게 잡는다(test/words.mjs에 예문).
// - 띄어쓰기를 지우고 비교하지 않는다: "다시 발견", "역시 발걸음"이 걸린다
// - 꺼져, 새끼, 닥쳐, 졸라, 따먹, dick처럼 평범한 문장에도 나오는 말은 단독으로 막지 않는다
const KO = [
  /씨발|씨빨|시빨|쓰발|ㅅㅂ|ㅆㅂ|씹새|씹년|씹할|좆|존나|ㅈㄴ|개새끼|개새키|ㄱㅅㄲ|병신|븅신|ㅂㅅ|지랄|ㅈㄹ|미친놈|미친년|엠창|느금마|니애미|니애비|느개비/,
  /(^|\s)시발(?!점|역|택시)/, /(^|\s)씨 발(\s|$|놈|년)/, /(^|\s)닥쳐(라|\s*[!.~]|$)/, /뒈져|뒤져버려/,
  /섹스|쎅스|젖꼭지|빨아줘|조건만남|원나잇|몸사진/, /(^|\s)야동/,
  /한남충|김치녀|된장녀|일베충|틀딱|짱깨|쪽바리|장애인새끼/,
];
// 영어는 낱말 단위로만
const EN = /\b(motherfuck\w*|fuck\w*|bullshit|shit|shitty|bitch|bitches|porn|porno|pussy|sluts?|whores?|nigg(er|a)s?|cunts?|faggots?)\b/i;
// 베트남어도 낱말 단위로만. 성조 없는 글자(lon=캔, cac=여러)는 평범한 말이라 막지 않고, 성조가 붙은 욕과 줄임말만
const VI = /(^|[^\p{L}\p{N}])(địt|đụ|đéo|lồn|cặc|buồi|đĩ|đm|đmm|đcm|dcm|vcl|vkl|clgt|óc chó|thằng chó|con chó cái|mẹ mày|đồ khốn|chịch|thủ dâm|khiêu dâm)(?=$|[^\p{L}\p{N}])/iu;
const LINK = /https?:|www\.|\b[a-z0-9-]+\.(com|net|org|kr|io|gg|ly|xyz|shop|site|link)\b|open\.kakao|\bt\.me\/|discord\.gg/i;

// 걸리면 이유('word' / 'link'), 아니면 null
export function badCard(s){
  const t = s.normalize('NFKC').replace(/[­​-‏⁠﻿]/g, '');
  if (LINK.test(t)) return 'link';
  if (EN.test(t)) return 'word';
  if (VI.test(t)) return 'word';
  const ko = t.replace(/[^\s가-힣ㄱ-ㅎㅏ-ㅣ!.~]/g, ''), bare = ko.replace(/[!.~]/g, '');   // 사이에 끼운 숫자·기호는 빼고 본다
  return KO.some(r => r.test(ko) || r.test(bare)) ? 'word' : null;
}

/* 채팅은 모르는 사람끼리 나누는 짧은 말이라 조금 더 막는다 */
const CHAT = [
  /^\s*(좀\s*)?(꺼져|닥쳐)(라|줘|요)?[\s!.~]*$/, /(이|저|그|야)\s*새끼(?!\s*(손|발|고양|강아|양|곰|오리))/, /또라이|찐따|염병|메갈|흑형|떡치|성인방/,
  /가슴\s*(좀\s*)?만[져지]|엉덩이\s*(좀\s*)?만[져지]|따먹(고\s*싶|을래|자)|벗어\s*(봐|줘)/, /(^|\s)병\s신(\s|$|아)/, /(^|\s)개\s새\s?끼/,
];
export function badChat(s){
  const bad = badCard(s); if (bad) return bad; const t = s.normalize('NFKC'), ko = t.replace(/[^\s가-힣ㄱ-ㅎㅏ-ㅣ!.~]/g, '');
  return CHAT.some(r => r.test(ko)) || /\b(nudes?|boobs?|dickhead|asshole|retard(ed)?|kys)\b/i.test(t) ? 'word' : null;
}
