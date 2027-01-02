import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Disc3,
  ExternalLink,
  Loader2,
  Minus,
  RotateCw,
  SkipForward,
  X,
} from 'lucide-react';
import {
  clampVideoAnchorRect,
  type VideoAnchorRect,
} from '../../core/player/studioLayout';
import { PlayPauseIcon } from './DotMatrixPrimitives';

interface MiniPlayerProps {
  containerRef: React.RefObject<HTMLDivElement | null>;
  videoId: string | null;
  errorMsg: string | null;
  isReady?: boolean;
  isPlaying?: boolean;
  isDemoVideo?: boolean;
  mode?: 'studio' | 'flashcard' | 'background';
  studioMediaMode?: 'song' | 'video';
  studioAnchorRect?: VideoAnchorRect | null;
  songTitle?: string;
  songArtist?: string;
  songThumbnailUrl?: string;
  expanded?: boolean;
  onMinimize?: () => void;
  onTogglePlay?: () => void;
  onNextTrack?: () => void;
  onOpenStudio?: () => void;
  onClosePlayer?: () => void;
  onRetry?: () => void;
}

export const MiniPlayer: React.FC<MiniPlayerProps> = ({
  containerRef,
  videoId,
  errorMsg,
  isReady = true,
  isPlaying = false,
  isDemoVideo,
  mode = 'studio',
  studioMediaMode = 'song',
  studioAnchorRect = null,
  songTitle,
  songArtist,
  songThumbnailUrl,
  expanded = false,
  onMinimize,
  onTogglePlay,
  onNextTrack,
  onOpenStudio,
  onClosePlayer,
  onRetry,
}) => {
  const [stalled, setStalled] = useState(false);

  useEffect(() => {
    setStalled(false);
    if (!videoId || isDemoVideo || isReady || errorMsg) return;
    const t = window.setTimeout(() => setStalled(true), 6000);
    return () => window.clearTimeout(t);
  }, [videoId, isDemoVideo, isReady, errorMsg]);

  if (!videoId || isDemoVideo) return null;

  const isFlashcard = mode === 'flashcard';
  const isBackground = mode === 'background';
  const isStudio = mode === 'studio';
  const isStudioAnchoredVideo = isStudio && studioMediaMode === 'video' && Boolean(studioAnchorRect);
  const isStudioHiddenAudio = isStudio && studioMediaMode === 'song' && !errorMsg;
  // During Flashcard Review on mobile, keep clip audio running silently in the background
  // so the video box never pops up over the Hanzi or lyric context (only surface on error or explicit expand).
  const showCompactOverlay = expanded || Boolean(errorMsg);
  const ytWatchUrl = `https://www.youtube.com/watch?v=${videoId}`;

  const clampedAnchor =
    isStudioAnchoredVideo && studioAnchorRect && typeof window !== 'undefined'
      ? clampVideoAnchorRect(studioAnchorRect, window.innerWidth, window.innerHeight)
      : null;

  // Never use display:none or scale transforms on the >= 200x200px YouTube IFrame so Android/Chrome keeps its GPU surface alive
  const wrapperClass = isStudioAnchoredVideo
    ? 'fixed z-40 transition-[top,left,width,height,opacity] duration-200 ease-out'
    : isStudioHiddenAudio
      ? 'fixed bottom-0 right-0 -z-10 w-[216px] shrink-0 opacity-[0.01] pointer-events-none'
      : isStudio
        ? 'fixed bottom-[96px] right-4 z-40 w-[230px] shrink-0'
        : isFlashcard
          ? showCompactOverlay
            ? 'fixed bottom-[82px] right-3 z-30 w-[216px] shrink-0 transition-opacity duration-200 sm:bottom-4 sm:right-4 lg:w-[230px] lg:opacity-100 lg:pointer-events-auto'
            : 'fixed bottom-0 right-0 -z-10 w-[216px] shrink-0 opacity-[0.01] pointer-events-none transition-opacity duration-200 lg:z-30 lg:bottom-4 lg:right-4 lg:w-[230px] lg:opacity-100 lg:pointer-events-auto'
          : isBackground
            ? 'fixed bottom-0 right-0 -z-10 w-[216px] opacity-[0.01] pointer-events-none transition-opacity duration-300 lg:z-30 lg:bottom-4 lg:right-4 lg:w-[230px] lg:opacity-100 lg:pointer-events-auto'
            : 'mx-auto w-[216px] shrink-0 lg:fixed lg:bottom-4 lg:right-4 lg:z-30 lg:mx-0 lg:w-[230px]';

  const wrapperStyle: React.CSSProperties | undefined = clampedAnchor
    ? {
        top: clampedAnchor.top,
        left: clampedAnchor.left,
        width: clampedAnchor.width,
        height: clampedAnchor.height,
      }
    : undefined;

  return (
    <>
      <div data-miniplayer-root={mode} style={wrapperStyle} className={wrapperClass}>
        <div
          className={`overflow-hidden border bg-[#141417] transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
            isStudioAnchoredVideo
              ? 'h-full w-full rounded-[22px] border-white/20 bg-black p-0 shadow-[0_24px_64px_rgba(0,0,0,0.65)]'
              : `rounded-[18px] p-2 ${
                  isPlaying
                    ? 'border-[#22D3EE]/30 shadow-[0_12px_28px_rgba(0,0,0,0.65),0_0_14px_rgba(34,211,238,0.12)]'
                    : 'border-white/[0.08] shadow-xl'
                }`
          }`}
        >
          {isBackground && (
            <div className="mb-1.5 flex items-center justify-between gap-1.5 px-1">
              <button
                type="button"
                onClick={onOpenStudio}
                title="Kembali ke Studio"
                className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
              >
                <Disc3
                  className={`h-3.5 w-3.5 shrink-0 text-[#22D3EE] transition-opacity duration-300 ${
                    isPlaying ? 'animate-vinyl-spin opacity-100' : 'opacity-70'
                  }`}
                />
                <span className="truncate text-[11px] font-medium text-[#F8F8FA] transition-colors hover:text-[#22D3EE]">
                  {songTitle || 'Sedang diputar'}
                </span>
              </button>
              <div className="flex shrink-0 items-center gap-1">
                {onTogglePlay && (
                  <button
                    type="button"
                    onClick={onTogglePlay}
                    aria-label={isPlaying ? 'Pause' : 'Play'}
                    className={`oled-pill inline-flex h-5 w-5 items-center justify-center rounded-full text-[#F8F8FA] transition-colors duration-200 ${
                      isPlaying
                        ? 'bg-[#22D3EE]/20 text-[#22D3EE]'
                        : 'bg-[#1D1D22] hover:bg-[#2B2B31]'
                    }`}
                  >
                    <PlayPauseIcon isPlaying={isPlaying} className="h-2.5 w-2.5" />
                  </button>
                )}
                {onClosePlayer && (
                  <button
                    type="button"
                    onClick={onClosePlayer}
                    aria-label="Hentikan pemutaran"
                    className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-[#1D1D22] text-[#9A9AA6] transition-colors hover:bg-[#2B2B31] hover:text-[#FF455E]"
                  >
                    <X className="h-2.5 w-2.5" />
                  </button>
                )}
              </div>
            </div>
          )}

          {isFlashcard && onMinimize && (
            <div className="mb-1.5 flex justify-end lg:hidden">
              <button
                type="button"
                onClick={onMinimize}
                aria-label="Sembunyikan player"
                title="Sembunyikan player"
                className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-[#1D1D22] text-[#9A9AA6] transition-colors hover:bg-[#2B2B31] hover:text-[#F8F8FA]"
              >
                <Minus className="h-3 w-3" />
              </button>
            </div>
          )}

          {/* Strictly >= 200x200px YouTube IFrame container */}
          <div
            className={`relative overflow-hidden bg-black ${
              isStudioAnchoredVideo
                ? 'h-full w-full min-h-[200px] min-w-[200px] rounded-[20px]'
                : 'mx-auto h-[200px] w-[200px] rounded-[12px] border border-white/[0.06] lg:h-[202px] lg:w-[214px]'
            }`}
          >
            <div ref={containerRef} className="h-full w-full" />

            {!isReady && !errorMsg && (
              <div
                className={`absolute inset-0 flex flex-col items-center justify-center gap-2 bg-[#08080A]/85 px-3 text-center backdrop-blur-[2px] ${
                  stalled ? 'pointer-events-auto' : 'pointer-events-none'
                }`}
              >
                <Loader2 className="h-5 w-5 animate-spin text-[#22D3EE]" />
                <span className="text-[11px] font-medium text-[#F8F8FA]">
                  {stalled ? 'Pemutar lambat memuat...' : 'Memuat video...'}
                </span>
                {stalled && (
                  <div className="mt-1 flex items-center gap-1.5">
                    {onRetry && (
                      <button
                        type="button"
                        onClick={onRetry}
                        className="inline-flex items-center gap-1 rounded-full border border-white/[0.14] bg-[#2B2B31] px-2.5 py-1 text-[10px] font-semibold text-[#F8F8FA]"
                      >
                        <RotateCw className="h-2.5 w-2.5" />
                        <span>Muat Ulang</span>
                      </button>
                    )}
                    <a
                      href={ytWatchUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 rounded-full border border-[#22D3EE]/35 bg-[#141417] px-2.5 py-1 text-[10px] font-medium text-[#22D3EE]"
                    >
                      <ExternalLink className="h-2.5 w-2.5" />
                      <span>YouTube</span>
                    </a>
                  </div>
                )}
              </div>
            )}
          </div>

          {errorMsg && (
            <div className="mt-2 space-y-1.5 rounded-xl border border-[#FF455E]/35 bg-[#FF455E]/10 px-2.5 py-2 text-[11px] leading-snug text-[#F8F8FA]">
              <div className="flex items-start gap-1.5">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#FF455E]" />
                <span>{errorMsg}</span>
              </div>
              <div className="flex items-center gap-1.5 pt-0.5">
                {onRetry && (
                  <button
                    type="button"
                    onClick={onRetry}
                    className="inline-flex items-center gap-1 rounded-full border border-white/[0.14] bg-[#2B2B31] px-2.5 py-1 text-[10px] font-semibold text-[#F8F8FA]"
                  >
                    <RotateCw className="h-2.5 w-2.5" />
                    <span>Coba Lagi</span>
                  </button>
                )}
                <a
                  href={ytWatchUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 rounded-full border border-white/[0.1] bg-[#141417] px-2.5 py-1 text-[10px] font-medium text-[#22D3EE]"
                >
                  <ExternalLink className="h-2.5 w-2.5" />
                  <span>Buka YouTube</span>
                </a>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* YT Music-Style Compact Floating Now-Playing Bar when browsing Home / Musik / Decks */}
      {isBackground && (
        <div
          className={`animate-lyric-line-enter fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom))] left-3 right-3 z-30 flex items-center justify-between gap-2.5 rounded-xl border bg-[#16161B]/95 px-2.5 py-2 shadow-[0_12px_32px_rgba(0,0,0,0.75)] backdrop-blur-md transition-colors duration-300 lg:hidden ${
            isPlaying ? 'border-white/[0.16]' : 'border-white/[0.08]'
          }`}
        >
          <button
            type="button"
            onClick={onOpenStudio}
            className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
          >
            <span className="relative h-10 w-10 shrink-0 overflow-hidden rounded-md bg-[#1D1D22]">
              {songThumbnailUrl || !videoId.startsWith('demo_') ? (
                <img
                  src={songThumbnailUrl || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`}
                  alt=""
                  className="h-full w-full object-cover"
                />
              ) : (
                <span className="flex h-full w-full items-center justify-center text-[#22D3EE]">
                  <Disc3 className={`h-4 w-4 ${isPlaying ? 'animate-vinyl-spin' : ''}`} />
                </span>
              )}
            </span>
            <div className="min-w-0 flex-1">
              <div className="truncate text-xs font-semibold text-[#F8F8FA]">
                {songTitle || 'Sedang diputar'}
              </div>
              <div className="truncate text-[11px] text-[#9A9AA6]">
                {songArtist || (isPlaying ? 'Sedang diputar' : 'Dijeda')}
              </div>
            </div>
          </button>

          <div className="flex shrink-0 items-center gap-1">
            {onTogglePlay && (
              <button
                type="button"
                onClick={onTogglePlay}
                aria-label={isPlaying ? 'Pause' : 'Play'}
                className="oled-pill inline-flex h-9 w-9 items-center justify-center rounded-full text-[#F8F8FA] hover:bg-white/10"
              >
                <PlayPauseIcon isPlaying={isPlaying} className="h-4 w-4" />
              </button>
            )}
            {onNextTrack && (
              <button
                type="button"
                onClick={onNextTrack}
                aria-label="Lagu berikutnya"
                className="oled-pill inline-flex h-8 w-8 items-center justify-center rounded-full text-[#E4E4EA] hover:bg-white/10"
              >
                <SkipForward className="h-4 w-4 fill-current" />
              </button>
            )}
            {onClosePlayer && (
              <button
                type="button"
                onClick={onClosePlayer}
                aria-label="Hentikan pemutaran"
                className="oled-pill inline-flex h-8 w-8 items-center justify-center rounded-full text-[#9A9AA6] hover:bg-white/10 hover:text-[#FF455E]"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>
      )}
    </>
  );
};
