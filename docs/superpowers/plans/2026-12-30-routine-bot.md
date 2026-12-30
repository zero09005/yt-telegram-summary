# Routine Bot Implementation Plan

**Goal:** 승인된 루틴 봇을 `routine-bot/`에 구현한다.
**Architecture:** Cloudflare Worker 하나가 webhook과 cron을 처리하고 D1에 저장한다. 실행 의존성 없음.
**Tech Stack:** JavaScript, node:test, node:sqlite(테스트용 D1 대역), wrangler
**Spec:** `docs/superpowers/specs/2026-12-30-routine-bot-design.md`

## Review Focus
- 자정~새벽 4시 입력은 전날로 기록
- 같은 버튼/메시지가 두 번 와도 한 번만 반영
- 다른 대화방이나 잘못된 비밀값은 거부
- 긴 일기도 텔레그램 길이 제한 안에서 표시
- 처음 쓰는 날 "이틀 빠졌다"고 하지 않음

## Tasks
- [x] 1. 날짜·저장·메시지: `src/routines.js`, `src/store.js`, `src/messages.js`, `migrations/0001_init.sql`
- [x] 2. webhook과 cron: `src/index.js`, `test/bot.test.js`
- [x] 3. 배포: `wrangler.toml`, `scripts/connect.js`, `.github/workflows/routine-bot.yml`, `README.md`
