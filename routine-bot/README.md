# 루틴 봇

운동·독서·일기·청소를 텔레그램에서 챙겨주는 1인용 봇입니다.

## 처음 한 번만 하는 준비

1. [Cloudflare](https://dash.cloudflare.com/sign-up)에 무료로 가입합니다.
2. 왼쪽 메뉴에서 **Workers & Pages**를 한 번 엽니다. `workers.dev` 주소를 정하라고 나오면 정합니다. 이 화면에 있는 **Account ID**를 복사합니다.
3. 프로필의 **API Tokens → Create Token**에서 **Edit Cloudflare Workers** 템플릿을 고르고, 권한에 **Account · D1 · Edit**를 추가해 토큰을 만듭니다.
4. GitHub 저장소의 **Settings → Secrets and variables → Actions**에 두 값을 추가합니다.
   - `CLOUDFLARE_ACCOUNT_ID`
   - `CLOUDFLARE_API_TOKEN`
5. **Actions → Routine bot deploy → Run workflow**를 누릅니다. 끝나면 텔레그램으로 인사 메시지가 옵니다.

텔레그램은 유튜브 요약 봇의 `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`를 그대로 씁니다. 봇이나 대화방을 따로 쓰려면 `ROUTINE_BOT_TOKEN`, `ROUTINE_CHAT_ID`를 추가하세요. 일기가 저장되므로 봇과의 1:1 대화에서만 동작합니다.

## 사용법

- 버튼을 누르면 체크되고, 다시 누르면 해제됩니다.
- 글을 보내면 그날 일기로 저장됩니다. 새벽 4시 전에 쓴 글은 전날 일기입니다.
- `/today` 오늘 · `/week` 이번 주 · `/diary` 최근 일기 · `/goal 운동 4` 목표 변경

일기는 GitHub가 아니라 본인 Cloudflare 계정의 데이터베이스에 저장됩니다.

## 고치기

알림 시각은 `wrangler.toml`과 `src/index.js`의 `CRON`을 함께 바꿉니다(UTC, 한국시간 - 9시간). 테스트는 `npm test`.
