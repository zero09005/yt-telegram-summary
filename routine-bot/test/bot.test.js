import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import worker, { CRON } from "../src/index.js";
import { dayOf, weekStart } from "../src/routines.js";
import { connect } from "../scripts/connect.js";

// D1 중 실제로 쓰는 메서드만 흉내 낸 대역
function fakeD1() {
  const db = new DatabaseSync(":memory:");
  db.exec(readFileSync(new URL("../migrations/0001_init.sql", import.meta.url), "utf8"));
  const stmt = (sql, args = []) => ({
    bind: (...a) => stmt(sql, a),
    run: async () => db.prepare(sql).run(...args),
    all: async () => ({ results: db.prepare(sql).all(...args) }),
    first: async () => db.prepare(sql).get(...args) ?? null,
  });
  return { prepare: (sql) => stmt(sql), batch: (list) => Promise.all(list.map((s) => s.run())), raw: db };
}

let env, sent, nextId;
const kst = (s) => Date.parse(`${s}+09:00`);

beforeEach(() => {
  sent = [];
  nextId = 1;
  env = { DB: fakeD1(), BOT_TOKEN: "T", CHAT_ID: "42", WEBHOOK_SECRET: "s" };
  globalThis.fetch = async (url, init) => {
    sent.push({ method: String(url).split("/").pop(), ...JSON.parse(init.body) });
    return Response.json({ ok: true, result: {} });
  };
});

const post = (update, secret = "s") =>
  worker.fetch(new Request("https://x/", {
    method: "POST", body: JSON.stringify(update), headers: { "x-telegram-bot-api-secret-token": secret },
  }), env);
const say = (text, at, extra = {}) =>
  post({ message: { message_id: nextId++, date: kst(at) / 1000, chat: { id: 42 }, text, ...extra } });
const tap = (data, chat = 42) =>
  post({ callback_query: { id: "q", data, message: { message_id: 9, chat: { id: chat } } } });
const cron = (which, at) => worker.scheduled({ cron: CRON[which], scheduledTime: kst(at) }, env);
const buttons = (m) => m.reply_markup.inline_keyboard.flat();
const checks = () => env.DB.raw.prepare("SELECT day, routine FROM checks ORDER BY 1,2").all().map((r) => `${r.day} ${r.routine}`);

test("하루는 새벽 4시, 한 주는 월요일에 시작", () => {
  assert.equal(dayOf(kst("2027-01-01T03:59:00")), "2026-12-31");
  assert.equal(dayOf(kst("2027-01-01T04:00:00")), "2027-01-01");
  assert.equal(weekStart("2027-01-03"), "2026-12-28");
  assert.equal(weekStart("2026-12-28"), "2026-12-28");
});

test("아침 체크리스트: 버튼 4개, 첫날엔 빠졌다고 하지 않음", async () => {
  await cron("morning", "2026-12-30T08:00:00");
  assert.match(sent[0].text, /오늘 루틴 \(0\/4\)/);
  assert.match(sent[0].text, /운동 0\/3 · 독서 0\/7 · 일기 0\/7 · 청소 0\/2/);
  assert.doesNotMatch(sent[0].text, /오늘은/);
  assert.equal(buttons(sent[0]).length, 4);
});

test("버튼은 중복 전달돼도 한 번만 체크되고, 다시 누르면 해제", async () => {
  await tap("1:2026-12-30:exercise");
  await tap("1:2026-12-30:exercise");
  assert.deepEqual(checks(), ["2026-12-30 exercise"]);
  const edit = sent.find((m) => m.method === "editMessageText");
  assert.match(edit.text, /\(1\/4\)/);
  assert.equal(buttons(edit)[0].callback_data, "0:2026-12-30:exercise");
  await tap("0:2026-12-30:exercise");
  assert.deepEqual(checks(), []);
});

test("이상한 버튼 값은 무시", async () => {
  assert.equal((await tap("1:bad:exercise")).status, 200);
  assert.equal((await tap("1:2026-12-30:constructor")).status, 200);
  assert.deepEqual(checks(), []);
});

test("다른 대화방과 잘못된 비밀값은 거부", async () => {
  assert.equal((await post({}, "wrong")).status, 401);
  await tap("1:2026-12-30:exercise", 99);
  await post({ message: { message_id: 1, date: 1, chat: { id: 99 }, text: "안녕" } });
  assert.deepEqual(checks(), []);
  assert.equal(sent.length, 0);
});

test("저녁엔 남은 것만, 목표를 채운 항목은 제외", async () => {
  for (const d of ["28", "29", "30"]) await tap(`1:2026-12-${d}:exercise`);
  await tap("1:2026-12-31:reading");
  sent = [];
  await cron("evening", "2026-12-31T21:00:00");
  assert.deepEqual(buttons(sent[0]).map((b) => b.text), ["⬜ 일기", "⬜ 청소"]);
});

test("다 했으면 저녁엔 조용함", async () => {
  for (const r of ["exercise", "reading", "diary", "cleaning"]) await tap(`1:2026-12-30:${r}`);
  sent = [];
  await cron("evening", "2026-12-30T21:00:00");
  assert.equal(sent.length, 0);
});

test("이틀 연속 빠진 항목만 가볍게 권함", async () => {
  await cron("morning", "2026-12-28T08:00:00");
  await tap("1:2026-12-29:reading");
  sent = [];
  await cron("morning", "2026-12-30T08:00:00");
  assert.match(sent[0].text, /오늘은 운동 10분만/);
  assert.doesNotMatch(sent[0].text, /오늘은 책/);
});

test("글을 보내면 일기로 저장되고, 자정 넘어 쓰면 전날 것", async () => {
  await say("힘들었지만 뿌듯", "2026-12-31T00:30:00");
  assert.deepEqual(checks(), ["2026-12-30 diary"]);
  assert.match(sent[0].text, /저장/);
  await say("/diary", "2026-12-31T09:00:00");
  assert.match(sent.at(-1).text, /12\/30[\s\S]*힘들었지만 뿌듯/);
});

test("같은 일기가 다시 전달돼도 한 번만, 수정하면 내용이 바뀜", async () => {
  const message = { message_id: 7, date: kst("2026-12-30T21:00:00") / 1000, chat: { id: 42 }, text: "처음" };
  await post({ message });
  await post({ message });
  await post({ edited_message: { ...message, text: "고침" } });
  const rows = env.DB.raw.prepare("SELECT text FROM diary").all();
  assert.deepEqual(rows.map((r) => r.text), ["고침"]);
});

test("사진만 보내면 저장하지 않고 안내", async () => {
  await say(undefined, "2026-12-30T21:00:00");
  assert.deepEqual(checks(), []);
  assert.match(sent[0].text, /글로/);
});

test("긴 일기도 길이 제한 안에서 보여줌", async () => {
  await say("가".repeat(4096), "2026-12-30T21:00:00");
  await say("나".repeat(4096), "2026-12-30T21:01:00");
  await say("/diary", "2026-12-30T21:02:00");
  assert.ok(sent.at(-1).text.length <= 4096);
  assert.match(sent.at(-1).text, /나/);
});

test("목표 변경과 잘못된 값 안내", async () => {
  await say("/goal 운동 4", "2026-12-30T10:00:00");
  assert.match(sent.at(-1).text, /운동 0\/4/);
  for (const bad of ["/goal 운동 8", "/goal 수영 2", "/goal"]) {
    await say(bad, "2026-12-30T10:00:00");
    assert.match(sent.at(-1).text, /\/goal 운동 4/);
  }
  assert.equal(env.DB.raw.prepare("SELECT count(*) n FROM diary").get().n, 0);
});

test("주간 결과: 초과 달성은 100%까지만 계산", async () => {
  for (const d of ["28", "29", "30", "31"]) await tap(`1:2026-12-${d}:exercise`);
  await tap("1:2026-12-27:reading"); // 지난주
  sent = [];
  await cron("weekly", "2027-01-03T22:00:00");
  assert.match(sent[0].text, /운동 4\/3/);
  assert.match(sent[0].text, /독서 0\/7/);
  assert.match(sent[0].text, /16%/); // 3 / 19
});

test("텔레그램 전송이 실패해도 저장은 유지, 정기 알림 실패는 드러남", async () => {
  globalThis.fetch = async () => Response.json({ ok: false, description: "x" }, { status: 400 });
  assert.equal((await say("기록", "2026-12-30T21:00:00")).status, 200);
  assert.deepEqual(checks(), ["2026-12-30 diary"]);
  await assert.rejects(cron("morning", "2026-12-31T08:00:00"));
});

test("cron 설정이 코드와 일치", () => {
  const toml = readFileSync(new URL("../wrangler.toml", import.meta.url), "utf8");
  for (const c of Object.values(CRON)) assert.ok(toml.includes(`"${c}"`), c);
});

test("연결: 다른 서비스의 webhook은 덮어쓰지 않음", async () => {
  const calls = [];
  const api = (url) => async (method, body) => { calls.push({ method, body }); return method === "getWebhookInfo" ? { url } : true; };
  const base = { url: "https://routine-bot.me.workers.dev", secret: "s", chatId: "42" };
  await assert.rejects(connect({ ...base, api: api("https://hooks.zapier.com/x") }), /다른 서비스/);
  assert.ok(!calls.some((c) => c.method === "setWebhook"));
  await connect({ ...base, api: api("") });
  assert.equal(calls.find((c) => c.method === "setWebhook").body.secret_token, "s");
  await assert.rejects(connect({ ...base, chatId: "-100", api: api("") }), /1:1/);
});
