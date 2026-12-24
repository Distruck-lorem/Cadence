import { neon } from '@neondatabase/serverless';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import webpush from 'web-push';

let cachedJwksUrl = '';
let cachedJwks: ReturnType<typeof createRemoteJWKSet> | null = null;

function getJwks(authBaseUrl: string) {
  const normalized = authBaseUrl.replace(/\/+$/, '');
  const jwksUrl = `${normalized}/.well-known/jwks.json`;
  if (!cachedJwks || cachedJwksUrl !== jwksUrl) {
    cachedJwksUrl = jwksUrl;
    cachedJwks = createRemoteJWKSet(new URL(jwksUrl));
  }
  return cachedJwks;
}

export async function POST(request: Request): Promise<Response> {
  const databaseUrl = process.env.DATABASE_URL?.trim();
  const authUrl = process.env.VITE_NEON_AUTH_URL?.trim();
  const vapidPublic = process.env.VAPID_PUBLIC_KEY?.trim() || process.env.VITE_VAPID_PUBLIC_KEY?.trim();
  const vapidPrivate = process.env.VAPID_PRIVATE_KEY?.trim();
  const vapidSubject = process.env.VAPID_SUBJECT?.trim() || 'mailto:cadence-app@example.com';

  if (!databaseUrl || !authUrl || !vapidPublic || !vapidPrivate) {
    console.error('[push-test] Server push environment variables are incomplete');
    return Response.json(
      { error: 'Konfigurasi server notifikasi belum lengkap.' },
      { status: 500 }
    );
  }

  const authHeader = request.headers.get('authorization') ?? '';
  const match = /^Bearer\s+(.+)$/i.exec(authHeader);
  if (!match) {
    return Response.json({ error: 'Harus masuk ke Akun Cloud terlebih dahulu.' }, { status: 401 });
  }

  const token = match[1].trim();
  let userId = '';
  try {
    if (token.split('.').length === 3) {
      const { payload } = await jwtVerify(token, getJwks(authUrl));
      if (payload.sub && typeof payload.sub === 'string') {
        userId = payload.sub;
      }
    }
    if (!userId) {
      const sessionRes = await fetch(`${authUrl.replace(/\/+$/, '')}/get-session`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (sessionRes.ok) {
        const sessionData = (await sessionRes.json().catch(() => null)) as {
          user?: { id?: unknown };
        } | null;
        if (typeof sessionData?.user?.id === 'string' && sessionData.user.id) {
          userId = sessionData.user.id;
        }
      }
    }
    if (!userId) {
      return Response.json({ error: 'Token sesi tidak valid.' }, { status: 401 });
    }
  } catch (err) {
    console.error('[push-test] Session verification failed:', err);
    return Response.json({ error: 'Sesi tidak valid atau sudah berakhir.' }, { status: 401 });
  }

  let targetEndpoint = '';
  try {
    const body = (await request.json().catch(() => ({}))) as { endpoint?: unknown };
    if (typeof body.endpoint === 'string') targetEndpoint = body.endpoint.trim();
  } catch {
    // optional filter
  }

  try {
    webpush.setVapidDetails(vapidSubject, vapidPublic, vapidPrivate);
    const sql = neon(databaseUrl);

    const rows = (
      targetEndpoint
        ? await sql`
            SELECT id, endpoint, p256dh, auth
            FROM public.push_subscriptions
            WHERE user_id = ${userId} AND endpoint = ${targetEndpoint}
          `
        : await sql`
            SELECT id, endpoint, p256dh, auth
            FROM public.push_subscriptions
            WHERE user_id = ${userId}
          `
    ) as Array<{ id: string; endpoint: string; p256dh: string; auth: string }>;

    if (rows.length === 0) {
      return Response.json(
        { error: 'Perangkat ini belum terdaftar untuk notifikasi push.' },
        { status: 404 }
      );
    }

    let sent = 0;
    let pruned = 0;
    for (const row of rows) {
      try {
        await webpush.sendNotification(
          {
            endpoint: row.endpoint,
            keys: { p256dh: row.p256dh, auth: row.auth },
          },
          JSON.stringify({
            title: 'Cadence · Notifikasi Aktif!',
            body: 'Web Push berhasil terhubung. Pengingat review & streak akan dikirim otomatis.',
            url: '/?action=review',
            tag: 'cadence-test',
          }),
          { TTL: 300 }
        );
        sent += 1;
      } catch (err) {
        const statusCode =
          err && typeof err === 'object' && 'statusCode' in err
            ? (err as { statusCode?: number }).statusCode
            : undefined;
        if (statusCode === 404 || statusCode === 410) {
          await sql`DELETE FROM public.push_subscriptions WHERE id = ${row.id}`;
          pruned += 1;
        } else {
          console.error('[push-test] sendNotification error:', statusCode, err);
        }
      }
    }

    if (sent === 0) {
      return Response.json(
        { error: 'Gagal mengirim push ke perangkat (subscription kedaluwarsa).' },
        { status: 502 }
      );
    }

    return Response.json({ ok: true, sent, pruned });
  } catch (err) {
    console.error('[push-test] Unexpected error:', err);
    return Response.json({ error: 'Gagal mengirim notifikasi uji.' }, { status: 500 });
  }
}
