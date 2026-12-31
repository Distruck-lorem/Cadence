import type { Deck, Flashcard } from '../types';

export interface MergeDecksStats {
  totalInputCards: number;
  uniqueCards: number;
  duplicatesRemoved: number;
  countBySong: Record<string, number>;
}

export interface MergeDecksResult {
  mergedDeck: Deck;
  mergedCards: Flashcard[];
  stats: MergeDecksStats;
}

function getReviewScore(card: Flashcard): number {
  const reps = Number(card.srsData?.reps ?? 0);
  const state = Number(card.srsData?.state ?? 0);
  return reps > 0 ? reps + 1 : state > 0 ? 1 : 0;
}

export function mergeDecksBalanced(params: {
  decksToMerge: Deck[];
  cards: Flashcard[];
  mergedTitle?: string;
  rng?: () => number;
}): MergeDecksResult {
  const { decksToMerge, cards, mergedTitle, rng = Math.random } = params;
  if (decksToMerge.length < 2) {
    throw new Error('Pilih minimal 2 deck untuk digabungkan.');
  }

  const now = Date.now();
  const mergedDeckId = `deck_${now}_${Math.random().toString(36).slice(2, 7)}`;

  const deckIds = new Set(decksToMerge.map((d) => d.id));
  const scopedCards = cards.filter((c) => deckIds.has(c.deckId));

  // Group cards by normalized targetText
  const groups = new Map<string, Flashcard[]>();
  for (const card of scopedCards) {
    const key = card.targetText.trim();
    const list = groups.get(key);
    if (list) list.push(card);
    else groups.set(key, [card]);
  }

  const singles: Flashcard[] = [];
  const duplicateGroups: Flashcard[][] = [];
  for (const group of groups.values()) {
    if (group.length === 1) singles.push(group[0]);
    else duplicateGroups.push(group);
  }

  const countBySong: Record<string, number> = {};
  const winners: Flashcard[] = [];

  // 1. Keep all unique cards first so song counts reflect existing representation
  for (const card of singles) {
    winners.push(card);
    countBySong[card.songId] = (countBySong[card.songId] ?? 0) + 1;
  }

  // 2. Resolve duplicate groups:
  //    Rule A: Prefer cards with existing SRS review progress (highest review score)
  //    Rule B: Among tied candidates, pick the song with the lowest count in merged deck
  //    Rule C: Break remaining ties randomly
  for (const group of duplicateGroups) {
    let bestScore = -1;
    for (const c of group) {
      const score = getReviewScore(c);
      if (score > bestScore) bestScore = score;
    }
    const topProgress = group.filter((c) => getReviewScore(c) === bestScore);

    let minSongCount = Infinity;
    for (const c of topProgress) {
      const cnt = countBySong[c.songId] ?? 0;
      if (cnt < minSongCount) minSongCount = cnt;
    }
    const balancedCandidates = topProgress.filter(
      (c) => (countBySong[c.songId] ?? 0) === minSongCount
    );

    const pickIdx = Math.floor(rng() * balancedCandidates.length);
    const chosen = balancedCandidates[Math.min(pickIdx, balancedCandidates.length - 1)];

    winners.push(chosen);
    countBySong[chosen.songId] = (countBySong[chosen.songId] ?? 0) + 1;
  }

  const mergedCards: Flashcard[] = winners.map((card, idx) => ({
    ...card,
    id: `card_${now}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
    deckId: mergedDeckId,
  }));

  const uniqueSongTitles = Array.from(
    new Set(decksToMerge.map((d) => d.songTitle).filter(Boolean))
  );
  const uniqueArtists = Array.from(
    new Set(decksToMerge.map((d) => d.artist).filter(Boolean))
  );
  const defaultTitle =
    uniqueSongTitles.slice(0, 2).join(' + ') +
    (uniqueSongTitles.length > 2 ? ` (+${uniqueSongTitles.length - 2})` : '');

  const allSentence = decksToMerge.every((d) => d.mode === 'sentence');
  const cardLangs = new Set(
    mergedCards
      .map((c) => c.language)
      .filter((l): l is 'zh' | 'ja' => l === 'zh' || l === 'ja')
  );
  const deckLangs = new Set(
    decksToMerge
      .map((d) => d.language)
      .filter((l): l is 'zh' | 'ja' => l === 'zh' || l === 'ja')
  );
  const resolvedLang =
    cardLangs.size === 1
      ? Array.from(cardLangs)[0]
      : cardLangs.size === 0 && deckLangs.size === 1
        ? Array.from(deckLangs)[0]
        : undefined;

  const mergedDeck: Deck = {
    id: mergedDeckId,
    songId: decksToMerge[0].songId,
    title: mergedTitle?.trim() || `${defaultTitle || 'Gabungan'} (Gabungan)`,
    songTitle: uniqueSongTitles.join(' • ') || 'Gabungan Lagu',
    artist:
      uniqueArtists.length === 1
        ? uniqueArtists[0]
        : `${decksToMerge.length} Deck Lagu`,
    mode: allSentence ? 'sentence' : 'vocab',
    ...(resolvedLang ? { language: resolvedLang } : {}),
    createdAt: now,
  };

  return {
    mergedDeck,
    mergedCards,
    stats: {
      totalInputCards: scopedCards.length,
      uniqueCards: mergedCards.length,
      duplicatesRemoved: scopedCards.length - mergedCards.length,
      countBySong,
    },
  };
}
