import React, { useMemo, useState } from 'react';
import { Play } from 'lucide-react';
import {
  computeAeriCharFrame,
  computeLineCharTimings,
  getAeriClockTime,
  getAeriDepthStyle,
} from '../../core/lyrics/aeriAnimation';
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
  isPlaying?: boolean;
  distanceFromActive?: number;
  focusMode?: boolean;
  immersive?: boolean;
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
  isPlaying = false,
  distanceFromActive,
  focusMode = false,
  immersive = false,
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
  const [hovered, setHovered] = useState(false);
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

  const charSlots = useMemo(
    () => computeLineCharTimings(line, syncLevel),
    [line, syncLevel]
  );

  const aeriClock = getAeriClockTime(currentTime, syncLevel);
  const waveActive = isActive && syncLevel !== 'unsynced' && (syncLevel === 'enhanced' || enableSweep);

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

  const effectiveDistance = distanceFromActive ?? (isActive ? 0 : 1);
  const keepSharp = focusMode || hovered || Boolean(dragRange) || Boolean(activeSpan);
  const depth = getAeriDepthStyle(effectiveDistance, isPlaying, keepSharp);

  // Build full-line reading string for the frosted pill beneath Hanzi/Kanji in immersive mode
  const fullLineReading = useMemo(() => {
    if (!immersive || !showPinyin) return '';
    return line.tokens
      .map((t) => (t.isCjk ? getTokenPinyin(t.text).trim() : ''))
      .filter(Boolean)
      .join(' ');
  }, [immersive, showPinyin, line.tokens, getTokenPinyin]);

  if (immersive) {
    return (
      <div
        ref={rowRef}
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
        onClick={(e) => {
          // Clicking empty space on an inactive line jumps straight to that line (Apple Music / Aeri feel)
          if (e.target === e.currentTarget && syncLevel !== 'unsynced') {
            onSeekLine(line);
          }
        }}
        style={
          focusMode
            ? undefined
            : {
                opacity: dragRange ? 1 : isActive ? 1 : Math.max(0.28, depth.opacity),
                filter: depth.blurPx > 0 ? `blur(${Math.min(1.6, depth.blurPx).toFixed(2)}px)` : undefined,
                transform: `scale(${dragRange ? 1 : isActive ? 1 : Math.max(0.95, depth.scale)})`,
                transformOrigin: 'left center',
              }
        }
        className={`group relative overflow-visible rounded-2xl px-2 py-3.5 transition-[transform,opacity,filter,background-color] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] sm:px-3 sm:py-4 ${
          !isActive && syncLevel !== 'unsynced' ? 'cursor-pointer hover:bg-white/[0.04]' : ''
        } ${dragRange ? '!opacity-100 select-none' : ''}`}
      >
        {dragPreview && (
          <div className="pointer-events-none absolute -top-3 right-3 z-20 inline-flex items-center gap-2 rounded-xl border border-[#22D3EE]/55 bg-[#141417]/95 px-3 py-1 shadow-[0_8px_24px_rgba(0,0,0,0.85)] backdrop-blur-md">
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

        {/* Oversized Left-Aligned Hanzi / Kanji Row */}
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget && syncLevel !== 'unsynced') {
              onSeekLine(line);
            }
          }}
          className="flex flex-wrap items-baseline gap-y-1.5 leading-[1.22]"
        >
          {tokenBounds.map((item, idx) => {
            const { tok, chars: tokUniChars, uniStart: tokenUniStart } = item;
            const isColHighlighted = tokenHighlighted[idx];
            const leftConnected = idx > 0 && tokenHighlighted[idx - 1];
            const rightConnected = idx < tokenBounds.length - 1 && tokenHighlighted[idx + 1];

            const connectedBoxClass = isColHighlighted
              ? `bg-[#22D3EE]/25 border-t border-t-[#22D3EE]/55 border-b-2 border-b-[#22D3EE] ${
                  !leftConnected
                    ? 'rounded-l-xl border-l border-l-[#22D3EE]/60 pl-1.5'
                    : 'rounded-l-none border-l-0 pl-0.5'
                } ${
                  !rightConnected
                    ? 'rounded-r-xl border-r border-r-[#22D3EE]/60 pr-1.5'
                    : 'rounded-r-none border-r-0 pr-0.5'
                }`
              : '';

            if (!tok.isCjk) {
              return (
                <span
                  key={idx}
                  className={`inline-flex items-baseline font-bold tracking-tight ${
                    isColHighlighted ? connectedBoxClass : ''
                  } ${
                    isActive
                      ? 'text-2xl text-white sm:text-3xl lg:text-[36px]'
                      : 'text-xl text-white/45 sm:text-2xl lg:text-[30px]'
                  }`}
                >
                  {tokUniChars.map((ch, cIdx) => {
                    const slot = charSlots[tokenUniStart + cIdx];
                    const frame =
                      waveActive && slot
                        ? computeAeriCharFrame({
                            clockTime: aeriClock,
                            slot,
                            isActiveLine: true,
                            enableWave: enableSweep,
                            lineEndTime: line.hasExplicitEnd ? line.endTime : undefined,
                          })
                        : null;

                    if (!frame || frame.fill <= 0.005) {
                      return (
                        <span key={cIdx} className={isActive ? 'text-white/40' : 'text-white/45'}>
                          {ch === ' ' ? '\u00A0' : ch}
                        </span>
                      );
                    }

                    const solidPct = Math.max(0, Math.round((frame.fill - 0.14) * 100));
                    const edgePct = Math.min(100, Math.round((frame.fill + 0.12) * 100));
                    const liftStyle =
                      frame.liftEm > 0.002 || frame.scale !== 1
                        ? `translate3d(0, ${(-frame.liftEm).toFixed(4)}em, 0) scale(${frame.scale.toFixed(4)})`
                        : undefined;
                    const glowFilter =
                      frame.glowAlpha > 0.02
                        ? `drop-shadow(0 0 ${frame.glowPx.toFixed(1)}px rgba(255,255,255,${(frame.glowAlpha * 0.7).toFixed(2)}))`
                        : undefined;

                    return (
                      <span
                        key={cIdx}
                        style={{ transform: liftStyle }}
                        className="relative inline-block will-change-transform"
                      >
                        <span className="text-white/35">{ch === ' ' ? '\u00A0' : ch}</span>
                        <span
                          aria-hidden="true"
                          style={{
                            filter: glowFilter,
                            ...(frame.fill < 0.995
                              ? {
                                  WebkitMaskImage: `linear-gradient(90deg, #000 ${solidPct}%, transparent ${edgePct}%)`,
                                  maskImage: `linear-gradient(90deg, #000 ${solidPct}%, transparent ${edgePct}%)`,
                                }
                              : {}),
                          }}
                          className="pointer-events-none absolute inset-0 text-white"
                        >
                          {ch === ' ' ? '\u00A0' : ch}
                        </span>
                      </span>
                    );
                  })}
                </span>
              );
            }

            const isFallbackSelected = !activeSpan && !dragRange && selectedWord === tok.text;

            return (
              <button
                key={idx}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  if (suppressNextClickRef.current) return;
                  onSelectToken(tok.text, line, {
                    lineIndex: line.index,
                    startPos: tokenUniStart,
                    endPos: tokenUniStart + tokUniChars.length - 1,
                  });
                }}
                style={{ touchAction: 'pan-y' }}
                className={`hanzi-font inline-flex cursor-pointer select-none items-baseline font-bold tracking-tight transition-colors ${
                  isColHighlighted
                    ? connectedBoxClass
                    : isFallbackSelected
                      ? 'rounded-xl border border-[#22D3EE]/55 bg-[#22D3EE]/25 px-1'
                      : 'rounded-xl border border-transparent hover:bg-white/[0.1]'
                } ${
                  isActive
                    ? 'text-[28px] sm:text-[36px] lg:text-[42px]'
                    : 'text-[22px] sm:text-[28px] lg:text-[32px]'
                }`}
              >
                {tokUniChars.map((ch, cIdx) => {
                  const globalUniPos = tokenUniStart + cIdx;
                  const slot = charSlots[globalUniPos];
                  const isSelectedChar = isColHighlighted || isFallbackSelected;

                  const frame =
                    !isSelectedChar && waveActive && slot
                      ? computeAeriCharFrame({
                          clockTime: aeriClock,
                          slot,
                          isActiveLine: true,
                          enableWave: enableSweep,
                          lineEndTime: line.hasExplicitEnd ? line.endTime : undefined,
                        })
                      : null;

                  const hasLitOverlay = Boolean(frame && frame.fill > 0.005);
                  const liftStyle =
                    frame && (frame.liftEm > 0.002 || frame.scale !== 1)
                      ? `translate3d(0, ${(-frame.liftEm).toFixed(4)}em, 0) scale(${frame.scale.toFixed(4)})`
                      : undefined;

                  const solidPct = frame ? Math.max(0, Math.round((frame.fill - 0.14) * 100)) : 0;
                  const edgePct = frame ? Math.min(100, Math.round((frame.fill + 0.12) * 100)) : 0;
                  const glowFilter =
                    frame && frame.glowAlpha > 0.02
                      ? `drop-shadow(0 0 ${frame.glowPx.toFixed(1)}px rgba(255,255,255,${(frame.glowAlpha * 0.78).toFixed(2)}))`
                      : undefined;

                  return (
                    <span
                      key={cIdx}
                      data-drag-scope={scopeId}
                      data-drag-tok={idx}
                      data-drag-pos={globalUniPos}
                      onPointerDown={(e) => startDragPointer(idx, globalUniPos, e)}
                      style={{ transform: liftStyle }}
                      className={`relative inline-block px-[1px] will-change-transform ${
                        isSelectedChar
                          ? 'text-white'
                          : waveActive
                            ? 'text-white/35'
                            : isActive
                              ? 'text-white'
                              : 'text-white/45 group-hover:text-white/75'
                      }`}
                    >
                      {ch}
                      {hasLitOverlay && frame && (
                        <span
                          aria-hidden="true"
                          style={{
                            filter: glowFilter,
                            ...(frame.fill < 0.995
                              ? {
                                  WebkitMaskImage: `linear-gradient(90deg, #000 ${solidPct}%, transparent ${edgePct}%)`,
                                  maskImage: `linear-gradient(90deg, #000 ${solidPct}%, transparent ${edgePct}%)`,
                                }
                              : {}),
                          }}
                          className="pointer-events-none absolute inset-0 inline-block px-[1px] text-white"
                        >
                          {ch}
                        </span>
                      )}
                    </span>
                  );
                })}
              </button>
            );
          })}
        </div>

        {/* Frosted Translucent Reading Pill (Pinyin / Romaji) matching Apple Music / Better Lyrics */}
        {showPinyin && fullLineReading && (
          <div className="mt-2.5">
            <span
              className={`pinyin-font inline-block rounded-xl px-3 py-1 text-sm font-semibold leading-snug tracking-wide transition-colors duration-300 sm:px-3.5 sm:py-1.5 sm:text-base ${
                isActive
                  ? 'bg-white/[0.14] text-white/95 shadow-[inset_0_1px_0_rgba(255,255,255,0.12)] backdrop-blur-md'
                  : 'border border-white/[0.08] bg-white/[0.04] text-white/40 group-hover:text-white/65'
              }`}
            >
              {fullLineReading}
            </span>
          </div>
        )}

        {/* Crisp Bahasa Indonesia Translation */}
        {showTranslation && line.translation && (
          <p
            onClick={() => {
              if (!isActive && syncLevel !== 'unsynced') onSeekLine(line);
            }}
            className={`mt-2 leading-relaxed transition-colors duration-300 ${
              isActive
                ? 'text-base font-semibold text-white/82 sm:text-lg lg:text-xl'
                : 'text-sm font-medium text-white/38 group-hover:text-white/65 sm:text-base'
            }`}
          >
            {line.translation}
          </p>
        )}
      </div>
    );
  }

  return (
    <div
      ref={rowRef}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      style={
        focusMode
          ? undefined
          : {
              opacity: dragRange ? 1 : depth.opacity,
              filter: depth.blurPx > 0 ? `blur(${depth.blurPx}px)` : undefined,
              transform: `scale(${dragRange ? 1 : depth.scale})`,
              transformOrigin: 'left center',
            }
      }
      className={`group relative overflow-visible rounded-2xl px-3 py-3 transition-[transform,opacity,filter,background-color,border-color] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] sm:px-4 sm:py-3.5 ${
        isActive
          ? 'border border-white/[0.09] bg-[#141417]/90'
          : 'border border-transparent hover:border-white/[0.06] hover:bg-[#141417]/45'
      } ${dragRange ? '!opacity-100 select-none' : ''}`}
    >
      {/* Floating Drag-Merge Preview Pill */}
      {dragPreview && (
        <div className="pointer-events-none absolute -top-3 right-3 z-20 inline-flex items-center gap-2 rounded-xl border border-[#22D3EE]/55 bg-[#141417] px-3 py-1 shadow-[0_8px_24px_rgba(0,0,0,0.85)]">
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

      {/* Aeri-style vertical luminous marker beside active line */}
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute bottom-3 left-0 top-3 w-[3px] origin-center rounded-r-full bg-gradient-to-b from-[#22D3EE] via-[#34D399] to-[#A78BFA] shadow-[0_0_12px_rgba(34,211,238,0.6)] transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          isActive ? 'scale-y-100 opacity-100' : 'scale-y-50 opacity-0'
        }`}
      />

      <div className="flex items-start gap-2.5 sm:gap-3">
        {syncLevel !== 'unsynced' && !focusMode && (
          <button
            type="button"
            onClick={() => onSeekLine(line)}
            title="Putar dari baris ini"
            className={`mt-1.5 inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-lg border px-2 py-0.5 font-dotmatrix text-[10px] transition-colors ${
              isActive
                ? 'border-[#22D3EE]/40 bg-[#22D3EE]/12 text-[#22D3EE]'
                : 'border-white/[0.06] bg-[#1D1D22] text-[#9A9AA6] hover:border-white/[0.16] hover:text-[#F8F8FA]'
            }`}
          >
            <Play className="h-2.5 w-2.5 fill-current" />
            {formatTime(line.startTime)}
          </button>
        )}

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-end gap-y-2 leading-snug">
            {tokenBounds.map((item, idx) => {
              const { tok, chars: tokUniChars, uniStart: tokenUniStart } = item;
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
                      <span
                        className={`hanzi-font pb-0.5 leading-snug ${
                          focusMode ? 'text-2xl sm:text-[26px]' : 'text-xl sm:text-2xl'
                        }`}
                      >
                        {tok.text === ' ' ? '\u00A0' : tok.text}
                      </span>
                    </span>
                  );
                }

                return (
                  <span
                    key={idx}
                    className={`inline-flex items-baseline pb-0.5 font-medium ${
                      focusMode ? 'text-lg sm:text-xl' : 'text-base sm:text-lg'
                    }`}
                  >
                    {tokUniChars.map((ch, cIdx) => {
                      const slot = charSlots[tokenUniStart + cIdx];
                      const frame =
                        waveActive && slot
                          ? computeAeriCharFrame({
                              clockTime: aeriClock,
                              slot,
                              isActiveLine: true,
                              enableWave: enableSweep,
                              lineEndTime: line.hasExplicitEnd ? line.endTime : undefined,
                            })
                          : null;

                      if (!frame || frame.fill <= 0.005) {
                        return (
                          <span
                            key={cIdx}
                            className={isActive ? 'text-white/35' : 'text-[#9A9AA6]'}
                          >
                            {ch === ' ' ? '\u00A0' : ch}
                          </span>
                        );
                      }

                      const solidPct = Math.max(0, Math.round((frame.fill - 0.14) * 100));
                      const edgePct = Math.min(100, Math.round((frame.fill + 0.12) * 100));
                      const liftStyle =
                        frame.liftEm > 0.002 || frame.scale !== 1
                          ? `translate3d(0, ${(-frame.liftEm).toFixed(4)}em, 0) scale(${frame.scale.toFixed(4)})`
                          : undefined;
                      const glowFilter =
                        frame.glowAlpha > 0.02
                          ? `drop-shadow(0 0 ${frame.glowPx.toFixed(1)}px rgba(255,255,255,${(frame.glowAlpha * 0.65).toFixed(2)}))`
                          : undefined;

                      return (
                        <span
                          key={cIdx}
                          style={{ transform: liftStyle }}
                          className="relative inline-block will-change-transform"
                        >
                          <span className="text-white/35">{ch === ' ' ? '\u00A0' : ch}</span>
                          <span
                            aria-hidden="true"
                            style={{
                              filter: glowFilter,
                              ...(frame.fill < 0.995
                                ? {
                                    WebkitMaskImage: `linear-gradient(90deg, #000 ${solidPct}%, transparent ${edgePct}%)`,
                                    maskImage: `linear-gradient(90deg, #000 ${solidPct}%, transparent ${edgePct}%)`,
                                  }
                                : {}),
                            }}
                            className="pointer-events-none absolute inset-0 text-white"
                          >
                            {ch === ' ' ? '\u00A0' : ch}
                          </span>
                        </span>
                      );
                    })}
                  </span>
                );
              }

              const pinyin = showPinyin ? getTokenPinyin(tok.text) : '';
              const isFallbackSelected = !activeSpan && !dragRange && selectedWord === tok.text;

              // Check if token has started lighting up so its Pinyin/Romaji brightens cleanly with the voice
              const firstSlot = charSlots[tokenUniStart];
              const tokenLit =
                waveActive && firstSlot
                  ? computeAeriCharFrame({
                      clockTime: aeriClock,
                      slot: firstSlot,
                      isActiveLine: true,
                      enableWave: false,
                      lineEndTime: line.hasExplicitEnd ? line.endTime : undefined,
                    }).fill > 0.25
                  : false;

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
                        : 'rounded-xl border border-transparent px-0.5 hover:bg-white/[0.05]'
                  }`}
                >
                  {showPinyin && (
                    <span
                      className={`pinyin-font mb-0.5 px-0.5 text-xs font-medium leading-none transition-colors duration-200 ${
                        isColHighlighted || isFallbackSelected
                          ? 'text-[#22D3EE]'
                          : tokenLit
                            ? 'text-[#A5F3FC]'
                            : isActive
                              ? 'text-white/45'
                              : 'text-[#5A5A66]'
                      }`}
                    >
                      {pinyin || '\u00A0'}
                    </span>
                  )}
                  <span
                    className={`hanzi-font inline-flex font-semibold tracking-wide ${
                      focusMode
                        ? 'text-2xl sm:text-[28px]'
                        : isActive
                          ? 'text-xl sm:text-[25px]'
                          : 'text-xl sm:text-2xl'
                    }`}
                  >
                    {tokUniChars.map((ch, cIdx) => {
                      const globalUniPos = tokenUniStart + cIdx;
                      const slot = charSlots[globalUniPos];
                      const isSelectedChar = isColHighlighted || isFallbackSelected;

                      const frame =
                        !isSelectedChar && waveActive && slot
                          ? computeAeriCharFrame({
                              clockTime: aeriClock,
                              slot,
                              isActiveLine: true,
                              enableWave: enableSweep,
                              lineEndTime: line.hasExplicitEnd ? line.endTime : undefined,
                            })
                          : null;

                      const hasLitOverlay = Boolean(frame && frame.fill > 0.005);
                      const liftStyle =
                        frame && (frame.liftEm > 0.002 || frame.scale !== 1)
                          ? `translate3d(0, ${(-frame.liftEm).toFixed(4)}em, 0) scale(${frame.scale.toFixed(4)})`
                          : undefined;

                      const solidPct = frame
                        ? Math.max(0, Math.round((frame.fill - 0.14) * 100))
                        : 0;
                      const edgePct = frame
                        ? Math.min(100, Math.round((frame.fill + 0.12) * 100))
                        : 0;

                      const glowFilter =
                        frame && frame.glowAlpha > 0.02
                          ? `drop-shadow(0 0 ${frame.glowPx.toFixed(1)}px rgba(255,255,255,${(
                              frame.glowAlpha * 0.72
                            ).toFixed(2)})) drop-shadow(0 0 ${(frame.glowPx * 1.45).toFixed(
                              1
                            )}px rgba(34,211,238,${(frame.glowAlpha * 0.34).toFixed(2)}))`
                          : undefined;

                      return (
                        <span
                          key={cIdx}
                          data-drag-scope={scopeId}
                          data-drag-tok={idx}
                          data-drag-pos={globalUniPos}
                          onPointerDown={(e) => startDragPointer(idx, globalUniPos, e)}
                          style={{ transform: liftStyle }}
                          className={`relative inline-block px-0.5 pb-0.5 will-change-transform ${
                            isSelectedChar
                              ? 'text-[#FFFFFF]'
                              : waveActive
                                ? 'text-white/32'
                                : isActive
                                  ? 'text-[#FFFFFF]'
                                  : 'text-[#F8F8FA]'
                          }`}
                        >
                          {ch}
                          {hasLitOverlay && frame && (
                            <span
                              aria-hidden="true"
                              style={{
                                filter: glowFilter,
                                ...(frame.fill < 0.995
                                  ? {
                                      WebkitMaskImage: `linear-gradient(90deg, #000 ${solidPct}%, transparent ${edgePct}%)`,
                                      maskImage: `linear-gradient(90deg, #000 ${solidPct}%, transparent ${edgePct}%)`,
                                    }
                                  : {}),
                              }}
                              className="pointer-events-none absolute inset-0 inline-block px-0.5 pb-0.5 text-[#FFFFFF]"
                            >
                              {ch}
                            </span>
                          )}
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
              className={`mt-2 pl-0.5 leading-relaxed transition-colors duration-300 ${
                focusMode ? 'text-xs sm:text-sm' : 'text-xs sm:text-sm'
              } ${isActive ? 'text-[#A1A1AE]' : 'text-[#5A5A66]'}`}
            >
              {line.translation}
            </p>
          )}
        </div>
      </div>
    </div>
  );
};
