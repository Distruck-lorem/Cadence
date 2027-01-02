import { openAuthTabNative } from '../platform/tauriBridge';

const YOUTUBE_SCOPE = 'https://www.googleapis.com/auth/youtube.readonly';
const YOUTUBE_API_BASE = 'https://www.googleapis.com/youtube/v3';
const GOOGLE_OAUTH_AUTH_ENDPOINT = 'https://accounts.google.com/o/oauth2/v2/auth';
const GIS_SCRIPT_SRC = 'https://accounts.google.com/gsi/client';
const CLIENT_ID_STORAGE_KEY = 'cadence_google_yt_client_id';
const SESSION_STORAGE_KEY = 'cadence_yt_oauth_session_v1';
const LAST_SYNC_STORAGE_KEY = 'cadence_yt_last_sync_at';
const OAUTH_REDIRECT_STATE = 'cadence_yt_sync';
export const APK_OAUTH_REDIRECT_STATE = 'cadence_yt_sync_apk';
const PROD_OAUTH_REDIRECT_URI = 'https://cadence-two-blond.vercel.app/';
const AUTO_YT_SYNC_PENDING_KEY = 'cadence_auto_yt_sync_after_login';

export function markPendingAutoYouTubeSync(): void {
  if (typeof window === 'undefined' || !window.sessionStorage) return;
  try {
    window.sessionStorage.setItem(AUTO_YT_SYNC_PENDING_KEY, '1');
  } catch {
    // ignore storage errors
  }
}

export function consumePendingAutoYouTubeSync(): boolean {
  if (typeof window === 'undefined' || !window.sessionStorage) return false;
  try {
    const val = window.sessionStorage.getItem(AUTO_YT_SYNC_PENDING_KEY);
    if (val === '1') {
      window.sessionStorage.removeItem(AUTO_YT_SYNC_PENDING_KEY);
      return true;
    }
  } catch {
    // ignore
  }
  return false;
}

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

export interface YouTubeSyncedPlaylistBatch {
  id: string;
  title: string;
  isLikedMusic: boolean;
  tracks: YouTubeTrackCandidate[];
}

export interface YouTubeLibrarySyncProgress {
  stage: 'playlists' | 'tracks' | 'saving' | 'done';
  currentPlaylistTitle?: string;
  playlistIndex: number;
  playlistTotal: number;
  totalTracksFound: number;
}

export interface YouTubeFullLibraryResult {
  playlists: YouTubeSyncedPlaylistBatch[];
  totalUniqueTracks: number;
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

export function readLastYouTubeSyncAt(): number | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  const raw = window.localStorage.getItem(LAST_SYNC_STORAGE_KEY);
  const num = raw ? Number(raw) : NaN;
  return Number.isFinite(num) && num > 0 ? num : null;
}

export function saveLastYouTubeSyncAt(ts: number): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  window.localStorage.setItem(LAST_SYNC_STORAGE_KEY, String(ts));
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

export function buildYouTubeOAuthRedirectUrl(
  clientId: string,
  redirectUri: string,
  loginHint?: string,
  stateOverride?: string
): string {
  const params = new URLSearchParams({
    client_id: clientId.trim(),
    redirect_uri: redirectUri,
    response_type: 'token',
    scope: YOUTUBE_SCOPE,
    include_granted_scopes: 'true',
    state: stateOverride || OAUTH_REDIRECT_STATE,
  });
  const hint = loginHint?.trim();
  if (hint) {
    params.set('login_hint', hint);
  } else {
    params.set('prompt', 'select_account');
  }
  return `${GOOGLE_OAUTH_AUTH_ENDPOINT}?${params.toString()}`;
}

export function parseYouTubeOAuthHashFragment(
  hash: string
): { accessToken: string; expiresIn: number } | { error: string } | null {
  const clean = hash.replace(/^#/, '').trim();
  if (!clean) return null;
  const params = new URLSearchParams(clean);
  const state = params.get('state');
  if (state !== OAUTH_REDIRECT_STATE && state !== APK_OAUTH_REDIRECT_STATE) return null;

  const err = params.get('error');
  if (err) {
    return { error: params.get('error_description') || err };
  }
  const accessToken = params.get('access_token')?.trim() ?? '';
  if (!accessToken) return null;
  const expiresIn = Math.max(60, Number(params.get('expires_in') ?? 3500) || 3500);
  return { accessToken, expiresIn };
}

export function startYouTubeOAuthRedirect(clientId: string, loginHint?: string): void {
  if (typeof window === 'undefined') return;
  const redirectUri = `${window.location.origin}${window.location.pathname}`;
  window.location.assign(buildYouTubeOAuthRedirectUrl(clientId, redirectUri, loginHint));
}

export function startYouTubeOAuthInApk(clientId: string, loginHint?: string): boolean {
  const cleanId = clientId.trim();
  if (!cleanId) return false;
  const authUrl = buildYouTubeOAuthRedirectUrl(
    cleanId,
    PROD_OAUTH_REDIRECT_URI,
    loginHint,
    APK_OAUTH_REDIRECT_STATE
  );
  return openAuthTabNative(authUrl);
}

export async function consumeYouTubeOAuthFromDeepLink(
  callbackUrl: string
): Promise<{ session?: YouTubeOAuthSession; error?: string } | null> {
  const hashIdx = callbackUrl.indexOf('#');
  if (hashIdx === -1) return null;
  const parsed = parseYouTubeOAuthHashFragment(callbackUrl.slice(hashIdx));
  if (!parsed) return null;
  if ('error' in parsed) {
    return { error: parsed.error };
  }
  const channel = await fetchMyYouTubeChannel(parsed.accessToken).catch(() => null);
  const session: YouTubeOAuthSession = {
    accessToken: parsed.accessToken,
    expiresAt: Date.now() + Math.max(60, parsed.expiresIn - 60) * 1000,
    channel,
  };
  saveYouTubeOAuthSession(session);
  return { session };
}

export async function consumeYouTubeOAuthRedirectFromWindow(): Promise<{
  session?: YouTubeOAuthSession;
  error?: string;
} | null> {
  if (typeof window === 'undefined' || !window.location.hash) return null;
  const parsed = parseYouTubeOAuthHashFragment(window.location.hash);
  if (!parsed) return null;

  // Strip OAuth token hash from URL immediately for security and clean history
  const cleanUrl = `${window.location.pathname}${window.location.search}`;
  window.history.replaceState(window.history.state, '', cleanUrl);

  if ('error' in parsed) {
    return { error: parsed.error };
  }

  const channel = await fetchMyYouTubeChannel(parsed.accessToken).catch(() => null);
  const session: YouTubeOAuthSession = {
    accessToken: parsed.accessToken,
    expiresAt: Date.now() + Math.max(60, parsed.expiresIn - 60) * 1000,
    channel,
  };
  saveYouTubeOAuthSession(session);
  return { session };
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

export async function connectYouTubeWithOAuth(
  clientId: string,
  loginHint?: string
): Promise<YouTubeOAuthSession> {
  const cleanId = clientId.trim();
  if (!cleanId) {
    throw new Error('Google OAuth Client ID belum diisi.');
  }

  // On mobile web browsers, full-page OAuth redirect avoids popup blocking cleanly
  const isMobileBrowser =
    typeof navigator !== 'undefined' && /android|iphone|ipad|ipod/i.test(navigator.userAgent);
  if (isMobileBrowser) {
    startYouTubeOAuthRedirect(cleanId, loginHint);
    // Page is navigating away; return a never-resolving promise until redirect completes
    return new Promise<YouTubeOAuthSession>(() => {});
  }

  await ensureGoogleIdentityScript();

  const oauth2 = window.google?.accounts?.oauth2;
  if (!oauth2) {
    startYouTubeOAuthRedirect(cleanId, loginHint);
    return new Promise<YouTubeOAuthSession>(() => {});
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
          if (err?.type === 'popup_failed_to_open') {
            startYouTubeOAuthRedirect(cleanId, loginHint);
            return;
          }
          reject(new Error(err?.message || 'Popup login YouTube ditutup atau diblokir.'));
        },
      });
      client.requestAccessToken({ prompt: loginHint ? '' : 'select_account' });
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

export function mergeSyncedPlaylistSongIds(
  existingIds: string[],
  incomingIds: string[]
): string[] {
  const seen = new Set<string>();
  const merged: string[] = [];
  for (const id of incomingIds) {
    if (!id || seen.has(id)) continue;
    seen.add(id);
    merged.push(id);
  }
  for (const id of existingIds) {
    if (!id || seen.has(id)) continue;
    seen.add(id);
    merged.push(id);
  }
  return merged;
}

export function parseYouTubePlaylistsResponse(raw: unknown): YouTubeUserPlaylist[] {
  const items =
    raw && typeof raw === 'object' && 'items' in raw && Array.isArray((raw as { items: unknown[] }).items)
      ? (raw as { items: Array<Record<string, unknown>> }).items
      : [];

  const result: YouTubeUserPlaylist[] = [
    {
      id: 'LL',
      title: 'Liked Music (YouTube)',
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
  accessToken: string,
  maxPlaylists = 50
): Promise<YouTubeUserPlaylist[]> {
  const collected: YouTubeUserPlaylist[] = [
    {
      id: 'LL',
      title: 'Liked Music (YouTube)',
      itemCount: 0,
    },
  ];
  const seen = new Set<string>(['LL']);
  let pageToken = '';

  for (let page = 0; page < 3; page += 1) {
    const url =
      `${YOUTUBE_API_BASE}/playlists?part=snippet,contentDetails&mine=true&maxResults=50` +
      (pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : '');
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!res.ok) {
      if (res.status === 401) {
        saveYouTubeOAuthSession(null);
        throw new Error('Sesi YouTube sudah kedaluwarsa. Silakan hubungkan ulang.');
      }
      throw new Error(`Gagal memuat playlist YouTube (${res.status}).`);
    }
    const data = (await res.json()) as { nextPageToken?: string };
    const parsed = parseYouTubePlaylistsResponse(data);
    for (const pl of parsed) {
      if (seen.has(pl.id)) continue;
      seen.add(pl.id);
      collected.push(pl);
      if (collected.length >= maxPlaylists + 1) break;
    }
    if (!data.nextPageToken || collected.length >= maxPlaylists + 1) break;
    pageToken = data.nextPageToken;
  }

  return collected;
}

export async function fetchYouTubePlaylistTracks(
  accessToken: string,
  playlistId: string,
  maxItems = 150
): Promise<YouTubeTrackCandidate[]> {
  const allTracks: YouTubeTrackCandidate[] = [];
  const seen = new Set<string>();
  let pageToken = '';
  const maxPages = Math.max(1, Math.ceil(maxItems / 50));

  for (let page = 0; page < maxPages; page += 1) {
    const remaining = maxItems - allTracks.length;
    if (remaining <= 0) break;
    const perPage = Math.min(50, remaining);
    const url =
      `${YOUTUBE_API_BASE}/playlistItems?part=snippet&playlistId=${encodeURIComponent(
        playlistId
      )}&maxResults=${perPage}` +
      (pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : '');
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!res.ok) {
      if (res.status === 404 || res.status === 403) {
        // Skip inaccessible/empty private playlists cleanly
        break;
      }
      if (res.status === 401) {
        saveYouTubeOAuthSession(null);
        throw new Error('Sesi YouTube sudah kedaluwarsa. Silakan hubungkan ulang.');
      }
      throw new Error(`Gagal mengambil isi playlist YouTube (${res.status}).`);
    }
    const data = (await res.json()) as { nextPageToken?: string };
    const parsed = parseYouTubePlaylistItemsResponse(data);
    for (const tr of parsed) {
      if (seen.has(tr.videoId)) continue;
      seen.add(tr.videoId);
      allTracks.push(tr);
    }
    if (!data.nextPageToken || allTracks.length >= maxItems) break;
    pageToken = data.nextPageToken;
  }

  return allTracks;
}

/**
 * Automatically fetches the user's Liked Music (LL) and all personal YouTube/YT Music
 * playlists + tracks (paginated), reporting progress along the way.
 */
export async function fetchAllYouTubeLibrary(
  accessToken: string,
  onProgress?: (progress: YouTubeLibrarySyncProgress) => void,
  options?: { maxPlaylists?: number; maxLikedTracks?: number; maxTracksPerPlaylist?: number }
): Promise<YouTubeFullLibraryResult> {
  const maxPlaylists = options?.maxPlaylists ?? 25;
  const maxLikedTracks = options?.maxLikedTracks ?? 200;
  const maxTracksPerPlaylist = options?.maxTracksPerPlaylist ?? 150;

  onProgress?.({
    stage: 'playlists',
    currentPlaylistTitle: 'Memuat daftar playlist YouTube...',
    playlistIndex: 0,
    playlistTotal: 0,
    totalTracksFound: 0,
  });

  const allPlaylists = await fetchMyYouTubePlaylists(accessToken, maxPlaylists);
  const targetPlaylists = allPlaylists.slice(0, maxPlaylists + 1);
  const uniqueVideoIds = new Set<string>();
  const syncedBatches: YouTubeSyncedPlaylistBatch[] = [];

  for (let i = 0; i < targetPlaylists.length; i += 1) {
    const pl = targetPlaylists[i];
    const isLiked = pl.id === 'LL';
    onProgress?.({
      stage: 'tracks',
      currentPlaylistTitle: pl.title,
      playlistIndex: i + 1,
      playlistTotal: targetPlaylists.length,
      totalTracksFound: uniqueVideoIds.size,
    });

    const tracks = await fetchYouTubePlaylistTracks(
      accessToken,
      pl.id,
      isLiked ? maxLikedTracks : maxTracksPerPlaylist
    ).catch(() => [] as YouTubeTrackCandidate[]);

    if (tracks.length === 0) continue;
    for (const tr of tracks) {
      uniqueVideoIds.add(tr.videoId);
    }
    syncedBatches.push({
      id: pl.id,
      title: pl.title,
      isLikedMusic: isLiked,
      tracks,
    });
  }

  onProgress?.({
    stage: 'saving',
    currentPlaylistTitle: 'Menyimpan ke pustaka Cadence...',
    playlistIndex: targetPlaylists.length,
    playlistTotal: targetPlaylists.length,
    totalTracksFound: uniqueVideoIds.size,
  });

  return {
    playlists: syncedBatches,
    totalUniqueTracks: uniqueVideoIds.size,
  };
}
