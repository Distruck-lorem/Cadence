import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ChevronDown,
  ClipboardPaste,
  Disc3,
  Edit3,
  ExternalLink,
  Globe,
  Heart,
  Layers,
  Loader2,
  Maximize2,
  Minus,
  MoreHorizontal,
  Music2,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { createSingleFlashcard } from '../../core/deck-builder/deckBuilder';
import { getLanguageAdapter, getReadingLabel, getScriptLabel } from '../../core/language/registry';
import { easeAeriScroll } from '../../core/lyrics/aeriAnimation';
import { buildWebLyricsSearchUrls } from '../../core/lyrics/lrclib';
import {
  detectLyricLanguage,
  getLyricPlaybackState,
  parseLyrics,
  retokenizeLines,
  type MelodyPhaseKind,
} from '../../core/lyrics/lrcParser';
import { translateLyricLines } from '../../core/lyrics/translator';
import {
  closeNativeWindow,
  isTauriRuntime,
  minimizeNativeWindow,
  toggleMaximizeNativeWindow,
} from '../../core/platform/tauriBridge';
import {
  computeSeekSeconds,
  formatPlayerTime,
  getSongArtworkUrl,
  type VideoAnchorRect,
} from '../../core/player/studioLayout';
import { saveDeck, saveFlashcard, saveSong } from '../../core/storage/db';
import type {
  AppSettings,
  Deck,
  Flashcard,
  LyricLine,
  Song,
  WordDetail,
} from '../../core/types';
import { DeckBuilderModal } from '../components/DeckBuilderModal';
import { PlayPauseIcon } from '../components/DotMatrixPrimitives';
import { LyricLineRow, type SelectedLineSpan } from '../components/LyricLineRow';
import { LyricsEditorModal } from '../components/LyricsEditorModal';
import { MelodySpectrumVisualizer } from '../components/MelodySpectrumVisualizer';
import { WordInspector } from '../components/WordInspector';
import type { UseAudioGraphReturn } from '../hooks/useAudioGraph';
import type { ActiveClip } from '../hooks/useYouTubePlayer';

interface SongStudioPageProps {
  song: Song;
  decks: Deck[];
  existingCards: Flashcard[];
  settings: AppSettings;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  playbackRate: number;
  volume: number;
  mediaMode: 'song' | 'video';
  onChangeMediaMode: (mode: 'song' | 'video') => void;
  onVideoAnchorChange: (rect: VideoAnchorRect | null) => void;
  onUpdateSettings: (partial: Partial<Omit<AppSettings, 'id'>>) => Promise<void>;
  onSongUpdated: (song: Song) => void;
  onDeckCreated: (deckId: string) => Promise<void>;
  onCardSaved: () => Promise<void>;
  onToggleFavorite: (songId: string) => Promise<void>;
  onSaveToPlaylist: (song: Song) => void;
  isInAnyPlaylist?: boolean;
  playlistQueue?: {
    name: string;
    index: number;
    total: number;
    repeat?: boolean;
    shuffle?: boolean;
    onToggleRepeat?: () => void;
    onToggleShuffle?: () => void;
    onPrev: () => void;
    onNext: () => void;
  } | null;
  onBack: () => void;
  onTogglePlay: () => void;
  onPause: () => void;
  onSeekTo: (seconds: number, shouldPlay?: boolean) => void;
  onSetPlaybackRate: (rate: number) => void;
  onSetVolume: (volume: number) => void;
  onSetClipLoop: (clip: ActiveClip | null) => void;
  audioGraph?: UseAudioGraphReturn;
  fetchingLyrics?: boolean;
}

export const SongStudioPage: React.FC<SongStudioPageProps> = ({
  song,
  decks,
  existingCards,
  settings,
  isPlaying,
  currentTime,
  duration,
  playbackRate,
  volume,
  mediaMode,
  onChangeMediaMode,
  onVideoAnchorChange,
  onUpdateSettings,
  onSongUpdated,
  onDeckCreated,
  onCardSaved,
  onToggleFavorite,
  onSaveToPlaylist,
  isInAnyPlaylist,
  playlistQueue,
  onBack,
  onTogglePlay,
  onPause,
  onSeekTo,
  onSetPlaybackRate,
  onSetVolume,
  onSetClipLoop,
  audioGraph,
  fetchingLyrics = false,
}) => {
  const [selectedWord, setSelectedWord] = useState<string | null>(null);
  const [selectedSpan, setSelectedSpan] = useState<SelectedLineSpan | null>(null);
  const [selectedDetail, setSelectedDetail] = useState<WordDetail | null>(null);
  const [selectedLine, setSelectedLine] = useState<LyricLine | null>(null);
  const [loopLine, setLoopLine] = useState(false);
  const [showDeckModal, setShowDeckModal] = useState(false);
  const [showLyricsModal, setShowLyricsModal] = useState(false);
  const [switchingLang, setSwitchingLang] = useState(false);
  const [lyricsViewMode, setLyricsViewMode] = useState<'all' | 'spotify'>('all');
  const [manualFocusIndex, setManualFocusIndex] = useState(0);
  const [showOptionsPanel, setShowOptionsPanel] = useState(false);
  const [showMobileVolume, setShowMobileVolume] = useState(false);
  const [artworkFailed, setArtworkFailed] = useState(false);
  const [seekingRatio, setSeekingRatio] = useState<number | null>(null);

  const userScrollPauseUntilRef = useRef(0);
  const scrollAnimRafRef = useRef(0);
  const lineRefs = useRef<Record<number, HTMLDivElement | null>>({});
  const lyricsScrollRef = useRef<HTMLDivElement | null>(null);
  const videoAnchorRef = useRef<HTMLDivElement | null>(null);
  const progressBarRef = useRef<HTMLDivElement | null>(null);

  const isTauri = useMemo(() => isTauriRuntime(), []);
  const lang = song.language ?? 'zh';
  const adapter = getLanguageAdapter(lang);
  const readingLabel = getReadingLabel(lang);
  const scriptLabel = getScriptLabel(lang);

  const isDemo = song.videoId.startsWith('demo_');
  const isSynced = song.syncLevel !== 'unsynced' && song.lines.length > 0;
  const syncOffset = song.syncOffset ?? 0;
  const syncedTime = currentTime - syncOffset;

  const artworkUrl = useMemo(
    () => getSongArtworkUrl(song.videoId, song.thumbnailUrl),
    [song.videoId, song.thumbnailUrl]
  );

  useEffect(() => {
    setArtworkFailed(false);
    setManualFocusIndex(0);
    setSelectedWord(null);
    setSelectedSpan(null);
    setSelectedDetail(null);
    setLoopLine(false);
  }, [song.id]);

  // Keep the persistent MiniPlayer anchored cleanly inside our Video stage frame without unmounting
  useEffect(() => {
    if (isDemo || mediaMode !== 'video') {
      onVideoAnchorChange(null);
      return;
    }

    const reportRect = () => {
      const el = videoAnchorRef.current;
      if (!el) {
        onVideoAnchorChange(null);
        return;
      }
      const r = el.getBoundingClientRect();
      if (r.width < 10 || r.height < 10) {
        onVideoAnchorChange(null);
        return;
      }
      onVideoAnchorChange({
        top: r.top,
        left: r.left,
        width: r.width,
        height: r.height,
      });
    };

    reportRect();
    const rafId = window.requestAnimationFrame(reportRect);
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(reportRect) : null;
    if (ro && videoAnchorRef.current) ro.observe(videoAnchorRef.current);
    window.addEventListener('resize', reportRect);
    window.addEventListener('scroll', reportRect, { passive: true });

    return () => {
      window.cancelAnimationFrame(rafId);
      ro?.disconnect();
      window.removeEventListener('resize', reportRect);
      window.removeEventListener('scroll', reportRect);
      onVideoAnchorChange(null);
    };
  }, [isDemo, mediaMode, onVideoAnchorChange, song.id]);

  const playbackState = useMemo(() => {
    if (song.syncLevel === 'unsynced' || isDemo) {
      return {
        activeIndex: -1,
        inMelody: false,
        melodyKind: null,
        nextLineIndex: song.lines.length > 0 ? 0 : -1,
        secondsUntilNext: 0,
        acousticTriggered: false,
      };
    }
    return getLyricPlaybackState(
      song.lines,
      syncedTime,
      song.syncLevel,
      duration,
      audioGraph
        ? {
            isConnected: audioGraph.isConnected,
            isPlaying,
            isAudible: audioGraph.telemetry.isAudible,
            midVocal: audioGraph.telemetry.midVocal,
            vocalQuietSec: audioGraph.telemetry.vocalQuietSec,
          }
        : undefined
    );
  }, [song.lines, song.syncLevel, isDemo, syncedTime, duration, audioGraph, isPlaying]);

  const activeLineIndex = playbackState.activeIndex;

  const lastMelodyRef = useRef<{
    kind: MelodyPhaseKind;
    nextLineIndex: number;
    secondsUntilNext: number;
  }>({
    kind: 'interlude',
    nextLineIndex: 0,
    secondsUntilNext: 0,
  });

  if (playbackState.inMelody) {
    lastMelodyRef.current = {
      kind: playbackState.melodyKind ?? 'interlude',
      nextLineIndex: playbackState.nextLineIndex,
      secondsUntilNext: playbackState.secondsUntilNext,
    };
  }

  const displayMelodyKind = playbackState.inMelody
    ? (playbackState.melodyKind ?? 'interlude')
    : lastMelodyRef.current.kind;
  const displayMelodyNextIdx = playbackState.inMelody
    ? playbackState.nextLineIndex
    : lastMelodyRef.current.nextLineIndex;
  const displaySecondsUntilNext = playbackState.inMelody
    ? playbackState.secondsUntilNext
    : 0;

  // Aeri-inspired eased auto-scroll (cubic-bezier(0.86, 0, 0.2, 1), anchored at ~35% from top)
  useEffect(() => {
    if (lyricsViewMode !== 'all' || activeLineIndex < 0) return;
    if (performance.now() < userScrollPauseUntilRef.current) return;
    const container = lyricsScrollRef.current;
    const el = lineRefs.current[activeLineIndex];
    if (!container || !el) return;

    const anchorRatio = 0.35;
    const maxScroll = Math.max(0, container.scrollHeight - container.clientHeight);
    const targetTop = Math.min(
      maxScroll,
      Math.max(
        0,
        el.offsetTop - container.offsetTop - container.clientHeight * anchorRatio + el.clientHeight * 0.5
      )
    );
    const startTop = container.scrollTop;
    const delta = targetTop - startTop;
    if (Math.abs(delta) < 2) return;

    if (scrollAnimRafRef.current) {
      window.cancelAnimationFrame(scrollAnimRafRef.current);
      scrollAnimRafRef.current = 0;
    }

    const reduceMotion =
      document.documentElement.getAttribute('data-reduce-motion') === 'true';
    if (reduceMotion) {
      container.scrollTop = targetTop;
      return;
    }

    const durationMs = 680;
    const startPerf = performance.now();
    const tick = (now: number) => {
      const p = Math.min(1, (now - startPerf) / durationMs);
      container.scrollTop = startTop + delta * easeAeriScroll(p);
      if (p < 1) {
        scrollAnimRafRef.current = window.requestAnimationFrame(tick);
      } else {
        scrollAnimRafRef.current = 0;
      }
    };
    scrollAnimRafRef.current = window.requestAnimationFrame(tick);

    return () => {
      if (scrollAnimRafRef.current) {
        window.cancelAnimationFrame(scrollAnimRafRef.current);
        scrollAnimRafRef.current = 0;
      }
    };
  }, [activeLineIndex, lyricsViewMode]);

  useEffect(() => {
    if (isDemo) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.code !== 'Space') return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'BUTTON') return;
      e.preventDefault();
      onTogglePlay();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isDemo, onTogglePlay]);

  useEffect(() => {
    if (!loopLine || activeLineIndex < 0 || song.syncLevel === 'unsynced') {
      onSetClipLoop(null);
      return;
    }
    const activeLine = song.lines[activeLineIndex];
    if (activeLine) {
      const start = Math.max(0, activeLine.startTime + syncOffset);
      const end = Math.max(start + 0.8, activeLine.endTime + syncOffset + 0.1);
      onSetClipLoop({
        startTime: start,
        endTime: end,
        loop: true,
      });
    }
  }, [loopLine, activeLineIndex, song.lines, song.syncLevel, syncOffset, onSetClipLoop]);

  const savedTargetsSet = useMemo(
    () => new Set(existingCards.map((c) => c.targetText)),
    [existingCards]
  );

  const handleSelectToken = (word: string, line: LyricLine, span?: SelectedLineSpan) => {
    if (settings.autoPauseOnClick && isPlaying) {
      onPause();
    }
    const detail = adapter.lookupWord(word);
    setSelectedWord(word);
    setSelectedSpan(span ?? null);
    setSelectedLine(line);
    setSelectedDetail(detail);
  };

  const handleInspectSubChar = (ch: string) => {
    const detail = adapter.lookupWord(ch);
    if (detail) {
      setSelectedWord(ch);
      setSelectedSpan(null);
      setSelectedDetail(detail);
    }
  };

  const handleSwitchLanguage = async (nextLang: 'zh' | 'ja') => {
    if (nextLang === lang || switchingLang) return;
    setSwitchingLang(true);
    try {
      const nextAdapter = getLanguageAdapter(nextLang);
      await nextAdapter.init();
      const retokenized = retokenizeLines(song.lines, (t) => nextAdapter.tokenize(t));
      const updated: Song = {
        ...song,
        language: nextLang,
        lines: retokenized.map((l) => ({ ...l, translation: undefined })),
        lastOpenedAt: Date.now(),
      };
      await saveSong(updated);
      setSelectedWord(null);
      setSelectedSpan(null);
      setSelectedDetail(null);
      onSongUpdated(updated);

      const translated = await translateLyricLines(updated.lines, 'id', nextAdapter, nextLang);
      const withTrans: Song = { ...updated, lines: translated };
      await saveSong(withTrans);
      onSongUpdated(withTrans);
    } finally {
      setSwitchingLang(false);
    }
  };

  const focusIndex = useMemo(() => {
    if (song.lines.length === 0) return -1;
    if (song.syncLevel === 'unsynced' || isDemo) {
      return Math.min(Math.max(0, manualFocusIndex), song.lines.length - 1);
    }
    if (activeLineIndex >= 0) return activeLineIndex;
    if (playbackState.nextLineIndex >= 0) return playbackState.nextLineIndex;
    return song.lines.length - 1;
  }, [song.lines.length, song.syncLevel, isDemo, manualFocusIndex, activeLineIndex, playbackState.nextLineIndex]);

  const handleSeekLine = (line: LyricLine) => {
    setManualFocusIndex(line.index);
    if (isDemo || song.syncLevel === 'unsynced') return;
    onSeekTo(Math.max(0, line.startTime + syncOffset), true);
  };

  const handleStepLine = (delta: number) => {
    if (song.lines.length === 0) return;
    const base = focusIndex >= 0 ? focusIndex : 0;
    const nextIdx = Math.min(song.lines.length - 1, Math.max(0, base + delta));
    setManualFocusIndex(nextIdx);
    if (song.syncLevel === 'unsynced' || isDemo) return;
    const target = song.lines[nextIdx];
    if (target) onSeekTo(Math.max(0, target.startTime + syncOffset), true);
  };

  const handleAdjustSyncOffset = async (deltaSec: number | null) => {
    const nextOffset =
      deltaSec === null ? 0 : Math.round((syncOffset + deltaSec) * 10) / 10;
    const updated: Song = { ...song, syncOffset: nextOffset };
    await saveSong(updated);
    onSongUpdated(updated);
  };

  const handleSaveSingleCard = async (detail: WordDetail) => {
    const line = selectedLine ?? song.lines[0];
    if (!line) return;

    let targetDeck = decks.find((d) => d.songId === song.id && d.mode === 'vocab');
    const now = Date.now();
    if (!targetDeck) {
      targetDeck = {
        id: `deck_${now}_${Math.random().toString(36).slice(2, 7)}`,
        songId: song.id,
        title: `${song.title} (Kosakata)`,
        songTitle: song.title,
        artist: song.artist,
        mode: 'vocab',
        language: song.language,
        createdAt: now,
      };
      await saveDeck(targetDeck);
    }

    const card = createSingleFlashcard({
      deckId: targetDeck.id,
      song,
      targetText: detail.word,
      pinyin: detail.pinyin,
      definitions: detail.definitions,
      lineText: line.rawText,
      lineTranslation: line.translation,
      lineIndex: line.index,
      startTime: Math.max(0, line.startTime + syncOffset),
      endTime: Math.max(0.5, line.endTime + syncOffset),
    });
    await saveFlashcard(card);
    await onCardSaved();
  };

  const handleApplyLyrics = async (
    rawLyrics: string,
    updatedMeta?: { title: string; artist: string; duration?: number }
  ) => {
    const detectedLang = detectLyricLanguage(rawLyrics, updatedMeta?.title || song.title);
    const targetAdapter = getLanguageAdapter(detectedLang);
    await targetAdapter.init();

    const parsed = parseLyrics(rawLyrics, (t) => targetAdapter.tokenize(t));
    const nextSong: Song = {
      ...song,
      title: updatedMeta?.title || song.title,
      artist: updatedMeta?.artist || song.artist,
      language: detectedLang,
      rawLyrics,
      syncLevel: parsed.syncLevel,
      syncOffset: 0,
      sourceDuration: updatedMeta?.duration ?? song.sourceDuration,
      customLyrics: true,
      lines: parsed.lines,
      lastOpenedAt: Date.now(),
    };
    await saveSong(nextSong);
    onSongUpdated(nextSong);
    setShowLyricsModal(false);

    const translatedLines = await translateLyricLines(
      nextSong.lines,
      'id',
      targetAdapter,
      detectedLang
    );
    const withTrans: Song = { ...nextSong, lines: translatedLines };
    await saveSong(withTrans);
    onSongUpdated(withTrans);
  };

  const progressRatio = useMemo(() => {
    if (seekingRatio !== null) return seekingRatio;
    if (!duration || duration <= 0) return 0;
    return Math.min(1, Math.max(0, currentTime / duration));
  }, [seekingRatio, currentTime, duration]);

  const computePointerRatio = useCallback((clientX: number): number => {
    const bar = progressBarRef.current;
    if (!bar) return 0;
    const rect = bar.getBoundingClientRect();
    if (rect.width <= 0) return 0;
    return Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
  }, []);

  const handleProgressPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isDemo || duration <= 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const r = computePointerRatio(e.clientX);
    setSeekingRatio(r);
  };

  const handleProgressPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (seekingRatio === null) return;
    setSeekingRatio(computePointerRatio(e.clientX));
  };

  const handleProgressPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (seekingRatio === null) return;
    const r = computePointerRatio(e.clientX);
    setSeekingRatio(null);
    onSeekTo(computeSeekSeconds(r, duration), true);
  };

  const handlePrevTransport = () => {
    if (playlistQueue) {
      if (currentTime > 4) {
        onSeekTo(0, true);
      } else {
        playlistQueue.onPrev();
      }
      return;
    }
    handleStepLine(-1);
  };

  const handleNextTransport = () => {
    if (playlistQueue) {
      playlistQueue.onNext();
      return;
    }
    handleStepLine(1);
  };

  const canPrevTrack = playlistQueue
    ? Boolean(playlistQueue.repeat || playlistQueue.index > 0 || currentTime > 4)
    : focusIndex > 0;
  const canNextTrack = playlistQueue
    ? Boolean(playlistQueue.repeat || playlistQueue.index < playlistQueue.total - 1)
    : focusIndex < song.lines.length - 1;

  return (
    <div className="fixed inset-0 z-30 flex flex-col overflow-hidden bg-[#0A090D] text-[#F8F8FA]">
      {/* Ambient Blurred Album-Art Color Backdrop */}
      <div className="pointer-events-none absolute inset-0 -z-10 overflow-hidden">
        {artworkUrl && !artworkFailed ? (
          <img
            key={artworkUrl}
            src={artworkUrl}
            alt=""
            onError={() => setArtworkFailed(true)}
            className="h-full w-full scale-125 object-cover opacity-40 blur-[80px] saturate-[1.55] transition-opacity duration-700"
          />
        ) : (
          <div className="h-full w-full bg-[radial-gradient(circle_at_25%_35%,rgba(34,211,238,0.18),transparent_55%),radial-gradient(circle_at_80%_75%,rgba(244,63,94,0.16),transparent_50%)]" />
        )}
        <div
          className="absolute inset-0"
          style={{
            background:
              'linear-gradient(180deg, rgba(12,11,15,0.48) 0%, rgba(10,10,14,0.58) 55%, rgba(8,8,10,0.88) 100%)',
          }}
        />
      </div>

      {/* Top Floating Chrome Bar (matches Apple Music / Aeri layout) */}
      <header
        data-tauri-drag-region={isTauri ? true : undefined}
        className="relative z-20 flex shrink-0 items-center justify-between gap-2 px-3.5 pb-2.5 pt-[calc(0.625rem+env(safe-area-inset-top))] sm:px-6 sm:pb-3.5 sm:pt-[calc(0.875rem+env(safe-area-inset-top))]"
      >
        {/* Left: Collapse / Back to Library */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onBack}
            title="Kembali ke Library"
            aria-label="Kembali ke Library"
            className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-full bg-white/[0.08] text-white/85 backdrop-blur-md transition hover:bg-white/[0.16] hover:text-white"
          >
            <ChevronDown className="h-5 w-5" />
          </button>

          {playlistQueue && (
            <div className="hidden items-center gap-1.5 rounded-full bg-white/[0.08] px-3 py-1.5 text-xs text-white/85 backdrop-blur-md md:inline-flex">
              <Disc3 className="h-3.5 w-3.5 text-[#22D3EE]" />
              <span className="max-w-[160px] truncate font-medium">{playlistQueue.name}</span>
              <span className="font-mono-hud text-[11px] text-white/55">
                {playlistQueue.index + 1}/{playlistQueue.total}
              </span>
            </div>
          )}
        </div>

        {/* Center: Crisp Song | Video Pill Toggle */}
        {!isDemo && (
          <div className="inline-flex items-center rounded-full bg-white/[0.11] p-1 backdrop-blur-md">
            <button
              type="button"
              onClick={() => onChangeMediaMode('song')}
              className={`cursor-pointer rounded-full px-4 py-1 text-xs font-semibold transition sm:px-5 sm:text-[13px] ${
                mediaMode === 'song'
                  ? 'bg-white text-[#101014] shadow-sm'
                  : 'text-white/80 hover:text-white'
              }`}
            >
              Song
            </button>
            <button
              type="button"
              onClick={() => onChangeMediaMode('video')}
              className={`cursor-pointer rounded-full px-4 py-1 text-xs font-semibold transition sm:px-5 sm:text-[13px] ${
                mediaMode === 'video'
                  ? 'bg-white text-[#101014] shadow-sm'
                  : 'text-white/80 hover:text-white'
              }`}
            >
              Video
            </button>
          </div>
        )}

        {/* Right: Quick Studio Actions + Opsi Popover + Native Window Controls (Tauri) */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={song.lines.length === 0}
            onClick={() => setShowDeckModal(true)}
            title="Buat Deck Flashcard dari lagu ini"
            className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full bg-white/[0.1] px-3 text-xs font-semibold text-white backdrop-blur-md transition hover:bg-white/[0.18] disabled:opacity-35"
          >
            <Layers className="h-3.5 w-3.5 text-[#22D3EE]" />
            <span className="hidden sm:inline">Buat Deck</span>
          </button>

          <button
            type="button"
            onClick={() => setShowLyricsModal(true)}
            title="Cari atau Edit Lirik"
            className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-full bg-white/[0.1] text-white/85 backdrop-blur-md transition hover:bg-white/[0.18] hover:text-white sm:w-auto sm:gap-1.5 sm:px-3"
          >
            <Edit3 className="h-3.5 w-3.5" />
            <span className="hidden text-xs font-medium sm:inline">Lirik</span>
          </button>

          <button
            type="button"
            onClick={() => setShowOptionsPanel((v) => !v)}
            aria-expanded={showOptionsPanel}
            title="Pengaturan Lirik & Sinkronisasi"
            className={`inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-full backdrop-blur-md transition ${
              showOptionsPanel || syncOffset !== 0
                ? 'bg-white text-[#101014]'
                : 'bg-white/[0.1] text-white/85 hover:bg-white/[0.18] hover:text-white'
            }`}
          >
            {showOptionsPanel ? (
              <X className="h-4 w-4" />
            ) : (
              <MoreHorizontal className="h-4 w-4" />
            )}
          </button>

          {isTauri && (
            <div className="ml-1 hidden items-center rounded-full bg-white/[0.1] p-0.5 backdrop-blur-md sm:inline-flex">
              <button
                type="button"
                onClick={() => void minimizeNativeWindow()}
                aria-label="Minimize"
                className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-white/80 hover:bg-white/[0.14] hover:text-white"
              >
                <Minus className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => void toggleMaximizeNativeWindow()}
                aria-label="Maximize"
                className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-white/80 hover:bg-white/[0.14] hover:text-white"
              >
                <Maximize2 className="h-3 w-3" />
              </button>
              <button
                type="button"
                onClick={() => void closeNativeWindow()}
                aria-label="Close"
                className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-white/80 hover:bg-[#FF455E] hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>

        {/* Floating Glassmorphic Options Drawer (Sync Offset, ZH/JA, Pinyin, Arti, Wave, Mode) */}
        {showOptionsPanel && (
          <div className="absolute right-3.5 top-full z-40 mt-1 w-[300px] space-y-3 rounded-2xl border border-white/[0.12] bg-[#141418]/95 p-3.5 text-xs shadow-2xl backdrop-blur-xl sm:right-6 sm:w-[330px]">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 font-semibold text-white">
                <SlidersHorizontal className="h-3.5 w-3.5 text-[#22D3EE]" />
                Pengaturan Studio
              </span>
              <div className="inline-flex rounded-lg border border-white/[0.08] bg-white/[0.06] p-0.5">
                <button
                  type="button"
                  disabled={switchingLang}
                  onClick={() => void handleSwitchLanguage('zh')}
                  className={`cursor-pointer rounded-md px-2 py-0.5 font-dotmatrix text-[10px] font-bold ${
                    lang === 'zh' ? 'bg-white text-[#101014]' : 'text-white/60 hover:text-white'
                  }`}
                >
                  ZH
                </button>
                <button
                  type="button"
                  disabled={switchingLang}
                  onClick={() => void handleSwitchLanguage('ja')}
                  className={`cursor-pointer rounded-md px-2 py-0.5 font-dotmatrix text-[10px] font-bold ${
                    lang === 'ja' ? 'bg-white text-[#101014]' : 'text-white/60 hover:text-white'
                  }`}
                >
                  JA
                </button>
              </div>
            </div>

            {!isDemo && song.syncLevel !== 'unsynced' && (
              <div className="space-y-1.5 rounded-xl border border-white/[0.06] bg-white/[0.04] p-2.5">
                <div className="flex items-center justify-between text-[11px] text-white/65">
                  <span>Sync Offset Lirik</span>
                  <span className="font-mono-hud font-bold text-[#22D3EE]">
                    {syncOffset > 0 ? `+${syncOffset.toFixed(1)}s` : `${syncOffset.toFixed(1)}s`}
                  </span>
                </div>
                <div className="grid grid-cols-5 gap-1 font-mono-hud text-[11px]">
                  {([-0.5, -0.1, null, 0.1, 0.5] as const).map((d, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => void handleAdjustSyncOffset(d)}
                      className="cursor-pointer rounded-lg border border-white/[0.08] bg-white/[0.06] py-1 text-center text-white/85 hover:bg-white/[0.14]"
                    >
                      {d === null ? '0.0' : d > 0 ? `+${d}` : `${d}`}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => void onUpdateSettings({ showPinyin: !settings.showPinyin })}
                className={`cursor-pointer rounded-xl border px-2.5 py-2 text-left font-medium transition ${
                  settings.showPinyin
                    ? 'border-[#22D3EE]/50 bg-[#22D3EE]/15 text-white'
                    : 'border-white/[0.08] bg-white/[0.04] text-white/55'
                }`}
              >
                {readingLabel}: {settings.showPinyin ? 'ON' : 'OFF'}
              </button>

              <button
                type="button"
                onClick={() =>
                  void onUpdateSettings({ showTranslation: !settings.showTranslation })
                }
                className={`cursor-pointer rounded-xl border px-2.5 py-2 text-left font-medium transition ${
                  settings.showTranslation
                    ? 'border-[#22D3EE]/50 bg-[#22D3EE]/15 text-white'
                    : 'border-white/[0.08] bg-white/[0.04] text-white/55'
                }`}
              >
                Arti ID: {settings.showTranslation ? 'ON' : 'OFF'}
              </button>

              <button
                type="button"
                onClick={() => void onUpdateSettings({ enableSweep: !settings.enableSweep })}
                className={`cursor-pointer rounded-xl border px-2.5 py-2 text-left font-medium transition ${
                  settings.enableSweep
                    ? 'border-[#34D399]/50 bg-[#34D399]/15 text-white'
                    : 'border-white/[0.08] bg-white/[0.04] text-white/55'
                }`}
              >
                Animasi Wave: {settings.enableSweep ? 'ON' : 'OFF'}
              </button>

              <button
                type="button"
                onClick={() =>
                  void onUpdateSettings({ autoPauseOnClick: !settings.autoPauseOnClick })
                }
                className={`cursor-pointer rounded-xl border px-2.5 py-2 text-left font-medium transition ${
                  settings.autoPauseOnClick
                    ? 'border-[#F59E0B]/50 bg-[#F59E0B]/15 text-white'
                    : 'border-white/[0.08] bg-white/[0.04] text-white/55'
                }`}
              >
                Auto-Pause: {settings.autoPauseOnClick ? 'ON' : 'OFF'}
              </button>
            </div>

            <div className="flex items-center justify-between gap-2 border-t border-white/[0.08] pt-2.5">
              <span className="text-[11px] text-white/60">Tampilan Lirik</span>
              <div className="inline-flex rounded-lg border border-white/[0.08] bg-white/[0.06] p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setLyricsViewMode('all')}
                  className={`cursor-pointer rounded-md px-2.5 py-1 font-semibold ${
                    lyricsViewMode === 'all' ? 'bg-white text-[#101014]' : 'text-white/65'
                  }`}
                >
                  Scroll Penuh
                </button>
                <button
                  type="button"
                  onClick={() => setLyricsViewMode('spotify')}
                  className={`cursor-pointer rounded-md px-2.5 py-1 font-semibold ${
                    lyricsViewMode === 'spotify' ? 'bg-white text-[#101014]' : 'text-white/65'
                  }`}
                >
                  Fokus 1 Baris
                </button>
              </div>
            </div>

            {audioGraph?.supported && (
              <button
                type="button"
                disabled={audioGraph.isConnecting}
                onClick={() => {
                  if (audioGraph.isConnected) audioGraph.disconnect();
                  else void audioGraph.connect();
                }}
                className={`flex w-full cursor-pointer items-center justify-between rounded-xl border px-3 py-2 font-medium transition ${
                  audioGraph.isConnected
                    ? 'border-[#34D399]/50 bg-[#34D399]/15 text-[#34D399]'
                    : 'border-white/[0.08] bg-white/[0.05] text-white/80 hover:bg-white/[0.1]'
                }`}
              >
                <span className="inline-flex items-center gap-1.5">
                  <Activity className="h-3.5 w-3.5" />
                  <span>Audio Graph FFT</span>
                </span>
                <span className="font-mono-hud text-[10px]">
                  {audioGraph.isConnected ? `${audioGraph.telemetry.peakDb} dB` : 'OFF'}
                </span>
              </button>
            )}
          </div>
        )}
      </header>

      {/* Main Immersive Stage: Left Cover/Video + Right Oversized Synced Lyrics */}
      <div className="relative z-10 mx-auto flex min-h-0 w-full max-w-[1400px] flex-1 flex-col gap-3 px-4 pb-2 sm:px-8 lg:grid lg:grid-cols-[minmax(280px,380px)_minmax(0,1fr)] lg:items-center lg:gap-12 lg:px-12 xl:grid-cols-[420px_minmax(0,1fr)] xl:gap-16">
        {/* LEFT COLUMN: Album Art (Song Mode) OR Anchored YouTube Stage (Video Mode) */}
        <section className="flex shrink-0 flex-col items-center lg:items-start">
          {/* Mobile Compact Header in Song Mode vs Dedicated Video Box in Video Mode */}
          {mediaMode === 'song' ? (
            <div className="flex w-full items-center gap-3.5 lg:flex-col lg:items-start lg:gap-0">
              <div className="relative h-14 w-14 shrink-0 overflow-hidden rounded-xl border border-white/20 bg-[#141417] shadow-lg lg:h-auto lg:w-full lg:max-w-[390px] lg:aspect-square lg:rounded-[24px] lg:border-2 lg:border-white/25 lg:shadow-[0_26px_70px_rgba(0,0,0,0.6)]">
                {artworkUrl && !artworkFailed ? (
                  <img
                    src={artworkUrl}
                    alt={song.title}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center bg-[#18181D] text-white/35">
                    <Music2 className="h-7 w-7 lg:h-16 lg:w-16" />
                  </div>
                )}
              </div>

              <div className="min-w-0 flex-1 lg:mt-5 lg:w-full">
                <div className="flex items-center gap-2">
                  <h1 className="truncate text-base font-bold tracking-tight text-white sm:text-lg lg:text-[26px] lg:leading-tight">
                    {song.title}
                  </h1>
                  <span
                    title={isSynced ? 'Lirik tersinkronisasi' : 'Lirik belum tersinkronisasi'}
                    className={`h-2 w-2 shrink-0 rounded-[2px] ${
                      isSynced
                        ? 'bg-[#34D399] shadow-[0_0_8px_rgba(52,211,153,0.75)]'
                        : 'bg-[#FF455E]'
                    }`}
                  />
                </div>
                <p className="mt-0.5 truncate text-xs font-medium text-white/60 sm:text-sm lg:mt-1 lg:text-base">
                  {song.artist || 'YouTube Music'}
                </p>
              </div>
            </div>
          ) : (
            <div className="flex w-full flex-col items-center lg:items-start">
              {/* Exact Anchor Frame where persistent MiniPlayer docks seamlessly (>= 200x200px) */}
              <div
                ref={videoAnchorRef}
                className="relative h-[208px] w-[260px] shrink-0 overflow-hidden rounded-[22px] border-2 border-white/20 bg-black/50 shadow-[0_24px_64px_rgba(0,0,0,0.6)] sm:h-[224px] sm:w-[320px] lg:h-[360px] lg:w-full lg:max-w-[390px]"
              />
              <div className="mt-3 hidden w-full lg:block">
                <div className="flex items-center gap-2">
                  <h1 className="truncate text-[24px] font-bold tracking-tight text-white">
                    {song.title}
                  </h1>
                  <span
                    className={`h-2 w-2 shrink-0 rounded-[2px] ${
                      isSynced ? 'bg-[#34D399]' : 'bg-[#FF455E]'
                    }`}
                  />
                </div>
                <p className="mt-0.5 truncate text-sm font-medium text-white/60">
                  {song.artist || 'YouTube Music'}
                </p>
              </div>
            </div>
          )}
        </section>

        {/* RIGHT COLUMN: Oversized Left-Aligned Aeri Synced Lyrics */}
        <section className="flex min-h-0 flex-1 flex-col lg:h-full">
          {song.lines.length === 0 ? (
            fetchingLyrics ? (
              <div className="my-auto flex flex-col items-center justify-center gap-3 rounded-3xl border border-white/[0.08] bg-black/25 p-8 text-center backdrop-blur-md">
                <Loader2 className="h-7 w-7 animate-spin text-[#22D3EE]" />
                <p className="text-sm font-semibold text-white">
                  Mencari lirik tersinkronisasi...
                </p>
                <p className="max-w-xs text-xs text-white/60">
                  Mencocokkan lagu dengan NetEase, QQ Music, Lyrics+, YouTube Music, dan LRCLIB.
                </p>
              </div>
            ) : (
            <div className="my-auto flex flex-col items-center justify-center rounded-3xl border border-white/[0.1] bg-black/25 p-6 text-center backdrop-blur-md">
              <p className="text-base font-semibold text-white">
                Lirik untuk lagu ini belum ditemukan otomatis.
              </p>
              <p className="mt-1.5 max-w-md text-xs leading-relaxed text-white/65">
                Sudah dicoba di Lyrics+, Unison, SimpMusic, NetEase, QQ Music, YouTube Music,
                KuGou, dan LRCLIB. Kamu bisa cari manual atau tempel lirik di sini:
              </p>
              <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowLyricsModal(true)}
                  className="inline-flex cursor-pointer items-center gap-2 rounded-full bg-white px-4 py-2 text-xs font-semibold text-[#101014] transition hover:bg-white/90"
                >
                  <Edit3 className="h-3.5 w-3.5" />
                  <span>Cari / Tempel Lirik</span>
                </button>
                <a
                  href={buildWebLyricsSearchUrls(song.title, song.artist).lrcGoogleUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-4 py-2 text-xs font-medium text-white backdrop-blur-md hover:bg-white/15"
                >
                  <Globe className="h-3.5 w-3.5 text-[#22D3EE]" />
                  <span>Cari .LRC di Web</span>
                  <ExternalLink className="h-3 w-3 opacity-75" />
                </a>
                <button
                  type="button"
                  onClick={() => {
                    void (async () => {
                      try {
                        const text = await navigator.clipboard?.readText?.();
                        if (text?.trim()) {
                          await handleApplyLyrics(text);
                          return;
                        }
                      } catch {
                        // open editor modal
                      }
                      setShowLyricsModal(true);
                    })();
                  }}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[#34D399]/40 bg-[#34D399]/15 px-4 py-2 text-xs font-medium text-[#34D399] backdrop-blur-md hover:bg-[#34D399]/25"
                >
                  <ClipboardPaste className="h-3.5 w-3.5" />
                  <span>Tempel Clipboard</span>
                </button>
              </div>
            </div>
            )
          ) : lyricsViewMode === 'spotify' ? (
            <div className="flex min-h-0 flex-1 flex-col justify-center overflow-y-auto py-4">
              {playbackState.inMelody ? (
                <div className="space-y-4">
                  <div className="flex items-center gap-2.5" aria-hidden="true">
                    {[0, 1, 2].map((dotIdx) => (
                      <span
                        key={dotIdx}
                        style={{
                          animationDelay: `${dotIdx * 190}ms`,
                          animationPlayState: isPlaying ? 'running' : 'paused',
                        }}
                        className="animate-aeri-dot h-3 w-3 rounded-full bg-white shadow-[0_0_12px_rgba(255,255,255,0.75)]"
                      />
                    ))}
                    <span className="ml-2 text-sm font-medium text-white/70">
                      {displayMelodyKind === 'intro'
                        ? 'Melodi Intro'
                        : displayMelodyKind === 'outro'
                          ? 'Melodi Outro'
                          : displaySecondsUntilNext > 0.5
                            ? `Instrumental · ${Math.ceil(displaySecondsUntilNext)} dtk`
                            : 'Instrumental'}
                    </span>
                  </div>
                  <div className="max-w-sm">
                    <MelodySpectrumVisualizer
                      isPlaying={isPlaying}
                      playbackRate={playbackRate}
                      volume={volume}
                      analyzer={audioGraph?.analyzer}
                      isLiveAudioGraph={Boolean(audioGraph?.isConnected)}
                    />
                  </div>
                  {displayMelodyNextIdx >= 0 && song.lines[displayMelodyNextIdx] && (
                    <button
                      type="button"
                      onClick={() => handleSeekLine(song.lines[displayMelodyNextIdx])}
                      className="hanzi-font block cursor-pointer text-left text-xl font-bold text-white/40 transition hover:text-white/80 sm:text-2xl"
                    >
                      {song.lines[displayMelodyNextIdx].rawText}
                    </button>
                  )}
                </div>
              ) : (
                <div key={focusIndex} className="animate-lyric-line-enter space-y-4">
                  {focusIndex > 0 && (
                    <button
                      type="button"
                      onClick={() => handleSeekLine(song.lines[focusIndex - 1])}
                      className="hanzi-font block w-full cursor-pointer truncate text-left text-lg font-semibold text-white/35 transition hover:text-white/75 sm:text-2xl"
                    >
                      {song.lines[focusIndex - 1].rawText}
                    </button>
                  )}
                  {song.lines[focusIndex] && (
                    <LyricLineRow
                      line={song.lines[focusIndex]}
                      isActive
                      isPlaying={isPlaying}
                      focusMode
                      immersive
                      currentTime={syncedTime}
                      syncLevel={song.syncLevel}
                      showPinyin={settings.showPinyin}
                      showTranslation={settings.showTranslation}
                      enableSweep={settings.enableSweep}
                      selectedWord={selectedWord}
                      selectedSpan={selectedSpan}
                      getTokenPinyin={(w) => adapter.getTokenPinyin(w)}
                      onSeekLine={handleSeekLine}
                      onSelectToken={handleSelectToken}
                    />
                  )}
                  {focusIndex + 1 < song.lines.length && (
                    <button
                      type="button"
                      onClick={() => handleSeekLine(song.lines[focusIndex + 1])}
                      className="hanzi-font block w-full cursor-pointer truncate text-left text-lg font-semibold text-white/35 transition hover:text-white/75 sm:text-2xl"
                    >
                      {song.lines[focusIndex + 1].rawText}
                    </button>
                  )}
                </div>
              )}
            </div>
          ) : (
            <div
              ref={lyricsScrollRef}
              onWheel={() => {
                userScrollPauseUntilRef.current = performance.now() + 6000;
              }}
              onTouchStart={() => {
                userScrollPauseUntilRef.current = performance.now() + 6000;
              }}
              className="aeri-lyrics-mask min-h-0 flex-1 space-y-3 overflow-y-auto py-12 pr-2 sm:space-y-4 sm:py-20"
            >
              {song.lines.map((line) => {
                const showInterlude =
                  playbackState.inMelody && playbackState.nextLineIndex === line.index;
                const dist =
                  activeLineIndex >= 0
                    ? line.index - activeLineIndex
                    : line.index === focusIndex
                      ? 0
                      : Math.abs(line.index - focusIndex);

                return (
                  <React.Fragment key={line.index}>
                    <div
                      className={`accordion-row ${
                        showInterlude
                          ? 'my-2 grid-rows-[1fr] opacity-100'
                          : 'pointer-events-none my-0 grid-rows-[0fr] opacity-0'
                      }`}
                    >
                      <div className="overflow-hidden">
                        <div className="flex items-center gap-3 px-3 py-2">
                          <span className="inline-flex items-center gap-2" aria-hidden="true">
                            {[0, 1, 2].map((dotIdx) => (
                              <span
                                key={dotIdx}
                                style={{
                                  animationDelay: `${dotIdx * 190}ms`,
                                  animationPlayState: isPlaying ? 'running' : 'paused',
                                }}
                                className="animate-aeri-dot h-2.5 w-2.5 rounded-full bg-white shadow-[0_0_10px_rgba(255,255,255,0.65)]"
                              />
                            ))}
                          </span>
                          <div className="max-w-[140px] flex-1">
                            <MelodySpectrumVisualizer
                              isPlaying={isPlaying}
                              playbackRate={playbackRate}
                              volume={volume}
                              analyzer={audioGraph?.analyzer}
                              isLiveAudioGraph={Boolean(audioGraph?.isConnected)}
                              compact
                            />
                          </div>
                          {playbackState.secondsUntilNext > 0.5 && (
                            <span className="font-mono-hud text-xs text-white/55">
                              {Math.ceil(playbackState.secondsUntilNext)}s
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <LyricLineRow
                      line={line}
                      isActive={
                        line.index === activeLineIndex ||
                        (activeLineIndex < 0 &&
                          (song.syncLevel === 'unsynced' || isDemo) &&
                          line.index === focusIndex)
                      }
                      isPlaying={isPlaying}
                      distanceFromActive={dist}
                      immersive
                      currentTime={syncedTime}
                      syncLevel={song.syncLevel}
                      showPinyin={settings.showPinyin}
                      showTranslation={settings.showTranslation}
                      enableSweep={settings.enableSweep}
                      selectedWord={selectedWord}
                      selectedSpan={selectedSpan}
                      getTokenPinyin={(w) => adapter.getTokenPinyin(w)}
                      onSeekLine={handleSeekLine}
                      onSelectToken={handleSelectToken}
                      rowRef={(el) => {
                        lineRefs.current[line.index] = el;
                      }}
                    />
                  </React.Fragment>
                );
              })}

              {/* Subtle bottom breathing room + interaction hint */}
              <div className="px-3 pb-16 pt-4 text-xs text-white/35">
                Ketuk atau seret (drag) {scriptLabel} untuk arti Indonesia &amp; pecah radikal
              </div>
            </div>
          )}
        </section>
      </div>

      {/* Full-Width Bottom Music Player Transport Bar (matches reference screenshot) */}
      {!isDemo && (
        <footer className="relative z-20 shrink-0 bg-[#101015]/88 backdrop-blur-2xl">
          {/* Interactive Edge-to-Edge Seekable Progress Bar */}
          <div
            ref={progressBarRef}
            role="slider"
            aria-label="Posisi putar lagu"
            aria-valuemin={0}
            aria-valuemax={Math.max(0, Math.round(duration))}
            aria-valuenow={Math.round(progressRatio * duration)}
            onPointerDown={handleProgressPointerDown}
            onPointerMove={handleProgressPointerMove}
            onPointerUp={handleProgressPointerUp}
            onPointerCancel={() => setSeekingRatio(null)}
            className="group relative -mt-1.5 flex h-3.5 w-full cursor-pointer items-center touch-none"
          >
            <div className="h-[3px] w-full bg-white/[0.14] transition-all group-hover:h-[5px]">
              <div
                style={{ width: `${(progressRatio * 100).toFixed(2)}%` }}
                className="relative h-full bg-gradient-to-r from-[#F43F5E] via-[#FB7185] to-[#22D3EE]"
              >
                <span className="absolute -right-1.5 top-1/2 h-3 w-3 -translate-y-1/2 scale-0 rounded-full bg-white shadow-md transition-transform group-hover:scale-100" />
              </div>
            </div>
          </div>

          <div className="mx-auto flex max-w-[1600px] items-center justify-between gap-3 px-3.5 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-1.5 sm:grid sm:grid-cols-[1fr_auto_1fr] sm:px-6 sm:pb-[calc(0.875rem+env(safe-area-inset-bottom))] sm:pt-2">
            {/* Left: Mini Cover + Track Meta + Favorite + Playlist */}
            <div className="hidden min-w-0 items-center gap-3 sm:flex">
              <div className="h-11 w-11 shrink-0 overflow-hidden rounded-lg border border-white/15 bg-[#1D1D22]">
                {artworkUrl && !artworkFailed ? (
                  <img src={artworkUrl} alt="" className="h-full w-full object-cover" />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-white/35">
                    <Music2 className="h-5 w-5" />
                  </div>
                )}
              </div>
              <div className="min-w-0">
                <div className="truncate text-sm font-semibold text-white">{song.title}</div>
                <div className="truncate text-xs text-white/55">
                  {song.artist || 'YouTube Music'}
                </div>
              </div>
              <button
                type="button"
                onClick={() => void onToggleFavorite(song.id)}
                title={song.isFavorite ? 'Hapus dari Favorit' : 'Tandai Favorit'}
                aria-label={song.isFavorite ? 'Hapus dari Favorit' : 'Tandai Favorit'}
                className={`ml-1 inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full transition ${
                  song.isFavorite
                    ? 'text-[#FB7185] hover:bg-white/10'
                    : 'text-white/55 hover:bg-white/10 hover:text-white'
                }`}
              >
                <Heart className={`h-4 w-4 ${song.isFavorite ? 'fill-current' : ''}`} />
              </button>
              <button
                type="button"
                onClick={() => onSaveToPlaylist(song)}
                title="Simpan ke Playlist"
                aria-label="Simpan ke Playlist"
                className={`inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full transition ${
                  isInAnyPlaylist
                    ? 'text-[#34D399] hover:bg-white/10'
                    : 'text-white/55 hover:bg-white/10 hover:text-white'
                }`}
              >
                <Disc3 className="h-4 w-4" />
              </button>
            </div>

            {/* Mobile Left Mini Controls: Heart + Time */}
            <div className="flex items-center gap-1.5 sm:hidden">
              <button
                type="button"
                onClick={() => void onToggleFavorite(song.id)}
                aria-label="Favorit"
                className={`inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full ${
                  song.isFavorite ? 'text-[#FB7185]' : 'text-white/60'
                }`}
              >
                <Heart className={`h-4 w-4 ${song.isFavorite ? 'fill-current' : ''}`} />
              </button>
              <span className="font-mono-hud text-[11px] text-white/70">
                {formatPlayerTime(seekingRatio !== null ? seekingRatio * duration : currentTime)}
              </span>
            </div>

            {/* Center: Native Music Player Transport (Shuffle / Prev / Big White Play / Next / Repeat) */}
            <div className="flex items-center justify-center gap-2.5 sm:gap-4">
              {playlistQueue?.onToggleShuffle ? (
                <button
                  type="button"
                  onClick={playlistQueue.onToggleShuffle}
                  aria-pressed={Boolean(playlistQueue.shuffle)}
                  title={playlistQueue.shuffle ? 'Acak aktif' : 'Acak playlist'}
                  className={`hidden h-8 w-8 cursor-pointer items-center justify-center rounded-full transition sm:inline-flex ${
                    playlistQueue.shuffle
                      ? 'text-[#22D3EE] hover:bg-white/10'
                      : 'text-white/55 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  <Shuffle className="h-4 w-4" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setLoopLine((v) => !v)}
                  aria-pressed={loopLine}
                  title={loopLine ? 'Matikan Loop Baris' : 'Ulangi Baris Ini'}
                  className={`hidden h-8 w-8 cursor-pointer items-center justify-center rounded-full transition sm:inline-flex ${
                    loopLine
                      ? 'text-[#34D399] hover:bg-white/10'
                      : 'text-white/55 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  <Repeat1 className="h-4 w-4" />
                </button>
              )}

              <button
                type="button"
                disabled={!canPrevTrack}
                onClick={handlePrevTransport}
                title={playlistQueue ? 'Lagu sebelumnya' : 'Baris sebelumnya'}
                aria-label="Sebelumnya"
                className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-full text-white/85 transition hover:bg-white/10 hover:text-white disabled:opacity-30"
              >
                <SkipBack className="h-5 w-5 fill-current" />
              </button>

              <button
                type="button"
                onClick={onTogglePlay}
                aria-label={isPlaying ? 'Pause' : 'Play'}
                className="inline-flex h-11 w-11 cursor-pointer items-center justify-center rounded-full bg-white text-[#101014] shadow-[0_6px_20px_rgba(255,255,255,0.22)] transition hover:scale-105 active:scale-95"
              >
                <PlayPauseIcon isPlaying={isPlaying} className="h-5 w-5" />
              </button>

              <button
                type="button"
                disabled={!canNextTrack}
                onClick={handleNextTransport}
                title={playlistQueue ? 'Lagu berikutnya' : 'Baris berikutnya'}
                aria-label="Berikutnya"
                className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-full text-white/85 transition hover:bg-white/10 hover:text-white disabled:opacity-30"
              >
                <SkipForward className="h-5 w-5 fill-current" />
              </button>

              {playlistQueue?.onToggleRepeat ? (
                <button
                  type="button"
                  onClick={playlistQueue.onToggleRepeat}
                  aria-pressed={Boolean(playlistQueue.repeat)}
                  title={playlistQueue.repeat ? 'Ulangi playlist aktif' : 'Ulangi playlist'}
                  className={`hidden h-8 w-8 cursor-pointer items-center justify-center rounded-full transition sm:inline-flex ${
                    playlistQueue.repeat
                      ? 'text-[#34D399] hover:bg-white/10'
                      : 'text-white/55 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  <Repeat className="h-4 w-4" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    const nextRate = playbackRate === 1 ? 0.75 : playbackRate === 0.75 ? 0.5 : 1;
                    onSetPlaybackRate(nextRate);
                  }}
                  title="Ganti kecepatan putar"
                  className="hidden h-8 cursor-pointer items-center justify-center rounded-full px-2 font-mono-hud text-xs font-semibold text-white/65 transition hover:bg-white/10 hover:text-white sm:inline-flex"
                >
                  {playbackRate}x
                </button>
              )}
            </div>

            {/* Right: Time + Volume Slider + Speed + Loop */}
            <div className="flex items-center justify-end gap-2 sm:gap-3">
              <span className="hidden font-mono-hud text-xs text-white/65 md:inline">
                {formatPlayerTime(seekingRatio !== null ? seekingRatio * duration : currentTime)} /{' '}
                {formatPlayerTime(duration)}
              </span>

              {/* Desktop Inline Volume */}
              <div className="hidden items-center gap-2 sm:flex">
                <button
                  type="button"
                  onClick={() => onSetVolume(volume === 0 ? 100 : 0)}
                  aria-label={volume === 0 ? 'Unmute' : 'Mute'}
                  className="cursor-pointer text-white/75 hover:text-white"
                >
                  {volume === 0 ? (
                    <VolumeX className="h-4 w-4 text-[#FF455E]" />
                  ) : (
                    <Volume2 className="h-4 w-4" />
                  )}
                </button>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={volume}
                  aria-label="Volume lagu"
                  onChange={(e) => onSetVolume(Number(e.target.value))}
                  className="h-1 w-20 cursor-pointer accent-white"
                />
              </div>

              {playlistQueue && (
                <button
                  type="button"
                  onClick={() => setLoopLine((v) => !v)}
                  title={loopLine ? 'Matikan Loop Baris' : 'Ulangi Baris Ini'}
                  className={`hidden h-8 w-8 cursor-pointer items-center justify-center rounded-full transition sm:inline-flex ${
                    loopLine
                      ? 'bg-[#34D399]/15 text-[#34D399]'
                      : 'text-white/55 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  <Repeat1 className="h-4 w-4" />
                </button>
              )}

              {/* Mobile Compact Speed + Loop + Volume */}
              <button
                type="button"
                onClick={() => setLoopLine((v) => !v)}
                aria-label="Loop baris"
                className={`inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full sm:hidden ${
                  loopLine ? 'bg-[#34D399]/15 text-[#34D399]' : 'text-white/60'
                }`}
              >
                <Repeat1 className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setShowMobileVolume((v) => !v)}
                aria-label="Atur volume"
                className={`inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full sm:hidden ${
                  showMobileVolume || volume === 0 ? 'text-[#22D3EE]' : 'text-white/65'
                }`}
              >
                {volume === 0 ? (
                  <VolumeX className="h-4 w-4 text-[#FF455E]" />
                ) : (
                  <Volume2 className="h-4 w-4" />
                )}
              </button>
            </div>
          </div>

          {/* Mobile Expandable Volume Strip */}
          {showMobileVolume && (
            <div className="flex items-center gap-3 border-t border-white/[0.08] px-4 py-2.5 sm:hidden">
              <button
                type="button"
                onClick={() => {
                  const nextRate = playbackRate === 1 ? 0.75 : playbackRate === 0.75 ? 0.5 : 1;
                  onSetPlaybackRate(nextRate);
                }}
                className="rounded-lg border border-white/15 bg-white/10 px-2 py-1 font-mono-hud text-xs font-semibold text-white"
              >
                {playbackRate}x
              </button>
              <input
                type="range"
                min={0}
                max={100}
                value={volume}
                aria-label="Volume lagu"
                onChange={(e) => onSetVolume(Number(e.target.value))}
                className="h-1.5 flex-1 cursor-pointer accent-white"
              />
              <span className="w-9 text-right font-mono-hud text-xs text-white/75">
                {volume}%
              </span>
            </div>
          )}
        </footer>
      )}

      {/* Slide-Over Word Inspector Modal (never crushes the 2-column music stage) */}
      {selectedDetail && (
        <WordInspector
          detail={selectedDetail}
          language={lang}
          contextLine={selectedLine?.rawText}
          contextTranslation={selectedLine?.translation}
          onSelectSubChar={handleInspectSubChar}
          onSaveFlashcard={handleSaveSingleCard}
          alreadySaved={savedTargetsSet.has(selectedDetail.word)}
          onAudioStart={onPause}
          presentation="modal"
          onClose={() => {
            setSelectedDetail(null);
            setSelectedWord(null);
            setSelectedSpan(null);
          }}
        />
      )}

      {showDeckModal && (
        <DeckBuilderModal
          song={song}
          existingCards={existingCards}
          onClose={() => setShowDeckModal(false)}
          onCreated={async (deckId) => {
            setShowDeckModal(false);
            await onDeckCreated(deckId);
          }}
        />
      )}

      {showLyricsModal && (
        <LyricsEditorModal
          initialTitle={song.title}
          initialArtist={song.artist}
          initialRawLyrics={song.rawLyrics}
          videoId={song.videoId}
          videoDuration={duration}
          onClose={() => setShowLyricsModal(false)}
          onApplyLyrics={(raw, meta) => void handleApplyLyrics(raw, meta)}
        />
      )}
    </div>
  );
};
