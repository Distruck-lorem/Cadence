export interface YtmTimedLyricEntry {
  lyricLine?: string;
  cueRange?: {
    startTimeMilliseconds?: string | number;
    endTimeMilliseconds?: string | number;
  };
}

export interface LyricsPlusSyllable {
  time?: number;
  duration?: number;
  text?: string;
}

export interface LyricsPlusLine {
  time?: number;
  duration?: number;
  text?: string;
  syllabus?: LyricsPlusSyllable[];
}

const CREDIT_PREFIX_RE =
  /^(?:作词|作詞|作曲|编曲|編曲|词曲|詞曲|制作人|製作人|制作团队|製作團隊|配唱制作人|监制|監製|出品人|出品|发行|發行|混音师|混音師|混音|母带工程师|母帶工程師|母带|母帶|录音师|錄音師|录音棚|錄音棚|录音|錄音|音频编辑|音頻編輯|人声编辑|人聲編輯|音乐总监|音樂總監|声乐指导|聲樂指導|和声编写|和聲編寫|吉他|贝斯|貝斯|鼓|键盘|鍵盤|钢琴|鋼琴|弦乐|弦樂|和声|和聲|合音|人声|人聲|统筹|統籌|策划|策劃|企划|企劃|文案|封面|演唱|原唱|翻唱|词|詞|曲|版权|版權|OP|SP|Lyrics?\s*by|Composed\s*by|Arranged\s*by|Produced\s*by|Written\s*by|Mixed\s*by|Mastered\s*by)\s*[:：]/i;

const NETEASE_NOTICE_RE =
  /^(?:纯音乐，请欣赏|純音樂，請欣賞|此歌曲为没有填词的纯音乐|此歌曲為沒有填詞的純音樂|暂无歌词|暫無歌詞|该歌词不支持自动滚动|未经著作权人书面许可|未經著作權人書面許可)/;

const SPEED_EDIT_RE =
  /\b(sped\s*up|speed\s*up|slowed(?:\s*(?:down|\+|&|and)?\s*(?:reverb)?)?|nightcore|daycore|加速版?|降调版?|慢速版?|倍速)\b/i;

const SPEED_EDIT_STRIP_RE =
  /\s*(?:[([【（][^)\]}】）]*(?:sped\s*up|speed\s*up|slowed|reverb|nightcore|daycore|加速|降调|慢速|倍速)[^)\]}】）]*[)\]】）]|\b(?:sped\s*up|speed\s*up|slowed(?:\s*\+?\s*reverb)?|nightcore|daycore)\b)/gi;

export function formatLrcTimestamp(ms: number): string {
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

export function parseClockToMs(raw: string): number | null {
  const s = raw.trim();
  if (!s) return null;

  const msMatch = s.match(/^(\d+(?:\.\d+)?)ms$/i);
  if (msMatch) return Math.round(Number(msMatch[1]));

  const secMatch = s.match(/^(\d+(?:\.\d+)?)s$/i);
  if (secMatch) return Math.round(Number(secMatch[1]) * 1000);

  const parts = s.split(':');
  if (parts.length === 1) {
    const n = Number(parts[0]);
    return Number.isFinite(n) ? Math.round(n * 1000) : null;
  }
  if (parts.length === 2) {
    const m = Number(parts[0]);
    const sec = Number(parts[1].replace(',', '.'));
    if (!Number.isFinite(m) || !Number.isFinite(sec)) return null;
    return Math.round((m * 60 + sec) * 1000);
  }
  if (parts.length === 3) {
    const h = Number(parts[0]);
    const m = Number(parts[1]);
    const sec = Number(parts[2].replace(',', '.'));
    if (!Number.isFinite(h) || !Number.isFinite(m) || !Number.isFinite(sec)) return null;
    return Math.round((h * 3600 + m * 60 + sec) * 1000);
  }
  return null;
}

export function isLyricsCreditLine(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return true;
  if (NETEASE_NOTICE_RE.test(trimmed)) return true;
  if (CREDIT_PREFIX_RE.test(trimmed)) return true;
  return false;
}

export function decodeXmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, dec: string) => String.fromCodePoint(Number(dec)))
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex: string) => String.fromCodePoint(parseInt(hex, 16)));
}

/**
 * Converts NetEase Cloud Music word-timed YRC (`[start,dur](wStart,wDur,0)word...`)
 * directly into Enhanced LRC (`[mm:ss.xx]<mm:ss.xx>word...<end>`) with instrumental break markers.
 */
export function convertNeteaseYrcToEnhancedLrc(yrcText: string): string | null {
  const parsed: Array<{
    startMs: number;
    endMs: number;
    words: Array<{ startMs: number; durMs: number; text: string }>;
  }> = [];

  for (const rawLine of yrcText.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('{')) continue;

    const headMatch = trimmed.match(/^\[(\d+),(\d+)\](.*)$/);
    if (!headMatch) continue;
    const lineStart = Number(headMatch[1]);
    const lineDur = Number(headMatch[2]);
    const body = headMatch[3];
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
    if (!fullText || isLyricsCreditLine(fullText)) continue;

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
    const lineTag = `[${formatLrcTimestamp(row.startMs)}]`;
    const body = row.words
      .map((w) => `<${formatLrcTimestamp(w.startMs)}>${w.text}`)
      .join('');
    const tailEnd = `<${formatLrcTimestamp(row.endMs)}>`;
    out.push(`${lineTag}${body}${tailEnd}`);

    const next = parsed[i + 1];
    if (next && next.startMs - row.endMs >= 5000) {
      out.push(`[${formatLrcTimestamp(row.endMs)}]`);
    }
  }

  return out.join('\n');
}

/**
 * Strips NetEase/QQ/KuGou/SimpMusic JSON headers and leading studio credit lines from standard or Enhanced LRC.
 */
export function cleanNeteaseLrc(lrcText: string): { synced: string | null; plain: string | null } {
  const rawLines = lrcText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith('{'));

  if (rawLines.length === 0) return { synced: null, plain: null };

  const timedLines: string[] = [];
  const plainLines: string[] = [];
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
      if (!plainBody) continue;
      if (isLyricsCreditLine(plainBody)) continue;
      // Drop early song-title credit lines like "距离 - 郑润泽" right at 00:00..00:03
      if (
        timedLines.length === 0 &&
        /^\[00:0[0-3]\./.test(tags) &&
        /[-–—]/.test(plainBody) &&
        plainBody.length < 40
      ) {
        continue;
      }
      seenTimes.add(tags);
      timedLines.push(`${tags}${rawBody}`);
      plainLines.push(plainBody);
    } else if (!/^\[[a-z]+:/i.test(line) && !isLyricsCreditLine(line)) {
      plainLines.push(line);
    }
  }

  if (
    timedLines.length > 0 &&
    (seenTimes.size > 1 || (timedLines.length === 1 && !timedLines[0].startsWith('[00:00')))
  ) {
    return { synced: timedLines.join('\n'), plain: plainLines.join('\n') };
  }
  if (plainLines.length > 0) {
    return { synced: null, plain: plainLines.join('\n') };
  }
  return { synced: null, plain: null };
}

/**
 * Converts LyricsPlus v2 JSON (`lyrics: [{ time, duration, text, syllabus?: [...] }]`)
 * into Enhanced LRC (when syllable timings exist) or standard Line LRC with break markers.
 */
export function convertLyricsPlusToEnhancedLrc(
  lines: LyricsPlusLine[]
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
    if (!fullText || isLyricsCreditLine(fullText)) continue;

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
    const lineTag = `[${formatLrcTimestamp(r.startMs)}]`;
    if (wordSynced && r.syllables.length > 0) {
      const body = r.syllables
        .map((s) => `<${formatLrcTimestamp(s.startMs)}>${s.text}`)
        .join('');
      out.push(`${lineTag}${body}<${formatLrcTimestamp(r.endMs)}>`);
    } else {
      out.push(`${lineTag}${r.text}`);
    }

    const next = rows[i + 1];
    if (next && next.startMs - r.endMs >= 5000) {
      out.push(`[${formatLrcTimestamp(r.endMs)}]`);
    }
  }

  return { lrc: out.join('\n'), wordSynced };
}

/**
 * Converts TTML (Apple Music / Better Lyrics / Unison) to Enhanced LRC (when word-level
 * <span> timestamps exist) or standard Line LRC, with blank instrumental break markers.
 */
export function convertTtmlToEnhancedLrc(
  ttml: string
): { lrc: string; wordSynced: boolean } | null {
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
    const startMs = beginAttr ? parseClockToMs(beginAttr) : null;
    if (startMs === null) continue;
    const parsedEnd = endAttr ? parseClockToMs(endAttr) : null;

    // Strip non-vocal translation/romanization helper spans before parsing primary text
    const cleanedInner = inner.replace(
      /<span\b[^>]*\b(?:ttm:role|role)\s*=\s*["'](?:x-translation|x-roman|x-bg)["'][^>]*>[\s\S]*?<\/span>/gi,
      ''
    );

    const words: Array<{ startMs: number; endMs: number; text: string }> = [];
    const spanRe = /<span\b([^>]*)>([\s\S]*?)<\/span>/gi;
    let sm: RegExpExecArray | null;
    let lastIndex = 0;

    while ((sm = spanRe.exec(cleanedInner)) !== null) {
      // Preserve intervening space between timed spans (e.g. English/Latin/Japanese spaces)
      const gapText = decodeXmlEntities(
        cleanedInner.slice(lastIndex, sm.index).replace(/<[^>]+>/g, '')
      );
      if (gapText && words.length > 0 && /^\s+$/.test(gapText)) {
        words[words.length - 1].text += ' ';
      }
      lastIndex = spanRe.lastIndex;

      const sAttrs = sm[1];
      const sBegin = sAttrs.match(/\bbegin\s*=\s*["']([^"']+)["']/i)?.[1];
      const sEnd = sAttrs.match(/\bend\s*=\s*["']([^"']+)["']/i)?.[1];
      const wStart = sBegin ? parseClockToMs(sBegin) : null;
      const wEnd = sEnd ? parseClockToMs(sEnd) : null;
      const wText = decodeXmlEntities(sm[2].replace(/<[^>]+>/g, ''));
      if (wStart !== null && wText) {
        words.push({
          startMs: wStart,
          endMs: wEnd !== null && wEnd >= wStart ? wEnd : wStart + 250,
          text: wText,
        });
      }
    }

    const plainText = decodeXmlEntities(cleanedInner.replace(/<[^>]+>/g, ' '))
      .replace(/\s+/g, ' ')
      .trim();
    const text = words.length > 0 ? words.map((w) => w.text).join('').trim() : plainText;
    if (!text || isLyricsCreditLine(text)) continue;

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
    const lineTag = `[${formatLrcTimestamp(r.startMs)}]`;
    if (wordSynced && r.words.length > 0) {
      const body = r.words
        .map((w) => `<${formatLrcTimestamp(w.startMs)}>${w.text}`)
        .join('');
      out.push(`${lineTag}${body}<${formatLrcTimestamp(r.endMs)}>`);
    } else {
      out.push(`${lineTag}${r.text}`);
    }

    const next = rows[i + 1];
    if (next && next.startMs - r.endMs >= 5000) {
      out.push(`[${formatLrcTimestamp(r.endMs)}]`);
    }
  }

  return { lrc: out.join('\n'), wordSynced };
}

/**
 * Converts YouTube Music InnerTube `timedLyricsData` into standard LRC with instrumental break tags.
 */
export function convertYtmTimedLyricsToLrc(timedLines: YtmTimedLyricEntry[]): string | null {
  const rows: Array<{ startMs: number; endMs: number; text: string }> = [];

  for (const item of timedLines) {
    const rawText = item.lyricLine?.trim() ?? '';
    const startMs = Number(item.cueRange?.startTimeMilliseconds);
    const endMs = Number(item.cueRange?.endTimeMilliseconds);
    if (!Number.isFinite(startMs) || startMs < 0) continue;
    const safeEnd = Number.isFinite(endMs) && endMs > startMs ? endMs : startMs + 3000;
    rows.push({ startMs, endMs: safeEnd, text: rawText });
  }

  if (rows.length === 0) return null;
  rows.sort((a, b) => a.startMs - b.startMs);

  const out: string[] = [];
  let sungCount = 0;

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (!row.text || row.text === '♪' || row.text === '♫') {
      if (sungCount > 0) {
        out.push(`[${formatLrcTimestamp(row.startMs)}]`);
      }
      continue;
    }
    sungCount += 1;
    out.push(`[${formatLrcTimestamp(row.startMs)}]${row.text}`);
    const next = rows[i + 1];
    if (next && next.text && next.text !== '♪' && next.startMs - row.endMs >= 5000) {
      out.push(`[${formatLrcTimestamp(row.endMs)}]`);
    }
  }

  return sungCount > 0 ? out.join('\n') : null;
}

export function isSpeedEditTitle(title: string): boolean {
  return SPEED_EDIT_RE.test(title);
}

export function stripSpeedEditSuffix(title: string): string {
  return title
    .replace(SPEED_EDIT_STRIP_RE, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Scales LRC & Enhanced LRC timestamps proportionally when matching an original recording's
 * lyrics to a sped-up / slowed / nightcore edit (mirrors Aeri's `OriginalRetimed`).
 */
export function retimeLrcTimestamps(
  lrc: string,
  sourceDurationSec: number,
  targetDurationSec: number
): string | null {
  if (
    !lrc.trim() ||
    !Number.isFinite(sourceDurationSec) ||
    !Number.isFinite(targetDurationSec) ||
    sourceDurationSec <= 15 ||
    targetDurationSec <= 15
  ) {
    return null;
  }

  const ratio = targetDurationSec / sourceDurationSec;
  if (ratio < 0.65 || ratio > 1.55 || Math.abs(ratio - 1) < 0.04) {
    return null;
  }

  const scaleTag = (
    open: string,
    close: string,
    hStr: string | undefined,
    mStr: string,
    sStr: string,
    fStr: string | undefined
  ) => {
    const hours = hStr ? Number(hStr) : 0;
    const mins = Number(mStr);
    const secs = Number(sStr);
    let frac = 0;
    if (fStr) {
      if (fStr.length === 1) frac = Number(fStr) / 10;
      else if (fStr.length === 2) frac = Number(fStr) / 100;
      else frac = Number(fStr) / 1000;
    }
    const origMs = (hours * 3600 + mins * 60 + secs + frac) * 1000;
    return `${open}${formatLrcTimestamp(origMs * ratio)}${close}`;
  };

  return lrc
    .replace(
      /\[\s*(?:(\d{1,2}):)?(\d{1,3}):(\d{2})(?:[.,:](\d{1,3}))?\s*\]/g,
      (_m, h, min, sec, frac) => scaleTag('[', ']', h, min, sec, frac)
    )
    .replace(
      /<\s*(?:(\d{1,2}):)?(\d{1,3}):(\d{2})(?:[.,:](\d{1,3}))?\s*>/g,
      (_m, h, min, sec, frac) => scaleTag('<', '>', h, min, sec, frac)
    );
}
