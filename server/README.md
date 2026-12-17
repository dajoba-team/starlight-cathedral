# 별빛 성당 서버

카드, 트리에 건 카드, 켜진 초의 합계를 맡는다(Cloudflare Worker + D1). 방과 실시간 접속은 4-2단계에서 추가한다.

```bash
npm install
```
```bash
npm run db
```
```bash
npm run dev
```

- 처음 한 번 `server/.dev.vars`에 `SIGN_KEY=아무 긴 값`과 `DEV=1`을 적는다(저장소에 올리지 않음)
- 시험: `npm run test:words`(금칙어), `npm run test:cards`(서버를 따로 띄워 전체 확인)

## 배포할 때 (사용자 확인 후)

1. `wrangler d1 create starlight-cards` → 나온 ID를 `wrangler.toml`에
2. `wrangler d1 migrations apply starlight-cards --remote`
3. `wrangler secret put SIGN_KEY`(새 값), `wrangler secret put SLACK_WEBHOOK`. **`DEV`는 넣지 않는다**
4. `wrangler deploy` → 나온 주소를 `index.html`의 `API`에 적는다
5. `SIGN_KEY`를 바꾸면 이미 나눠 준 관리 링크와 신고 링크가 모두 못 쓰게 된다
