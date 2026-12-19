import React from 'react';
import { AlertTriangle, Disc3, Minus, X } from 'lucide-react';
import { PlayPauseIcon } from './DotMatrixPrimitives';

interface MiniPlayerProps {
  containerRef: React.RefObject<HTMLDivElement | null>;
  videoId: string | null;
  errorMsg: string | null;
  isPlaying?: boolean;
  isDemoVideo?: boolean;
  mode?: 'studio' | 'flashcard' | 'background';
  songTitle?: string;
  expanded?: boolean;
  onMinimize?: () => void;
  onTogglePlay?: () => void;
  onOpenStudio?: () => void;
  onClosePlayer?: () => void;
}

export const MiniPlayer: React.FC<MiniPlayerProps> = ({
  containerRef,
  videoId,
  errorMsg,
  isPlaying = false,
  isDemoVideo,
  mode = 'studio',
  songTitle,
  expanded = false,
  onMinimize,
  onTogglePlay,
  onOpenStudio,
  onClosePlayer,
}) => {
  if (!videoId || isDemoVideo) return null;

  const isFlashcard = mode === 'flashcard';
  const isBackground = mode === 'background';
  const showCompactOverlay = isPlaying || expanded || Boolean(errorMsg);

  // Never use display:none on the >= 200x200px YouTube IFrame so background audio continues playing across tabs
  const wrapperClass = isFlashcard
    ? `fixed bottom-20 right-3 z-30 w-[216px] shrink-0 transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] sm:bottom-4 sm:right-4 lg:w-[230px] lg:translate-y-0 lg:scale-100 lg:opacity-100 lg:pointer-events-auto ${
        showCompactOverlay
          ? 'translate-y-0 scale-100 opacity-100 pointer-events-auto'
          : 'translate-y-2 scale-95 opacity-0 pointer-events-none'
      }`
    : isBackground
      ? 'fixed bottom-0 right-0 -z-10 w-[216px] opacity-[0.01] pointer-events-none transition-opacity duration-300 lg:z-30 lg:bottom-4 lg:right-4 lg:w-[230px] lg:opacity-100 lg:pointer-events-auto'
      : 'mx-auto w-[216px] shrink-0 lg:fixed lg:bottom-4 lg:right-4 lg:z-30 lg:mx-0 lg:w-[230px]';

  return (
    <>
      <div data-miniplayer-root={mode} className={wrapperClass}>
        <div
          className={`overflow-hidden rounded-[18px] border bg-[#141417] p-2 transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
            isPlaying
              ? 'border-[#22D3EE]/30 shadow-[0_12px_28px_rgba(0,0,0,0.65),0_0_14px_rgba(34,211,238,0.12)]'
              : 'border-white/[0.08] shadow-xl'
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
          <div className="mx-auto h-[200px] w-[200px] overflow-hidden rounded-[12px] border border-white/[0.06] bg-black lg:h-[202px] lg:w-[214px]">
            <div ref={containerRef} className="h-full w-full" />
          </div>

          {errorMsg && (
            <div className="mt-2 flex items-start gap-1.5 rounded-xl border border-[#FF455E]/35 bg-[#FF455E]/10 px-2.5 py-1.5 text-[11px] leading-snug text-[#F8F8FA]">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#FF455E]" />
              <span>{errorMsg}</span>
            </div>
          )}
        </div>
      </div>

      {/* Mobile Compact Floating Now-Playing Pill when browsing other tabs */}
      {isBackground && (
        <div
          className={`animate-lyric-line-enter fixed bottom-[76px] left-3 right-3 z-30 flex items-center justify-between gap-2.5 rounded-2xl border bg-[#141417]/95 px-3 py-2 shadow-xl backdrop-blur-md transition-colors duration-300 lg:hidden ${
            isPlaying ? 'border-[#22D3EE]/30' : 'border-white/[0.1]'
          }`}
        >
          <button
            type="button"
            onClick={onOpenStudio}
            className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
          >
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-white/[0.08] bg-[#1D1D22]">
              <Disc3
                className={`h-4 w-4 text-[#22D3EE] transition-opacity duration-300 ${
                  isPlaying ? 'animate-vinyl-spin opacity-100' : 'opacity-70'
                }`}
              />
            </span>
            <div className="min-w-0 flex-1">
              <div className="truncate text-xs font-semibold text-[#F8F8FA]">
                {songTitle || 'Sedang diputar'}
              </div>
              <div className="text-[10px] text-[#9A9AA6]">
                {isPlaying ? 'Ketuk untuk buka Studio' : 'Dijeda · Ketuk untuk buka Studio'}
              </div>
            </div>
          </button>

          <div className="flex shrink-0 items-center gap-1.5">
            {onTogglePlay && (
              <button
                type="button"
                onClick={onTogglePlay}
                aria-label={isPlaying ? 'Pause' : 'Play'}
                className={`oled-pill inline-flex h-8 w-8 items-center justify-center rounded-full border text-[#F8F8FA] transition-colors duration-200 ${
                  isPlaying
                    ? 'border-[#22D3EE]/45 bg-[#22D3EE]/15 text-[#22D3EE]'
                    : 'border-white/[0.12] bg-[#2B2B31]'
                }`}
              >
                <PlayPauseIcon isPlaying={isPlaying} className="h-3.5 w-3.5" />
              </button>
            )}
            {onClosePlayer && (
              <button
                type="button"
                onClick={onClosePlayer}
                aria-label="Hentikan pemutaran"
                className="oled-pill inline-flex h-8 w-8 items-center justify-center rounded-full border border-white/[0.08] bg-[#1D1D22] text-[#9A9AA6] hover:text-[#FF455E]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
      )}
    </>
  );
};
