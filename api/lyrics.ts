// Vercel Function: 7-provider multi-source lyrics aggregator (zero cookies, zero CAPTCHA)
// Queries in parallel:
//   1. LyricsPlus (Apple Music / QQ Music / Musixmatch word-synced & line-synced)
//   2. Unison (Better Lyrics TTML word-synced & LRC)
//   3. SimpMusic Lyrics API (videoId exact match with RichSync word-synced & synced LRC + search)
//   4. NetEase Cloud Music (YRC word-synced + LRC, duration-ranked)
//   5. QQ Music Direct (Smartbox + fcg_query_lyric_new synced LRC)
//   6. YouTube Music Anonymous InnerTube (direct videoId + Song Search fallback for MVs)
//   7. KuGou (duration-matched LRC)

type ServerLyricsSource =
  | 'lyricsplus'
  | 'unison'
  | 'simpmusic'
  | 'netease-word'
  | 'netease'
  | 'qqmusic'
  | 'ytm'
  | 'kugou';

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
  exactVideoMatch?: boolean;
}

const VALID_VIDEO_ID_RE = /^[a-zA-Z0-9_-]{11}$/;

const CREDIT_PREFIX_RE =
  /^(?:作词|作詞|作曲|编曲|編曲|词曲|詞曲|制作人|製作人|制作团队|製作團隊|配唱制作人|监制|監製|出品人|出品|发行|發行|混音师|混音師|混音|母带工程师|母帶工程師|母带|母帶|录音师|錄音師|录音棚|錄音棚|录音|錄音|音频编辑|音頻編輯|人声编辑|人聲編輯|音乐总监|音樂總監|声乐指导|聲樂指導|和声编写|和聲編寫|吉他|贝斯|貝斯|鼓|键盘|鍵盤|钢琴|鋼琴|弦乐|弦樂|和声|和聲|合音|人声|人聲|统筹|統籌|策划|策劃|企划|企劃|文案|封面|演唱|原唱|翻唱|词|詞|曲|版权|版權|OP|SP|Lyrics?\s*by|Composed\s*by|Arranged\s*by|Produced\s*by|Written\s*by|Mixed\s*by|Mastered\s*by)\s*[:：]/i;

const NETEASE_NOTICE_RE =
  /^(?:纯音乐，请欣赏|純音樂，請欣賞|此歌曲为没有填词的纯音乐|此歌曲為沒有填詞的純音樂|暂无歌词|暫無歌詞|该歌词不支持自动滚动|未经著作权人书面许可|未經著作權人書面許可|[（(]?\s*未经著作权人许可|[（(]?\s*未經著作權人許可|QQ音乐|网易云音乐|騰訊音樂|腾讯音乐)/;

const PUBLISHER_NOISE_RE =
  /(?:有限公司|Co\.,?\s*Ltd|Recordings?\b|Publishing\b|Universal\s+Music|Sony\s+Music|Warner\s+Music|Admin\s+by\b|不得翻录|不得翻錄|翻唱或使用|著作权人|著作權人)/i;

const RECORD_LABEL_ARTIST_RE =
  /^(?:(?:youtube|various\s+artists?|release|official(?:\s+(?:channel|music|video|mv|audio|youtube))?|topic)$|(?:jvr\s*music|杰威爾音樂|杰威尔音乐|滚石唱片|滾石唱片|rock\s*records|華研國際|华研国际|him\s*international|相信音樂|相信音乐|binmusic|華納音樂|华纳音乐|warner\s*music|福茂唱片|linfair|索尼音樂|索尼音乐|sony\s*music|環球音樂|环球音乐|universal\s*music|海蝶音樂|海蝶音乐|種子音樂|种子音乐|smtown|jyp\s*entertainment|hybe\s*labels|yg\s*entertainment|avex\s*(?:taiwan|trax|pictures)).*$)/i;

function sanitizeSearchArtist(artist: string): string {
  const trimmed = artist.replace(/\s*-\s*Topic$/i, '').trim();
  if (!trimmed) return '';
  if (RECORD_LABEL_ARTIST_RE.test(trimmed)) return '';
  return trimmed;
}

function extractCjkOnly(text: string): string {
  return text
    .replace(/[A-Za-z0-9'’&.,!?\-–—()[\]【】《》「」『』/｜|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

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

function isCreditLine(text: string): boolean {
  const t = text.trim();
  if (!t) return true;
  if (NETEASE_NOTICE_RE.test(t) || CREDIT_PREFIX_RE.test(t)) return true;
  if (t.length <= 120 && PUBLISHER_NOISE_RE.test(t)) return true;
  return false;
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
    if (!fullText || isCreditLine(fullText)) continue;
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
      const rawBody = m[2].trim();
      const plainBody = rawBody
        .replace(/<\s*(?:\d{1,2}:)?\d{1,3}:\d{2}(?:[.,:]\d{1,3})?\s*>/g, '')
        .replace(/\s+/g, ' ')
        .trim();
      if (!plainBody || isCreditLine(plainBody)) continue;
      if (
        timed.length === 0 &&
        /^\[00:0[0-3]\./.test(tags) &&
        /[-–—]/.test(plainBody) &&
        plainBody.length < 40
      ) {
        continue;
      }
      seenTimes.add(tags);
      timed.push(`${tags}${rawBody}`);
      plain.push(plainBody);
    } else if (!/^\[[a-z]+:/i.test(line) && !isCreditLine(line)) {
      plain.push(line);
    }
  }

  if (timed.length > 0 && (seenTimes.size > 1 || (timed.length === 1 && !timed[0].startsWith('[00:00')))) {
    return { synced: timed.join('\n'), plain: plain.join('\n') };
  }
  return plain.length > 0 ? { synced: null, plain: plain.join('\n') } : { synced: null, plain: null };
}

function convertTtmlToEnhancedLrc(ttml: string): { lrc: string; wordSynced: boolean } | null {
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

    const plainText = decodeXml(cleanedInner.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
    const text = words.length > 0 ? words.map((w) => w.text).join('').trim() : plainText;
    if (!text || isCreditLine(text)) continue;

    const lastWordEnd = words.length > 0 ? words[words.length - 1].endMs : startMs;
    const endMs =
      parsedEnd !== null && parsedEnd > startMs ? parsedEnd : Math.max(startMs + 500, lastWordEnd);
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

function convertLyricsPlusToEnhancedLrc(
  lines: Array<{
    time?: number;
    duration?: number;
    text?: string;
    syllabus?: Array<{ time?: number; duration?: number; text?: string }>;
  }>
): { lrc: string; wordSynced: boolean } | null {
  const rows: Array<{
    startMs: number;
    endMs: number;
    text: string;
    syllables: Array<{ startMs: number; endMs: number; text: string }>;
  }> = [];

  for (const item of lines) {
    const startMs = Number(item.time);
    const durMs = Number(item.duration ?? 0);
    if (!Number.isFinite(startMs) || startMs < 0) continue;

    const syllables: Array<{ startMs: number; endMs: number; text: string }> = [];
    if (Array.isArray(item.syllabus)) {
      for (const syl of item.syllabus) {
        const sStart = Number(syl.time);
        const sDur = Number(syl.duration ?? 0);
        const sText = syl.text ?? '';
        if (Number.isFinite(sStart) && sText.length > 0) {
          syllables.push({
            startMs: sStart,
            endMs: sStart + Math.max(40, Number.isFinite(sDur) ? sDur : 150),
            text: sText,
          });
        }
      }
    }

    const fullText = (
      syllables.length > 0 ? syllables.map((s) => s.text).join('') : item.text ?? ''
    ).trim();
    if (!fullText || isCreditLine(fullText)) continue;

    const lastSylEnd = syllables.length > 0 ? syllables[syllables.length - 1].endMs : startMs;
    const endMs = Math.max(
      startMs + (Number.isFinite(durMs) && durMs > 0 ? durMs : 1200),
      lastSylEnd
    );
    rows.push({ startMs, endMs, text: fullText, syllables });
  }

  if (rows.length === 0) return null;
  rows.sort((a, b) => a.startMs - b.startMs);

  const wordSynced = rows.some((r) => r.syllables.length >= 2);
  const out: string[] = [];

  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    if (wordSynced && r.syllables.length > 0) {
      const body = r.syllables.map((s) => `<${fmtTs(s.startMs)}>${s.text}`).join('');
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

function convertYtmTimedToLrc(
  timedLines: Array<{
    lyricLine?: string;
    cueRange?: { startTimeMilliseconds?: string | number; endTimeMilliseconds?: string | number };
  }>
): string | null {
  const rows: Array<{ startMs: number; endMs: number; text: string }> = [];
  for (const item of timedLines) {
    const rawText = item.lyricLine?.trim() ?? '';
    const startMs = Number(item.cueRange?.startTimeMilliseconds);
    const endMs = Number(item.cueRange?.endTimeMilliseconds);
    if (!Number.isFinite(startMs) || startMs < 0) continue;
    rows.push({
      startMs,
      endMs: Number.isFinite(endMs) && endMs > startMs ? endMs : startMs + 3000,
      text: rawText,
    });
  }
  if (rows.length === 0) return null;
  rows.sort((a, b) => a.startMs - b.startMs);

  const out: string[] = [];
  let sungCount = 0;
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (!row.text || row.text === '♪' || row.text === '♫') {
      if (sungCount > 0) out.push(`[${fmtTs(row.startMs)}]`);
      continue;
    }
    sungCount += 1;
    out.push(`[${fmtTs(row.startMs)}]${row.text}`);
    const next = rows[i + 1];
    if (next && next.text && next.text !== '♪' && next.startMs - row.endMs >= 5000) {
      out.push(`[${fmtTs(row.endMs)}]`);
    }
  }
  return sungCount > 0 ? out.join('\n') : null;
}

// ---------------------------------------------------------------------------
// 1. LyricsPlus (Apple Music / QQ Music / Musixmatch word-synced aggregator)
// ---------------------------------------------------------------------------
async function fetchLyricsPlus(params: {
  title: string;
  artist: string;
  duration?: number;
}): Promise<ServerLyricsCandidate[]> {
  if (!params.title) return [];
  const url = new URL('https://lyricsplus.binimum.org/v2/lyrics/get');
  url.searchParams.set('title', params.title);
  if (params.artist) url.searchParams.set('artist', params.artist);
  if (params.duration && params.duration > 0) {
    url.searchParams.set('duration', String(Math.round(params.duration)));
  }

  const res = await fetch(url.toString(), {
    headers: { Accept: 'application/json', 'User-Agent': 'Cadence/1.0' },
    signal: AbortSignal.timeout(4500),
  });
  if (!res.ok) return [];

  const data = (await res.json()) as {
    type?: string;
    metadata?: { source?: string };
    lyrics?: Array<{
      time?: number;
      duration?: number;
      text?: string;
      syllabus?: Array<{ time?: number; duration?: number; text?: string }>;
    }>;
  };
  if (!Array.isArray(data?.lyrics) || data.lyrics.length === 0) return [];

  const converted = convertLyricsPlusToEnhancedLrc(data.lyrics);
  if (!converted) return [];

  const upstreamLabel = data.metadata?.source?.trim() || 'Curated';
  return [
    {
      id: stableId(`lyricsplus:${params.artist}:${params.title}:${upstreamLabel}:${converted.wordSynced}`),
      trackName: params.title,
      artistName: params.artist || upstreamLabel,
      albumName: converted.wordSynced
        ? `Lyrics+ · ${upstreamLabel} (Word)`
        : `Lyrics+ · ${upstreamLabel}`,
      duration: params.duration,
      syncedLyrics: converted.lrc,
      plainLyrics: null,
      source: 'lyricsplus',
      wordSynced: converted.wordSynced,
    },
  ];
}

// ---------------------------------------------------------------------------
// 2. Unison (Better Lyrics TTML / LRC)
// ---------------------------------------------------------------------------
async function fetchUnison(params: {
  title: string;
  artist: string;
  videoId?: string;
  duration?: number;
}): Promise<ServerLyricsCandidate[]> {
  if (!params.title) return [];
  const url = new URL('https://unison.betterlyrics.org/lyrics');
  if (params.videoId && VALID_VIDEO_ID_RE.test(params.videoId)) {
    url.searchParams.set('v', params.videoId);
  }
  url.searchParams.set('song', params.title);
  if (params.artist) url.searchParams.set('artist', params.artist);
  if (params.duration && params.duration > 0) {
    url.searchParams.set('duration', String(Math.round(params.duration)));
  }

  const res = await fetch(url.toString(), {
    headers: { Accept: 'application/json', 'User-Agent': 'Cadence/1.0' },
    signal: AbortSignal.timeout(4000),
  });
  if (!res.ok) return [];

  const data = (await res.json()) as {
    ttml?: string;
    lrc?: string;
    syncedLyrics?: string;
    plainLyrics?: string;
    lyrics?: string;
    format?: string;
    song?: string;
    artist?: string;
    duration?: number;
  };

  let syncedLyrics: string | null = null;
  let plainLyrics: string | null = null;
  let wordSynced = false;

  const rawXml =
    data.ttml ||
    (typeof data.lyrics === 'string' && /<p\b[^>]*\bbegin=/i.test(data.lyrics) ? data.lyrics : null);
  if (rawXml) {
    const conv = convertTtmlToEnhancedLrc(rawXml);
    if (conv) {
      syncedLyrics = conv.lrc;
      wordSynced = conv.wordSynced;
    }
  } else if (data.lrc || data.syncedLyrics) {
    const raw = (data.lrc || data.syncedLyrics) ?? '';
    const cleaned = cleanLrcText(raw);
    syncedLyrics = cleaned.synced;
    plainLyrics = cleaned.plain;
    wordSynced = Boolean(syncedLyrics && /<\d{1,3}:\d{2}\.\d{2}>/.test(syncedLyrics));
  } else if (data.plainLyrics || data.lyrics) {
    plainLyrics = (data.plainLyrics || data.lyrics || '').trim() || null;
  }

  if (!syncedLyrics && !plainLyrics) return [];

  return [
    {
      id: stableId(`unison:${params.videoId || ''}:${params.artist}:${params.title}`),
      trackName: data.song?.trim() || params.title,
      artistName: data.artist?.trim() || params.artist,
      albumName: wordSynced ? 'Unison (Word-Synced)' : 'Unison',
      duration: data.duration ?? params.duration,
      syncedLyrics,
      plainLyrics,
      source: 'unison',
      wordSynced,
    },
  ];
}

// ---------------------------------------------------------------------------
// 3. SimpMusic Lyrics API (videoId exact RichSync + synced LRC & search)
// ---------------------------------------------------------------------------
interface SimpMusicItem {
  id?: string;
  videoId?: string;
  songTitle?: string;
  artistName?: string;
  albumName?: string;
  durationSeconds?: number;
  plainLyric?: string;
  syncedLyrics?: string;
  richSyncLyrics?: string;
}

function parseSimpMusicItem(
  item: SimpMusicItem,
  exactVideoMatch: boolean,
  fallbackTitle: string,
  fallbackArtist: string
): ServerLyricsCandidate[] {
  const out: ServerLyricsCandidate[] = [];
  const trackName = item.songTitle?.trim() || fallbackTitle;
  const artistName = item.artistName?.trim() || fallbackArtist;
  const dur =
    item.durationSeconds && item.durationSeconds > 0 ? Math.round(item.durationSeconds) : undefined;

  if (item.richSyncLyrics && item.richSyncLyrics.trim()) {
    const cleanedRich = cleanLrcText(item.richSyncLyrics);
    if (cleanedRich.synced) {
      const isWord = /<\s*(?:\d{1,2}:)?\d{1,3}:\d{2}/.test(cleanedRich.synced);
      out.push({
        id: stableId(`simpmusic-rich:${item.id || item.videoId || trackName}`),
        trackName,
        artistName,
        albumName: isWord ? 'SimpMusic (RichSync)' : 'SimpMusic',
        duration: dur,
        syncedLyrics: cleanedRich.synced,
        plainLyrics: cleanedRich.plain,
        source: 'simpmusic',
        wordSynced: isWord,
        exactVideoMatch,
      });
    }
  }

  if (item.syncedLyrics && item.syncedLyrics.trim()) {
    const cleanedSync = cleanLrcText(item.syncedLyrics);
    if (cleanedSync.synced && out.length === 0) {
      out.push({
        id: stableId(`simpmusic-sync:${item.id || item.videoId || trackName}`),
        trackName,
        artistName,
        albumName: item.albumName ? `${item.albumName} · SimpMusic` : 'SimpMusic',
        duration: dur,
        syncedLyrics: cleanedSync.synced,
        plainLyrics: cleanedSync.plain,
        source: 'simpmusic',
        wordSynced: false,
        exactVideoMatch,
      });
    }
  } else if (out.length === 0 && item.plainLyric && item.plainLyric.trim().length >= 20) {
    out.push({
      id: stableId(`simpmusic-plain:${item.id || item.videoId || trackName}`),
      trackName,
      artistName,
      albumName: 'SimpMusic',
      duration: dur,
      syncedLyrics: null,
      plainLyrics: item.plainLyric.trim(),
      source: 'simpmusic',
      wordSynced: false,
      exactVideoMatch,
    });
  }

  return out;
}

async function fetchSimpMusic(params: {
  title: string;
  artist: string;
  videoId?: string;
  duration?: number;
}): Promise<ServerLyricsCandidate[]> {
  const headers = { 'User-Agent': 'SimpMusicLyrics/1.0', Accept: 'application/json' };
  const out: ServerLyricsCandidate[] = [];

  if (params.videoId && VALID_VIDEO_ID_RE.test(params.videoId)) {
    const res = await fetch(`https://api-lyrics.simpmusic.org/v1/${params.videoId}`, {
      headers,
      signal: AbortSignal.timeout(4000),
    });
    if (res.ok) {
      const json = (await res.json()) as { data?: SimpMusicItem[] };
      const first = Array.isArray(json?.data) ? json.data[0] : undefined;
      if (first) {
        out.push(...parseSimpMusicItem(first, true, params.title, params.artist));
      }
    }
  }

  if (out.length > 0 || !params.title) return out;

  const query = [params.title, params.artist].filter(Boolean).join(' ').trim();
  const sRes = await fetch(
    `https://api-lyrics.simpmusic.org/v1/search?q=${encodeURIComponent(query)}`,
    { headers, signal: AbortSignal.timeout(4000) }
  );
  if (!sRes.ok) return out;

  const sJson = (await sRes.json()) as { data?: SimpMusicItem[] };
  const list = Array.isArray(sJson?.data) ? sJson.data : [];
  const withLyrics = list
    .filter((item) => Boolean(item.richSyncLyrics || item.syncedLyrics || item.plainLyric))
    .sort((a, b) => {
      if (!params.duration) return 0;
      const da = a.durationSeconds ? Math.abs(a.durationSeconds - params.duration) : 999;
      const db = b.durationSeconds ? Math.abs(b.durationSeconds - params.duration) : 999;
      return da - db;
    });

  for (const item of withLyrics.slice(0, 2)) {
    out.push(...parseSimpMusicItem(item, false, params.title, params.artist));
  }
  return out;
}

// ---------------------------------------------------------------------------
// 4. NetEase Cloud Music (YRC word-synced + LRC, duration-ranked)
// ---------------------------------------------------------------------------
async function fetchNetease(params: {
  title: string;
  artist: string;
  duration?: number;
}): Promise<ServerLyricsCandidate[]> {
  const cleanArtist = sanitizeSearchArtist(params.artist);
  const cjkTitle = extractCjkOnly(params.title);
  const query = [params.title, cleanArtist].filter(Boolean).join(' ').trim();
  if (!query) return [];

  const searchNetease = async (q: string) => {
    const searchUrl = `https://music.163.com/api/cloudsearch/pc?s=${encodeURIComponent(q)}&type=1&limit=8&offset=0`;
    const sRes = await fetch(searchUrl, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        Referer: 'https://music.163.com/',
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(4500),
    });
    if (!sRes.ok) return [];
    const sJson = (await sRes.json()) as {
      result?: {
        songs?: Array<{
          id: number;
          name?: string;
          dt?: number;
          ar?: Array<{ name?: string }>;
          al?: { name?: string };
        }>;
      };
    };
    return sJson?.result?.songs ?? [];
  };

  let songs = await searchNetease(query);
  if (songs.length === 0 && cleanArtist && params.title) {
    songs = await searchNetease(params.title);
  }
  if (songs.length === 0 && cjkTitle && cjkTitle !== params.title) {
    songs = await searchNetease(cjkTitle);
  }
  if (songs.length === 0) return [];

  // Rank candidates by duration closeness before fetching lyric payloads
  const ranked = [...songs].sort((a, b) => {
    if (!params.duration) return 0;
    const da = a.dt ? Math.abs(a.dt / 1000 - params.duration) : 999;
    const db = b.dt ? Math.abs(b.dt / 1000 - params.duration) : 999;
    return da - db;
  });

  const out: ServerLyricsCandidate[] = [];
  const topSongs = ranked.slice(0, 3);

  await Promise.all(
    topSongs.map(async (song) => {
      const lyricUrl = `https://music.163.com/api/song/lyric/v1?id=${song.id}&lv=-1&tv=-1&rv=-1&yv=-1`;
      const lRes = await fetch(lyricUrl, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
          Referer: 'https://music.163.com/',
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(4500),
      });
      if (!lRes.ok) return;

      const lJson = (await lRes.json()) as {
        yrc?: { lyric?: string };
        lrc?: { lyric?: string };
      };

      const trackName = song.name?.trim() || params.title;
      const artistName = (song.ar ?? [])
        .map((a) => a.name?.trim())
        .filter(Boolean)
        .join(' / ');
      const durSec = song.dt && song.dt > 0 ? Math.round(song.dt / 1000) : undefined;

      if (lJson?.yrc?.lyric) {
        const enhanced = convertYrcToEnhancedLrc(lJson.yrc.lyric);
        if (enhanced) {
          out.push({
            id: stableId(`netease-yrc:${song.id}`),
            trackName,
            artistName: artistName || params.artist,
            albumName: song.al?.name ? `${song.al.name} · NetEase Word` : 'NetEase Word',
            duration: durSec,
            syncedLyrics: enhanced,
            plainLyrics: null,
            source: 'netease-word',
            wordSynced: true,
          });
          return;
        }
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
    })
  );

  return out;
}

// ---------------------------------------------------------------------------
// 5. QQ Music Direct (Smartbox + fcg_query_lyric_new synced LRC)
// ---------------------------------------------------------------------------
async function fetchQqMusic(params: {
  title: string;
  artist: string;
  duration?: number;
}): Promise<ServerLyricsCandidate[]> {
  const cleanArtist = sanitizeSearchArtist(params.artist);
  const cjkTitle = extractCjkOnly(params.title);
  const query = [params.title, cleanArtist].filter(Boolean).join(' ').trim();
  if (!query) return [];

  const headers = {
    Referer: 'https://y.qq.com/',
    'User-Agent':
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
    Accept: 'application/json',
  };

  const searchSmartbox = async (q: string) => {
    const res = await fetch(
      `https://c.y.qq.com/splcloud/fcgi-bin/smartbox_new.fcg?key=${encodeURIComponent(q)}&format=json`,
      { headers, signal: AbortSignal.timeout(4000) }
    );
    if (!res.ok) return [];
    const json = (await res.json()) as {
      data?: {
        song?: {
          itemlist?: Array<{ mid?: string; name?: string; singer?: string }>;
        };
      };
    };
    return json?.data?.song?.itemlist ?? [];
  };

  let items = await searchSmartbox(query);
  if (items.length === 0 && cleanArtist && params.title) {
    items = await searchSmartbox(params.title);
  }
  if (items.length === 0 && cjkTitle && cjkTitle !== params.title) {
    items = await searchSmartbox(cjkTitle);
  }
  if (items.length === 0) return [];

  const out: ServerLyricsCandidate[] = [];
  await Promise.all(
    items.slice(0, 2).map(async (item) => {
      if (!item.mid) return;
      const lRes = await fetch(
        `https://c.y.qq.com/lyric/fcgi-bin/fcg_query_lyric_new.fcg?songmid=${encodeURIComponent(
          item.mid
        )}&format=json&nobase64=1`,
        { headers, signal: AbortSignal.timeout(4000) }
      );
      if (!lRes.ok) return;
      const lJson = (await lRes.json()) as { lyric?: string };
      if (!lJson?.lyric) return;

      const cleaned = cleanLrcText(decodeXml(lJson.lyric));
      if (!cleaned.synced && !cleaned.plain) return;

      out.push({
        id: stableId(`qqmusic:${item.mid}`),
        trackName: item.name?.trim() || params.title,
        artistName: item.singer?.trim() || params.artist,
        albumName: 'QQ Music',
        duration: params.duration,
        syncedLyrics: cleaned.synced,
        plainLyrics: cleaned.plain,
        source: 'qqmusic',
      });
    })
  );

  return out;
}

// ---------------------------------------------------------------------------
// 6. YouTube Music Anonymous InnerTube (Direct videoId + Song Search Fallback)
// ---------------------------------------------------------------------------
const YTM_CTX = {
  client: {
    clientName: 'ANDROID_MUSIC',
    clientVersion: '7.27.52',
    hl: 'en',
    gl: 'US',
  },
};

const YTM_HEADERS = {
  'Content-Type': 'application/json',
  'User-Agent': 'com.google.android.apps.youtube.music/7.27.52 (Linux; U; Android 14)',
};

async function fetchYtmLyricsByVideoId(
  videoId: string,
  meta: { title: string; artist: string; duration?: number; exactVideoMatch: boolean }
): Promise<ServerLyricsCandidate | null> {
  const nextRes = await fetch('https://music.youtube.com/youtubei/v1/next?prettyPrint=false', {
    method: 'POST',
    headers: YTM_HEADERS,
    body: JSON.stringify({ context: YTM_CTX, videoId }),
    signal: AbortSignal.timeout(4000),
  });
  if (!nextRes.ok) return null;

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
  if (!browseId) return null;

  const bRes = await fetch('https://music.youtube.com/youtubei/v1/browse?prettyPrint=false', {
    method: 'POST',
    headers: YTM_HEADERS,
    body: JSON.stringify({ context: YTM_CTX, browseId }),
    signal: AbortSignal.timeout(4000),
  });
  if (!bRes.ok) return null;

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
                        startTimeMilliseconds?: string | number;
                        endTimeMilliseconds?: string | number;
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

  const timedData =
    bJson?.contents?.elementRenderer?.newElement?.type?.componentType?.model?.timedLyricsModel
      ?.lyricsData?.timedLyricsData;

  if (Array.isArray(timedData) && timedData.length > 0) {
    const lrc = convertYtmTimedToLrc(timedData);
    if (lrc) {
      return {
        id: stableId(`ytm-timed:${videoId}`),
        trackName: meta.title || 'YouTube Music',
        artistName: meta.artist || 'YouTube Music',
        albumName: meta.exactVideoMatch ? 'YouTube Music (Timed)' : 'YouTube Music Search',
        duration: meta.duration,
        syncedLyrics: lrc,
        plainLyrics: null,
        source: 'ytm',
        exactVideoMatch: meta.exactVideoMatch,
      };
    }
  }

  const plainRuns =
    bJson?.contents?.sectionListRenderer?.contents?.[0]?.musicDescriptionShelfRenderer?.description
      ?.runs;
  const plainText = Array.isArray(plainRuns)
    ? plainRuns.map((r) => r.text ?? '').join('').trim()
    : '';
  if (plainText && plainText.length >= 20) {
    return {
      id: stableId(`ytm-plain:${videoId}`),
      trackName: meta.title || 'YouTube Music',
      artistName: meta.artist || 'YouTube Music',
      albumName: 'YouTube Music',
      duration: meta.duration,
      syncedLyrics: null,
      plainLyrics: plainText,
      source: 'ytm',
      exactVideoMatch: meta.exactVideoMatch,
    };
  }

  return null;
}

async function fetchYtmAnonymousLyrics(params: {
  videoId?: string;
  title: string;
  artist: string;
  duration?: number;
}): Promise<ServerLyricsCandidate[]> {
  // 1. Try direct videoId first (exact timing match)
  if (params.videoId && VALID_VIDEO_ID_RE.test(params.videoId)) {
    const direct = await fetchYtmLyricsByVideoId(params.videoId, {
      title: params.title,
      artist: params.artist,
      duration: params.duration,
      exactVideoMatch: true,
    });
    if (direct?.syncedLyrics) return [direct];
  }

  // 2. Fallback: Search YTM Songs anonymously to find the official Audio track for MVs / fan uploads
  const query = [params.title, params.artist].filter(Boolean).join(' ').trim();
  if (!query) return [];

  const searchRes = await fetch('https://music.youtube.com/youtubei/v1/search?prettyPrint=false', {
    method: 'POST',
    headers: YTM_HEADERS,
    body: JSON.stringify({
      context: YTM_CTX,
      query,
      params: 'EgWKAQIIAWoKEAoQAxAEEAkQBQ%3D%3D',
    }),
    signal: AbortSignal.timeout(4000),
  });
  if (!searchRes.ok) return [];

  const txt = await searchRes.text();
  const idMatches = Array.from(
    new Set(Array.from(txt.matchAll(/"videoId":"([a-zA-Z0-9_-]{11})"/g)).map((m) => m[1]))
  ).filter((id) => id !== params.videoId);

  for (const candId of idMatches.slice(0, 2)) {
    const found = await fetchYtmLyricsByVideoId(candId, {
      title: params.title,
      artist: params.artist,
      duration: params.duration,
      exactVideoMatch: false,
    });
    if (found) return [found];
  }

  return [];
}

// ---------------------------------------------------------------------------
// 7. KuGou (duration-matched LRC)
// ---------------------------------------------------------------------------
async function fetchKugou(params: {
  title: string;
  artist: string;
  duration?: number;
}): Promise<ServerLyricsCandidate[]> {
  const cleanArtist = sanitizeSearchArtist(params.artist);
  const cjkTitle = extractCjkOnly(params.title);
  const keyword = [cleanArtist, params.title].filter(Boolean).join(' - ').trim();
  if (!keyword) return [];

  const searchKugou = async (kw: string) => {
    const searchUrl = new URL('https://lyrics.kugou.com/search');
    searchUrl.searchParams.set('ver', '1');
    searchUrl.searchParams.set('man', 'yes');
    searchUrl.searchParams.set('client', 'pc');
    searchUrl.searchParams.set('keyword', kw);
    if (params.duration && params.duration > 0) {
      searchUrl.searchParams.set('duration', String(Math.round(params.duration * 1000)));
    }

    const sRes = await fetch(searchUrl.toString(), {
      headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' },
      signal: AbortSignal.timeout(4000),
    });
    if (!sRes.ok) return [];

    const sJson = (await sRes.json()) as {
      candidates?: Array<{
        id?: string;
        accesskey?: string;
        song?: string;
        singer?: string;
        duration?: number;
      }>;
    };
    return sJson?.candidates ?? [];
  };

  let candidates = await searchKugou(keyword);
  if (candidates.length === 0 && cleanArtist && params.title) {
    candidates = await searchKugou(params.title);
  }
  if (candidates.length === 0 && cjkTitle && cjkTitle !== params.title) {
    candidates = await searchKugou(cjkTitle);
  }
  if (candidates.length === 0) return [];

  // Prefer candidate closest in duration when target duration is known
  const sorted = [...candidates].sort((a, b) => {
    if (!params.duration) return 0;
    const da = a.duration ? Math.abs(a.duration / 1000 - params.duration) : 999;
    const db = b.duration ? Math.abs(b.duration / 1000 - params.duration) : 999;
    return da - db;
  });

  const out: ServerLyricsCandidate[] = [];
  for (const cand of sorted.slice(0, 2)) {
    if (!cand?.id || !cand?.accesskey) continue;
    const dlUrl = `https://lyrics.kugou.com/download?ver=1&client=pc&id=${encodeURIComponent(
      cand.id
    )}&accesskey=${encodeURIComponent(cand.accesskey)}&fmt=lrc&charset=utf8`;
    const dlRes = await fetch(dlUrl, {
      headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' },
      signal: AbortSignal.timeout(4000),
    });
    if (!dlRes.ok) continue;

    const dlJson = (await dlRes.json()) as { content?: string };
    if (!dlJson?.content) continue;

    const decoded = Buffer.from(dlJson.content, 'base64').toString('utf8');
    const cleaned = cleanLrcText(decoded);
    if (!cleaned.synced && !cleaned.plain) continue;

    out.push({
      id: stableId(`kugou:${cand.id}`),
      trackName: cand.song?.trim() || params.title,
      artistName: cand.singer?.trim() || params.artist,
      albumName: 'KuGou',
      duration: cand.duration && cand.duration > 0 ? Math.round(cand.duration / 1000) : undefined,
      syncedLyrics: cleaned.synced,
      plainLyrics: cleaned.plain,
      source: 'kugou',
    });
    break;
  }

  return out;
}

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Accept',
};

export async function OPTIONS(): Promise<Response> {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

export async function GET(request: Request): Promise<Response> {
  try {
    const url = new URL(request.url);
    const title = (url.searchParams.get('title') ?? '').trim();
    const rawArtist = (url.searchParams.get('artist') ?? '').trim();
    const artist = sanitizeSearchArtist(rawArtist);
    const videoId = (url.searchParams.get('videoId') ?? '').trim() || undefined;
    const rawDur = Number(url.searchParams.get('duration'));
    const duration = Number.isFinite(rawDur) && rawDur > 0 ? rawDur : undefined;

    if (!title && !videoId) {
      return Response.json({ candidates: [] }, { status: 400, headers: CORS_HEADERS });
    }

    const settled = await Promise.allSettled([
      fetchLyricsPlus({ title, artist, duration }),
      fetchUnison({ title, artist, videoId, duration }),
      fetchSimpMusic({ title, artist, videoId, duration }),
      fetchNetease({ title, artist, duration }),
      fetchQqMusic({ title, artist, duration }),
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
          ...CORS_HEADERS,
          'Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=86400',
        },
      }
    );
  } catch (err) {
    console.error('[api/lyrics] Unexpected error:', err);
    return Response.json({ candidates: [] }, { status: 500, headers: CORS_HEADERS });
  }
}
