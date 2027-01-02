import { useEffect, useRef } from 'react';
import { updateAndroidMediaState } from '../../core/platform/tauriBridge';
import type { Song } from '../../core/types';

interface UseMediaSessionOptions {
  song: Song | null;
  videoId: string | null;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  playbackRate: number;
  isFavorite?: boolean;
  repeatEnabled?: boolean;
  canPrev: boolean;
  canNext: boolean;
  onPlay: () => void;
  onPause: () => void;
  onSeekTo: (seconds: number, shouldPlay?: boolean) => void;
  onPrev?: () => void;
  onNext?: () => void;
  onToggleFavorite?: () => void;
  onToggleRepeat?: () => void;
}

const DEFAULT_SEEK_OFFSET_SEC = 10;

function isMediaSessionSupported(): boolean {
  return typeof navigator !== 'undefined' && 'mediaSession' in navigator;
}

function getPrimaryArtworkUrl(song: Song | null, videoId: string | null): string {
  if (!videoId || videoId.startsWith('demo_')) return '';
  if (song?.thumbnailUrl && /^https?:\/\//i.test(song.thumbnailUrl)) {
    return song.thumbnailUrl;
  }
  return `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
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
 * Integrates Cadence playback with both the browser OS Media Session API and the
 * native Android MediaSession/MediaStyle service (live seekbar, artwork, lockscreen controls).
 */
export function useMediaSession({
  song,
  videoId,
  isPlaying,
  currentTime,
  duration,
  playbackRate,
  isFavorite = false,
  repeatEnabled = false,
  canPrev,
  canNext,
  onPlay,
  onPause,
  onSeekTo,
  onPrev,
  onNext,
  onToggleFavorite,
  onToggleRepeat,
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
    onToggleFavorite,
    onToggleRepeat,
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
    onToggleFavorite,
    onToggleRepeat,
  };

  const lastPositionPushRef = useRef(0);
  const lastAndroidSyncRef = useRef({ wallMs: 0, posSec: 0, sig: '' });
  const active = Boolean(videoId && !videoId.startsWith('demo_'));
  const effectiveDuration =
    Number.isFinite(duration) && duration > 0
      ? duration
      : Number.isFinite(song?.sourceDuration) && (song?.sourceDuration ?? 0) > 0
        ? song!.sourceDuration!
        : 0;
  const artworkUrl = getPrimaryArtworkUrl(song, videoId);
  const safeRate = playbackRate > 0 ? playbackRate : 1;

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

  // Sync playback state with browser MediaSession
  useEffect(() => {
    if (!isMediaSessionSupported() || !active) return;
    try {
      navigator.mediaSession.playbackState = isPlaying ? 'playing' : 'paused';
    } catch {
      // ignore
    }
  }, [active, isPlaying]);

  // Sync full native Android MediaSession + MediaStyle card (metadata, artwork, live seekbar, custom actions)
  useEffect(() => {
    const title = song?.title || 'Cadence';
    const artist = song?.artist || 'YouTube Music';
    const durRounded = Math.round(effectiveDuration);
    const sig = `${active}|${isPlaying}|${song?.id ?? ''}|${title}|${artist}|${artworkUrl}|${durRounded}|${safeRate}|${isFavorite}|${repeatEnabled}|${canPrev}|${canNext}`;

    const nowWall = performance.now();
    const prev = lastAndroidSyncRef.current;
    const elapsedWallSec = (nowWall - prev.wallMs) / 1000;
    const expectedPosSec = isPlaying ? prev.posSec + elapsedWallSec * safeRate : prev.posSec;
    const posJumped = Math.abs(currentTime - expectedPosSec) > 2.2;
    const driftRefreshDue = isPlaying && nowWall - prev.wallMs >= 12_000;

    if (prev.sig === sig && !posJumped && !driftRefreshDue) {
      return;
    }

    lastAndroidSyncRef.current = { wallMs: nowWall, posSec: currentTime, sig };

    updateAndroidMediaState({
      active,
      playing: Boolean(active && isPlaying),
      title,
      artist,
      artworkUrl,
      positionMs: Math.round(Math.max(0, currentTime) * 1000),
      durationMs: Math.round(Math.max(0, effectiveDuration) * 1000),
      playbackRate: safeRate,
      isFavorite: Boolean(isFavorite),
      repeatEnabled: Boolean(repeatEnabled),
      canPrev: Boolean(canPrev || onPrev),
      canNext: Boolean(canNext && onNext),
    });
  }, [
    active,
    isPlaying,
    song?.id,
    song?.title,
    song?.artist,
    artworkUrl,
    currentTime,
    effectiveDuration,
    safeRate,
    isFavorite,
    repeatEnabled,
    canPrev,
    canNext,
    Boolean(onPrev),
    Boolean(onNext),
  ]);

  // Receive lockscreen / system media card controls from Android CadenceMediaService
  useEffect(() => {
    if (typeof window === 'undefined') return;
    window.__cadenceMediaControl = (cmd, value) => {
      const s = stateRef.current;
      if (cmd === 'play') s.onPlay();
      else if (cmd === 'pause') s.onPause();
      else if (cmd === 'toggle') {
        if (s.isPlaying) s.onPause();
        else s.onPlay();
      } else if (cmd === 'next' && s.canNext) {
        s.onNext?.();
      } else if (cmd === 'prev') {
        if (s.currentTime > 3.5 || !s.canPrev || !s.onPrev) {
          s.onSeekTo(0, s.isPlaying);
        } else {
          s.onPrev();
        }
      } else if (cmd === 'seek' && typeof value === 'number' && Number.isFinite(value)) {
        s.onSeekTo(Math.max(0, value), s.isPlaying);
      } else if (cmd === 'favorite') {
        s.onToggleFavorite?.();
      } else if (cmd === 'repeat') {
        s.onToggleRepeat?.();
      }
    };
    return () => {
      delete window.__cadenceMediaControl;
    };
  }, []);

  // Register OS/notification media action handlers for Web / PWA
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
    safeSet('previoustrack', () => {
      const s = stateRef.current;
      if (s.currentTime > 3.5 || !s.canPrev || !s.onPrev) {
        s.onSeekTo(0, s.isPlaying);
      } else {
        s.onPrev();
      }
    });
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

  // Throttled position state sync so progress bar stays accurate on Web lock screen / media widget
  useEffect(() => {
    if (!isMediaSessionSupported() || !active) return;
    if (typeof navigator.mediaSession.setPositionState !== 'function') return;
    if (!Number.isFinite(effectiveDuration) || effectiveDuration <= 0) return;

    const now = performance.now();
    if (now - lastPositionPushRef.current < 900 && isPlaying) return;
    lastPositionPushRef.current = now;

    try {
      navigator.mediaSession.setPositionState({
        duration: effectiveDuration,
        playbackRate: safeRate,
        position: Math.min(effectiveDuration, Math.max(0, currentTime)),
      });
    } catch {
      // ignore invalid timing edge cases during track transitions
    }
  }, [active, currentTime, effectiveDuration, safeRate, isPlaying]);
}
