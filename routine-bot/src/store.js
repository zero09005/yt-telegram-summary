import { ROUTINES, addDays, weekStart } from "./routines.js";

const INSERT_CHECK = "INSERT OR IGNORE INTO checks (day, routine) VALUES (?, ?)";

export async function setCheck(db, day, key, done) {
  const sql = done ? INSERT_CHECK : "DELETE FROM checks WHERE day = ? AND routine = ?";
  await db.prepare(sql).bind(day, key).run();
}

export async function setGoal(db, key, perWeek) {
  await db.prepare("INSERT OR REPLACE INTO goals (routine, per_week) VALUES (?, ?)").bind(key, perWeek).run();
}

// message_id가 기본키라 텔레그램이 같은 글을 다시 보내도 한 번만 저장된다.
export async function addDiary(db, messageId, day, text) {
  await db.batch([
    db.prepare("INSERT OR IGNORE INTO diary (message_id, day, text) VALUES (?, ?, ?)").bind(messageId, day, text),
    db.prepare(INSERT_CHECK).bind(day, "diary"),
  ]);
}

export async function editDiary(db, messageId, text) {
  await db.prepare("UPDATE diary SET text = ? WHERE message_id = ?").bind(text, messageId).run();
}

export async function recentDiary(db) {
  return (await db.prepare("SELECT day, text FROM diary ORDER BY day DESC, message_id DESC LIMIT 7").all()).results;
}

// 처음 쓴 날을 기억해 두고, 그 전날들은 "빠진 날"로 세지 않는다.
export async function startedOn(db, today) {
  await db.prepare("INSERT OR IGNORE INTO meta (key, value) VALUES ('started', ?)").bind(today).run();
  return (await db.prepare("SELECT value FROM meta WHERE key = 'started'").first()).value;
}

// 그날의 체크 상태와 그 주(월~일)의 횟수
export async function loadStatus(db, day) {
  const monday = weekStart(day);
  const from = [monday, addDays(day, -2)].sort()[0];
  const checks = (await db.prepare("SELECT day, routine FROM checks WHERE day >= ? AND day <= ?")
    .bind(from, addDays(monday, 6)).all()).results;
  const goals = (await db.prepare("SELECT routine, per_week FROM goals").all()).results;
  return ROUTINES.map((r) => {
    const days = checks.filter((c) => c.routine === r.key).map((c) => c.day);
    return {
      ...r,
      goal: goals.find((g) => g.routine === r.key)?.per_week ?? r.goal,
      done: days.includes(day),
      count: days.filter((d) => d >= monday).length,
      missedTwo: !days.includes(addDays(day, -1)) && !days.includes(addDays(day, -2)),
    };
  });
}
