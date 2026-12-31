import { ROUTINES, addDays, dayOf, isDay } from "./routines.js";
import * as store from "./store.js";
import * as msg from "./messages.js";

// UTC 기준. wrangler.toml의 crons와 같아야 한다.
export const CRON = {
  morning: "0 23 * * *", // 한국시간 오전 8시
  evening: "0 12 * * *", // 한국시간 오후 9시
  weekly: "0 13 * * SUN", // 한국시간 일요일 오후 10시
};

async function telegram(env, method, body) {
  const res = await fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/${method}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`${method} 실패: ${res.status} ${(await res.json().catch(() => ({}))).description ?? ""}`);
}

const send = (env, message) => telegram(env, "sendMessage", { chat_id: env.CHAT_ID, ...message });

// 저장은 이미 끝났으므로 답장 실패로 텔레그램이 같은 요청을 반복하게 하지 않는다.
const quietly = (promise) => promise.catch((e) => {
  if (!e.message.includes("message is not modified")) console.error(e.message);
});

async function setGoal(db, args) {
  const routine = ROUTINES.find((r) => r.name === args[0]);
  if (!routine || !/^[1-7]$/.test(args[1] ?? "")) return false;
  await store.setGoal(db, routine.key, Number(args[1]));
  return true;
}

async function reply(env, message) {
  const db = env.DB;
  const today = dayOf(message.date * 1000);
  const text = (message.text ?? message.caption ?? "").trim();
  await store.startedOn(db, today);
  if (!text) return msg.TEXT_ONLY;

  if (!text.startsWith("/")) {
    await store.addDiary(db, message.message_id, today, text);
    return msg.checklist(today, await store.loadStatus(db, today), { intro: "📔 일기를 저장했어요." });
  }

  const [command, ...args] = text.split(/\s+/);
  switch (command.split("@")[0]) {
    case "/today":
      return msg.checklist(today, await store.loadStatus(db, today));
    case "/week":
      return msg.weekly(await store.loadStatus(db, today));
    case "/diary":
      return msg.diaryList(await store.recentDiary(db));
    case "/goal":
      if (!(await setGoal(db, args))) return msg.GOAL_HELP;
      return msg.checklist(today, await store.loadStatus(db, today), { intro: "목표를 바꿨어요." });
    default:
      return msg.HELP;
  }
}

async function onTap(env, query) {
  const [want, day, key] = (query.data ?? "").split(":");
  if (/^[01]$/.test(want) && isDay(day) && ROUTINES.some((r) => r.key === key)) {
    await store.setCheck(env.DB, day, key, want === "1");
    const view = msg.checklist(day, await store.loadStatus(env.DB, day));
    await quietly(telegram(env, "editMessageText", {
      chat_id: env.CHAT_ID, message_id: query.message.message_id, ...view,
    }));
  }
  await quietly(telegram(env, "answerCallbackQuery", { callback_query_id: query.id }));
}

async function onUpdate(env, update) {
  const message = update.message ?? update.edited_message ?? update.callback_query?.message;
  if (String(message?.chat?.id) !== env.CHAT_ID) return;
  if (update.callback_query) return onTap(env, update.callback_query);
  if (update.edited_message) {
    const text = (message.text ?? message.caption ?? "").trim();
    if (text) await store.editDiary(env.DB, message.message_id, text);
    return;
  }
  await quietly(send(env, await reply(env, message)));
}

export default {
  async fetch(request, env) {
    if (request.method !== "POST" || !env.WEBHOOK_SECRET ||
        request.headers.get("x-telegram-bot-api-secret-token") !== env.WEBHOOK_SECRET) {
      return new Response("unauthorized", { status: 401 });
    }
    await onUpdate(env, await request.json());
    return new Response("ok");
  },

  async scheduled(event, env) {
    const today = dayOf(event.scheduledTime);
    const started = await store.startedOn(env.DB, today);
    const status = await store.loadStatus(env.DB, today);
    let message = null;
    if (event.cron === CRON.morning) message = msg.morning(today, status, started, addDays(today, -2));
    if (event.cron === CRON.evening) message = msg.evening(today, status);
    if (event.cron === CRON.weekly) message = msg.weekly(status);
    if (message) await send(env, message);
  },
};
