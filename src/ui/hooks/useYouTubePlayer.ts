import { useCallback, useEffect, useRef, useState } from 'react';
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
  const loadedVideoIdRef = useRef<string | null>(null);
  const activeClipRef = useRef<ActiveClip | null>(null);
  const clipGuardRef = useRef<{ startTime: number; startedAt: number; reachedClip: boolean } | null>(
    null
  );
  const pendingSeekRef = useRef<{ seconds: number; shouldPlay: boolean } | null>(null);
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
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [playbackRate, setPlaybackRateState] = useState(1);
  const playbackRateRef = useRef(1);
  const lastYtTimeRef = useRef(0);
  const lastSyncPerfRef = useRef(0);
  const lastEmittedTimeRef = useRef(-1);
  const [volume, setVolumeState] = useState(100);
  const volumeRef = useRef(100);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const destroyPlayer = useCallback(() => {
    try {
      playerRef.current?.destroy();
    } catch {
      // ignore
    }
    playerRef.current = null;
    loadedVideoIdRef.current = null;
    isReadyRef.current = false;
    setIsReady(false);
    setIsPlaying(false);
    setDuration(0);
  }, []);

  useEffect(() => {
    if (!videoId || !containerRef.current) {
      if (!videoId && playerRef.current) {
        destroyPlayer();
      }
      return;
    }

    let cancelled = false;

    async function setup() {
      try {
        setErrorMsg(null);
        const YT = await loadYouTubeIframeAPI();
        if (cancelled || !containerRef.current) return;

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
            playerRef.current.loadVideoById(videoId!, pending.seconds);
            applyPlayerAudio(playerRef.current, volumeRef.current);
            playerRef.current.playVideo();
            setCurrentTime(pending.seconds);
          } else {
            playerRef.current.cueVideoById(videoId!, 0);
            applyPlayerAudio(playerRef.current, volumeRef.current);
            setCurrentTime(0);
          }
          return;
        }

        if (playerRef.current) return;

        loadedVideoIdRef.current = videoId;
        isReadyRef.current = false;
        setIsReady(false);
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
              if (cancelled) return;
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
                  stopTts();
                  e.target.loadVideoById(latestId, pending.seconds);
                  e.target.playVideo();
                } else {
                  e.target.cueVideoById(latestId, 0);
                }
                return;
              }

              setDuration(e.target.getDuration() || 0);
              if (pending) {
                pendingSeekRef.current = null;
                e.target.seekTo(pending.seconds, true);
                if (pending.shouldPlay) {
                  stopTts();
                  applyPlayerAudio(e.target, volumeRef.current);
                  e.target.playVideo();
                }
              }
            },
            onStateChange: (e) => {
              if (cancelled) return;
              const playing = e.data === YT.PlayerState.PLAYING;
              setIsPlaying(playing);
              try {
                const t = e.target.getCurrentTime();
                if (typeof t === 'number' && !Number.isNaN(t)) {
                  lastYtTimeRef.current = t;
                  lastSyncPerfRef.current = performance.now();
                  lastEmittedTimeRef.current = t;
                  setCurrentTime(t);
                }
              } catch {
                // ignore
              }
              if (playing) {
                pendingSeekRef.current = null;
                endedEmittedRef.current = false;
                stopTts();
                applyPlayerAudio(e.target, volumeRef.current);
                setDuration(e.target.getDuration() || 0);
              }
              if (e.data === YT.PlayerState.CUED && pendingSeekRef.current?.shouldPlay) {
                const pending = pendingSeekRef.current;
                pendingSeekRef.current = null;
                try {
                  if (pending.seconds > 0) {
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
              if (cancelled) return;
              setErrorMsg(mapYouTubeErrorCode(e.data));
              setIsPlaying(false);
              onErrorRef.current?.(e.data);
            },
          },
        });
      } catch (err) {
        if (!cancelled) {
          setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat YouTube player.');
        }
      }
    }

    void setup();

    return () => {
      cancelled = true;
    };
  }, [videoId, reloadNonce, destroyPlayer]);

  // Smooth ~30fps clock interpolation locked to live player state between YouTube infoDelivery ticks
  useEffect(() => {
    if (!videoId) return;
    const interval = window.setInterval(() => {
      const p = playerRef.current;
      if (!p) return;
      try {
        const ytTime = p.getCurrentTime();
        const now = performance.now();
        const rawState = p.getPlayerState?.();
        const actuallyPlaying = rawState === 1 || (rawState === undefined && isPlaying);
        let effectiveTime = ytTime;

        if (typeof ytTime === 'number' && !Number.isNaN(ytTime)) {
          if (Math.abs(ytTime - lastYtTimeRef.current) > 0.005 || !actuallyPlaying) {
            lastYtTimeRef.current = ytTime;
            lastSyncPerfRef.current = now;
            effectiveTime = ytTime;
          } else if (actuallyPlaying && lastSyncPerfRef.current > 0) {
            const elapsedSec = (now - lastSyncPerfRef.current) / 1000;
            effectiveTime = ytTime + Math.min(1.0, elapsedSec) * playbackRateRef.current;
          }

          if (Math.abs(effectiveTime - lastEmittedTimeRef.current) > 0.008) {
            lastEmittedTimeRef.current = effectiveTime;
            setCurrentTime(effectiveTime);
          }

          const clip = activeClipRef.current;
          if (clip && actuallyPlaying) {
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
                lastYtTimeRef.current = clip.startTime;
                lastSyncPerfRef.current = now;
                clipGuardRef.current = {
                  startTime: clip.startTime,
                  startedAt: now,
                  reachedClip: false,
                };
                p.seekTo(clip.startTime, true);
              } else {
                p.pauseVideo();
                activeClipRef.current = null;
                clipGuardRef.current = null;
              }
            }
          }
        }
        const dur = p.getDuration();
        if (typeof dur === 'number' && dur > 0) {
          setDuration(dur);
        }
        // Safety net if YouTube misses onStateChange(ENDED) on mobile/background tabs
        if (
          rawState === 0 &&
          !activeClipRef.current &&
          !endedEmittedRef.current &&
          loadedVideoIdRef.current === videoId
        ) {
          endedEmittedRef.current = true;
          onEndedRef.current?.();
        }
      } catch {
        // Player may be transitioning
      }
    }, 33);

    return () => window.clearInterval(interval);
  }, [videoId, isPlaying]);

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
        setIsPlaying(false);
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
          lastYtTimeRef.current = 0;
          lastSyncPerfRef.current = performance.now();
          lastEmittedTimeRef.current = 0;
          setCurrentTime(0);
          try {
            playerRef.current.seekTo(0, true);
          } catch {
            // ignore
          }
        }
        if (autoPlay) {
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
        setIsPlaying(false);
        setDuration(0);
        lastYtTimeRef.current = 0;
        lastSyncPerfRef.current = performance.now();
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
      setIsPlaying(false);
      lastEmittedTimeRef.current = 0;
      setCurrentTime(0);
      setVideoId(nextVideoId);
    },
    [destroyPlayer]
  );

  const play = useCallback(() => {
    stopTts();
    activeClipRef.current = null;
    clipGuardRef.current = null;
    if (!isReady) {
      pendingSeekRef.current = { seconds: currentTime, shouldPlay: true };
      return;
    }
    applyPlayerAudio(playerRef.current, volumeRef.current);
    playerRef.current?.playVideo();
  }, [isReady, currentTime]);

  const pause = useCallback(() => {
    activeClipRef.current = null;
    clipGuardRef.current = null;
    pendingSeekRef.current = null;
    playerRef.current?.pauseVideo();
  }, []);

  const togglePlay = useCallback(() => {
    if (isPlaying) pause();
    else play();
  }, [isPlaying, pause, play]);

  const seekTo = useCallback(
    (seconds: number, shouldPlay = true) => {
      const clamped = Math.max(0, seconds);
      lastYtTimeRef.current = clamped;
      lastSyncPerfRef.current = performance.now();
      lastEmittedTimeRef.current = clamped;
      setCurrentTime(clamped);
      if (!isReady || !playerRef.current) {
        pendingSeekRef.current = { seconds: clamped, shouldPlay };
        return;
      }
      playerRef.current.seekTo(clamped, true);
      if (shouldPlay) {
        stopTts();
        applyPlayerAudio(playerRef.current, volumeRef.current);
        playerRef.current.playVideo();
      }
    },
    [isReady]
  );

  const playClip = useCallback(
    (startTime: number, endTime: number, loop = false, targetVideoId?: string) => {
      stopTts();
      const paddedStart = Math.max(0, startTime);
      const paddedEnd = Math.max(paddedStart + 0.8, endTime + 0.1);
      const now = performance.now();
      lastYtTimeRef.current = paddedStart;
      lastSyncPerfRef.current = now;
      clipGuardRef.current = { startTime: paddedStart, startedAt: now, reachedClip: false };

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
    [isReady]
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
