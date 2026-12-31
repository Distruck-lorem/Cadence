import { detectLyricLanguage } from '../lyrics/lrcParser';
import type { Deck, Flashcard, Song } from '../types';

export type DeckLanguageGroup = 'zh' | 'ja' | 'mixed';
export type DeckCategoryId = 'recent' | 'favorite' | 'zh' | 'ja' | 'mixed';

export interface DeckLanguageMeta {
  code: string;
  label: string;
  nativeLabel: string;
}

export const DECK_LANGUAGE_META: Record<DeckLanguageGroup, DeckLanguageMeta> = {
  zh: { code: 'ZH', label: 'Mandarin', nativeLabel: '中文' },
  ja: { code: 'JA', label: 'Jepang', nativeLabel: '日本語' },
  mixed: { code: 'MIX', label: 'Campuran', nativeLabel: '中+日' },
};

/**
 * Resolves a deck's language cleanly across single-song decks, legacy decks without
 * `deck.language`, and multi-language merged decks.
 */
export function resolveDeckLanguage(
  deck: Deck,
  songsById: Map<string, Song>,
  deckCards: Flashcard[]
): DeckLanguageGroup {
  const cardLangs = new Set<'zh' | 'ja'>();
  for (const card of deckCards) {
    if (card.language === 'zh' || card.language === 'ja') {
      cardLangs.add(card.language);
    } else {
      const cardSong = songsById.get(card.songId);
      if (cardSong?.language === 'zh' || cardSong?.language === 'ja') {
        cardLangs.add(cardSong.language);
      }
    }
    if (cardLangs.size > 1) return 'mixed';
  }

  if (cardLangs.size === 1) {
    return Array.from(cardLangs)[0];
  }

  if (deck.language === 'zh' || deck.language === 'ja') {
    return deck.language;
  }

  const linkedSong = songsById.get(deck.songId);
  if (linkedSong?.language === 'zh' || linkedSong?.language === 'ja') {
    return linkedSong.language;
  }

  const sampleText = deckCards
    .slice(0, 20)
    .map((c) => `${c.targetText} ${c.lineText}`)
    .join('\n');
  if (sampleText.trim()) {
    return detectLyricLanguage(sampleText, deck.songTitle || deck.title);
  }

  return detectLyricLanguage(deck.songTitle || '', deck.title);
}

/**
 * Computes recency timestamp for sorting decks in the "Recent" category:
 * prioritizes explicit review/practice opens (`lastReviewedAt`) and actual card review updates,
 * falling back to `createdAt` so starring/editing metadata does not hijack recency order.
 */
export function getDeckRecentTimestamp(deck: Deck, deckCards: Flashcard[]): number {
  let latest = deck.lastReviewedAt ?? 0;
  for (const card of deckCards) {
    const reps = Number(card.srsData?.reps ?? 0);
    if (reps > 0 && card.updatedAt && card.updatedAt > latest) {
      latest = card.updatedAt;
    }
  }
  return Math.max(latest, deck.createdAt || 0);
}

export interface CategorizedDeckItem {
  deck: Deck;
  cards: Flashcard[];
  language: DeckLanguageGroup;
  recentAt: number;
}

export function buildCategorizedDecks(
  decks: Deck[],
  cards: Flashcard[],
  songs: Song[]
): CategorizedDeckItem[] {
  const songsById = new Map<string, Song>();
  for (const song of songs) songsById.set(song.id, song);

  const cardsByDeck = new Map<string, Flashcard[]>();
  for (const card of cards) {
    const list = cardsByDeck.get(card.deckId);
    if (list) list.push(card);
    else cardsByDeck.set(card.deckId, [card]);
  }

  return decks.map((deck) => {
    const deckCards = cardsByDeck.get(deck.id) ?? [];
    return {
      deck,
      cards: deckCards,
      language: resolveDeckLanguage(deck, songsById, deckCards),
      recentAt: getDeckRecentTimestamp(deck, deckCards),
    };
  });
}

export function countDecksByCategory(
  items: CategorizedDeckItem[]
): Record<DeckCategoryId, number> {
  const counts: Record<DeckCategoryId, number> = {
    recent: items.length,
    favorite: 0,
    zh: 0,
    ja: 0,
    mixed: 0,
  };

  for (const item of items) {
    if (item.deck.isFavorite) counts.favorite += 1;
    counts[item.language] += 1;
  }

  return counts;
}

export function filterAndSortDecks(
  items: CategorizedDeckItem[],
  category: DeckCategoryId
): CategorizedDeckItem[] {
  const filtered = items.filter((item) => {
    if (category === 'recent') return true;
    if (category === 'favorite') return Boolean(item.deck.isFavorite);
    return item.language === category;
  });

  return [...filtered].sort((a, b) => {
    if (category !== 'recent') {
      // Within Favorite & Language views, still surface recently studied decks first
      const favDiff = Number(Boolean(b.deck.isFavorite)) - Number(Boolean(a.deck.isFavorite));
      if (category !== 'favorite' && favDiff !== 0) return favDiff;
    }
    if (b.recentAt !== a.recentAt) return b.recentAt - a.recentAt;
    return b.deck.createdAt - a.deck.createdAt;
  });
}
