import type { LrcLibTrack } from '../lyrics/lrclib';

interface TauriInternals {
  invoke: <T = unknown>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
}

interface CadenceAndroidBridge {
  openExternalUrl: (url: string) => boolean;
  setMediaPlaybackState?: (playing: boolean, title: string, artist: string) => void;
}

declare global {
  interface Window {
    __TAURI_INTERNALS__?: TauriInternals;
    CadenceAndroid?: CadenceAndroidBridge;
    __cadenceMediaControl?: (command: 'toggle' | 'play' | 'pause' | 'next' | 'prev') => void;
  }
}

export interface NativePlatformInfo {
  platform: string;
  isMobile: boolean;
  appVersion: string;
}

export type NativeYouTubeLoginResult = 'desktop_window' | 'android_external' | 'failed';

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && typeof window.__TAURI_INTERNALS__?.invoke === 'function';
}

export function isAndroidNative(): boolean {
  if (typeof window === 'undefined') return false;
  if (typeof window.CadenceAndroid?.openExternalUrl === 'function') return true;
  return isTauriRuntime() && /android/i.test(window.navigator?.userAgent ?? '');
}

export function setAndroidMediaPlaybackState(
  playing: boolean,
  title: string,
  artist: string
): void {
  if (typeof window === 'undefined') return;
  try {
    window.CadenceAndroid?.setMediaPlaybackState?.(playing, title, artist);
  } catch {
    // ignore outside Android Tauri runtime
  }
}

export function openExternalUrlNative(url: string): boolean {
  if (typeof window === 'undefined') return false;
  const trimmed = url.trim();
  if (!/^https?:\/\//i.test(trimmed)) return false;

  if (typeof window.CadenceAndroid?.openExternalUrl === 'function') {
    try {
      if (window.CadenceAndroid.openExternalUrl(trimmed)) {
        return true;
      }
    } catch {
      // fall through to window.open
    }
  }

  try {
    const opened = window.open(trimmed, '_blank', 'noopener,noreferrer');
    if (opened) return true;
  } catch {
    // ignore
  }
  return false;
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

export async function openNativeYouTubeLogin(): Promise<NativeYouTubeLoginResult> {
  if (!isTauriRuntime()) return 'failed';

  if (isAndroidNative()) {
    return openExternalUrlNative('https://music.youtube.com') ? 'android_external' : 'failed';
  }

  try {
    await invokeTauri('open_youtube_login');
    return 'desktop_window';
  } catch {
    if (openExternalUrlNative('https://music.youtube.com')) {
      return 'android_external';
    }
    return 'failed';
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
