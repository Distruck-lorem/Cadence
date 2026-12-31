import { cleanYouTubeTitleForLyrics } from '../lyrics/lrclib';
import type { Song } from '../types';

const VERSION_TAG_RE =
  /\b(live|remix|dj|sped\s*up|speed\s*up|slowed(?:\s*(?:down|\+|&|and)?\s*(?:reverb)?)?|nightcore|daycore|cover|acoustic|instrumental|karaoke|tv\s*size|short\s*ver|piano\s*ver|伴奏|纯音乐|翻唱|现场|現場|加速版?|慢速版?|降调版?)\b/gi;

const FEAT_RE = /\s*(?:\(|\[)?\b(?:feat\.?|ft\.?|featuring|with)\b[^)\]]*(?:\)|\])?/gi;

function extractVersionSignature(title: string): string {
  const matches = title.match(VERSION_TAG_RE);
  if (!matches || matches.length === 0) return '';
  const tags = Array.from(
    new Set(
      matches.map((m) =>
        m
          .toLowerCase()
          .replace(/\s+/g, '')
          .replace(/speedup|加速版?/g, 'spedup')
          .replace(/slowed.*/g, 'slowed')
          .replace(/現場|现场/g, 'live')
          .replace(/翻唱/g, 'cover')
          .replace(/伴奏|纯音乐/g, 'instrumental')
      )
    )
  ).sort();
  return tags.join('+');
}

function normalizeCoreToken(raw: string): string {
  return raw
    .normalize('NFKC')
    .toLowerCase()
    .replace(FEAT_RE, ' ')
    .replace(VERSION_TAG_RE, ' ')
    .replace(/[\p{P}\p{S}\s]+/gu, '')
    .trim();
}

export interface SongFingerprint {
  videoId: string;
  titleArtistKey: string | null;
}

/**
 * Computes normalized duplicate fingerprints for a song while protecting distinct
 * editions (e.g. Live, Remix, Sped Up, Cover, Instrumental) from false merges.
 */
export function getSongFingerprint(
  song: Pick<Song, 'videoId' | 'title' | 'artist'>
): SongFingerprint {
  const cleaned = cleanYouTubeTitleForLyrics(song.title || '', song.artist || '');
  const versionTag = extractVersionSignature(`${song.title || ''} ${cleaned.title}`);
  const normTitle = normalizeCoreToken(cleaned.title || song.title || '');
  const normArtist = normalizeCoreToken(cleaned.artist || song.artist || '');

  const genericArtist = !normArtist || normArtist === 'youtube' || normArtist === 'unknown';
  const titleArtistKey =
    normTitle.length >= 1 && !genericArtist ? `${normTitle}::${normArtist}::${versionTag}` : null;

  return {
    videoId: (song.videoId || '').trim(),
    titleArtistKey,
  };
}

/**
 * Scores a song's lyrics detection quality so deduplication always keeps the best version:
 * enhanced (word-synced) > line-synced > unsynced with lines > empty lyrics,
 * plus bonuses for real translations, custom edits, line completeness, and duration metadata.
 */
export function scoreSongLyricsQuality(song: Song): number {
  let score = 0;
  const lineCount = Array.isArray(song.lines) ? song.lines.length : 0;

  if (lineCount > 0) {
    if (song.syncLevel === 'enhanced') score += 3000;
    else if (song.syncLevel === 'line') score += 2000;
    else score += 500;

    score += Math.min(120, lineCount * 2);

    const realTranslations = song.lines.filter(
      (l) => Boolean(l.translation && l.translation.trim() && !l.translationIsFallback)
    ).length;
    if (realTranslations > 0) {
      score += 180 + Math.min(60, realTranslations * 2);
    }
  }

  if (song.customLyrics && lineCount > 0) score += 150;
  if (song.sourceDuration && song.sourceDuration > 0) score += 40;
  if (song.videoId && !song.videoId.startsWith('demo_')) score += 30;
  if (song.thumbnailUrl) score += 10;

  return score;
}

export function getSongLyricsQualityLabel(song: Song): string {
  const lineCount = song.lines?.length ?? 0;
  if (lineCount === 0) return 'Tanpa Lirik';
  if (song.syncLevel === 'enhanced') return 'Word-Sync';
  if (song.syncLevel === 'line') return 'Lirik Sync';
  return 'Teks Saja';
}

export interface DuplicateSongGroup {
  winner: Song;
  losers: Song[];
  reason: 'videoId' | 'title-artist';
}

/**
 * Groups duplicate songs (by exact videoId OR normalized title + artist + version),
 * selecting the song with the highest lyrics quality as the keeper (`winner`).
 */
export function findDuplicateSongGroups(songs: Song[]): DuplicateSongGroup[] {
  if (songs.length < 2) return [];

  const parent = songs.map((_, idx) => idx);
  const find = (x: number): number => {
    let root = x;
    while (parent[root] !== root) root = parent[root];
    let curr = x;
    while (parent[curr] !== root) {
      const next = parent[curr];
      parent[curr] = root;
      curr = next;
    }
    return root;
  };
  const union = (a: number, b: number) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[rb] = ra;
  };

  const byVideoId = new Map<string, number>();
  const byTitleArtist = new Map<string, number>();
  const matchedByVideo = new Set<number>();

  songs.forEach((song, idx) => {
    const fp = getSongFingerprint(song);
    if (fp.videoId) {
      const prev = byVideoId.get(fp.videoId);
      if (prev !== undefined) {
        union(prev, idx);
        matchedByVideo.add(prev);
        matchedByVideo.add(idx);
      } else {
        byVideoId.set(fp.videoId, idx);
      }
    }
    if (fp.titleArtistKey) {
      const prev = byTitleArtist.get(fp.titleArtistKey);
      if (prev !== undefined) {
        union(prev, idx);
      } else {
        byTitleArtist.set(fp.titleArtistKey, idx);
      }
    }
  });

  const clusters = new Map<number, number[]>();
  for (let i = 0; i < songs.length; i++) {
    const root = find(i);
    const list = clusters.get(root);
    if (list) list.push(i);
    else clusters.set(root, [i]);
  }

  const groups: DuplicateSongGroup[] = [];
  for (const indices of clusters.values()) {
    if (indices.length < 2) continue;

    const clusterSongs = indices.map((i) => songs[i]);
    const sorted = [...clusterSongs].sort((a, b) => {
      const qDiff = scoreSongLyricsQuality(b) - scoreSongLyricsQuality(a);
      if (qDiff !== 0) return qDiff;
      const lDiff = (b.lines?.length ?? 0) - (a.lines?.length ?? 0);
      if (lDiff !== 0) return lDiff;
      const favDiff = Number(Boolean(b.isFavorite)) - Number(Boolean(a.isFavorite));
      if (favDiff !== 0) return favDiff;
      if (b.lastOpenedAt !== a.lastOpenedAt) return b.lastOpenedAt - a.lastOpenedAt;
      return b.createdAt - a.createdAt;
    });

    const allSameVideo = indices.every((i) => matchedByVideo.has(i));
    groups.push({
      winner: sorted[0],
      losers: sorted.slice(1),
      reason: allSameVideo ? 'videoId' : 'title-artist',
    });
  }

  return groups;
}

/**
 * Merges valuable user metadata (Favorite star, latest open timestamp, thumbnail, URL)
 * from duplicate losers onto the best-lyrics winner song.
 */
export function mergeWinnerWithLosers(winner: Song, losers: Song[], now = Date.now()): Song {
  const isFavorite = Boolean(winner.isFavorite || losers.some((l) => l.isFavorite));
  const lastOpenedAt = Math.max(winner.lastOpenedAt || 0, ...losers.map((l) => l.lastOpenedAt || 0));
  const thumbnailUrl = winner.thumbnailUrl || losers.find((l) => l.thumbnailUrl)?.thumbnailUrl;
  const sourceUrl = winner.sourceUrl || losers.find((l) => l.sourceUrl)?.sourceUrl;

  return {
    ...winner,
    isFavorite,
    lastOpenedAt,
    thumbnailUrl,
    sourceUrl,
    updatedAt: now,
  };
}

/**
 * Finds an existing song in the library matching a newly pasted/imported song
 * by exact videoId first, then by normalized title + artist + version.
 */
export function findMatchingExistingSong(
  songs: Song[],
  candidate: Pick<Song, 'videoId' | 'title' | 'artist'>
): Song | null {
  const candFp = getSongFingerprint(candidate);
  if (candFp.videoId) {
    const exact = songs.find((s) => s.videoId === candFp.videoId);
    if (exact) return exact;
  }
  if (!candFp.titleArtistKey) return null;

  const matches = songs.filter((s) => getSongFingerprint(s).titleArtistKey === candFp.titleArtistKey);
  if (matches.length === 0) return null;
  if (matches.length === 1) return matches[0];

  return [...matches].sort((a, b) => scoreSongLyricsQuality(b) - scoreSongLyricsQuality(a))[0];
}
