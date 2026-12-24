export interface LocalClockInfo {
  dateKey: string; // YYYY-MM-DD in subscriber's timezone
  hour: number; // 0-23 in subscriber's timezone
}

export interface PushNotificationPayload {
  title: string;
  body: string;
  url: string;
  tag: string;
}

export const STREAK_DAILY_TARGET = 10;

export function getLocalClockInTimezone(date: Date, timeZone: string): LocalClockInfo {
  const safeTz = (() => {
    try {
      new Intl.DateTimeFormat('en-US', { timeZone }).format(date);
      return timeZone;
    } catch {
      return 'Asia/Jakarta';
    }
  })();

  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: safeTz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);

  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  const year = get('year');
  const month = get('month');
  const day = get('day');
  const hourNum = Number(get('hour'));

  return {
    dateKey: `${year}-${month}-${day}`,
    hour: Number.isFinite(hourNum) ? hourNum % 24 : 0,
  };
}

export function buildMorningReviewPayload(dueCount: number): PushNotificationPayload | null {
  if (dueCount <= 0) return null;
  return {
    title: 'Cadence · Waktunya Review',
    body: `Ada ${dueCount} kartu siap di-review hari ini. Yuk luangkan 2 menit!`,
    url: '/?action=review',
    tag: 'cadence-daily-review',
  };
}

export function buildEveningStreakPayload(todayEasyCount: number): PushNotificationPayload | null {
  if (todayEasyCount >= STREAK_DAILY_TARGET) return null;
  const remaining = STREAK_DAILY_TARGET - todayEasyCount;
  return {
    title: 'Cadence · Jaga Streak Hari Ini',
    body:
      todayEasyCount > 0
        ? `Baru ${todayEasyCount}/${STREAK_DAILY_TARGET} kata Easy. Sisa ${remaining} kata lagi untuk mengamankan streak!`
        : `Streak hari ini belum aktif. Hafalkan ${STREAK_DAILY_TARGET} kata Easy untuk menjaganya!`,
    url: '/?action=review',
    tag: 'cadence-daily-streak',
  };
}
