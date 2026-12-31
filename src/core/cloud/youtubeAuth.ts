const YOUTUBE_SCOPE = 'https://www.googleapis.com/auth/youtube.readonly';
const YOUTUBE_API_BASE = 'https://www.googleapis.com/youtube/v3';
const GIS_SCRIPT_SRC = 'https://accounts.google.com/gsi/client';
const CLIENT_ID_STORAGE_KEY = 'cadence_google_yt_client_id';
const SESSION_STORAGE_KEY = 'cadence_yt_oauth_session_v1';

export interface YouTubeChannelProfile {
  id: string;
  title: string;
  avatarUrl?: string;
}

export interface YouTubeOAuthSession {
  accessToken: string;
  expiresAt: number;
  channel: YouTubeChannelProfile | null;
}

export interface YouTubeUserPlaylist {
  id: string;
  title: string;
  itemCount: number;
  thumbnailUrl?: string;
}

export interface YouTubeTrackCandidate {
  videoId: string;
  title: string;
  artist: string;
  thumbnailUrl?: string;
}

interface GoogleTokenClient {
  requestAccessToken: (opts?: { prompt?: string }) => void;
}

interface GoogleGsiGlobal {
  accounts?: {
    oauth2?: {
      initTokenClient: (config: {
        client_id: string;
        scope: string;
        callback: (resp: {
          access_token?: string;
          expires_in?: number;
          error?: string;
          error_description?: string;
        }) => void;
        error_callback?: (err: { type?: string; message?: string }) => void;
      }) => GoogleTokenClient;
    };
  };
}

declare global {
  interface Window {
    google?: GoogleGsiGlobal;
  }
}

export function getSavedGoogleClientId(): string {
  const fromEnv = import.meta.env.VITE_GOOGLE_CLIENT_ID?.trim() ?? '';
  if (fromEnv) return fromEnv;
  if (typeof window === 'undefined' || !window.localStorage) return '';
  return window.localStorage.getItem(CLIENT_ID_STORAGE_KEY)?.trim() ?? '';
}

export function saveGoogleClientId(clientId: string): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  const trimmed = clientId.trim();
  if (!trimmed) {
    window.localStorage.removeItem(CLIENT_ID_STORAGE_KEY);
  } else {
    window.localStorage.setItem(CLIENT_ID_STORAGE_KEY, trimmed);
  }
}

export function readYouTubeOAuthSession(): YouTubeOAuthSession | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    const raw = window.localStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as YouTubeOAuthSession;
    if (!parsed?.accessToken || !parsed.expiresAt || parsed.expiresAt <= Date.now() + 30_000) {
      window.localStorage.removeItem(SESSION_STORAGE_KEY);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function saveYouTubeOAuthSession(session: YouTubeOAuthSession | null): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  if (!session) {
    window.localStorage.removeItem(SESSION_STORAGE_KEY);
  } else {
    window.localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(session));
  }
}

let gisLoadPromise: Promise<void> | null = null;

function ensureGoogleIdentityScript(): Promise<void> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Browser tidak tersedia.'));
  }
  if (window.google?.accounts?.oauth2) {
    return Promise.resolve();
  }
  if (gisLoadPromise) return gisLoadPromise;

  gisLoadPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(`script[src="${GIS_SCRIPT_SRC}"]`);
    if (existing) {
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', () => reject(new Error('Gagal memuat Google Identity SDK.')), {
        once: true,
      });
      return;
    }
    const script = document.createElement('script');
    script.src = GIS_SCRIPT_SRC;
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => {
      gisLoadPromise = null;
      reject(new Error('Gagal memuat Google Identity SDK.'));
    };
    document.head.appendChild(script);
  });

  return gisLoadPromise;
}

export async function connectYouTubeWithOAuth(clientId: string): Promise<YouTubeOAuthSession> {
  const cleanId = clientId.trim();
  if (!cleanId) {
    throw new Error('Google OAuth Client ID belum diisi.');
  }
  await ensureGoogleIdentityScript();

  const oauth2 = window.google?.accounts?.oauth2;
  if (!oauth2) {
    throw new Error('Google OAuth SDK tidak siap di browser ini.');
  }

  const tokenResult = await new Promise<{ accessToken: string; expiresIn: number }>(
    (resolve, reject) => {
      const client = oauth2.initTokenClient({
        client_id: cleanId,
        scope: YOUTUBE_SCOPE,
        callback: (resp) => {
          if (resp.error || !resp.access_token) {
            reject(
              new Error(resp.error_description || resp.error || 'Login YouTube dibatalkan.')
            );
            return;
          }
          resolve({
            accessToken: resp.access_token,
            expiresIn: Number(resp.expires_in ?? 3500),
          });
        },
        error_callback: (err) => {
          reject(new Error(err?.message || 'Popup login YouTube ditutup atau diblokir.'));
        },
      });
      client.requestAccessToken({ prompt: 'consent' });
    }
  );

  const channel = await fetchMyYouTubeChannel(tokenResult.accessToken).catch(() => null);
  const session: YouTubeOAuthSession = {
    accessToken: tokenResult.accessToken,
    expiresAt: Date.now() + Math.max(60, tokenResult.expiresIn - 60) * 1000,
    channel,
  };
  saveYouTubeOAuthSession(session);
  return session;
}

export function parseYouTubePlaylistsResponse(raw: unknown): YouTubeUserPlaylist[] {
  const items =
    raw && typeof raw === 'object' && 'items' in raw && Array.isArray((raw as { items: unknown[] }).items)
      ? (raw as { items: Array<Record<string, unknown>> }).items
      : [];

  const result: YouTubeUserPlaylist[] = [
    {
      id: 'LL',
      title: 'Lagu & Video Disukai (Liked)',
      itemCount: 0,
    },
  ];

  for (const item of items) {
    const id = typeof item.id === 'string' ? item.id : '';
    const snippet =
      item.snippet && typeof item.snippet === 'object'
        ? (item.snippet as Record<string, unknown>)
        : {};
    const details =
      item.contentDetails && typeof item.contentDetails === 'object'
        ? (item.contentDetails as Record<string, unknown>)
        : {};
    const thumbs =
      snippet.thumbnails && typeof snippet.thumbnails === 'object'
        ? (snippet.thumbnails as Record<string, { url?: string }>)
        : {};
    const title = typeof snippet.title === 'string' ? snippet.title.trim() : '';
    if (!id || !title) continue;
    result.push({
      id,
      title,
      itemCount: Number(details.itemCount ?? 0) || 0,
      thumbnailUrl: thumbs.medium?.url || thumbs.high?.url || thumbs.default?.url,
    });
  }

  return result;
}

export function parseYouTubePlaylistItemsResponse(raw: unknown): YouTubeTrackCandidate[] {
  const items =
    raw && typeof raw === 'object' && 'items' in raw && Array.isArray((raw as { items: unknown[] }).items)
      ? (raw as { items: Array<Record<string, unknown>> }).items
      : [];

  const seen = new Set<string>();
  const tracks: YouTubeTrackCandidate[] = [];

  for (const item of items) {
    const snippet =
      item.snippet && typeof item.snippet === 'object'
        ? (item.snippet as Record<string, unknown>)
        : {};
    const resId =
      snippet.resourceId && typeof snippet.resourceId === 'object'
        ? (snippet.resourceId as Record<string, unknown>)
        : {};
    const videoId = typeof resId.videoId === 'string' ? resId.videoId.trim() : '';
    const title = typeof snippet.title === 'string' ? snippet.title.trim() : '';
    if (!videoId || !title) continue;
    if (/^\[?(?:deleted|private)\s+video\]?$/i.test(title)) continue;
    if (seen.has(videoId)) continue;
    seen.add(videoId);

    const rawChannel =
      typeof snippet.videoOwnerChannelTitle === 'string'
        ? snippet.videoOwnerChannelTitle
        : typeof snippet.channelTitle === 'string'
          ? snippet.channelTitle
          : '';
    const artist = rawChannel.replace(/\s*-\s*Topic$/i, '').trim() || 'YouTube';
    const thumbs =
      snippet.thumbnails && typeof snippet.thumbnails === 'object'
        ? (snippet.thumbnails as Record<string, { url?: string }>)
        : {};

    tracks.push({
      videoId,
      title,
      artist,
      thumbnailUrl:
        thumbs.high?.url ||
        thumbs.medium?.url ||
        thumbs.default?.url ||
        `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
    });
  }

  return tracks;
}

export async function fetchMyYouTubeChannel(
  accessToken: string
): Promise<YouTubeChannelProfile | null> {
  const res = await fetch(`${YOUTUBE_API_BASE}/channels?part=snippet&mine=true`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) return null;
  const data = (await res.json()) as {
    items?: Array<{
      id?: string;
      snippet?: {
        title?: string;
        thumbnails?: { default?: { url?: string }; medium?: { url?: string } };
      };
    }>;
  };
  const ch = data.items?.[0];
  if (!ch?.id) return null;
  return {
    id: ch.id,
    title: ch.snippet?.title?.trim() || 'Akun YouTube',
    avatarUrl: ch.snippet?.thumbnails?.medium?.url || ch.snippet?.thumbnails?.default?.url,
  };
}

export async function fetchMyYouTubePlaylists(
  accessToken: string
): Promise<YouTubeUserPlaylist[]> {
  const res = await fetch(
    `${YOUTUBE_API_BASE}/playlists?part=snippet,contentDetails&mine=true&maxResults=50`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );
  if (!res.ok) {
    throw new Error(`Gagal memuat playlist YouTube (${res.status}).`);
  }
  const data = await res.json();
  return parseYouTubePlaylistsResponse(data);
}

export async function fetchYouTubePlaylistTracks(
  accessToken: string,
  playlistId: string,
  maxItems = 50
): Promise<YouTubeTrackCandidate[]> {
  const res = await fetch(
    `${YOUTUBE_API_BASE}/playlistItems?part=snippet&playlistId=${encodeURIComponent(
      playlistId
    )}&maxResults=${Math.min(50, maxItems)}`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );
  if (!res.ok) {
    throw new Error(`Gagal mengambil isi playlist YouTube (${res.status}).`);
  }
  const data = await res.json();
  return parseYouTubePlaylistItemsResponse(data);
}
