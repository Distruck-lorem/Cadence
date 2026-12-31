import React, { useEffect, useMemo, useState } from 'react';
import { BookmarkPlus, Check, Layers, Loader2, Sparkles, Volume2, X } from 'lucide-react';
import { getScriptLabel, getTtsLang } from '../../core/language/registry';
import { IDS_OPERATOR_LABELS } from '../../core/language/radicals';
import {
  localizeWordDetailOffline,
  translateWordDetailToIndo,
} from '../../core/lyrics/indoDictionary';
import { isStaleFallbackTranslation } from '../../core/lyrics/translator';
import { speakMandarin } from '../../core/tts/ttsService';
import type { CharBreakdown, WordDetail } from '../../core/types';
import { useBackButtonLayer } from '../hooks/useBackButtonLayer';

interface WordInspectorProps {
  detail: WordDetail | null;
  language?: 'zh' | 'ja';
  contextLine?: string;
  contextTranslation?: string;
  onSelectSubChar?: (char: string) => void;
  onSaveFlashcard?: (detail: WordDetail) => Promise<void> | void;
  alreadySaved?: boolean;
  onClose: () => void;
  onAudioStart?: () => void;
  presentation?: 'panel' | 'modal';
}

function describeIdsPattern(decomp: string): string | null {
  const first = Array.from(decomp)[0];
  return first ? IDS_OPERATOR_LABELS[first] ?? null : null;
}

const CharCard: React.FC<{
  item: CharBreakdown;
  ttsLang: 'zh-CN' | 'ja-JP';
  onInspectChar?: (ch: string) => void;
}> = ({ item, ttsLang, onInspectChar }) => {
  const structureLabel = describeIdsPattern(item.decomposition);

  return (
    <div className="rounded-2xl border border-white/[0.06] bg-[#1D1D22] p-3.5">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-baseline gap-2.5">
          <span className="hanzi-font text-3xl font-bold text-[#F8F8FA]">{item.char}</span>
          <div>
            {item.pinyin && (
              <div className="pinyin-font text-xs font-semibold text-[#22D3EE]">
                {item.pinyin}
              </div>
            )}
            {item.meaning && <div className="text-xs text-[#9A9AA6]">{item.meaning}</div>}
          </div>
        </div>
        <button
          type="button"
          onClick={() => speakMandarin(item.char, { rate: 0.7, lang: ttsLang })}
          title="Dengar pelafalan karakter"
          className="oled-pill inline-flex h-8 w-8 items-center justify-center rounded-full border border-white/[0.08] bg-[#2B2B31] text-[#38BDF8] hover:bg-[#383842]"
        >
          <Volume2 className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Radikal Utama Highlight */}
      <div className="mt-2.5 flex flex-wrap items-center gap-2 text-xs">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-[#22D3EE]/35 bg-[#22D3EE]/10 px-2.5 py-0.5 text-[11px] font-medium text-[#F8F8FA]">
          <span className="h-1.5 w-1.5 rounded-full bg-[#22D3EE] shadow-[0_0_6px_#22D3EE]" />
          <span className="text-[#9A9AA6]">Radikal</span>
          <span className="hanzi-font text-sm font-bold text-[#22D3EE]">{item.radical}</span>
          {item.radicalMeaning ? (
            <span className="text-[#9A9AA6]">({item.radicalMeaning})</span>
          ) : null}
        </span>
        {structureLabel && (
          <span className="rounded-full border border-white/[0.06] bg-[#141417] px-2.5 py-0.5 text-[10px] text-[#9A9AA6]">
            {structureLabel}
          </span>
        )}
      </div>

      {/* Component Tree */}
      {item.components.length > 0 && (
        <div className="mt-3">
          <div className="mb-1.5 font-dotmatrix text-[10px] uppercase tracking-wider text-[#5A5A66]">
            KOMPONEN ({item.decomposition})
          </div>
          <div className="space-y-1.5 pl-1">
            {item.components.map((comp, idx) => {
              const isLast = idx === item.components.length - 1;
              return (
                <div key={comp.char} className="flex items-center gap-1.5">
                  <span className="font-mono-hud text-xs text-[#5A5A66]">
                    {isLast ? '└' : '├'}
                  </span>
                  <button
                    type="button"
                    onClick={() => onInspectChar?.(comp.char)}
                    className="oled-pill inline-flex items-center gap-2 rounded-xl border border-white/[0.06] bg-[#141417] px-2.5 py-1 text-xs text-[#F8F8FA] hover:border-[#22D3EE]/40 hover:bg-[#2B2B31]"
                  >
                    <span className="hanzi-font text-sm font-bold text-[#22D3EE]">
                      {comp.char}
                    </span>
                    {comp.meaning && (
                      <span className="max-w-[180px] truncate text-[11px] text-[#9A9AA6]">
                        {comp.meaning}
                      </span>
                    )}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {item.etymologyHint && (
        <div className="mt-2.5 flex items-start gap-1.5 border-t border-white/[0.06] pt-2 text-[11px] text-[#9A9AA6]">
          <Sparkles className="mt-0.5 h-3 w-3 shrink-0 text-[#FFA524]" />
          <span>{item.etymologyHint}</span>
        </div>
      )}
    </div>
  );
};

export const WordInspector: React.FC<WordInspectorProps> = ({
  detail,
  language = 'zh',
  contextLine,
  contextTranslation,
  onSelectSubChar,
  onSaveFlashcard,
  alreadySaved,
  onClose,
  onAudioStart,
  presentation = 'panel',
}) => {
  const [justSaved, setJustSaved] = useState(false);
  const [speakingRate, setSpeakingRate] = useState<number | null>(null);
  const [enrichedDetail, setEnrichedDetail] = useState<WordDetail | null>(null);
  const [translatingIndo, setTranslatingIndo] = useState(false);
  const [isMobileViewport, setIsMobileViewport] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(max-width: 1023px)').matches : false
  );

  const offlineLocalized = useMemo(
    () => (detail ? localizeWordDetailOffline(detail, language) : null),
    [detail, language]
  );

  useEffect(() => {
    if (!detail || !offlineLocalized) {
      setEnrichedDetail(null);
      setTranslatingIndo(false);
      return;
    }

    if (!offlineLocalized.needsOnline) {
      setEnrichedDetail(offlineLocalized.detail);
      setTranslatingIndo(false);
      return;
    }

    let cancelled = false;
    setEnrichedDetail(offlineLocalized.detail);
    setTranslatingIndo(true);

    void translateWordDetailToIndo(detail, language)
      .then((translated) => {
        if (!cancelled) {
          setEnrichedDetail(translated);
        }
      })
      .catch(() => {
        // Keep clean offline Indonesian fallback
      })
      .finally(() => {
        if (!cancelled) {
          setTranslatingIndo(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [detail, language, offlineLocalized]);

  useEffect(() => {
    if (typeof window === 'undefined' || presentation === 'modal') return;
    const mq = window.matchMedia('(max-width: 1023px)');
    const update = () => setIsMobileViewport(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, [presentation]);

  // Intercept phone/browser Back button while open as a modal or mobile bottom sheet
  useBackButtonLayer(
    Boolean(detail) && (presentation === 'modal' || isMobileViewport),
    onClose,
    'word-inspector'
  );

  if (!detail || !offlineLocalized) return null;

  const activeDetail = enrichedDetail ?? offlineLocalized.detail;
  const ttsLang = getTtsLang(language);
  const scriptLabel = getScriptLabel(language);
  const cleanContextTranslation =
    contextTranslation && !isStaleFallbackTranslation(contextTranslation)
      ? contextTranslation.trim()
      : '';

  const handleSpeak = (rate: number) => {
    onAudioStart?.();
    setSpeakingRate(rate);
    speakMandarin(activeDetail.word, {
      rate,
      lang: ttsLang,
      onEnd: () => setSpeakingRate(null),
      onError: () => setSpeakingRate(null),
    });
  };

  const handleSave = async () => {
    if (!onSaveFlashcard) return;
    await onSaveFlashcard(activeDetail);
    setJustSaved(true);
    window.setTimeout(() => setJustSaved(false), 1800);
  };

  const titleBar = (
    <div className="flex items-center justify-between border-b border-white/[0.07] px-4 py-3">
      <div className="flex items-center gap-2">
        <span className="h-2 w-2 rounded-full bg-[#22D3EE] shadow-[0_0_8px_#22D3EE]" />
        <span className="font-dotmatrix text-xs uppercase tracking-wider text-[#F8F8FA]">
          DETAIL {scriptLabel.toUpperCase()}
        </span>
      </div>
      <button
        type="button"
        onClick={onClose}
        aria-label="Tutup detail"
        className="oled-pill inline-flex h-7 w-7 items-center justify-center rounded-full border border-white/[0.08] bg-[#1D1D22] text-[#9A9AA6] hover:bg-[#2B2B31] hover:text-[#F8F8FA]"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );

  const bodyContent = (
    <div className="flex flex-col gap-4 p-4">
      {/* Header Word + Pinyin */}
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-baseline gap-2">
            <h3 className="hanzi-font text-4xl font-bold tracking-tight text-[#F8F8FA]">
              {activeDetail.word}
            </h3>
            {activeDetail.traditional && activeDetail.traditional !== activeDetail.word && (
              <span className="hanzi-font text-lg text-[#9A9AA6]">
                ({activeDetail.traditional})
              </span>
            )}
          </div>
          <p className="pinyin-font mt-1 text-base font-semibold text-[#22D3EE]">
            {activeDetail.pinyin}
          </p>
        </div>

        <div className="flex flex-col gap-1.5 sm:flex-row">
          <button
            type="button"
            onClick={() => handleSpeak(0.95)}
            className={`oled-pill inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium ${
              speakingRate === 0.95
                ? 'border-[#38BDF8]/50 bg-[#38BDF8]/15 text-[#F8F8FA]'
                : 'border-white/[0.08] bg-[#1D1D22] text-[#F8F8FA] hover:bg-[#2B2B31]'
            }`}
          >
            <Volume2 className="h-3.5 w-3.5 text-[#38BDF8]" />
            <span>TTS</span>
          </button>
          <button
            type="button"
            onClick={() => handleSpeak(0.65)}
            className={`oled-pill inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 font-dotmatrix text-xs ${
              speakingRate === 0.65
                ? 'border-[#38BDF8]/50 bg-[#38BDF8]/15 text-[#F8F8FA]'
                : 'border-white/[0.08] bg-[#1D1D22] text-[#9A9AA6] hover:bg-[#2B2B31] hover:text-[#F8F8FA]'
            }`}
          >
            <Volume2 className="h-3.5 w-3.5 text-[#38BDF8]" />
            <span>0.7x</span>
          </button>
        </div>
      </div>

      {/* Definitions */}
      <div className="rounded-2xl border border-white/[0.06] bg-[#1D1D22] p-3.5">
        <div className="mb-1.5 flex items-center justify-between gap-2">
          <span className="font-dotmatrix text-[10px] uppercase tracking-wider text-[#5A5A66]">
            ARTI {activeDetail.isFallback ? '· PER KARAKTER' : '· INDONESIA'}
          </span>
          {translatingIndo && (
            <span className="inline-flex items-center gap-1 text-[10px] text-[#22D3EE]">
              <Loader2 className="h-3 w-3 animate-spin" />
              <span>Menerjemahkan...</span>
            </span>
          )}
        </div>
        <ul className="list-disc space-y-1 pl-4 text-sm leading-relaxed text-[#F8F8FA]">
          {activeDetail.definitions.map((def, idx) => (
            <li key={idx}>{def}</li>
          ))}
        </ul>
      </div>

      {contextLine && (
        <div className="rounded-2xl border border-white/[0.06] bg-[#1D1D22]/60 px-3.5 py-2.5 text-xs text-[#9A9AA6]">
          <div>
            <span className="font-dotmatrix text-[10px] uppercase text-[#5A5A66]">KONTEKS · </span>
            <span className="hanzi-font text-sm text-[#F8F8FA]">{contextLine}</span>
          </div>
          {cleanContextTranslation && (
            <p className="mt-1.5 border-t border-white/[0.05] pt-1.5 text-xs leading-relaxed text-[#9A9AA6]">
              {cleanContextTranslation}
            </p>
          )}
        </div>
      )}

      {/* Character Radical & Component Breakdown */}
      {activeDetail.characters.length > 0 && (
        <div className="space-y-2.5">
          <div className="flex items-center gap-1.5 font-dotmatrix text-[10px] uppercase tracking-wider text-[#9A9AA6]">
            <Layers className="h-3.5 w-3.5 text-[#22D3EE]" />
            <span>RADIKAL &amp; KOMPONEN ({activeDetail.characters.length})</span>
          </div>
          <div className="space-y-2.5">
            {activeDetail.characters.map((ch, idx) => (
              <CharCard
                key={`${ch.char}_${idx}`}
                item={ch}
                ttsLang={ttsLang}
                onInspectChar={onSelectSubChar}
              />
            ))}
          </div>
        </div>
      )}

      {/* Save Flashcard Action */}
      {onSaveFlashcard && (
        <button
          type="button"
          onClick={handleSave}
          className={`oled-pill flex w-full items-center justify-center gap-2 rounded-full border px-4 py-2.5 text-xs font-semibold ${
            justSaved || alreadySaved
              ? 'border-[#34D399]/40 bg-[#34D399]/15 text-[#34D399]'
              : 'border-white/[0.1] bg-[#2B2B31] text-[#F8F8FA] hover:border-[#22D3EE]/45 hover:bg-[#383842]'
          }`}
        >
          {justSaved ? (
            <>
              <Check className="h-4 w-4" />
              <span>Tersimpan ke Flashcard!</span>
            </>
          ) : alreadySaved ? (
            <>
              <Check className="h-4 w-4" />
              <span>Sudah di Deck (Simpan Lagi?)</span>
            </>
          ) : (
            <>
              <BookmarkPlus className="h-4 w-4 text-[#22D3EE]" />
              <span>Simpan ke Flashcard</span>
            </>
          )}
        </button>
      )}
    </div>
  );

  if (presentation === 'modal') {
    return (
      <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 backdrop-blur-sm sm:items-center sm:p-4">
        <div className="absolute inset-0" onClick={onClose} aria-hidden="true" />
        <div className="relative z-10 flex max-h-[84vh] w-full flex-col overflow-hidden rounded-t-[22px] rounded-b-none border border-white/[0.08] bg-[#141417] sm:max-w-lg sm:rounded-[22px]">
          {titleBar}
          <div className="overflow-y-auto">{bodyContent}</div>
        </div>
      </div>
    );
  }

  return (
    <>
      {/* Mobile Bottom Sheet */}
      <div className="fixed inset-0 z-50 flex items-end bg-black/75 backdrop-blur-sm lg:hidden">
        <div className="absolute inset-0" onClick={onClose} aria-hidden="true" />
        <div className="relative z-10 flex max-h-[80vh] w-full flex-col overflow-hidden rounded-t-[22px] rounded-b-none border border-white/[0.08] bg-[#141417]">
          {titleBar}
          <div className="overflow-y-auto pb-4">{bodyContent}</div>
        </div>
      </div>

      {/* Desktop Right Panel (matched cleanly with Spotify Lyric Stage height above MiniPlayer) */}
      <aside className="hidden lg:block lg:w-[360px] lg:shrink-0">
        <div className="sticky top-20 flex h-[clamp(300px,calc(100vh-28.5rem),480px)] flex-col overflow-hidden rounded-[22px] border border-white/[0.08] bg-[#141417]">
          {titleBar}
          <div className="overflow-y-auto">{bodyContent}</div>
        </div>
      </aside>
    </>
  );
};
