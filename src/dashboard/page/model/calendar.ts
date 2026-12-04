import { addDays, weekdayOf } from "./dates.ts";
import type { Dashboard } from "./dashboard.ts";

// Calendar structure per day index, computed once.
export interface Calendar {
  dayWeekday: number[];
  dayMonthKey: string[];
  monthKeys: string[];
  dayMonth: number[];
  weekKeys: string[];
  dayWeek: number[];
  dayIndex: Map<string, number>;
}

export function buildCalendar(days: string[]): Calendar {
  const dayWeekday = days.map(weekdayOf);
  const dayMonthKey = days.map((s) => s.slice(0, 7));
  const monthKeys = [...new Set(dayMonthKey)];
  const dayMonth = dayMonthKey.map((k) => monthKeys.indexOf(k));
  const dayWeekStart = days.map((s, i) => addDays(s, -dayWeekday[i]));
  const weekKeys = [...new Set(dayWeekStart)];
  const dayWeek = dayWeekStart.map((k) => weekKeys.indexOf(k));
  const dayIndex = new Map(days.map((s, i) => [s, i]));

  return { dayWeekday, dayMonthKey, monthKeys, dayMonth, weekKeys, dayWeek, dayIndex };
}

// Whether the capture includes a whole day from local midnight.
export function coversDayStart(dash: Dashboard, day: string) {
  const { capturedFrom } = dash;
  return !capturedFrom || capturedFrom.date < day || (capturedFrom.date === day && capturedFrom.atMidnight);
}
