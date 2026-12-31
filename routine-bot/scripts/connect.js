// 배포한 주소를 텔레그램 봇에 연결한다. GitHub Actions에서 실행.
import { readFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { HELP } from "../src/messages.js";

export async function connect({ url, secret, chatId, api, wait = 10_000 }) {
  if (!/^\d+$/.test(chatId)) throw new Error("일기가 들어가므로 봇과의 1:1 대화만 쓸 수 있어요. ROUTINE_CHAT_ID에 개인 대화 ID를 넣어주세요.");
  const current = (await api("getWebhookInfo", {})).url;
  if (current && new URL(current).host !== new URL(url).host) {
    throw new Error("이 봇은 이미 다른 서비스에 연결돼 있어요. 새 봇을 만들어 ROUTINE_BOT_TOKEN에 넣어주세요.");
  }
  // 새 주소는 퍼지는 데 시간이 걸려 처음 몇 번은 실패할 수 있다.
  for (let attempt = 1; ; attempt++) {
    try {
      await api("setWebhook", {
        url, secret_token: secret, max_connections: 1, allowed_updates: ["message", "edited_message", "callback_query"],
      });
      break;
    } catch (e) {
      if (attempt === 6) throw e;
      await sleep(wait);
    }
  }
  await api("setMyCommands", { commands: [
    { command: "today", description: "오늘 체크리스트" },
    { command: "week", description: "이번 주 결과" },
    { command: "diary", description: "최근 일기" },
    { command: "goal", description: "주간 목표 바꾸기" },
    { command: "help", description: "사용법" },
  ] });
  if (!current) await api("sendMessage", { chat_id: chatId, ...HELP });
}

if (process.argv[1] === import.meta.filename) {
  const { BOT_TOKEN, CHAT_ID, WEBHOOK_SECRET, WRANGLER_OUTPUT_FILE_PATH } = process.env;
  const deploy = readFileSync(WRANGLER_OUTPUT_FILE_PATH, "utf8").trim().split("\n").map((l) => JSON.parse(l))
    .find((e) => e.type === "deploy");
  const url = deploy?.targets?.find((t) => t.includes(".workers.dev"));
  if (!url) throw new Error("배포 주소를 찾지 못했어요.");
  await connect({
    url: url.startsWith("http") ? url : `https://${url}`,
    secret: WEBHOOK_SECRET,
    chatId: CHAT_ID,
    api: async (method, body) => {
      const res = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/${method}`, {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!data.ok) throw new Error(`${method}: ${data.description}`);
      return data.result;
    },
  });
  console.log("텔레그램 연결 완료");
}
