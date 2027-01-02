import { createClient } from '@neon/neon-js';
import { isAuthError } from '@neon/neon-js/auth';
import { isAndroidNative, openAuthTabNative } from '../platform/tauriBridge';

const APK_AUTH_CALLBACK_URL = 'https://cadence-two-blond.vercel.app/api/apk-auth';

const authUrl = import.meta.env.VITE_NEON_AUTH_URL?.trim() ?? '';
const dataApiUrl = import.meta.env.VITE_NEON_DATA_API_URL?.trim() ?? '';

export const isNeonConfigured = Boolean(authUrl && dataApiUrl);

export const neon = isNeonConfigured
  ? createClient({
      auth: { url: authUrl },
      dataApi: { url: dataApiUrl },
    })
  : null;

export interface CloudUser {
  id: string;
  email: string;
  name: string;
  image?: string | null;
}

export interface CloudSessionState {
  user: CloudUser;
}

function getErrorCode(err: unknown): string | undefined {
  if (isAuthError(err)) return err.code;
  if (err && typeof err === 'object' && 'code' in err && typeof err.code === 'string') {
    return err.code;
  }
  return undefined;
}

export function mapAuthErrorMessage(err: unknown): string {
  const code = getErrorCode(err)?.toLowerCase();
  const msg = err instanceof Error ? err.message : String(err ?? '');
  const lower = msg.toLowerCase();

  if (code === 'invalid_credentials' || lower.includes('invalid email or password')) {
    return 'Email atau password salah. Silakan periksa kembali.';
  }
  if (
    code === 'user_already_exists' ||
    lower.includes('already exists') ||
    lower.includes('already registered')
  ) {
    return 'Email ini sudah terdaftar. Silakan gunakan tab Masuk.';
  }
  if (lower.includes('password') && (lower.includes('short') || lower.includes('8') || lower.includes('length'))) {
    return 'Password minimal 8 karakter.';
  }
  if (lower.includes('invalid email')) {
    return 'Format email tidak valid.';
  }
  if (lower.includes('failed to fetch') || lower.includes('network')) {
    return 'Tidak dapat terhubung ke server auth. Periksa koneksi internetmu.';
  }
  return msg || 'Terjadi kesalahan saat autentikasi.';
}

function normalizeUser(raw: {
  id: string;
  email: string;
  name?: string | null;
  image?: string | null;
}): CloudUser {
  return {
    id: raw.id,
    email: raw.email,
    name: raw.name?.trim() || raw.email.split('@')[0] || 'Pengguna Cadence',
    image: raw.image ?? null,
  };
}

export async function getCloudSession(): Promise<CloudSessionState | null> {
  if (!neon) return null;
  try {
    const result = await neon.auth.getSession();
    const user = result.data?.user;
    if (!result.data?.session || !user?.id || !user.email) {
      return null;
    }
    return { user: normalizeUser(user) };
  } catch {
    return null;
  }
}

export async function signUpWithEmail(params: {
  name: string;
  email: string;
  password: string;
}): Promise<CloudSessionState> {
  if (!neon) {
    throw new Error('Konfigurasi Neon Auth belum tersedia (.env).');
  }
  const res = await neon.auth.signUp.email({
    name: params.name.trim() || params.email.split('@')[0] || 'Pengguna Cadence',
    email: params.email.trim().toLowerCase(),
    password: params.password,
  });

  if (res.data?.user) {
    return { user: normalizeUser(res.data.user) };
  }

  const session = await getCloudSession();
  if (!session) {
    throw new Error('Pendaftaran berhasil, namun sesi belum aktif. Silakan coba masuk.');
  }
  return session;
}

export async function signInWithEmail(params: {
  email: string;
  password: string;
}): Promise<CloudSessionState> {
  if (!neon) {
    throw new Error('Konfigurasi Neon Auth belum tersedia (.env).');
  }
  const res = await neon.auth.signIn.email({
    email: params.email.trim().toLowerCase(),
    password: params.password,
  });

  if (res.data?.user) {
    return { user: normalizeUser(res.data.user) };
  }

  const session = await getCloudSession();
  if (!session) {
    throw new Error('Gagal membuat sesi masuk. Silakan coba lagi.');
  }
  return session;
}

export async function signInWithGoogle(callbackURL?: string): Promise<'redirected' | 'custom_tab'> {
  if (!neon) {
    throw new Error('Konfigurasi Neon Auth belum tersedia (.env).');
  }
  const onAndroidApk = isAndroidNative();
  const targetCallback = onAndroidApk
    ? APK_AUTH_CALLBACK_URL
    : callbackURL ||
      (typeof window !== 'undefined' ? window.location.origin : 'https://cadence-two-blond.vercel.app');

  const res = await neon.auth.signIn.social({
    provider: 'google',
    callbackURL: targetCallback,
    ...(onAndroidApk ? { disableRedirect: true } : {}),
  });
  if (res && typeof res === 'object' && 'error' in res && res.error) {
    throw res.error;
  }
  const maybeUrl =
    res && typeof res === 'object' && 'data' in res && res.data && typeof res.data === 'object' && 'url' in res.data
      ? (res.data as { url?: string }).url
      : undefined;

  if (onAndroidApk) {
    if (!maybeUrl) {
      throw new Error('Gagal mendapatkan URL login Google dari server.');
    }
    const opened = openAuthTabNative(maybeUrl);
    if (!opened) {
      throw new Error('Gagal membuka lembar login Google di perangkat ini.');
    }
    return 'custom_tab';
  }

  if (maybeUrl && typeof window !== 'undefined') {
    window.location.assign(maybeUrl);
  }
  return 'redirected';
}

export async function redeemNeonSessionVerifier(verifier: string): Promise<CloudSessionState | null> {
  if (!neon || !verifier.trim() || typeof window === 'undefined') return null;
  const pageUrl = new URL(window.location.href);
  pageUrl.searchParams.set('neon_auth_session_verifier', verifier.trim());
  window.history.replaceState(window.history.state, '', pageUrl.href);
  try {
    return await getCloudSession();
  } finally {
    const cleanUrl = new URL(window.location.href);
    if (cleanUrl.searchParams.has('neon_auth_session_verifier')) {
      cleanUrl.searchParams.delete('neon_auth_session_verifier');
      window.history.replaceState(window.history.state, '', cleanUrl.href);
    }
  }
}

export async function signOutCloud(): Promise<void> {
  if (!neon) return;
  try {
    await neon.auth.signOut();
  } catch {
    // Still let client clear local active cloud session state
  }
}
