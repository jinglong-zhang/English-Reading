import { shanghaiDate } from "./budget";

export function computeStreak(checkedDates: Iterable<string>, today: string) {
  const dates = new Set(checkedDates);
  const cursor = new Date(`${today}T12:00:00+08:00`);
  if (!dates.has(today)) cursor.setUTCDate(cursor.getUTCDate() - 1);
  let streak = 0;
  while (dates.has(shanghaiDate(cursor))) {
    streak += 1;
    cursor.setUTCDate(cursor.getUTCDate() - 1);
  }
  return streak;
}
