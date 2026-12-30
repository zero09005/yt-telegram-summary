export const ROUTINES = [
  { key: "exercise", name: "운동", goal: 3, min: "운동 10분" },
  { key: "reading", name: "독서", goal: 7, min: "책 2쪽" },
  { key: "diary", name: "일기", goal: 7, min: "일기 한 줄" },
  { key: "cleaning", name: "청소", goal: 2, min: "청소 5분" },
];

const HOUR = 3600_000;
const iso = (ms) => new Date(ms).toISOString().slice(0, 10);

// 한국시간(UTC+9) 새벽 4시에 날짜가 바뀐다.
export const dayOf = (ms) => iso(ms + (9 - 4) * HOUR);
export const addDays = (day, n) => iso(Date.parse(day) + n * 24 * HOUR);
export const weekStart = (day) => addDays(day, -((new Date(day).getUTCDay() + 6) % 7));
export const isDay = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));
