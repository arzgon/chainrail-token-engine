import { useEffect, useRef } from 'react';

export function readSessionJson<T>(key: string): T | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(key);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export function writeSessionJson(key: string, value: unknown): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota or private mode failures
  }
}

export function removeSessionKey(key: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(key);
  } catch {
    // Ignore storage restrictions
  }
}

export interface LifecycleResumeInfo {
  hiddenDurationMs: number;
  fromBfCache: boolean;
  reason: 'visibility' | 'pageshow' | 'resume' | 'focus';
}

interface UseAndroidLifecycleOptions {
  /** Called synchronously before the OS freezes, minimizes, or hides the page. */
  onBackground?: () => void;
  /** Called when the user returns from background, BFCache, or Android app switcher. */
  onResume?: (info: LifecycleResumeInfo) => void;
  /**
   * Only attach a beforeunload prompt while an active operation is in-flight so
   * Chromium/Android BFCache (Back-Forward Cache) remains eligible the rest of the time.
   */
  protectUnload?: boolean;
}

/**
 * Enterprise Page Lifecycle hook aligned with Chrome/Android WebView & PWA lifecycle:
 * - Preserves state cleanly across `visibilitychange`, `pagehide`, and `freeze`
 * - Resyncs timers & data on `visible`, `pageshow` (BFCache), and `resume`
 * - Keeps BFCache unblocked when no transaction is actively in flight
 */
export function useAndroidLifecycle(options: UseAndroidLifecycleOptions): void {
  const onBackgroundRef = useRef(options.onBackground);
  const onResumeRef = useRef(options.onResume);
  onBackgroundRef.current = options.onBackground;
  onResumeRef.current = options.onResume;

  const isBackgroundedRef = useRef<boolean>(
    typeof document !== 'undefined' ? document.visibilityState === 'hidden' : false
  );
  const hiddenAtRef = useRef<number>(
    typeof document !== 'undefined' && document.visibilityState === 'hidden' ? Date.now() : 0
  );

  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;

    const markBackground = () => {
      if (!isBackgroundedRef.current) {
        isBackgroundedRef.current = true;
        hiddenAtRef.current = Date.now();
      }
      onBackgroundRef.current?.();
    };

    const markResume = (reason: LifecycleResumeInfo['reason'], fromBfCache = false) => {
      const now = Date.now();
      const wasBackgrounded = isBackgroundedRef.current;
      const hiddenDurationMs =
        wasBackgrounded && hiddenAtRef.current > 0 ? Math.max(0, now - hiddenAtRef.current) : 0;
      if (!wasBackgrounded && !fromBfCache) return;
      isBackgroundedRef.current = false;
      hiddenAtRef.current = 0;
      onResumeRef.current?.({
        hiddenDurationMs,
        fromBfCache,
        reason,
      });
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        markBackground();
      } else {
        markResume('visibility', false);
      }
    };

    const handlePageHide = () => {
      markBackground();
    };

    const handlePageShow = (e: PageTransitionEvent) => {
      if (e.persisted || isBackgroundedRef.current) {
        markResume('pageshow', Boolean(e.persisted));
      }
    };

    const handleFreeze = () => {
      markBackground();
    };

    const handleResume = () => {
      markResume('resume', false);
    };

    const handleFocus = () => {
      if (document.visibilityState === 'visible' && isBackgroundedRef.current) {
        markResume('focus', false);
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('pagehide', handlePageHide);
    window.addEventListener('pageshow', handlePageShow);
    document.addEventListener('freeze', handleFreeze);
    document.addEventListener('resume', handleResume);
    window.addEventListener('focus', handleFocus);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('pagehide', handlePageHide);
      window.removeEventListener('pageshow', handlePageShow);
      document.removeEventListener('freeze', handleFreeze);
      document.removeEventListener('resume', handleResume);
      window.removeEventListener('focus', handleFocus);
    };
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || !options.protectUnload) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [options.protectUnload]);
}
