import { useEffect, useRef } from 'react';

interface CadenceHistoryState {
  __cadenceDepth: number;
  __cadenceRoute: string;
  __cadenceOverlayId?: string;
}

interface OverlayEntry {
  id: string;
  depth: number;
  onBack: () => void;
}

const overlayStack: OverlayEntry[] = [];
let listenerAttached = false;
let currentRoute = 'home';
let ignorePopCount = 0;
let seq = 0;
let routePopHandler: ((route: string) => void) | null = null;
let pendingPop: { id: string; depth: number; timer: number } | null = null;

function readState(): Partial<CadenceHistoryState> & Record<string, unknown> {
  if (typeof window === 'undefined') return {};
  const s = window.history.state;
  return s && typeof s === 'object' ? (s as Record<string, unknown>) : {};
}

function getHistoryDepth(): number {
  const s = readState();
  return typeof s.__cadenceDepth === 'number' ? s.__cadenceDepth : 0;
}

function cancelPendingPop(): { id: string; depth: number } | null {
  if (!pendingPop) return null;
  const info = { id: pendingPop.id, depth: pendingPop.depth };
  window.clearTimeout(pendingPop.timer);
  pendingPop = null;
  return info;
}

function handlePopState(e: PopStateEvent) {
  if (typeof window === 'undefined') return;

  if (ignorePopCount > 0) {
    ignorePopCount -= 1;
    return;
  }

  // If a queued programmatic pop hadn't fired yet, clear it since history moved
  cancelPendingPop();

  const state = (e.state && typeof e.state === 'object' ? e.state : {}) as Partial<CadenceHistoryState>;
  const targetDepth = typeof state.__cadenceDepth === 'number' ? state.__cadenceDepth : 0;
  const targetRoute = typeof state.__cadenceRoute === 'string' ? state.__cadenceRoute : 'home';

  // Pop any overlay layers strictly above the destination history depth (LIFO)
  const toClose: OverlayEntry[] = [];
  while (overlayStack.length > 0 && overlayStack[overlayStack.length - 1].depth > targetDepth) {
    const top = overlayStack.pop();
    if (top) toClose.push(top);
  }

  for (const entry of toClose) {
    entry.onBack();
  }

  if (targetRoute !== currentRoute) {
    currentRoute = targetRoute;
    routePopHandler?.(targetRoute);
  }
}

function ensurePopListener() {
  if (typeof window === 'undefined' || listenerAttached) return;
  window.addEventListener('popstate', handlePopState);
  listenerAttached = true;
}

export function initRouteHistory(initialRoute: string) {
  if (typeof window === 'undefined') return;
  ensurePopListener();
  currentRoute = initialRoute;
  const existing = readState();
  if (typeof existing.__cadenceDepth !== 'number') {
    window.history.replaceState(
      {
        ...existing,
        __cadenceDepth: 0,
        __cadenceRoute: initialRoute,
        __cadenceOverlayId: undefined,
      } satisfies CadenceHistoryState,
      ''
    );
  }
}

export function pushRouteHistory(nextRoute: string) {
  if (typeof window === 'undefined') return;
  ensurePopListener();
  if (nextRoute === currentRoute && !pendingPop) return;

  currentRoute = nextRoute;
  const reused = cancelPendingPop();
  const existing = readState();
  const nextDepth = reused ? reused.depth : getHistoryDepth() + 1;
  const nextState: CadenceHistoryState = {
    ...existing,
    __cadenceDepth: nextDepth,
    __cadenceRoute: nextRoute,
    __cadenceOverlayId: undefined,
  };

  if (reused) {
    window.history.replaceState(nextState, '');
  } else {
    window.history.pushState(nextState, '');
  }
}

export function syncRouteWithoutPush(nextRoute: string) {
  if (typeof window === 'undefined') return;
  ensurePopListener();
  currentRoute = nextRoute;
  const existing = readState();
  window.history.replaceState(
    {
      ...existing,
      __cadenceDepth: getHistoryDepth(),
      __cadenceRoute: nextRoute,
      __cadenceOverlayId: existing.__cadenceOverlayId,
    },
    ''
  );
}

export function useRoutePopListener(onPopRoute: (route: string) => void) {
  const cbRef = useRef(onPopRoute);
  cbRef.current = onPopRoute;

  useEffect(() => {
    ensurePopListener();
    routePopHandler = (route) => cbRef.current(route);
    return () => {
      routePopHandler = null;
    };
  }, []);
}

function pushOverlayLayer(id: string, onBack: () => void) {
  if (typeof window === 'undefined') return;
  ensurePopListener();

  const reused = cancelPendingPop();
  const existing = readState();
  const nextDepth = reused ? reused.depth : getHistoryDepth() + 1;
  const nextState: CadenceHistoryState = {
    ...existing,
    __cadenceDepth: nextDepth,
    __cadenceRoute: currentRoute,
    __cadenceOverlayId: id,
  };

  overlayStack.push({ id, depth: nextDepth, onBack });

  if (reused) {
    window.history.replaceState(nextState, '');
  } else {
    window.history.pushState(nextState, '');
  }
}

function removeOverlayLayer(id: string) {
  if (typeof window === 'undefined') return;
  const idx = overlayStack.findIndex((entry) => entry.id === id);
  if (idx === -1) {
    // Already popped by browser/phone Back button — nothing to rewind
    return;
  }

  const [removed] = overlayStack.splice(idx, 1);

  // Only rewind history if this layer is still the active history entry
  if (readState().__cadenceOverlayId === id) {
    cancelPendingPop();
    const timer = window.setTimeout(() => {
      if (pendingPop?.id !== id) return;
      pendingPop = null;
      if (readState().__cadenceOverlayId === id) {
        ignorePopCount += 1;
        window.history.back();
      }
    }, 0);
    pendingPop = { id, depth: removed.depth, timer };
  }
}

/**
 * Registers a mobile/browser Back-button layer while `active` is true.
 * Pressing Back on the phone invokes `onBack` instead of leaving the app.
 */
export function useBackButtonLayer(active: boolean, onBack: () => void, label = 'overlay') {
  const onBackRef = useRef(onBack);
  onBackRef.current = onBack;

  useEffect(() => {
    if (!active) return;
    const id = `${label}_${++seq}`;
    pushOverlayLayer(id, () => onBackRef.current());
    return () => {
      removeOverlayLayer(id);
    };
  }, [active, label]);
}
