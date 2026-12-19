import { useEffect, useMemo, useRef, useState } from 'react';
import { extractMergedDragWord } from '../../core/lyrics/lrcParser';
import type { LyricToken } from '../../core/types';

export interface TokenBound {
  tok: LyricToken;
  tokIdx: number;
  chars: string[];
  charStart: number;
  uniStart: number;
  uniEnd: number;
}

export interface DragSpan {
  startPos: number;
  endPos: number;
}

interface UseDragMergeSelectionOptions {
  scopeId: string;
  tokens: LyricToken[];
  enabled: boolean;
  getTokenPinyin?: (word: string) => string;
  onSelectMerged: (word: string, span: DragSpan) => void;
}

export function buildConnectedTokenFlags(
  tokenBounds: TokenBound[],
  highlightMin: number,
  highlightMax: number
): boolean[] {
  return tokenBounds.map((item) => {
    if (highlightMin < 0) return false;
    if (item.tok.isCjk) {
      return item.uniStart <= highlightMax && item.uniEnd >= highlightMin;
    }
    // Bridge inline whitespace between highlighted script columns seamlessly
    return (
      item.uniStart > highlightMin &&
      item.uniEnd < highlightMax &&
      !item.tok.text.includes('\n') &&
      item.tok.text.trim() === ''
    );
  });
}

/**
 * Shared horizontal pointer/touch drag-to-merge selection hook.
 * Snaps seamlessly across adjacent learnable tokens so users can combine characters
 * and look up unified phrase meanings in both Song Studio and Flashcard Review.
 */
export function useDragMergeSelection({
  scopeId,
  tokens,
  enabled,
  getTokenPinyin,
  onSelectMerged,
}: UseDragMergeSelectionOptions) {
  const tokenBounds = useMemo<TokenBound[]>(() => {
    let charPos = 0;
    let uniPos = 0;
    return tokens.map((tok, tokIdx) => {
      const chars = Array.from(tok.text);
      const item: TokenBound = {
        tok,
        tokIdx,
        chars,
        charStart: charPos,
        uniStart: uniPos,
        uniEnd: uniPos + chars.length - 1,
      };
      charPos += tok.text.length;
      uniPos += chars.length;
      return item;
    });
  }, [tokens]);

  const tokenBoundsRef = useRef(tokenBounds);
  tokenBoundsRef.current = tokenBounds;

  const tokensRef = useRef(tokens);
  tokensRef.current = tokens;

  const scopeRef = useRef(scopeId);
  scopeRef.current = scopeId;

  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;

  const onSelectRef = useRef(onSelectMerged);
  onSelectRef.current = onSelectMerged;

  const [dragRange, setDragRange] = useState<DragSpan | null>(null);
  const dragRangeRef = useRef<DragSpan | null>(null);
  const dragOriginRef = useRef<{
    startPos: number;
    startTokIdx: number;
    startX: number;
    startY: number;
    isTouch: boolean;
    active: boolean;
  } | null>(null);
  const suppressNextClickRef = useRef(false);

  // Clear active drag if disabled or token list swaps (e.g. moving to next flashcard)
  useEffect(() => {
    if (!enabled) {
      dragOriginRef.current = null;
      dragRangeRef.current = null;
      setDragRange(null);
    }
  }, [enabled, scopeId, tokens]);

  useEffect(() => {
    const resolveFullColumnSpan = (startTokIdx: number, hitTokIdx: number): DragSpan => {
      const bounds = tokenBoundsRef.current;
      const minIdx = Math.max(0, Math.min(startTokIdx, hitTokIdx));
      const maxIdx = Math.min(bounds.length - 1, Math.max(startTokIdx, hitTokIdx));
      return {
        startPos: bounds[minIdx]?.uniStart ?? 0,
        endPos: bounds[maxIdx]?.uniEnd ?? 0,
      };
    };

    const handlePointerMove = (e: PointerEvent) => {
      if (!enabledRef.current) return;
      const origin = dragOriginRef.current;
      if (!origin) return;

      const dx = e.clientX - origin.startX;
      const dy = e.clientY - origin.startY;

      // On touch screens, yield immediately to vertical scrolling
      if (origin.isTouch && !origin.active) {
        if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx) * 1.15) {
          dragOriginRef.current = null;
          dragRangeRef.current = null;
          setDragRange(null);
          return;
        }
      }

      const hit = document
        .elementFromPoint(e.clientX, e.clientY)
        ?.closest<HTMLElement>('[data-drag-pos]');
      if (!hit || hit.dataset.dragScope !== scopeRef.current) return;

      const hitPos = Number(hit.dataset.dragPos);
      const hitTokIdx = Number(hit.dataset.dragTok);
      if (Number.isNaN(hitPos) || Number.isNaN(hitTokIdx)) return;

      // Enter drag-merge mode once pointer crosses to another character
      if (!origin.active && hitPos === origin.startPos) return;

      origin.active = true;
      const nextRange = resolveFullColumnSpan(origin.startTokIdx, hitTokIdx);
      dragRangeRef.current = nextRange;
      setDragRange(nextRange);
    };

    const finishDrag = () => {
      const origin = dragOriginRef.current;
      const range = dragRangeRef.current;
      dragOriginRef.current = null;
      dragRangeRef.current = null;
      setDragRange(null);

      if (!enabledRef.current || !origin?.active || !range) return;

      const merged = extractMergedDragWord(
        tokensRef.current,
        range.startPos,
        range.endPos
      );
      if (!merged) return;

      suppressNextClickRef.current = true;
      window.setTimeout(() => {
        suppressNextClickRef.current = false;
      }, 150);

      const minPos = Math.min(range.startPos, range.endPos);
      const maxPos = Math.max(range.startPos, range.endPos);
      onSelectRef.current(merged, { startPos: minPos, endPos: maxPos });
    };

    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    window.addEventListener('pointerup', finishDrag);
    window.addEventListener('pointercancel', finishDrag);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', finishDrag);
      window.removeEventListener('pointercancel', finishDrag);
    };
  }, []);

  const dragPreview = useMemo(() => {
    if (!dragRange) return null;
    const word = extractMergedDragWord(tokens, dragRange.startPos, dragRange.endPos);
    if (!word) return null;
    const reading = getTokenPinyin ? getTokenPinyin(word) : '';
    return { word, reading };
  }, [dragRange, tokens, getTokenPinyin]);

  const startDragPointer = (
    startTokIdx: number,
    startPos: number,
    e: React.PointerEvent
  ) => {
    if (!enabledRef.current) return;
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    dragOriginRef.current = {
      startPos,
      startTokIdx,
      startX: e.clientX,
      startY: e.clientY,
      isTouch: e.pointerType === 'touch',
      active: false,
    };
  };

  return {
    tokenBounds,
    dragRange,
    dragPreview,
    suppressNextClickRef,
    startDragPointer,
  };
}
