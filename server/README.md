# 별빛 성당 서버

카드, 트리에 건 카드, 켜진 초의 합계(Worker + D1)와 방의 실시간 접속(Durable Object)을 맡는다.

```bash
npm install
```
```bash
npm run db
```
```bash
npm run dev
```

- 처음 한 번 `server/.dev.vars`에 `SIGN_KEY=아무 긴 값`, `DEV=1`, `ADMIN_KEY=시험용 비밀번호`를 적는다(저장소에 올리지 않음)
- 시험: `npm run test:words`(금칙어), `npm run test:cards`(카드), `npm run test:room`(방), `npm run test:load`(60명 부하, 30초). 뒤의 셋은 시험용 서버를 스스로 띄웠다가 끈다

## 배포할 때 (사용자 확인 후)

2026-12-17에 처음 올렸다. 코드를 고친 뒤에는 `npx wrangler deploy`만 하면 된다. 비밀값은 `SIGN_KEY`, `SLACK_WEBHOOK`, `SLACK_VISIT`(선택: 방문 알림과 통계를 다른 채널로), `ADMIN_KEY`(운영자 카드 목록 `/op`의 비밀번호, 6자 이상). 아래는 처음부터 새로 만들 때의 순서.

1. `wrangler d1 create starlight-cards` → 나온 ID를 `wrangler.toml`에
2. `wrangler d1 migrations apply starlight-cards --remote`
3. `wrangler secret put SIGN_KEY`(새 값), `wrangler secret put SLACK_WEBHOOK`. **`DEV`는 넣지 않는다**
4. `wrangler deploy` → 나온 주소를 `index.html`의 `API`에 적는다
5. `SIGN_KEY`를 바꾸면 이미 나눠 준 관리 링크와 신고 링크가 모두 못 쓰게 된다
