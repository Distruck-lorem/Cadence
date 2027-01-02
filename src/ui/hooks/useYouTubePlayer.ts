import { useCallback, useEffect, useRef, useState } from 'react';
import {
  createPlaybackClockTracker,
  resolveTogglePlayAction,
  resolveYouTubePlayingState,
  updatePlaybackClockTracker,
  YT_PLAYER_STATE,
  type PlaybackClockTracker,
  type PlaybackIntent,
} from '../../core/player/playbackState';
import {
  loadYouTubeIframeAPI,
  mapYouTubeErrorCode,
  type YTPlayerInstance,
} from '../../core/player/youtube';
import { stopTts } from '../../core/tts/ttsService';

export interface ActiveClip {
  startTime: number;
  endTime: number;
  loop?: boolean;
}

function applyPlayerAudio(target: YTPlayerInstance | null, vol: number): void {
  if (!target) return;
  try {
    if (vol <= 0) {
      target.mute();
      target.setVolume(0);
    } else {
      target.unMute();
      target.setVolume(vol);
    }
  } catch {
    // ignore transitioning player errors
  }
}

export function useYouTubePlayer(options?: {
  onEnded?: () => void;
  onError?: (code: number) => void;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const playerRef = useRef<YTPlayerInstance | null>(null);
  // Generation token tied to the YT.Player instance itself (NOT per-videoId effect cleanup)
  // so reusing the iframe across songs never disables onStateChange / onReady / onError.
  const playerGenRef = useRef(0);
  const loadedVideoIdRef = useRef<string | null>(null);
  const activeClipRef = useRef<ActiveClip | null>(null);
  const clipGuardRef = useRef<{ startTime: number; startedAt: number; reachedClip: boolean } | null>(
    null
  );
  const pendingSeekRef = useRef<{ seconds: number; shouldPlay: boolean } | null>(null);
  const pendingIntentRef = useRef<PlaybackIntent | null>(null);
  const endedEmittedRef = useRef(false);
  const onEndedRef = useRef<(() => void) | undefined>(options?.onEnded);
  onEndedRef.current = options?.onEnded;
  const onErrorRef = useRef<((code: number) => void) | undefined>(options?.onError);
  onErrorRef.current = options?.onError;

  const [videoId, setVideoId] = useState<string | null>(null);
  const videoIdRef = useRef<string | null>(null);
  videoIdRef.current = videoId;
  const [reloadNonce, setReloadNonce] = useState(0);
  const [isReady, setIsReady] = useState(false);
  const isReadyRef = useRef(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const isPlayingRef = useRef(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [playbackRate, setPlaybackRateState] = useState(1);
  const playbackRateRef = useRef(1);
  const lastYtTimeRef = useRef(0);
  const lastSyncPerfRef = useRef(0);
  const lastEmittedTimeRef = useRef(-1);
  const lastUnmuteCheckRef = useRef(0);
  const clockTrackerRef = useRef<PlaybackClockTracker>(createPlaybackClockTracker(0, 0));
  const [volume, setVolumeState] = useState(100);
  const volumeRef = useRef(100);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const commitIsPlaying = useCallback((next: boolean) => {
    if (isPlayingRef.current === next) return;
    isPlayingRef.current = next;
    setIsPlaying(next);
  }, []);

  const resetClockAnchor = useCallback((seconds: number) => {
    const now = performance.now();
    lastYtTimeRef.current = seconds;
    lastSyncPerfRef.current = now;
    clockTrackerRef.current = createPlaybackClockTracker(seconds, now);
  }, []);

  const handlePlayingEdge = useCallback((target: YTPlayerInstance) => {
    pendingSeekRef.current = null;
    endedEmittedRef.current = false;
    stopTts();
    applyPlayerAudio(target, volumeRef.current);
    // Re-apply unMute once more after 350ms to catch Android WebView's async audio-track attach
    window.setTimeout(() => {
      if (playerRef.current === target && isPlayingRef.current && volumeRef.current > 0) {
        applyPlayerAudio(target, volumeRef.current);
      }
    }, 350);
    try {
      const dur = target.getDuration();
      if (typeof dur === 'number' && dur > 0) {
        setDuration(dur);
      }
    } catch {
      // ignore
    }
  }, []);

  const reconcileFromPlayer = useCallback(
    (target: YTPlayerInstance | null, explicitState?: number, fromStateEvent = false) => {
      if (!target) return;
      try {
        const now = performance.now();
        const rawState = explicitState !== undefined ? explicitState : target.getPlayerState?.();
        const ytTime = target.getCurrentTime?.();

        if (typeof ytTime === 'number' && !Number.isNaN(ytTime)) {
          clockTrackerRef.current = updatePlaybackClockTracker(
            clockTrackerRef.current,
            ytTime,
            now,
            rawState,
            playbackRateRef.current
          );
        }

        const wasPlaying = isPlayingRef.current;
        const resolved = resolveYouTubePlayingState({
          rawState,
          prevPlaying: wasPlaying,
          nowMs: now,
          tracker: clockTrackerRef.current,
          pendingIntent: pendingIntentRef.current,
          fromStateEvent,
        });

        pendingIntentRef.current = resolved.nextIntent;
        commitIsPlaying(resolved.isPlaying);

        if (!wasPlaying && resolved.isPlaying) {
          handlePlayingEdge(target);
        } else if (
          resolved.isPlaying &&
          volumeRef.current > 0 &&
          now - lastUnmuteCheckRef.current >= 1000
        ) {
          lastUnmuteCheckRef.current = now;
          try {
            const muted = target.isMuted?.() === true;
            const vol = typeof target.getVolume === 'function' ? target.getVolume() : volumeRef.current;
            if (muted || vol === 0) {
              applyPlayerAudio(target, volumeRef.current);
            }
          } catch {
            // ignore
          }
        }

        if (typeof ytTime === 'number' && !Number.isNaN(ytTime)) {
          let effectiveTime = ytTime;
          if (Math.abs(ytTime - lastYtTimeRef.current) > 0.005 || !resolved.isPlaying) {
            lastYtTimeRef.current = ytTime;
            lastSyncPerfRef.current = now;
            effectiveTime = ytTime;
          } else if (resolved.isPlaying && lastSyncPerfRef.current > 0) {
            const elapsedSec = (now - lastSyncPerfRef.current) / 1000;
            effectiveTime = ytTime + Math.min(1.0, elapsedSec) * playbackRateRef.current;
          }

          if (Math.abs(effectiveTime - lastEmittedTimeRef.current) > 0.008) {
            lastEmittedTimeRef.current = effectiveTime;
            setCurrentTime(effectiveTime);
          }

          const clip = activeClipRef.current;
          if (clip && resolved.isPlaying) {
            const guard = clipGuardRef.current;
            let readyToCheckEnd = true;
            if (guard && !guard.reachedClip) {
              if (ytTime >= guard.startTime - 1.0 && ytTime < clip.endTime - 0.15) {
                guard.reachedClip = true;
              } else if (now - guard.startedAt < 2500) {
                readyToCheckEnd = false;
              } else {
                guard.reachedClip = true;
              }
            }

            if (readyToCheckEnd && effectiveTime >= clip.endTime) {
              if (clip.loop) {
                resetClockAnchor(clip.startTime);
                clipGuardRef.current = {
                  startTime: clip.startTime,
                  startedAt: now,
                  reachedClip: false,
                };
                target.seekTo(clip.startTime, true);
              } else {
                pendingIntentRef.current = { target: 'pause', issuedAtMs: now };
                commitIsPlaying(false);
                target.pauseVideo();
                activeClipRef.current = null;
                clipGuardRef.current = null;
              }
            }
          }
        }

        const dur = target.getDuration?.();
        if (typeof dur === 'number' && dur > 0) {
          setDuration(dur);
        }

        // Safety net if YouTube misses onStateChange(ENDED) on mobile/background tabs
        if (
          rawState === YT_PLAYER_STATE.ENDED &&
          !activeClipRef.current &&
          !endedEmittedRef.current &&
          loadedVideoIdRef.current === videoIdRef.current
        ) {
          endedEmittedRef.current = true;
          onEndedRef.current?.();
        }
      } catch {
        // Player may be transitioning
      }
    },
    [commitIsPlaying, handlePlayingEdge, resetClockAnchor]
  );

  const destroyPlayer = useCallback(() => {
    playerGenRef.current += 1;
    try {
      playerRef.current?.destroy();
    } catch {
      // ignore
    }
    playerRef.current = null;
    loadedVideoIdRef.current = null;
    pendingIntentRef.current = null;
    isReadyRef.current = false;
    setIsReady(false);
    commitIsPlaying(false);
    setDuration(0);
    resetClockAnchor(0);
  }, [commitIsPlaying, resetClockAnchor]);

  useEffect(() => {
    if (!videoId || !containerRef.current) {
      if (!videoId && playerRef.current) {
        destroyPlayer();
      }
      return;
    }

    let setupAborted = false;

    async function setup() {
      try {
        setErrorMsg(null);
        const YT = await loadYouTubeIframeAPI();
        if (setupAborted || !containerRef.current) return;

        // If playerRef exists, check if its iframe is still attached inside containerRef
        const hasAttachedIframe = Boolean(containerRef.current.querySelector('iframe'));
        if (playerRef.current && !hasAttachedIframe) {
          destroyPlayer();
        }

        if (playerRef.current && loadedVideoIdRef.current !== videoId) {
          if (!isReadyRef.current) {
            // Player is still initializing; onReady will pick up videoIdRef.current cleanly
            return;
          }
          loadedVideoIdRef.current = videoId;
          endedEmittedRef.current = false;
          const pending = pendingSeekRef.current;
          if (pending?.shouldPlay) {
            pendingIntentRef.current = { target: 'play', issuedAtMs: performance.now() };
            resetClockAnchor(pending.seconds);
            playerRef.current.loadVideoById(videoId!, pending.seconds);
            applyPlayerAudio(playerRef.current, volumeRef.current);
            playerRef.current.playVideo();
            lastEmittedTimeRef.current = pending.seconds;
            setCurrentTime(pending.seconds);
          } else {
            pendingIntentRef.current = null;
            resetClockAnchor(0);
            playerRef.current.cueVideoById(videoId!, 0);
            applyPlayerAudio(playerRef.current, volumeRef.current);
            lastEmittedTimeRef.current = 0;
            setCurrentTime(0);
          }
          return;
        }

        if (playerRef.current) return;

        loadedVideoIdRef.current = videoId;
        isReadyRef.current = false;
        setIsReady(false);
        const myGen = ++playerGenRef.current;
        const mountEl = document.createElement('div');
        containerRef.current.innerHTML = '';
        containerRef.current.appendChild(mountEl);

        playerRef.current = new YT.Player(mountEl, {
          width: '100%',
          height: '100%',
          videoId: videoId!,
          playerVars: {
            playsinline: 1,
            rel: 0,
            modestbranding: 1,
            origin: window.location.origin,
          },
          events: {
            onReady: (e) => {
              if (playerGenRef.current !== myGen) return;
              isReadyRef.current = true;
              setIsReady(true);
              applyPlayerAudio(e.target, volumeRef.current);

              // If videoId changed while YT.Player was initializing, load the latest video now
              const latestId = videoIdRef.current;
              const pending = pendingSeekRef.current;
              if (latestId && latestId !== loadedVideoIdRef.current) {
                loadedVideoIdRef.current = latestId;
                endedEmittedRef.current = false;
                if (pending?.shouldPlay) {
                  pendingIntentRef.current = { target: 'play', issuedAtMs: performance.now() };
                  resetClockAnchor(pending.seconds);
                  stopTts();
                  e.target.loadVideoById(latestId, pending.seconds);
                  e.target.playVideo();
                } else {
                  pendingIntentRef.current = null;
                  resetClockAnchor(0);
                  e.target.cueVideoById(latestId, 0);
                }
                return;
              }

              setDuration(e.target.getDuration() || 0);
              if (pending) {
                pendingSeekRef.current = null;
                resetClockAnchor(pending.seconds);
                e.target.seekTo(pending.seconds, true);
                if (pending.shouldPlay) {
                  pendingIntentRef.current = { target: 'play', issuedAtMs: performance.now() };
                  stopTts();
                  applyPlayerAudio(e.target, volumeRef.current);
                  e.target.playVideo();
                }
              }
              reconcileFromPlayer(e.target);
            },
            onStateChange: (e) => {
              if (playerGenRef.current !== myGen) return;
              if (e.data === YT.PlayerState.PAUSED || e.data === YT.PlayerState.ENDED) {
                clockTrackerRef.current = {
                  ...clockTrackerRef.current,
                  advancingStreak: 0,
                };
              }
              reconcileFromPlayer(e.target, e.data, true);

              if (e.data === YT.PlayerState.CUED && pendingSeekRef.current?.shouldPlay) {
                const pending = pendingSeekRef.current;
                pendingSeekRef.current = null;
                pendingIntentRef.current = { target: 'play', issuedAtMs: performance.now() };
                try {
                  if (pending.seconds > 0) {
                    resetClockAnchor(pending.seconds);
                    e.target.seekTo(pending.seconds, true);
                  }
                  applyPlayerAudio(e.target, volumeRef.current);
                  e.target.playVideo();
                } catch {
                  // ignore transitioning player errors
                }
              }

              if (e.data === YT.PlayerState.ENDED) {
                const wasClip = Boolean(activeClipRef.current);
                activeClipRef.current = null;
                clipGuardRef.current = null;
                if (!wasClip && !endedEmittedRef.current) {
                  endedEmittedRef.current = true;
                  onEndedRef.current?.();
                }
              }
            },
            onError: (e) => {
              if (playerGenRef.current !== myGen) return;
              setErrorMsg(mapYouTubeErrorCode(e.data));
              pendingIntentRef.current = null;
              commitIsPlaying(false);
              onErrorRef.current?.(e.data);
            },
          },
        });
      } catch (err) {
        if (!setupAborted) {
          setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat YouTube player.');
        }
      }
    }

    void setup();

    return () => {
      setupAborted = true;
    };
  }, [videoId, reloadNonce, destroyPlayer, commitIsPlaying, reconcileFromPlayer, resetClockAnchor]);

  // Smooth ~30fps clock interpolation + authoritative playback state reconciliation
  useEffect(() => {
    if (!videoId) return;
    const interval = window.setInterval(() => {
      reconcileFromPlayer(playerRef.current);
    }, 33);

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        reconcileFromPlayer(playerRef.current);
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    window.addEventListener('focus', handleVisibilityOrFocus);
    window.addEventListener('pageshow', handleVisibilityOrFocus);

    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      window.removeEventListener('focus', handleVisibilityOrFocus);
      window.removeEventListener('pageshow', handleVisibilityOrFocus);
    };
  }, [videoId, reconcileFromPlayer]);

  useEffect(() => {
    return () => {
      destroyPlayer();
    };
  }, [destroyPlayer]);

  const loadVideo = useCallback(
    (nextVideoId: string | null, autoPlay = false, restartIfSame = false) => {
      activeClipRef.current = null;
      clipGuardRef.current = null;
      endedEmittedRef.current = false;
      setErrorMsg(null);

      if (!nextVideoId) {
        pendingSeekRef.current = null;
        pendingIntentRef.current = null;
        commitIsPlaying(false);
        lastEmittedTimeRef.current = 0;
        setCurrentTime(0);
        destroyPlayer();
        setVideoId(null);
        return;
      }

      if (
        nextVideoId === loadedVideoIdRef.current &&
        playerRef.current &&
        containerRef.current?.querySelector('iframe')
      ) {
        pendingSeekRef.current = null;
        if (restartIfSame) {
          resetClockAnchor(0);
          lastEmittedTimeRef.current = 0;
          setCurrentTime(0);
          try {
            playerRef.current.seekTo(0, true);
          } catch {
            // ignore
          }
        }
        if (autoPlay) {
          pendingIntentRef.current = { target: 'play', issuedAtMs: performance.now() };
          stopTts();
          applyPlayerAudio(playerRef.current, volumeRef.current);
          playerRef.current.playVideo();
        }
        return;
      }

      // Switch video synchronously inside the caller's stack (ENDED / tap) so mobile autoplay survives
      if (isReadyRef.current && playerRef.current && containerRef.current?.querySelector('iframe')) {
        loadedVideoIdRef.current = nextVideoId;
        pendingSeekRef.current = autoPlay ? { seconds: 0, shouldPlay: true } : null;
        pendingIntentRef.current = autoPlay
          ? { target: 'play', issuedAtMs: performance.now() }
          : null;
        commitIsPlaying(false);
        setDuration(0);
        resetClockAnchor(0);
        lastEmittedTimeRef.current = 0;
        setCurrentTime(0);
        setVideoId(nextVideoId);
        try {
          if (autoPlay) {
            stopTts();
            playerRef.current.loadVideoById(nextVideoId, 0);
            applyPlayerAudio(playerRef.current, volumeRef.current);
            playerRef.current.playVideo();
          } else {
            playerRef.current.cueVideoById(nextVideoId, 0);
            applyPlayerAudio(playerRef.current, volumeRef.current);
          }
          return;
        } catch {
          // Fall back to effect setup if player is transitioning
        }
      }

      pendingSeekRef.current = autoPlay ? { seconds: 0, shouldPlay: true } : null;
      pendingIntentRef.current = autoPlay
        ? { target: 'play', issuedAtMs: performance.now() }
        : null;
      commitIsPlaying(false);
      resetClockAnchor(0);
      lastEmittedTimeRef.current = 0;
      setCurrentTime(0);
      setVideoId(nextVideoId);
    },
    [commitIsPlaying, destroyPlayer, resetClockAnchor]
  );

  const play = useCallback(() => {
    stopTts();
    activeClipRef.current = null;
    clipGuardRef.current = null;
    pendingIntentRef.current = { target: 'play', issuedAtMs: performance.now() };
    if (!isReadyRef.current || !playerRef.current) {
      pendingSeekRef.current = {
        seconds: Math.max(0, lastEmittedTimeRef.current),
        shouldPlay: true,
      };
      return;
    }
    applyPlayerAudio(playerRef.current, volumeRef.current);
    try {
      playerRef.current.playVideo();
    } catch {
      // ignore transitioning player errors
    }
  }, []);

  const pause = useCallback(() => {
    activeClipRef.current = null;
    clipGuardRef.current = null;
    pendingSeekRef.current = null;
    pendingIntentRef.current = { target: 'pause', issuedAtMs: performance.now() };
    clockTrackerRef.current = {
      ...clockTrackerRef.current,
      advancingStreak: 0,
    };
    commitIsPlaying(false);
    try {
      playerRef.current?.pauseVideo();
    } catch {
      // ignore transitioning player errors
    }
  }, [commitIsPlaying]);

  const togglePlay = useCallback(() => {
    let rawState: number | undefined;
    try {
      rawState = playerRef.current?.getPlayerState?.();
    } catch {
      rawState = undefined;
    }
    const action = resolveTogglePlayAction({
      rawState,
      prevPlaying: isPlayingRef.current,
      nowMs: performance.now(),
      tracker: clockTrackerRef.current,
    });
    if (action === 'pause') pause();
    else play();
  }, [pause, play]);

  const seekTo = useCallback(
    (seconds: number, shouldPlay = true) => {
      const clamped = Math.max(0, seconds);
      resetClockAnchor(clamped);
      lastEmittedTimeRef.current = clamped;
      setCurrentTime(clamped);
      if (!isReadyRef.current || !playerRef.current) {
        pendingSeekRef.current = { seconds: clamped, shouldPlay };
        pendingIntentRef.current = shouldPlay
          ? { target: 'play', issuedAtMs: performance.now() }
          : null;
        return;
      }
      playerRef.current.seekTo(clamped, true);
      if (shouldPlay) {
        pendingIntentRef.current = { target: 'play', issuedAtMs: performance.now() };
        stopTts();
        applyPlayerAudio(playerRef.current, volumeRef.current);
        playerRef.current.playVideo();
      }
    },
    [resetClockAnchor]
  );

  const playClip = useCallback(
    (startTime: number, endTime: number, loop = false, targetVideoId?: string) => {
      stopTts();
      const paddedStart = Math.max(0, startTime);
      const paddedEnd = Math.max(paddedStart + 0.8, endTime + 0.1);
      const now = performance.now();
      resetClockAnchor(paddedStart);
      clipGuardRef.current = { startTime: paddedStart, startedAt: now, reachedClip: false };
      pendingIntentRef.current = { target: 'play', issuedAtMs: now };

      if (targetVideoId && targetVideoId !== loadedVideoIdRef.current) {
        activeClipRef.current = { startTime: paddedStart, endTime: paddedEnd, loop };
        pendingSeekRef.current = { seconds: paddedStart, shouldPlay: true };
        setVideoId(targetVideoId);
        if (isReadyRef.current && playerRef.current && containerRef.current?.querySelector('iframe')) {
          loadedVideoIdRef.current = targetVideoId;
          playerRef.current.loadVideoById(targetVideoId, paddedStart);
          applyPlayerAudio(playerRef.current, volumeRef.current);
          playerRef.current.playVideo();
          pendingSeekRef.current = null;
        }
        return;
      }

      activeClipRef.current = { startTime: paddedStart, endTime: paddedEnd, loop };
      if (!isReadyRef.current || !playerRef.current) {
        pendingSeekRef.current = { seconds: paddedStart, shouldPlay: true };
        return;
      }
      playerRef.current.seekTo(paddedStart, true);
      applyPlayerAudio(playerRef.current, volumeRef.current);
      playerRef.current.playVideo();
      lastEmittedTimeRef.current = paddedStart;
      setCurrentTime(paddedStart);
    },
    [resetClockAnchor]
  );

  const setClipLoop = useCallback((clip: ActiveClip | null) => {
    activeClipRef.current = clip;
    clipGuardRef.current = clip
      ? { startTime: clip.startTime, startedAt: performance.now(), reachedClip: true }
      : null;
  }, []);

  const setPlaybackRate = useCallback((rate: number) => {
    playbackRateRef.current = rate;
    setPlaybackRateState(rate);
    try {
      playerRef.current?.setPlaybackRate(rate);
    } catch {
      // ignore
    }
  }, []);

  const setVolume = useCallback((nextVol: number) => {
    const clamped = Math.min(100, Math.max(0, Math.round(nextVol)));
    volumeRef.current = clamped;
    setVolumeState(clamped);
    applyPlayerAudio(playerRef.current, clamped);
  }, []);

  const retry = useCallback(() => {
    const currentId = videoIdRef.current;
    if (!currentId) return;
    setErrorMsg(null);
    pendingSeekRef.current = { seconds: Math.max(0, lastEmittedTimeRef.current), shouldPlay: true };
    destroyPlayer();
    setReloadNonce((n) => n + 1);
  }, [destroyPlayer]);

  // Keep audio playing seamlessly in background when screen turns off or user switches apps
  useEffect(() => {
    if (typeof document === 'undefined') return;
    let resumeTimer1: number | null = null;
    let resumeTimer2: number | null = null;
    const clearTimers = () => {
      if (resumeTimer1 !== null) {
        window.clearTimeout(resumeTimer1);
        resumeTimer1 = null;
      }
      if (resumeTimer2 !== null) {
        window.clearTimeout(resumeTimer2);
        resumeTimer2 = null;
      }
    };
    const attemptBackgroundResume = () => {
      if (!document.hidden || !playerRef.current) return;
      if (pendingIntentRef.current?.target === 'pause') return;
      try {
        const state = playerRef.current.getPlayerState?.();
        if (state === YT_PLAYER_STATE.PAUSED || state === YT_PLAYER_STATE.CUED) {
          applyPlayerAudio(playerRef.current, volumeRef.current);
          playerRef.current.playVideo();
        } else if (state === YT_PLAYER_STATE.PLAYING && volumeRef.current > 0) {
          applyPlayerAudio(playerRef.current, volumeRef.current);
        }
      } catch {
        // ignore
      }
    };
    const onVisibilityChange = () => {
      clearTimers();
      if (!document.hidden) return;
      const wasPlaying =
        isPlayingRef.current || pendingIntentRef.current?.target === 'play';
      if (!wasPlaying || !playerRef.current) return;

      resumeTimer1 = window.setTimeout(attemptBackgroundResume, 180);
      resumeTimer2 = window.setTimeout(attemptBackgroundResume, 650);
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      clearTimers();
    };
  }, []);

  return {
    containerRef,
    videoId,
    isReady,
    isPlaying,
    currentTime,
    duration,
    playbackRate,
    volume,
    errorMsg,
    loadVideo,
    play,
    pause,
    togglePlay,
    seekTo,
    playClip,
    setClipLoop,
    setPlaybackRate,
    setVolume,
    retry,
  };
}
