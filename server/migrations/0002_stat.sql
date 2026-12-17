-- 하루 통계(서울 날짜별 숫자만). 사람이나 브라우저를 알아볼 값은 넣지 않는다
CREATE TABLE stat (day TEXT NOT NULL, k TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (day, k));
