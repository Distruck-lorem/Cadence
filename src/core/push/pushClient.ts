import { neon, type CloudUser } from '../cloud/neonClient';

export interface PushPrefs {
  enabled: boolean;
  endpoint: string | null;
  timezone: string;
  morningEnabled: boolean;
  morningHour: number;
  eveningEnabled: boolean;
  eveningHour: number;
}

export const DEFAULT_PUSH_PREFS: PushPrefs = {
  enabled: false,
  endpoint: null,
  timezone: detectUserTimezone(),
  morningEnabled: true,
  morningHour: 8,
  eveningEnabled: true,
  eveningHour: 20,
};

const VAPID_PUBLIC_KEY = import.meta.env.VITE_VAPID_PUBLIC_KEY?.trim() ?? '';

export function detectUserTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Jakarta';
  } catch {
    return 'Asia/Jakarta';
  }
}

export function isWebPushConfigured(): boolean {
  return Boolean(VAPID_PUBLIC_KEY);
}

export function isIosDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /iphone|ipad|ipod/i.test(navigator.userAgent);
}

export function isStandalonePwa(): boolean {
  if (typeof window === 'undefined') return false;
  const nav = navigator as Navigator & { standalone?: boolean };
  return (
    window.matchMedia?.('(display-mode: standalone)').matches === true ||
    nav.standalone === true
  );
}

export function getWebPushSupport(): {
  supported: boolean;
  needsHomeScreenInstall: boolean;
  reason?: string;
} {
  if (typeof window === 'undefined') {
    return { supported: false, needsHomeScreenInstall: false };
  }
  if (isIosDevice() && !isStandalonePwa()) {
    return {
      supported: false,
      needsHomeScreenInstall: true,
      reason: 'Di iPhone/iPad, tambahkan Cadence ke Home Screen dulu lalu buka dari ikon aplikasi.',
    };
  }
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
    return {
      supported: false,
      needsHomeScreenInstall: false,
      reason: 'Browser ini belum mendukung Web Push Notification.',
    };
  }
  if (!isWebPushConfigured()) {
    return {
      supported: false,
      needsHomeScreenInstall: false,
      reason: 'Kunci VAPID Web Push belum dikonfigurasi.',
    };
  }
  return { supported: true, needsHomeScreenInstall: false };
}

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

function bufferToBase64Url(buf: ArrayBuffer | null): string {
  if (!buf) return '';
  const bytes = new Uint8Array(buf);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return window.btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function hashEndpoint(endpoint: string): Promise<string> {
  const enc = new TextEncoder().encode(endpoint);
  const digest = await crypto.subtle.digest('SHA-256', enc);
  return Array.from(new Uint8Array(digest))
    .slice(0, 12)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function getCurrentSwSubscription(): Promise<PushSubscription | null> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return null;
  const reg = await navigator.serviceWorker.ready;
  return reg.pushManager.getSubscription();
}

export async function loadCurrentPushPrefs(user: CloudUser): Promise<PushPrefs> {
  const fallback: PushPrefs = { ...DEFAULT_PUSH_PREFS, timezone: detectUserTimezone() };
  if (!neon) return fallback;

  const sub = await getCurrentSwSubscription().catch(() => null);
  if (!sub) return fallback;

  const { data, error } = await neon
    .from('push_subscriptions')
    .select('endpoint, timezone, morning_enabled, morning_hour, evening_enabled, evening_hour')
    .eq('user_id', user.id)
    .eq('endpoint', sub.endpoint)
    .maybeSingle();

  if (error || !data) {
    return { ...fallback, endpoint: sub.endpoint };
  }

  const row = data as {
    endpoint: string;
    timezone: string;
    morning_enabled: boolean;
    morning_hour: number;
    evening_enabled: boolean;
    evening_hour: number;
  };

  return {
    enabled: true,
    endpoint: row.endpoint,
    timezone: row.timezone || fallback.timezone,
    morningEnabled: Boolean(row.morning_enabled),
    morningHour: Number(row.morning_hour ?? 8),
    eveningEnabled: Boolean(row.evening_enabled),
    eveningHour: Number(row.evening_hour ?? 20),
  };
}

export async function enableWebPush(
  user: CloudUser,
  prefs: Pick<PushPrefs, 'morningEnabled' | 'morningHour' | 'eveningEnabled' | 'eveningHour' | 'timezone'>
): Promise<PushPrefs> {
  if (!neon) {
    throw new Error('Masuk ke Akun Cloud dulu untuk mengaktifkan notifikasi push.');
  }
  const support = getWebPushSupport();
  if (!support.supported) {
    throw new Error(support.reason || 'Web Push tidak didukung di perangkat ini.');
  }

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    throw new Error(
      permission === 'denied'
        ? 'Izin notifikasi diblokir di browser. Aktifkan kembali dari pengaturan situs.'
        : 'Izin notifikasi belum diberikan.'
    );
  }

  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY),
    });
  }

  const p256dh = bufferToBase64Url(sub.getKey('p256dh'));
  const auth = bufferToBase64Url(sub.getKey('auth'));
  if (!p256dh || !auth) {
    throw new Error('Browser gagal membuat kunci enkripsi notifikasi.');
  }

  const id = `ps_${user.id.slice(0, 12)}_${await hashEndpoint(sub.endpoint)}`;
  const now = Date.now();
  const tz = prefs.timezone || detectUserTimezone();

  const { error } = await neon.from('push_subscriptions').upsert(
    {
      id,
      user_id: user.id,
      endpoint: sub.endpoint,
      p256dh,
      auth,
      timezone: tz,
      morning_enabled: prefs.morningEnabled,
      morning_hour: prefs.morningHour,
      evening_enabled: prefs.eveningEnabled,
      evening_hour: prefs.eveningHour,
      user_agent: navigator.userAgent.slice(0, 180),
      created_at: now,
      updated_at: now,
    },
    { onConflict: 'endpoint' }
  );

  if (error) {
    throw new Error(`Gagal menyimpan langganan notifikasi: ${error.message}`);
  }

  return {
    enabled: true,
    endpoint: sub.endpoint,
    timezone: tz,
    morningEnabled: prefs.morningEnabled,
    morningHour: prefs.morningHour,
    eveningEnabled: prefs.eveningEnabled,
    eveningHour: prefs.eveningHour,
  };
}

export async function updateWebPushPrefs(user: CloudUser, prefs: PushPrefs): Promise<void> {
  if (!neon || !prefs.endpoint) return;
  const { error } = await neon
    .from('push_subscriptions')
    .update({
      timezone: prefs.timezone || detectUserTimezone(),
      morning_enabled: prefs.morningEnabled,
      morning_hour: prefs.morningHour,
      evening_enabled: prefs.eveningEnabled,
      evening_hour: prefs.eveningHour,
      updated_at: Date.now(),
    })
    .eq('user_id', user.id)
    .eq('endpoint', prefs.endpoint);

  if (error) {
    throw new Error(`Gagal memperbarui jadwal notifikasi: ${error.message}`);
  }
}

export async function disableWebPush(user: CloudUser): Promise<void> {
  const sub = await getCurrentSwSubscription().catch(() => null);
  const endpoint = sub?.endpoint ?? null;

  if (sub) {
    await sub.unsubscribe().catch(() => {});
  }
  if (neon && endpoint) {
    await neon
      .from('push_subscriptions')
      .delete()
      .eq('user_id', user.id)
      .eq('endpoint', endpoint);
  }
}

export async function sendTestPushNotification(endpoint?: string | null): Promise<void> {
  if (!neon) {
    throw new Error('Masuk ke Akun Cloud dulu untuk mengirim tes notifikasi.');
  }
  const sessionRes = await neon.auth.getSession();
  const token = sessionRes.data?.session?.token ?? null;
  if (!token) {
    throw new Error('Sesi cloud tidak ditemukan. Silakan masuk ulang.');
  }

  const res = await fetch('/api/push-test', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ endpoint: endpoint ?? undefined }),
  });

  const data = (await res.json().catch(() => ({}))) as { error?: string; ok?: boolean };
  if (!res.ok) {
    throw new Error(data.error || `Gagal mengirim notifikasi uji (HTTP ${res.status}).`);
  }
}
