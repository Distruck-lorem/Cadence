import React from 'react';
import { Play } from 'lucide-react';
import { getLineSweepProgress } from '../../core/lyrics/lrcParser';
import type { LyricLine, SyncLevel } from '../../core/types';
import {
  buildConnectedTokenFlags,
  useDragMergeSelection,
} from '../hooks/useDragMergeSelection';

export interface SelectedLineSpan {
  lineIndex: number;
  startPos: number;
  endPos: number;
}

interface LyricLineRowProps {
  line: LyricLine;
  isActive: boolean;
  currentTime: number;
  syncLevel: SyncLevel;
  showPinyin: boolean;
  showTranslation: boolean;
  enableSweep: boolean;
  selectedWord: string | null;
  selectedSpan?: SelectedLineSpan | null;
  getTokenPinyin: (word: string) => string;
  onSeekLine: (line: LyricLine) => void;
  onSelectToken: (word: string, line: LyricLine, span?: SelectedLineSpan) => void;
  rowRef?: React.Ref<HTMLDivElement>;
}

function formatTime(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return `${mins.toString().padStart(2, '0')}:${rem.toString().padStart(2, '0')}`;
}

export const LyricLineRow: React.FC<LyricLineRowProps> = ({
  line,
  isActive,
  currentTime,
  syncLevel,
  showPinyin,
  showTranslation,
  enableSweep,
  selectedWord,
  selectedSpan,
  getTokenPinyin,
  onSeekLine,
  onSelectToken,
  rowRef,
}) => {
  const scopeId = `line-${line.index}`;
  const {
    tokenBounds,
    dragRange,
    dragPreview,
    suppressNextClickRef,
    startDragPointer,
  } = useDragMergeSelection({
    scopeId,
    tokens: line.tokens,
    enabled: true,
    getTokenPinyin,
    onSelectMerged: (merged, span) => {
      onSelectToken(merged, line, {
        lineIndex: line.index,
        startPos: span.startPos,
        endPos: span.endPos,
      });
    },
  });

  const progress = isActive
    ? getLineSweepProgress(line, currentTime, syncLevel, enableSweep)
    : 0;
  const totalChars = Math.max(1, line.rawText.length);
  const activeCharBoundary = progress * totalChars;

  const activeSpan =
    selectedSpan && selectedSpan.lineIndex === line.index ? selectedSpan : null;
  const highlightMin = dragRange
    ? Math.min(dragRange.startPos, dragRange.endPos)
    : activeSpan
      ? activeSpan.startPos
      : -1;
  const highlightMax = dragRange
    ? Math.max(dragRange.startPos, dragRange.endPos)
    : activeSpan
      ? activeSpan.endPos
      : -1;

  const tokenHighlighted = buildConnectedTokenFlags(tokenBounds, highlightMin, highlightMax);

  return (
    <div
      ref={rowRef}
      className={`group relative overflow-visible rounded-2xl px-3.5 py-3.5 transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
        isActive
          ? 'scale-[1.01] border border-white/[0.1] bg-[#141417]'
          : 'border border-transparent opacity-40 hover:border-white/[0.06] hover:bg-[#141417]/50 hover:opacity-85'
      } ${dragRange ? '!opacity-100 select-none' : ''}`}
    >
      {/* Floating Drag-Merge Preview Pill */}
      {dragPreview && (
        <div className="pointer-events-none absolute -top-3 right-3 z-20 inline-flex items-center gap-2 rounded-full border border-[#22D3EE]/50 bg-[#141417] px-3 py-1 shadow-[0_6px_20px_rgba(0,0,0,0.8)]">
          <span className="font-dotmatrix text-[9px] uppercase tracking-wider text-[#22D3EE]">
            GABUNG
          </span>
          <span className="hanzi-font text-sm font-bold text-[#F8F8FA]">{dragPreview.word}</span>
          {dragPreview.reading && (
            <span className="pinyin-font text-xs font-medium text-[#34D399]">
              {dragPreview.reading}
            </span>
          )}
        </div>
      )}

      {/* Subtle Left-Edge Aurora Dot-Bleed on Active Line */}
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute bottom-2 left-0 top-2 w-1 origin-center rounded-r-full bg-gradient-to-b from-[#22D3EE] via-[#34D399] to-[#A78BFA] shadow-[0_0_12px_rgba(34,211,238,0.65)] transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          isActive ? 'scale-y-100 opacity-100' : 'scale-y-50 opacity-0'
        }`}
      />

      <div className="flex items-start gap-3">
        {syncLevel !== 'unsynced' && (
          <button
            type="button"
            onClick={() => onSeekLine(line)}
            title="Putar dari baris ini"
            className={`oled-pill mt-1 inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 font-dotmatrix text-[11px] ${
              isActive
                ? 'border-[#22D3EE]/40 bg-[#2B2B31] text-[#F8F8FA]'
                : 'border-white/[0.06] bg-[#1D1D22] text-[#9A9AA6] hover:border-white/[0.14] hover:text-[#F8F8FA]'
            }`}
          >
            <Play className="h-2.5 w-2.5 fill-current" />
            {formatTime(line.startTime)}
          </button>
        )}

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-end gap-y-2 leading-snug">
            {tokenBounds.map((item, idx) => {
              const { tok, chars: tokUniChars, charStart: tokenStart, uniStart: tokenUniStart } =
                item;
              const isColHighlighted = tokenHighlighted[idx];
              const leftConnected = idx > 0 && tokenHighlighted[idx - 1];
              const rightConnected = idx < tokenBounds.length - 1 && tokenHighlighted[idx + 1];

              const connectedBoxClass = isColHighlighted
                ? `bg-[#22D3EE]/20 border-t border-t-[#22D3EE]/45 border-b-2 border-b-[#22D3EE] ${
                    !leftConnected
                      ? 'rounded-l-xl border-l border-l-[#22D3EE]/55 pl-1.5'
                      : 'rounded-l-none border-l-0 pl-0.5'
                  } ${
                    !rightConnected
                      ? 'rounded-r-xl border-r border-r-[#22D3EE]/55 pr-1.5'
                      : 'rounded-r-none border-r-0 pr-0.5'
                  }`
                : '';

              if (!tok.isCjk) {
                if (isColHighlighted) {
                  return (
                    <span
                      key={idx}
                      className={`inline-flex flex-col items-center py-1 ${connectedBoxClass}`}
                    >
                      {showPinyin && (
                        <span className="pinyin-font mb-0.5 px-0.5 text-xs font-medium leading-none text-transparent">
                          {'\u00A0'}
                        </span>
                      )}
                      <span className="hanzi-font pb-0.5 text-xl leading-snug sm:text-2xl">
                        {tok.text === ' ' ? '\u00A0' : tok.text}
                      </span>
                    </span>
                  );
                }

                const nonCjkSwept =
                  isActive &&
                  (syncLevel === 'enhanced' || enableSweep) &&
                  tokenStart < activeCharBoundary;
                return (
                  <span
                    key={idx}
                    className={`border-b-2 pb-0.5 text-base transition-colors duration-150 sm:text-lg ${
                      nonCjkSwept
                        ? 'border-[#22D3EE] text-[#FFFFFF]'
                        : 'border-transparent text-[#9A9AA6]'
                    }`}
                  >
                    {tok.text}
                  </span>
                );
              }

              const pinyin = showPinyin ? getTokenPinyin(tok.text) : '';
              const isFallbackSelected = !activeSpan && !dragRange && selectedWord === tok.text;

              return (
                <button
                  key={idx}
                  type="button"
                  onClick={() => {
                    if (suppressNextClickRef.current) return;
                    onSelectToken(tok.text, line, {
                      lineIndex: line.index,
                      startPos: tokenUniStart,
                      endPos: tokenUniStart + tokUniChars.length - 1,
                    });
                  }}
                  style={{ touchAction: 'pan-y' }}
                  className={`inline-flex cursor-pointer select-none flex-col items-center py-1 text-left transition-colors ${
                    isColHighlighted
                      ? connectedBoxClass
                      : isFallbackSelected
                        ? 'rounded-xl border border-[#22D3EE]/55 bg-[#22D3EE]/20 px-1.5'
                        : 'rounded-xl border border-transparent px-0.5 hover:bg-[#1D1D22]'
                  }`}
                >
                  {showPinyin && (
                    <span
                      className={`pinyin-font mb-0.5 px-0.5 text-xs font-medium leading-none ${
                        isColHighlighted || isFallbackSelected
                          ? 'text-[#22D3EE]'
                          : isActive
                            ? 'text-[#9A9AA6]'
                            : 'text-[#5A5A66]'
                      }`}
                    >
                      {pinyin || '\u00A0'}
                    </span>
                  )}
                  <span className="hanzi-font inline-flex text-xl font-medium tracking-wide sm:text-2xl">
                    {tokUniChars.map((ch, cIdx) => {
                      const globalPos = tokenStart + cIdx;
                      const globalUniPos = tokenUniStart + cIdx;
                      const isSwept =
                        isActive &&
                        (syncLevel === 'enhanced' || enableSweep) &&
                        globalPos < activeCharBoundary;

                      return (
                        <span
                          key={cIdx}
                          data-drag-scope={scopeId}
                          data-drag-tok={idx}
                          data-drag-pos={globalUniPos}
                          onPointerDown={(e) => startDragPointer(idx, globalUniPos, e)}
                          className={`inline-block px-0.5 pb-0.5 transition-colors duration-150 ${
                            isColHighlighted || isFallbackSelected
                              ? 'border-b-0 text-[#FFFFFF]'
                              : isSwept
                                ? 'border-b-2 border-[#22D3EE] text-[#FFFFFF]'
                                : isActive
                                  ? 'border-b-2 border-transparent text-[#7C7C8A]'
                                  : 'border-b-2 border-transparent text-[#F8F8FA]'
                          }`}
                        >
                          {ch}
                        </span>
                      );
                    })}
                  </span>
                </button>
              );
            })}
          </div>

          {showTranslation && line.translation && (
            <p
              className={`mt-2 pl-1 text-xs leading-relaxed sm:text-sm ${
                isActive ? 'text-[#9A9AA6]' : 'text-[#5A5A66]'
              }`}
            >
              {line.translation}
            </p>
          )}
        </div>
      </div>
    </div>
  );
};
