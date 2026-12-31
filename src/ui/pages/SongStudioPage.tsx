import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ClipboardPaste,
  Disc3,
  Edit3,
  ExternalLink,
  Globe,
  Layers,
  Loader2,
  Music2,
  Repeat,
  Shuffle,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Star,
  Volume2,
  VolumeX,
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
import { translateLyricLines, translatePhrase } from '../../core/lyrics/translator';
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
import { DotMatrixCounter, PlayPauseIcon } from '../components/DotMatrixPrimitives';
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
  miniPlayerSlot?: React.ReactNode;
}

function formatClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m.toString().padStart(2, '0')}:${rem.toString().padStart(2, '0')}`;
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
  miniPlayerSlot,
}) => {
  const [selectedWord, setSelectedWord] = useState<string | null>(null);
  const [selectedSpan, setSelectedSpan] = useState<SelectedLineSpan | null>(null);
  const [selectedDetail, setSelectedDetail] = useState<WordDetail | null>(null);
  const [selectedLine, setSelectedLine] = useState<LyricLine | null>(null);
  const [loopLine, setLoopLine] = useState(false);
  const [showDeckModal, setShowDeckModal] = useState(false);
  const [showLyricsModal, setShowLyricsModal] = useState(false);
  const [switchingLang, setSwitchingLang] = useState(false);
  const [ytScrolledAway, setYtScrolledAway] = useState(false);
  const [lyricsViewMode, setLyricsViewMode] = useState<'spotify' | 'all'>('spotify');
  const [manualFocusIndex, setManualFocusIndex] = useState(0);
  const [showStudioTools, setShowStudioTools] = useState(false);
  const [showMobileVolume, setShowMobileVolume] = useState(false);
  const userScrollPauseUntilRef = useRef(0);
  const scrollAnimRafRef = useRef(0);

  const lang = song.language ?? 'zh';
  const adapter = getLanguageAdapter(lang);
  const readingLabel = getReadingLabel(lang);
  const scriptLabel = getScriptLabel(lang);

  const lineRefs = useRef<Record<number, HTMLDivElement | null>>({});
  const lyricsScrollRef = useRef<HTMLDivElement | null>(null);
  const lookupSeqRef = useRef(0);
  const vinylRotorRef = useRef<HTMLSpanElement | null>(null);
  const vinylStateRef = useRef({ angle: 0, vel: 0, isPlaying: false });
  vinylStateRef.current.isPlaying = isPlaying;

  // Smooth physical turntable spin-up & coast-down inertia on play/pause
  useEffect(() => {
    let rafId = 0;
    let last = performance.now();

    const step = (now: number) => {
      rafId = 0;
      const dt = Math.min(0.05, Math.max(0.004, (now - last) / 1000));
      last = now;

      const st = vinylStateRef.current;
      const reduceMotion =
        document.documentElement.getAttribute('data-reduce-motion') === 'true';

      if (reduceMotion) {
        st.vel = 0;
        return;
      }

      const targetVel = st.isPlaying ? 90 : 0; // deg/sec (~4s per revolution)
      const accelRate = st.isPlaying ? 5.2 : 4.0;
      st.vel += (targetVel - st.vel) * (1 - Math.exp(-dt * accelRate));
      if (!st.isPlaying && Math.abs(st.vel) < 0.4) {
        st.vel = 0;
      }

      st.angle = (st.angle + st.vel * dt) % 360;
      if (vinylRotorRef.current) {
        vinylRotorRef.current.style.transform = `rotate(${st.angle.toFixed(2)}deg)`;
      }

      if (st.isPlaying || st.vel > 0.4) {
        rafId = window.requestAnimationFrame(step);
      }
    };

    if (isPlaying || vinylStateRef.current.vel > 0.4) {
      rafId = window.requestAnimationFrame(step);
    }

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [isPlaying, ytScrolledAway]);

  const isDemo = song.videoId.startsWith('demo_');
  const isSynced = song.syncLevel !== 'unsynced' && song.lines.length > 0;
  const syncOffset = song.syncOffset ?? 0;
  const syncedTime = currentTime - syncOffset;

  useEffect(() => {
    if (isDemo) {
      setYtScrolledAway(false);
      return;
    }

    const updateVisibility = () => {
      const playerEl = document.querySelector<HTMLElement>('[data-miniplayer-root="studio"]');
      if (!playerEl) {
        setYtScrolledAway(false);
        return;
      }
      const style = window.getComputedStyle(playerEl);
      if (style.position === 'fixed') {
        setYtScrolledAway(false);
        return;
      }
      const rect = playerEl.getBoundingClientRect();
      const headerBottom = document.querySelector('header')?.getBoundingClientRect().bottom ?? 64;
      setYtScrolledAway(rect.height > 0 && rect.bottom <= headerBottom);
    };

    updateVisibility();
    window.addEventListener('scroll', updateVisibility, { passive: true });
    window.addEventListener('resize', updateVisibility);
    return () => {
      window.removeEventListener('scroll', updateVisibility);
      window.removeEventListener('resize', updateVisibility);
    };
  }, [isDemo, song.id]);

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

  // Keep last melody metadata briefly so fade-out transitions never snap text mid-exit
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

  useEffect(() => {
    setManualFocusIndex(0);
    setSelectedWord(null);
    setSelectedSpan(null);
    setSelectedDetail(null);
    setLoopLine(false);
  }, [song.id]);

  // Aeri-inspired eased auto-scroll (cubic-bezier(0.86, 0, 0.2, 1), anchored at ~37% from top)
  useEffect(() => {
    if (lyricsViewMode !== 'all' || activeLineIndex < 0) return;
    if (performance.now() < userScrollPauseUntilRef.current) return;
    const container = lyricsScrollRef.current;
    const el = lineRefs.current[activeLineIndex];
    if (!container || !el) return;

    const anchorRatio = 0.37;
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
    const reqId = ++lookupSeqRef.current;
    const detail = adapter.lookupWord(word);
    setSelectedWord(word);
    setSelectedSpan(span ?? null);
    setSelectedLine(line);
    setSelectedDetail(detail);

    // If multi-character dragged phrase isn't a single dictionary headword, fetch unified phrase meaning
    if (detail && detail.isFallback && Array.from(detail.word.trim()).length >= 2) {
      void translatePhrase(detail.word, 'id', lang)
        .then((translated) => {
          if (!translated || lookupSeqRef.current !== reqId) return;
          setSelectedDetail((curr) => {
            if (!curr || curr.word !== detail.word) return curr;
            return {
              ...curr,
              definitions: [translated],
              isFallback: false,
            };
          });
        })
        .catch(() => {
          // Keep per-character fallback offline
        });
    }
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

  return (
    <div className="mx-auto max-w-6xl pb-24 lg:pb-12">
      {/* Compact Header Bar */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2.5 rounded-[20px] border border-white/[0.08] bg-[#141417] px-3.5 py-2.5 sm:px-4 sm:py-3">
        <div className="flex min-w-0 flex-1 items-center gap-2.5 sm:gap-3">
          <button
            type="button"
            onClick={onBack}
            className="oled-pill inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full border border-white/[0.08] bg-[#1D1D22] text-[#9A9AA6] hover:bg-[#2B2B31] hover:text-[#F8F8FA]"
            title="Kembali ke Home"
            aria-label="Kembali ke Home"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="truncate text-sm font-bold text-[#F8F8FA] sm:text-lg">
                {song.title}
              </h1>
              <span
                title={isSynced ? 'Lirik tersinkronisasi' : 'Lirik belum tersinkronisasi'}
                className={`h-1.5 w-1.5 shrink-0 rounded-[1px] ${
                  isSynced
                    ? 'bg-[#34D399] shadow-[0_0_6px_rgba(52,211,153,0.7)]'
                    : 'bg-[#FF455E]'
                }`}
              />
            </div>
            <p className="truncate text-xs font-medium text-[#34D399]">
              {song.artist || 'YouTube'}
            </p>
          </div>
        </div>

        {/* Clean Compact Action Strip */}
        <div className="flex items-center gap-1.5 sm:gap-2">
          <button
            type="button"
            onClick={() => void onToggleFavorite(song.id)}
            title={song.isFavorite ? 'Hapus dari Favorit' : 'Tandai Favorit'}
            aria-label={song.isFavorite ? 'Hapus dari Favorit' : 'Tandai Favorit'}
            className={`oled-pill inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl border px-2.5 text-xs font-medium sm:px-3 ${
              song.isFavorite
                ? 'border-[#F59E0B]/45 bg-[#F59E0B]/12 text-[#F59E0B]'
                : 'border-white/[0.08] bg-[#1D1D22] text-[#9A9AA6] hover:bg-[#2B2B31] hover:text-[#F59E0B]'
            }`}
          >
            <Star className={`h-3.5 w-3.5 ${song.isFavorite ? 'fill-current' : ''}`} />
            <span className="hidden md:inline">{song.isFavorite ? 'Favorit' : 'Star'}</span>
          </button>

          <button
            type="button"
            onClick={() => onSaveToPlaylist(song)}
            title="Simpan ke Playlist"
            className={`oled-pill inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl border px-2.5 text-xs font-medium sm:px-3 ${
              isInAnyPlaylist
                ? 'border-[#34D399]/40 bg-[#34D399]/10 text-[#34D399]'
                : 'border-white/[0.08] bg-[#1D1D22] text-[#F8F8FA] hover:bg-[#2B2B31]'
            }`}
          >
            <Disc3 className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Playlist</span>
          </button>

          <button
            type="button"
            onClick={() => setShowLyricsModal(true)}
            title="Cari atau Edit Lirik"
            className="oled-pill inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl border border-white/[0.08] bg-[#1D1D22] px-2.5 text-xs font-medium text-[#F8F8FA] hover:bg-[#2B2B31] sm:px-3"
          >
            <Edit3 className="h-3.5 w-3.5 text-[#9A9AA6]" />
            <span>Lirik</span>
          </button>

          <button
            type="button"
            disabled={song.lines.length === 0}
            onClick={() => setShowDeckModal(true)}
            className="oled-pill inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl border border-[#22D3EE]/35 bg-[#22D3EE]/12 px-3 text-xs font-semibold text-[#F8F8FA] hover:border-[#22D3EE]/60 hover:bg-[#22D3EE]/20 disabled:opacity-40 sm:px-3.5"
          >
            <Layers className="h-3.5 w-3.5 text-[#22D3EE]" />
            <span>Deck</span>
          </button>
        </div>
      </div>

      {/* Playlist Queue Banner with Shuffle & Repeat */}
      {playlistQueue && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#3B82F6]/30 bg-[#141417] px-3.5 py-2 text-xs">
          <div className="flex min-w-0 flex-1 items-center gap-2 text-[#F8F8FA]">
            <Disc3 className="h-4 w-4 shrink-0 text-[#2DD4BF]" />
            <span className="truncate font-semibold">{playlistQueue.name}</span>
            <span className="shrink-0 rounded-md border border-white/[0.08] bg-[#1D1D22] px-2 py-0.5 font-dotmatrix text-[10px] text-[#38BDF8]">
              {(playlistQueue.index + 1).toString().padStart(2, '0')} /{' '}
              {playlistQueue.total.toString().padStart(2, '0')}
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {playlistQueue.onToggleShuffle && (
              <button
                type="button"
                onClick={playlistQueue.onToggleShuffle}
                aria-pressed={Boolean(playlistQueue.shuffle)}
                title={
                  playlistQueue.shuffle
                    ? 'Mode Acak aktif (klik untuk urutan normal)'
                    : 'Acak urutan lagu playlist'
                }
                className={`oled-pill inline-flex cursor-pointer items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-medium ${
                  playlistQueue.shuffle
                    ? 'border-[#A78BFA]/55 bg-[#A78BFA]/15 text-[#E9D5FF]'
                    : 'border-white/[0.08] bg-[#1D1D22] text-[#9A9AA6] hover:bg-[#2B2B31] hover:text-[#F8F8FA]'
                }`}
              >
                <Shuffle className="h-3 w-3" />
                <span className="hidden sm:inline">Acak</span>
              </button>
            )}
            {playlistQueue.onToggleRepeat && (
              <button
                type="button"
                onClick={playlistQueue.onToggleRepeat}
                aria-pressed={Boolean(playlistQueue.repeat)}
                title={
                  playlistQueue.repeat
                    ? 'Ulangi playlist aktif'
                    : 'Aktifkan ulangi playlist'
                }
                className={`oled-pill inline-flex cursor-pointer items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-medium ${
                  playlistQueue.repeat
                    ? 'border-[#34D399]/50 bg-[#34D399]/12 text-[#34D399]'
                    : 'border-white/[0.08] bg-[#1D1D22] text-[#9A9AA6] hover:bg-[#2B2B31] hover:text-[#F8F8FA]'
                }`}
              >
                <Repeat className="h-3 w-3" />
                <span className="hidden sm:inline">Repeat</span>
              </button>
            )}
            <button
              type="button"
              disabled={!playlistQueue.repeat && playlistQueue.index <= 0}
              onClick={playlistQueue.onPrev}
              aria-label="Lagu sebelumnya"
              className="oled-pill inline-flex cursor-pointer items-center gap-0.5 rounded-lg border border-white/[0.08] bg-[#1D1D22] px-2 py-1 text-[11px] font-medium text-[#F8F8FA] hover:bg-[#2B2B31] disabled:opacity-35"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              <span className="hidden xs:inline sm:inline">Prev</span>
            </button>
            <button
              type="button"
              disabled={!playlistQueue.repeat && playlistQueue.index >= playlistQueue.total - 1}
              onClick={playlistQueue.onNext}
              aria-label="Lagu berikutnya"
              className="oled-pill inline-flex cursor-pointer items-center gap-0.5 rounded-lg border border-white/[0.08] bg-[#1D1D22] px-2 py-1 text-[11px] font-medium text-[#F8F8FA] hover:bg-[#2B2B31] disabled:opacity-35"
            >
              <span className="hidden xs:inline sm:inline">Next</span>
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Main Split: Unified Aeri Lyric Stage + WordInspector */}
      <div className="flex flex-col gap-5 lg:flex-row lg:items-start">
        <div className="min-w-0 flex-1 space-y-3">
          {miniPlayerSlot && <div className="lg:hidden">{miniPlayerSlot}</div>}

          {/* Unified Aeri Lyric Stage Card (with clean integrated controls on mobile, zero overlap!) */}
          <div className="flex flex-col overflow-hidden rounded-[22px] border border-white/[0.08] bg-[#0B0B0E]">
            {song.lines.length === 0 ? (
              <div className="flex min-h-[260px] flex-1 flex-col items-center justify-center p-6 text-center">
                <p className="text-sm font-medium text-[#F8F8FA]">
                  Lirik untuk lagu ini belum ditemukan otomatis.
                </p>
                <p className="mt-1 max-w-md text-xs text-[#9A9AA6]">
                  Sudah dicoba di Lyrics+, Unison, SimpMusic, NetEase, QQ Music, YouTube Music,
                  KuGou, dan LRCLIB. Kamu bisa cari manual, cari .LRC di web, atau tempel lirik
                  yang sudah disalin:
                </p>
                <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowLyricsModal(true)}
                    className="oled-pill inline-flex cursor-pointer items-center gap-2 rounded-full border border-white/[0.12] bg-[#2B2B31] px-4 py-2 text-xs font-semibold text-[#F8F8FA] hover:border-[#22D3EE]/45 hover:bg-[#383842]"
                  >
                    <Edit3 className="h-3.5 w-3.5 text-[#22D3EE]" />
                    <span>Cari / Tempel Lirik</span>
                  </button>
                  <a
                    href={buildWebLyricsSearchUrls(song.title, song.artist).lrcGoogleUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="oled-pill inline-flex items-center gap-1.5 rounded-full border border-[#22D3EE]/35 bg-[#22D3EE]/10 px-4 py-2 text-xs font-medium text-[#22D3EE] hover:bg-[#22D3EE]/20"
                  >
                    <Globe className="h-3.5 w-3.5" />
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
                          // fallback to modal paste tab
                        }
                        setShowLyricsModal(true);
                      })();
                    }}
                    className="oled-pill inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[#34D399]/35 bg-[#34D399]/10 px-4 py-2 text-xs font-medium text-[#34D399] hover:bg-[#34D399]/20"
                  >
                    <ClipboardPaste className="h-3.5 w-3.5" />
                    <span>Tempel Clipboard</span>
                  </button>
                </div>
              </div>
            ) : (
              <>
                {/* Card Top Bar: Progress + Fokus/Semua + Clean Opsi/Sync Toggle */}
                <div className="flex shrink-0 items-center justify-between gap-2 border-b border-white/[0.06] bg-[#141417]/85 px-3 py-2 sm:px-3.5">
                  <div className="flex items-center gap-2">
                    <span className="font-dotmatrix text-[11px] font-bold text-[#9A9AA6]">
                      {String(Math.max(1, focusIndex + 1)).padStart(2, '0')} /{' '}
                      {String(song.lines.length).padStart(2, '0')}
                    </span>
                    <div className="hidden h-1 w-20 overflow-hidden rounded-full bg-[#1D1D22] sm:block">
                      <div
                        style={{
                          width: `${Math.round(
                            ((Math.max(0, focusIndex) + 1) / song.lines.length) * 100
                          )}%`,
                        }}
                        className="h-full rounded-full bg-[#22D3EE] transition-all duration-300"
                      />
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={focusIndex <= 0}
                        onClick={() => handleStepLine(-1)}
                        title="Baris sebelumnya"
                        aria-label="Baris sebelumnya"
                        className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-lg border border-white/[0.08] bg-[#1D1D22] text-[#9A9AA6] hover:bg-[#2B2B31] hover:text-[#F8F8FA] disabled:opacity-30"
                      >
                        <ChevronUp className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={focusIndex >= song.lines.length - 1}
                        onClick={() => handleStepLine(1)}
                        title="Baris berikutnya"
                        aria-label="Baris berikutnya"
                        className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-lg border border-white/[0.08] bg-[#1D1D22] text-[#9A9AA6] hover:bg-[#2B2B31] hover:text-[#F8F8FA] disabled:opacity-30"
                      >
                        <ChevronDown className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <div className="inline-flex rounded-lg border border-white/[0.08] bg-[#1D1D22] p-0.5 text-[11px]">
                      <button
                        type="button"
                        onClick={() => setLyricsViewMode('spotify')}
                        className={`cursor-pointer rounded-md px-2.5 py-0.5 font-semibold transition ${
                          lyricsViewMode === 'spotify'
                            ? 'bg-[#2B2B31] text-[#22D3EE]'
                            : 'text-[#5A5A66] hover:text-[#9A9AA6]'
                        }`}
                      >
                        Fokus
                      </button>
                      <button
                        type="button"
                        onClick={() => setLyricsViewMode('all')}
                        className={`cursor-pointer rounded-md px-2.5 py-0.5 font-semibold transition ${
                          lyricsViewMode === 'all'
                            ? 'bg-[#2B2B31] text-[#F8F8FA]'
                            : 'text-[#5A5A66] hover:text-[#9A9AA6]'
                        }`}
                      >
                        Semua
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => setShowStudioTools((v) => !v)}
                      aria-expanded={showStudioTools}
                      title="Pengaturan tampilan & sync offset"
                      className={`inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg border px-2 text-[11px] font-medium transition-colors lg:hidden ${
                        showStudioTools || syncOffset !== 0
                          ? 'border-[#22D3EE]/45 bg-[#22D3EE]/12 text-[#22D3EE]'
                          : 'border-white/[0.08] bg-[#1D1D22] text-[#9A9AA6] hover:text-[#F8F8FA]'
                      }`}
                    >
                      <SlidersHorizontal className="h-3 w-3" />
                      <span>Opsi</span>
                    </button>
                  </div>
                </div>

                {/* Collapsible on Mobile / Clean Always-Visible Strip on Desktop: Sync Offset + Display Toggles */}
                <div
                  className={`${
                    showStudioTools ? 'flex' : 'hidden lg:flex'
                  } shrink-0 flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] bg-[#111115] px-3 py-2 sm:px-3.5`}
                >
                  {!isDemo && song.syncLevel !== 'unsynced' ? (
                    <div className="flex flex-wrap items-center gap-1 font-dotmatrix text-[11px]">
                      <span className="mr-1 text-[#5A5A66]">SYNC</span>
                      {([-0.5, -0.1] as const).map((d) => (
                        <button
                          key={d}
                          type="button"
                          onClick={() => void handleAdjustSyncOffset(d)}
                          title={`Lirik muncul ${Math.abs(d)} detik lebih cepat`}
                          className="cursor-pointer rounded-md border border-white/[0.08] bg-[#1D1D22] px-2 py-0.5 text-[#9A9AA6] hover:bg-[#2B2B31] hover:text-[#F8F8FA]"
                        >
                          {d}s
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={() => void handleAdjustSyncOffset(null)}
                        title="Reset offset ke 0.0s"
                        className={`cursor-pointer rounded-md border px-2 py-0.5 font-bold ${
                          syncOffset !== 0
                            ? 'border-[#22D3EE]/45 bg-[#22D3EE]/12 text-[#22D3EE]'
                            : 'border-white/[0.08] bg-[#08080A] text-[#9A9AA6]'
                        }`}
                      >
                        {syncOffset > 0 ? `+${syncOffset.toFixed(1)}s` : `${syncOffset.toFixed(1)}s`}
                      </button>
                      {([0.1, 0.5] as const).map((d) => (
                        <button
                          key={d}
                          type="button"
                          onClick={() => void handleAdjustSyncOffset(d)}
                          title={`Tunda lirik ${d} detik lebih lambat`}
                          className="cursor-pointer rounded-md border border-white/[0.08] bg-[#1D1D22] px-2 py-0.5 text-[#9A9AA6] hover:bg-[#2B2B31] hover:text-[#F8F8FA]"
                        >
                          +{d}s
                        </button>
                      ))}
                    </div>
                  ) : (
                    <span className="text-xs text-[#5A5A66]">
                      Ketuk atau seret {scriptLabel} untuk lihat arti &amp; bacaan
                    </span>
                  )}

                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    <div className="inline-flex rounded-lg border border-white/[0.08] bg-[#1D1D22] p-0.5">
                      <button
                        type="button"
                        disabled={switchingLang}
                        onClick={() => void handleSwitchLanguage('zh')}
                        title="Mode Mandarin (Pinyin)"
                        className={`cursor-pointer rounded-md px-2 py-0.5 font-dotmatrix text-[10px] font-bold transition ${
                          lang === 'zh'
                            ? 'bg-[#2B2B31] text-[#22D3EE]'
                            : 'text-[#5A5A66] hover:text-[#9A9AA6]'
                        }`}
                      >
                        ZH
                      </button>
                      <button
                        type="button"
                        disabled={switchingLang}
                        onClick={() => void handleSwitchLanguage('ja')}
                        title="Mode Jepang (Romaji)"
                        className={`cursor-pointer rounded-md px-2 py-0.5 font-dotmatrix text-[10px] font-bold transition ${
                          lang === 'ja'
                            ? 'bg-[#2B2B31] text-[#22D3EE]'
                            : 'text-[#5A5A66] hover:text-[#9A9AA6]'
                        }`}
                      >
                        JA
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => void onUpdateSettings({ showPinyin: !settings.showPinyin })}
                      className={`cursor-pointer rounded-lg border px-2.5 py-1 font-medium ${
                        settings.showPinyin
                          ? 'border-[#22D3EE]/45 bg-[#2B2B31] text-[#F8F8FA]'
                          : 'border-white/[0.06] bg-[#1D1D22] text-[#5A5A66] hover:text-[#9A9AA6]'
                      }`}
                    >
                      {readingLabel}
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        void onUpdateSettings({ showTranslation: !settings.showTranslation })
                      }
                      className={`cursor-pointer rounded-lg border px-2.5 py-1 font-medium ${
                        settings.showTranslation
                          ? 'border-[#22D3EE]/45 bg-[#2B2B31] text-[#F8F8FA]'
                          : 'border-white/[0.06] bg-[#1D1D22] text-[#5A5A66] hover:text-[#9A9AA6]'
                      }`}
                    >
                      Arti Baris
                    </button>

                    <button
                      type="button"
                      onClick={() => void onUpdateSettings({ enableSweep: !settings.enableSweep })}
                      className={`cursor-pointer rounded-lg border px-2.5 py-1 font-medium ${
                        settings.enableSweep
                          ? 'border-[#34D399]/45 bg-[#2B2B31] text-[#F8F8FA]'
                          : 'border-white/[0.06] bg-[#1D1D22] text-[#5A5A66] hover:text-[#9A9AA6]'
                      }`}
                    >
                      Wave
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        void onUpdateSettings({ autoPauseOnClick: !settings.autoPauseOnClick })
                      }
                      className={`cursor-pointer rounded-lg border px-2.5 py-1 font-medium ${
                        settings.autoPauseOnClick
                          ? 'border-[#F59E0B]/45 bg-[#2B2B31] text-[#F8F8FA]'
                          : 'border-white/[0.06] bg-[#1D1D22] text-[#5A5A66] hover:text-[#9A9AA6]'
                      }`}
                    >
                      Auto-Pause
                    </button>
                  </div>
                </div>

                {/* Spacious Aeri Lyrics Viewport */}
                <div className="flex h-[270px] min-h-0 flex-col sm:h-[330px] lg:h-[clamp(300px,calc(100vh-27rem),460px)]">
                  {lyricsViewMode === 'spotify' ? (
                    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-3 py-3 sm:px-5">
                      <div className="my-auto grid grid-cols-1 [grid-template-areas:'stage'] items-center">
                        {/* Layer 1: Smooth Entering/Exiting Aeri Interlude & Melody Stage */}
                        <div
                          aria-hidden={!playbackState.inMelody}
                          className={`[grid-area:stage] w-full min-w-0 space-y-2 transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                            playbackState.inMelody
                              ? 'pointer-events-auto translate-y-0 scale-100 opacity-100'
                              : 'pointer-events-none -translate-y-3 scale-[0.985] opacity-0'
                          }`}
                        >
                          {displayMelodyKind !== 'intro' &&
                            (displayMelodyNextIdx > 0 || displayMelodyKind === 'outro') && (
                              <button
                                type="button"
                                onClick={() => {
                                  const prevIdx =
                                    displayMelodyKind === 'outro'
                                      ? song.lines.length - 1
                                      : displayMelodyNextIdx - 1;
                                  const targetLine = song.lines[prevIdx];
                                  if (targetLine) handleSeekLine(targetLine);
                                }}
                                title="Putar ulang baris sebelumnya"
                                className="w-full cursor-pointer truncate rounded-xl px-3 py-1.5 text-left text-xs text-white/35 transition hover:bg-white/[0.04] hover:text-white/75 sm:text-sm"
                              >
                                <span className="hanzi-font">
                                  {
                                    song.lines[
                                      displayMelodyKind === 'outro'
                                        ? song.lines.length - 1
                                        : displayMelodyNextIdx - 1
                                    ]?.rawText
                                  }
                                </span>
                              </button>
                            )}

                          {/* Aeri Breathing Dots + Melody Spectrum Card */}
                          <div
                            className={`relative overflow-hidden rounded-2xl border bg-[#141417]/90 px-4 py-4 text-center transition-all duration-400 ease-[cubic-bezier(0.22,1,0.36,1)] sm:px-5 sm:py-5 ${
                              isPlaying
                                ? 'border-[#22D3EE]/30 shadow-[0_0_24px_rgba(34,211,238,0.08)]'
                                : 'border-white/[0.08]'
                            }`}
                          >
                            <span
                              aria-hidden="true"
                              className={`pointer-events-none absolute bottom-3 left-0 top-3 w-[3px] rounded-r-full bg-gradient-to-b from-[#22D3EE] via-[#34D399] to-[#A78BFA] shadow-[0_0_12px_rgba(34,211,238,0.6)] transition-opacity duration-300 ${
                                isPlaying ? 'opacity-100' : 'opacity-35'
                              }`}
                            />

                            {/* Aeri-style 3 breathing instrumental dots */}
                            <div className="mb-3 flex items-center justify-center gap-2.5" aria-hidden="true">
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
                            </div>

                            <div className="flex flex-wrap items-center justify-center gap-2">
                              <span className="inline-flex items-center gap-1.5 rounded-lg border border-[#22D3EE]/35 bg-[#22D3EE]/10 px-2.5 py-1 text-xs font-semibold text-[#22D3EE]">
                                <Music2 className="h-3.5 w-3.5" />
                                <span>
                                  {displayMelodyKind === 'intro'
                                    ? 'Melodi Intro'
                                    : displayMelodyKind === 'outro'
                                      ? 'Melodi Outro'
                                      : 'Melodi / Instrumental'}
                                </span>
                              </span>

                              {audioGraph?.supported && (
                                <button
                                  type="button"
                                  disabled={audioGraph.isConnecting}
                                  onClick={() => {
                                    if (audioGraph.isConnected) audioGraph.disconnect();
                                    else void audioGraph.connect();
                                  }}
                                  title={
                                    audioGraph.isConnected
                                      ? 'Audio Graph FFT aktif (klik untuk matikan)'
                                      : 'Hubungkan Audio Graph Web Audio API agar grafik & jeda mengikuti suara asli lagu'
                                  }
                                  className={`oled-pill inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors duration-200 ${
                                    audioGraph.isConnected
                                      ? 'border-[#34D399]/45 bg-[#34D399]/10 text-[#34D399]'
                                      : 'border-white/[0.08] bg-[#1D1D22] text-[#9A9AA6] hover:border-[#22D3EE]/40 hover:text-[#F8F8FA]'
                                  }`}
                                >
                                  {audioGraph.isConnecting ? (
                                    <Loader2 className="h-3 w-3 animate-spin" />
                                  ) : (
                                    <span
                                      className={`h-1.5 w-1.5 rounded-full ${
                                        audioGraph.isConnected
                                          ? 'bg-[#34D399] shadow-[0_0_6px_#34D399]'
                                          : 'bg-[#5A5A66]'
                                      }`}
                                    />
                                  )}
                                  <Activity className="h-3 w-3" />
                                  <span>
                                    {audioGraph.isConnected
                                      ? `Live FFT ${audioGraph.telemetry.peakDb}dB`
                                      : 'Audio Graph'}
                                  </span>
                                </button>
                              )}
                            </div>

                            <div className="mx-auto mt-3 max-w-xs">
                              <MelodySpectrumVisualizer
                                isPlaying={isPlaying}
                                playbackRate={playbackRate}
                                volume={volume}
                                analyzer={audioGraph?.analyzer}
                                isLiveAudioGraph={Boolean(audioGraph?.isConnected)}
                              />
                            </div>

                            <div className="mt-2.5 flex flex-wrap items-center justify-center gap-2 text-xs font-medium text-[#F8F8FA] sm:text-sm">
                              <span>
                                {displayMelodyKind === 'outro'
                                  ? 'Bagian penutup lagu'
                                  : displaySecondsUntilNext > 0.5
                                    ? `Vokal masuk lagi dalam ${Math.ceil(displaySecondsUntilNext)} dtk`
                                    : isPlaying
                                      ? 'Bersiap ke baris berikutnya...'
                                      : 'Pemutaran dijeda'}
                              </span>
                              {playbackState.acousticTriggered && (
                                <span className="rounded-md border border-[#34D399]/30 bg-[#34D399]/10 px-2 py-0.5 font-dotmatrix text-[9px] uppercase text-[#34D399]">
                                  AKUSTIK
                                </span>
                              )}
                            </div>

                            {audioGraph?.errorMsg && (
                              <div className="mt-2 flex items-center justify-center gap-2 text-[11px] text-[#F59E0B]">
                                <span>{audioGraph.errorMsg}</span>
                                <button
                                  type="button"
                                  onClick={audioGraph.clearError}
                                  className="underline hover:text-[#F8F8FA]"
                                >
                                  Tutup
                                </button>
                              </div>
                            )}
                          </div>

                          {/* Upcoming vocal line preview */}
                          {displayMelodyNextIdx >= 0 && song.lines[displayMelodyNextIdx] && (
                            <button
                              type="button"
                              onClick={() => handleSeekLine(song.lines[displayMelodyNextIdx])}
                              title="Lompat ke baris berikutnya"
                              className="w-full cursor-pointer truncate rounded-xl px-3 py-1.5 text-left text-xs text-white/45 transition hover:bg-white/[0.04] hover:text-white sm:text-sm"
                            >
                              <span className="mr-2 font-dotmatrix text-[10px] text-[#22D3EE]">
                                NEXT
                              </span>
                              <span className="hanzi-font">
                                {song.lines[displayMelodyNextIdx].rawText}
                              </span>
                            </button>
                          )}
                        </div>

                        {/* Layer 2: Aeri Focused Vocal Stage */}
                        <div
                          aria-hidden={playbackState.inMelody}
                          className={`[grid-area:stage] w-full min-w-0 transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                            !playbackState.inMelody
                              ? 'pointer-events-auto translate-y-0 scale-100 opacity-100'
                              : 'pointer-events-none translate-y-3 scale-[0.985] opacity-0'
                          }`}
                        >
                          <div key={focusIndex} className="animate-lyric-line-enter space-y-2.5">
                            {/* Previous Line Preview (Aeri soft depth blur when playing) */}
                            {focusIndex > 0 ? (
                              <button
                                type="button"
                                onClick={() => handleSeekLine(song.lines[focusIndex - 1])}
                                title="Putar baris sebelumnya"
                                className={`w-full cursor-pointer truncate rounded-xl px-3 py-1 text-left text-xs text-white/40 transition-all duration-300 hover:bg-white/[0.04] hover:text-white/85 hover:blur-0 sm:text-sm ${
                                  isPlaying ? 'blur-[0.5px]' : ''
                                }`}
                              >
                                <span className="hanzi-font">
                                  {song.lines[focusIndex - 1].rawText}
                                </span>
                              </button>
                            ) : (
                              <div className="px-3 py-0.5 font-dotmatrix text-[10px] uppercase tracking-wider text-white/25">
                                AWAL LIRIK
                              </div>
                            )}

                            {/* Current Active Focused Line (Aeri Hero Wave) */}
                            {song.lines[focusIndex] && (
                              <LyricLineRow
                                line={song.lines[focusIndex]}
                                isActive={
                                  activeLineIndex === focusIndex ||
                                  song.syncLevel === 'unsynced' ||
                                  isDemo
                                }
                                isPlaying={isPlaying}
                                focusMode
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

                            {/* Next Line Preview */}
                            {focusIndex + 1 < song.lines.length ? (
                              <button
                                type="button"
                                onClick={() => handleSeekLine(song.lines[focusIndex + 1])}
                                title="Lompat ke baris berikutnya"
                                className={`w-full cursor-pointer truncate rounded-xl px-3 py-1 text-left text-xs text-white/40 transition-all duration-300 hover:bg-white/[0.04] hover:text-white/85 hover:blur-0 sm:text-sm ${
                                  isPlaying ? 'blur-[0.5px]' : ''
                                }`}
                              >
                                <span className="hanzi-font">
                                  {song.lines[focusIndex + 1].rawText}
                                </span>
                              </button>
                            ) : (
                              <div className="px-3 py-0.5 font-dotmatrix text-[10px] uppercase tracking-wider text-white/25">
                                AKHIR LIRIK
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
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
                      className="aeri-lyrics-mask min-h-0 flex-1 space-y-1.5 overflow-y-auto px-2.5 py-6 sm:px-4"
                    >
                      {song.lines.map((line) => {
                        const showBanner =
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
                                showBanner
                                  ? 'my-1.5 grid-rows-[1fr] opacity-100'
                                  : 'pointer-events-none my-0 grid-rows-[0fr] opacity-0'
                              }`}
                            >
                              <div className="overflow-hidden">
                                <div className="flex items-center justify-between gap-3 rounded-xl border border-[#22D3EE]/30 bg-[#22D3EE]/10 px-3.5 py-2 text-xs text-[#22D3EE]">
                                  <span className="inline-flex shrink-0 items-center gap-2 font-medium">
                                    <span className="inline-flex items-center gap-1" aria-hidden="true">
                                      {[0, 1, 2].map((dotIdx) => (
                                        <span
                                          key={dotIdx}
                                          style={{
                                            animationDelay: `${dotIdx * 190}ms`,
                                            animationPlayState: isPlaying ? 'running' : 'paused',
                                          }}
                                          className="animate-aeri-dot h-1.5 w-1.5 rounded-full bg-[#22D3EE]"
                                        />
                                      ))}
                                    </span>
                                    <span>
                                      {playbackState.melodyKind === 'intro'
                                        ? 'Melodi Intro'
                                        : 'Melodi / Instrumental'}
                                    </span>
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
                                    <span className="shrink-0 font-dotmatrix text-[11px]">
                                      -{Math.ceil(playbackState.secondsUntilNext)}s
                                    </span>
                                  )}
                                </div>
                              </div>
                            </div>
                            <LyricLineRow
                              line={line}
                              isActive={line.index === activeLineIndex}
                              isPlaying={isPlaying}
                              distanceFromActive={dist}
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
                      <div
                        className={`accordion-row ${
                          playbackState.inMelody && playbackState.melodyKind === 'outro'
                            ? 'my-1.5 grid-rows-[1fr] opacity-100'
                            : 'pointer-events-none my-0 grid-rows-[0fr] opacity-0'
                        }`}
                      >
                        <div className="overflow-hidden">
                          <div className="flex items-center justify-between gap-3 rounded-xl border border-[#22D3EE]/30 bg-[#22D3EE]/10 px-3.5 py-2 text-xs font-medium text-[#22D3EE]">
                            <span className="inline-flex shrink-0 items-center gap-2">
                              <Music2 className="h-3.5 w-3.5" />
                              <span>Melodi Outro</span>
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
                          </div>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </>
            )}

            {/* Clean Integrated Playback Controls Footer (NEVER overlaps lyrics on mobile!) */}
            {!isDemo && (
              <div className="shrink-0 border-t border-white/[0.08] bg-[#141417]/95 px-3 py-2.5 sm:px-4">
                <div className="flex items-center justify-between gap-2">
                  {/* Left: Transport + Crisp Clock */}
                  <div className="flex items-center gap-1.5 sm:gap-2">
                    <button
                      type="button"
                      onClick={() => handleStepLine(-1)}
                      title="Baris sebelumnya"
                      aria-label="Baris sebelumnya"
                      className="oled-pill inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border border-white/[0.08] bg-[#1D1D22] text-[#9A9AA6] hover:bg-[#2B2B31] hover:text-[#F8F8FA] sm:h-9 sm:w-9"
                    >
                      <SkipBack className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
                    </button>

                    <button
                      type="button"
                      onClick={onTogglePlay}
                      aria-label={isPlaying ? 'Pause' : 'Play'}
                      className={`oled-pill inline-flex h-10 w-10 cursor-pointer items-center justify-center rounded-full border text-[#F8F8FA] transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                        isPlaying
                          ? 'border-[#22D3EE]/55 bg-[#2B2B31] text-[#22D3EE] shadow-[0_0_16px_rgba(34,211,238,0.28)]'
                          : 'border-white/[0.14] bg-[#2B2B31] hover:bg-[#383842]'
                      }`}
                    >
                      <PlayPauseIcon isPlaying={isPlaying} className="h-4 w-4" />
                    </button>

                    <button
                      type="button"
                      onClick={() => handleStepLine(1)}
                      title="Baris berikutnya"
                      aria-label="Baris berikutnya"
                      className="oled-pill inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border border-white/[0.08] bg-[#1D1D22] text-[#9A9AA6] hover:bg-[#2B2B31] hover:text-[#F8F8FA] sm:h-9 sm:w-9"
                    >
                      <SkipForward className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
                    </button>

                    <div className="ml-0.5 flex items-center gap-1.5 rounded-lg border border-white/[0.06] bg-[#08080A] px-2.5 py-1">
                      <DotMatrixCounter
                        value={formatClock(currentTime)}
                        chromatic={isPlaying}
                        animated={false}
                        className="text-[11px] font-bold text-[#F8F8FA] sm:text-xs"
                      />
                      <span className="font-dotmatrix text-[10px] text-[#5A5A66]">/</span>
                      <span className="font-dotmatrix text-[11px] text-[#9A9AA6] sm:text-xs">
                        {formatClock(duration)}
                      </span>
                    </div>
                  </div>

                  {/* Right: Compact Controls (Inline Slider on Desktop, Tidy Popover on Mobile) */}
                  <div className="flex items-center gap-1.5 text-xs">
                    {/* Desktop Inline Volume */}
                    <div className="hidden items-center gap-2 rounded-lg border border-white/[0.06] bg-[#1D1D22] px-2.5 py-1.5 sm:flex">
                      <button
                        type="button"
                        onClick={() => onSetVolume(volume === 0 ? 100 : 0)}
                        aria-label={volume === 0 ? 'Unmute' : 'Mute'}
                        title={volume === 0 ? 'Nyalakan suara' : 'Bisukan'}
                        className="cursor-pointer text-[#9A9AA6] hover:text-[#F8F8FA]"
                      >
                        {volume === 0 ? (
                          <VolumeX className="h-3.5 w-3.5 text-[#FF455E]" />
                        ) : (
                          <Volume2 className="h-3.5 w-3.5 text-[#22D3EE]" />
                        )}
                      </button>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        value={volume}
                        aria-label="Volume lagu"
                        onChange={(e) => onSetVolume(Number(e.target.value))}
                        className="h-1 w-16 cursor-pointer accent-[#22D3EE]"
                      />
                      <span className="w-8 text-right font-dotmatrix text-[11px] text-[#9A9AA6]">
                        {volume}%
                      </span>
                    </div>

                    {/* Mobile Volume Toggle Icon */}
                    <button
                      type="button"
                      onClick={() => setShowMobileVolume((v) => !v)}
                      aria-expanded={showMobileVolume}
                      aria-label="Atur volume"
                      title="Atur volume"
                      className={`inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border sm:hidden ${
                        showMobileVolume || volume === 0
                          ? 'border-[#22D3EE]/45 bg-[#22D3EE]/12 text-[#22D3EE]'
                          : 'border-white/[0.08] bg-[#1D1D22] text-[#9A9AA6]'
                      }`}
                    >
                      {volume === 0 ? (
                        <VolumeX className="h-3.5 w-3.5 text-[#FF455E]" />
                      ) : (
                        <Volume2 className="h-3.5 w-3.5" />
                      )}
                    </button>

                    {/* Speed Control (cycle button on mobile, select on desktop) */}
                    <button
                      type="button"
                      onClick={() => {
                        const nextRate = playbackRate === 1 ? 0.75 : playbackRate === 0.75 ? 0.5 : 1;
                        onSetPlaybackRate(nextRate);
                      }}
                      title="Ganti kecepatan putar"
                      className="inline-flex h-8 cursor-pointer items-center justify-center rounded-lg border border-white/[0.08] bg-[#1D1D22] px-2 font-dotmatrix text-[11px] font-bold text-[#F8F8FA] sm:hidden"
                    >
                      {playbackRate}x
                    </button>
                    <select
                      value={playbackRate}
                      onChange={(e) => onSetPlaybackRate(Number(e.target.value))}
                      aria-label="Kecepatan putar"
                      className="hidden cursor-pointer rounded-lg border border-white/[0.08] bg-[#1D1D22] px-2.5 py-1.5 font-dotmatrix text-xs text-[#F8F8FA] focus:border-[#22D3EE]/50 focus:outline-none sm:block"
                    >
                      <option value={0.5}>0.5x</option>
                      <option value={0.75}>0.75x</option>
                      <option value={1}>1.0x</option>
                    </select>

                    {/* Loop Active Line */}
                    <button
                      type="button"
                      onClick={() => setLoopLine((v) => !v)}
                      title={loopLine ? 'Matikan Loop Baris' : 'Ulangi Baris Ini'}
                      aria-pressed={loopLine}
                      className={`oled-pill inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg border px-2 text-xs font-medium sm:h-auto sm:px-2.5 sm:py-1.5 ${
                        loopLine
                          ? 'border-[#34D399]/50 bg-[#34D399]/12 text-[#34D399]'
                          : 'border-white/[0.08] bg-[#1D1D22] text-[#9A9AA6] hover:bg-[#2B2B31] hover:text-[#F8F8FA]'
                      }`}
                    >
                      <Repeat className="h-3.5 w-3.5" />
                      <span className="hidden sm:inline">Loop</span>
                    </button>

                    {audioGraph?.supported && (
                      <button
                        type="button"
                        disabled={audioGraph.isConnecting}
                        onClick={() => {
                          if (audioGraph.isConnected) audioGraph.disconnect();
                          else void audioGraph.connect();
                        }}
                        title={
                          audioGraph.isConnected
                            ? `Audio Graph aktif (${audioGraph.telemetry.peakDb} dB) · Klik untuk putuskan`
                            : 'Aktifkan deteksi Audio Graph Web Audio API (FFT Tab)'
                        }
                        className={`oled-pill hidden cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium md:inline-flex ${
                          audioGraph.isConnected
                            ? 'border-[#34D399]/50 bg-[#34D399]/12 text-[#34D399]'
                            : 'border-white/[0.08] bg-[#1D1D22] text-[#9A9AA6] hover:border-[#22D3EE]/40 hover:bg-[#2B2B31] hover:text-[#F8F8FA]'
                        }`}
                      >
                        {audioGraph.isConnecting ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <Activity className="h-3 w-3" />
                        )}
                        <span>{audioGraph.isConnected ? 'FFT Live' : 'FFT'}</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Expandable Mobile Volume Slider Drawer */}
                {showMobileVolume && (
                  <div className="mt-2.5 flex items-center gap-2.5 rounded-xl border border-white/[0.08] bg-[#0B0B0E] px-3 py-2 sm:hidden">
                    <button
                      type="button"
                      onClick={() => onSetVolume(volume === 0 ? 100 : 0)}
                      aria-label={volume === 0 ? 'Unmute' : 'Mute'}
                      className="text-[#9A9AA6]"
                    >
                      {volume === 0 ? (
                        <VolumeX className="h-4 w-4 text-[#FF455E]" />
                      ) : (
                        <Volume2 className="h-4 w-4 text-[#22D3EE]" />
                      )}
                    </button>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={volume}
                      aria-label="Volume lagu"
                      onChange={(e) => onSetVolume(Number(e.target.value))}
                      className="h-1.5 flex-1 cursor-pointer accent-[#22D3EE]"
                    />
                    <span className="w-9 text-right font-dotmatrix text-xs text-[#F8F8FA]">
                      {volume}%
                    </span>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Floating Spinning Vinyl Disc on Mobile ONLY when YouTube Player scrolls out of view */}
          {!isDemo && ytScrolledAway && (
            <button
              type="button"
              onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
              aria-label="Kembali ke pemutar YouTube"
              title="Lihat pemutar YouTube di atas"
              className={`fixed bottom-[82px] right-4 z-30 flex h-13 w-13 cursor-pointer items-center justify-center rounded-full border transition-all duration-300 hover:scale-105 active:scale-95 lg:hidden ${
                isPlaying
                  ? 'border-[#22D3EE]/50 shadow-[0_8px_24px_rgba(0,0,0,0.8),0_0_16px_rgba(34,211,238,0.22)]'
                  : 'border-white/15 opacity-85 shadow-[0_8px_20px_rgba(0,0,0,0.75)] hover:opacity-100'
              }`}
              style={{
                background:
                  'radial-gradient(circle at center, #141417 0%, #09090C 48%, #16161C 68%, #09090C 84%, #1A1A22 100%)',
              }}
            >
              <span
                ref={vinylRotorRef}
                className="relative flex h-full w-full items-center justify-center rounded-full will-change-transform"
                style={{
                  backgroundImage:
                    'repeating-radial-gradient(circle at center, rgba(255,255,255,0.06) 0 1px, transparent 1px 4px), conic-gradient(from 40deg, transparent 0deg, rgba(255,255,255,0.13) 28deg, transparent 62deg, transparent 215deg, rgba(34,211,238,0.18) 246deg, transparent 282deg)',
                }}
              >
                <span className="relative flex h-6 w-6 items-center justify-center overflow-hidden rounded-full border border-white/25 bg-[#1D1D22]">
                  {song.thumbnailUrl ? (
                    <img
                      src={song.thumbnailUrl}
                      alt=""
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <Disc3 className="h-3.5 w-3.5 text-[#22D3EE]" />
                  )}
                  <span className="absolute h-1.5 w-1.5 rounded-full bg-[#08080A] ring-1 ring-white/40" />
                </span>
              </span>
            </button>
          )}
        </div>

        {/* Right Panel (Desktop) / Bottom Sheet (Mobile) */}
        {selectedDetail ? (
          <WordInspector
            detail={selectedDetail}
            language={lang}
            contextLine={selectedLine?.rawText}
            onSelectSubChar={handleInspectSubChar}
            onSaveFlashcard={handleSaveSingleCard}
            alreadySaved={savedTargetsSet.has(selectedDetail.word)}
            onAudioStart={onPause}
            onClose={() => {
              setSelectedDetail(null);
              setSelectedWord(null);
              setSelectedSpan(null);
            }}
          />
        ) : (
          <aside className="hidden lg:block lg:w-[360px] lg:shrink-0">
            <div className="sticky top-20 flex h-[clamp(300px,calc(100vh-28.5rem),480px)] flex-col items-center justify-center rounded-[22px] border border-dashed border-white/[0.08] bg-[#141417]/60 p-6 text-center">
              <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-2xl border border-white/[0.08] bg-[#1D1D22] font-hanzi text-lg text-[#22D3EE]">
                {lang === 'ja' ? 'あ' : '字'}
              </div>
              <div className="text-sm font-semibold text-[#F8F8FA]">
                Inspektor {scriptLabel}
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-[#9A9AA6]">
                Klik kata atau seret (drag) beberapa huruf {lang === 'ja' ? 'Jepang' : 'Mandarin'}{' '}
                yang bersebelahan untuk menggabungkan &amp; melihat arti barunya.
              </p>
            </div>
          </aside>
        )}
      </div>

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
