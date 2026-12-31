import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Clock, Eye, Flame, Home, Info, Layers, Loader2, Play, Square, Volume2, VolumeX } from 'lucide-react';
import { getLanguageAdapter, getScriptLabel, getTtsLang } from '../../core/language/registry';
import {
  batchTranslateWordsToIndo,
  getInstantIndoDefinitions,
  looksLikeEnglishDefinitions,
  translateDefinitionsToIndo,
} from '../../core/lyrics/indoDictionary';
import {
  isStaleFallbackTranslation,
  translateLyricLines,
} from '../../core/lyrics/translator';
import {
  SHORT_TERM_MAX_MS,
  applyCardRating,
  formatCountdown,
  getCardPhase,
  previewRatingIntervals,
  type AnkiPhase,
} from '../../core/srs/fsrsEngine';
import { STREAK_DAILY_TARGET } from '../../core/srs/streakEngine';
import { saveFlashcard } from '../../core/storage/db';
import { speakMandarin, stopTts } from '../../core/tts/ttsService';
import type { Deck, Flashcard, Rating, Song, WordDetail } from '../../core/types';
import {
  DotMatrixCounter,
  PixelCheckBadge,
} from '../components/DotMatrixPrimitives';
import { WordInspector } from '../components/WordInspector';
import {
  buildConnectedTokenFlags,
  useDragMergeSelection,
  type DragSpan,
} from '../hooks/useDragMergeSelection';

interface FlashcardPageProps {
  deck: Deck | null;
  queue: Flashcard[];
  waitingQueue?: Flashcard[];
  songs?: Song[];
  isPlaying: boolean;
  currentTime: number;
  activeVideoId: string | null;
  volume?: number;
  onPreloadVideo?: (videoId: string) => void;
  onSetVolume?: (volume: number) => void;
  onPlayClip: (startTime: number, endTime: number, videoId: string) => void;
  onPauseVideo: () => void;
  onCardReviewed: (updatedCard: Flashcard) => Promise<void>;
  todayEasyCount?: number;
  onRecordEasyWord?: (targetText: string) => Promise<void>;
  onBack: () => void;
  onGoHome?: () => void;
  miniPlayerSlot?: React.ReactNode;
}

function getCardStateLabel(card: Flashcard): {
  phase: AnkiPhase;
  label: string;
  hint: string;
  dotClass: string;
  textClass: string;
} {
  const phase = getCardPhase(card);
  if (phase === 'new') {
    return {
      phase,
      label: 'New',
      hint: 'Belum dipelajari sama sekali',
      dotClass: 'bg-[#38BDF8]',
      textClass: 'text-[#38BDF8]',
    };
  }
  if (phase === 'learn') {
    return {
      phase,
      label: 'Learn',
      hint: 'Baru dipelajari tapi masih belum hafal',
      dotClass: 'bg-[#FFA524]',
      textClass: 'text-[#FFA524]',
    };
  }
  return {
    phase,
    label: 'Review',
    hint: 'Mengulangi kembali dari sesi sebelumnya',
    dotClass: 'bg-[#34D399]',
    textClass: 'text-[#34D399]',
  };
}

export const FlashcardPage: React.FC<FlashcardPageProps> = ({
  deck,
  queue,
  waitingQueue = [],
  songs,
  isPlaying,
  currentTime,
  activeVideoId,
  volume = 100,
  onPreloadVideo,
  onSetVolume,
  onPlayClip,
  onPauseVideo,
  onCardReviewed,
  todayEasyCount = 0,
  onRecordEasyWord,
  onBack,
  onGoHome,
  miniPlayerSlot,
}) => {
  const [activeQueue, setActiveQueue] = useState<Flashcard[]>(() => queue);
  const [waitingCards, setWaitingCards] = useState<Flashcard[]>(() =>
    [...waitingQueue].sort((a, b) => a.dueAt - b.dueAt)
  );
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const hydratedRef = useRef(queue.length > 0 || waitingQueue.length > 0);
  const [revealed, setRevealed] = useState(false);
  const [inspectedDetail, setInspectedDetail] = useState<WordDetail | null>(null);
  const [inspectedSpan, setInspectedSpan] = useState<{
    scope: 'target' | 'context';
    span: DragSpan;
  } | null>(null);
  const [sessionReviewed, setSessionReviewed] = useState(0);
  const [nonAgainCount, setNonAgainCount] = useState(0);
  const [fetchedSentenceTranslation, setFetchedSentenceTranslation] = useState('');
  const [cardIndoDefs, setCardIndoDefs] = useState<{ cardId: string; definitions: string[] } | null>(
    null
  );
  const [translatingCardDefs, setTranslatingCardDefs] = useState(false);
  const [isSpeakingTts, setIsSpeakingTts] = useState(false);
  const [ttsError, setTtsError] = useState<string | null>(null);
  const sessionStartRef = useRef<number>(Date.now());
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

  // If FlashcardPage mounted while parent queue was still hydrating, populate once while untouched
  useEffect(() => {
    if (hydratedRef.current || sessionReviewed > 0) return;
    if (queue.length > 0 || waitingQueue.length > 0) {
      hydratedRef.current = true;
      setActiveQueue(queue);
      setWaitingCards([...waitingQueue].sort((a, b) => a.dueAt - b.dueAt));
    }
  }, [queue, waitingQueue, sessionReviewed]);

  // Real-clock 1s timer: promote learning cards strictly when dueAt <= Date.now()
  useEffect(() => {
    if (waitingCards.length === 0) return;
    const interval = window.setInterval(() => {
      const tick = Date.now();
      setNowMs(tick);
      setWaitingCards((prev) => {
        const ready = prev.filter((c) => c.dueAt <= tick);
        if (ready.length === 0) return prev;
        const stillWaiting = prev.filter((c) => c.dueAt > tick);
        setActiveQueue((curr) => {
          const existingIds = new Set(curr.map((c) => c.id));
          const toInsert = ready.filter((c) => !existingIds.has(c.id));
          if (toInsert.length === 0) return curr;
          // Insert immediately after the card currently being viewed so it never interrupts mid-read
          if (curr.length === 0) return toInsert;
          return [curr[0], ...toInsert, ...curr.slice(1)];
        });
        return stillWaiting;
      });
    }, 1000);
    return () => window.clearInterval(interval);
  }, [waitingCards.length]);

  const currentCard = activeQueue[0] ?? null;

  const songMatch = useMemo(
    () => (currentCard ? songs?.find((s) => s.id === currentCard.songId) : undefined),
    [currentCard, songs]
  );

  const cardLang: 'zh' | 'ja' =
    currentCard?.language ?? songMatch?.language ?? deck?.language ?? 'zh';
  const cardAdapter = getLanguageAdapter(cardLang);
  const scriptLabel = getScriptLabel(cardLang);

  const targetTokens = useMemo(() => {
    if (!currentCard) return [];
    return cardAdapter.tokenize(currentCard.targetText);
  }, [currentCard, cardAdapter]);

  const lineTokens = useMemo(() => {
    if (!currentCard) return [];
    return cardAdapter.tokenize(currentCard.lineText);
  }, [currentCard, cardAdapter]);

  const storedSentenceTranslation = useMemo(() => {
    if (!currentCard) return '';
    const candidate =
      currentCard.lineTranslation ||
      songMatch?.lines.find((l) => l.index === currentCard.lineIndex)?.translation ||
      '';
    if (!candidate || isStaleFallbackTranslation(candidate)) return '';
    return candidate;
  }, [currentCard, songMatch]);

  const sentenceTranslation = storedSentenceTranslation || fetchedSentenceTranslation;

  useEffect(() => {
    setFetchedSentenceTranslation('');
  }, [currentCard?.id]);

  // Silently prefetch natural Indonesian definitions for the active card (still strictly hidden until revealed)
  useEffect(() => {
    if (!currentCard) {
      setCardIndoDefs(null);
      setTranslatingCardDefs(false);
      return;
    }

    let cancelled = false;
    const cardId = currentCard.id;

    if (currentCard.mode === 'sentence') {
      const parsedPairs = currentCard.definitions
        .map((entry) => {
          const sepIdx = entry.indexOf(': ');
          if (sepIdx <= 0) return null;
          return {
            word: entry.slice(0, sepIdx).trim(),
            def: entry.slice(sepIdx + 2).trim(),
          };
        })
        .filter((x): x is { word: string; def: string } => x !== null);

      if (parsedPairs.length === 0) {
        setCardIndoDefs(null);
        setTranslatingCardDefs(false);
        return;
      }

      const instantList = parsedPairs.map((p) => {
        const inst = getInstantIndoDefinitions(p.word, [p.def], cardLang);
        return `${p.word} · ${inst.definitions[0] ?? p.def}`;
      });
      setCardIndoDefs({ cardId, definitions: instantList });

      const signal = { cancelled: false };
      setTranslatingCardDefs(true);
      void batchTranslateWordsToIndo(
        parsedPairs.map((p) => ({ word: p.word, definitions: [p.def] })),
        cardLang,
        { signal }
      )
        .then((translatedMap) => {
          if (cancelled || signal.cancelled) return;
          const next = parsedPairs.map((p) => {
            const hit = translatedMap.get(p.word);
            return `${p.word} · ${hit?.[0] ?? p.def}`;
          });
          setCardIndoDefs({ cardId, definitions: next });
        })
        .catch(() => {
          // Keep offline instant list
        })
        .finally(() => {
          if (!cancelled) setTranslatingCardDefs(false);
        });

      return () => {
        cancelled = true;
        signal.cancelled = true;
      };
    }

    // Mode: vocab — check curated/cached Indonesian first, or detect raw English CC-CEDICT/JMdict cards
    const rawLookup = cardAdapter.isReady()
      ? cardAdapter.lookupWord(currentCard.targetText)?.definitions ?? []
      : [];
    const matchesRawEnglish =
      rawLookup.length > 0 &&
      currentCard.definitions.length > 0 &&
      currentCard.definitions[0] === rawLookup[0];

    const instant = getInstantIndoDefinitions(
      currentCard.targetText,
      currentCard.definitions,
      cardLang,
      { assumeSourceEnglish: matchesRawEnglish }
    );

    if (instant.isIndonesian) {
      setCardIndoDefs({ cardId, definitions: instant.definitions });
      setTranslatingCardDefs(false);
      return;
    }

    const shouldTranslate =
      matchesRawEnglish ||
      looksLikeEnglishDefinitions(currentCard.definitions) ||
      currentCard.definitions.length === 0;

    setCardIndoDefs({ cardId, definitions: instant.definitions });
    if (!shouldTranslate) {
      setTranslatingCardDefs(false);
      return;
    }

    setTranslatingCardDefs(true);
    void translateDefinitionsToIndo(
      currentCard.targetText,
      currentCard.definitions.length > 0 ? currentCard.definitions : rawLookup,
      cardLang,
      { forceTranslate: true }
    )
      .then((indoDefs) => {
        if (!cancelled && indoDefs.length > 0) {
          setCardIndoDefs({ cardId, definitions: indoDefs });
        }
      })
      .catch(() => {
        // Keep cleaned offline definitions
      })
      .finally(() => {
        if (!cancelled) setTranslatingCardDefs(false);
      });

    return () => {
      cancelled = true;
    };
  }, [currentCard, cardAdapter, cardLang]);

  useEffect(() => {
    if (!currentCard || !revealed || storedSentenceTranslation) return;
    let cancelled = false;
    void translateLyricLines(
      [
        {
          index: currentCard.lineIndex,
          startTime: currentCard.startTime,
          endTime: currentCard.endTime,
          rawText: currentCard.lineText,
          tokens: lineTokens,
        },
      ],
      'id',
      cardAdapter,
      cardLang
    ).then((res) => {
      if (!cancelled && res[0]?.translation) {
        setFetchedSentenceTranslation(res[0].translation);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [currentCard, revealed, storedSentenceTranslation, lineTokens, cardAdapter, cardLang]);

  const intervalLabels = useMemo(() => {
    if (!currentCard) return null;
    return previewRatingIntervals(currentCard);
  }, [currentCard]);

  const isDemoCard = currentCard?.videoId.startsWith('demo_') ?? false;

  // Pre-cue current card's YouTube video before clicking PUTAR KLIP LAGU so playback starts synchronously
  useEffect(() => {
    if (!currentCard || isDemoCard || isPlaying) return;
    if (onPreloadVideo && activeVideoId !== currentCard.videoId) {
      onPreloadVideo(currentCard.videoId);
    }
  }, [currentCard, isDemoCard, isPlaying, activeVideoId, onPreloadVideo]);

  const ttsWatchdogRef = useRef<number | null>(null);

  useEffect(() => {
    setIsSpeakingTts(false);
    setTtsError(null);
    return () => {
      if (ttsWatchdogRef.current !== null) {
        window.clearTimeout(ttsWatchdogRef.current);
        ttsWatchdogRef.current = null;
      }
    };
  }, [currentCard?.id]);

  const clipProgress = useMemo(() => {
    if (!currentCard || !isPlaying || activeVideoId !== currentCard.videoId || isDemoCard) {
      return 0;
    }
    const dur = Math.max(0.5, currentCard.endTime - currentCard.startTime);
    const activeDur = dur > 2.2 ? dur * 0.85 : dur;
    return Math.min(1, Math.max(0, (currentTime + 0.08 - currentCard.startTime) / activeDur));
  }, [currentCard, isPlaying, activeVideoId, currentTime, isDemoCard]);

  const handleInspectWord = useCallback(
    (word: string, spanInfo?: { scope: 'target' | 'context'; span: DragSpan }) => {
      const detail = cardAdapter.lookupWord(word);
      if (!detail) return;
      setInspectedSpan(spanInfo ?? null);
      setInspectedDetail(detail);
    },
    [cardAdapter]
  );

  const targetDrag = useDragMergeSelection({
    scopeId: `flash-target-${currentCard?.id ?? 'none'}`,
    tokens: targetTokens,
    enabled: Boolean(currentCard && revealed),
    getTokenPinyin: (w) => cardAdapter.getTokenPinyin(w),
    onSelectMerged: (merged, span) =>
      handleInspectWord(merged, { scope: 'target', span }),
  });

  const contextDrag = useDragMergeSelection({
    scopeId: `flash-context-${currentCard?.id ?? 'none'}`,
    tokens: lineTokens,
    enabled: Boolean(currentCard && revealed),
    getTokenPinyin: (w) => cardAdapter.getTokenPinyin(w),
    onSelectMerged: (merged, span) =>
      handleInspectWord(merged, { scope: 'context', span }),
  });

  const handlePlayClip = () => {
    if (!currentCard || isDemoCard) return;
    if (isPlaying && activeVideoId === currentCard.videoId) {
      onPauseVideo();
      return;
    }
    onPlayClip(currentCard.startTime, currentCard.endTime, currentCard.videoId);
  };

  const handleSpeakSlow = () => {
    if (!currentCard) return;
    onPauseVideo();
    setTtsError(null);
    if (ttsWatchdogRef.current !== null) {
      window.clearTimeout(ttsWatchdogRef.current);
      ttsWatchdogRef.current = null;
    }
    setIsSpeakingTts(true);
    let started = false;
    const ok = speakMandarin(currentCard.targetText, {
      rate: 0.68,
      lang: getTtsLang(cardLang),
      onStart: () => {
        started = true;
        if (ttsWatchdogRef.current !== null) {
          window.clearTimeout(ttsWatchdogRef.current);
          ttsWatchdogRef.current = null;
        }
        setIsSpeakingTts(true);
        setTtsError(null);
      },
      onEnd: () => {
        if (ttsWatchdogRef.current !== null) {
          window.clearTimeout(ttsWatchdogRef.current);
          ttsWatchdogRef.current = null;
        }
        setIsSpeakingTts(false);
      },
      onError: (reason) => {
        if (ttsWatchdogRef.current !== null) {
          window.clearTimeout(ttsWatchdogRef.current);
          ttsWatchdogRef.current = null;
        }
        setIsSpeakingTts(false);
        setTtsError(
          reason
            ? `TTS tidak tersedia di browser ini (${reason}). Gunakan Putar Klip Lagu.`
            : 'TTS tidak tersedia di browser ini.'
        );
      },
    });
    if (ok) {
      ttsWatchdogRef.current = window.setTimeout(() => {
        ttsWatchdogRef.current = null;
        if (!started) {
          stopTts();
          setIsSpeakingTts(false);
          setTtsError(
            'Browser/tab preview ini tidak mengeluarkan audio TTS sistem. Coba buka di Chrome/Edge biasa atau pakai Putar Klip Lagu.'
          );
        }
      }, 1500);
    }
  };

  const handleRate = useCallback(
    async (rating: Rating) => {
      if (!currentCard) return;
      stopTts();
      onPauseVideo();

      const now = new Date();
      const nowTime = now.getTime();
      const updated = applyCardRating(currentCard, rating, now);
      await saveFlashcard(updated);

      const remainingWaitMs = updated.dueAt - nowTime;
      const shouldWaitInSession = remainingWaitMs > 0 && remainingWaitMs <= SHORT_TERM_MAX_MS;

      setNowMs(nowTime);
      setActiveQueue((prev) => prev.filter((c) => c.id !== currentCard.id));
      if (shouldWaitInSession) {
        setWaitingCards((prev) =>
          [...prev.filter((c) => c.id !== updated.id), updated].sort((a, b) => a.dueAt - b.dueAt)
        );
      } else {
        setWaitingCards((prev) => prev.filter((c) => c.id !== updated.id));
      }

      await onCardReviewed(updated);
      if (rating === 'easy') {
        await onRecordEasyWord?.(currentCard.targetText);
      }
      setSessionReviewed((n) => n + 1);
      if (rating !== 'again') setNonAgainCount((n) => n + 1);
      setElapsedSeconds(Math.max(1, Math.round((Date.now() - sessionStartRef.current) / 1000)));
      setRevealed(false);
      setInspectedDetail(null);
      setInspectedSpan(null);
    },
    [currentCard, onPauseVideo, onCardReviewed, onRecordEasyWord]
  );

  const handlePracticeWaitingNow = useCallback((cardId?: string) => {
    setWaitingCards((prev) => {
      if (prev.length === 0) return prev;
      const target = cardId ? prev.find((c) => c.id === cardId) : prev[0];
      if (!target) return prev;
      setActiveQueue((curr) => (curr.some((c) => c.id === target.id) ? curr : [...curr, target]));
      return prev.filter((c) => c.id !== target.id);
    });
  }, []);

  // Keyboard shortcuts: Space/Enter to reveal; 1-4 to rate when revealed
  useEffect(() => {
    if (!currentCard || inspectedDetail) return;
    const handleKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if (!revealed && (e.code === 'Space' || e.code === 'Enter')) {
        e.preventDefault();
        setRevealed(true);
      } else if (revealed) {
        if (e.key === '1') void handleRate('again');
        else if (e.key === '2') void handleRate('hard');
        else if (e.key === '3') void handleRate('good');
        else if (e.key === '4') void handleRate('easy');
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [currentCard, revealed, inspectedDetail, handleRate]);

  // Live Countdown Screen while Learning cards are waiting for their real timer (e.g. 1m / 5m / 10m)
  if (!currentCard && waitingCards.length > 0) {
    const soonest = waitingCards[0];
    const remainingMs = Math.max(0, soonest.dueAt - nowMs);

    return (
      <div className="mx-auto flex h-full w-full max-w-lg items-center justify-center pb-20 sm:pb-6">
        <div className="flex w-full flex-col items-center overflow-hidden rounded-[22px] border border-white/[0.08] bg-[#141417] px-6 py-7 text-center sm:px-8 sm:py-9">
          <div className="inline-flex h-12 w-12 items-center justify-center rounded-full border border-[#FFA524]/35 bg-[#FFA524]/10 text-[#FFA524]">
            <Clock className="h-6 w-6" />
          </div>

          <div className="mt-4">
            <div className="font-dotmatrix text-xs uppercase tracking-wider text-[#FFA524]">
              TIMER BELAJAR AKTIF
            </div>
            <DotMatrixCounter
              value={formatCountdown(remainingMs)}
              animated={false}
              className="mt-2 text-5xl font-bold text-[#F8F8FA]"
            />
            <p className="mt-2 max-w-sm text-xs leading-relaxed text-[#9A9AA6]">
              Kartu akan muncul otomatis tepat saat hitungan mundur mencapai 00:00.
            </p>
          </div>

          <div className="mt-5 w-full space-y-2 rounded-2xl border border-white/[0.06] bg-[#1D1D22] p-3 text-left">
            {waitingCards.slice(0, 5).map((wc, idx) => {
              const msLeft = Math.max(0, wc.dueAt - nowMs);
              return (
                <div
                  key={wc.id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.05] bg-[#141417] px-3 py-2 text-xs"
                >
                  <div className="flex items-center gap-2">
                    <span className="h-1.5 w-1.5 rounded-full bg-[#FFA524] shadow-[0_0_6px_#FFA524]" />
                    <span className="text-[#9A9AA6]">Kartu Learn #{idx + 1}</span>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <span className="font-dotmatrix font-bold text-[#FFA524]">
                      {formatCountdown(msLeft)}
                    </span>
                    <button
                      type="button"
                      onClick={() => handlePracticeWaitingNow(wc.id)}
                      className="oled-pill rounded-full border border-white/[0.08] bg-[#2B2B31] px-2.5 py-0.5 text-[10px] font-medium text-[#F8F8FA] hover:border-[#FFA524]/45"
                    >
                      Ulangi
                    </button>
                  </div>
                </div>
              );
            })}
            {waitingCards.length > 5 && (
              <div className="pt-1 text-center font-dotmatrix text-[10px] text-[#5A5A66]">
                +{waitingCards.length - 5} kartu lainnya menunggu timer
              </div>
            )}
          </div>

          <div className="mt-6 flex w-full flex-col gap-2.5 sm:flex-row">
            <button
              type="button"
              onClick={() => handlePracticeWaitingNow()}
              className="oled-pill inline-flex flex-1 items-center justify-center gap-2 rounded-full border border-[#FFA524]/40 bg-[#2B2B31] px-5 py-3 text-xs font-semibold text-[#F8F8FA] hover:bg-[#383842]"
            >
              <Play className="h-3.5 w-3.5 fill-current text-[#FFA524]" />
              <span>Ulangi Sekarang</span>
            </button>
            <button
              type="button"
              onClick={onBack}
              className="oled-pill inline-flex flex-1 items-center justify-center gap-2 rounded-full border border-white/[0.08] bg-[#1D1D22] px-5 py-3 text-xs font-medium text-[#9A9AA6] hover:bg-[#2B2B31] hover:text-[#F8F8FA]"
            >
              <Layers className="h-3.5 w-3.5" />
              <span>Kembali ke Decks</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Session Complete Screen
  if (!currentCard) {
    const accuracy =
      sessionReviewed > 0 ? Math.round((nonAgainCount / sessionReviewed) * 100) : 100;
    const durationStr =
      elapsedSeconds >= 60
        ? `${Math.floor(elapsedSeconds / 60)}m ${elapsedSeconds % 60}s`
        : `${elapsedSeconds}s`;

    return (
      <div className="mx-auto flex h-full w-full max-w-lg items-center justify-center pb-20 sm:pb-6">
        <div className="flex w-full flex-col items-center overflow-hidden rounded-[22px] border border-white/[0.08] bg-[#141417] px-6 py-7 text-center sm:px-8 sm:py-9">
          <PixelCheckBadge variant="emerald" size="lg" animated={false} />

          <div className="mt-5">
            <DotMatrixCounter
              value={`${accuracy}%`}
              animated={false}
              className="text-4xl font-bold text-[#F8F8FA] sm:text-5xl"
            />
            <h2 className="mt-2 text-xl font-bold text-[#F8F8FA] sm:text-2xl">
              {sessionReviewed > 0 ? 'Sesi Review Selesai!' : 'Tidak Ada Kartu Jatuh Tempo'}
            </h2>
            <p className="mt-1.5 max-w-sm text-xs leading-relaxed text-[#9A9AA6]">
              {sessionReviewed > 0
                ? 'Semua kartu telah dijadwalkan ulang oleh algoritma FSRS.'
                : 'Semua kartu di deck ini sudah selesai di-review hari ini.'}
            </p>
          </div>

          {sessionReviewed > 0 && (
            <div className="mt-6 grid w-full grid-cols-3 gap-2.5 rounded-2xl border border-white/[0.06] bg-[#1D1D22] p-3.5">
              <div>
                <DotMatrixCounter
                  value={sessionReviewed}
                  chromatic={false}
                  animated={false}
                  className="text-xl font-bold text-[#F8F8FA]"
                />
                <div className="mt-0.5 text-[11px] text-[#9A9AA6]">Kartu Selesai</div>
              </div>
              <div className="border-x border-white/[0.06]">
                <DotMatrixCounter
                  value={`${accuracy}%`}
                  chromatic={false}
                  animated={false}
                  className="text-xl font-bold text-[#34D399]"
                />
                <div className="mt-0.5 text-[11px] text-[#9A9AA6]">Akurasi</div>
              </div>
              <div>
                <DotMatrixCounter
                  value={durationStr}
                  chromatic={false}
                  animated={false}
                  className="text-xl font-bold text-[#38BDF8]"
                />
                <div className="mt-0.5 text-[11px] text-[#9A9AA6]">Waktu</div>
              </div>
            </div>
          )}

          <div className="mt-6 flex w-full flex-col gap-2.5 sm:flex-row">
            <button
              type="button"
              onClick={onBack}
              className="oled-pill inline-flex flex-1 items-center justify-center gap-2 rounded-full border border-white/[0.1] bg-[#2B2B31] px-5 py-3 text-xs font-semibold text-[#F8F8FA] hover:border-[#22D3EE]/45 hover:bg-[#383842]"
            >
              <Layers className="h-3.5 w-3.5" />
              <span>Kembali ke Decks</span>
            </button>
            {onGoHome && (
              <button
                type="button"
                onClick={onGoHome}
                className="oled-pill inline-flex flex-1 items-center justify-center gap-2 rounded-full border border-white/[0.08] bg-[#1D1D22] px-5 py-3 text-xs font-medium text-[#9A9AA6] hover:bg-[#2B2B31] hover:text-[#F8F8FA]"
              >
                <Home className="h-3.5 w-3.5" />
                <span>Home</span>
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  const stateBadge = getCardStateLabel(currentCard);
  const totalLineChars = Math.max(1, currentCard.lineText.length);
  const boundary = clipProgress * totalLineChars;

  const remainingCounts = activeQueue.reduce(
    (acc, card) => {
      acc[getCardPhase(card)] += 1;
      return acc;
    },
    { new: 0, learn: 0, review: 0 }
  );
  const soonestWaitingMs =
    waitingCards.length > 0 ? Math.max(0, waitingCards[0].dueAt - nowMs) : null;

  const isCardClipPlaying = isPlaying && activeVideoId === currentCard.videoId;

  const targetHighlightMin = targetDrag.dragRange
    ? Math.min(targetDrag.dragRange.startPos, targetDrag.dragRange.endPos)
    : inspectedSpan?.scope === 'target'
      ? inspectedSpan.span.startPos
      : -1;
  const targetHighlightMax = targetDrag.dragRange
    ? Math.max(targetDrag.dragRange.startPos, targetDrag.dragRange.endPos)
    : inspectedSpan?.scope === 'target'
      ? inspectedSpan.span.endPos
      : -1;
  const targetColHighlighted = buildConnectedTokenFlags(
    targetDrag.tokenBounds,
    targetHighlightMin,
    targetHighlightMax
  );

  const ctxHighlightMin = contextDrag.dragRange
    ? Math.min(contextDrag.dragRange.startPos, contextDrag.dragRange.endPos)
    : inspectedSpan?.scope === 'context'
      ? inspectedSpan.span.startPos
      : -1;
  const ctxHighlightMax = contextDrag.dragRange
    ? Math.max(contextDrag.dragRange.startPos, contextDrag.dragRange.endPos)
    : inspectedSpan?.scope === 'context'
      ? inspectedSpan.span.endPos
      : -1;
  const ctxColHighlighted = buildConnectedTokenFlags(
    contextDrag.tokenBounds,
    ctxHighlightMin,
    ctxHighlightMax
  );

  return (
    <div className="mx-auto flex h-full min-h-0 w-full max-w-2xl flex-col justify-center gap-3 pb-20 sm:pb-6">
      {/* Top Session HUD */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 rounded-full border border-white/[0.07] bg-[#141417] px-3.5 py-2">
        <button
          type="button"
          onClick={() => {
            stopTts();
            onPauseVideo();
            onBack();
          }}
          className="oled-pill inline-flex items-center gap-1.5 rounded-full border border-white/[0.08] bg-[#1D1D22] px-3 py-1 text-xs font-medium text-[#9A9AA6] hover:bg-[#2B2B31] hover:text-[#F8F8FA]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Decks</span>
        </button>

        <div className="flex min-w-0 flex-1 items-center justify-center">
          <span className="truncate text-xs font-medium text-[#9A9AA6]">
            {deck ? deck.title : 'Semua Deck'}
          </span>
        </div>

        {/* Anki 3-Phase Live Counters + Waiting Timer + Daily Easy Streak Goal */}
        <div className="flex items-center gap-2">
          {soonestWaitingMs !== null && (
            <span
              title={`${waitingCards.length} kartu sedang menunggu timer`}
              className="inline-flex items-center gap-1 rounded-full border border-[#FFA524]/40 bg-[#FFA524]/10 px-2.5 py-1 font-dotmatrix text-[11px] font-bold text-[#FFA524]"
            >
              <Clock className="h-3 w-3" />
              <span>
                {waitingCards.length} · {formatCountdown(soonestWaitingMs)}
              </span>
            </span>
          )}

          <span
            title={`Target streak harian: ${STREAK_DAILY_TARGET} kata unik Easy`}
            className={`hidden items-center gap-1 rounded-full border px-2.5 py-1 font-dotmatrix text-[11px] font-bold sm:inline-flex ${
              todayEasyCount >= STREAK_DAILY_TARGET
                ? 'border-[#34D399]/50 bg-[#34D399]/15 text-[#34D399]'
                : 'border-white/[0.06] bg-[#1D1D22] text-[#F59E0B]'
            }`}
          >
            <Flame className="h-3 w-3" />
            {todayEasyCount}/{STREAK_DAILY_TARGET}
          </span>

          <div className="flex items-center gap-2.5 rounded-full border border-white/[0.06] bg-[#1D1D22] px-3 py-1 font-dotmatrix text-xs font-bold">
          <span
            title="New — Belum dipelajari"
            className={`${
              stateBadge.phase === 'new' ? 'border-b-2 border-[#38BDF8] pb-0.5 ' : ''
            }text-[#38BDF8]`}
          >
            {remainingCounts.new}
          </span>
          <span
            title="Learn — Masih dihafalkan"
            className={`${
              stateBadge.phase === 'learn' ? 'border-b-2 border-[#FFA524] pb-0.5 ' : ''
            }text-[#FFA524]`}
          >
            {remainingCounts.learn}
          </span>
          <span
            title="Review — Ulangi dari sebelumnya"
            className={`${
              stateBadge.phase === 'review' ? 'border-b-2 border-[#34D399] pb-0.5 ' : ''
            }text-[#34D399]`}
          >
            {remainingCounts.review}
          </span>
          </div>
        </div>
      </div>

      {/* Main Flashcard Card (static obsidian surface — no distraction animations) */}
      <div className="flex min-h-0 flex-col overflow-hidden rounded-[22px] border border-white/[0.07] bg-[#141417]">
        {/* Subtle Card Meta Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-white/[0.06] px-5 py-2.5">
          <span className="text-[11px] font-medium text-[#5A5A66]" title={stateBadge.hint}>
            {stateBadge.hint}
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.06] bg-[#1D1D22] px-2.5 py-0.5 text-[11px] font-medium">
            <span className={`h-1.5 w-1.5 rounded-full ${stateBadge.dotClass}`} />
            <span className={stateBadge.textClass}>{stateBadge.label}</span>
          </span>
        </div>

        {/* Card Body */}
        <div className="flex min-h-0 flex-col items-center overflow-y-auto px-5 py-6 text-center sm:px-9 sm:py-8">
          {/* Oversized Ultra-Crisp Target Hanzi (clickable & draggable ONLY after reveal) */}
          <div className="relative flex flex-wrap items-center justify-center gap-y-1.5">
            {targetDrag.dragPreview && (
              <div className="pointer-events-none absolute -top-7 left-1/2 z-20 inline-flex -translate-x-1/2 items-center gap-2 whitespace-nowrap rounded-full border border-[#22D3EE]/50 bg-[#141417] px-3 py-1 shadow-[0_6px_20px_rgba(0,0,0,0.8)]">
                <span className="font-dotmatrix text-[9px] uppercase tracking-wider text-[#22D3EE]">
                  GABUNG
                </span>
                <span className="hanzi-font text-sm font-bold text-[#F8F8FA]">
                  {targetDrag.dragPreview.word}
                </span>
                {targetDrag.dragPreview.reading && (
                  <span className="pinyin-font text-xs font-medium text-[#34D399]">
                    {targetDrag.dragPreview.reading}
                  </span>
                )}
              </div>
            )}

            {targetDrag.tokenBounds.map((item, idx) => {
              const { tok, chars: tokChars, tokIdx, uniStart } = item;
              const isColHighlighted = revealed && targetColHighlighted[idx];
              const leftConnected = idx > 0 && targetColHighlighted[idx - 1];
              const rightConnected =
                idx < targetDrag.tokenBounds.length - 1 && targetColHighlighted[idx + 1];

              const connectedTargetBoxClass = isColHighlighted
                ? `bg-[#22D3EE]/20 border-t border-t-[#22D3EE]/45 border-b-2 border-b-[#22D3EE] ${
                    !leftConnected
                      ? 'rounded-l-2xl border-l border-l-[#22D3EE]/55 pl-2.5'
                      : 'rounded-l-none border-l-0 pl-0.5'
                  } ${
                    !rightConnected
                      ? 'rounded-r-2xl border-r border-r-[#22D3EE]/55 pr-2.5'
                      : 'rounded-r-none border-r-0 pr-0.5'
                  }`
                : '';

              if (!tok.isCjk) {
                if (isColHighlighted) {
                  return (
                    <span
                      key={idx}
                      className={`inline-flex py-1 text-3xl text-[#9A9AA6] md:text-4xl ${connectedTargetBoxClass}`}
                    >
                      {tok.text === ' ' ? '\u00A0' : tok.text}
                    </span>
                  );
                }
                return (
                  <span key={idx} className="text-3xl text-[#9A9AA6] md:text-4xl">
                    {tok.text}
                  </span>
                );
              }

              if (!revealed) {
                return (
                  <span
                    key={idx}
                    className="hanzi-font select-none px-2 py-1 text-5xl font-medium tracking-wide text-[#F8F8FA] md:text-6xl"
                  >
                    {tok.text}
                  </span>
                );
              }

              return (
                <button
                  key={idx}
                  type="button"
                  onClick={() => {
                    if (targetDrag.suppressNextClickRef.current) return;
                    handleInspectWord(tok.text, {
                      scope: 'target',
                      span: {
                        startPos: uniStart,
                        endPos: uniStart + tokChars.length - 1,
                      },
                    });
                  }}
                  style={{ touchAction: 'pan-y' }}
                  title="Klik atau seret (drag) ke kata sebelah untuk lihat arti"
                  className={`hanzi-font inline-flex cursor-pointer select-none py-1 text-5xl font-medium tracking-wide text-[#F8F8FA] transition md:text-6xl ${
                    isColHighlighted
                      ? connectedTargetBoxClass
                      : 'rounded-2xl px-2 hover:bg-[#1D1D22] hover:underline hover:decoration-dotted hover:decoration-[#22D3EE] hover:underline-offset-8'
                  }`}
                >
                  {tokChars.map((ch, cIdx) => {
                    const globalUniPos = uniStart + cIdx;
                    return (
                      <span
                        key={cIdx}
                        data-drag-scope={`flash-target-${currentCard.id}`}
                        data-drag-tok={tokIdx}
                        data-drag-pos={globalUniPos}
                        onPointerDown={(e) =>
                          targetDrag.startDragPointer(tokIdx, globalUniPos, e)
                        }
                        className="inline-block"
                      >
                        {ch}
                      </span>
                    );
                  })}
                </button>
              );
            })}
          </div>

          {/* Recessed #1D1D22 Lyric Context Panel (clickable, draggable & translated ONLY after reveal) */}
          <div className="relative mt-5 w-full max-w-xl rounded-2xl border border-white/[0.06] bg-[#1D1D22] px-4 py-3">
            {revealed && contextDrag.dragPreview && (
              <div className="pointer-events-none absolute -top-3 right-3 z-20 inline-flex items-center gap-2 rounded-full border border-[#22D3EE]/50 bg-[#141417] px-3 py-1 shadow-[0_6px_20px_rgba(0,0,0,0.8)]">
                <span className="font-dotmatrix text-[9px] uppercase tracking-wider text-[#22D3EE]">
                  GABUNG
                </span>
                <span className="hanzi-font text-sm font-bold text-[#F8F8FA]">
                  {contextDrag.dragPreview.word}
                </span>
                {contextDrag.dragPreview.reading && (
                  <span className="pinyin-font text-xs font-medium text-[#34D399]">
                    {contextDrag.dragPreview.reading}
                  </span>
                )}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-center gap-y-1.5 leading-relaxed">
              {contextDrag.tokenBounds.map((item, idx) => {
                const { tok, chars: tokUniChars, tokIdx, charStart, uniStart } = item;
                const isTargetMatch =
                  currentCard.mode === 'vocab' && tok.text === currentCard.targetText;
                const isColHighlighted = revealed && ctxColHighlighted[idx];
                const leftConnected = idx > 0 && ctxColHighlighted[idx - 1];
                const rightConnected =
                  idx < contextDrag.tokenBounds.length - 1 && ctxColHighlighted[idx + 1];

                const connectedCtxBoxClass = isColHighlighted
                  ? `bg-[#22D3EE]/20 border-t border-t-[#22D3EE]/45 border-b-2 border-b-[#22D3EE] ${
                      !leftConnected
                        ? 'rounded-l-xl border-l border-l-[#22D3EE]/55 pl-1.5'
                        : 'rounded-l-none border-l-0 pl-0.5'
                    } ${
                      !rightConnected
                        ? 'rounded-r-xl border-r border-r-[#22D3EE]/55 pr-1.5'
                        : 'rounded-r-none border-r-0 pr-0.5'
                    }`
                  : '';

                if (!tok.isCjk) {
                  if (isColHighlighted) {
                    return (
                      <span
                        key={idx}
                        className={`inline-flex py-0.5 text-lg text-[#F8F8FA] sm:text-xl ${connectedCtxBoxClass}`}
                      >
                        {tok.text === ' ' ? '\u00A0' : tok.text}
                      </span>
                    );
                  }
                  const nonCjkSwept = clipProgress > 0 && charStart < boundary;
                  return (
                    <span
                      key={idx}
                      className={`border-b-2 pb-0.5 text-base sm:text-lg ${
                        nonCjkSwept
                          ? 'border-[#22D3EE] text-[#FFFFFF]'
                          : 'border-transparent text-[#9A9AA6]'
                      }`}
                    >
                      {tok.text}
                    </span>
                  );
                }

                const innerChars = tokUniChars.map((ch, cIdx) => {
                  const pos = charStart + cIdx;
                  const globalUniPos = uniStart + cIdx;
                  const swept = clipProgress > 0 && pos < boundary;
                  return (
                    <span
                      key={cIdx}
                      data-drag-scope={revealed ? `flash-context-${currentCard.id}` : undefined}
                      data-drag-tok={tokIdx}
                      data-drag-pos={globalUniPos}
                      onPointerDown={
                        revealed
                          ? (e) => contextDrag.startDragPointer(tokIdx, globalUniPos, e)
                          : undefined
                      }
                      className={`inline-block px-0.5 pb-0.5 transition-colors duration-150 ${
                        isColHighlighted
                          ? 'border-b-0 text-[#FFFFFF]'
                          : swept
                            ? 'border-b-2 border-[#22D3EE] text-[#FFFFFF]'
                            : 'border-b-2 border-transparent'
                      }`}
                    >
                      {ch}
                    </span>
                  );
                });

                if (!revealed) {
                  return (
                    <span
                      key={idx}
                      className={`hanzi-font inline-flex select-none rounded-lg py-0.5 text-lg sm:text-xl ${
                        isTargetMatch
                          ? 'border border-[#22D3EE]/35 bg-[#22D3EE]/10 font-semibold text-[#F8F8FA]'
                          : 'text-[#9A9AA6]'
                      }`}
                    >
                      {innerChars}
                    </span>
                  );
                }

                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => {
                      if (contextDrag.suppressNextClickRef.current) return;
                      handleInspectWord(tok.text, {
                        scope: 'context',
                        span: {
                          startPos: uniStart,
                          endPos: uniStart + tokUniChars.length - 1,
                        },
                      });
                    }}
                    style={{ touchAction: 'pan-y' }}
                    className={`hanzi-font inline-flex cursor-pointer select-none py-0.5 text-lg transition sm:text-xl ${
                      isColHighlighted
                        ? connectedCtxBoxClass
                        : isTargetMatch
                          ? 'rounded-lg border border-[#22D3EE]/40 bg-[#22D3EE]/12 font-semibold text-[#F8F8FA] hover:bg-[#22D3EE]/20'
                          : 'rounded-lg text-[#9A9AA6] hover:bg-[#2B2B31] hover:text-[#F8F8FA]'
                    }`}
                  >
                    {innerChars}
                  </button>
                );
              })}
            </div>

            {revealed && sentenceTranslation && (
              <p className="mt-2.5 border-t border-white/[0.06] pt-2.5 text-xs leading-relaxed text-[#9A9AA6] sm:text-sm">
                {sentenceTranslation}
              </p>
            )}
          </div>

          {/* Front vs Revealed Answer Area */}
          <div className="mt-5 w-full border-t border-white/[0.06] pt-5">
            {!revealed ? (
              <button
                type="button"
                onClick={() => setRevealed(true)}
                className="oled-pill inline-flex w-full items-center justify-center gap-2.5 rounded-full border border-white/[0.1] bg-[#2B2B31] px-6 py-3.5 text-sm font-semibold text-[#F8F8FA] hover:border-[#22D3EE]/40 hover:bg-[#383842]"
              >
                <Eye className="h-4 w-4 text-[#22D3EE]" />
                <span>Tampilkan Arti</span>
                <span className="hidden rounded-full border border-white/[0.1] bg-[#141417] px-2 py-0.5 font-dotmatrix text-[10px] text-[#9A9AA6] sm:inline">
                  SPACE
                </span>
              </button>
            ) : (
              <div className="space-y-4 sm:space-y-5">
                <div>
                  {currentCard.pinyin && (
                    <div className="pinyin-font text-lg font-semibold text-[#22D3EE] sm:text-xl">
                      {currentCard.pinyin}
                    </div>
                  )}
                  <div className="mt-2 space-y-1 text-base font-medium text-[#F8F8FA] sm:text-lg">
                    {translatingCardDefs && (
                      <div className="mb-1 inline-flex items-center gap-1.5 text-[11px] font-normal text-[#22D3EE]">
                        <Loader2 className="h-3 w-3 animate-spin" />
                        <span>Menyiapkan arti Bahasa Indonesia...</span>
                      </div>
                    )}
                    {(() => {
                      const activeDefs =
                        cardIndoDefs?.cardId === currentCard.id
                          ? cardIndoDefs.definitions
                          : currentCard.definitions;
                      if (activeDefs.length > 0) {
                        return activeDefs.map((d, i) => <div key={i}>{d}</div>);
                      }
                      return (
                        <div className="text-sm text-[#9A9AA6]">
                          Klik huruf {scriptLabel} di atas untuk melihat detail per karakter.
                        </div>
                      );
                    })()}
                  </div>
                </div>

                {/* Audio Controls (Strictly shown AFTER revealing meaning) */}
                <div className="flex flex-wrap items-center justify-center gap-2.5">
                  {!isDemoCard && (
                    <button
                      type="button"
                      onClick={handlePlayClip}
                      className={`oled-pill inline-flex items-center gap-2 rounded-full border px-4 py-2 text-xs font-semibold ${
                        isCardClipPlaying
                          ? 'border-[#F59E0B]/50 bg-[#2B2B31] text-[#F8F8FA]'
                          : 'border-white/[0.08] bg-[#1D1D22] text-[#F8F8FA] hover:border-[#F59E0B]/40 hover:bg-[#2B2B31]'
                      }`}
                    >
                      {isCardClipPlaying ? (
                        <>
                          <Square className="h-3.5 w-3.5 fill-current text-[#F59E0B]" />
                          <span>Stop Klip Lagu</span>
                        </>
                      ) : (
                        <>
                          <Play className="h-3.5 w-3.5 fill-current text-[#F59E0B]" />
                          <span>Putar Klip Lagu</span>
                        </>
                      )}
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={handleSpeakSlow}
                    className={`oled-pill inline-flex items-center gap-2 rounded-full border px-4 py-2 text-xs font-semibold ${
                      isSpeakingTts
                        ? 'border-[#38BDF8]/50 bg-[#38BDF8]/15 text-[#F8F8FA]'
                        : 'border-white/[0.08] bg-[#1D1D22] text-[#F8F8FA] hover:border-[#38BDF8]/40 hover:bg-[#2B2B31]'
                    }`}
                  >
                    <Volume2 className="h-3.5 w-3.5 text-[#38BDF8]" />
                    <span>{isSpeakingTts ? 'Memutar TTS...' : 'TTS Lambat'}</span>
                  </button>

                  {!isDemoCard && onSetVolume && (
                    <button
                      type="button"
                      onClick={() => onSetVolume(volume === 0 ? 100 : 0)}
                      title={
                        volume === 0
                          ? 'Suara dimatikan — klik untuk nyalakan'
                          : `Volume: ${volume}%`
                      }
                      className={`oled-pill inline-flex items-center gap-1.5 rounded-full border px-3.5 py-2 font-dotmatrix text-xs font-bold ${
                        volume === 0
                          ? 'border-[#FF455E]/50 bg-[#FF455E]/15 text-[#FF455E]'
                          : 'border-white/[0.08] bg-[#1D1D22] text-[#9A9AA6] hover:bg-[#2B2B31] hover:text-[#F8F8FA]'
                      }`}
                    >
                      {volume === 0 ? (
                        <>
                          <VolumeX className="h-3.5 w-3.5" />
                          <span>MUTED</span>
                        </>
                      ) : (
                        <>
                          <Volume2 className="h-3.5 w-3.5 text-[#22D3EE]" />
                          <span>{volume}%</span>
                        </>
                      )}
                    </button>
                  )}
                </div>

                {ttsError && (
                  <p className="text-xs text-[#FFA524]">{ttsError}</p>
                )}

                {/* 4 FSRS Rating Pills */}
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                  {(
                    [
                      {
                        key: 'again',
                        label: 'Again',
                        hint: '1',
                        dot: 'bg-[#FF455E] shadow-[0_0_8px_#FF455E]',
                        border: 'hover:border-[#FF455E]/50',
                        text: 'text-[#FF455E]',
                      },
                      {
                        key: 'hard',
                        label: 'Hard',
                        hint: '2',
                        dot: 'bg-[#FFA524] shadow-[0_0_8px_#FFA524]',
                        border: 'hover:border-[#FFA524]/50',
                        text: 'text-[#FFA524]',
                      },
                      {
                        key: 'good',
                        label: 'Good',
                        hint: '3',
                        dot: 'bg-[#34D399] shadow-[0_0_8px_#34D399]',
                        border: 'hover:border-[#34D399]/50',
                        text: 'text-[#34D399]',
                      },
                      {
                        key: 'easy',
                        label: 'Easy',
                        hint: '4',
                        dot: 'bg-[#38BDF8] shadow-[0_0_8px_#38BDF8]',
                        border: 'hover:border-[#38BDF8]/50',
                        text: 'text-[#38BDF8]',
                      },
                    ] as const
                  ).map((btn) => (
                    <button
                      key={btn.key}
                      type="button"
                      onClick={() => void handleRate(btn.key)}
                      className={`oled-pill flex flex-col items-center rounded-2xl border border-white/[0.08] bg-[#1D1D22] px-3 py-3 hover:bg-[#2B2B31] ${btn.border}`}
                    >
                      <div className="flex items-center gap-1.5">
                        <span className={`h-2 w-2 rounded-full ${btn.dot}`} />
                        <span className={`text-xs font-semibold ${btn.text}`}>{btn.label}</span>
                        <span className="hidden rounded-full bg-[#141417] px-1.5 py-0.2 font-dotmatrix text-[9px] text-[#5A5A66] sm:inline">
                          {btn.hint}
                        </span>
                      </div>
                      <span className="mt-1.5 font-dotmatrix text-xs font-bold text-[#F8F8FA]">
                        {intervalLabels?.[btn.key] ?? ''}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {revealed && (
            <div className="mt-4 flex items-center gap-1.5 text-[11px] text-[#5A5A66]">
              <Info className="h-3.5 w-3.5" />
              <span>
                Klik atau seret (drag) {scriptLabel} untuk menggabungkan &amp; melihat artinya
              </span>
            </div>
          )}
        </div>
      </div>

      {miniPlayerSlot && <div className="lg:hidden">{miniPlayerSlot}</div>}

      {inspectedDetail && (
        <WordInspector
          detail={inspectedDetail}
          language={cardLang}
          contextLine={currentCard.lineText}
          contextTranslation={sentenceTranslation}
          onSelectSubChar={(ch) => handleInspectWord(ch)}
          onAudioStart={onPauseVideo}
          onClose={() => {
            setInspectedDetail(null);
            setInspectedSpan(null);
          }}
          presentation="modal"
        />
      )}
    </div>
  );
};
