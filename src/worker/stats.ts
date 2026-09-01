import { shanghaiDate } from "./budget";

export type StreakBaseline = {
  date: string;
  count: number;
};

export function computeStreak(
  checkedDates: Iterable<string>,
  today: string,
  baseline?: StreakBaseline | null
) {
  const dates = new Set(checkedDates);
  const cursor = new Date(`${today}T12:00:00+08:00`);
  if (!dates.has(today)) cursor.setUTCDate(cursor.getUTCDate() - 1);
  let streak = 0;
  while (dates.has(shanghaiDate(cursor))) {
    streak += 1;
    if (baseline && shanghaiDate(cursor) === baseline.date) {
      return streak + Math.max(0, baseline.count - 1);
    }
    cursor.setUTCDate(cursor.getUTCDate() - 1);
  }
  return streak;
}
