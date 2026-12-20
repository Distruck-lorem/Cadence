import React, { useState } from 'react';
import { ArrowRight, GitMerge, Layers, Play, Trash2 } from 'lucide-react';
import { getAnkiPhaseStats } from '../../core/srs/fsrsEngine';
import type { Deck, Flashcard } from '../../core/types';
import { MergeDecksModal } from '../components/MergeDecksModal';

interface DecksPageProps {
  decks: Deck[];
  cards: Flashcard[];
  nowMs?: number;
  onStartReviewDeck: (deckId: string) => void;
  onStartPracticeDeck: (deckId: string) => void;
  onDeleteDeck: (deckId: string) => Promise<void>;
  onMergedDecks: () => Promise<void>;
}

export const DecksPage: React.FC<DecksPageProps> = ({
  decks,
  cards,
  nowMs,
  onStartReviewDeck,
  onStartPracticeDeck,
  onDeleteDeck,
  onMergedDecks,
}) => {
  const [showMergeModal, setShowMergeModal] = useState(false);
  const effectiveNowMs = nowMs ?? Date.now();
  const globalPhases = getAnkiPhaseStats(cards, effectiveNowMs);
  const globalWaitingLearn = Math.max(0, globalPhases.all.learn - globalPhases.due.learn);

  return (
    <div className="mx-auto max-w-6xl space-y-5 pb-28 lg:pb-10">
      {/* Top Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-[22px] border border-white/[0.07] bg-[#141417] p-5">
        <div>
          <h1 className="flex items-center gap-2.5 text-lg font-bold tracking-tight text-[#F8F8FA] sm:text-xl">
            <Layers className="h-5 w-5 text-[#22D3EE]" />
            <span>Decks</span>
          </h1>
          <p className="mt-1 text-xs text-[#9A9AA6]">
            Setiap deck menyimpan kosakata atau kalimat beserta klip waktu lagu untuk latihan FSRS.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="inline-flex items-center gap-2.5 rounded-full border border-white/[0.08] bg-[#1D1D22] px-3.5 py-1.5 text-xs">
            <span title="New (Belum dipelajari)" className="flex items-center gap-1">
              <span className="font-dotmatrix font-bold text-[#38BDF8]">{globalPhases.due.new}</span>
              <span className="text-[11px] text-[#9A9AA6]">New</span>
            </span>
            <span className="text-[#5A5A66]">·</span>
            <span title="Learn (Siap sekarang)" className="flex items-center gap-1">
              <span className="font-dotmatrix font-bold text-[#FFA524]">{globalPhases.due.learn}</span>
              <span className="text-[11px] text-[#9A9AA6]">
                Learn{globalWaitingLearn > 0 ? ` (${globalWaitingLearn}⏳)` : ''}
              </span>
            </span>
            <span className="text-[#5A5A66]">·</span>
            <span title="Review (Ulangi sebelumnya)" className="flex items-center gap-1">
              <span className="font-dotmatrix font-bold text-[#34D399]">{globalPhases.due.review}</span>
              <span className="text-[11px] text-[#9A9AA6]">Review</span>
            </span>
          </div>

          {decks.length >= 2 && (
            <button
              type="button"
              onClick={() => setShowMergeModal(true)}
              className="oled-pill inline-flex items-center gap-1.5 rounded-full border border-white/[0.1] bg-[#2B2B31] px-4 py-2 text-xs font-semibold text-[#F8F8FA] hover:border-[#22D3EE]/45 hover:bg-[#383842]"
            >
              <GitMerge className="h-3.5 w-3.5 text-[#22D3EE]" />
              <span>Gabung Deck</span>
            </button>
          )}
        </div>
      </div>

      {decks.length === 0 ? (
        <div className="rounded-[22px] border border-dashed border-white/[0.08] bg-[#141417]/60 p-12 text-center">
          <p className="text-sm font-semibold text-[#F8F8FA]">Belum ada deck yang dibuat.</p>
          <p className="mt-1.5 text-xs text-[#9A9AA6]">
            Buka lagu dari halaman Home, lalu klik &ldquo;Buat Deck&rdquo;.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {decks.map((deck) => {
            const deckCards = cards.filter((c) => c.deckId === deck.id);
            const deckPhases = getAnkiPhaseStats(deckCards, effectiveNowMs);
            const dueCount = deckPhases.due.total;
            const deckWaitingLearn = Math.max(0, deckPhases.all.learn - deckPhases.due.learn);
            const masteredCount = Math.max(0, deckCards.length - dueCount);
            const filledSegs =
              deckCards.length > 0 ? Math.round((masteredCount / deckCards.length) * 12) : 0;

            return (
              <div
                key={deck.id}
                className="flex h-full flex-col justify-between rounded-[22px] border border-white/[0.07] bg-[#141417] p-6 transition-colors hover:border-white/[0.14]"
              >
                <div>
                  {/* Top Meta Strip */}
                  <div className="flex items-center justify-between gap-2">
                    <span className="rounded-full border border-white/[0.08] bg-[#1D1D22] px-2.5 py-0.5 font-dotmatrix text-[10px] uppercase text-[#9A9AA6]">
                      {deck.mode === 'vocab' ? 'KOSAKATA' : 'KALIMAT'}
                    </span>
                    <button
                      type="button"
                      onClick={() => void onDeleteDeck(deck.id)}
                      title="Hapus deck"
                      className="oled-pill rounded-xl p-1.5 text-[#5A5A66] hover:bg-[#1D1D22] hover:text-[#FF455E]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <h2 className="mt-3 text-base font-bold text-[#F8F8FA]">{deck.title}</h2>
                  <p className="mt-0.5 truncate text-xs text-[#9A9AA6]">
                    {deck.songTitle} {deck.artist ? `· ${deck.artist}` : ''}
                  </p>

                  {/* 3 Anki Phases: New / Learn / Review */}
                  <div className="mt-4 grid grid-cols-3 gap-1.5 rounded-2xl border border-white/[0.06] bg-[#1D1D22] p-2.5 text-center">
                    <div>
                      <div className="font-dotmatrix text-base font-bold text-[#38BDF8]">
                        {deckPhases.due.new}
                      </div>
                      <div className="text-[10px] text-[#9A9AA6]">New</div>
                    </div>
                    <div className="border-x border-white/[0.06]">
                      <div className="font-dotmatrix text-base font-bold text-[#FFA524]">
                        {deckPhases.due.learn}
                      </div>
                      <div className="text-[10px] text-[#9A9AA6]">
                        {deckWaitingLearn > 0 ? `Learn (${deckWaitingLearn}⏳)` : 'Learn'}
                      </div>
                    </div>
                    <div>
                      <div className="font-dotmatrix text-base font-bold text-[#34D399]">
                        {deckPhases.due.review}
                      </div>
                      <div className="text-[10px] text-[#9A9AA6]">Review</div>
                    </div>
                  </div>

                  <div className="mt-2.5 flex items-center justify-between text-[11px] text-[#5A5A66]">
                    <span>{dueCount} siap hari ini</span>
                    <span className="font-dotmatrix">{deckCards.length} TOTAL</span>
                  </div>

                  {/* Thin Segmented LED-Dot Mastery Bar */}
                  <div className="mt-2 grid grid-cols-12 gap-1">
                    {Array.from({ length: 12 }).map((_, segIdx) => (
                      <span
                        key={segIdx}
                        className={`h-1.5 rounded-full ${
                          segIdx < filledSegs
                            ? 'bg-[#34D399] shadow-[0_0_6px_rgba(52,211,153,0.5)]'
                            : 'bg-[#1D1D22]'
                        }`}
                      />
                    ))}
                  </div>
                </div>

                {/* Bottom Action Pills */}
                <div className="mt-5 grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={dueCount === 0 && deckWaitingLearn === 0}
                    onClick={() => onStartReviewDeck(deck.id)}
                    className="oled-pill inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-full border border-white/[0.1] bg-[#2B2B31] px-3 py-2 text-xs font-semibold text-[#F8F8FA] hover:border-[#22D3EE]/45 hover:bg-[#383842] disabled:cursor-not-allowed disabled:opacity-35"
                  >
                    <span>{dueCount === 0 && deckWaitingLearn > 0 ? 'Timer' : 'Review'}</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={deckCards.length === 0}
                    onClick={() => onStartPracticeDeck(deck.id)}
                    className="oled-pill inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-full border border-white/[0.08] bg-[#1D1D22] px-3 py-2 text-xs font-medium text-[#9A9AA6] hover:bg-[#2B2B31] hover:text-[#F8F8FA] disabled:opacity-35"
                  >
                    <Play className="h-3 w-3 text-[#22D3EE]" />
                    <span>Latihan Bebas</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {showMergeModal && (
        <MergeDecksModal
          decks={decks}
          cards={cards}
          onClose={() => setShowMergeModal(false)}
          onMerged={async () => {
            setShowMergeModal(false);
            await onMergedDecks();
          }}
        />
      )}
    </div>
  );
};
