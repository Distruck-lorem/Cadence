import type { LyricLine, SyncLevel } from '../types';

/**
 * Aeri / Better Lyrics inspired karaoke physics engine.
 * Replicates Aeri's anticipation offsets, soft-edge gradient sweep,
 * letter-by-letter float wave, held-word swell, decaying glyph glow,
 * and distance-based depth-of-field blur.
 */

export const AERI_RICHSYNC_LEAD_SEC = 0.15;
export const AERI_LINE_LEAD_SEC = 0.115;

const SWIPE_LEAD = 0.1;
const SWIPE_DURATION = 1.6;
const SWIPE_START_FROM = -0.2;
const SWIPE_START_TO = 1.4;
const SWIPE_END_FROM = -0.1;
const SWIPE_END_TO = 1.5;

const LETTER_WAVE_CREST = 0.4;
const LETTER_WAVE_SECS = 0.85;
const LETTER_WAVE_CREST_EM = 0.095;
const LETTER_WAVE_SETTLE_EM = 0.025;
const LONG_WORD_THRESHOLD_SEC = 1.25;
const LONG_WORD_EMPHASIS_SCALE = 1.085;

const GLOW_RATIO = 1.2;
const GLOW_MIN_SEC = 1.2;
const GLOW_MAX_PX = 10;
const LINE_FADEOUT_SEC = 0.5;

export function cubicBezier(x1: number, y1: number, x2: number, y2: number, x: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;

  const sample = (t: number, a: number, b: number) => {
    const u = 1 - t;
    return 3 * u * u * t * a + 3 * u * t * t * b + t * t * t;
  };
  const slope = (t: number, a: number, b: number) => {
    const u = 1 - t;
    return 3 * u * u * a + 6 * u * t * (b - a) + 3 * t * t * (1 - b);
  };

  let t = x;
  for (let i = 0; i < 6; i++) {
    const err = sample(t, x1, x2) - x;
    if (Math.abs(err) < 1e-5) return sample(t, y1, y2);
    const d = slope(t, x1, x2);
    if (Math.abs(d) < 1e-5) break;
    t = Math.min(1, Math.max(0, t - err / d));
  }

  let lo = 0;
  let hi = 1;
  t = x;
  for (let i = 0; i < 16; i++) {
    const v = sample(t, x1, x2);
    if (Math.abs(v - x) < 1e-5) break;
    if (v < x) lo = t;
    else hi = t;
    t = (lo + hi) * 0.5;
  }
  return sample(t, y1, y2);
}

export const easeAeri = (x: number) => cubicBezier(0.25, 0.1, 0.25, 1.0, x);
export const easeAeriOut = (x: number) => cubicBezier(0.0, 0.0, 0.58, 1.0, x);
export const easeAeriInOut = (x: number) => cubicBezier(0.42, 0.0, 0.58, 1.0, x);
export const easeAeriScroll = (x: number) => cubicBezier(0.86, 0.0, 0.2, 1.0, x);

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/**
 * Advances the visual karaoke clock by Aeri's anticipation lead
 * (+150ms for word-synced lyrics, +115ms for line-synced lyrics).
 */
export function getAeriClockTime(currentTime: number, syncLevel: SyncLevel): number {
  if (syncLevel === 'enhanced') return currentTime + AERI_RICHSYNC_LEAD_SEC;
  if (syncLevel === 'line') return currentTime + AERI_LINE_LEAD_SEC;
  return currentTime;
}

export interface CharTimingSlot {
  wordStart: number;
  wordDur: number;
  letterIdx: number;
  letterCount: number;
  isSpace: boolean;
}

/**
 * Computes per-character word timing windows for a LyricLine.
 * - Enhanced lines preserve each token's exact millisecond timing window.
 * - Standard line-synced LRC distributes singing time across non-space tokens
 *   (skipping whitespace time like Aeri's `spread`) so the letter wave still glides smoothly.
 */
export function computeLineCharTimings(
  line: LyricLine,
  syncLevel: SyncLevel
): CharTimingSlot[] {
  const tokenChars = line.tokens.map((tok) => Array.from(tok.text));

  if (syncLevel === 'enhanced') {
    const slots: CharTimingSlot[] = [];
    for (let tIdx = 0; tIdx < line.tokens.length; tIdx++) {
      const tok = line.tokens[tIdx];
      const chars = tokenChars[tIdx];
      const wordStart = tok.startTime ?? line.startTime;
      const wordEnd = tok.endTime ?? Math.max(wordStart + 0.35, line.endTime);
      const wordDur = Math.max(0.06, wordEnd - wordStart);
      const count = Math.max(1, chars.length);
      for (let c = 0; c < chars.length; c++) {
        slots.push({
          wordStart,
          wordDur,
          letterIdx: c,
          letterCount: count,
          isSpace: chars[c].trim() === '',
        });
      }
    }
    return slots;
  }

  // Standard line-synced LRC: pro-rate across non-space characters with realistic vocal cap
  let nonSpaceCount = 0;
  for (const chars of tokenChars) {
    for (const ch of chars) {
      if (ch.trim() !== '') nonSpaceCount += 1;
    }
  }
  const safeCount = Math.max(1, nonSpaceCount);
  const rawLineDur = Math.max(0.5, line.endTime - line.startTime);
  const vocalDur = line.hasExplicitEnd
    ? rawLineDur
    : Math.min(rawLineDur, Math.max(2.0, safeCount * 0.42 + 0.6));

  const slots: CharTimingSlot[] = [];
  let nonSpaceCursor = 0;

  for (let tIdx = 0; tIdx < line.tokens.length; tIdx++) {
    const chars = tokenChars[tIdx];
    const tokenNonSpaces = chars.filter((c) => c.trim() !== '').length;

    if (tokenNonSpaces === 0) {
      const tPos = line.startTime + (vocalDur * nonSpaceCursor) / safeCount;
      for (let c = 0; c < chars.length; c++) {
        slots.push({
          wordStart: tPos,
          wordDur: 0.05,
          letterIdx: 0,
          letterCount: 1,
          isSpace: true,
        });
      }
      continue;
    }

    const wordStart = line.startTime + (vocalDur * nonSpaceCursor) / safeCount;
    const wordDur = Math.max(0.12, (vocalDur * tokenNonSpaces) / safeCount);
    let letterIdx = 0;

    for (let c = 0; c < chars.length; c++) {
      const isSpace = chars[c].trim() === '';
      slots.push({
        wordStart,
        wordDur,
        letterIdx: Math.min(tokenNonSpaces - 1, letterIdx),
        letterCount: tokenNonSpaces,
        isSpace,
      });
      if (!isSpace) letterIdx += 1;
    }

    nonSpaceCursor += tokenNonSpaces;
  }

  return slots;
}

export interface AeriCharFrame {
  /** 0 = unsung dim, 0..1 = soft gradient sweep across glyph, 1 = fully lit */
  fill: number;
  /** Upward float in em (apply as translateY(-liftEm)) */
  liftEm: number;
  /** Subtle swell scale on held syllables (1.0 .. 1.085) */
  scale: number;
  /** Gaussian glyph glow opacity (0..1) */
  glowAlpha: number;
  /** Gaussian glyph glow radius in px */
  glowPx: number;
}

const RESTING_FRAME: AeriCharFrame = {
  fill: 0,
  liftEm: 0,
  scale: 1,
  glowAlpha: 0,
  glowPx: 0,
};

/**
 * Evaluates Aeri's exact per-letter wave, soft-edge fill wipe, and decaying glyph glow
 * for one character at `clockTime`.
 */
export function computeAeriCharFrame(params: {
  clockTime: number;
  slot: CharTimingSlot;
  isActiveLine: boolean;
  enableWave: boolean;
  lineEndTime?: number;
}): AeriCharFrame {
  const { clockTime, slot, isActiveLine, enableWave, lineEndTime } = params;
  if (!isActiveLine || slot.isSpace) return RESTING_FRAME;

  const d = Math.max(0.06, slot.wordDur);
  const n = Math.max(1, slot.letterCount);
  const i = Math.min(n - 1, Math.max(0, slot.letterIdx));
  const e = clockTime - slot.wordStart;

  // 1. Soft-edge gradient swipe in letter-index space (Aeri's SWIPE_LEAD / SWIPE_DURATION)
  const sd = d * SWIPE_DURATION;
  const lead = d * SWIPE_LEAD;
  const swipeElapsed = e + lead;

  if (swipeElapsed <= 0) {
    return RESTING_FRAME;
  }

  const swipeP = Math.min(1, Math.max(0, swipeElapsed / sd));
  const edgeStart = lerp(SWIPE_START_FROM, SWIPE_START_TO, swipeP);
  const edgeEnd = lerp(SWIPE_END_FROM, SWIPE_END_TO, swipeP);
  const letterStart = i / n;
  const letterEnd = (i + 1) / n;

  let fill = 0;
  if (edgeStart >= letterEnd) {
    fill = 1;
  } else if (edgeEnd <= letterStart) {
    fill = 0;
  } else {
    const mid = (edgeStart + edgeEnd) * 0.5;
    fill = Math.min(1, Math.max(0, (mid - letterStart) / (letterEnd - letterStart)));
  }

  // Smooth fade-out after the line ends (Aeri's 0.5s dim fade)
  if (lineEndTime !== undefined && clockTime > lineEndTime) {
    const fadeP = Math.min(1, (clockTime - lineEndTime) / LINE_FADEOUT_SEC);
    fill *= 1 - easeAeri(fadeP);
  }

  if (!enableWave) {
    return {
      fill,
      liftEm: 0,
      scale: 1,
      glowAlpha: fill * 0.35,
      glowPx: fill * 5,
    };
  }

  // 2. Aeri's planLetterWave: compute when this specific letter starts floating & crests
  const begin = Math.min(
    sd,
    Math.max(0, (sd * (i / n - SWIPE_END_FROM)) / (SWIPE_END_TO - SWIPE_END_FROM))
  );
  const finish = Math.min(
    sd,
    Math.max(0, (sd * ((i + 1) / n - SWIPE_START_FROM)) / (SWIPE_START_TO - SWIPE_START_FROM))
  );
  const dur = Math.max(0.001, finish - begin);
  const touched = begin - lead;
  const lit = touched + dur;
  const rise = LETTER_WAVE_SECS * LETTER_WAVE_CREST;

  let waveDelay: number;
  let waveDur: number;
  if (lit - rise > touched) {
    waveDelay = touched;
    waveDur = (lit - touched) / LETTER_WAVE_CREST;
  } else {
    waveDelay = lit - rise;
    waveDur = LETTER_WAVE_SECS;
  }

  let liftEm = 0;
  let scale = 1;
  const wp = (e - waveDelay) / Math.max(0.05, waveDur);
  if (wp > 0) {
    const clampedP = Math.min(1, wp);
    const isLongHeld = d >= LONG_WORD_THRESHOLD_SEC;
    const peakScale = isLongHeld ? LONG_WORD_EMPHASIS_SCALE : 1.025;
    if (clampedP < LETTER_WAVE_CREST) {
      const k = easeAeriInOut(clampedP / LETTER_WAVE_CREST);
      liftEm = LETTER_WAVE_CREST_EM * k;
      scale = lerp(1, peakScale, k);
    } else {
      const k = easeAeriOut((clampedP - LETTER_WAVE_CREST) / (1 - LETTER_WAVE_CREST));
      liftEm = lerp(LETTER_WAVE_CREST_EM, LETTER_WAVE_SETTLE_EM, k);
      scale = lerp(peakScale, 1, k);
    }
  }

  // 3. Aeri decaying glyph glow: blooms when touched, decays over max(1.2*d, 1.2s)
  const glowDur = Math.max(d * GLOW_RATIO, GLOW_MIN_SEC);
  const glowElapsed = e - waveDelay;
  let glowAlpha = 0;
  let glowPx = 0;
  if (glowElapsed >= 0 && glowElapsed < glowDur && fill > 0.05) {
    const decay = 1 - easeAeri(glowElapsed / glowDur);
    glowAlpha = decay * Math.min(1, fill * 1.15);
    glowPx = GLOW_MAX_PX * decay;
  }

  return {
    fill,
    liftEm,
    scale,
    glowAlpha,
    glowPx,
  };
}

export interface AeriDepthStyle {
  opacity: number;
  blurPx: number;
  scale: number;
}

/**
 * Distance-based depth-of-field styling modeled on Aeri's `past`/`upcoming` tables.
 * Clears blur automatically when paused, hovered, or selected so studying lyrics stays sharp.
 */
export function getAeriDepthStyle(
  distance: number,
  isPlaying: boolean,
  keepSharp: boolean
): AeriDepthStyle {
  const abs = Math.abs(distance);
  if (abs === 0) {
    return { opacity: 1, blurPx: 0, scale: 1 };
  }
  if (keepSharp) {
    return {
      opacity: abs === 1 ? 0.85 : 0.72,
      blurPx: 0,
      scale: 0.98,
    };
  }
  if (abs === 1) {
    return {
      opacity: 0.52,
      blurPx: isPlaying ? 0.65 : 0,
      scale: 0.965,
    };
  }
  if (abs === 2) {
    return {
      opacity: 0.34,
      blurPx: isPlaying ? 1.35 : 0,
      scale: 0.955,
    };
  }
  return {
    opacity: 0.22,
    blurPx: isPlaying ? 2.0 : 0,
    scale: 0.95,
  };
}
