import { useCallback, useEffect, useRef, useState } from 'react';

interface ManagedHistoryState {
  __arzManaged: true;
  __arzSentinel?: boolean;
  __arzRoot?: boolean;
  portal: 'wallet' | 'admin';
  tab: string;
}

interface UseBackNavigationOptions<TTab extends string> {
  portal: 'wallet' | 'admin';
  currentTab: TTab;
  rootTab: TTab;
  onTabChange: (tab: TTab) => void;
  /**
   * Optional ordered check for open modals, drawers, or multi-step overlays.
   * Return `true` if a top overlay/sub-view was closed so navigation stays on current tab.
   */
  dismissTopLayer?: () => boolean;
  /** Called if browser history navigated back across portal boundaries. */
  onExternalPopState?: () => void;
  /** Warn extra clearly when user tries to back out mid-transaction. */
  isBusy?: boolean;
  /** Subtle draft indicator in the Android exit snackbar. */
  hasDraft?: boolean;
  /** Optional custom query parameter name (e.g. 'tab' or 'adminTab') */
  queryParam?: string;
  /** Disable window.history mutation when running inside an embedded third-party iframe */
  disabled?: boolean;
}

function buildUrlWithTab(queryParam: string, tab: string, rootTab: string): string {
  if (typeof window === 'undefined') return '/';
  const url = new URL(window.location.href);
  if (tab === rootTab) {
    url.searchParams.delete(queryParam);
  } else {
    url.searchParams.set(queryParam, tab);
  }
  return `${url.pathname}${url.search}${url.hash}`;
}

/**
 * Enterprise Android Hierarchical Back Navigation & Double-Back-to-Exit Guard:
 * 1. Back dismisses active modals/drawers/sub-steps first without leaving the screen.
 * 2. Back walks cleanly through visited in-app tabs down to the root destination.
 * 3. Back at root triggers an Android-style "Press back again to exit" guard (2.5s window)
 *    so a stray edge swipe or hardware back tap never kills the user's wallet or admin session.
 */
export function useBackNavigation<TTab extends string>({
  portal,
  currentTab,
  rootTab,
  onTabChange,
  dismissTopLayer,
  onExternalPopState,
  isBusy = false,
  hasDraft = false,
  queryParam = 'tab',
  disabled = false,
}: UseBackNavigationOptions<TTab>) {
  const [exitPromptMessage, setExitPromptMessage] = useState<string | null>(null);

  const currentTabRef = useRef<TTab>(currentTab);
  currentTabRef.current = currentTab;
  const rootTabRef = useRef<TTab>(rootTab);
  rootTabRef.current = rootTab;
  const portalRef = useRef(portal);
  portalRef.current = portal;

  const onTabChangeRef = useRef(onTabChange);
  onTabChangeRef.current = onTabChange;
  const dismissTopLayerRef = useRef(dismissTopLayer);
  dismissTopLayerRef.current = dismissTopLayer;
  const onExternalPopStateRef = useRef(onExternalPopState);
  onExternalPopStateRef.current = onExternalPopState;
  const isBusyRef = useRef(isBusy);
  isBusyRef.current = isBusy;
  const hasDraftRef = useRef(hasDraft);
  hasDraftRef.current = hasDraft;

  const exitArmedUntilRef = useRef<number>(0);
  const exitTimerRef = useRef<number | null>(null);
  const exitingRef = useRef<boolean>(false);

  const clearExitPrompt = useCallback(() => {
    exitArmedUntilRef.current = 0;
    setExitPromptMessage(null);
    if (exitTimerRef.current !== null) {
      window.clearTimeout(exitTimerRef.current);
      exitTimerRef.current = null;
    }
  }, []);

  const showExitPrompt = useCallback(() => {
    const msg = isBusyRef.current
      ? 'Action in progress — press back again to exit'
      : hasDraftRef.current
        ? 'Draft saved — press back again to exit'
        : 'Press back again to exit';
    setExitPromptMessage(msg);
    exitArmedUntilRef.current = Date.now() + 2600;
    if (exitTimerRef.current !== null) {
      window.clearTimeout(exitTimerRef.current);
    }
    exitTimerRef.current = window.setTimeout(() => {
      exitArmedUntilRef.current = 0;
      setExitPromptMessage(null);
      exitTimerRef.current = null;
    }, 2600);
  }, []);

  // Initialize sentinel buffer beneath current route once on mount (skipped in embedded iframes)
  useEffect(() => {
    if (disabled || typeof window === 'undefined') return;
    const state = window.history.state as Partial<ManagedHistoryState> | null;
    if (!state?.__arzManaged) {
      const rootUrl = buildUrlWithTab(queryParam, rootTabRef.current, rootTabRef.current);
      const curUrl = buildUrlWithTab(queryParam, currentTabRef.current, rootTabRef.current);
      const sentinelState: ManagedHistoryState = {
        __arzManaged: true,
        __arzSentinel: true,
        portal: portalRef.current,
        tab: rootTabRef.current,
      };
      window.history.replaceState(sentinelState, '', rootUrl);
      const activeState: ManagedHistoryState = {
        __arzManaged: true,
        __arzRoot: currentTabRef.current === rootTabRef.current,
        portal: portalRef.current,
        tab: currentTabRef.current,
      };
      window.history.pushState(activeState, '', curUrl);
    }
  }, [disabled, queryParam]);

  useEffect(() => {
    if (disabled || typeof window === 'undefined') return;

    const handlePopState = (event: PopStateEvent) => {
      if (exitingRef.current) {
        return;
      }

      const nextState = event.state as Partial<ManagedHistoryState> | null;

      // Cross-portal transitions handled cleanly (e.g., /admin <-> /)
      if (nextState && nextState.portal && nextState.portal !== portalRef.current) {
        clearExitPrompt();
        onExternalPopStateRef.current?.();
        return;
      }

      // Priority 1: Dismiss modals, drawers, scanner, OTP step, or sub-views first
      if (dismissTopLayerRef.current?.()) {
        clearExitPrompt();
        const restoreState: ManagedHistoryState = {
          __arzManaged: true,
          __arzRoot: currentTabRef.current === rootTabRef.current,
          portal: portalRef.current,
          tab: currentTabRef.current,
        };
        window.history.pushState(
          restoreState,
          '',
          buildUrlWithTab(queryParam, currentTabRef.current, rootTabRef.current)
        );
        return;
      }

      // Priority 2: Hit root sentinel -> guard against accidental Android app close
      if (!nextState || nextState.__arzSentinel) {
        if (Date.now() < exitArmedUntilRef.current) {
          clearExitPrompt();
          exitingRef.current = true;
          window.history.back();
          return;
        }

        const restoreRoot: ManagedHistoryState = {
          __arzManaged: true,
          __arzRoot: true,
          portal: portalRef.current,
          tab: rootTabRef.current,
        };
        window.history.pushState(
          restoreRoot,
          '',
          buildUrlWithTab(queryParam, rootTabRef.current, rootTabRef.current)
        );
        if (currentTabRef.current !== rootTabRef.current) {
          onTabChangeRef.current(rootTabRef.current);
        }
        showExitPrompt();
        return;
      }

      // Priority 3: Intra-app tab history traversal
      if (nextState.__arzManaged && typeof nextState.tab === 'string') {
        clearExitPrompt();
        onTabChangeRef.current(nextState.tab as TTab);
        return;
      }

      onExternalPopStateRef.current?.();
    };

    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
      if (exitTimerRef.current !== null) {
        window.clearTimeout(exitTimerRef.current);
      }
    };
  }, [clearExitPrompt, disabled, queryParam, showExitPrompt]);

  const navigateTab = useCallback(
    (nextTab: TTab) => {
      clearExitPrompt();
      if (nextTab === currentTabRef.current) return;
      onTabChangeRef.current(nextTab);
      if (!disabled && typeof window !== 'undefined') {
        const nextState: ManagedHistoryState = {
          __arzManaged: true,
          __arzRoot: nextTab === rootTabRef.current,
          portal: portalRef.current,
          tab: nextTab,
        };
        window.history.pushState(
          nextState,
          '',
          buildUrlWithTab(queryParam, nextTab, rootTabRef.current)
        );
      }
    },
    [clearExitPrompt, disabled, queryParam]
  );

  const confirmExitNow = useCallback(() => {
    clearExitPrompt();
    if (disabled) return;
    exitingRef.current = true;
    if (typeof window !== 'undefined') {
      if (window.history.length > 2) {
        window.history.go(-2);
      } else {
        window.close();
        window.history.back();
      }
    }
  }, [clearExitPrompt, disabled]);

  return {
    navigateTab,
    exitPromptMessage,
    dismissExitPrompt: clearExitPrompt,
    confirmExitNow,
  };
}
