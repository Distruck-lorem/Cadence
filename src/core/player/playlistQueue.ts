/**
 * Deterministic Fisher-Yates playlist queue ordering supporting sequential,
 * shuffle (random without repeats), and repeat playback.
 */

export function buildPlaylistOrder(
  length: number,
  shuffle: boolean,
  anchorIndex?: number,
  rng: () => number = Math.random
): number[] {
  if (length <= 0) return [];
  const sequential = Array.from({ length }, (_, idx) => idx);
  if (!shuffle || length === 1) return sequential;

  const hasAnchor =
    anchorIndex !== undefined && Number.isInteger(anchorIndex) && anchorIndex >= 0 && anchorIndex < length;

  const pool = hasAnchor ? sequential.filter((idx) => idx !== anchorIndex) : [...sequential];

  // Fisher-Yates unbiased shuffle
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = pool[i];
    pool[i] = pool[j];
    pool[j] = tmp;
  }

  return hasAnchor ? [anchorIndex!, ...pool] : pool;
}

export interface PlaylistStepResult {
  nextOrder: number[];
  nextPos: number;
  songIndex: number;
}

export function stepPlaylistOrder(params: {
  order: number[];
  currentPos: number;
  delta: 1 | -1;
  repeat: boolean;
  shuffle: boolean;
  rng?: () => number;
}): PlaylistStepResult | null {
  const { order, currentPos, delta, repeat, shuffle, rng = Math.random } = params;
  const len = order.length;
  if (len === 0) return null;

  const safePos = Math.min(len - 1, Math.max(0, currentPos));
  const candidate = safePos + delta;

  if (candidate >= 0 && candidate < len) {
    return {
      nextOrder: order,
      nextPos: candidate,
      songIndex: order[candidate],
    };
  }

  if (!repeat) return null;
  if (len === 1) {
    return { nextOrder: order, nextPos: 0, songIndex: order[0] };
  }

  if (delta > 0 && shuffle) {
    // Reshuffle a fresh cycle and avoid immediately repeating the track that just finished
    const lastSongIdx = order[safePos];
    let fresh = buildPlaylistOrder(len, true, undefined, rng);
    if (fresh[0] === lastSongIdx && fresh.length > 1) {
      const swapWith = 1 + Math.floor(rng() * (fresh.length - 1));
      const tmp = fresh[0];
      fresh[0] = fresh[swapWith];
      fresh[swapWith] = tmp;
    }
    return {
      nextOrder: fresh,
      nextPos: 0,
      songIndex: fresh[0],
    };
  }

  const wrappedPos = delta > 0 ? 0 : len - 1;
  return {
    nextOrder: order,
    nextPos: wrappedPos,
    songIndex: order[wrappedPos],
  };
}
