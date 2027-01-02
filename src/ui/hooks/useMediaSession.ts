import { useEffect, useRef } from 'react';
import { setAndroidMediaPlaybackState } from '../../core/platform/tauriBridge';
import type { Song } from '../../core/types';

interface UseMediaSessionOptions {
  song: Song | null;
  videoId: string | null;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  playbackRate: number;
  canPrev: boolean;
  canNext: boolean;
  onPlay: () => void;
  onPause: () => void;
  onSeekTo: (seconds: number, shouldPlay?: boolean) => void;
  onPrev?: () => void;
  onNext?: () => void;
}

const DEFAULT_SEEK_OFFSET_SEC = 10;

function isMediaSessionSupported(): boolean {
  return typeof navigator !== 'undefined' && 'mediaSession' in navigator;
}

function buildArtwork(song: Song | null, videoId: string): MediaImage[] {
  const images: MediaImage[] = [];
  if (song?.thumbnailUrl) {
    images.push({ src: song.thumbnailUrl });
  }
  if (!videoId.startsWith('demo_')) {
    const hq = `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
    const mq = `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`;
    if (!song?.thumbnailUrl || !song.thumbnailUrl.includes(hq)) {
      images.push({ src: hq, sizes: '480x360', type: 'image/jpeg' });
    }
    images.push({ src: mq, sizes: '320x180', type: 'image/jpeg' });
  }
  return images;
}

/**
 * Integrates Cadence playback with the browser/OS Media Session API so metadata
 * and play/pause/seek/track controls stay available outside the app window.
 */
export function useMediaSession({
  song,
  videoId,
  isPlaying,
  currentTime,
  duration,
  playbackRate,
  canPrev,
  canNext,
  onPlay,
  onPause,
  onSeekTo,
  onPrev,
  onNext,
}: UseMediaSessionOptions): void {
  const stateRef = useRef({
    currentTime,
    duration,
    isPlaying,
    canPrev,
    canNext,
    onPlay,
    onPause,
    onSeekTo,
    onPrev,
    onNext,
  });
  stateRef.current = {
    currentTime,
    duration,
    isPlaying,
    canPrev,
    canNext,
    onPlay,
    onPause,
    onSeekTo,
    onPrev,
    onNext,
  };

  const lastPositionPushRef = useRef(0);
  const active = Boolean(videoId && !videoId.startsWith('demo_'));

  // Sync metadata (title, artist, artwork) whenever active song/video changes
  useEffect(() => {
    if (!isMediaSessionSupported()) return;
    const ms = navigator.mediaSession;

    if (!active || !videoId) {
      ms.metadata = null;
      ms.playbackState = 'none';
      return;
    }

    try {
      ms.metadata = new MediaMetadata({
        title: song?.title || 'Cadence',
        artist: song?.artist || 'YouTube',
        album: 'Cadence',
        artwork: buildArtwork(song, videoId),
      });
    } catch {
      // Ignore browsers with partial MediaMetadata support
    }
  }, [active, videoId, song?.id, song?.title, song?.artist, song?.thumbnailUrl]);

  // Sync playback state with browser MediaSession + Android Foreground Media Service
  useEffect(() => {
    setAndroidMediaPlaybackState(
      Boolean(active && isPlaying),
      song?.title || 'Cadence',
      song?.artist || 'YouTube Music'
    );
    if (!isMediaSessionSupported() || !active) return;
    try {
      navigator.mediaSession.playbackState = isPlaying ? 'playing' : 'paused';
    } catch {
      // ignore
    }
  }, [active, isPlaying, song?.title, song?.artist]);

  // Receive lockscreen / notification transport controls from Android CadenceMediaService
  useEffect(() => {
    if (typeof window === 'undefined') return;
    window.__cadenceMediaControl = (cmd) => {
      if (cmd === 'play') stateRef.current.onPlay();
      else if (cmd === 'pause') stateRef.current.onPause();
      else if (cmd === 'toggle') {
        if (stateRef.current.isPlaying) stateRef.current.onPause();
        else stateRef.current.onPlay();
      } else if (cmd === 'next' && stateRef.current.canNext) {
        stateRef.current.onNext?.();
      } else if (cmd === 'prev' && stateRef.current.canPrev) {
        stateRef.current.onPrev?.();
      }
    };
    return () => {
      delete window.__cadenceMediaControl;
    };
  }, []);

  // Register OS/notification media action handlers
  useEffect(() => {
    if (!isMediaSessionSupported() || !active) return;
    const ms = navigator.mediaSession;

    const safeSet = (
      action: MediaSessionAction,
      handler: MediaSessionActionHandler | null
    ) => {
      try {
        ms.setActionHandler(action, handler);
      } catch {
        // Unsupported action in this browser
      }
    };

    safeSet('play', () => stateRef.current.onPlay());
    safeSet('pause', () => stateRef.current.onPause());
    safeSet('stop', () => stateRef.current.onPause());
    safeSet('seekto', (details) => {
      if (typeof details.seekTime === 'number' && !Number.isNaN(details.seekTime)) {
        stateRef.current.onSeekTo(details.seekTime, stateRef.current.isPlaying);
      }
    });
    safeSet('seekbackward', (details) => {
      const offset = details.seekOffset || DEFAULT_SEEK_OFFSET_SEC;
      stateRef.current.onSeekTo(
        Math.max(0, stateRef.current.currentTime - offset),
        stateRef.current.isPlaying
      );
    });
    safeSet('seekforward', (details) => {
      const offset = details.seekOffset || DEFAULT_SEEK_OFFSET_SEC;
      const maxTime =
        stateRef.current.duration > 0 ? stateRef.current.duration : Number.MAX_SAFE_INTEGER;
      stateRef.current.onSeekTo(
        Math.min(maxTime, stateRef.current.currentTime + offset),
        stateRef.current.isPlaying
      );
    });
    safeSet(
      'previoustrack',
      canPrev && onPrev ? () => stateRef.current.onPrev?.() : null
    );
    safeSet(
      'nexttrack',
      canNext && onNext ? () => stateRef.current.onNext?.() : null
    );

    return () => {
      safeSet('play', null);
      safeSet('pause', null);
      safeSet('stop', null);
      safeSet('seekto', null);
      safeSet('seekbackward', null);
      safeSet('seekforward', null);
      safeSet('previoustrack', null);
      safeSet('nexttrack', null);
    };
  }, [active, canPrev, canNext, Boolean(onPrev), Boolean(onNext)]);

  // Throttled position state sync so progress bar stays accurate on lock screen / media widget
  useEffect(() => {
    if (!isMediaSessionSupported() || !active) return;
    if (typeof navigator.mediaSession.setPositionState !== 'function') return;
    if (!Number.isFinite(duration) || duration <= 0) return;

    const now = performance.now();
    if (now - lastPositionPushRef.current < 900 && isPlaying) return;
    lastPositionPushRef.current = now;

    try {
      navigator.mediaSession.setPositionState({
        duration,
        playbackRate: playbackRate > 0 ? playbackRate : 1,
        position: Math.min(duration, Math.max(0, currentTime)),
      });
    } catch {
      // ignore invalid timing edge cases during track transitions
    }
  }, [active, currentTime, duration, playbackRate, isPlaying]);
}
