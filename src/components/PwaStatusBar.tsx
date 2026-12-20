import React, { useState } from 'react';
import { Download, WifiOff, CheckCircle2, X } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';

export const PWAInstallButton: React.FC<{ compact?: boolean }> = ({ compact = false }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        className={`inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white font-medium text-slate-800 hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap ${
          compact ? 'min-h-[36px] px-2.5 text-xs' : 'w-full min-h-[40px] px-3 py-2 text-xs'
        }`}
      >
        <Download className="w-3.5 h-3.5 shrink-0" />
        <span>Install App</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className={`inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white font-medium text-slate-800 hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap ${
            compact ? 'min-h-[36px] px-2.5 text-xs' : 'w-full min-h-[40px] px-3 py-2 text-xs'
          }`}
        >
          <Download className="w-3.5 h-3.5 shrink-0" />
          <span>Add App</span>
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4">
            <div className="w-full max-w-sm rounded-2xl bg-white border border-slate-200 p-6 shadow-xl space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-base font-semibold text-slate-900">Install on iPhone / iPad</h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
                  aria-label="Close install guide"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                1. Tap the <strong>Share</strong> icon in Safari&apos;s toolbar.<br />
                2. Scroll down and tap <strong>Add to Home Screen</strong> so your session and navigation persist like a native app.
              </p>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="w-full min-h-[44px] rounded-xl bg-slate-900 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer"
              >
                Got it
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};

export const OfflineIndicator: React.FC<{ onReconnect?: () => void }> = ({ onReconnect }) => {
  const { isOnline, justReconnected } = useOnlineStatus(onReconnect);

  if (isOnline && !justReconnected) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className={`fixed top-16 sm:top-20 left-1/2 -translate-x-1/2 z-40 flex items-center gap-2 rounded-full px-3.5 py-1.5 text-xs font-medium shadow-md border ${
        isOnline
          ? 'bg-emerald-900 text-white border-emerald-700'
          : 'bg-amber-600 text-white border-amber-500'
      }`}
    >
      {isOnline ? (
        <>
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          <span>Back online · Synced state</span>
        </>
      ) : (
        <>
          <WifiOff className="w-3.5 h-3.5 shrink-0" />
          <span>Offline · Session &amp; drafts preserved</span>
        </>
      )}
    </div>
  );
};

interface BackExitToastProps {
  message: string | null;
  hasBottomNav?: boolean;
  onStay: () => void;
  onExit: () => void;
}

export const BackExitToast: React.FC<BackExitToastProps> = ({
  message,
  hasBottomNav = false,
  onStay,
  onExit,
}) => {
  if (!message) return null;

  return (
    <div
      role="alert"
      aria-live="assertive"
      className={`fixed inset-x-0 z-50 flex justify-center px-4 pointer-events-none ${
        hasBottomNav ? 'bottom-20 md:bottom-6' : 'bottom-5'
      }`}
    >
      <div className="pointer-events-auto flex items-center justify-between gap-3 max-w-sm w-full bg-slate-900 text-white text-xs rounded-xl px-4 py-3 shadow-xl border border-slate-700">
        <span className="font-medium leading-snug">{message}</span>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onStay}
            className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-medium cursor-pointer"
          >
            Stay
          </button>
          <button
            type="button"
            onClick={onExit}
            className="px-2.5 py-1.5 rounded-lg bg-white text-slate-900 hover:bg-slate-100 font-semibold cursor-pointer"
          >
            Exit
          </button>
        </div>
      </div>
    </div>
  );
};
