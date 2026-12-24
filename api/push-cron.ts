import { neon } from '@neondatabase/serverless';
import { handleSchedule } from '@vercel/schedules';
import webpush from 'web-push';

interface PushSubscriptionRow {
  id: string;
  user_id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  timezone: string;
  morning_enabled: boolean;
  morning_hour: number;
  evening_enabled: boolean;
  evening_hour: number;
  last_morning_sent_date: string | null;
  last_evening_sent_date: string | null;
}

interface PushPayload {
  title: string;
  body: string;
  url: string;
  tag: string;
}

const STREAK_TARGET = 10;

function getLocalClock(date: Date, timeZone: string): { dateKey: string; hour: number } {
  let safeTz = 'Asia/Jakarta';
  try {
    new Intl.DateTimeFormat('en-US', { timeZone }).format(date);
    safeTz = timeZone;
  } catch {
    safeTz = 'Asia/Jakarta';
  }
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: safeTz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);

  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  const hourNum = Number(get('hour'));
  return {
    dateKey: `${get('year')}-${get('month')}-${get('day')}`,
    hour: Number.isFinite(hourNum) ? hourNum % 24 : 0,
  };
}

function getWebPushStatusCode(err: unknown): number | undefined {
  if (err && typeof err === 'object' && 'statusCode' in err) {
    const code = (err as { statusCode?: unknown }).statusCode;
    return typeof code === 'number' ? code : undefined;
  }
  return undefined;
}

async function sendToSubscription(
  sub: PushSubscriptionRow,
  payload: PushPayload
): Promise<'sent' | 'gone' | 'error'> {
  try {
    await webpush.sendNotification(
      {
        endpoint: sub.endpoint,
        keys: { p256dh: sub.p256dh, auth: sub.auth },
      },
      JSON.stringify(payload),
      { TTL: 3600 }
    );
    return 'sent';
  } catch (err) {
    const code = getWebPushStatusCode(err);
    if (code === 404 || code === 410) {
      return 'gone';
    }
    console.error('[push-cron] Failed to send push notification:', code, err);
    return 'error';
  }
}

export const POST = handleSchedule(async (metadata) => {
  const databaseUrl = process.env.DATABASE_URL?.trim();
  const vapidPublic = process.env.VAPID_PUBLIC_KEY?.trim() || process.env.VITE_VAPID_PUBLIC_KEY?.trim();
  const vapidPrivate = process.env.VAPID_PRIVATE_KEY?.trim();
  const vapidSubject = process.env.VAPID_SUBJECT?.trim() || 'mailto:cadence-app@example.com';

  if (!databaseUrl || !vapidPublic || !vapidPrivate) {
    console.error('[push-cron] Missing DATABASE_URL or VAPID env vars');
    return;
  }

  webpush.setVapidDetails(vapidSubject, vapidPublic, vapidPrivate);
  const sql = neon(databaseUrl);

  const now = new Date();
  const nowMs = now.getTime();
  const subs = (await sql`
    SELECT
      id,
      user_id,
      endpoint,
      p256dh,
      auth,
      timezone,
      morning_enabled,
      morning_hour,
      evening_enabled,
      evening_hour,
      last_morning_sent_date,
      last_evening_sent_date
    FROM public.push_subscriptions
    WHERE morning_enabled = true OR evening_enabled = true
  `) as PushSubscriptionRow[];

  if (subs.length === 0) {
    console.log(`[push-cron] ${metadata.executionId}: no active subscriptions`);
    return;
  }

  const dueCountCache = new Map<string, number>();
  const easyCountCache = new Map<string, number>();
  let sentCount = 0;
  let prunedCount = 0;

  for (const sub of subs) {
    const { dateKey, hour } = getLocalClock(now, sub.timezone || 'Asia/Jakarta');

    const wantsMorning =
      sub.morning_enabled &&
      hour === Number(sub.morning_hour) &&
      sub.last_morning_sent_date !== dateKey;

    const wantsEvening =
      sub.evening_enabled &&
      hour === Number(sub.evening_hour) &&
      sub.last_evening_sent_date !== dateKey;

    if (!wantsMorning && !wantsEvening) continue;

    let removed = false;

    if (wantsMorning) {
      let dueCount = dueCountCache.get(sub.user_id);
      if (dueCount === undefined) {
        const rows = (await sql`
          SELECT COUNT(*)::int AS cnt
          FROM public.flashcards
          WHERE user_id = ${sub.user_id}
            AND deleted = false
            AND COALESCE((data->>'dueAt')::bigint, 0) <= ${nowMs}
        `) as Array<{ cnt: number }>;
        dueCount = rows[0]?.cnt ?? 0;
        dueCountCache.set(sub.user_id, dueCount);
      }

      if (dueCount > 0) {
        const status = await sendToSubscription(sub, {
          title: 'Cadence · Waktunya Review',
          body: `Ada ${dueCount} kartu siap di-review hari ini. Yuk luangkan 2 menit!`,
          url: '/?action=review',
          tag: 'cadence-daily-review',
        });
        if (status === 'gone') {
          await sql`DELETE FROM public.push_subscriptions WHERE id = ${sub.id}`;
          prunedCount += 1;
          removed = true;
        } else if (status === 'sent') {
          sentCount += 1;
          await sql`
            UPDATE public.push_subscriptions
            SET last_morning_sent_date = ${dateKey}, updated_at = ${nowMs}
            WHERE id = ${sub.id}
          `;
        }
      }
    }

    if (!removed && wantsEvening) {
      const cacheKey = `${sub.user_id}_${dateKey}`;
      let easyCount = easyCountCache.get(cacheKey);
      if (easyCount === undefined) {
        const rows = (await sql`
          SELECT COALESCE(jsonb_array_length(data->'words'), 0)::int AS cnt
          FROM public.streak_logs
          WHERE user_id = ${sub.user_id}
            AND date_key = ${dateKey}
          LIMIT 1
        `) as Array<{ cnt: number }>;
        easyCount = rows[0]?.cnt ?? 0;
        easyCountCache.set(cacheKey, easyCount);
      }

      if (easyCount < STREAK_TARGET) {
        const remaining = STREAK_TARGET - easyCount;
        const status = await sendToSubscription(sub, {
          title: 'Cadence · Jaga Streak Hari Ini',
          body:
            easyCount > 0
              ? `Baru ${easyCount}/${STREAK_TARGET} kata Easy. Sisa ${remaining} kata lagi untuk mengamankan streak!`
              : `Streak hari ini belum aktif. Hafalkan ${STREAK_TARGET} kata Easy untuk menjaganya!`,
          url: '/?action=review',
          tag: 'cadence-daily-streak',
        });
        if (status === 'gone') {
          await sql`DELETE FROM public.push_subscriptions WHERE id = ${sub.id}`;
          prunedCount += 1;
        } else if (status === 'sent') {
          sentCount += 1;
          await sql`
            UPDATE public.push_subscriptions
            SET last_evening_sent_date = ${dateKey}, updated_at = ${nowMs}
            WHERE id = ${sub.id}
          `;
        }
      }
    }
  }

  console.log(
    `[push-cron] ${metadata.executionId}: checked=${subs.length} sent=${sentCount} pruned=${prunedCount}`
  );
});
