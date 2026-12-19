import { isLearnableScriptChar } from '../lyrics/lrcParser';
import { createInitialSrsData } from '../srs/fsrsEngine';
import type { Deck, DeckMode, Flashcard, LanguageAdapter, Song } from '../types';

export interface CandidateCardItem {
  key: string;
  targetText: string;
  pinyin: string;
  definitions: string[];
  lineText: string;
  lineTranslation?: string;
  lineIndex: number;
  startTime: number;
  endTime: number;
  alreadyLearned: boolean;
  selected: boolean;
}

export function buildDeckCandidates(
  song: Song,
  mode: DeckMode,
  adapter: LanguageAdapter & { getTokenPinyin?: (word: string) => string },
  existingCards: Flashcard[]
): CandidateCardItem[] {
  const learnedTargets = new Set(existingCards.map((c) => c.targetText.trim()));
  const seenInSong = new Set<string>();
  const items: CandidateCardItem[] = [];
  const offset = song.syncOffset ?? 0;

  for (const line of song.lines) {
    const hasScript = Array.from(line.rawText).some(isLearnableScriptChar);
    if (!hasScript) continue;

    if (mode === 'sentence') {
      const target = line.rawText.trim();
      if (!target || seenInSong.has(target)) continue;
      seenInSong.add(target);

      const linePinyin = line.tokens
        .map((t) => {
          if (!t.isCjk) return '';
          return adapter.getTokenPinyin?.(t.text) ?? adapter.lookupWord(t.text)?.pinyin ?? '';
        })
        .filter(Boolean)
        .join(' ');

      const wordGloss = line.tokens
        .filter((t) => t.isCjk)
        .map((t) => {
          const detail = adapter.lookupWord(t.text);
          const def = detail?.definitions[0];
          return def ? `${t.text}: ${def}` : t.text;
        })
        .slice(0, 6);

      const alreadyLearned = learnedTargets.has(target);
      items.push({
        key: `sent_${line.index}_${target}`,
        targetText: target,
        pinyin: linePinyin,
        definitions: wordGloss,
        lineText: line.rawText,
        lineTranslation: line.translation,
        lineIndex: line.index,
        startTime: Math.max(0, line.startTime + offset),
        endTime: Math.max(0.5, line.endTime + offset),
        alreadyLearned,
        selected: !alreadyLearned,
      });
      continue;
    }

    // Mode: vocab (unique CJK words in the song)
    for (const token of line.tokens) {
      if (!token.isCjk) continue;
      const target = token.text.trim();
      if (!target || seenInSong.has(target)) continue;
      seenInSong.add(target);

      const detail = adapter.lookupWord(target);
      const alreadyLearned = learnedTargets.has(target);

      items.push({
        key: `vocab_${target}`,
        targetText: target,
        pinyin: detail?.pinyin ?? '',
        definitions: detail?.definitions ?? [],
        lineText: line.rawText,
        lineTranslation: line.translation,
        lineIndex: line.index,
        startTime: Math.max(0, line.startTime + offset),
        endTime: Math.max(0.5, line.endTime + offset),
        alreadyLearned,
        selected: !alreadyLearned,
      });
    }
  }

  return items;
}

export function createDeckAndCardsFromCandidates(params: {
  song: Song;
  mode: DeckMode;
  deckTitle?: string;
  selectedCandidates: CandidateCardItem[];
}): { deck: Deck; cards: Flashcard[] } {
  const now = Date.now();
  const deckId = `deck_${now}_${Math.random().toString(36).slice(2, 7)}`;
  const modeLabel = params.mode === 'vocab' ? 'Kosakata' : 'Kalimat';

  const deck: Deck = {
    id: deckId,
    songId: params.song.id,
    title: params.deckTitle?.trim() || `${params.song.title} (${modeLabel})`,
    songTitle: params.song.title,
    artist: params.song.artist,
    mode: params.mode,
    language: params.song.language,
    createdAt: now,
  };

  const cards: Flashcard[] = params.selectedCandidates.map((item, idx) => ({
    id: `card_${now}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
    deckId,
    songId: params.song.id,
    language: params.song.language,
    mode: params.mode,
    targetText: item.targetText,
    pinyin: item.pinyin,
    definitions: item.definitions,
    lineText: item.lineText,
    lineTranslation: item.lineTranslation,
    lineIndex: item.lineIndex,
    videoId: params.song.videoId,
    startTime: item.startTime,
    endTime: item.endTime,
    dueAt: now,
    createdAt: now,
    srsData: createInitialSrsData(new Date(now)),
  }));

  return { deck, cards };
}

export function createSingleFlashcard(params: {
  deckId: string;
  song: Song;
  targetText: string;
  pinyin: string;
  definitions: string[];
  lineText: string;
  lineTranslation?: string;
  lineIndex: number;
  startTime: number;
  endTime: number;
}): Flashcard {
  const now = Date.now();
  return {
    id: `card_${now}_${Math.random().toString(36).slice(2, 7)}`,
    deckId: params.deckId,
    songId: params.song.id,
    language: params.song.language,
    mode: 'vocab',
    targetText: params.targetText,
    pinyin: params.pinyin,
    definitions: params.definitions,
    lineText: params.lineText,
    lineTranslation: params.lineTranslation,
    lineIndex: params.lineIndex,
    videoId: params.song.videoId,
    startTime: params.startTime,
    endTime: params.endTime,
    dueAt: now,
    createdAt: now,
    srsData: createInitialSrsData(new Date(now)),
  };
}
