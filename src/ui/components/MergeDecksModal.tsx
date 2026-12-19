import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Check, GitMerge } from 'lucide-react';
import { mergeDecksBalanced } from '../../core/deck-builder/deckMerger';
import { replaceDecksWithMerged } from '../../core/storage/db';
import type { Deck, Flashcard } from '../../core/types';
import { DotMatrixCounter, OledModalShell } from './DotMatrixPrimitives';

interface MergeDecksModalProps {
  decks: Deck[];
  cards: Flashcard[];
  onClose: () => void;
  onMerged: (mergedDeckId: string) => Promise<void>;
}

export const MergeDecksModal: React.FC<MergeDecksModalProps> = ({
  decks,
  cards,
  onClose,
  onMerged,
}) => {
  const [selectedIds, setSelectedIds] = useState<string[]>(() =>
    decks.slice(0, 2).map((d) => d.id)
  );
  const [mergedTitle, setMergedTitle] = useState('');
  const [merging, setMerging] = useState(false);

  const selectedDecks = useMemo(
    () => decks.filter((d) => selectedIds.includes(d.id)),
    [decks, selectedIds]
  );

  useEffect(() => {
    const names = Array.from(
      new Set(selectedDecks.map((d) => d.songTitle).filter(Boolean))
    );
    if (names.length === 0) {
      setMergedTitle('');
    } else {
      const base =
        names.slice(0, 2).join(' + ') +
        (names.length > 2 ? ` (+${names.length - 2})` : '');
      setMergedTitle(`${base} (Gabungan)`);
    }
  }, [selectedDecks]);

  const previewStats = useMemo(() => {
    if (selectedDecks.length < 2) return null;
    const result = mergeDecksBalanced({
      decksToMerge: selectedDecks,
      cards,
      mergedTitle,
    });
    return result.stats;
  }, [selectedDecks, cards, mergedTitle]);

  const toggleDeck = (deckId: string) => {
    setSelectedIds((prev) =>
      prev.includes(deckId) ? prev.filter((id) => id !== deckId) : [...prev, deckId]
    );
  };

  const handleMerge = async () => {
    if (selectedDecks.length < 2) return;
    setMerging(true);
    try {
      const result = mergeDecksBalanced({
        decksToMerge: selectedDecks,
        cards,
        mergedTitle,
      });
      await replaceDecksWithMerged({
        sourceDeckIds: selectedDecks.map((d) => d.id),
        mergedDeck: result.mergedDeck,
        mergedCards: result.mergedCards,
      });
      await onMerged(result.mergedDeck.id);
    } finally {
      setMerging(false);
    }
  };

  return (
    <OledModalShell
      title="Gabung & Hapus Deck"
      subtitle="Deduplikasi seimbang antar lagu"
      icon={<GitMerge className="h-4 w-4" />}
      variant="spectrum"
      onClose={onClose}
      maxWidthClass="sm:max-w-lg"
    >
      <div className="flex-1 space-y-4 overflow-y-auto p-5">
        <div className="flex items-start gap-2.5 rounded-2xl border border-dashed border-[#FF455E]/40 bg-[#FF455E]/10 px-3.5 py-3 text-xs text-[#F8F8FA]">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#FF455E]" />
          <p className="leading-relaxed text-[#9A9AA6]">
            <strong className="text-[#FF455E]">Hapus Deck Asal:</strong> Pilih minimal 2 deck.
            Duplikat dihapus otomatis secara seimbang antar lagu (progres FSRS tetap aman), lalu
            deck asal akan dihapus.
          </p>
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-medium text-[#9A9AA6]">
            Nama Deck Gabungan
          </label>
          <input
            type="text"
            value={mergedTitle}
            onChange={(e) => setMergedTitle(e.target.value)}
            placeholder="Mis. Gabungan Lagu Mandarin"
            className="w-full rounded-2xl border border-white/[0.08] bg-[#1D1D22] px-3.5 py-2.5 text-sm text-[#F8F8FA] focus:border-[#22D3EE]/50 focus:outline-none"
          />
        </div>

        <div className="space-y-2">
          <div className="font-dotmatrix text-[11px] uppercase tracking-wider text-[#9A9AA6]">
            PILIH DECK ({selectedIds.length} DIPILIH)
          </div>
          {decks.map((deck) => {
            const checked = selectedIds.includes(deck.id);
            const count = cards.filter((c) => c.deckId === deck.id).length;
            const balancedOut = previewStats?.countBySong[deck.songId];
            return (
              <button
                key={deck.id}
                type="button"
                onClick={() => toggleDeck(deck.id)}
                className={`flex w-full items-center gap-3 rounded-2xl border px-3.5 py-3 text-left transition ${
                  checked
                    ? 'border-[#34D399]/40 bg-[#1D1D22]'
                    : 'border-white/[0.06] bg-[#141417] hover:border-white/[0.12]'
                }`}
              >
                <span
                  className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${
                    checked
                      ? 'border-[#34D399]/60 bg-[#34D399]/20 text-[#34D399] shadow-[0_0_8px_rgba(52,211,153,0.4)]'
                      : 'border-white/[0.12] bg-[#08080A]'
                  }`}
                >
                  {checked && <Check className="h-3 w-3" />}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-semibold text-[#F8F8FA]">{deck.title}</div>
                  <div className="text-xs text-[#9A9AA6]">
                    {count} kartu · {deck.mode === 'vocab' ? 'Kosakata' : 'Kalimat'}
                  </div>
                </div>
                {checked && balancedOut !== undefined && (
                  <span className="shrink-0 rounded-full border border-[#34D399]/35 bg-[#34D399]/10 px-2.5 py-0.5 font-dotmatrix text-[10px] font-bold text-[#34D399]">
                    ~{balancedOut} KARTU
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {previewStats && (
          <div className="space-y-1.5 rounded-2xl border border-white/[0.06] bg-[#1D1D22] p-3.5 text-xs text-[#9A9AA6]">
            <div className="flex justify-between">
              <span>Total kartu awal</span>
              <span className="font-dotmatrix text-[#F8F8FA]">{previewStats.totalInputCards}</span>
            </div>
            <div className="flex justify-between">
              <span>Duplikat dihapus otomatis</span>
              <span className="font-dotmatrix text-[#FFA524]">
                -{previewStats.duplicatesRemoved}
              </span>
            </div>
            <div className="flex justify-between border-t border-white/[0.06] pt-2 font-semibold text-[#F8F8FA]">
              <span>Hasil akhir deck gabungan</span>
              <DotMatrixCounter
                value={`${previewStats.uniqueCards} kartu`}
                chromatic={false}
                className="text-sm text-[#34D399]"
              />
            </div>
          </div>
        )}
      </div>

      <div className="flex items-center justify-end gap-2 border-t border-white/[0.07] px-5 py-3.5">
        <button
          type="button"
          onClick={onClose}
          className="oled-pill rounded-full border border-white/[0.08] bg-[#1D1D22] px-4 py-2 text-xs font-medium text-[#9A9AA6] hover:bg-[#2B2B31] hover:text-[#F8F8FA]"
        >
          Batal
        </button>
        <button
          type="button"
          disabled={selectedDecks.length < 2 || merging}
          onClick={handleMerge}
          className="oled-pill inline-flex items-center gap-1.5 rounded-full border border-white/[0.12] bg-[#2B2B31] px-5 py-2 text-xs font-semibold text-[#F8F8FA] hover:border-[#22D3EE]/45 hover:bg-[#383842] disabled:opacity-40"
        >
          <GitMerge className="h-3.5 w-3.5 text-[#22D3EE]" />
          <span>
            {merging
              ? 'Menggabungkan...'
              : `Gabung & Hapus (${previewStats?.uniqueCards ?? 0})`}
          </span>
        </button>
      </div>
    </OledModalShell>
  );
};
