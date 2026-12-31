// Vercel Function: Multi-source Aeri-inspired lyrics proxy (zero cookies, zero CAPTCHA)
// Queries Unison (TTML/LRC), NetEase Cloud Music (YRC word-synced + LRC),
// YouTube Music anonymous InnerTube (timed lyrics by videoId), and KuGou (LRC) in parallel.

type ServerLyricsSource = 'unison' | 'netease-word' | 'netease' | 'ytm' | 'kugou';

interface ServerLyricsCandidate {
  id: number;
  trackName: string;
  artistName: string;
  albumName?: string;
  duration?: number;
  syncedLyrics?: string | null;
  plainLyrics?: string | null;
  source: ServerLyricsSource;
  wordSynced?: boolean;
}

const VALID_VIDEO_ID_RE = /^[a-zA-Z0-9_-]{11}$/;

const CREDIT_PREFIX_RE =
  /^(?:作词|作詞|作曲|编曲|編曲|制作人|製作人|监制|監製|出品|发行|發行|混音|母带|母帶|录音|錄音|吉他|贝斯|貝斯|鼓|键盘|鍵盤|钢琴|鋼琴|弦乐|弦樂|和声|和聲|合音|人声|人聲|统筹|統籌|策划|策劃|企划|企劃|文案|封面|演唱|原唱|翻唱|词|詞|曲|OP|SP|Lyrics?\s*by|Composed\s*by|Arranged\s*by|Produced\s*by|Written\s*by)\s*[:：]/i;

const NETEASE_NOTICE_RE =
  /^(?:纯音乐，请欣赏|純音樂，請欣賞|此歌曲为没有填词的纯音乐|此歌曲為沒有填詞的純音樂|暂无歌词|暫無歌詞|该歌词不支持自动滚动)/;

function stableId(key: string): number {
  let hash = 2166136261;
  for (let i = 0; i < key.length; i++) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return -Math.max(1, Math.abs(hash | 0));
}

function fmtTs(ms: number): string {
  const safe = Math.max(0, Math.round(ms));
  const totalCs = Math.round(safe / 10);
  const cs = totalCs % 100;
  const totalSec = Math.floor(totalCs / 100);
  const sec = totalSec % 60;
  const min = Math.floor(totalSec / 60);
  return `${min.toString().padStart(2, '0')}:${sec.toString().padStart(2, '0')}.${cs
    .toString()
    .padStart(2, '0')}`;
}

function parseClockMs(raw: string): number | null {
  const s = raw.trim();
  if (!s) return null;
  const msM = s.match(/^(\d+(?:\.\d+)?)ms$/i);
  if (msM) return Math.round(Number(msM[1]));
  const sM = s.match(/^(\d+(?:\.\d+)?)s$/i);
  if (sM) return Math.round(Number(sM[1]) * 1000);
  const parts = s.split(':');
  if (parts.length === 1) {
    const n = Number(parts[0]);
    return Number.isFinite(n) ? Math.round(n * 1000) : null;
  }
  if (parts.length === 2) {
    const m = Number(parts[0]);
    const sec = Number(parts[1].replace(',', '.'));
    return Number.isFinite(m) && Number.isFinite(sec) ? Math.round((m * 60 + sec) * 1000) : null;
  }
  if (parts.length === 3) {
    const h = Number(parts[0]);
    const m = Number(parts[1]);
    const sec = Number(parts[2].replace(',', '.'));
    return Number.isFinite(h) && Number.isFinite(m) && Number.isFinite(sec)
      ? Math.round((h * 3600 + m * 60 + sec) * 1000)
      : null;
  }
  return null;
}

function decodeXml(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, dec: string) => String.fromCodePoint(Number(dec)))
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex: string) => String.fromCodePoint(parseInt(hex, 16)));
}

function isCredit(text: string): boolean {
  const t = text.trim();
  return !t || NETEASE_NOTICE_RE.test(t) || CREDIT_PREFIX_RE.test(t);
}

function convertYrcToEnhancedLrc(yrcText: string): string | null {
  const parsed: Array<{
    startMs: number;
    endMs: number;
    words: Array<{ startMs: number; durMs: number; text: string }>;
  }> = [];

  for (const rawLine of yrcText.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('{')) continue;
    const head = trimmed.match(/^\[(\d+),(\d+)\](.*)$/);
    if (!head) continue;
    const lineStart = Number(head[1]);
    const lineDur = Number(head[2]);
    const body = head[3];
    if (!Number.isFinite(lineStart) || !Number.isFinite(lineDur)) continue;

    const words: Array<{ startMs: number; durMs: number; text: string }> = [];
    const wordRe = /\((\d+),(\d+),(-?\d+)\)([^(]*)/g;
    let m: RegExpExecArray | null;
    while ((m = wordRe.exec(body)) !== null) {
      const wStart = Number(m[1]);
      const wDur = Number(m[2]);
      const wText = m[4];
      if (wText.length > 0 && Number.isFinite(wStart) && Number.isFinite(wDur)) {
        words.push({ startMs: wStart, durMs: Math.max(0, wDur), text: wText });
      }
    }

    const fullText = words.map((w) => w.text).join('').trim();
    if (!fullText || isCredit(fullText)) continue;
    const lastWord = words[words.length - 1];
    const endMs = Math.max(
      lineStart + lineDur,
      lastWord ? lastWord.startMs + lastWord.durMs : lineStart + lineDur
    );
    parsed.push({ startMs: lineStart, endMs, words });
  }

  if (parsed.length === 0) return null;
  parsed.sort((a, b) => a.startMs - b.startMs);

  const out: string[] = [];
  for (let i = 0; i < parsed.length; i++) {
    const row = parsed[i];
    const body = row.words.map((w) => `<${fmtTs(w.startMs)}>${w.text}`).join('');
    out.push(`[${fmtTs(row.startMs)}]${body}<${fmtTs(row.endMs)}>`);
    const next = parsed[i + 1];
    if (next && next.startMs - row.endMs >= 5000) {
      out.push(`[${fmtTs(row.endMs)}]`);
    }
  }
  return out.join('\n');
}

function cleanLrcText(lrcText: string): { synced: string | null; plain: string | null } {
  const rawLines = lrcText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith('{'));
  if (rawLines.length === 0) return { synced: null, plain: null };

  const timed: string[] = [];
  const plain: string[] = [];
  const seenTimes = new Set<string>();

  for (const line of rawLines) {
    const m = line.match(/^((?:\[\d{1,3}:\d{2}(?:[.,:]\d{1,3})?\])+)(.*)$/);
    if (m) {
      const tags = m[1];
      const text = m[2].trim();
      if (!text || isCredit(text)) continue;
      if (timed.length === 0 && /^\[00:0[0-2]\./.test(tags) && /[-–—]/.test(text) && text.length < 36) {
        continue;
      }
      seenTimes.add(tags);
      timed.push(`${tags}${text}`);
      plain.push(text);
    } else if (!/^\[[a-z]+:/i.test(line) && !isCredit(line)) {
      plain.push(line);
    }
  }

  if (timed.length > 0 && (seenTimes.size > 1 || (timed.length === 1 && !timed[0].startsWith('[00:00')))) {
    return { synced: timed.join('\n'), plain: plain.join('\n') };
  }
  return { synced: null, plain: plain.length > 0 ? plain.join('\n') : null };
}

function convertTtml(ttml: string): { lrc: string; wordSynced: boolean } | null {
  const rows: Array<{
    startMs: number;
    endMs: number;
    text: string;
    words: Array<{ startMs: number; endMs: number; text: string }>;
  }> = [];

  const pRe = /<p\b([^>]*)>([\s\S]*?)<\/p>/gi;
  let pm: RegExpExecArray | null;
  while ((pm = pRe.exec(ttml)) !== null) {
    const attrs = pm[1];
    const inner = pm[2];
    const beginAttr = attrs.match(/\bbegin\s*=\s*["']([^"']+)["']/i)?.[1];
    const endAttr = attrs.match(/\bend\s*=\s*["']([^"']+)["']/i)?.[1];
    const startMs = beginAttr ? parseClockMs(beginAttr) : null;
    if (startMs === null) continue;
    const parsedEnd = endAttr ? parseClockMs(endAttr) : null;

    const cleanedInner = inner.replace(
      /<span\b[^>]*\b(?:ttm:role|role)\s*=\s*["'](?:x-translation|x-roman|x-bg)["'][^>]*>[\s\S]*?<\/span>/gi,
      ''
    );

    const words: Array<{ startMs: number; endMs: number; text: string }> = [];
    const spanRe = /<span\b([^>]*)>([\s\S]*?)<\/span>/gi;
    let sm: RegExpExecArray | null;
    let lastIndex = 0;

    while ((sm = spanRe.exec(cleanedInner)) !== null) {
      const gapText = decodeXml(cleanedInner.slice(lastIndex, sm.index).replace(/<[^>]+>/g, ''));
      if (gapText && words.length > 0 && /^\s+$/.test(gapText)) {
        words[words.length - 1].text += ' ';
      }
      lastIndex = spanRe.lastIndex;

      const sAttrs = sm[1];
      const sBegin = sAttrs.match(/\bbegin\s*=\s*["']([^"']+)["']/i)?.[1];
      const sEnd = sAttrs.match(/\bend\s*=\s*["']([^"']+)["']/i)?.[1];
      const wStart = sBegin ? parseClockMs(sBegin) : null;
      const wEnd = sEnd ? parseClockMs(sEnd) : null;
      const wText = decodeXml(sm[2].replace(/<[^>]+>/g, ''));
      if (wStart !== null && wText) {
        words.push({
          startMs: wStart,
          endMs: wEnd !== null && wEnd >= wStart ? wEnd : wStart + 250,
          text: wText,
        });
      }
    }

    const plainText = decodeXml(cleanedInner.replace(/<[^>]+>/g, ' '))
      .replace(/\s+/g, ' ')
      .trim();
    const text = words.length > 0 ? words.map((w) => w.text).join('').trim() : plainText;
    if (!text || isCredit(text)) continue;

    const lastWordEnd = words.length > 0 ? words[words.length - 1].endMs : startMs;
    const endMs =
      parsedEnd !== null && parsedEnd > startMs
        ? parsedEnd
        : Math.max(startMs + 500, lastWordEnd);
    rows.push({ startMs, endMs, text, words });
  }

  if (rows.length === 0) return null;
  rows.sort((a, b) => a.startMs - b.startMs);

  const wordSynced = rows.some((r) => r.words.length >= 2);
  const out: string[] = [];
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    if (wordSynced && r.words.length > 0) {
      const body = r.words.map((w) => `<${fmtTs(w.startMs)}>${w.text}`).join('');
      out.push(`[${fmtTs(r.startMs)}]${body}<${fmtTs(r.endMs)}>`);
    } else {
      out.push(`[${fmtTs(r.startMs)}]${r.text}`);
    }
    const next = rows[i + 1];
    if (next && next.startMs - r.endMs >= 5000) {
      out.push(`[${fmtTs(r.endMs)}]`);
    }
  }
  return { lrc: out.join('\n'), wordSynced };
}

function norm(s: string): string {
  return s
    .toLowerCase()
    .replace(/[\s\-–—_()[\]【】「」『』《》'".,!?！？、。·]/g, '');
}

async function fetchUnison(params: {
  title: string;
  artist: string;
  videoId?: string;
  duration?: number;
}): Promise<ServerLyricsCandidate[]> {
  if (!params.title && !params.videoId) return [];
  const u = new URL('https://unison.betterlyrics.org/lyrics');
  if (params.videoId) u.searchParams.set('v', params.videoId);
  if (params.title) u.searchParams.set('song', params.title);
  if (params.artist) u.searchParams.set('artist', params.artist);
  if (params.duration && params.duration > 0) {
    u.searchParams.set('duration', String(Math.round(params.duration)));
  }

  const res = await fetch(u.toString(), {
    headers: { 'User-Agent': 'Cadence/0.1.0', Accept: 'application/json' },
    signal: AbortSignal.timeout(4500),
  });
  if (!res.ok) return [];

  const json = (await res.json()) as {
    data?: {
      format?: string;
      syncType?: string;
      lyrics?: string;
      song?: string;
      artist?: string;
      duration?: number;
    };
  };
  const data = json?.data;
  if (!data?.lyrics) return [];

  const trackName = data.song?.trim() || params.title || 'Unknown';
  const artistName = data.artist?.trim() || params.artist || '';
  const dur = data.duration && data.duration > 0 ? Math.round(data.duration) : params.duration;

  if (data.format === 'ttml') {
    const converted = convertTtml(data.lyrics);
    if (!converted) return [];
    return [
      {
        id: stableId(`unison:ttml:${params.videoId || trackName}:${artistName}`),
        trackName,
        artistName,
        albumName: converted.wordSynced ? 'Unison · Karaoke' : 'Unison',
        duration: dur,
        syncedLyrics: converted.lrc,
        plainLyrics: null,
        source: 'unison',
        wordSynced: converted.wordSynced,
      },
    ];
  }

  if (data.format === 'lrc') {
    const cleaned = cleanLrcText(data.lyrics);
    if (!cleaned.synced && !cleaned.plain) return [];
    const wordSynced =
      data.syncType === 'richsync' || Boolean(cleaned.synced && /<\d{1,3}:\d{2}/.test(cleaned.synced));
    return [
      {
        id: stableId(`unison:lrc:${params.videoId || trackName}:${artistName}`),
        trackName,
        artistName,
        albumName: wordSynced ? 'Unison · Karaoke' : 'Unison',
        duration: dur,
        syncedLyrics: cleaned.synced,
        plainLyrics: cleaned.plain,
        source: 'unison',
        wordSynced,
      },
    ];
  }

  if (data.format === 'plain') {
    return [
      {
        id: stableId(`unison:plain:${params.videoId || trackName}:${artistName}`),
        trackName,
        artistName,
        albumName: 'Unison',
        duration: dur,
        syncedLyrics: null,
        plainLyrics: data.lyrics.trim(),
        source: 'unison',
      },
    ];
  }

  return [];
}

async function fetchNetease(params: {
  title: string;
  artist: string;
  duration?: number;
}): Promise<ServerLyricsCandidate[]> {
  const query = [params.title, params.artist].filter(Boolean).join(' ').trim();
  if (!query) return [];

  const headers = {
    Referer: 'https://music.163.com',
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
    Accept: 'application/json',
  };

  const searchUrl = `https://music.163.com/api/cloudsearch/pc?s=${encodeURIComponent(
    query
  )}&type=1&limit=8`;
  const sRes = await fetch(searchUrl, { headers, signal: AbortSignal.timeout(4500) });
  if (!sRes.ok) return [];

  const sJson = (await sRes.json()) as {
    result?: {
      songs?: Array<{
        id?: number;
        name?: string;
        alia?: string[];
        dt?: number;
        ar?: Array<{ name?: string }>;
        al?: { name?: string };
      }>;
    };
  };
  const songs = sJson?.result?.songs;
  if (!Array.isArray(songs) || songs.length === 0) return [];

  const wantTitle = norm(params.title);
  const wantArtist = norm(params.artist);
  const targetMs = params.duration && params.duration > 0 ? params.duration * 1000 : 0;

  const rankedSongs = songs
    .filter((s): s is NonNullable<typeof s> & { id: number } => typeof s.id === 'number')
    .map((s) => {
      let score = 0;
      const names = [s.name ?? '', ...(s.alia ?? [])].map(norm).filter(Boolean);
      const artists = (s.ar ?? []).map((a) => norm(a.name ?? '')).filter(Boolean);

      if (wantTitle && names.some((n) => n === wantTitle)) score += 120;
      else if (wantTitle && names.some((n) => n.includes(wantTitle) || wantTitle.includes(n))) {
        score += 70;
      }

      if (wantArtist && artists.some((a) => a === wantArtist)) score += 100;
      else if (wantArtist && artists.some((a) => a.includes(wantArtist) || wantArtist.includes(a))) {
        score += 65;
      }

      if (targetMs > 0 && s.dt && s.dt > 0) {
        const diffSec = Math.abs(s.dt - targetMs) / 1000;
        if (diffSec <= 2) score += 160;
        else if (diffSec <= 4.5) score += 100;
        else if (diffSec > 10) score -= Math.min(180, (diffSec - 8) * 6);
      }

      return { song: s, score };
    })
    .filter((x) => x.score > 20 || (!wantArtist && x.score >= 0))
    .sort((a, b) => b.score - a.score)
    .slice(0, 2);

  const out: ServerLyricsCandidate[] = [];

  for (const { song } of rankedSongs) {
    const lUrl = `https://music.163.com/api/song/lyric/v1?id=${song.id}&lv=-1&tv=-1&rv=-1&yv=-1`;
    const lRes = await fetch(lUrl, { headers, signal: AbortSignal.timeout(4000) }).catch(() => null);
    if (!lRes?.ok) continue;

    const lJson = (await lRes.json()) as {
      yrc?: { lyric?: string };
      lrc?: { lyric?: string };
    };
    const trackName = song.name?.trim() || params.title;
    const artistName = (song.ar ?? [])
      .map((a) => a.name?.trim())
      .filter(Boolean)
      .join(', ');
    const durSec = song.dt && song.dt > 0 ? Math.round(song.dt / 1000) : undefined;

    const yrcEnhanced = lJson?.yrc?.lyric ? convertYrcToEnhancedLrc(lJson.yrc.lyric) : null;
    if (yrcEnhanced) {
      out.push({
        id: stableId(`netease-word:${song.id}`),
        trackName,
        artistName: artistName || params.artist,
        albumName: song.al?.name ? `${song.al.name} · NetEase Karaoke` : 'NetEase Karaoke',
        duration: durSec,
        syncedLyrics: yrcEnhanced,
        plainLyrics: null,
        source: 'netease-word',
        wordSynced: true,
      });
      // Once we have word-synced karaoke for the top recording, skip redundant lower match
      break;
    }

    if (lJson?.lrc?.lyric) {
      const cleaned = cleanLrcText(lJson.lrc.lyric);
      if (cleaned.synced || cleaned.plain) {
        out.push({
          id: stableId(`netease-lrc:${song.id}`),
          trackName,
          artistName: artistName || params.artist,
          albumName: song.al?.name ? `${song.al.name} · NetEase` : 'NetEase',
          duration: durSec,
          syncedLyrics: cleaned.synced,
          plainLyrics: cleaned.plain,
          source: 'netease',
        });
      }
    }
  }

  return out;
}

async function fetchYtmAnonymousLyrics(params: {
  videoId?: string;
  title: string;
  artist: string;
  duration?: number;
}): Promise<ServerLyricsCandidate[]> {
  if (!params.videoId || !VALID_VIDEO_ID_RE.test(params.videoId)) return [];

  const ctx = {
    client: {
      clientName: 'ANDROID_MUSIC',
      clientVersion: '7.27.52',
      hl: 'en',
      gl: 'US',
    },
  };
  const headers = {
    'Content-Type': 'application/json',
    'User-Agent': 'com.google.android.apps.youtube.music/7.27.52 (Linux; U; Android 14)',
  };

  const nextRes = await fetch('https://music.youtube.com/youtubei/v1/next?prettyPrint=false', {
    method: 'POST',
    headers,
    body: JSON.stringify({ context: ctx, videoId: params.videoId }),
    signal: AbortSignal.timeout(4500),
  });
  if (!nextRes.ok) return [];

  const nextJson = (await nextRes.json()) as {
    contents?: {
      singleColumnMusicWatchNextResultsRenderer?: {
        tabbedRenderer?: {
          watchNextTabbedResultsRenderer?: {
            tabs?: Array<{
              tabRenderer?: { endpoint?: { browseEndpoint?: { browseId?: string } } };
            }>;
          };
        };
      };
    };
  };

  const tabs =
    nextJson?.contents?.singleColumnMusicWatchNextResultsRenderer?.tabbedRenderer
      ?.watchNextTabbedResultsRenderer?.tabs ?? [];
  const lyricsTab = tabs.find((t) =>
    t?.tabRenderer?.endpoint?.browseEndpoint?.browseId?.startsWith('MPLYt_')
  );
  const browseId = lyricsTab?.tabRenderer?.endpoint?.browseEndpoint?.browseId;
  if (!browseId) return [];

  const bRes = await fetch('https://music.youtube.com/youtubei/v1/browse?prettyPrint=false', {
    method: 'POST',
    headers,
    body: JSON.stringify({ context: ctx, browseId }),
    signal: AbortSignal.timeout(4500),
  });
  if (!bRes.ok) return [];

  const bJson = (await bRes.json()) as {
    contents?: {
      elementRenderer?: {
        newElement?: {
          type?: {
            componentType?: {
              model?: {
                timedLyricsModel?: {
                  lyricsData?: {
                    timedLyricsData?: Array<{
                      lyricLine?: string;
                      cueRange?: {
                        startTimeMilliseconds?: string;
                        endTimeMilliseconds?: string;
                      };
                    }>;
                  };
                };
              };
            };
          };
        };
      };
      sectionListRenderer?: {
        contents?: Array<{
          musicDescriptionShelfRenderer?: {
            description?: { runs?: Array<{ text?: string }> };
          };
        }>;
      };
    };
  };

  const timed =
    bJson?.contents?.elementRenderer?.newElement?.type?.componentType?.model?.timedLyricsModel
      ?.lyricsData?.timedLyricsData;

  if (Array.isArray(timed) && timed.length > 0) {
    const rows = timed
      .map((item) => ({
        startMs: Number(item.cueRange?.startTimeMilliseconds),
        endMs: Number(item.cueRange?.endTimeMilliseconds),
        text: item.lyricLine?.trim() ?? '',
      }))
      .filter((r) => Number.isFinite(r.startMs) && r.startMs >= 0)
      .sort((a, b) => a.startMs - b.startMs);

    const out: string[] = [];
    let sung = 0;
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      if (!r.text || r.text === '♪' || r.text === '♫') {
        if (sung > 0) out.push(`[${fmtTs(r.startMs)}]`);
        continue;
      }
      sung += 1;
      out.push(`[${fmtTs(r.startMs)}]${r.text}`);
      const endMs = Number.isFinite(r.endMs) && r.endMs > r.startMs ? r.endMs : r.startMs + 3000;
      const next = rows[i + 1];
      if (next && next.text && next.text !== '♪' && next.startMs - endMs >= 5000) {
        out.push(`[${fmtTs(endMs)}]`);
      }
    }

    if (sung > 0) {
      return [
        {
          id: stableId(`ytm-synced:${params.videoId}`),
          trackName: params.title || 'YouTube Music',
          artistName: params.artist,
          albumName: 'YouTube Music',
          duration: params.duration,
          syncedLyrics: out.join('\n'),
          plainLyrics: null,
          source: 'ytm',
        },
      ];
    }
  }

  const plainText = bJson?.contents?.sectionListRenderer?.contents?.[0]
    ?.musicDescriptionShelfRenderer?.description?.runs
    ?.map((r) => r.text ?? '')
    .join('')
    .trim();

  if (plainText && plainText.length >= 15) {
    return [
      {
        id: stableId(`ytm-plain:${params.videoId}`),
        trackName: params.title || 'YouTube Music',
        artistName: params.artist,
        albumName: 'YouTube Music',
        duration: params.duration,
        syncedLyrics: null,
        plainLyrics: plainText,
        source: 'ytm',
      },
    ];
  }

  return [];
}

async function fetchKugou(params: {
  title: string;
  artist: string;
  duration?: number;
}): Promise<ServerLyricsCandidate[]> {
  const keyword = [params.artist, params.title].filter(Boolean).join(' - ').trim();
  if (!keyword) return [];

  const u = new URL('https://lyrics.kugou.com/search');
  u.searchParams.set('ver', '1');
  u.searchParams.set('man', 'yes');
  u.searchParams.set('client', 'pc');
  u.searchParams.set('keyword', keyword);
  if (params.duration && params.duration > 0) {
    u.searchParams.set('duration', String(Math.round(params.duration * 1000)));
  }

  const res = await fetch(u.toString(), {
    headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' },
    signal: AbortSignal.timeout(4000),
  });
  if (!res.ok) return [];

  const json = (await res.json()) as {
    candidates?: Array<{
      id?: string;
      accesskey?: string;
      song?: string;
      singer?: string;
      duration?: number;
      score?: number;
    }>;
  };
  const top = json?.candidates?.[0];
  if (!top?.id || !top?.accesskey) return [];

  const dlUrl = `https://lyrics.kugou.com/download?ver=1&client=pc&id=${encodeURIComponent(
    top.id
  )}&accesskey=${encodeURIComponent(top.accesskey)}&fmt=lrc&charset=utf8`;
  const dlRes = await fetch(dlUrl, {
    headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' },
    signal: AbortSignal.timeout(4000),
  });
  if (!dlRes.ok) return [];

  const dlJson = (await dlRes.json()) as { content?: string };
  if (!dlJson?.content) return [];

  const decoded = Buffer.from(dlJson.content, 'base64').toString('utf8');
  const cleaned = cleanLrcText(decoded);
  if (!cleaned.synced && !cleaned.plain) return [];

  return [
    {
      id: stableId(`kugou:${top.id}`),
      trackName: top.song?.trim() || params.title,
      artistName: top.singer?.trim() || params.artist,
      albumName: 'KuGou',
      duration: top.duration && top.duration > 0 ? Math.round(top.duration / 1000) : undefined,
      syncedLyrics: cleaned.synced,
      plainLyrics: cleaned.plain,
      source: 'kugou',
    },
  ];
}

export async function GET(request: Request): Promise<Response> {
  try {
    const url = new URL(request.url);
    const title = (url.searchParams.get('title') ?? '').trim();
    const artist = (url.searchParams.get('artist') ?? '').trim();
    const videoId = (url.searchParams.get('videoId') ?? '').trim() || undefined;
    const rawDur = Number(url.searchParams.get('duration'));
    const duration = Number.isFinite(rawDur) && rawDur > 0 ? rawDur : undefined;

    if (!title && !videoId) {
      return Response.json({ candidates: [] }, { status: 400 });
    }

    const settled = await Promise.allSettled([
      fetchUnison({ title, artist, videoId, duration }),
      fetchNetease({ title, artist, duration }),
      fetchYtmAnonymousLyrics({ videoId, title, artist, duration }),
      fetchKugou({ title, artist, duration }),
    ]);

    const candidates: ServerLyricsCandidate[] = [];
    for (const item of settled) {
      if (item.status === 'fulfilled') {
        candidates.push(...item.value);
      } else {
        console.error('[api/lyrics] Provider failed:', item.reason);
      }
    }

    return Response.json(
      { candidates },
      {
        status: 200,
        headers: {
          'Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=86400',
        },
      }
    );
  } catch (err) {
    console.error('[api/lyrics] Unexpected error:', err);
    return Response.json({ candidates: [] }, { status: 500 });
  }
}
