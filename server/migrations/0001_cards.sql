-- 카드. 시각은 ms. no는 트리 목록과 신고에 쓰는 번호, id는 링크에 들어가는 추측할 수 없는 값
CREATE TABLE card (
  no INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT NOT NULL UNIQUE,
  art TEXT NOT NULL,
  to_name TEXT NOT NULL,
  msg TEXT NOT NULL,
  from_name TEXT NOT NULL,
  xmas INTEGER NOT NULL DEFAULT 0,     -- 25일 0시에 열기
  tree INTEGER NOT NULL DEFAULT 0,     -- 트리에도 걸기(공개)
  hidden INTEGER NOT NULL DEFAULT 0,   -- 운영자가 내림
  reports INTEGER NOT NULL DEFAULT 0,
  at INTEGER NOT NULL
);
CREATE INDEX card_tree ON card(no DESC) WHERE tree = 1 AND hidden = 0;

-- 서울 날짜별로 켜진 초의 합계
CREATE TABLE candle (day TEXT PRIMARY KEY, n INTEGER NOT NULL);

-- 하루 횟수 제한. 브라우저와 IP는 날짜와 비밀값을 섞은 해시로만 두고, 지난 날짜는 매일 지운다
CREATE TABLE limits (k TEXT PRIMARY KEY, n INTEGER NOT NULL, day TEXT NOT NULL);
