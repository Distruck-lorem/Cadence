export type SyncLevel = 'enhanced' | 'line' | 'unsynced';

export interface LyricToken {
  text: string;
  isCjk: boolean;
  startTime?: number;
  endTime?: number;
}

export interface LyricLine {
  index: number;
  startTime: number;
  endTime: number;
  hasExplicitEnd?: boolean;
  rawText: string;
  tokens: LyricToken[];
  translation?: string;
  translationIsFallback?: boolean;
}

export interface UserAccount {
  id: string;
  name: string;
  email?: string;
  isCloud?: boolean;
  cloudUserId?: string;
  avatar: string;
  accentColor: string;
  createdAt: number;
  updatedAt: number;
}

export interface DailyStreakLog {
  id: string;
  accountId: string;
  dateKey: string; // Local YYYY-MM-DD
  words: string[]; // Unique target words rated 'easy' on this day
  completedAt?: number;
  updatedAt: number;
}

export interface Song {
  id: string;
  accountId?: string;
  videoId: string;
  sourceUrl?: string;
  title: string;
  artist: string;
  thumbnailUrl?: string;
  language: 'zh' | 'ja';
  syncLevel: SyncLevel;
  syncOffset?: number;
  sourceDuration?: number;
  customLyrics?: boolean;
  rawLyrics: string;
  lines: LyricLine[];
  isFavorite?: boolean;
  createdAt: number;
  lastOpenedAt: number;
  updatedAt?: number;
}

export interface CharComponent {
  char: string;
  meaning?: string;
}

export interface CharBreakdown {
  char: string;
  radical: string;
  radicalMeaning?: string;
  decomposition: string;
  components: CharComponent[];
  meaning?: string;
  pinyin?: string;
  etymologyHint?: string;
}

export interface WordDetail {
  word: string;
  traditional?: string;
  pinyin: string;
  definitions: string[];
  characters: CharBreakdown[];
  isFallback?: boolean;
}

export interface LanguageAdapter {
  code: string;
  init(onProgress?: (progress: number, label: string) => void): Promise<void>;
  isReady(): boolean;
  tokenize(text: string): LyricToken[];
  lookupWord(word: string): WordDetail | null;
  decomposeChar(char: string): CharBreakdown | null;
}

export type DeckMode = 'vocab' | 'sentence';
export type Rating = 'again' | 'hard' | 'good' | 'easy';

export interface Deck {
  id: string;
  accountId?: string;
  songId: string;
  title: string;
  songTitle: string;
  artist: string;
  mode: DeckMode;
  language?: 'zh' | 'ja';
  isFavorite?: boolean;
  lastReviewedAt?: number;
  createdAt: number;
  updatedAt?: number;
}

export interface Playlist {
  id: string;
  accountId?: string;
  name: string;
  sourcePlaylistId?: string;
  songIds: string[];
  createdAt: number;
  updatedAt: number;
}

export interface Flashcard {
  id: string;
  accountId?: string;
  deckId: string;
  songId: string;
  language?: 'zh' | 'ja';
  mode: DeckMode;
  targetText: string;
  pinyin: string;
  definitions: string[];
  lineText: string;
  lineTranslation?: string;
  lineIndex: number;
  videoId: string;
  startTime: number;
  endTime: number;
  dueAt: number;
  createdAt: number;
  updatedAt?: number;
  srsData: Record<string, unknown>;
}

export interface AppSettings {
  id: string;
  accountId?: string;
  showPinyin: boolean;
  showTranslation: boolean;
  enableSweep: boolean;
  autoPauseOnClick: boolean;
  playbackRate: number;
  volume: number;
  updatedAt?: number;
}

export interface BackupPayload {
  version: 1;
  exportedAt: number;
  songs: Song[];
  decks: Deck[];
  cards: Flashcard[];
  playlists?: Playlist[];
  streakLogs?: DailyStreakLog[];
  settings: AppSettings;
}
