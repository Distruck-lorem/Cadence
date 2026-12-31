export const YT_PLAYER_STATE = {
  UNSTARTED: -1,
  ENDED: 0,
  PLAYING: 1,
  PAUSED: 2,
  BUFFERING: 3,
  CUED: 5,
} as const;

export interface PlaybackIntent {
  target: 'play' | 'pause';
  issuedAtMs: number;
}

export interface PlaybackClockTracker {
  lastYtTime: number;
  lastAdvanceAtMs: number;
  advancingStreak: number;
}

export function createPlaybackClockTracker(initialTime = 0, nowMs = 0): PlaybackClockTracker {
  return {
    lastYtTime: initialTime,
    lastAdvanceAtMs: nowMs,
    advancingStreak: 0,
  };
}

/**
 * Tracks genuine continuous forward motion of YouTube's `getCurrentTime()`.
 * Manual seeks (large jumps or backward jumps) reset the streak so seeking
 * while paused is never mistaken for active playback.
 */
export function updatePlaybackClockTracker(
  prev: PlaybackClockTracker,
  ytTime: number,
  nowMs: number,
  rawState: number | undefined,
  playbackRate = 1
): PlaybackClockTracker {
  if (!Number.isFinite(ytTime) || ytTime < 0) return prev;

  const delta = ytTime - prev.lastYtTime;
  const maxNaturalStep = Math.max(1.4, playbackRate * 1.4);

  if (
    delta > 0.03 &&
    delta <= maxNaturalStep &&
    rawState !== YT_PLAYER_STATE.ENDED &&
    rawState !== YT_PLAYER_STATE.UNSTARTED
  ) {
    return {
      lastYtTime: ytTime,
      lastAdvanceAtMs: nowMs,
      advancingStreak: Math.min(10, prev.advancingStreak + 1),
    };
  }

  // Backward move or big seek jump -> reset streak cleanly to new anchor
  if (delta < -0.02 || delta > maxNaturalStep) {
    return {
      lastYtTime: ytTime,
      lastAdvanceAtMs: nowMs,
      advancingStreak: 0,
    };
  }

  // Stationary clock: decay advancing streak quickly if YouTube isn't buffering/playing
  const quietMs = nowMs - prev.lastAdvanceAtMs;
  if (
    quietMs >= 450 &&
    rawState !== YT_PLAYER_STATE.PLAYING &&
    rawState !== YT_PLAYER_STATE.BUFFERING
  ) {
    return {
      ...prev,
      advancingStreak: 0,
    };
  }

  return prev;
}

export interface ResolvePlayingInput {
  rawState: number | undefined;
  prevPlaying: boolean;
  nowMs: number;
  tracker: PlaybackClockTracker;
  pendingIntent: PlaybackIntent | null;
  fromStateEvent?: boolean;
}

export interface ResolvePlayingResult {
  isPlaying: boolean;
  nextIntent: PlaybackIntent | null;
}

const PLAY_INTENT_GRACE_MS = 550;
const PAUSE_INTENT_GRACE_MS = 450;
const INTENT_MAX_AGE_MS = 1400;
const CLOCK_ADVANCE_FRESH_MS = 700;
const STALE_FROZEN_MS = 1600;

/**
 * Multi-signal resolver combining:
 * 1. Authoritative YouTube `getPlayerState()` / `onStateChange`
 * 2. Continuous `getCurrentTime()` forward progression (catches dropped mobile iframe state events)
 * 3. Short optimistic intent grace windows (prevents Play/Pause flicker during iframe round-trip & buffering)
 */
export function resolveYouTubePlayingState(input: ResolvePlayingInput): ResolvePlayingResult {
  const { rawState, prevPlaying, nowMs, tracker, fromStateEvent = false } = input;

  let intent = input.pendingIntent;
  if (intent && nowMs - intent.issuedAtMs > INTENT_MAX_AGE_MS) {
    intent = null;
  }

  const intentAge = intent ? nowMs - intent.issuedAtMs : Infinity;
  const clockActivelyAdvancing =
    tracker.advancingStreak >= 2 && nowMs - tracker.lastAdvanceAtMs <= CLOCK_ADVANCE_FRESH_MS;

  // 1. Definitive PLAYING (1)
  if (rawState === YT_PLAYER_STATE.PLAYING) {
    if (intent?.target === 'pause' && intentAge < PAUSE_INTENT_GRACE_MS && !fromStateEvent) {
      return { isPlaying: false, nextIntent: intent };
    }
    return {
      isPlaying: true,
      nextIntent: intent?.target === 'play' ? null : null,
    };
  }

  // 2. Definitive PAUSED (2)
  if (rawState === YT_PLAYER_STATE.PAUSED) {
    if (intent?.target === 'play' && intentAge < PLAY_INTENT_GRACE_MS) {
      return { isPlaying: prevPlaying, nextIntent: intent };
    }
    if (!fromStateEvent && clockActivelyAdvancing && intent?.target !== 'pause') {
      return { isPlaying: true, nextIntent: null };
    }
    return {
      isPlaying: false,
      nextIntent: intent?.target === 'pause' ? null : null,
    };
  }

  // 3. Definitive ENDED (0), CUED (5), UNSTARTED (-1)
  if (
    rawState === YT_PLAYER_STATE.ENDED ||
    rawState === YT_PLAYER_STATE.CUED ||
    rawState === YT_PLAYER_STATE.UNSTARTED
  ) {
    if (
      rawState !== YT_PLAYER_STATE.ENDED &&
      intent?.target === 'play' &&
      intentAge < PLAY_INTENT_GRACE_MS
    ) {
      return { isPlaying: prevPlaying, nextIntent: intent };
    }
    return {
      isPlaying: false,
      nextIntent: rawState === YT_PLAYER_STATE.ENDED ? null : intent?.target === 'pause' ? null : intent,
    };
  }

  // 4. BUFFERING (3): preserve playing status when starting or mid-stream to avoid button flicker
  if (rawState === YT_PLAYER_STATE.BUFFERING) {
    if (intent?.target === 'pause') {
      return { isPlaying: false, nextIntent: intent };
    }
    if (intent?.target === 'play' || prevPlaying || clockActivelyAdvancing) {
      return { isPlaying: true, nextIntent: intent };
    }
    return { isPlaying: false, nextIntent: intent };
  }

  // 5. Unknown/undefined state (player transitioning or mobile WebView quirk): rely on live clock motion
  if (clockActivelyAdvancing && intent?.target !== 'pause') {
    return { isPlaying: true, nextIntent: null };
  }
  if (
    prevPlaying &&
    intent?.target !== 'play' &&
    nowMs - tracker.lastAdvanceAtMs >= STALE_FROZEN_MS
  ) {
    return { isPlaying: false, nextIntent: null };
  }

  return { isPlaying: prevPlaying, nextIntent: intent };
}

/**
 * Decides whether tapping the Play/Pause button should send `pause` or `play`,
 * consulting live `getPlayerState()` and forward clock progression before falling back to React state.
 */
export function resolveTogglePlayAction(params: {
  rawState: number | undefined;
  prevPlaying: boolean;
  nowMs: number;
  tracker: PlaybackClockTracker;
}): 'play' | 'pause' {
  const { rawState, prevPlaying, nowMs, tracker } = params;
  const clockActivelyAdvancing =
    tracker.advancingStreak >= 2 && nowMs - tracker.lastAdvanceAtMs <= CLOCK_ADVANCE_FRESH_MS;

  if (rawState === YT_PLAYER_STATE.PLAYING) return 'pause';
  if (
    rawState === YT_PLAYER_STATE.PAUSED ||
    rawState === YT_PLAYER_STATE.ENDED ||
    rawState === YT_PLAYER_STATE.CUED ||
    rawState === YT_PLAYER_STATE.UNSTARTED
  ) {
    return clockActivelyAdvancing ? 'pause' : 'play';
  }
  if (rawState === YT_PLAYER_STATE.BUFFERING) {
    return prevPlaying || clockActivelyAdvancing ? 'pause' : 'play';
  }
  return prevPlaying || clockActivelyAdvancing ? 'pause' : 'play';
}
