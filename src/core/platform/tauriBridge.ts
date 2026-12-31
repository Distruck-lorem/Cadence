import type { LrcLibTrack } from '../lyrics/lrclib';

interface TauriInternals {
  invoke: <T = unknown>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
}

declare global {
  interface Window {
    __TAURI_INTERNALS__?: TauriInternals;
  }
}

export interface NativePlatformInfo {
  platform: string;
  isMobile: boolean;
  appVersion: string;
}

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && typeof window.__TAURI_INTERNALS__?.invoke === 'function';
}

export async function invokeTauri<T = unknown>(
  cmd: string,
  args?: Record<string, unknown>
): Promise<T> {
  if (!isTauriRuntime()) {
    throw new Error('Tauri runtime is not available');
  }
  return window.__TAURI_INTERNALS__!.invoke<T>(cmd, args);
}

export async function getNativePlatformInfo(): Promise<NativePlatformInfo | null> {
  if (!isTauriRuntime()) return null;
  try {
    return await invokeTauri<NativePlatformInfo>('get_platform_info');
  } catch {
    return null;
  }
}

export async function fetchLyricsViaTauri(params: {
  title: string;
  artist?: string;
  duration?: number;
  videoId?: string;
}): Promise<LrcLibTrack[] | null> {
  if (!isTauriRuntime()) return null;
  try {
    const res = await invokeTauri<{ candidates?: LrcLibTrack[] }>('fetch_lyrics_native', {
      title: params.title,
      artist: params.artist ?? '',
      duration: params.duration ?? null,
      videoId: params.videoId ?? null,
    });
    return Array.isArray(res?.candidates) ? res.candidates : null;
  } catch {
    return null;
  }
}

export async function openNativeYouTubeLogin(): Promise<boolean> {
  if (!isTauriRuntime()) return false;
  try {
    await invokeTauri('open_youtube_login');
    return true;
  } catch {
    return false;
  }
}

export async function minimizeNativeWindow(): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    await invokeTauri('window_minimize');
  } catch {
    // ignore on mobile
  }
}

export async function toggleMaximizeNativeWindow(): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    await invokeTauri('window_toggle_maximize');
  } catch {
    // ignore on mobile
  }
}

export async function closeNativeWindow(): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    await invokeTauri('window_close');
  } catch {
    // ignore on mobile
  }
}
