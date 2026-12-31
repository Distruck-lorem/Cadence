import type { LyricLine, LyricToken, SyncLevel } from '../types';
import {
  cleanNeteaseLrc,
  convertNeteaseYrcToEnhancedLrc,
  convertTtmlToEnhancedLrc,
} from './lyricsFormats';

const LINE_TAG_RE = /^((?:\[\s*(?:\d{1,2}:)?\d{1,3}:\d{2}(?:[.,:]\d{1,3})?\s*\]\s*)+)(.*)$/;
const TIME_TAG_RE = /\[\s*(?:(\d{1,2}):)?(\d{1,3}):(\d{2})(?:[.,:](\d{1,3}))?\s*\]/g;
const ENHANCED_TAG_RE = /<\s*(?:(\d{1,2}):)?(\d{1,3}):(\d{2})(?:[.,:](\d{1,3}))?\s*>/g;
const OFFSET_TAG_RE = /\[\s*offset\s*:\s*([+-]?\d+(?:\.\d+)?)\s*\]/i;
const METADATA_TAG_RE = /^\[\s*(ti|ar|al|by|offset|re|ve|length|au)\s*:/i;

function parseTimeTag(
  hourStr: string | undefined,
  minStr: string,
  secStr: string,
  fracStr?: string
): number {
  const hours = hourStr ? Number(hourStr) : 0;
  const minutes = Number(minStr);
  const seconds = Number(secStr);
  let fraction = 0;
  if (fracStr) {
    if (fracStr.length === 1) fraction = Number(fracStr) / 10;
    else if (fracStr.length === 2) fraction = Number(fracStr) / 100;
    else fraction = Number(fracStr) / 1000;
  }
  return hours * 3600 + minutes * 60 + seconds + fraction;
}

export function isCjkChar(ch: string): boolean {
  const code = ch.codePointAt(0) ?? 0;
  return (
    (code >= 0x4e00 && code <= 0x9fff) ||
    (code >= 0x3400 && code <= 0x4dbf) ||
    (code >= 0xf900 && code <= 0xfaff)
  );
}

export function isHiraganaChar(ch: string): boolean {
  const code = ch.codePointAt(0) ?? 0;
  return code >= 0x3040 && code <= 0x309f;
}

export function isKatakanaChar(ch: string): boolean {
  const code = ch.codePointAt(0) ?? 0;
  return (code >= 0x30a0 && code <= 0x30ff) || (code >= 0xff65 && code <= 0xff9f);
}

export function isKanaChar(ch: string): boolean {
  return isHiraganaChar(ch) || isKatakanaChar(ch);
}

export function isJapaneseScriptChar(ch: string): boolean {
  return isKanaChar(ch) || isCjkChar(ch) || ch === '々';
}

export function isLearnableScriptChar(ch: string): boolean {
  return isCjkChar(ch) || isKanaChar(ch) || ch === '々';
}

/**
 * Detects whether lyrics/title belong to Japanese (presence of Hiragana/Katakana)
 * or Mandarin Chinese (fallback for pure CJK).
 */
export function detectLyricLanguage(text: string, fallbackMeta = ''): 'zh' | 'ja' {
  const sample = `${text}\n${fallbackMeta}`;
  let kanaCount = 0;
  for (const ch of sample) {
    if (isKanaChar(ch) || ch === '々') {
      kanaCount++;
      if (kanaCount >= 2) return 'ja';
    }
  }
  return kanaCount > 0 ? 'ja' : 'zh';
}

export type TokenizerFn = (text: string) => LyricToken[];

export function defaultSimpleTokenizer(text: string): LyricToken[] {
  const tokens: LyricToken[] = [];
  let nonCjkBuffer = '';

  for (const ch of text) {
    if (isCjkChar(ch)) {
      if (nonCjkBuffer) {
        tokens.push({ text: nonCjkBuffer, isCjk: false });
        nonCjkBuffer = '';
      }
      tokens.push({ text: ch, isCjk: true });
    } else {
      nonCjkBuffer += ch;
    }
  }
  if (nonCjkBuffer) {
    tokens.push({ text: nonCjkBuffer, isCjk: false });
  }
  return tokens;
}

function parseEnhancedSegments(
  rawBody: string,
  lineStart: number,
  tokenize: TokenizerFn
): { cleanText: string; tokens: LyricToken[]; hasEnhanced: boolean } {
  ENHANCED_TAG_RE.lastIndex = 0;
  const matches = Array.from(rawBody.matchAll(ENHANCED_TAG_RE));
  if (matches.length === 0) {
    const cleanText = rawBody.trim();
    return { cleanText, tokens: tokenize(cleanText), hasEnhanced: false };
  }

  const segments: Array<{ text: string; startTime: number; endTime?: number }> = [];
  let trailingEndTime: number | undefined;
  for (let i = 0; i < matches.length; i++) {
    const m = matches[i];
    const startTime = parseTimeTag(m[1], m[2], m[3], m[4]);
    const textStart = (m.index ?? 0) + m[0].length;
    const textEnd = i + 1 < matches.length ? (matches[i + 1].index ?? rawBody.length) : rawBody.length;
    const text = rawBody.slice(textStart, textEnd);
    if (text) {
      segments.push({ text, startTime });
    } else if (i === matches.length - 1 && segments.length > 0) {
      // Trailing <mm:ss.xx> marks exact end time of previous segment
      trailingEndTime = startTime;
    }
  }

  // Handle leading text before first enhanced tag
  const firstIdx = matches[0].index ?? 0;
  if (firstIdx > 0) {
    const prefix = rawBody.slice(0, firstIdx);
    if (prefix.trim()) {
      segments.unshift({ text: prefix, startTime: lineStart });
    }
  }

  for (let i = 0; i < segments.length - 1; i++) {
    segments[i].endTime = segments[i + 1].startTime;
  }
  if (segments.length > 0 && trailingEndTime !== undefined) {
    segments[segments.length - 1].endTime = trailingEndTime;
  }

  const cleanText = segments.map((s) => s.text).join('').trim();
  const tokens: LyricToken[] = [];

  for (const seg of segments) {
    const subTokens = tokenize(seg.text);
    const totalLen = Math.max(1, seg.text.length);
    let offset = 0;
    const segDuration =
      seg.endTime !== undefined ? Math.max(0.05, seg.endTime - seg.startTime) : 0.4;

    for (const tok of subTokens) {
      const ratioStart = offset / totalLen;
      const ratioEnd = (offset + tok.text.length) / totalLen;
      tokens.push({
        ...tok,
        startTime: seg.startTime + segDuration * ratioStart,
        endTime: seg.startTime + segDuration * ratioEnd,
      });
      offset += tok.text.length;
    }
  }

  return { cleanText, tokens, hasEnhanced: true };
}

export interface ParsedLyricsResult {
  syncLevel: SyncLevel;
  lines: LyricLine[];
}

export function parseLyrics(
  rawLyrics: string,
  tokenize: TokenizerFn = defaultSimpleTokenizer
): ParsedLyricsResult {
  let cleanedRaw = rawLyrics.replace(/^\uFEFF/, '');

  // Auto-convert pasted TTML (Apple Music / Unison) or NetEase YRC word-synced lyrics into Enhanced LRC
  if (/<p\b[^>]*\bbegin\s*=/i.test(cleanedRaw) && /<\/p>/i.test(cleanedRaw)) {
    const convertedTtml = convertTtmlToEnhancedLrc(cleanedRaw);
    if (convertedTtml?.lrc) cleanedRaw = convertedTtml.lrc;
  } else if (/^\[\d+,\d+\]\(\d+,\d+,-?\d+\)/m.test(cleanedRaw)) {
    const convertedYrc = convertNeteaseYrcToEnhancedLrc(cleanedRaw);
    if (convertedYrc) cleanedRaw = convertedYrc;
  } else if (/^\{"t":\d+,"c":\[/m.test(cleanedRaw)) {
    const cleanedNe = cleanNeteaseLrc(cleanedRaw);
    if (cleanedNe.synced || cleanedNe.plain) {
      cleanedRaw = cleanedNe.synced ?? cleanedNe.plain ?? cleanedRaw;
    }
  }

  const rawLines = cleanedRaw.split(/\r?\n/);
  const timedRows: Array<{
    startTime: number;
    rawBody: string;
  }> = [];
  const stopTimes: number[] = [];
  let hasEnhancedAny = false;
  let offsetSeconds = 0;

  // Read [offset:ms] globally so offset works even if placed near bottom of file
  for (const line of rawLines) {
    const trimmed = line.trim();
    const offsetMatch = trimmed.match(OFFSET_TAG_RE);
    if (offsetMatch) {
      offsetSeconds = -Number(offsetMatch[1]) / 1000;
      break;
    }
  }

  for (const line of rawLines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (OFFSET_TAG_RE.test(trimmed) || METADATA_TAG_RE.test(trimmed)) continue;

    const lineMatch = trimmed.match(LINE_TAG_RE);
    if (lineMatch) {
      const tagsPart = lineMatch[1];
      const bodyPart = lineMatch[2].trim();

      TIME_TAG_RE.lastIndex = 0;
      const timeMatches = Array.from(tagsPart.matchAll(TIME_TAG_RE));
      for (const tm of timeMatches) {
        const t = Math.max(0, parseTimeTag(tm[1], tm[2], tm[3], tm[4]) + offsetSeconds);
        if (!bodyPart) {
          // Empty timestamp line marks end of preceding lyric line (e.g., before instrumental break)
          stopTimes.push(t);
        } else {
          timedRows.push({
            startTime: t,
            rawBody: bodyPart,
          });
        }
      }
    }
  }

  if (timedRows.length > 0) {
    timedRows.sort((a, b) => a.startTime - b.startTime);
    stopTimes.sort((a, b) => a - b);

    const lines: LyricLine[] = timedRows.map((row, idx) => {
      const nextLineStart =
        idx + 1 < timedRows.length ? timedRows[idx + 1].startTime : row.startTime + 5;
      const nextStop = stopTimes.find((st) => st > row.startTime + 0.35 && st < nextLineStart);
      const naturalEnd = nextStop ?? nextLineStart;
      const endTime = Math.max(row.startTime + 0.5, naturalEnd);
      const { cleanText, tokens, hasEnhanced } = parseEnhancedSegments(
        row.rawBody,
        row.startTime,
        tokenize
      );
      if (hasEnhanced) hasEnhancedAny = true;

      // Ensure last enhanced token has a bounded endTime
      if (hasEnhanced && tokens.length > 0) {
        const lastTok = tokens[tokens.length - 1];
        if (lastTok.endTime === undefined || lastTok.endTime > endTime) {
          lastTok.endTime = endTime;
        }
      }

      return {
        index: idx,
        startTime: row.startTime,
        endTime,
        hasExplicitEnd: Boolean(nextStop) || hasEnhanced,
        rawText: cleanText,
        tokens,
      };
    });

    return {
      syncLevel: hasEnhancedAny ? 'enhanced' : 'line',
      lines,
    };
  }

  // Fallback: Unsynced plain text
  const plainLines = rawLines
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !METADATA_TAG_RE.test(l));

  return {
    syncLevel: 'unsynced',
    lines: plainLines.map((text, idx) => ({
      index: idx,
      startTime: 0,
      endTime: 0,
      rawText: text,
      tokens: tokenize(text),
    })),
  };
}

export function retokenizeLines(lines: LyricLine[], tokenize: TokenizerFn): LyricLine[] {
  return lines.map((line) => {
    const newTokens = tokenize(line.rawText);
    // Preserve enhanced timestamps by character offset if original had per-token times
    const hadTokenTimes = line.tokens.some((t) => t.startTime !== undefined);
    if (!hadTokenTimes) {
      return { ...line, tokens: newTokens };
    }

    const charTimes: Array<{ start?: number; end?: number }> = [];
    for (const oldTok of line.tokens) {
      const len = Math.max(1, oldTok.text.length);
      for (let i = 0; i < oldTok.text.length; i++) {
        const s = oldTok.startTime;
        const e = oldTok.endTime;
        if (s !== undefined && e !== undefined) {
          const dur = e - s;
          charTimes.push({
            start: s + (dur * i) / len,
            end: s + (dur * (i + 1)) / len,
          });
        } else {
          charTimes.push({});
        }
      }
    }

    let cursor = 0;
    const mapped = newTokens.map((nt) => {
      const startInfo = charTimes[cursor];
      const endInfo = charTimes[Math.min(charTimes.length - 1, cursor + nt.text.length - 1)];
      cursor += nt.text.length;
      return {
        ...nt,
        startTime: startInfo?.start,
        endTime: endInfo?.end,
      };
    });

    return { ...line, tokens: mapped };
  });
}

export function findActiveLineIndex(lines: LyricLine[], currentTime: number): number {
  if (lines.length === 0) return -1;
  for (let i = lines.length - 1; i >= 0; i--) {
    if (currentTime >= lines[i].startTime - 0.08) {
      return i;
    }
  }
  return -1;
}

export type MelodyPhaseKind = 'intro' | 'interlude' | 'outro';

export interface AudioGraphAssist {
  isConnected: boolean;
  isPlaying: boolean;
  isAudible: boolean;
  midVocal: number;
  vocalQuietSec: number;
}

export interface LyricPlaybackState {
  activeIndex: number;
  inMelody: boolean;
  melodyKind: MelodyPhaseKind | null;
  nextLineIndex: number;
  secondsUntilNext: number;
  acousticTriggered?: boolean;
}

function estimateVocalDurationSec(line: LyricLine): number {
  const cleanCount = Array.from(line.rawText.trim()).length;
  return Math.min(10.5, Math.max(3.6, cleanCount * 0.45 + 2.2));
}

/**
 * Computes the active lyric line OR detects instrumental melody breaks (intro, interlude, outro)
 * so lyrics step aside cleanly when the music enters a melody/instrumental section.
 * When live Web Audio Graph telemetry is supplied, uses real acoustic energy to tighten transitions.
 */
export function getLyricPlaybackState(
  lines: LyricLine[],
  currentTime: number,
  syncLevel: SyncLevel,
  totalDuration = 0,
  audioAssist?: AudioGraphAssist
): LyricPlaybackState {
  if (lines.length === 0 || syncLevel === 'unsynced') {
    return {
      activeIndex: -1,
      inMelody: false,
      melodyKind: null,
      nextLineIndex: lines.length > 0 ? 0 : -1,
      secondsUntilNext: 0,
    };
  }

  const liveActive = Boolean(audioAssist?.isConnected && audioAssist.isPlaying);

  // 1. Intro melody before first lyric begins
  if (currentTime < lines[0].startTime - 0.08) {
    const gap = Math.max(0, lines[0].startTime - currentTime);
    const introThreshold = liveActive ? 1.5 : 2.0;
    return {
      activeIndex: -1,
      inMelody: lines[0].startTime >= introThreshold,
      melodyKind: lines[0].startTime >= introThreshold ? 'intro' : null,
      nextLineIndex: 0,
      secondsUntilNext: gap,
    };
  }

  const candidateIdx = findActiveLineIndex(lines, currentTime);
  if (candidateIdx < 0) {
    return {
      activeIndex: -1,
      inMelody: false,
      melodyKind: null,
      nextLineIndex: 0,
      secondsUntilNext: 0,
    };
  }

  const line = lines[candidateIdx];
  const nextLine = candidateIdx + 1 < lines.length ? lines[candidateIdx + 1] : null;

  // 2. Enhanced token timestamps have exact vocal endTime
  if (syncLevel === 'enhanced') {
    const tokenEnds = line.tokens
      .map((t) => t.endTime)
      .filter((v): v is number => v !== undefined);
    const lastTokEnd = tokenEnds.length > 0 ? Math.max(...tokenEnds) : undefined;
    if (lastTokEnd !== undefined) {
      const gapAfter = nextLine
        ? nextLine.startTime - lastTokEnd
        : Math.max(0, totalDuration - lastTokEnd);
      if (gapAfter >= 3.5 && currentTime >= lastTokEnd + 0.35) {
        return {
          activeIndex: -1,
          inMelody: true,
          melodyKind: nextLine ? 'interlude' : 'outro',
          nextLineIndex: nextLine ? candidateIdx + 1 : -1,
          secondsUntilNext: nextLine ? Math.max(0, nextLine.startTime - currentTime) : 0,
        };
      }
    }
  }

  // 3. Explicit empty LRC stop marker (e.g., [01:12.00] followed by silence before next line)
  if (line.hasExplicitEnd) {
    const gapAfter = nextLine
      ? nextLine.startTime - line.endTime
      : Math.max(0, totalDuration - line.endTime);
    if (gapAfter >= 2.0 && currentTime >= line.endTime + 0.15) {
      return {
        activeIndex: -1,
        inMelody: true,
        melodyKind: nextLine ? 'interlude' : 'outro',
        nextLineIndex: nextLine ? candidateIdx + 1 : -1,
        secondsUntilNext: nextLine ? Math.max(0, nextLine.startTime - currentTime) : 0,
      };
    }
  }

  // 4. Standard LRC: combine gap heuristics + optional real-time Web Audio Graph detection
  const estVocal = estimateVocalDurationSec(line);
  const elapsedInLine = Math.max(0, currentTime - line.startTime);

  if (nextLine) {
    const gapBetween = nextLine.startTime - line.startTime;
    const remaining = Math.max(0, nextLine.startTime - currentTime);
    const clampedEst = Math.min(gapBetween - 3.5, estVocal);

    // Acoustic interlude detection: catch real 5.5s-10.4s instrumental breaks when vocal band drops
    if (
      liveActive &&
      gapBetween >= 5.5 &&
      elapsedInLine >= Math.min(2.2, gapBetween * 0.35) &&
      remaining >= 2.0 &&
      (audioAssist!.vocalQuietSec >= 0.65 || !audioAssist!.isAudible)
    ) {
      return {
        activeIndex: -1,
        inMelody: true,
        melodyKind: 'interlude',
        nextLineIndex: candidateIdx + 1,
        secondsUntilNext: remaining,
        acousticTriggered: true,
      };
    }

    // If singer is clearly still sustaining vocal past estimated heuristic on a long gap, hold line slightly longer
    const vocalStillStrong =
      liveActive &&
      elapsedInLine < estVocal + 2.5 &&
      remaining > 2.4 &&
      audioAssist!.midVocal >= 0.35 &&
      audioAssist!.vocalQuietSec < 0.25;

    if (!vocalStillStrong && gapBetween >= 10.5 && currentTime >= line.startTime + clampedEst) {
      return {
        activeIndex: -1,
        inMelody: true,
        melodyKind: 'interlude',
        nextLineIndex: candidateIdx + 1,
        secondsUntilNext: remaining,
      };
    }
  } else if (totalDuration > line.startTime + 4.5) {
    const acousticOutro =
      liveActive &&
      elapsedInLine >= Math.max(2.5, estVocal * 0.65) &&
      (audioAssist!.vocalQuietSec >= 0.75 || !audioAssist!.isAudible);
    const heuristicOutro =
      totalDuration > line.startTime + estVocal + 4.0 &&
      currentTime >= line.startTime + estVocal;

    if (acousticOutro || heuristicOutro) {
      return {
        activeIndex: -1,
        inMelody: true,
        melodyKind: 'outro',
        nextLineIndex: -1,
        secondsUntilNext: 0,
        acousticTriggered: acousticOutro,
      };
    }
  }

  return {
    activeIndex: candidateIdx,
    inMelody: false,
    melodyKind: null,
    nextLineIndex: nextLine ? candidateIdx + 1 : -1,
    secondsUntilNext: 0,
  };
}

/**
 * Returns a 0..1 progress value across the active line's characters.
 * Uses exact token timestamps for Enhanced LRC, or proportional time sweep for Standard LRC.
 */
export function getLineSweepProgress(
  line: LyricLine,
  currentTime: number,
  syncLevel: SyncLevel,
  enableSweep: boolean
): number {
  if (syncLevel === 'unsynced') return 0;

  if (syncLevel === 'enhanced') {
    const totalChars = Math.max(1, line.rawText.length);
    let charOffset = 0;
    for (const tok of line.tokens) {
      if (
        tok.startTime !== undefined &&
        tok.endTime !== undefined &&
        currentTime >= tok.startTime &&
        currentTime <= tok.endTime
      ) {
        const localFrac =
          (currentTime - tok.startTime) / Math.max(0.05, tok.endTime - tok.startTime);
        return Math.min(1, Math.max(0, (charOffset + tok.text.length * localFrac) / totalChars));
      }
      if (tok.endTime !== undefined && currentTime > tok.endTime) {
        charOffset += tok.text.length;
      }
    }
    if (currentTime >= line.endTime) return 1;
    return Math.min(1, Math.max(0, charOffset / totalChars));
  }

  if (!enableSweep) return 0;
  const duration = Math.max(0.5, line.endTime - line.startTime);
  const progress = (currentTime - line.startTime) / duration;
  return Math.min(1, Math.max(0, progress));
}

/**
 * Combine adjacent learnable characters spanned by a horizontal drag selection
 * across one or more tokens in a lyric line (ignoring non-script spaces/punctuation).
 */
export function extractMergedDragWord(
  tokens: LyricToken[],
  startPos: number,
  endPos: number
): string {
  const flat: Array<{ ch: string; isCjk: boolean }> = [];
  for (const tok of tokens) {
    for (const ch of Array.from(tok.text)) {
      flat.push({ ch, isCjk: tok.isCjk });
    }
  }
  if (flat.length === 0) return '';
  const min = Math.max(0, Math.min(startPos, endPos));
  const max = Math.min(flat.length - 1, Math.max(startPos, endPos));
  let merged = '';
  for (let i = min; i <= max; i++) {
    if (flat[i].isCjk && flat[i].ch.trim() !== '') {
      merged += flat[i].ch;
    }
  }
  return merged;
}
