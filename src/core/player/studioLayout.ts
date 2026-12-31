export interface VideoAnchorRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

export const MIN_YT_IFRAME_SIZE = 200;

/**
 * Computes a clamped target playback timestamp in seconds from a pointer seek ratio [0..1].
 */
export function computeSeekSeconds(ratio: number, durationSeconds: number): number {
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) return 0;
  if (!Number.isFinite(ratio)) return 0;
  const clamped = Math.min(1, Math.max(0, ratio));
  return Math.round(clamped * durationSeconds * 100) / 100;
}

/**
 * Clamps a measured anchor rect so the anchored YouTube player container
 * strictly satisfies YouTube's >= 200x200px minimum visible viewport rule.
 */
export function clampVideoAnchorRect(
  rect: VideoAnchorRect,
  viewportWidth: number,
  viewportHeight: number
): VideoAnchorRect {
  const width = Math.max(MIN_YT_IFRAME_SIZE, Math.round(rect.width));
  const height = Math.max(MIN_YT_IFRAME_SIZE, Math.round(rect.height));
  const maxLeft = Math.max(0, viewportWidth - width);
  const maxTop = Math.max(0, viewportHeight - height);
  return {
    top: Math.min(maxTop, Math.max(0, Math.round(rect.top))),
    left: Math.min(maxLeft, Math.max(0, Math.round(rect.left))),
    width,
    height,
  };
}

/**
 * Resolves the crispest available artwork URL for a YouTube video / song.
 */
export function getSongArtworkUrl(videoId?: string | null, thumbnailUrl?: string): string {
  if (thumbnailUrl && thumbnailUrl.trim()) return thumbnailUrl.trim();
  if (videoId && !videoId.startsWith('demo_')) {
    return `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
  }
  return '';
}

/**
 * Formats playback time cleanly like native music players ("1:27" instead of "01:27").
 */
export function formatPlayerTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const total = Math.floor(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}
