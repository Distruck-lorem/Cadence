import Dexie, { type Table } from 'dexie';
import { recordCloudTombstone } from '../cloud/syncMeta';
import { STREAK_DAILY_TARGET, toLocalDateKey } from '../srs/streakEngine';
import type {
  AppSettings,
  BackupPayload,
  DailyStreakLog,
  Deck,
  Flashcard,
  Playlist,
  Song,
  UserAccount,
} from '../types';
import { findDuplicateSongGroups, mergeWinnerWithLosers } from './songDedupe';

export interface DictCacheEntry {
  key: 'cedict' | 'hanziDecomp' | 'jmdict' | 'kanjidic';
  data: unknown;
  updatedAt: number;
}

export const DEFAULT_ACCOUNT_ID = 'account_default';
const ACTIVE_ACCOUNT_STORAGE_KEY = 'cadence_active_account_id';

export const DEFAULT_SETTINGS: AppSettings = {
  id: 'default',
  accountId: DEFAULT_ACCOUNT_ID,
  showPinyin: true,
  showTranslation: true,
  enableSweep: true,
  autoPauseOnClick: true,
  playbackRate: 1,
  volume: 100,
};

let memoryActiveAccountId = DEFAULT_ACCOUNT_ID;

export function getActiveAccountId(): string {
  if (typeof window !== 'undefined') {
    try {
      const saved = window.localStorage.getItem(ACTIVE_ACCOUNT_STORAGE_KEY);
      if (saved && saved.trim()) {
        memoryActiveAccountId = saved.trim();
        return memoryActiveAccountId;
      }
    } catch {
      // ignore storage errors
    }
  }
  return memoryActiveAccountId;
}

export function setActiveAccountId(accountId: string): void {
  const nextId = accountId.trim() || DEFAULT_ACCOUNT_ID;
  memoryActiveAccountId = nextId;
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(ACTIVE_ACCOUNT_STORAGE_KEY, nextId);
    } catch {
      // ignore storage errors
    }
  }
}

function getSettingsKey(accountId: string): string {
  return accountId === DEFAULT_ACCOUNT_ID ? 'default' : `settings_${accountId}`;
}

function belongsToAccount(itemAccountId: string | undefined, accountId: string): boolean {
  return (itemAccountId ?? DEFAULT_ACCOUNT_ID) === accountId;
}

class LirikHanziDB extends Dexie {
  songs!: Table<Song, string>;
  decks!: Table<Deck, string>;
  cards!: Table<Flashcard, string>;
  playlists!: Table<Playlist, string>;
  accounts!: Table<UserAccount, string>;
  streakLogs!: Table<DailyStreakLog, string>;
  dictCache!: Table<DictCacheEntry, string>;
  settings!: Table<AppSettings, string>;

  constructor() {
    super('lirik_hanzi_db');
    this.version(1).stores({
      songs: 'id, videoId, lastOpenedAt, createdAt',
      decks: 'id, songId, createdAt',
      cards: 'id, deckId, songId, targetText, dueAt',
      dictCache: 'key, updatedAt',
      settings: 'id',
    });
    this.version(2).stores({
      songs: 'id, videoId, lastOpenedAt, createdAt',
      decks: 'id, songId, createdAt',
      cards: 'id, deckId, songId, targetText, dueAt',
      playlists: 'id, updatedAt, createdAt',
      dictCache: 'key, updatedAt',
      settings: 'id',
    });
    this.version(3)
      .stores({
        songs: 'id, accountId, videoId, lastOpenedAt, createdAt',
        decks: 'id, accountId, songId, createdAt',
        cards: 'id, accountId, deckId, songId, targetText, dueAt',
        playlists: 'id, accountId, updatedAt, createdAt',
        accounts: 'id, updatedAt, createdAt',
        streakLogs: 'id, accountId, dateKey',
        dictCache: 'key, updatedAt',
        settings: 'id',
      })
      .upgrade(async (tx) => {
        const now = Date.now();
        const accountsTable = tx.table('accounts');
        const defaultAcc = await accountsTable.get(DEFAULT_ACCOUNT_ID);
        if (!defaultAcc) {
          await accountsTable.put({
            id: DEFAULT_ACCOUNT_ID,
            name: 'Akun Utama',
            avatar: '🎧',
            accentColor: '#22D3EE',
            createdAt: now,
            updatedAt: now,
          });
        }
        await tx
          .table('songs')
          .toCollection()
          .modify((s: Song) => {
            if (!s.accountId) s.accountId = DEFAULT_ACCOUNT_ID;
          });
        await tx
          .table('decks')
          .toCollection()
          .modify((d: Deck) => {
            if (!d.accountId) d.accountId = DEFAULT_ACCOUNT_ID;
          });
        await tx
          .table('cards')
          .toCollection()
          .modify((c: Flashcard) => {
            if (!c.accountId) c.accountId = DEFAULT_ACCOUNT_ID;
          });
        await tx
          .table('playlists')
          .toCollection()
          .modify((p: Playlist) => {
            if (!p.accountId) p.accountId = DEFAULT_ACCOUNT_ID;
          });
      });
  }
}

export const db = new LirikHanziDB();

// --- Accounts CRUD ---
export async function listAccounts(): Promise<UserAccount[]> {
  const all = await db.accounts.orderBy('createdAt').toArray();
  return all;
}

export async function ensureActiveAccount(): Promise<UserAccount> {
  const all = await listAccounts();
  if (all.length === 0) {
    const now = Date.now();
    const initial: UserAccount = {
      id: DEFAULT_ACCOUNT_ID,
      name: 'Akun Utama',
      avatar: '🎧',
      accentColor: '#22D3EE',
      createdAt: now,
      updatedAt: now,
    };
    await db.accounts.put(initial);
    setActiveAccountId(initial.id);
    return initial;
  }

  const currentId = getActiveAccountId();
  const match = all.find((a) => a.id === currentId);
  if (match) return match;

  setActiveAccountId(all[0].id);
  return all[0];
}

export async function createAccount(
  name: string,
  avatar = '🎵',
  accentColor = '#22D3EE'
): Promise<UserAccount> {
  const now = Date.now();
  const account: UserAccount = {
    id: `acc_${now}_${Math.random().toString(36).slice(2, 7)}`,
    name: name.trim() || 'Akun Baru',
    avatar,
    accentColor,
    createdAt: now,
    updatedAt: now,
  };
  await db.accounts.put(account);
  return account;
}

export async function updateAccountProfile(
  accountId: string,
  partial: Partial<Pick<UserAccount, 'name' | 'avatar' | 'accentColor'>>
): Promise<UserAccount | null> {
  const existing = await db.accounts.get(accountId);
  if (!existing) return null;
  const next: UserAccount = {
    ...existing,
    ...partial,
    name: partial.name !== undefined ? partial.name.trim() || existing.name : existing.name,
    updatedAt: Date.now(),
  };
  await db.accounts.put(next);
  return next;
}

export async function deleteAccountAndData(accountId: string): Promise<void> {
  const all = await listAccounts();
  if (all.length <= 1) {
    throw new Error('Minimal harus ada 1 akun aktif.');
  }

  await db.transaction(
    'rw',
    [db.accounts, db.songs, db.decks, db.cards, db.playlists, db.streakLogs, db.settings],
    async () => {
      await db.accounts.delete(accountId);
      const songsToDelete = (await db.songs.toArray())
        .filter((s) => belongsToAccount(s.accountId, accountId))
        .map((s) => s.id);
      const decksToDelete = (await db.decks.toArray())
        .filter((d) => belongsToAccount(d.accountId, accountId))
        .map((d) => d.id);
      const cardsToDelete = (await db.cards.toArray())
        .filter((c) => belongsToAccount(c.accountId, accountId))
        .map((c) => c.id);
      const playlistsToDelete = (await db.playlists.toArray())
        .filter((p) => belongsToAccount(p.accountId, accountId))
        .map((p) => p.id);
      const streaksToDelete = (await db.streakLogs.where('accountId').equals(accountId).toArray()).map(
        (l) => l.id
      );

      if (songsToDelete.length > 0) await db.songs.bulkDelete(songsToDelete);
      if (decksToDelete.length > 0) await db.decks.bulkDelete(decksToDelete);
      if (cardsToDelete.length > 0) await db.cards.bulkDelete(cardsToDelete);
      if (playlistsToDelete.length > 0) await db.playlists.bulkDelete(playlistsToDelete);
      if (streaksToDelete.length > 0) await db.streakLogs.bulkDelete(streaksToDelete);
      await db.settings.delete(getSettingsKey(accountId));
    }
  );

  if (getActiveAccountId() === accountId) {
    const remaining = await listAccounts();
    if (remaining[0]) setActiveAccountId(remaining[0].id);
  }
}

// --- Settings ---
export async function getSettings(accountId = getActiveAccountId()): Promise<AppSettings> {
  const key = getSettingsKey(accountId);
  const existing = await db.settings.get(key);
  if (existing) return { ...DEFAULT_SETTINGS, ...existing, id: key, accountId };
  const initial: AppSettings = { ...DEFAULT_SETTINGS, id: key, accountId };
  await db.settings.put(initial);
  return initial;
}

export async function updateSettings(
  partial: Partial<Omit<AppSettings, 'id' | 'accountId'>>,
  accountId = getActiveAccountId()
): Promise<AppSettings> {
  const key = getSettingsKey(accountId);
  const current = await getSettings(accountId);
  const next: AppSettings = {
    ...current,
    ...partial,
    id: key,
    accountId,
    updatedAt: Date.now(),
  };
  await db.settings.put(next);
  return next;
}

// --- Songs ---
export async function saveSong(song: Song): Promise<void> {
  const accountId = song.accountId ?? getActiveAccountId();
  await db.songs.put({ ...song, accountId, updatedAt: Date.now() });
}

export async function toggleSongFavorite(songId: string): Promise<Song | null> {
  const song = await db.songs.get(songId);
  if (!song) return null;
  const next: Song = {
    ...song,
    accountId: song.accountId ?? getActiveAccountId(),
    isFavorite: !song.isFavorite,
    updatedAt: Date.now(),
  };
  await db.songs.put(next);
  return next;
}

export async function getSongById(id: string): Promise<Song | undefined> {
  return db.songs.get(id);
}

export async function getSongByVideoId(
  videoId: string,
  accountId = getActiveAccountId()
): Promise<Song | undefined> {
  return db.songs
    .where('videoId')
    .equals(videoId)
    .filter((s) => belongsToAccount(s.accountId, accountId))
    .first();
}

export async function listRecentSongs(
  limit = 20,
  accountId = getActiveAccountId()
): Promise<Song[]> {
  const ordered = await db.songs.orderBy('lastOpenedAt').reverse().toArray();
  return ordered.filter((s) => belongsToAccount(s.accountId, accountId)).slice(0, limit);
}

export async function deleteSongAndRelated(songId: string): Promise<void> {
  const now = Date.now();
  const targetSong = await db.songs.get(songId);
  const ownerId = targetSong?.accountId ?? getActiveAccountId();
  const relatedDecks = await db.decks.where('songId').equals(songId).toArray();
  const relatedCards = await db.cards.where('songId').equals(songId).toArray();

  await db.transaction('rw', db.songs, db.decks, db.cards, db.playlists, async () => {
    await db.songs.delete(songId);
    await db.decks.where('songId').equals(songId).delete();
    await db.cards.where('songId').equals(songId).delete();
    const allPlaylists = await db.playlists.toArray();
    for (const pl of allPlaylists) {
      if (pl.songIds.includes(songId)) {
        await db.playlists.put({
          ...pl,
          songIds: pl.songIds.filter((id) => id !== songId),
          updatedAt: now,
        });
      }
    }
  });

  recordCloudTombstone('songs', songId, ownerId, now);
  for (const d of relatedDecks) recordCloudTombstone('decks', d.id, d.accountId ?? ownerId, now);
  for (const c of relatedCards) recordCloudTombstone('cards', c.id, c.accountId ?? ownerId, now);
}

export interface DeduplicateSongsResult {
  mergedGroups: number;
  removedSongs: number;
  updatedPlaylists: number;
  updatedDecks: number;
  winnerByLoserId: Record<string, string>;
}

/**
 * Safely deduplicates songs for the active account:
 * - Keeps the song in each duplicate group with the best lyrics detection quality
 * - Preserves Favorites & latest opened timestamps
 * - Re-points Playlists, Decks, and Flashcards to the winner ID before removing losers
 * - Records cloud tombstones so Neon Cloud Sync stays clean across devices
 */
export async function deduplicateSongs(
  accountId = getActiveAccountId()
): Promise<DeduplicateSongsResult> {
  const allSongs = (await db.songs.toArray()).filter((s) =>
    belongsToAccount(s.accountId, accountId)
  );
  const groups = findDuplicateSongGroups(allSongs);
  if (groups.length === 0) {
    return {
      mergedGroups: 0,
      removedSongs: 0,
      updatedPlaylists: 0,
      updatedDecks: 0,
      winnerByLoserId: {},
    };
  }

  const now = Date.now();
  const winnerByLoserId: Record<string, string> = {};
  const losersToDelete: Song[] = [];
  const winnersToSave: Song[] = [];

  for (const group of groups) {
    const mergedWinner = mergeWinnerWithLosers(group.winner, group.losers, now);
    winnersToSave.push({
      ...mergedWinner,
      accountId: mergedWinner.accountId ?? accountId,
    });
    for (const loser of group.losers) {
      winnerByLoserId[loser.id] = mergedWinner.id;
      losersToDelete.push(loser);
    }
  }

  let updatedPlaylists = 0;
  let updatedDecks = 0;

  await db.transaction('rw', [db.songs, db.playlists, db.decks, db.cards], async () => {
    for (const w of winnersToSave) {
      await db.songs.put(w);
    }

    const accountPlaylists = (await db.playlists.toArray()).filter((p) =>
      belongsToAccount(p.accountId, accountId)
    );
    for (const pl of accountPlaylists) {
      let changed = false;
      const nextIds: string[] = [];
      const seen = new Set<string>();
      for (const sid of pl.songIds) {
        const mapped = winnerByLoserId[sid] ?? sid;
        if (mapped !== sid) changed = true;
        if (!seen.has(mapped)) {
          seen.add(mapped);
          nextIds.push(mapped);
        } else {
          changed = true;
        }
      }
      if (changed) {
        updatedPlaylists += 1;
        await db.playlists.put({
          ...pl,
          songIds: nextIds,
          updatedAt: now,
        });
      }
    }

    const accountDecks = (await db.decks.toArray()).filter((d) =>
      belongsToAccount(d.accountId, accountId)
    );
    for (const deck of accountDecks) {
      const mapped = winnerByLoserId[deck.songId];
      if (mapped && mapped !== deck.songId) {
        updatedDecks += 1;
        await db.decks.put({
          ...deck,
          songId: mapped,
          updatedAt: now,
        });
      }
    }

    const accountCards = (await db.cards.toArray()).filter((c) =>
      belongsToAccount(c.accountId, accountId)
    );
    for (const card of accountCards) {
      const mapped = winnerByLoserId[card.songId];
      if (mapped && mapped !== card.songId) {
        await db.cards.put({
          ...card,
          songId: mapped,
          updatedAt: now,
        });
      }
    }

    if (losersToDelete.length > 0) {
      await db.songs.bulkDelete(losersToDelete.map((l) => l.id));
    }
  });

  for (const loser of losersToDelete) {
    recordCloudTombstone('songs', loser.id, loser.accountId ?? accountId, now);
  }

  return {
    mergedGroups: groups.length,
    removedSongs: losersToDelete.length,
    updatedPlaylists,
    updatedDecks,
    winnerByLoserId,
  };
}

// --- Playlists ---
export async function listPlaylists(accountId = getActiveAccountId()): Promise<Playlist[]> {
  const ordered = await db.playlists.orderBy('updatedAt').reverse().toArray();
  return ordered.filter((p) => belongsToAccount(p.accountId, accountId));
}

export async function createPlaylist(
  name: string,
  initialSongIds: string[] = [],
  sourcePlaylistId?: string,
  accountId = getActiveAccountId()
): Promise<Playlist> {
  const now = Date.now();
  const playlist: Playlist = {
    id: `pl_${now}_${Math.random().toString(36).slice(2, 7)}`,
    accountId,
    name: name.trim() || 'Playlist Baru',
    ...(sourcePlaylistId ? { sourcePlaylistId } : {}),
    songIds: Array.from(new Set(initialSongIds)),
    createdAt: now,
    updatedAt: now,
  };
  await db.playlists.put(playlist);
  return playlist;
}

export async function savePlaylist(playlist: Playlist): Promise<void> {
  await db.playlists.put({
    ...playlist,
    accountId: playlist.accountId ?? getActiveAccountId(),
    updatedAt: Date.now(),
  });
}

export async function deletePlaylist(playlistId: string): Promise<void> {
  const existing = await db.playlists.get(playlistId);
  await db.playlists.delete(playlistId);
  recordCloudTombstone('playlists', playlistId, existing?.accountId ?? getActiveAccountId());
}

export async function toggleSongInPlaylist(
  playlistId: string,
  songId: string
): Promise<Playlist | null> {
  const pl = await db.playlists.get(playlistId);
  if (!pl) return null;
  const exists = pl.songIds.includes(songId);
  const next: Playlist = {
    ...pl,
    songIds: exists ? pl.songIds.filter((id) => id !== songId) : [...pl.songIds, songId],
    updatedAt: Date.now(),
  };
  await db.playlists.put(next);
  return next;
}

// --- Decks & Flashcards ---
export async function listDecks(accountId = getActiveAccountId()): Promise<Deck[]> {
  const ordered = await db.decks.orderBy('createdAt').reverse().toArray();
  return ordered.filter((d) => belongsToAccount(d.accountId, accountId));
}

export async function saveDeck(deck: Deck): Promise<void> {
  await db.decks.put({
    ...deck,
    accountId: deck.accountId ?? getActiveAccountId(),
    updatedAt: Date.now(),
  });
}

export async function toggleDeckFavorite(deckId: string): Promise<Deck | null> {
  const deck = await db.decks.get(deckId);
  if (!deck) return null;
  const next: Deck = {
    ...deck,
    accountId: deck.accountId ?? getActiveAccountId(),
    isFavorite: !deck.isFavorite,
    updatedAt: Date.now(),
  };
  await db.decks.put(next);
  return next;
}

export async function touchDeckReviewed(deckId: string): Promise<Deck | null> {
  const deck = await db.decks.get(deckId);
  if (!deck) return null;
  const now = Date.now();
  const next: Deck = {
    ...deck,
    accountId: deck.accountId ?? getActiveAccountId(),
    lastReviewedAt: now,
    updatedAt: now,
  };
  await db.decks.put(next);
  return next;
}

export async function saveDeckWithCards(deck: Deck, cards: Flashcard[]): Promise<void> {
  const now = Date.now();
  const accountId = deck.accountId ?? getActiveAccountId();
  const scopedDeck: Deck = { ...deck, accountId, updatedAt: now };
  const scopedCards: Flashcard[] = cards.map((c) => ({
    ...c,
    accountId: c.accountId ?? accountId,
    updatedAt: now,
  }));
  await db.transaction('rw', db.decks, db.cards, async () => {
    await db.decks.put(scopedDeck);
    if (scopedCards.length > 0) await db.cards.bulkPut(scopedCards);
  });
}

export async function deleteDeckAndCards(deckId: string): Promise<void> {
  const now = Date.now();
  const existingDeck = await db.decks.get(deckId);
  const ownerId = existingDeck?.accountId ?? getActiveAccountId();
  const relatedCards = await db.cards.where('deckId').equals(deckId).toArray();

  await db.transaction('rw', db.decks, db.cards, async () => {
    await db.decks.delete(deckId);
    await db.cards.where('deckId').equals(deckId).delete();
  });

  recordCloudTombstone('decks', deckId, ownerId, now);
  for (const c of relatedCards) recordCloudTombstone('cards', c.id, c.accountId ?? ownerId, now);
}

export async function replaceDecksWithMerged(params: {
  sourceDeckIds: string[];
  mergedDeck: Deck;
  mergedCards: Flashcard[];
}): Promise<void> {
  const now = Date.now();
  const accountId = params.mergedDeck.accountId ?? getActiveAccountId();
  const scopedDeck: Deck = { ...params.mergedDeck, accountId, updatedAt: now };
  const scopedCards: Flashcard[] = params.mergedCards.map((c) => ({
    ...c,
    accountId: c.accountId ?? accountId,
    updatedAt: now,
  }));

  const deletedCardIds: string[] = [];
  for (const oldId of params.sourceDeckIds) {
    const oldCards = await db.cards.where('deckId').equals(oldId).toArray();
    for (const c of oldCards) deletedCardIds.push(c.id);
  }

  await db.transaction('rw', db.decks, db.cards, async () => {
    for (const oldId of params.sourceDeckIds) {
      await db.decks.delete(oldId);
      await db.cards.where('deckId').equals(oldId).delete();
    }
    await db.decks.put(scopedDeck);
    if (scopedCards.length > 0) {
      await db.cards.bulkPut(scopedCards);
    }
  });

  for (const oldId of params.sourceDeckIds) recordCloudTombstone('decks', oldId, accountId, now);
  for (const cid of deletedCardIds) recordCloudTombstone('cards', cid, accountId, now);
}

export async function listCardsByDeck(deckId: string): Promise<Flashcard[]> {
  return db.cards.where('deckId').equals(deckId).toArray();
}

export async function listAllCards(accountId = getActiveAccountId()): Promise<Flashcard[]> {
  const all = await db.cards.toArray();
  return all.filter((c) => belongsToAccount(c.accountId, accountId));
}

export async function saveFlashcard(card: Flashcard): Promise<void> {
  await db.cards.put({
    ...card,
    accountId: card.accountId ?? getActiveAccountId(),
    updatedAt: Date.now(),
  });
}

// --- Streak Calendar Logs ---
export async function listStreakLogs(accountId = getActiveAccountId()): Promise<DailyStreakLog[]> {
  return db.streakLogs.where('accountId').equals(accountId).toArray();
}

export async function recordEasyWordCompletion(
  targetText: string,
  now = new Date(),
  accountId = getActiveAccountId()
): Promise<DailyStreakLog> {
  const word = targetText.trim();
  const dateKey = toLocalDateKey(now);
  const id = `${accountId}_${dateKey}`;
  const existing = await db.streakLogs.get(id);
  const prevWords = existing?.words ?? [];
  const nextWords = word && !prevWords.includes(word) ? [...prevWords, word] : prevWords;
  const nowMs = now.getTime();
  const completedAt =
    existing?.completedAt ?? (nextWords.length >= STREAK_DAILY_TARGET ? nowMs : undefined);

  const entry: DailyStreakLog = {
    id,
    accountId,
    dateKey,
    words: nextWords,
    ...(completedAt ? { completedAt } : {}),
    updatedAt: nowMs,
  };
  await db.streakLogs.put(entry);
  return entry;
}

// --- Dictionary Cache (Shared Across Accounts) ---
export async function getCachedDataset<T>(key: DictCacheEntry['key']): Promise<T | null> {
  const row = await db.dictCache.get(key);
  return row ? (row.data as T) : null;
}

export async function setCachedDataset(key: DictCacheEntry['key'], data: unknown): Promise<void> {
  await db.dictCache.put({
    key,
    data,
    updatedAt: Date.now(),
  });
}

// --- M9: Backup JSON Export / Import (Per Active Account) ---
export async function exportBackup(accountId = getActiveAccountId()): Promise<BackupPayload> {
  const [allSongs, allDecks, allCards, allPlaylists, streakLogs, settings] = await Promise.all([
    db.songs.toArray(),
    db.decks.toArray(),
    db.cards.toArray(),
    db.playlists.toArray(),
    listStreakLogs(accountId),
    getSettings(accountId),
  ]);
  return {
    version: 1,
    exportedAt: Date.now(),
    songs: allSongs.filter((s) => belongsToAccount(s.accountId, accountId)),
    decks: allDecks.filter((d) => belongsToAccount(d.accountId, accountId)),
    cards: allCards.filter((c) => belongsToAccount(c.accountId, accountId)),
    playlists: allPlaylists.filter((p) => belongsToAccount(p.accountId, accountId)),
    streakLogs,
    settings,
  };
}

export async function importBackup(
  payload: BackupPayload,
  accountId = getActiveAccountId()
): Promise<{
  songsCount: number;
  decksCount: number;
  cardsCount: number;
}> {
  if (
    !payload ||
    payload.version !== 1 ||
    !Array.isArray(payload.songs) ||
    !Array.isArray(payload.decks) ||
    !Array.isArray(payload.cards)
  ) {
    throw new Error('Format file backup JSON tidak valid.');
  }

  const scopedSongs = payload.songs.map((s) => ({ ...s, accountId }));
  const scopedDecks = payload.decks.map((d) => ({ ...d, accountId }));
  const scopedCards = payload.cards.map((c) => ({ ...c, accountId }));
  const scopedPlaylists = Array.isArray(payload.playlists)
    ? payload.playlists.map((p) => ({ ...p, accountId }))
    : [];
  const scopedStreaks = Array.isArray(payload.streakLogs)
    ? payload.streakLogs.map((l) => ({
        ...l,
        accountId,
        id: `${accountId}_${l.dateKey}`,
      }))
    : [];

  await db.transaction(
    'rw',
    [db.songs, db.decks, db.cards, db.playlists, db.streakLogs, db.settings],
    async () => {
      if (scopedSongs.length > 0) await db.songs.bulkPut(scopedSongs);
      if (scopedDecks.length > 0) await db.decks.bulkPut(scopedDecks);
      if (scopedCards.length > 0) await db.cards.bulkPut(scopedCards);
      if (scopedPlaylists.length > 0) await db.playlists.bulkPut(scopedPlaylists);
      if (scopedStreaks.length > 0) await db.streakLogs.bulkPut(scopedStreaks);
      if (payload.settings) {
        const key = getSettingsKey(accountId);
        await db.settings.put({ ...DEFAULT_SETTINGS, ...payload.settings, id: key, accountId });
      }
    }
  );

  return {
    songsCount: payload.songs.length,
    decksCount: payload.decks.length,
    cardsCount: payload.cards.length,
  };
}
