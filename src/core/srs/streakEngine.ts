import type { DailyStreakLog } from '../types';

export const STREAK_DAILY_TARGET = 10;

export interface StreakSummary {
  todayKey: string;
  todayEasyCount: number;
  todayCompleted: boolean;
  currentStreak: number;
  longestStreak: number;
  totalActiveDays: number;
}

export interface CalendarCell {
  key: string;
  dateKey: string | null;
  day: number | null;
  easyCount: number;
  words: string[];
  isActive: boolean;
  isPartial: boolean;
  isToday: boolean;
  isFuture: boolean;
}

export function toLocalDateKey(date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function addDaysToDateKey(dateKey: string, deltaDays: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, (d || 1) + deltaDays, 12, 0, 0));
  const year = dt.getUTCFullYear();
  const month = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const day = String(dt.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function computeStreakSummary(
  logs: DailyStreakLog[],
  now = new Date()
): StreakSummary {
  const todayKey = toLocalDateKey(now);
  const byDate = new Map<string, DailyStreakLog>();
  for (const log of logs) {
    byDate.set(log.dateKey, log);
  }

  const todayLog = byDate.get(todayKey);
  const todayEasyCount = todayLog?.words.length ?? 0;
  const todayCompleted = todayEasyCount >= STREAK_DAILY_TARGET;

  const activeDates = new Set<string>();
  for (const [dateKey, log] of byDate.entries()) {
    if (log.words.length >= STREAK_DAILY_TARGET) {
      activeDates.add(dateKey);
    }
  }

  // Count consecutive days up to today (or yesterday if today isn't completed yet)
  let currentStreak = 0;
  const yesterdayKey = addDaysToDateKey(todayKey, -1);
  let cursor: string | null = activeDates.has(todayKey)
    ? todayKey
    : activeDates.has(yesterdayKey)
      ? yesterdayKey
      : null;

  while (cursor && activeDates.has(cursor)) {
    currentStreak += 1;
    cursor = addDaysToDateKey(cursor, -1);
  }

  // Compute longest consecutive streak across all recorded active days
  const sortedActive = Array.from(activeDates).sort();
  let longestStreak = 0;
  let run = 0;
  let prevKey: string | null = null;
  for (const dk of sortedActive) {
    if (prevKey && addDaysToDateKey(prevKey, 1) === dk) {
      run += 1;
    } else {
      run = 1;
    }
    if (run > longestStreak) longestStreak = run;
    prevKey = dk;
  }

  return {
    todayKey,
    todayEasyCount,
    todayCompleted,
    currentStreak,
    longestStreak,
    totalActiveDays: activeDates.size,
  };
}

export function getMonthCalendarCells(
  year: number,
  monthIndex0: number,
  logs: DailyStreakLog[],
  now = new Date()
): CalendarCell[] {
  const todayKey = toLocalDateKey(now);
  const byDate = new Map<string, DailyStreakLog>();
  for (const log of logs) {
    byDate.set(log.dateKey, log);
  }

  const firstWeekday = new Date(year, monthIndex0, 1).getDay(); // 0=Sun..6=Sat
  const daysInMonth = new Date(year, monthIndex0 + 1, 0).getDate();
  const cells: CalendarCell[] = [];

  for (let i = 0; i < firstWeekday; i++) {
    cells.push({
      key: `pad_${i}`,
      dateKey: null,
      day: null,
      easyCount: 0,
      words: [],
      isActive: false,
      isPartial: false,
      isToday: false,
      isFuture: false,
    });
  }

  const monthStr = String(monthIndex0 + 1).padStart(2, '0');
  for (let d = 1; d <= daysInMonth; d++) {
    const dateKey = `${year}-${monthStr}-${String(d).padStart(2, '0')}`;
    const log = byDate.get(dateKey);
    const words = log?.words ?? [];
    const easyCount = words.length;
    const isActive = easyCount >= STREAK_DAILY_TARGET;
    const isPartial = easyCount > 0 && easyCount < STREAK_DAILY_TARGET;

    cells.push({
      key: dateKey,
      dateKey,
      day: d,
      easyCount,
      words,
      isActive,
      isPartial,
      isToday: dateKey === todayKey,
      isFuture: dateKey > todayKey,
    });
  }

  return cells;
}
