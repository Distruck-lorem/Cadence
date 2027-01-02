import {
  isSpeedEditTitle,
  retimeLrcTimestamps,
  stripSpeedEditSuffix,
} from './lyricsFormats';

export type LyricsSource =
  | 'lrclib'
  | 'lrclib-itunes'
  | 'lrclib-retimed'
  | 'lyrics.ovh'
  | 'lyricsplus'
  | 'unison'
  | 'simpmusic'
  | 'netease-word'
  | 'netease'
  | 'qqmusic'
  | 'ytm'
  | 'kugou';

export interface LrcLibTrack {
  id: number;
  trackName: string;
  artistName: string;
  albumName?: string;
  duration?: number;
  syncedLyrics?: string | null;
  plainLyrics?: string | null;
  source?: LyricsSource;
  wordSynced?: boolean;
  exactVideoMatch?: boolean;
}

export interface CanonicalTrackHint {
  trackName: string;
  artistName: string;
  albumName?: string;
  duration?: number;
}

import { fetchLyricsViaTauri, isTauriRuntime } from '../platform/tauriBridge';

const LRCLIB_BASE = 'https://lrclib.net/api';
const PROD_LYRICS_API_ORIGIN = 'https://cadence-two-blond.vercel.app';
const ITUNES_SEARCH_BASE = 'https://itunes.apple.com/search';
const LYRICS_OVH_BASE = 'https://api.lyrics.ovh/v1';

const NOISE_BRACKET_RE =
  /(official|mv|m\/v|music\s*video|lyric\s*video|lyric|lyrics|audio\s*only|audio|hd|4k|1080p|live|ver\.?|version|cover|cc|sub|topic|pv|visualizer|prod\.?|romaji|color\s*coded|full\s*ver|short\s*ver|anime\s*ver|tv\s*size|動態歌詞|歌词|歌詞付き|歌詞|中日歌詞|日文歌詞|中字|完整版|高清|無損|纯享|歌ってみた|弾き語り|官方|音樂錄影帶|高畫質)/i;

const RECORD_LABEL_CHANNEL_RE =
  /^(?:(?:youtube|various\s+artists?|release|official(?:\s+(?:channel|music|video|mv|audio|youtube))?|topic)$|(?:jvr\s*music|杰威爾音樂|杰威尔音乐|滚石唱片|滾石唱片|rock\s*records|華研國際|华研国际|him\s*international|相信音樂|相信音乐|binmusic|華納音樂|华纳音乐|warner\s*music|福茂唱片|linfair|索尼音樂|索尼音乐|sony\s*music|環球音樂|环球音乐|universal\s*music|海蝶音樂|海蝶音乐|種子音樂|种子音乐|smtown|jyp\s*entertainment|hybe\s*labels|yg\s*entertainment|avex\s*(?:taiwan|trax|pictures)).*$)/i;

const FEAT_SUFFIX_RE = /\s*(?:\(|\[)?\b(?:feat\.?|ft\.?|featuring|with)\b[^)\]]*(?:\)|\])?/gi;

export function cleanYouTubeTitleForLyrics(rawTitle: string, rawAuthor: string): {
  title: string;
  artist: string;
  query: string;
} {
  let artist = rawAuthor
    .replace(/\s*-\s*Topic$/i, '')
    .replace(/\s*(Official\s*YouTube\s*Channel|Official\s*Channel|Official|VEVO|Channel|Music|Records|チャンネル)$/i, '')
    .trim();
  if (RECORD_LABEL_CHANNEL_RE.test(artist) || RECORD_LABEL_CHANNEL_RE.test(rawAuthor.trim())) {
    artist = '';
  }

  // Prefer quoted title inside 《...》, 「...」, 『...』, or 【...】 when non-noise
  const cjkQuoteMatch = rawTitle.match(/《([^》]+)》|「([^」]+)」|『([^』]+)』|【([^】]+)】/);
  const quotedTitle = (
    cjkQuoteMatch?.[1] ??
    cjkQuoteMatch?.[2] ??
    cjkQuoteMatch?.[3] ??
    cjkQuoteMatch?.[4] ??
    ''
  ).trim();
  const isQuotedRealTitle = Boolean(quotedTitle && !NOISE_BRACKET_RE.test(quotedTitle));

  // If Japanese pattern like "Official髭男dism「Pretender」MV", capture prefix before 「 as artist hint
  if (isQuotedRealTitle && cjkQuoteMatch && !artist) {
    const beforeQuote = rawTitle.slice(0, cjkQuoteMatch.index ?? 0).trim();
    if (beforeQuote && !NOISE_BRACKET_RE.test(beforeQuote)) {
      artist = beforeQuote.replace(/[-–—|｜/]+$/, '').trim();
    }
  }

  let cleaned = rawTitle
    .replace(/[♪♫★☆]/g, ' ')
    // Strip bracketed tags ONLY if they look like metadata/noise, keep real song titles inside 【...】
    .replace(/【([^】]*)】/g, (_m, inner: string) =>
      NOISE_BRACKET_RE.test(inner) ? ' ' : ` ${inner} `
    )
    .replace(/\[([^\]]*)\]/g, (_m, inner: string) =>
      NOISE_BRACKET_RE.test(inner) ? ' ' : ` ${inner} `
    )
    .replace(/\(([^)]*)\)/g, (full, inner: string) =>
      NOISE_BRACKET_RE.test(inner) ? ' ' : full
    )
    .replace(/\b(official\s*(music\s*)?video|official\s*audio|lyric\s*video|lyrics|mv|pv|hd|4k|visualizer)\b/gi, ' ')
    .replace(/[｜|]/g, ' - ')
    .replace(/\s+\/\s+/g, ' - ')
    .replace(/\s+/g, ' ')
    .trim();

  // Common pattern: "Artist - Song Title" or "Song Title - Artist" (or "Artist / Title")
  const dashSplit = cleaned.split(/\s+[-–—]\s+/);
  if (dashSplit.length >= 2) {
    const [first, second] = dashSplit;
    if (artist && first.toLowerCase().includes(artist.toLowerCase())) {
      cleaned = second.trim();
    } else if (artist && second.toLowerCase().includes(artist.toLowerCase())) {
      cleaned = first.trim();
    } else if (!isQuotedRealTitle) {
      artist = first.trim();
      cleaned = dashSplit.slice(1).join(' - ').trim();
    }
  }

  if (isQuotedRealTitle) {
    // Also grab artist prefix if rawTitle was "Artist「Title」"
    if (cjkQuoteMatch?.index && cjkQuoteMatch.index > 0) {
      const prefixArtist = rawTitle
        .slice(0, cjkQuoteMatch.index)
        .replace(/[-–—|｜/\s]+$/, '')
        .trim();
      if (prefixArtist && !NOISE_BRACKET_RE.test(prefixArtist) && prefixArtist.length < 40) {
        artist = prefixArtist;
      }
    }
    cleaned = quotedTitle;
  }

  const finalTitle = cleaned || rawTitle;
  const query = [artist, finalTitle].filter(Boolean).join(' ').trim();
  return { title: finalTitle, artist, query: query || rawTitle };
}

function stripFeat(text: string): string {
  return text.replace(FEAT_SUFFIX_RE, ' ').replace(/\s+/g, ' ').trim();
}

/**
 * Splits bilingual strings like "李榮浩 Ronghao Li" or "等價交換 Equivalence Relation"
 * so LRCLIB queries can try both CJK and Latin names cleanly.
 */
function extractScriptVariants(text: string): string[] {
  const variants: string[] = [];
  const trimmed = text.trim();
  if (!trimmed) return variants;
  variants.push(trimmed);

  const cjkPart = trimmed
    .replace(/[A-Za-z0-9'’&.,!?\-–—()[\]]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const latinPart = trimmed
    .replace(/[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (cjkPart && cjkPart !== trimmed && cjkPart.length >= 1) variants.push(cjkPart);
  if (latinPart && latinPart !== trimmed && latinPart.length >= 2) variants.push(latinPart);
  return Array.from(new Set(variants));
}

const VARIANT_PENALTY_RE =
  /\b(live|remix|dj|sped\s*up|nightcore|cover|instrumental|karaoke|8d\s*audio|伴奏|纯音乐|翻唱)\b/i;

function countNonEmptyLyricLines(text?: string | null): number {
  if (!text) return 0;
  let count = 0;
  for (const raw of text.split(/\r?\n/)) {
    const cleaned = raw
      .replace(/\[[^\]]*\]/g, '')
      .replace(/<[^>]*>/g, '')
      .trim();
    if (cleaned.length > 0) count += 1;
  }
  return count;
}

export function scoreLrcLibCandidate(
  track: LrcLibTrack,
  opts: {
    targetDuration?: number;
    expectedTitle?: string;
    expectedArtist?: string;
    rawYouTubeTitle?: string;
  } = {}
): number {
  let score = 0;

  if (track.syncedLyrics && track.syncedLyrics.trim()) {
    score += 1000;
    const isWord =
      Boolean(track.wordSynced) || /<\s*(?:\d{1,2}:)?\d{1,3}:\d{2}/.test(track.syncedLyrics);
    if (isWord) score += 340;
    if (track.exactVideoMatch) score += 210;
    if (track.source === 'lyricsplus') score += 165;
    if (track.source === 'unison') score += 150;
    if (track.source === 'ytm') score += 120;
    if (track.source === 'simpmusic') score += 110;
    if (track.source === 'qqmusic') score += 90;

    const lineCount = countNonEmptyLyricLines(track.syncedLyrics);
    if (lineCount < 4) score -= 320;
    else if (lineCount >= 10) score += 25;
  } else if (track.plainLyrics && track.plainLyrics.trim()) {
    score += 100;
    const lineCount = countNonEmptyLyricLines(track.plainLyrics);
    if (lineCount < 4) score -= 80;
  }

  // Duration closeness strongly prevents wrong MV / Live / Cut timestamp drift
  if (opts.targetDuration && opts.targetDuration > 0 && track.duration && track.duration > 0) {
    const diff = Math.abs(track.duration - opts.targetDuration);
    if (diff <= 1.5) score += 270;
    else if (diff <= 3.5) score += 185;
    else if (diff <= 6) score += 95;
    else if (diff > 10) score -= Math.min(230, (diff - 8) * 7);
  }

  // Penalize covers / remixes / live recordings unless user searched for them
  const rawContext = `${opts.rawYouTubeTitle ?? ''} ${opts.expectedTitle ?? ''}`;
  const candText = `${track.trackName} ${track.albumName ?? ''}`;
  if (VARIANT_PENALTY_RE.test(candText) && !VARIANT_PENALTY_RE.test(rawContext)) {
    score -= 140;
  }

  const candArtist = track.artistName?.trim().toLowerCase() ?? '';
  if (opts.expectedArtist && candArtist) {
    const artistVariants = extractScriptVariants(opts.expectedArtist).map((v) => v.toLowerCase());
    if (artistVariants.some((v) => candArtist === v)) score += 75;
    else if (artistVariants.some((v) => candArtist.includes(v) || v.includes(candArtist))) {
      score += 55;
    }
  }

  const candTitle = stripFeat(track.trackName ?? '').toLowerCase();
  if (opts.expectedTitle && candTitle) {
    const titleVariants = extractScriptVariants(stripFeat(opts.expectedTitle)).map((v) =>
      v.toLowerCase()
    );
    if (titleVariants.some((v) => candTitle === v)) score += 90;
    else if (titleVariants.some((v) => candTitle.includes(v) || v.includes(candTitle))) {
      score += 50;
    }
  }

  return score;
}

export function rankLrcLibCandidates(
  tracks: LrcLibTrack[],
  opts: {
    targetDuration?: number;
    expectedTitle?: string;
    expectedArtist?: string;
    rawYouTubeTitle?: string;
  } = {}
): LrcLibTrack[] {
  return [...tracks].sort(
    (a, b) => scoreLrcLibCandidate(b, opts) - scoreLrcLibCandidate(a, opts)
  );
}

export function buildWebLyricsSearchUrls(
  rawTitle: string,
  rawAuthor: string
): {
  queryLabel: string;
  lrcGoogleUrl: string;
  lyricsGoogleUrl: string;
} {
  const cleaned = cleanYouTubeTitleForLyrics(rawTitle, rawAuthor);
  const baseQuery = [stripFeat(cleaned.artist), stripFeat(cleaned.title)]
    .filter(Boolean)
    .join(' ')
    .trim() || rawTitle.trim();

  return {
    queryLabel: baseQuery,
    lrcGoogleUrl: `https://www.google.com/search?q=${encodeURIComponent(`${baseQuery} lrc lyrics`)}`,
    lyricsGoogleUrl: `https://www.google.com/search?q=${encodeURIComponent(`${baseQuery} lyrics 歌词 歌詞`)}`,
  };
}

function stableNegativeId(key: string): number {
  let hash = 2166136261;
  for (let i = 0; i < key.length; i++) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return -Math.max(1, Math.abs(hash | 0));
}

function hasCjkChars(text: string): boolean {
  return /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff]/.test(text);
}

function hasJapaneseKana(text: string): boolean {
  return /[\u3040-\u30ff]/.test(text);
}

interface ItunesSearchResultItem {
  trackName?: string;
  artistName?: string;
  collectionName?: string;
  trackTimeMillis?: number;
}

/**
 * Resolves messy/romanized YouTube titles to official catalog track/artist names & exact duration
 * using iTunes Search API (CORS-enabled, zero API key required).
 */
export async function fetchItunesCanonicalHints(
  query: string,
  opts: {
    expectedTitle?: string;
    expectedArtist?: string;
    targetDuration?: number;
  } = {}
): Promise<CanonicalTrackHint[]> {
  const cleanQuery = query.trim();
  if (!cleanQuery) return [];

  const stores: string[] = ['US'];
  if (hasJapaneseKana(cleanQuery) || /\b(jp|japanese|anime|ost|opening|ending)\b/i.test(cleanQuery)) {
    stores.unshift('JP');
  } else if (hasCjkChars(cleanQuery)) {
    stores.unshift('TW', 'CN');
  } else {
    // Also query TW/CN/JP so romanized Chinese/Japanese YouTube titles resolve to native catalog names
    stores.push('TW', 'CN', 'JP');
  }

  const collected: CanonicalTrackHint[] = [];
  const seen = new Set<string>();

  const queryStore = async (country: string) => {
    const url = new URL(ITUNES_SEARCH_BASE);
    url.searchParams.set('term', cleanQuery);
    url.searchParams.set('entity', 'song');
    url.searchParams.set('country', country);
    url.searchParams.set('limit', '5');

    const res = await fetch(url.toString(), {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(4500),
    });
    if (!res.ok) return;
    const data = (await res.json()) as { results?: ItunesSearchResultItem[] };
    if (!Array.isArray(data.results)) return;

    for (const item of data.results) {
      const trackName = item.trackName?.trim();
      const artistName = item.artistName?.trim();
      if (!trackName || !artistName) continue;
      const key = `${artistName.toLowerCase()}::${trackName.toLowerCase()}`;
      if (seen.has(key)) continue;
      seen.add(key);
      collected.push({
        trackName,
        artistName,
        albumName: item.collectionName?.trim(),
        duration:
          item.trackTimeMillis && item.trackTimeMillis > 0
            ? Math.round(item.trackTimeMillis / 1000)
            : undefined,
      });
    }
  };

  await Promise.all(stores.slice(0, 2).map((s) => queryStore(s).catch(() => undefined)));
  if (collected.length === 0 && stores.length > 2) {
    await queryStore(stores[2]).catch(() => undefined);
  }

  const rawContext = `${cleanQuery} ${opts.expectedTitle ?? ''}`;
  const expTitle = stripFeat(opts.expectedTitle ?? '').toLowerCase();
  const expArtist = stripFeat(opts.expectedArtist ?? '').toLowerCase();

  return collected
    .sort((a, b) => {
      const scoreHint = (h: CanonicalTrackHint): number => {
        let s = 0;
        if (opts.targetDuration && h.duration) {
          const diff = Math.abs(h.duration - opts.targetDuration);
          if (diff <= 2.5) s += 120;
          else if (diff <= 6) s += 60;
          else if (diff > 15) s -= 60;
        }
        const candTitle = stripFeat(h.trackName).toLowerCase();
        const candArtist = stripFeat(h.artistName).toLowerCase();
        if (expTitle && (candTitle === expTitle || candTitle.includes(expTitle))) s += 45;
        if (expArtist && (candArtist === expArtist || candArtist.includes(expArtist))) s += 35;
        if (VARIANT_PENALTY_RE.test(h.trackName) && !VARIANT_PENALTY_RE.test(rawContext)) {
          s -= 90;
        }
        return s;
      };
      return scoreHint(b) - scoreHint(a);
    })
    .slice(0, 3);
}

export async function getExactLyricsLrcLib(params: {
  trackName: string;
  artistName: string;
  duration?: number;
}): Promise<LrcLibTrack | null> {
  if (!params.trackName.trim() || !params.artistName.trim()) return null;
  const url = new URL(`${LRCLIB_BASE}/get`);
  url.searchParams.set('track_name', params.trackName.trim());
  url.searchParams.set('artist_name', params.artistName.trim());
  if (params.duration && params.duration > 0) {
    url.searchParams.set('duration', String(Math.round(params.duration)));
  }

  const res = await fetch(url.toString(), {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) return null;
  const data = (await res.json()) as LrcLibTrack;
  if (!data || (!data.syncedLyrics && !data.plainLyrics)) return null;
  return data;
}

export async function searchLyricsOvH(
  artistName: string,
  trackName: string
): Promise<LrcLibTrack | null> {
  const cleanArtist = stripFeat(artistName).trim();
  const cleanTitle = stripFeat(trackName).trim();
  if (!cleanArtist || !cleanTitle) return null;

  const url = `${LYRICS_OVH_BASE}/${encodeURIComponent(cleanArtist)}/${encodeURIComponent(cleanTitle)}`;
  const res = await fetch(url, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) return null;

  const data = (await res.json()) as { lyrics?: string };
  const rawText = data?.lyrics
    ?.replace(/\r\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (!rawText || rawText.length < 15) return null;

  return {
    id: stableNegativeId(`lyrics.ovh::${cleanArtist.toLowerCase()}::${cleanTitle.toLowerCase()}`),
    trackName: cleanTitle,
    artistName: cleanArtist,
    albumName: 'Lyrics.ovh',
    syncedLyrics: null,
    plainLyrics: rawText,
    source: 'lyrics.ovh',
  };
}

export async function fetchServerLyricsCandidates(params: {
  title?: string;
  artist?: string;
  videoId?: string;
  duration?: number;
}): Promise<LrcLibTrack[]> {
  const title = params.title?.trim() ?? '';
  const artist = params.artist?.trim() ?? '';
  const videoId =
    params.videoId && !params.videoId.startsWith('demo_') ? params.videoId.trim() : '';
  if (!title && !videoId) return [];

  const origin =
    typeof window !== 'undefined' &&
    window.location?.origin?.startsWith('http') &&
    !window.location.origin.includes('tauri.localhost')
      ? window.location.origin
      : isTauriRuntime()
        ? PROD_LYRICS_API_ORIGIN
        : '';

  const fetchVercelServer = async (): Promise<LrcLibTrack[]> => {
    if (!origin) return [];
    try {
      const url = new URL('/api/lyrics', origin);
      if (title) url.searchParams.set('title', title);
      if (artist) url.searchParams.set('artist', artist);
      if (videoId) url.searchParams.set('videoId', videoId);
      if (params.duration && params.duration > 0) {
        url.searchParams.set('duration', String(Math.round(params.duration)));
      }

      const res = await fetch(url.toString(), {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(7000),
      });
      if (!res.ok) return [];
      const ct = res.headers.get('content-type') ?? '';
      if (!ct.includes('application/json')) return [];

      const data = (await res.json()) as { candidates?: LrcLibTrack[] };
      return Array.isArray(data?.candidates) ? data.candidates : [];
    } catch {
      return [];
    }
  };

  // In Tauri Desktop/Android, query BOTH native Rust AND Vercel's 7-provider aggregator in parallel
  // so Chinese/Japanese providers (NetEase YRC, QQ, KuGou, YTM, LyricsPlus, Unison) never miss!
  if (isTauriRuntime()) {
    const [nativeRes, serverRes] = await Promise.allSettled([
      fetchLyricsViaTauri({
        title,
        artist,
        duration: params.duration,
        videoId: videoId || undefined,
      }),
      fetchVercelServer(),
    ]);
    const merged = new Map<number, LrcLibTrack>();
    const add = (list: LrcLibTrack[] | null | undefined) => {
      if (!list) return;
      for (const item of list) {
        if (!merged.has(item.id)) merged.set(item.id, item);
      }
    };
    if (serverRes.status === 'fulfilled') add(serverRes.value);
    if (nativeRes.status === 'fulfilled') add(nativeRes.value);
    return Array.from(merged.values());
  }

  return fetchVercelServer();
}

export async function searchLyricsLrcLib(params: {
  query?: string;
  trackName?: string;
  artistName?: string;
  targetDuration?: number;
}): Promise<LrcLibTrack[]> {
  const url = new URL(`${LRCLIB_BASE}/search`);
  if (params.trackName && params.artistName) {
    url.searchParams.set('track_name', params.trackName);
    url.searchParams.set('artist_name', params.artistName);
  } else if (params.query) {
    url.searchParams.set('q', params.query);
  } else {
    return [];
  }

  const res = await fetch(url.toString(), {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(6000),
  });
  if (!res.ok) {
    throw new Error(`LRCLIB error: ${res.status}`);
  }
  const data = (await res.json()) as LrcLibTrack[];
  if (!Array.isArray(data)) return [];

  return rankLrcLibCandidates(data, {
    targetDuration: params.targetDuration,
    expectedTitle: params.trackName || params.query,
    expectedArtist: params.artistName,
  });
}

export async function searchLyricsMultiSource(params: {
  trackName?: string;
  artistName?: string;
  query?: string;
  videoId?: string;
  targetDuration?: number;
}): Promise<LrcLibTrack[]> {
  const collected = new Map<number, LrcLibTrack>();
  const addTracks = (list: LrcLibTrack[], tagSource?: LyricsSource) => {
    for (const item of list) {
      if (!collected.has(item.id)) {
        collected.set(item.id, tagSource && !item.source ? { ...item, source: tagSource } : item);
      }
    }
  };

  // Auto-split "Artist - Title" or "Artist / Title" if user pasted both into title box
  let resolvedTitle = params.trackName?.trim() || params.query?.trim() || '';
  let resolvedArtist = params.artistName?.trim() || '';
  if (resolvedTitle && !resolvedArtist && /\s[-–—/｜|]\s|「|『|《/.test(resolvedTitle)) {
    const parsed = cleanYouTubeTitleForLyrics(resolvedTitle, '');
    resolvedTitle = parsed.title;
    resolvedArtist = parsed.artist;
  }

  const [primary, serverHits] = await Promise.all([
    searchLyricsLrcLib({
      trackName: resolvedTitle || params.trackName,
      artistName: resolvedArtist || params.artistName,
      query: !resolvedArtist ? resolvedTitle || params.query : undefined,
      targetDuration: params.targetDuration,
    }).catch(() => []),
    fetchServerLyricsCandidates({
      title: resolvedTitle || params.trackName || params.query,
      artist: resolvedArtist || params.artistName,
      videoId: params.videoId,
      duration: params.targetDuration,
    }),
  ]);
  addTracks(primary, 'lrclib');
  addTracks(serverHits);

  const combinedQuery =
    params.query || [resolvedArtist, resolvedTitle].filter(Boolean).join(' ').trim();
  const hasGoodSynced = Array.from(collected.values()).some(
    (t) => Boolean(t.syncedLyrics && countNonEmptyLyricLines(t.syncedLyrics) >= 5)
  );
  const hasWordSynced = Array.from(collected.values()).some(
    (t) => Boolean(t.syncedLyrics && t.wordSynced)
  );

  let canonicalHints: CanonicalTrackHint[] = [];
  if ((!hasGoodSynced || !hasWordSynced) && combinedQuery) {
    canonicalHints = await fetchItunesCanonicalHints(combinedQuery, {
      expectedTitle: resolvedTitle || params.query,
      expectedArtist: resolvedArtist,
      targetDuration: params.targetDuration,
    }).catch(() => []);

    for (const hint of canonicalHints.slice(0, 2)) {
      const cleanTitle = stripFeat(hint.trackName);
      const isDifferent =
        cleanTitle.toLowerCase() !== resolvedTitle.toLowerCase() ||
        hint.artistName.toLowerCase() !== resolvedArtist.toLowerCase();
      if (!isDifferent && hasGoodSynced) continue;

      const [exact, searched, serverCanonical] = await Promise.all([
        getExactLyricsLrcLib({
          trackName: cleanTitle || hint.trackName,
          artistName: hint.artistName,
          duration: params.targetDuration ?? hint.duration,
        }).catch(() => null),
        searchLyricsLrcLib({
          trackName: cleanTitle || hint.trackName,
          artistName: hint.artistName,
          targetDuration: params.targetDuration ?? hint.duration,
        }).catch(() => []),
        fetchServerLyricsCandidates({
          title: cleanTitle || hint.trackName,
          artist: hint.artistName,
          duration: params.targetDuration ?? hint.duration,
        }),
      ]);
      if (exact) addTracks([exact], 'lrclib-itunes');
      addTracks(searched, 'lrclib-itunes');
      addTracks(serverCanonical);
    }
  }

  // Fallback to Lyrics.ovh for plain web lyrics if no usable candidates exist
  const ovhArtist = resolvedArtist || canonicalHints[0]?.artistName;
  const ovhTitle = resolvedTitle || canonicalHints[0]?.trackName;
  if (collected.size === 0 && ovhArtist && ovhTitle) {
    const ovh = await searchLyricsOvH(ovhArtist, ovhTitle).catch(() => null);
    if (ovh) addTracks([ovh], 'lyrics.ovh');
  }

  return rankLrcLibCandidates(Array.from(collected.values()), {
    targetDuration: params.targetDuration,
    expectedTitle: resolvedTitle || params.query,
    expectedArtist: resolvedArtist || canonicalHints[0]?.artistName,
  });
}

export async function findBestLyrics(
  rawTitle: string,
  rawAuthor: string,
  targetDuration?: number,
  videoId?: string
): Promise<{
  cleaned: { title: string; artist: string; query: string };
  bestMatch: LrcLibTrack | null;
  candidates: LrcLibTrack[];
}> {
  const cleaned = cleanYouTubeTitleForLyrics(rawTitle, rawAuthor);
  const titleNoFeat = stripFeat(cleaned.title);
  const speedEdit = isSpeedEditTitle(rawTitle) || isSpeedEditTitle(cleaned.title);
  const baseTitleForLookup = speedEdit
    ? stripSpeedEditSuffix(titleNoFeat || cleaned.title) || titleNoFeat || cleaned.title
    : titleNoFeat || cleaned.title;
  const titleVariants = extractScriptVariants(baseTitleForLookup);
  const artistVariants = extractScriptVariants(cleaned.artist);

  const collected = new Map<number, LrcLibTrack>();
  const addTracks = (list: LrcLibTrack[], tagSource?: LyricsSource) => {
    for (const item of list) {
      if (!collected.has(item.id)) {
        collected.set(item.id, tagSource && !item.source ? { ...item, source: tagSource } : item);
      }
    }
  };

  const hasSyncedDurationOk = () => {
    const synced = Array.from(collected.values()).filter((c) => Boolean(c.syncedLyrics));
    if (synced.length === 0) return false;
    if (!targetDuration) return true;
    return synced.some(
      (c) =>
        c.source === 'ytm' ||
        (c.duration && Math.abs(c.duration - targetDuration) <= 4)
    );
  };

  const hasWordSyncedOk = () => {
    const wordSynced = Array.from(collected.values()).filter(
      (c) => Boolean(c.syncedLyrics && c.wordSynced)
    );
    if (wordSynced.length === 0) return false;
    if (!targetDuration) return true;
    return wordSynced.some((c) => c.duration && Math.abs(c.duration - targetDuration) <= 4);
  };

  // Stage 1A: Parallel LRCLIB + Server Multi-Provider (Unison + NetEase YRC/LRC + YTM Timed + KuGou)
  const stage1Promises: Array<Promise<void>> = [
    fetchServerLyricsCandidates({
      title: baseTitleForLookup,
      artist: artistVariants[0] ?? cleaned.artist,
      videoId,
      duration: targetDuration,
    }).then((list) => addTracks(list)),
  ];

  if (baseTitleForLookup && artistVariants.length > 0) {
    for (const av of artistVariants.slice(0, 2)) {
      stage1Promises.push(
        searchLyricsLrcLib({
          trackName: baseTitleForLookup,
          artistName: av,
          targetDuration,
        })
          .then((list) => addTracks(list, 'lrclib'))
          .catch(() => undefined)
      );
    }
  }
  await Promise.all(stage1Promises);

  // Stage 1B: Broad combined query if no synced match (or duration differs)
  if (!hasSyncedDurationOk() && cleaned.query) {
    const q = await searchLyricsLrcLib({
      query: stripFeat(cleaned.query) || cleaned.query,
      targetDuration,
    }).catch(() => []);
    addTracks(q, 'lrclib');
  }

  // Stage 1C: Title-only or bilingual script variants (also retry server aggregator without noisy/romanized artist!)
  if (!hasSyncedDurationOk()) {
    for (const tv of titleVariants.slice(0, 2)) {
      const altArtist =
        artistVariants.length > 1
          ? artistVariants[1]
          : tv !== baseTitleForLookup
            ? artistVariants[0] ?? ''
            : '';
      const shouldQueryServer = tv !== baseTitleForLookup || Boolean(cleaned.artist);

      const [extra, titleOnly, serverVariant] = await Promise.all([
        searchLyricsLrcLib({
          query: artistVariants[0] ? `${artistVariants[0]} ${tv}` : tv,
          targetDuration,
        }).catch(() => []),
        searchLyricsLrcLib({
          query: tv,
          targetDuration,
        }).catch(() => []),
        shouldQueryServer
          ? fetchServerLyricsCandidates({
              title: tv,
              artist: altArtist,
              duration: targetDuration,
            })
          : Promise.resolve([]),
      ]);
      addTracks(extra, 'lrclib');
      addTracks(titleOnly, 'lrclib');
      addTracks(serverVariant);
      if (hasSyncedDurationOk()) break;
    }
  }

  // Stage 2: Normalize via iTunes Search (maps romanized/noisy YT titles -> official CJK/catalog title & exact duration)
  let itunesHints: CanonicalTrackHint[] = [];
  if (!hasSyncedDurationOk() && !hasWordSyncedOk()) {
    const hintQuery =
      [artistVariants[0], baseTitleForLookup].filter(Boolean).join(' ').trim() ||
      stripFeat(cleaned.query) ||
      rawTitle;
    itunesHints = await fetchItunesCanonicalHints(hintQuery, {
      expectedTitle: baseTitleForLookup,
      expectedArtist: cleaned.artist,
      targetDuration,
    }).catch(() => []);

    for (const hint of itunesHints.slice(0, 2)) {
      const hintTitleClean = stripFeat(hint.trackName) || hint.trackName;
      const hintArtistClean = stripFeat(hint.artistName) || hint.artistName;
      const effectiveDur = targetDuration ?? hint.duration;

      const [exact, lrclibSearch, serverCanonical] = await Promise.all([
        getExactLyricsLrcLib({
          trackName: hintTitleClean,
          artistName: hintArtistClean,
          duration: effectiveDur,
        }).catch(() => null),
        searchLyricsLrcLib({
          trackName: hintTitleClean,
          artistName: hintArtistClean,
          targetDuration: effectiveDur,
        }).catch(() => []),
        fetchServerLyricsCandidates({
          title: hintTitleClean,
          artist: hintArtistClean,
          duration: effectiveDur,
        }),
      ]);

      if (exact) addTracks([exact], 'lrclib-itunes');
      addTracks(lrclibSearch, 'lrclib-itunes');
      addTracks(serverCanonical);
      if (hasSyncedDurationOk()) break;

      // Also try short title-first query in case LRCLIB indexed an alternate artist spelling
      if (hintTitleClean !== baseTitleForLookup) {
        const titleRetry = await searchLyricsLrcLib({
          query: `${hintArtistClean} ${hintTitleClean}`,
          targetDuration: effectiveDur,
        }).catch(() => []);
        addTracks(titleRetry, 'lrclib-itunes');
        if (hasSyncedDurationOk()) break;
      }
    }
  }

  // Stage 2B: Speed-edit auto-retime (Aeri's OriginalRetimed) when song is sped-up / slowed / nightcore
  if (speedEdit && targetDuration && targetDuration > 15 && !hasSyncedDurationOk()) {
    const originalSynced = Array.from(collected.values()).find(
      (c) => Boolean(c.syncedLyrics && c.duration && c.duration > 15)
    );
    if (originalSynced?.syncedLyrics && originalSynced.duration) {
      const retimedLrc = retimeLrcTimestamps(
        originalSynced.syncedLyrics,
        originalSynced.duration,
        targetDuration
      );
      if (retimedLrc) {
        addTracks([
          {
            ...originalSynced,
            id: stableNegativeId(`retimed::${originalSynced.id}::${Math.round(targetDuration)}`),
            duration: Math.round(targetDuration),
            syncedLyrics: retimedLrc,
            source: 'lrclib-retimed',
            albumName: originalSynced.albumName
              ? `${originalSynced.albumName} · Auto-Retimed`
              : 'Auto-Retimed',
          },
        ]);
      }
    }
  }

  // Stage 3: Fallback to Lyrics.ovh plain lyrics ONLY if Stages 1 & 2 yielded zero usable lyrics
  const hasAnyLyrics = Array.from(collected.values()).some(
    (c) => Boolean(c.syncedLyrics?.trim() || c.plainLyrics?.trim())
  );
  if (!hasAnyLyrics) {
    const pairs: Array<{ artist: string; title: string }> = [];
    if (artistVariants[0] && baseTitleForLookup) {
      pairs.push({ artist: artistVariants[0], title: baseTitleForLookup });
    }
    for (const h of itunesHints) {
      pairs.push({ artist: h.artistName, title: h.trackName });
    }
    for (const p of pairs) {
      const ovh = await searchLyricsOvH(p.artist, p.title).catch(() => null);
      if (ovh) {
        addTracks([ovh], 'lyrics.ovh');
        break;
      }
    }
  }

  const ranked = rankLrcLibCandidates(Array.from(collected.values()), {
    targetDuration: targetDuration ?? itunesHints[0]?.duration,
    expectedTitle: baseTitleForLookup || itunesHints[0]?.trackName,
    expectedArtist: cleaned.artist || itunesHints[0]?.artistName,
    rawYouTubeTitle: rawTitle,
  });

  const bestMatch = ranked.find((c) => c.syncedLyrics) ?? ranked[0] ?? null;
  return { cleaned, bestMatch, candidates: ranked.slice(0, 8) };
}
