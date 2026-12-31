import { ROUTINES } from "./routines.js";

const LIMIT = 4000; // 텔레그램 제한은 4096자
const short = (day) => `${+day.slice(5, 7)}/${+day.slice(8)}`;
const weekLine = (status) => status.map((r) => `${r.name} ${r.count}/${r.goal}`).join(" · ");

export const isLeft = (r) => !r.done && r.count < r.goal;

function keyboard(day, items) {
  const all = items.map((r) => ({
    text: `${r.done ? "✅" : "⬜"} ${r.name}`,
    callback_data: `${r.done ? 0 : 1}:${day}:${r.key}`,
  }));
  return { inline_keyboard: [all.slice(0, 2), all.slice(2)].filter((row) => row.length) };
}

export function checklist(day, status, { intro = "", note = "" } = {}) {
  const done = status.filter((r) => r.done).length;
  const title = `${done === status.length ? "🎉" : "🌿"} ${short(day)} 오늘 루틴 (${done}/${status.length})`;
  return {
    text: [intro, title, `이번 주: ${weekLine(status)}`, note].filter(Boolean).join("\n\n"),
    reply_markup: keyboard(day, status),
  };
}

export function morning(day, status, started, twoDaysAgo) {
  const nudges = started <= twoDaysAgo
    ? status.filter((r) => isLeft(r) && r.missedTwo).map((r) => `오늘은 ${r.min}만 해도 완료예요.`)
    : [];
  return checklist(day, status, { intro: "좋은 아침이에요 ☀️", note: nudges.join("\n") });
}

export function evening(day, status) {
  const left = status.filter(isLeft);
  if (!left.length) return null;
  const lines = left.map((r) => `· ${r.min}이면 완료`);
  if (left.some((r) => r.key === "diary")) lines.push("", "일기는 여기에 한 줄 보내면 저장돼요.");
  return { text: `🌙 오늘 남은 루틴이에요\n\n${lines.join("\n")}`, reply_markup: keyboard(day, left) };
}

export function weekly(status) {
  const got = status.reduce((n, r) => n + Math.min(r.count, r.goal), 0);
  const percent = Math.round((got / status.reduce((n, r) => n + r.goal, 0)) * 100);
  const lines = status.map((r) => `${r.count >= r.goal ? "✅" : "▫️"} ${r.name} ${r.count}/${r.goal}`);
  return { text: `📊 이번 주 달성률 ${percent}%\n\n${lines.join("\n")}` };
}

export function diaryList(entries) {
  if (!entries.length) return { text: "아직 저장된 일기가 없어요. 한 줄만 보내보세요." };
  let text = "📔 최근 일기";
  for (const e of entries) {
    const next = `\n\n${short(e.day)}\n${e.text}`;
    if (text.length + next.length > LIMIT) {
      if (text.length < LIMIT / 2) text += `${next.slice(0, LIMIT - text.length)}…`;
      break;
    }
    text += next;
  }
  return { text };
}

export const GOAL_HELP = { text: "이렇게 보내주세요: /goal 운동 4\n운동·독서·일기·청소 중 하나와 주 1~7회를 적으면 돼요." };
export const TEXT_ONLY = { text: "일기는 글로 보내주세요. 사진이나 음성은 저장하지 못해요." };
export const HELP = {
  text: `안녕하세요, 루틴 봇이에요 🌿

이만큼만 해도 완료예요.
${ROUTINES.map((r) => `· ${r.min}`).join("\n")}

아침 8시에 체크리스트를 보내고, 저녁 9시에 남은 것만 알려드려요. 일요일 밤 10시엔 한 주를 정리해요.
여기에 글을 보내면 일기로 저장돼요.

/today 오늘 체크리스트
/week 이번 주 결과
/diary 최근 일기
/goal 운동 4 주간 목표 바꾸기`,
};
