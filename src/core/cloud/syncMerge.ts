import { STREAK_DAILY_TARGET } from '../srs/streakEngine';
import type { DailyStreakLog } from '../types';

export interface SyncableRemoteRow<T> {
  id: string;
  data: T;
  updated_at: number;
  deleted: boolean;
}

export interface EntityMergeResult<T extends { id: string }> {
  toPutLocal: T[];
  toDeleteLocal: string[];
  toUpsertRemote: SyncableRemoteRow<T>[];
}

/**
 * Last-Write-Wins (LWW) bidirectional merge with deletion tombstone support.
 * Ensures edits and deletions sync consistently between desktop and phone.
 */
export function mergeEntityCollections<T extends { id: string }>(params: {
  localItems: T[];
  remoteRows: SyncableRemoteRow<T>[];
  localTombstones: Record<string, number>;
  getLocalUpdatedAt: (item: T) => number;
  stampAccountId: (item: T) => T;
}): EntityMergeResult<T> {
  const localMap = new Map<string, T>();
  for (const item of params.localItems) localMap.set(item.id, item);

  const remoteMap = new Map<string, SyncableRemoteRow<T>>();
  for (const row of params.remoteRows) remoteMap.set(row.id, row);

  const allIds = new Set<string>([
    ...localMap.keys(),
    ...remoteMap.keys(),
    ...Object.keys(params.localTombstones),
  ]);

  const toPutLocal: T[] = [];
  const toDeleteLocal: string[] = [];
  const toUpsertRemote: SyncableRemoteRow<T>[] = [];

  for (const id of allIds) {
    const local = localMap.get(id);
    const remote = remoteMap.get(id);
    const tombTs = params.localTombstones[id];

    const localTs = local ? params.getLocalUpdatedAt(local) : -1;
    const remoteTs = remote ? Number(remote.updated_at) || 0 : -1;

    // 1. Local deletion tombstone exists (and is newer than or equal to remote)
    if (tombTs !== undefined && !local) {
      if (!remote) {
        toUpsertRemote.push({ id, data: {} as T, updated_at: tombTs, deleted: true });
      } else if (!remote.deleted && tombTs >= remoteTs) {
        toUpsertRemote.push({ id, data: remote.data, updated_at: tombTs, deleted: true });
      } else if (remote.deleted && tombTs > remoteTs) {
        toUpsertRemote.push({ id, data: remote.data, updated_at: tombTs, deleted: true });
      } else if (!remote.deleted && remoteTs > tombTs) {
        // Remote was re-created/edited after local deletion
        toPutLocal.push(params.stampAccountId(remote.data));
      }
      continue;
    }

    // 2. Remote row is deleted
    if (remote?.deleted) {
      if (local && localTs > remoteTs) {
        // Local was edited after remote delete -> resurrect
        toUpsertRemote.push({ id, data: local, updated_at: localTs, deleted: false });
      } else if (local) {
        toDeleteLocal.push(id);
      }
      continue;
    }

    // 3. Only exists locally -> push to cloud
    if (local && !remote) {
      toUpsertRemote.push({ id, data: local, updated_at: Math.max(0, localTs), deleted: false });
      continue;
    }

    // 4. Only exists remotely -> pull to local
    if (!local && remote) {
      toPutLocal.push(params.stampAccountId(remote.data));
      continue;
    }

    // 5. Exists in both -> newest updatedAt wins
    if (local && remote) {
      if (remoteTs > localTs) {
        toPutLocal.push(params.stampAccountId(remote.data));
      } else if (localTs > remoteTs) {
        toUpsertRemote.push({ id, data: local, updated_at: localTs, deleted: false });
      }
    }
  }

  return { toPutLocal, toDeleteLocal, toUpsertRemote };
}

/**
 * Union merge for daily streak logs so Easy words memorized on both laptop & phone
 * combine into one accurate daily streak count without overwriting either device.
 */
export function mergeStreakLogs(params: {
  accountId: string;
  localLogs: DailyStreakLog[];
  remoteRows: Array<{ date_key: string; data: DailyStreakLog; updated_at: number }>;
}): {
  toPutLocal: DailyStreakLog[];
  toUpsertRemote: Array<{ date_key: string; data: DailyStreakLog; updated_at: number }>;
} {
  const localMap = new Map<string, DailyStreakLog>();
  for (const log of params.localLogs) localMap.set(log.dateKey, log);

  const remoteMap = new Map<
    string,
    { date_key: string; data: DailyStreakLog; updated_at: number }
  >();
  for (const r of params.remoteRows) remoteMap.set(r.date_key, r);

  const allKeys = new Set<string>([...localMap.keys(), ...remoteMap.keys()]);
  const toPutLocal: DailyStreakLog[] = [];
  const toUpsertRemote: Array<{ date_key: string; data: DailyStreakLog; updated_at: number }> = [];

  for (const dateKey of allKeys) {
    const local = localMap.get(dateKey);
    const remote = remoteMap.get(dateKey);

    if (local && !remote) {
      toUpsertRemote.push({
        date_key: dateKey,
        data: local,
        updated_at: local.updatedAt || Date.now(),
      });
      continue;
    }

    if (!local && remote) {
      const normalized: DailyStreakLog = {
        ...remote.data,
        id: `${params.accountId}_${dateKey}`,
        accountId: params.accountId,
        dateKey,
      };
      toPutLocal.push(normalized);
      continue;
    }

    if (local && remote) {
      const localWords = Array.isArray(local.words) ? local.words : [];
      const remoteWords = Array.isArray(remote.data.words) ? remote.data.words : [];
      const unionWords = Array.from(new Set([...localWords, ...remoteWords]));

      const earliestComplete = [local.completedAt, remote.data.completedAt].filter(
        (v): v is number => typeof v === 'number' && v > 0
      );
      const maxUpdatedAt = Math.max(local.updatedAt || 0, Number(remote.updated_at) || 0);
      const completedAt =
        earliestComplete.length > 0
          ? Math.min(...earliestComplete)
          : unionWords.length >= STREAK_DAILY_TARGET
            ? maxUpdatedAt || Date.now()
            : undefined;

      const merged: DailyStreakLog = {
        id: `${params.accountId}_${dateKey}`,
        accountId: params.accountId,
        dateKey,
        words: unionWords,
        ...(completedAt ? { completedAt } : {}),
        updatedAt: maxUpdatedAt,
      };

      if (unionWords.length !== localWords.length || merged.completedAt !== local.completedAt) {
        toPutLocal.push(merged);
      }
      if (unionWords.length !== remoteWords.length || merged.completedAt !== remote.data.completedAt) {
        toUpsertRemote.push({
          date_key: dateKey,
          data: merged,
          updated_at: maxUpdatedAt || Date.now(),
        });
      }
    }
  }

  return { toPutLocal, toUpsertRemote };
}
