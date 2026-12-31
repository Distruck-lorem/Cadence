import React, { useEffect, useMemo, useState } from 'react';
import { Check, Layers, Loader2 } from 'lucide-react';
import {
  buildDeckCandidates,
  createDeckAndCardsFromCandidates,
  type CandidateCardItem,
} from '../../core/deck-builder/deckBuilder';
import { getLanguageAdapter } from '../../core/language/registry';
import {
  batchTranslateWordsToIndo,
  getInstantIndoDefinitions,
} from '../../core/lyrics/indoDictionary';
import { saveDeckWithCards } from '../../core/storage/db';
import type { DeckMode, Flashcard, Song } from '../../core/types';
import { DotMatrixCounter, OledModalShell } from './DotMatrixPrimitives';

interface DeckBuilderModalProps {
  song: Song;
  existingCards: Flashcard[];
  onClose: () => void;
  onCreated: (deckId: string, cardCount: number) => void;
}

export const DeckBuilderModal: React.FC<DeckBuilderModalProps> = ({
  song,
  existingCards,
  onClose,
  onCreated,
}) => {
  const songLang: 'zh' | 'ja' = song.language ?? 'zh';
  const adapter = getLanguageAdapter(songLang);
  const [mode, setMode] = useState<DeckMode>('vocab');
  const [hideLearned, setHideLearned] = useState(true);
  const [deckTitle, setDeckTitle] = useState(`${song.title} (Kosakata)`);

  const localizeCandidatesInstant = (
    built: CandidateCardItem[],
    targetMode: DeckMode
  ): CandidateCardItem[] =>
    built.map((item) => {
      if (targetMode === 'vocab') {
        const instant = getInstantIndoDefinitions(item.targetText, item.definitions, songLang, {
          assumeSourceEnglish: true,
        });
        return { ...item, definitions: instant.definitions };
      }
      // Sentence mode: show Indonesian line translation when available, plus Indonesian word glosses
      const localizedGloss = item.definitions.map((entry) => {
        const sepIdx = entry.indexOf(': ');
        if (sepIdx <= 0) return entry;
        const word = entry.slice(0, sepIdx).trim();
        const rawDef = entry.slice(sepIdx + 2).trim();
        const instant = getInstantIndoDefinitions(word, [rawDef], songLang, {
          assumeSourceEnglish: true,
        });
        return instant.definitions[0] ? `${word}: ${instant.definitions[0]}` : entry;
      });
      return { ...item, definitions: localizedGloss };
    });

  const [candidates, setCandidates] = useState<CandidateCardItem[]>(() =>
    localizeCandidatesInstant(buildDeckCandidates(song, 'vocab', adapter, existingCards), 'vocab')
  );
  const [translatingDefs, setTranslatingDefs] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setDeckTitle(`${song.title} (${mode === 'vocab' ? 'Kosakata' : 'Kalimat'})`);
    const built = localizeCandidatesInstant(
      buildDeckCandidates(song, mode, getLanguageAdapter(songLang), existingCards),
      mode
    );
    setCandidates(built);

    if (mode !== 'vocab') {
      setTranslatingDefs(false);
      return;
    }

    const signal = { cancelled: false };
    setTranslatingDefs(true);
    void batchTranslateWordsToIndo(
      built.map((c) => ({ word: c.targetText, definitions: c.definitions })),
      songLang,
      {
        signal,
        onChunkTranslated: (partial) => {
          if (signal.cancelled) return;
          setCandidates((prev) =>
            prev.map((item) => {
              const hit = partial.get(item.targetText.trim());
              return hit ? { ...item, definitions: hit } : item;
            })
          );
        },
      }
    )
      .catch(() => {
        // Keep offline cleaned definitions
      })
      .finally(() => {
        if (!signal.cancelled) setTranslatingDefs(false);
      });

    return () => {
      signal.cancelled = true;
    };
  }, [song, songLang, mode, existingCards]);

  const visibleCandidates = useMemo(() => {
    return hideLearned ? candidates.filter((c) => !c.alreadyLearned) : candidates;
  }, [candidates, hideLearned]);

  const selectedCount = useMemo(
    () => visibleCandidates.filter((c) => c.selected).length,
    [visibleCandidates]
  );

  const toggleItem = (key: string) => {
    setCandidates((prev) =>
      prev.map((item) => (item.key === key ? { ...item, selected: !item.selected } : item))
    );
  };

  const toggleAllVisible = (checked: boolean) => {
    const visibleKeys = new Set(visibleCandidates.map((c) => c.key));
    setCandidates((prev) =>
      prev.map((item) => (visibleKeys.has(item.key) ? { ...item, selected: checked } : item))
    );
  };

  const handleCreate = async () => {
    const picked = visibleCandidates.filter((c) => c.selected);
    if (picked.length === 0) return;

    setSaving(true);
    try {
      const { deck, cards } = createDeckAndCardsFromCandidates({
        song,
        mode,
        deckTitle,
        selectedCandidates: picked,
      });
      await saveDeckWithCards(deck, cards);
      onCreated(deck.id, cards.length);
    } finally {
      setSaving(false);
    }
  };

  return (
    <OledModalShell
      title="Buat Deck Lagu"
      subtitle={song.title}
      icon={<Layers className="h-4 w-4" />}
      variant="aurora"
      onClose={onClose}
      maxWidthClass="sm:max-w-xl"
    >
      {/* Options */}
      <div className="space-y-3.5 border-b border-white/[0.07] px-5 py-4">
        <div>
          <label className="mb-1.5 block text-xs font-medium text-[#9A9AA6]">Nama Deck</label>
          <input
            type="text"
            value={deckTitle}
            onChange={(e) => setDeckTitle(e.target.value)}
            className="w-full rounded-2xl border border-white/[0.08] bg-[#1D1D22] px-3.5 py-2.5 text-sm text-[#F8F8FA] focus:border-[#22D3EE]/50 focus:outline-none"
          />
        </div>

        {/* Smooth Sliding Pill Segmented Control */}
        <div className="grid grid-cols-2 gap-1.5 rounded-full border border-white/[0.06] bg-[#1D1D22] p-1">
          <button
            type="button"
            onClick={() => setMode('vocab')}
            className={`oled-pill rounded-full px-3.5 py-2 text-center transition ${
              mode === 'vocab'
                ? 'bg-[#2B2B31] text-[#F8F8FA] shadow-[inset_0_0_0_1px_rgba(34,211,238,0.3)]'
                : 'text-[#9A9AA6] hover:text-[#F8F8FA]'
            }`}
          >
            <div className="text-xs font-semibold">Per Kata Unik</div>
            <div className="text-[10px] opacity-75">Kosakata tanpa duplikat</div>
          </button>
          <button
            type="button"
            onClick={() => setMode('sentence')}
            className={`oled-pill rounded-full px-3.5 py-2 text-center transition ${
              mode === 'sentence'
                ? 'bg-[#2B2B31] text-[#F8F8FA] shadow-[inset_0_0_0_1px_rgba(34,211,238,0.3)]'
                : 'text-[#9A9AA6] hover:text-[#F8F8FA]'
            }`}
          >
            <div className="text-xs font-semibold">Per Baris</div>
            <div className="text-[10px] opacity-75">Latihan kalimat + konteks</div>
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <button
            type="button"
            onClick={() => setHideLearned((v) => !v)}
            className="inline-flex items-center gap-2 text-[#F8F8FA]"
          >
            <span
              className={`inline-flex h-4 w-4 items-center justify-center rounded-full border transition ${
                hideLearned
                  ? 'border-[#34D399]/60 bg-[#34D399]/20 text-[#34D399]'
                  : 'border-white/[0.12] bg-[#1D1D22]'
              }`}
            >
              {hideLearned && <Check className="h-2.5 w-2.5" />}
            </span>
            <span className="text-[#9A9AA6]">
              Filter duplikat (sembunyikan yang sudah di deck lain)
            </span>
          </button>

          <div className="flex items-center gap-2.5 text-[11px]">
            <button
              type="button"
              onClick={() => toggleAllVisible(true)}
              className="font-medium text-[#22D3EE] hover:underline"
            >
              Pilih Semua
            </button>
            <span className="text-[#5A5A66]">·</span>
            <button
              type="button"
              onClick={() => toggleAllVisible(false)}
              className="text-[#9A9AA6] hover:text-[#F8F8FA]"
            >
              Kosongkan
            </button>
          </div>
        </div>
      </div>

      {/* Candidate List */}
      <div className="flex-1 space-y-1.5 overflow-y-auto bg-[#08080A]/60 px-5 py-3.5">
        {visibleCandidates.length === 0 ? (
          <p className="py-8 text-center text-sm text-[#5A5A66]">
            Tidak ada item baru yang ditemukan untuk mode ini.
          </p>
        ) : (
          visibleCandidates.map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => toggleItem(item.key)}
              className={`flex w-full items-start gap-3 rounded-2xl border px-3.5 py-2.5 text-left transition ${
                item.selected
                  ? 'border-[#22D3EE]/35 bg-[#1D1D22]'
                  : 'border-white/[0.05] bg-[#141417] opacity-55 hover:opacity-80'
              }`}
            >
              <span
                className={`mt-1 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
                  item.selected
                    ? 'border-[#34D399]/60 bg-[#34D399]/20 text-[#34D399]'
                    : 'border-white/[0.12] bg-[#08080A]'
                }`}
              >
                {item.selected && <Check className="h-2.5 w-2.5" />}
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-baseline gap-2">
                  <span className="hanzi-font text-base font-semibold text-[#F8F8FA]">
                    {item.targetText}
                  </span>
                  {item.pinyin && (
                    <span className="pinyin-font text-xs text-[#22D3EE]">{item.pinyin}</span>
                  )}
                  {item.alreadyLearned && (
                    <span className="rounded-full border border-[#34D399]/30 bg-[#34D399]/10 px-2 py-0.5 text-[10px] text-[#34D399]">
                      Sudah dipelajari
                    </span>
                  )}
                </div>
                {mode === 'sentence' && item.lineTranslation ? (
                  <div className="mt-0.5 truncate text-xs text-[#9A9AA6]">
                    {item.lineTranslation}
                  </div>
                ) : item.definitions.length > 0 ? (
                  <div className="mt-0.5 truncate text-xs text-[#9A9AA6]">
                    {item.definitions[0]}
                  </div>
                ) : null}
              </div>
            </button>
          ))
        )}
      </div>

      {/* Footer */}
      <div className="flex items-center justify-between border-t border-white/[0.07] px-5 py-3.5">
        <div className="flex flex-wrap items-baseline gap-1.5 text-xs text-[#9A9AA6]">
          <span>Dipilih</span>
          <DotMatrixCounter value={selectedCount} className="text-base font-bold text-[#F8F8FA]" />
          <span>kartu</span>
          {translatingDefs && (
            <span className="ml-1 inline-flex items-center gap-1 text-[10px] text-[#22D3EE]">
              <Loader2 className="h-3 w-3 animate-spin" />
              <span>Terjemah ID...</span>
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onClose}
            className="oled-pill rounded-full border border-white/[0.08] bg-[#1D1D22] px-4 py-2 text-xs font-medium text-[#9A9AA6] hover:bg-[#2B2B31] hover:text-[#F8F8FA]"
          >
            Batal
          </button>
          <button
            type="button"
            disabled={selectedCount === 0 || saving}
            onClick={handleCreate}
            className="oled-pill rounded-full border border-white/[0.12] bg-[#2B2B31] px-5 py-2 text-xs font-semibold text-[#F8F8FA] hover:border-[#22D3EE]/45 hover:bg-[#383842] disabled:opacity-40"
          >
            {saving ? 'Menyimpan...' : `Buat Deck (${selectedCount})`}
          </button>
        </div>
      </div>
    </OledModalShell>
  );
};
