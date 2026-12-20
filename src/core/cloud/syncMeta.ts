export type SyncEntityKind = 'songs' | 'decks' | 'cards' | 'playlists';

export interface CloudSyncMeta {
  lastSyncedAt: number;
  tombstones: Record<SyncEntityKind, Record<string, number>>;
}

const META_PREFIX = 'cadence_sync_meta_';

export function cloudAccountIdForUser(cloudUserId: string): string {
  return `cloud_${cloudUserId}`;
}

export function extractCloudUserId(accountId: string): string | null {
  return accountId.startsWith('cloud_') ? accountId.slice('cloud_'.length) : null;
}

function emptyMeta(): CloudSyncMeta {
  return {
    lastSyncedAt: 0,
    tombstones: {
      songs: {},
      decks: {},
      cards: {},
      playlists: {},
    },
  };
}

export function readSyncMeta(cloudUserId: string): CloudSyncMeta {
  if (typeof window === 'undefined') return emptyMeta();
  try {
    const raw = window.localStorage.getItem(`${META_PREFIX}${cloudUserId}`);
    if (!raw) return emptyMeta();
    const parsed = JSON.parse(raw) as Partial<CloudSyncMeta>;
    return {
      lastSyncedAt: typeof parsed.lastSyncedAt === 'number' ? parsed.lastSyncedAt : 0,
      tombstones: {
        songs: parsed.tombstones?.songs ?? {},
        decks: parsed.tombstones?.decks ?? {},
        cards: parsed.tombstones?.cards ?? {},
        playlists: parsed.tombstones?.playlists ?? {},
      },
    };
  } catch {
    return emptyMeta();
  }
}

export function writeSyncMeta(cloudUserId: string, meta: CloudSyncMeta): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`${META_PREFIX}${cloudUserId}`, JSON.stringify(meta));
  } catch {
    // ignore storage quota errors
  }
}

export function recordCloudTombstone(
  entity: SyncEntityKind,
  id: string,
  accountId: string,
  timestamp = Date.now()
): void {
  const cloudUserId = extractCloudUserId(accountId);
  if (!cloudUserId || !id) return;
  const meta = readSyncMeta(cloudUserId);
  meta.tombstones[entity][id] = timestamp;
  writeSyncMeta(cloudUserId, meta);
}

export function clearSyncedTombstones(
  cloudUserId: string,
  entity: SyncEntityKind,
  ids: string[]
): void {
  if (ids.length === 0) return;
  const meta = readSyncMeta(cloudUserId);
  for (const id of ids) {
    delete meta.tombstones[entity][id];
  }
  writeSyncMeta(cloudUserId, meta);
}
