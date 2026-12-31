import React, { useMemo, useState } from 'react';
import { ArrowRight, Clock, GitMerge, Layers, Play, Star, Trash2 } from 'lucide-react';
import {
  buildCategorizedDecks,
  countDecksByCategory,
  DECK_LANGUAGE_META,
  filterAndSortDecks,
  type DeckCategoryId,
  type DeckLanguageGroup,
} from '../../core/deck-builder/deckCategories';
import { getAnkiPhaseStats } from '../../core/srs/fsrsEngine';
import type { Deck, Flashcard, Song } from '../../core/types';
import { MergeDecksModal } from '../components/MergeDecksModal';

interface DecksPageProps {
  decks: Deck[];
  cards: Flashcard[];
  songs: Song[];
  nowMs?: number;
  onStartReviewDeck: (deckId: string) => void;
  onStartPracticeDeck: (deckId: string) => void;
  onToggleFavoriteDeck: (deckId: string) => Promise<void>;
  onDeleteDeck: (deckId: string) => Promise<void>;
  onMergedDecks: () => Promise<void>;
}

interface CategoryTabSpec {
  id: DeckCategoryId;
  label: string;
  sublabel: string;
  shortCode: string;
  activeBlockClass: string;
  activeCountClass: string;
  inactiveBadgeClass: string;
  sectionRuleClass: string;
  sectionBadgeClass: string;
}

const CATEGORY_TABS: CategoryTabSpec[] = [
  {
    id: 'recent',
    label: 'Recent',
    sublabel: 'Terakhir dipelajari',
    shortCode: 'REC',
    activeBlockClass: 'border-[#22D3EE] bg-[#22D3EE] text-[#08080A]',
    activeCountClass: 'bg-[#08080A]/15 text-[#08080A] border-[#08080A]/20',
    inactiveBadgeClass: 'border-[#22D3EE]/40 bg-[#22D3EE]/12 text-[#22D3EE]',
    sectionRuleClass: 'border-[#22D3EE]/50',
    sectionBadgeClass: 'bg-[#22D3EE] text-[#08080A]',
  },
  {
    id: 'favorite',
    label: 'Favorite',
    sublabel: 'Deck berbintang',
    shortCode: 'FAV',
    activeBlockClass: 'border-[#F59E0B] bg-[#F59E0B] text-[#08080A]',
    activeCountClass: 'bg-[#08080A]/15 text-[#08080A] border-[#08080A]/20',
    inactiveBadgeClass: 'border-[#F59E0B]/45 bg-[#F59E0B]/12 text-[#F59E0B]',
    sectionRuleClass: 'border-[#F59E0B]/55',
    sectionBadgeClass: 'bg-[#F59E0B] text-[#08080A]',
  },
  {
    id: 'zh',
    label: 'Mandarin',
    sublabel: '中文 · ZH',
    shortCode: 'ZH',
    activeBlockClass: 'border-[#34D399] bg-[#34D399] text-[#08080A]',
    activeCountClass: 'bg-[#08080A]/15 text-[#08080A] border-[#08080A]/20',
    inactiveBadgeClass: 'border-[#34D399]/45 bg-[#34D399]/12 text-[#34D399]',
    sectionRuleClass: 'border-[#34D399]/55',
    sectionBadgeClass: 'bg-[#34D399] text-[#08080A]',
  },
  {
    id: 'ja',
    label: 'Jepang',
    sublabel: '日本語 · JA',
    shortCode: 'JA',
    activeBlockClass: 'border-[#A78BFA] bg-[#A78BFA] text-[#08080A]',
    activeCountClass: 'bg-[#08080A]/15 text-[#08080A] border-[#08080A]/20',
    inactiveBadgeClass: 'border-[#A78BFA]/45 bg-[#A78BFA]/12 text-[#A78BFA]',
    sectionRuleClass: 'border-[#A78BFA]/55',
    sectionBadgeClass: 'bg-[#A78BFA] text-[#08080A]',
  },
  {
    id: 'mixed',
    label: 'Campuran',
    sublabel: '中+日 · MIX',
    shortCode: 'MIX',
    activeBlockClass: 'border-[#38BDF8] bg-[#38BDF8] text-[#08080A]',
    activeCountClass: 'bg-[#08080A]/15 text-[#08080A] border-[#08080A]/20',
    inactiveBadgeClass: 'border-[#38BDF8]/45 bg-[#38BDF8]/12 text-[#38BDF8]',
    sectionRuleClass: 'border-[#38BDF8]/55',
    sectionBadgeClass: 'bg-[#38BDF8] text-[#08080A]',
  },
];

function getLanguageBadgeStyle(lang: DeckLanguageGroup): string {
  if (lang === 'zh') {
    return 'border-[#34D399]/50 bg-[#34D399]/15 text-[#34D399]';
  }
  if (lang === 'ja') {
    return 'border-[#A78BFA]/50 bg-[#A78BFA]/15 text-[#A78BFA]';
  }
  return 'border-[#38BDF8]/50 bg-[#38BDF8]/15 text-[#38BDF8]';
}

function formatLastStudied(ts: number, nowMs: number): string {
  const diffSec = Math.max(0, Math.floor((nowMs - ts) / 1000));
  if (diffSec < 60) return 'Baru saja';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} mnt lalu`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr} jam lalu`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 30) return `${diffDay} hari lalu`;
  return new Date(ts).toLocaleDateString('id-ID', { day: 'numeric', month: 'short' });
}

export const DecksPage: React.FC<DecksPageProps> = ({
  decks,
  cards,
  songs,
  nowMs,
  onStartReviewDeck,
  onStartPracticeDeck,
  onToggleFavoriteDeck,
  onDeleteDeck,
  onMergedDecks,
}) => {
  const [activeCategory, setActiveCategory] = useState<DeckCategoryId>('recent');
  const [showMergeModal, setShowMergeModal] = useState(false);

  const effectiveNowMs = nowMs ?? Date.now();
  const globalPhases = getAnkiPhaseStats(cards, effectiveNowMs);
  const globalWaitingLearn = Math.max(0, globalPhases.all.learn - globalPhases.due.learn);

  const categorizedItems = useMemo(
    () => buildCategorizedDecks(decks, cards, songs),
    [decks, cards, songs]
  );

  const counts = useMemo(
    () => countDecksByCategory(categorizedItems),
    [categorizedItems]
  );

  const visibleTabs = useMemo(
    () => CATEGORY_TABS.filter((tab) => tab.id !== 'mixed' || counts.mixed > 0),
    [counts.mixed]
  );

  const effectiveCategory: DeckCategoryId =
    activeCategory === 'mixed' && counts.mixed === 0 ? 'recent' : activeCategory;

  const activeTabMeta =
    visibleTabs.find((tab) => tab.id === effectiveCategory) ?? visibleTabs[0];

  const visibleDecks = useMemo(
    () => filterAndSortDecks(categorizedItems, effectiveCategory),
    [categorizedItems, effectiveCategory]
  );

  const categoryDueTotal = useMemo(() => {
    let total = 0;
    for (const item of visibleDecks) {
      total += getAnkiPhaseStats(item.cards, effectiveNowMs).due.total;
    }
    return total;
  }, [visibleDecks, effectiveNowMs]);

  return (
    <div className="mx-auto max-w-6xl space-y-6 pb-28 lg:pb-10">
      {/* Top Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-white/[0.12] bg-[#141417] p-5">
        <div>
          <h1 className="flex items-center gap-2.5 text-xl font-extrabold tracking-tight text-[#F8F8FA]">
            <Layers className="h-5 w-5 text-[#22D3EE]" aria-hidden="true" />
            <span>Decks</span>
          </h1>
          <p className="mt-1 text-xs text-[#A1A1AE]">
            Kumpulan deck kosakata dan kalimat untuk latihan FSRS beserta klip audio lagu.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="inline-flex items-center gap-3 rounded-lg border border-white/[0.14] bg-[#1A1A20] px-3.5 py-2 text-xs">
            <span title="New (Belum dipelajari)" className="flex items-center gap-1.5">
              <span className="font-dotmatrix text-sm font-bold text-[#38BDF8]">
                {globalPhases.due.new}
              </span>
              <span className="font-medium text-[#D4D4DC]">New</span>
            </span>
            <span className="h-3.5 w-px bg-white/[0.14]" aria-hidden="true" />
            <span title="Learn (Siap sekarang)" className="flex items-center gap-1.5">
              <span className="font-dotmatrix text-sm font-bold text-[#FFA524]">
                {globalPhases.due.learn}
              </span>
              <span className="font-medium text-[#D4D4DC]">
                Learn{globalWaitingLearn > 0 ? ` (+${globalWaitingLearn})` : ''}
              </span>
            </span>
            <span className="h-3.5 w-px bg-white/[0.14]" aria-hidden="true" />
            <span title="Review (Ulangi sebelumnya)" className="flex items-center gap-1.5">
              <span className="font-dotmatrix text-sm font-bold text-[#34D399]">
                {globalPhases.due.review}
              </span>
              <span className="font-medium text-[#D4D4DC]">Review</span>
            </span>
          </div>

          {decks.length >= 2 && (
            <button
              type="button"
              onClick={() => setShowMergeModal(true)}
              className="inline-flex min-h-[40px] cursor-pointer items-center gap-2 rounded-lg border border-white/[0.2] bg-[#24242C] px-4 py-2 text-xs font-bold text-[#F8F8FA] transition-colors hover:border-[#22D3EE] hover:bg-[#2F2F3A] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#22D3EE]"
            >
              <GitMerge className="h-3.5 w-3.5 text-[#22D3EE]" aria-hidden="true" />
              <span>Gabung Deck</span>
            </button>
          )}
        </div>
      </div>

      {/* Strong Architectural Category Switcher (Non-Capsule Solid Block Tiles) */}
      <div
        role="tablist"
        aria-label="Kategori Deck"
        className={`grid gap-2 rounded-xl border-2 border-white/[0.14] bg-[#0B0B0F] p-2 ${
          visibleTabs.length >= 5
            ? 'grid-cols-2 sm:grid-cols-5'
            : 'grid-cols-2 sm:grid-cols-4'
        }`}
      >
        {visibleTabs.map((tab) => {
          const isActive = effectiveCategory === tab.id;
          const tabCount = counts[tab.id];

          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => setActiveCategory(tab.id)}
              className={`group flex min-h-[64px] cursor-pointer flex-col justify-between rounded-lg border-2 px-3.5 py-2.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#22D3EE] ${
                isActive
                  ? tab.activeBlockClass
                  : 'border-white/[0.1] bg-[#16161C] text-[#F8F8FA] hover:border-white/[0.28] hover:bg-[#1E1E26]'
              }`}
            >
              <div className="flex w-full items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5">
                  {tab.id === 'recent' ? (
                    <Clock
                      className={`h-4 w-4 shrink-0 ${isActive ? 'text-[#08080A]' : 'text-[#22D3EE]'}`}
                      aria-hidden="true"
                    />
                  ) : tab.id === 'favorite' ? (
                    <Star
                      className={`h-4 w-4 shrink-0 ${
                        isActive
                          ? 'fill-current text-[#08080A]'
                          : tabCount > 0
                            ? 'fill-current text-[#F59E0B]'
                            : 'text-[#F59E0B]'
                      }`}
                      aria-hidden="true"
                    />
                  ) : (
                    <span
                      className={`inline-flex h-5 min-w-[26px] items-center justify-center rounded border px-1 font-dotmatrix text-[10px] font-bold ${
                        isActive
                          ? 'border-[#08080A]/30 bg-[#08080A] text-[#F8F8FA]'
                          : tab.inactiveBadgeClass
                      }`}
                    >
                      {tab.shortCode}
                    </span>
                  )}
                  <span className="text-sm font-extrabold tracking-tight">{tab.label}</span>
                </span>

                <span
                  className={`inline-flex min-w-[28px] items-center justify-center rounded-md border px-1.5 py-0.5 font-dotmatrix text-xs font-bold ${
                    isActive
                      ? tab.activeCountClass
                      : 'border-white/[0.12] bg-[#0B0B0F] text-[#F8F8FA]'
                  }`}
                >
                  {tabCount}
                </span>
              </div>

              <span
                className={`mt-1.5 text-[11px] font-semibold ${
                  isActive ? 'text-[#08080A]/80' : 'text-[#9A9AA6]'
                }`}
              >
                {tab.sublabel}
              </span>
            </button>
          );
        })}
      </div>

      {/* Active Category Header Strip */}
      {decks.length > 0 && (
        <div
          className={`flex flex-wrap items-center justify-between gap-3 border-b-2 pb-3 ${activeTabMeta.sectionRuleClass}`}
        >
          <div className="flex items-center gap-2.5">
            <span
              className={`inline-flex items-center justify-center rounded-md px-2 py-1 font-dotmatrix text-[11px] font-bold ${activeTabMeta.sectionBadgeClass}`}
            >
              {activeTabMeta.shortCode}
            </span>
            <h2 className="text-base font-extrabold tracking-tight text-[#F8F8FA] sm:text-lg">
              {effectiveCategory === 'recent'
                ? 'Deck Terbaru'
                : effectiveCategory === 'favorite'
                  ? 'Deck Favorit'
                  : effectiveCategory === 'zh'
                    ? 'Deck Bahasa Mandarin (中文)'
                    : effectiveCategory === 'ja'
                      ? 'Deck Bahasa Jepang (日本語)'
                      : 'Deck Bahasa Campuran'}
            </h2>
          </div>

          <div className="flex items-center gap-2 text-xs font-semibold text-[#D4D4DC]">
            <span>{visibleDecks.length} deck</span>
            <span className="text-[#5A5A66]">/</span>
            <span className="text-[#22D3EE]">{categoryDueTotal} kartu siap hari ini</span>
          </div>
        </div>
      )}

      {/* Content Grid / Empty States */}
      {decks.length === 0 ? (
        <div className="rounded-xl border-2 border-dashed border-white/[0.14] bg-[#141417]/70 p-12 text-center">
          <p className="text-sm font-bold text-[#F8F8FA]">Belum ada deck yang dibuat.</p>
          <p className="mt-1.5 text-xs text-[#A1A1AE]">
            Buka lagu dari halaman Home, lalu klik &ldquo;Buat Deck&rdquo;.
          </p>
        </div>
      ) : visibleDecks.length === 0 ? (
        <div className="rounded-xl border-2 border-dashed border-white/[0.14] bg-[#141417]/70 p-10 text-center">
          <p className="text-sm font-bold text-[#F8F8FA]">
            {effectiveCategory === 'favorite'
              ? 'Belum ada deck di kategori Favorite.'
              : `Belum ada deck untuk bahasa ${activeTabMeta.label}.`}
          </p>
          <p className="mt-1.5 text-xs text-[#A1A1AE]">
            {effectiveCategory === 'favorite'
              ? 'Tekan ikon bintang di pojok kanan atas kartu deck untuk menandainya sebagai favorit.'
              : `Buka lagu berbahasa ${activeTabMeta.label} lalu buat deck baru agar muncul di sini.`}
          </p>
          <button
            type="button"
            onClick={() => setActiveCategory('recent')}
            className="mt-4 inline-flex min-h-[40px] cursor-pointer items-center gap-2 rounded-lg border border-white/[0.2] bg-[#24242C] px-4 py-2 text-xs font-bold text-[#F8F8FA] transition-colors hover:border-[#22D3EE] hover:bg-[#2F2F3A]"
          >
            <Clock className="h-3.5 w-3.5 text-[#22D3EE]" aria-hidden="true" />
            <span>Lihat Semua Recent ({counts.recent})</span>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {visibleDecks.map(({ deck, cards: deckCards, language, recentAt }) => {
            const deckPhases = getAnkiPhaseStats(deckCards, effectiveNowMs);
            const dueCount = deckPhases.due.total;
            const deckWaitingLearn = Math.max(0, deckPhases.all.learn - deckPhases.due.learn);
            const masteredCount = Math.max(0, deckCards.length - dueCount);
            const filledSegs =
              deckCards.length > 0 ? Math.round((masteredCount / deckCards.length) * 12) : 0;
            const langMeta = DECK_LANGUAGE_META[language];
            const canReview = dueCount > 0 || deckWaitingLearn > 0;

            return (
              <div
                key={deck.id}
                className={`flex h-full flex-col justify-between rounded-xl border bg-[#141417] p-5 transition-colors ${
                  deck.isFavorite
                    ? 'border-[#F59E0B]/45 hover:border-[#F59E0B]/75'
                    : 'border-white/[0.14] hover:border-white/[0.28]'
                }`}
              >
                <div>
                  {/* Top Meta Strip: Sharp Non-Capsule Tags + Favorite & Delete */}
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-dotmatrix text-[10px] font-bold uppercase ${getLanguageBadgeStyle(
                          language
                        )}`}
                      >
                        <span>{langMeta.code}</span>
                        <span className="font-sans text-[10px] font-semibold">
                          {langMeta.nativeLabel}
                        </span>
                      </span>
                      <span className="rounded-md border border-white/[0.14] bg-[#1D1D22] px-2 py-0.5 font-dotmatrix text-[10px] font-bold uppercase text-[#D4D4DC]">
                        {deck.mode === 'vocab' ? 'KOSAKATA' : 'KALIMAT'}
                      </span>
                    </div>

                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => void onToggleFavoriteDeck(deck.id)}
                        aria-label={deck.isFavorite ? 'Hapus dari favorit' : 'Tandai favorit'}
                        aria-pressed={Boolean(deck.isFavorite)}
                        title={deck.isFavorite ? 'Hapus dari Favorit' : 'Tandai Favorit'}
                        className={`inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg border transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F59E0B] ${
                          deck.isFavorite
                            ? 'border-[#F59E0B]/60 bg-[#F59E0B]/20 text-[#F59E0B] hover:bg-[#F59E0B]/30'
                            : 'border-white/[0.12] bg-[#1A1A20] text-[#9A9AA6] hover:border-[#F59E0B]/50 hover:text-[#F59E0B]'
                        }`}
                      >
                        <Star
                          className={`h-4 w-4 ${deck.isFavorite ? 'fill-current' : ''}`}
                          aria-hidden="true"
                        />
                      </button>
                      <button
                        type="button"
                        onClick={() => void onDeleteDeck(deck.id)}
                        aria-label="Hapus deck"
                        title="Hapus deck"
                        className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg border border-white/[0.12] bg-[#1A1A20] text-[#9A9AA6] transition-colors hover:border-[#FF455E]/50 hover:bg-[#FF455E]/10 hover:text-[#FF455E] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FF455E]"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>
                  </div>

                  <h3 className="mt-3.5 text-base font-extrabold leading-snug text-[#F8F8FA]">
                    {deck.title}
                  </h3>
                  <p className="mt-1 truncate text-xs text-[#A1A1AE]">
                    {deck.songTitle} {deck.artist ? `· ${deck.artist}` : ''}
                  </p>

                  {/* 3 Anki Phases: New / Learn / Review */}
                  <div className="mt-4 grid grid-cols-3 gap-1.5 rounded-lg border border-white/[0.12] bg-[#1A1A20] p-2.5 text-center">
                    <div>
                      <div className="font-dotmatrix text-base font-bold text-[#38BDF8]">
                        {deckPhases.due.new}
                      </div>
                      <div className="text-[10px] font-semibold text-[#A1A1AE]">New</div>
                    </div>
                    <div className="border-x border-white/[0.1]">
                      <div className="font-dotmatrix text-base font-bold text-[#FFA524]">
                        {deckPhases.due.learn}
                      </div>
                      <div className="text-[10px] font-semibold text-[#A1A1AE]">
                        {deckWaitingLearn > 0 ? `Learn (+${deckWaitingLearn})` : 'Learn'}
                      </div>
                    </div>
                    <div>
                      <div className="font-dotmatrix text-base font-bold text-[#34D399]">
                        {deckPhases.due.review}
                      </div>
                      <div className="text-[10px] font-semibold text-[#A1A1AE]">Review</div>
                    </div>
                  </div>

                  <div className="mt-3 flex items-center justify-between text-[11px] font-medium text-[#A1A1AE]">
                    <span>
                      {deck.lastReviewedAt
                        ? `Dipakai ${formatLastStudied(recentAt, effectiveNowMs)}`
                        : `${dueCount} siap hari ini`}
                    </span>
                    <span className="font-dotmatrix font-bold text-[#D4D4DC]">
                      {deckCards.length} TOTAL
                    </span>
                  </div>

                  {/* Sharp Segmented LED Mastery Bar */}
                  <div className="mt-2 grid grid-cols-12 gap-1">
                    {Array.from({ length: 12 }).map((_, segIdx) => (
                      <span
                        key={segIdx}
                        className={`h-2 rounded-[2px] ${
                          segIdx < filledSegs ? 'bg-[#34D399]' : 'bg-[#22222B]'
                        }`}
                      />
                    ))}
                  </div>
                </div>

                {/* Strong Rectangular Action Buttons */}
                <div className="mt-5 grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={!canReview}
                    onClick={() => onStartReviewDeck(deck.id)}
                    className={`inline-flex min-h-[44px] items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border px-3 py-2 text-xs font-extrabold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#22D3EE] ${
                      canReview
                        ? 'cursor-pointer border-[#22D3EE] bg-[#22D3EE] text-[#08080A] hover:bg-[#38E1FA]'
                        : 'cursor-not-allowed border-white/[0.08] bg-[#1A1A20] text-[#5A5A66]'
                    }`}
                  >
                    <span>{dueCount === 0 && deckWaitingLearn > 0 ? 'Timer' : 'Review'}</span>
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    disabled={deckCards.length === 0}
                    onClick={() => onStartPracticeDeck(deck.id)}
                    className="inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-white/[0.18] bg-[#1D1D24] px-3 py-2 text-xs font-bold text-[#F8F8FA] transition-colors hover:border-white/[0.35] hover:bg-[#2A2A34] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F8F8FA] disabled:cursor-not-allowed disabled:opacity-35"
                  >
                    <Play className="h-3 w-3 text-[#22D3EE]" aria-hidden="true" />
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
