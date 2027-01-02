export interface YouTubeMetadata {
  videoId: string;
  title: string;
  author: string;
  thumbnailUrl: string;
}

export interface YouTubePlaylistMetadata {
  playlistId: string;
  title: string;
  author: string;
}

export interface ParsedYouTubeInput {
  videoId: string | null;
  playlistId: string | null;
}

const VALID_VIDEO_ID_RE = /^[a-zA-Z0-9_-]{11}$/;
const VALID_PLAYLIST_ID_RE = /^[a-zA-Z0-9_-]{10,}$/;
const RAW_PLAYLIST_ID_RE = /^(PL|OLAK5uy_|UU|LL|FL|RD)[a-zA-Z0-9_-]{8,}$/;

export function parseYouTubeInput(input: string): ParsedYouTubeInput {
  const trimmed = input.trim();
  if (!trimmed) return { videoId: null, playlistId: null };

  // Allow raw 11-char video ID or raw playlist ID
  if (VALID_VIDEO_ID_RE.test(trimmed)) {
    return { videoId: trimmed, playlistId: null };
  }
  if (RAW_PLAYLIST_ID_RE.test(trimmed)) {
    return { videoId: null, playlistId: trimmed };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed.startsWith('http') ? trimmed : `https://${trimmed}`);
  } catch {
    return { videoId: null, playlistId: null };
  }

  const host = parsed.hostname.replace(/^www\./, '').toLowerCase();
  const allowedHosts = new Set([
    'youtube.com',
    'm.youtube.com',
    'music.youtube.com',
    'youtu.be',
    'youtube-nocookie.com',
  ]);
  if (!allowedHosts.has(host)) return { videoId: null, playlistId: null };

  const listParam = parsed.searchParams.get('list')?.trim() ?? '';
  const playlistId = VALID_PLAYLIST_ID_RE.test(listParam) ? listParam : null;

  if (host === 'youtu.be') {
    const seg = parsed.pathname.split('/').filter(Boolean)[0];
    const videoId = seg && VALID_VIDEO_ID_RE.test(seg) ? seg : null;
    return { videoId, playlistId };
  }

  const vParam = parsed.searchParams.get('v')?.trim() ?? '';
  if (VALID_VIDEO_ID_RE.test(vParam)) {
    return { videoId: vParam, playlistId };
  }

  const pathMatch = parsed.pathname.match(/^\/(embed|shorts|live|v)\/([a-zA-Z0-9_-]{11})/);
  if (pathMatch) {
    return { videoId: pathMatch[2], playlistId };
  }

  return { videoId: null, playlistId };
}

export function extractYouTubeVideoId(input: string): string | null {
  return parseYouTubeInput(input).videoId;
}

export function extractYouTubePlaylistId(input: string): string | null {
  return parseYouTubeInput(input).playlistId;
}

export async function fetchYouTubeMetadata(videoId: string): Promise<YouTubeMetadata> {
  const fallback: YouTubeMetadata = {
    videoId,
    title: `YouTube (${videoId})`,
    author: '',
    thumbnailUrl: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
  };

  try {
    const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(
      `https://www.youtube.com/watch?v=${videoId}`
    )}&format=json`;
    const res = await fetch(oembedUrl);
    if (!res.ok) return fallback;
    const data = (await res.json()) as {
      title?: string;
      author_name?: string;
      thumbnail_url?: string;
    };
    return {
      videoId,
      title: data.title?.trim() || fallback.title,
      author: data.author_name?.trim() || '',
      thumbnailUrl: data.thumbnail_url || fallback.thumbnailUrl,
    };
  } catch {
    return fallback;
  }
}

export async function fetchYouTubePlaylistMetadata(
  playlistId: string
): Promise<YouTubePlaylistMetadata> {
  const fallback: YouTubePlaylistMetadata = {
    playlistId,
    title: `Playlist (${playlistId.slice(0, 10)})`,
    author: '',
  };

  try {
    const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(
      `https://www.youtube.com/playlist?list=${playlistId}`
    )}&format=json`;
    const res = await fetch(oembedUrl);
    if (!res.ok) return fallback;
    const data = (await res.json()) as {
      title?: string;
      author_name?: string;
    };
    return {
      playlistId,
      title: data.title?.trim() || fallback.title,
      author: data.author_name?.trim() || '',
    };
  } catch {
    return fallback;
  }
}

export async function fetchYouTubePlaylistVideoIds(
  playlistId: string,
  timeoutMs = 10000
): Promise<string[]> {
  const YT = await loadYouTubeIframeAPI();

  return new Promise((resolve, reject) => {
    const host = document.createElement('div');
    host.style.position = 'fixed';
    host.style.left = '-9999px';
    host.style.top = '-9999px';
    host.style.width = '200px';
    host.style.height = '200px';
    host.style.opacity = '0.01';
    host.style.pointerEvents = 'none';
    document.body.appendChild(host);

    const target = document.createElement('div');
    host.appendChild(target);

    let settled = false;
    let instance: YTPlayerInstance | null = null;
    let pollId: number | null = null;
    let timeoutId: number | null = null;

    const cleanup = () => {
      if (pollId !== null) window.clearInterval(pollId);
      if (timeoutId !== null) window.clearTimeout(timeoutId);
      try {
        instance?.destroy();
      } catch {
        // ignore cleanup errors
      }
      host.remove();
    };

    const tryResolveFromPlayer = (p?: YTPlayerInstance | null) => {
      if (settled || !p) return;
      const list = p.getPlaylist?.();
      if (!Array.isArray(list) || list.length === 0) return;
      const uniqueIds = Array.from(
        new Set(list.filter((id): id is string => typeof id === 'string' && VALID_VIDEO_ID_RE.test(id)))
      );
      if (uniqueIds.length === 0) return;
      settled = true;
      cleanup();
      resolve(uniqueIds);
    };

    timeoutId = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(
        new Error(
          'Daftar lagu playlist gagal dimuat. Pastikan playlist bersifat publik atau tidak terdaftar (Unlisted), bukan privat.'
        )
      );
    }, timeoutMs);

    instance = new YT.Player(target, {
      width: 200,
      height: 200,
      playerVars: {
        listType: 'playlist',
        list: playlistId,
        autoplay: 0,
        controls: 0,
      },
      events: {
        onReady: (e) => {
          tryResolveFromPlayer(e.target);
          if (!settled) {
            e.target.cuePlaylist?.({ listType: 'playlist', list: playlistId });
            pollId = window.setInterval(() => tryResolveFromPlayer(e.target), 200);
          }
        },
        onStateChange: (e) => {
          tryResolveFromPlayer(e.target);
        },
        onError: () => {
          if (settled) return;
          settled = true;
          cleanup();
          reject(
            new Error(
              'Playlist YouTube tidak dapat dibuka. Pastikan link playlist valid dan bukan playlist privat.'
            )
          );
        },
      },
    });
  });
}

export interface YTPlayerInstance {
  playVideo(): void;
  pauseVideo(): void;
  seekTo(seconds: number, allowSeekAhead?: boolean): void;
  getCurrentTime(): number;
  getDuration(): number;
  getPlayerState(): number;
  setPlaybackRate(rate: number): void;
  setVolume(volume: number): void;
  getVolume(): number;
  mute(): void;
  unMute(): void;
  isMuted?(): boolean;
  loadVideoById(videoId: string, startSeconds?: number): void;
  cueVideoById(videoId: string, startSeconds?: number): void;
  cuePlaylist?(
    playlist:
      | string
      | string[]
      | {
          listType: 'playlist' | 'user_uploads' | 'search';
          list: string;
          index?: number;
          startSeconds?: number;
        }
  ): void;
  getPlaylist?(): string[] | null;
  destroy(): void;
}

declare global {
  interface Window {
    YT?: {
      Player: new (
        element: HTMLElement | string,
        options: {
          width?: number | string;
          height?: number | string;
          videoId?: string;
          playerVars?: Record<string, number | string>;
          events?: {
            onReady?: (event: { target: YTPlayerInstance }) => void;
            onStateChange?: (event: { data: number; target: YTPlayerInstance }) => void;
            onError?: (event: { data: number }) => void;
          };
        }
      ) => YTPlayerInstance;
      PlayerState: {
        UNSTARTED: number;
        ENDED: number;
        PLAYING: number;
        PAUSED: number;
        BUFFERING: number;
        CUED: number;
      };
    };
    onYouTubeIframeAPIReady?: () => void;
  }
}

let ytApiPromise: Promise<NonNullable<Window['YT']>> | null = null;

export function loadYouTubeIframeAPI(): Promise<NonNullable<Window['YT']>> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('YouTube API requires browser environment'));
  }
  if (window.YT && typeof window.YT.Player === 'function') {
    return Promise.resolve(window.YT);
  }
  if (ytApiPromise) return ytApiPromise;

  ytApiPromise = new Promise((resolve, reject) => {
    const existingScript = document.querySelector(
      'script[src="https://www.youtube.com/iframe_api"]'
    );
    const prevCallback = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      prevCallback?.();
      if (window.YT) resolve(window.YT);
      else {
        ytApiPromise = null;
        reject(new Error('YouTube IFrame API failed to initialize'));
      }
    };

    if (!existingScript) {
      const tag = document.createElement('script');
      tag.src = 'https://www.youtube.com/iframe_api';
      tag.async = true;
      tag.onerror = () => {
        ytApiPromise = null;
        reject(new Error('Failed to load YouTube IFrame API script'));
      };
      document.head.appendChild(tag);
    }
  });

  return ytApiPromise;
}

export function mapYouTubeErrorCode(code: number): string {
  switch (code) {
    case 2:
      return 'ID video YouTube tidak valid.';
    case 5:
      return 'Pemutar HTML5 mengalami kendala di browser ini.';
    case 100:
      return 'Video tidak ditemukan atau bersifat privat.';
    case 101:
    case 150:
      return 'Pemilik video memblokir pemutaran embed di aplikasi luar. Silakan tempel link video lirik alternatif dari YouTube.';
    default:
      return `Gagal memutar video YouTube (kode ${code}).`;
  }
}
