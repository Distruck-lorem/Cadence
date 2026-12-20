import {
  DEFAULT_SETTINGS,
  db,
  getSettings,
  listAllCards,
  listDecks,
  listPlaylists,
  listRecentSongs,
  listStreakLogs,
} from '../storage/db';
import type {
  AppSettings,
  DailyStreakLog,
  Deck,
  Flashcard,
  Playlist,
  Song,
  UserAccount,
} from '../types';
import { neon, type CloudUser } from './neonClient';
import { mergeEntityCollections, mergeStreakLogs, type SyncableRemoteRow } from './syncMerge';
import { cloudAccountIdForUser, readSyncMeta, writeSyncMeta } from './syncMeta';

export interface CloudSyncResult {
  pulledCount: number;
  pushedCount: number;
  syncedAt: number;
}

const UPSERT_BATCH_SIZE = 40;

async function upsertInBatches(
  table: string,
  rows: Array<Record<string, unknown>>,
  onConflict: string
): Promise<void> {
  if (!neon || rows.length === 0) return;
  for (let i = 0; i < rows.length; i += UPSERT_BATCH_SIZE) {
    const slice = rows.slice(i, i + UPSERT_BATCH_SIZE);
    const { error } = await neon.from(table).upsert(slice, { onConflict });
    if (error) {
      throw new Error(`Sync gagal (${table}): ${error.message}`);
    }
  }
}

export async function ensureLocalCloudAccount(user: CloudUser): Promise<UserAccount> {
  const accountId = cloudAccountIdForUser(user.id);
  const existing = await db.accounts.get(accountId);
  const now = Date.now();
  const account: UserAccount = {
    id: accountId,
    name: existing?.name || user.name || user.email.split('@')[0] || 'Pengguna Cadence',
    email: user.email,
    isCloud: true,
    cloudUserId: user.id,
    avatar: existing?.avatar || '🎧',
    accentColor: existing?.accentColor || '#22D3EE',
    createdAt: existing?.createdAt ?? now,
    updatedAt: existing?.updatedAt ?? now,
  };
  await db.accounts.put(account);
  return account;
}

export async function getAccountDataCounts(accountId: string): Promise<{
  songs: number;
  decks: number;
  cards: number;
  playlists: number;
  streakLogs: number;
}> {
  const [songs, decks, cards, playlists, streakLogs] = await Promise.all([
    listRecentSongs(5000, accountId),
    listDecks(accountId),
    listAllCards(accountId),
    listPlaylists(accountId),
    listStreakLogs(accountId),
  ]);
  return {
    songs: songs.length,
    decks: decks.length,
    cards: cards.length,
    playlists: playlists.length,
    streakLogs: streakLogs.length,
  };
}

/**
 * Copies songs, decks, cards, playlists, streak logs, and settings from a local profile
 * into the authenticated cloud account with fresh timestamps so they sync up to Postgres.
 */
export async function migrateAccountDataToCloud(
  sourceAccountId: string,
  cloudAccountId: string
): Promise<number> {
  const [songs, decks, cards, playlists, streakLogs, settings] = await Promise.all([
    listRecentSongs(5000, sourceAccountId),
    listDecks(sourceAccountId),
    listAllCards(sourceAccountId),
    listPlaylists(sourceAccountId),
    listStreakLogs(sourceAccountId),
    getSettings(sourceAccountId),
  ]);

  const now = Date.now();
  const targetSettingsKey = `settings_${cloudAccountId}`;

  await db.transaction(
    'rw',
    [db.songs, db.decks, db.cards, db.playlists, db.streakLogs, db.settings],
    async () => {
      if (songs.length > 0) {
        await db.songs.bulkPut(
          songs.map((s) => ({ ...s, accountId: cloudAccountId, updatedAt: now }))
        );
      }
      if (decks.length > 0) {
        await db.decks.bulkPut(
          decks.map((d) => ({ ...d, accountId: cloudAccountId, updatedAt: now }))
        );
      }
      if (cards.length > 0) {
        await db.cards.bulkPut(
          cards.map((c) => ({ ...c, accountId: cloudAccountId, updatedAt: now }))
        );
      }
      if (playlists.length > 0) {
        await db.playlists.bulkPut(
          playlists.map((p) => ({ ...p, accountId: cloudAccountId, updatedAt: now }))
        );
      }
      if (streakLogs.length > 0) {
        await db.streakLogs.bulkPut(
          streakLogs.map((l) => ({
            ...l,
            id: `${cloudAccountId}_${l.dateKey}`,
            accountId: cloudAccountId,
            updatedAt: now,
          }))
        );
      }
      await db.settings.put({
        ...DEFAULT_SETTINGS,
        ...settings,
        id: targetSettingsKey,
        accountId: cloudAccountId,
        updatedAt: now,
      });
    }
  );

  return songs.length + decks.length + cards.length + playlists.length + streakLogs.length;
}

/**
 * Full bidirectional sync (LWW + soft-delete tombstones + streak union)
 * between the user's scoped local IndexedDB account and Neon Postgres (protected by RLS).
 */
export async function syncCloudData(user: CloudUser): Promise<CloudSyncResult> {
  if (!neon) {
    throw new Error('Neon Data API belum dikonfigurasi.');
  }

  const cloudAccountId = cloudAccountIdForUser(user.id);
  const meta = readSyncMeta(user.id);
  const localProfile = await ensureLocalCloudAccount(user);

  const [
    remoteProfileRes,
    remoteSettingsRes,
    remoteSongsRes,
    remoteDecksRes,
    remoteCardsRes,
    remotePlaylistsRes,
    remoteStreaksRes,
    localSongs,
    localDecks,
    localCards,
    localPlaylists,
    localStreaks,
    localSettings,
  ] = await Promise.all([
    neon.from('user_profiles').select('*').maybeSingle(),
    neon.from('user_settings').select('*').maybeSingle(),
    neon.from('songs').select('*'),
    neon.from('decks').select('*'),
    neon.from('flashcards').select('*'),
    neon.from('playlists').select('*'),
    neon.from('streak_logs').select('*'),
    listRecentSongs(5000, cloudAccountId),
    listDecks(cloudAccountId),
    listAllCards(cloudAccountId),
    listPlaylists(cloudAccountId),
    listStreakLogs(cloudAccountId),
    getSettings(cloudAccountId),
  ]);

  const errors = [
    remoteProfileRes.error,
    remoteSettingsRes.error,
    remoteSongsRes.error,
    remoteDecksRes.error,
    remoteCardsRes.error,
    remotePlaylistsRes.error,
    remoteStreaksRes.error,
  ].filter(Boolean);
  if (errors.length > 0) {
    throw new Error(errors[0]?.message || 'Gagal membaca data cloud dari Neon.');
  }

  let pulledCount = 0;
  let pushedCount = 0;

  // 1. Profile sync (display_name, avatar, accent_color)
  const remoteProfile = remoteProfileRes.data as
    | {
        user_id: string;
        display_name: string;
        avatar: string;
        accent_color: string;
        updated_at: number;
      }
    | null;

  if (remoteProfile && Number(remoteProfile.updated_at) > localProfile.updatedAt) {
    await db.accounts.put({
      ...localProfile,
      name: remoteProfile.display_name || localProfile.name,
      avatar: remoteProfile.avatar || localProfile.avatar,
      accentColor: remoteProfile.accent_color || localProfile.accentColor,
      updatedAt: Number(remoteProfile.updated_at),
    });
    pulledCount += 1;
  } else if (!remoteProfile || localProfile.updatedAt > Number(remoteProfile.updated_at)) {
    const { error } = await neon.from('user_profiles').upsert(
      {
        user_id: user.id,
        display_name: localProfile.name,
        avatar: localProfile.avatar,
        accent_color: localProfile.accentColor,
        updated_at: localProfile.updatedAt || Date.now(),
      },
      { onConflict: 'user_id' }
    );
    if (error) throw new Error(`Sync profil gagal: ${error.message}`);
    pushedCount += 1;
  }

  // 2. Settings sync
  const remoteSettings = remoteSettingsRes.data as
    | { user_id: string; data: AppSettings; updated_at: number }
    | null;
  const localSettingsTs = localSettings.updatedAt ?? 0;

  if (remoteSettings && Number(remoteSettings.updated_at) > localSettingsTs) {
    const settingsKey = `settings_${cloudAccountId}`;
    await db.settings.put({
      ...DEFAULT_SETTINGS,
      ...remoteSettings.data,
      id: settingsKey,
      accountId: cloudAccountId,
      updatedAt: Number(remoteSettings.updated_at),
    });
    pulledCount += 1;
  } else if (!remoteSettings || localSettingsTs > Number(remoteSettings.updated_at)) {
    const ts = localSettingsTs || Date.now();
    const { error } = await neon.from('user_settings').upsert(
      {
        user_id: user.id,
        data: { ...localSettings, accountId: cloudAccountId, updatedAt: ts },
        updated_at: ts,
      },
      { onConflict: 'user_id' }
    );
    if (error) throw new Error(`Sync pengaturan gagal: ${error.message}`);
    pushedCount += 1;
  }

  // 3. Merge songs, decks, cards, playlists
  const songMerge = mergeEntityCollections<Song>({
    localItems: localSongs,
    remoteRows: (remoteSongsRes.data ?? []) as SyncableRemoteRow<Song>[],
    localTombstones: meta.tombstones.songs,
    getLocalUpdatedAt: (s) => s.updatedAt ?? s.lastOpenedAt ?? s.createdAt ?? 0,
    stampAccountId: (s) => ({ ...s, accountId: cloudAccountId }),
  });

  const deckMerge = mergeEntityCollections<Deck>({
    localItems: localDecks,
    remoteRows: (remoteDecksRes.data ?? []) as SyncableRemoteRow<Deck>[],
    localTombstones: meta.tombstones.decks,
    getLocalUpdatedAt: (d) => d.updatedAt ?? d.createdAt ?? 0,
    stampAccountId: (d) => ({ ...d, accountId: cloudAccountId }),
  });

  const cardMerge = mergeEntityCollections<Flashcard>({
    localItems: localCards,
    remoteRows: (remoteCardsRes.data ?? []) as SyncableRemoteRow<Flashcard>[],
    localTombstones: meta.tombstones.cards,
    getLocalUpdatedAt: (c) => c.updatedAt ?? c.createdAt ?? 0,
    stampAccountId: (c) => ({ ...c, accountId: cloudAccountId }),
  });

  const playlistMerge = mergeEntityCollections<Playlist>({
    localItems: localPlaylists,
    remoteRows: (remotePlaylistsRes.data ?? []) as SyncableRemoteRow<Playlist>[],
    localTombstones: meta.tombstones.playlists,
    getLocalUpdatedAt: (p) => p.updatedAt ?? p.createdAt ?? 0,
    stampAccountId: (p) => ({ ...p, accountId: cloudAccountId }),
  });

  const streakMerge = mergeStreakLogs({
    accountId: cloudAccountId,
    localLogs: localStreaks,
    remoteRows: (remoteStreaksRes.data ?? []) as Array<{
      date_key: string;
      data: DailyStreakLog;
      updated_at: number;
    }>,
  });

  // 4. Apply remote updates into IndexedDB atomically
  await db.transaction(
    'rw',
    [db.songs, db.decks, db.cards, db.playlists, db.streakLogs],
    async () => {
      if (songMerge.toDeleteLocal.length > 0) await db.songs.bulkDelete(songMerge.toDeleteLocal);
      if (songMerge.toPutLocal.length > 0) await db.songs.bulkPut(songMerge.toPutLocal);

      if (deckMerge.toDeleteLocal.length > 0) await db.decks.bulkDelete(deckMerge.toDeleteLocal);
      if (deckMerge.toPutLocal.length > 0) await db.decks.bulkPut(deckMerge.toPutLocal);

      if (cardMerge.toDeleteLocal.length > 0) await db.cards.bulkDelete(cardMerge.toDeleteLocal);
      if (cardMerge.toPutLocal.length > 0) await db.cards.bulkPut(cardMerge.toPutLocal);

      if (playlistMerge.toDeleteLocal.length > 0) {
        await db.playlists.bulkDelete(playlistMerge.toDeleteLocal);
      }
      if (playlistMerge.toPutLocal.length > 0) await db.playlists.bulkPut(playlistMerge.toPutLocal);

      if (streakMerge.toPutLocal.length > 0) await db.streakLogs.bulkPut(streakMerge.toPutLocal);
    }
  );

  pulledCount +=
    songMerge.toPutLocal.length +
    songMerge.toDeleteLocal.length +
    deckMerge.toPutLocal.length +
    deckMerge.toDeleteLocal.length +
    cardMerge.toPutLocal.length +
    cardMerge.toDeleteLocal.length +
    playlistMerge.toPutLocal.length +
    playlistMerge.toDeleteLocal.length +
    streakMerge.toPutLocal.length;

  // 5. Push newer local records + tombstones to Neon Data API
  await Promise.all([
    upsertInBatches(
      'songs',
      songMerge.toUpsertRemote.map((r) => ({
        user_id: user.id,
        id: r.id,
        data: r.data,
        updated_at: r.updated_at,
        deleted: r.deleted,
      })),
      'user_id,id'
    ),
    upsertInBatches(
      'decks',
      deckMerge.toUpsertRemote.map((r) => ({
        user_id: user.id,
        id: r.id,
        data: r.data,
        updated_at: r.updated_at,
        deleted: r.deleted,
      })),
      'user_id,id'
    ),
    upsertInBatches(
      'flashcards',
      cardMerge.toUpsertRemote.map((r) => ({
        user_id: user.id,
        id: r.id,
        deck_id: r.data?.deckId ?? '',
        data: r.data,
        updated_at: r.updated_at,
        deleted: r.deleted,
      })),
      'user_id,id'
    ),
    upsertInBatches(
      'playlists',
      playlistMerge.toUpsertRemote.map((r) => ({
        user_id: user.id,
        id: r.id,
        data: r.data,
        updated_at: r.updated_at,
        deleted: r.deleted,
      })),
      'user_id,id'
    ),
    upsertInBatches(
      'streak_logs',
      streakMerge.toUpsertRemote.map((r) => ({
        user_id: user.id,
        date_key: r.date_key,
        data: r.data,
        updated_at: r.updated_at,
      })),
      'user_id,date_key'
    ),
  ]);

  pushedCount +=
    songMerge.toUpsertRemote.length +
    deckMerge.toUpsertRemote.length +
    cardMerge.toUpsertRemote.length +
    playlistMerge.toUpsertRemote.length +
    streakMerge.toUpsertRemote.length;

  const syncedAt = Date.now();
  // Prune tombstones older than 30 days after successful remote sync
  const pruneCutoff = syncedAt - 30 * 24 * 60 * 60 * 1000;
  for (const kind of ['songs', 'decks', 'cards', 'playlists'] as const) {
    for (const [id, ts] of Object.entries(meta.tombstones[kind])) {
      if (ts < pruneCutoff) delete meta.tombstones[kind][id];
    }
  }
  meta.lastSyncedAt = syncedAt;
  writeSyncMeta(user.id, meta);

  return { pulledCount, pushedCount, syncedAt };
}
