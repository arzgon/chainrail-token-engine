import React, { useEffect, useRef, useState } from 'react';
import { ethers } from 'ethers';
import {
  ArrowDownUp,
  Send,
  Wallet,
  Copy,
  Check,
  ShieldCheck,
  KeyRound,
  Eye,
  EyeOff,
  LogOut,
  QrCode,
  ScanLine,
  History,
  RefreshCw,
  ExternalLink,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import {
  api,
  ApiError,
  getWalletSessionToken,
  setWalletSessionToken,
  type PublicPortalSnapshot,
} from '../api';
import {
  readSessionJson,
  removeSessionKey,
  useAndroidLifecycle,
  writeSessionJson,
} from '../hooks/useAndroidLifecycle';
import { useBackNavigation } from '../hooks/useBackNavigation';
import { BackExitToast, OfflineIndicator, PWAInstallButton } from './PwaStatusBar';
import type { PortfolioAssetItem, SmartWalletAccount, UserPortfolioSummary } from '../types';
import { ChainIcon, shortHex } from './ChainIcon';
import {
  buildPaymentQrUri,
  QrCodeDisplay,
  QrScannerModal,
  type ParsedQrPayload,
} from './QrComponents';
import { getAddressExplorerUrl, getTxExplorerUrl, isAddressValidForVm } from '../utils/explorer';

interface UserWalletPortalProps {
  initialTenantId?: string;
}

type WalletTab = 'overview' | 'swap' | 'send' | 'receive' | 'activity' | 'security';
const VALID_WALLET_TABS: readonly WalletTab[] = [
  'overview',
  'swap',
  'send',
  'receive',
  'activity',
  'security',
];

const WALLET_ACTIVITY_STORAGE_KEY = 'arzrail_wallet_activity_v1';

interface WalletActivityDraft {
  tenantId?: string;
  selectedTokenId?: string;
  activeWalletId?: string;
  tab?: WalletTab;
  assetViewMode?: 'assets' | 'networks';
  hideBalances?: boolean;
  hideZeroBalances?: boolean;
  assetSearch?: string;
  email?: string;
  authMethod?: 'email' | 'passkey' | 'browser-wallet';
  otpRequested?: boolean;
  otpCode?: string;
  swapUsdc?: string;
  sendTo?: string;
  sendAmount?: string;
  receiveRequestAmount?: string;
  clientSecretKey?: string | null;
  scrollY?: number;
  savedAt?: number;
}

function resolveInitialWalletTab(draftTab?: WalletTab): WalletTab {
  if (typeof window !== 'undefined') {
    const t = new URLSearchParams(window.location.search).get('tab');
    if (t && VALID_WALLET_TABS.includes(t as WalletTab)) {
      return t as WalletTab;
    }
  }
  if (draftTab && VALID_WALLET_TABS.includes(draftTab)) {
    return draftTab;
  }
  return 'overview';
}

const INPUT_CLASS =
  'w-full min-h-[44px] px-3.5 py-2 text-base sm:text-sm border border-slate-300 rounded-lg bg-white text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600 transition-colors';

function formatUsd(val: number): string {
  return `$${val.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function formatUnitPrice(val: number): string {
  if (val <= 0) return 'Unpriced';
  if (val < 0.01) return `$${val.toFixed(5)}`;
  if (val < 1) return `$${val.toFixed(4)}`;
  return `$${val.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function bufToBase64Url(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToBuf(b64u: string): ArrayBuffer {
  const clean = b64u.replace(/-/g, '+').replace(/_/g, '/');
  const padded = clean + '='.repeat((4 - (clean.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}

interface OtpTimingEntry {
  resendUntil: number;
  expiresAt: number | null;
}

const OTP_TIMERS_STORAGE_KEY = 'arzrail_wallet_otp_timers_v1';

function loadStoredOtpTimers(): Record<string, OtpTimingEntry> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.sessionStorage.getItem(OTP_TIMERS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, OtpTimingEntry>;
    const now = Date.now();
    const out: Record<string, OtpTimingEntry> = {};
    for (const [k, v] of Object.entries(parsed || {})) {
      if (v && typeof v.resendUntil === 'number' && ((v.resendUntil > now) || (v.expiresAt && v.expiresAt > now))) {
        out[k] = {
          resendUntil: v.resendUntil,
          expiresAt: typeof v.expiresAt === 'number' ? v.expiresAt : null,
        };
      }
    }
    return out;
  } catch {
    return {};
  }
}

function saveStoredOtpTimers(map: Record<string, OtpTimingEntry>): void {
  if (typeof window === 'undefined') return;
  try {
    const now = Date.now();
    const pruned: Record<string, OtpTimingEntry> = {};
    for (const [k, v] of Object.entries(map)) {
      if (v.resendUntil > now || (v.expiresAt && v.expiresAt > now)) {
        pruned[k] = v;
      }
    }
    window.sessionStorage.setItem(OTP_TIMERS_STORAGE_KEY, JSON.stringify(pruned));
  } catch {
    // Ignore storage quota/privacy mode failures
  }
}

function formatMmSs(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(s / 60);
  const secs = s % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

function detectEmbeddedMode(): boolean {
  if (typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location.search);
  if (params.get('embed') === '1' || params.get('embed') === 'true') return true;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

function resolveAllowedParentOrigin(targetTenant?: { allowedOrigins?: string[]; walletUrl?: string } | null): string | null {
  if (typeof window === 'undefined' || window.parent === window) return null;
  const params = new URLSearchParams(window.location.search);
  const rawCandidate = params.get('parentOrigin') || document.referrer;
  if (!rawCandidate) return null;
  let candidateOrigin: string;
  try {
    const parsed = new URL(rawCandidate);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    candidateOrigin = parsed.origin;
  } catch {
    return null;
  }

  const allowed = new Set<string>([window.location.origin]);
  for (const orig of targetTenant?.allowedOrigins || []) {
    try {
      allowed.add(new URL(orig).origin);
    } catch {
      // Ignore malformed origin
    }
  }
  if (targetTenant?.walletUrl) {
    try {
      allowed.add(new URL(targetTenant.walletUrl).origin);
    } catch {
      // Ignore malformed URL
    }
  }
  return allowed.has(candidateOrigin) ? candidateOrigin : null;
}

export const UserWalletPortal: React.FC<UserWalletPortalProps> = ({ initialTenantId }) => {
  const [isEmbeddedMode] = useState<boolean>(detectEmbeddedMode);
  const initialDraftRef = useRef<WalletActivityDraft | null>(null);
  if (initialDraftRef.current === null) {
    initialDraftRef.current = readSessionJson<WalletActivityDraft>(WALLET_ACTIVITY_STORAGE_KEY) || {};
  }
  const initialDraft = initialDraftRef.current;

  const [portal, setPortal] = useState<PublicPortalSnapshot | null>(null);
  const [resumingSession, setResumingSession] = useState<boolean>(() => Boolean(getWalletSessionToken()));
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [selectedTenantId, setSelectedTenantId] = useState<string>(
    initialTenantId || initialDraft.tenantId || ''
  );
  const [selectedTokenId, setSelectedTokenId] = useState<string>(initialDraft.selectedTokenId || '');
  const [activeWallet, setActiveWallet] = useState<SmartWalletAccount | null>(null);
  const [portfolio, setPortfolio] = useState<UserPortfolioSummary | null>(null);
  const [clientSecretKey, setClientSecretKey] = useState<string | null>(
    initialDraft.clientSecretKey ?? null
  );
  const [showKey, setShowKey] = useState(false);

  // TrustWallet-style portfolio display preferences
  const [hideBalances, setHideBalances] = useState(Boolean(initialDraft.hideBalances));
  const [assetViewMode, setAssetViewMode] = useState<'assets' | 'networks'>(
    initialDraft.assetViewMode === 'networks' ? 'networks' : 'assets'
  );
  const [hideZeroBalances, setHideZeroBalances] = useState(Boolean(initialDraft.hideZeroBalances));
  const [assetSearch, setAssetSearch] = useState(initialDraft.assetSearch || '');
  const [activateChainId, setActivateChainId] = useState<number>(0);

  const [email, setEmail] = useState(initialDraft.email || '');
  const [authMethod, setAuthMethod] = useState<'email' | 'passkey' | 'browser-wallet'>(
    initialDraft.authMethod === 'passkey' || initialDraft.authMethod === 'browser-wallet'
      ? initialDraft.authMethod
      : 'email'
  );
  const [otpRequested, setOtpRequested] = useState(Boolean(initialDraft.otpRequested));
  const [otpCode, setOtpCode] = useState(initialDraft.otpCode || '');
  const [otpTimersByKey, setOtpTimersByKey] = useState<Record<string, OtpTimingEntry>>(loadStoredOtpTimers);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [tab, setTab] = useState<WalletTab>(() => resolveInitialWalletTab(initialDraft.tab));

  const [swapUsdc, setSwapUsdc] = useState(initialDraft.swapUsdc || '25');
  const [sendTo, setSendTo] = useState(initialDraft.sendTo || '');
  const [sendAmount, setSendAmount] = useState(initialDraft.sendAmount || '10');
  const [receiveRequestAmount, setReceiveRequestAmount] = useState(
    initialDraft.receiveRequestAmount || ''
  );
  const [scannerOpen, setScannerOpen] = useState(false);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  const authSubmitLockRef = useRef(false);
  const backgroundRefreshLockRef = useRef(false);
  const [passkeys, setPasskeys] = useState<
    Array<{
      id: string;
      label: string;
      algorithm: 'ES256' | 'RS256' | 'EdDSA';
      createdAt: string;
      lastUsedAt: string | null;
    }>
  >([]);
  const [passkeyLabel, setPasskeyLabel] = useState('');
  const [passkeyBusy, setPasskeyBusy] = useState(false);

  // Per-wallet independent preferences
  const [prefEmailReceipts, setPrefEmailReceipts] = useState(true);
  const [prefChainId, setPrefChainId] = useState<string>('');
  const [prefDisplayLabel, setPrefDisplayLabel] = useState('');
  const [prefBusy, setPrefBusy] = useState(false);

  useEffect(() => {
    if (!activeWallet) {
      setPasskeys([]);
      return;
    }
    setPrefEmailReceipts(activeWallet.preferences?.emailReceiptsEnabled !== false);
    setPrefChainId(
      activeWallet.preferences?.preferredChainId
        ? String(activeWallet.preferences.preferredChainId)
        : ''
    );
    setPrefDisplayLabel(activeWallet.preferences?.displayLabel || '');
    api
      .getWalletPasskeys(activeWallet.tenantId, activeWallet.email)
      .then((res) => setPasskeys(res.passkeys))
      .catch(() => setPasskeys([]));
  }, [activeWallet?.tenantId, activeWallet?.email, activeWallet?.id]);

  useEffect(() => {
    const t = portal?.tenants.find((x) => x.id === selectedTenantId);
    const ap = t?.authPolicy;
    if (!ap) return;
    if (authMethod === 'email' && ap.allowEmailOtp === false) {
      setAuthMethod(ap.allowPasskey !== false ? 'passkey' : 'browser-wallet');
    } else if (authMethod === 'passkey' && ap.allowPasskey === false) {
      setAuthMethod(ap.allowEmailOtp !== false ? 'email' : 'browser-wallet');
    } else if (authMethod === 'browser-wallet' && ap.allowBrowserWallet === false) {
      setAuthMethod(ap.allowEmailOtp !== false ? 'email' : 'passkey');
    }
  }, [portal?.tenants, selectedTenantId, authMethod]);

  useEffect(() => {
    let active = true;
    const hasToken = Boolean(getWalletSessionToken());
    const preferredWalletId = initialDraftRef.current?.activeWalletId;
    const requestedTenantId = initialTenantId || initialDraftRef.current?.tenantId || undefined;

    const bootstrap = async () => {
      try {
        const [portalData, resumed] = await Promise.all([
          api.getPublicPortal(requestedTenantId),
          hasToken
            ? api.resumeWalletSession(preferredWalletId).catch(() => ({ authenticated: false as const }))
            : Promise.resolve({ authenticated: false as const }),
        ]);
        if (!active) return;

        if (resumed.authenticated && resumed.wallet && resumed.portfolio) {
          const effectivePortal = resumed.portal || portalData;
          setPortal(effectivePortal);
          setActiveWallet(resumed.wallet);
          setPortfolio(resumed.portfolio);
          setSelectedTenantId(resumed.wallet.tenantId);
          const resumedTenant = effectivePortal.tenants.find((t) => t.id === resumed.wallet!.tenantId);
          const parentOrigin = resolveAllowedParentOrigin(resumedTenant);
          if (parentOrigin) {
            window.parent.postMessage(
              {
                source: 'arzrail-wallet',
                type: 'arzrail:session-resumed',
                tenantId: resumed.wallet.tenantId,
                walletId: resumed.wallet.id,
                smartAccountAddress: resumed.wallet.smartAccountAddress,
                chainId: resumed.wallet.chainId,
                vmType: resumed.wallet.vmType,
                email: resumed.wallet.email,
              },
              parentOrigin
            );
          }
          const savedScroll = initialDraftRef.current?.scrollY;
          if (savedScroll && savedScroll > 0) {
            window.requestAnimationFrame(() => window.scrollTo(0, savedScroll));
          }
          // Silently sync live balances if resumed after >=20s away
          const ageMs = initialDraftRef.current?.savedAt ? Date.now() - initialDraftRef.current.savedAt : 0;
          if (ageMs >= 20_000) {
            api
              .syncUserPortfolio({
                tenantId: resumed.wallet.tenantId,
                email: resumed.wallet.email,
                syncOnChain: true,
              })
              .then((synced) => {
                if (!active) return;
                setPortfolio(synced.portfolio);
                setPortal(synced.portal);
                const updated = synced.portfolio.wallets.find((w) => w.id === resumed.wallet!.id);
                if (updated) setActiveWallet(updated);
              })
              .catch(() => undefined);
          }
          return;
        }

        if (hasToken) {
          setWalletSessionToken(null);
          setClientSecretKey(null);
        }

        setPortal(portalData);
        const targetTenant =
          (portalData.matchedTenantId
            ? portalData.tenants.find((t) => t.id === portalData.matchedTenantId)
            : undefined) ||
          portalData.tenants.find((t) => t.id === (initialTenantId || selectedTenantId)) ||
          portalData.tenants[0];
        if (targetTenant) {
          setSelectedTenantId(targetTenant.id);
          if (!selectedTokenId && targetTenant.assignedTokenId) {
            setSelectedTokenId(targetTenant.assignedTokenId);
          }
        }
      } catch (err) {
        if (!active) return;
        setLoadErr(err instanceof Error ? err.message : 'Unable to reach ArzRail service.');
      } finally {
        if (active) setResumingSession(false);
      }
    };

    void bootstrap();
    return () => {
      active = false;
    };
  }, []);

  const tenant = portal?.tenants.find((t) => t.id === selectedTenantId) || portal?.tenants[0];
  const tenantTokens = portal?.tokens.filter((t) => t.tenantId === tenant?.id) || [];
  const tenantMailEnabled = tenant?.mailEnabled ?? portal?.mailEnabled ?? false;

  const emitHostEvent = (type: string, payload: Record<string, unknown>) => {
    const parentOrigin = resolveAllowedParentOrigin(tenant);
    if (!parentOrigin) return;
    window.parent.postMessage(
      {
        source: 'arzrail-wallet',
        type,
        tenantId: tenant?.id || '',
        ...payload,
      },
      parentOrigin
    );
  };

  useEffect(() => {
    if (!tenant || typeof document === 'undefined') return;
    document.title = `${tenant.name} Wallet`;
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', tenant.primaryColor);
    }
    if (!isEmbeddedMode) {
      const manifestLink = document.querySelector('link[rel="manifest"]');
      if (manifestLink) {
        manifestLink.setAttribute(
          'href',
          `/api/v1/public/manifest.webmanifest?tenant=${encodeURIComponent(tenant.id)}`
        );
      }
    }
    emitHostEvent('arzrail:ready', {
      embedded: isEmbeddedMode,
      authPolicy: tenant.authPolicy || null,
      mailEnabled: tenant.mailEnabled ?? portal?.mailEnabled ?? false,
      otpResendCooldownSeconds: tenant.otpResendCooldownSeconds ?? 45,
    });
  }, [tenant?.id, tenant?.name, tenant?.primaryColor, isEmbeddedMode]);

  useEffect(() => {
    if (tenantTokens.length > 0 && !tenantTokens.some((t) => t.id === selectedTokenId)) {
      setSelectedTokenId(tenant?.assignedTokenId || tenantTokens[0].id);
    }
  }, [tenantTokens, selectedTokenId, tenant?.assignedTokenId]);

  const tenantAllowedChains =
    tenant?.authPolicy?.allowedChainIds && tenant.authPolicy.allowedChainIds.length > 0
      ? (portal?.chains || []).filter((c) => tenant.authPolicy!.allowedChainIds!.includes(c.chainId))
      : portal?.chains || [];

  const activeToken =
    tenantTokens.find((t) => t.id === selectedTokenId) ||
    portal?.tokens.find((t) => t.id === tenant?.assignedTokenId) ||
    tenantTokens[0];
  const activeChain = portal?.chains.find(
    (c) =>
      c.chainId ===
      (activeWallet?.chainId ||
        activeToken?.chainId ||
        tenantAllowedChains[0]?.chainId ||
        tenant?.defaultChainId ||
        137)
  );
  const activeVm = activeChain?.vmType || 'EVM';
  const sendRecipientValid = !sendTo.trim() || isAddressValidForVm(sendTo, activeVm);
  const walletExplorerUrl = activeWallet
    ? getAddressExplorerUrl(activeChain, activeWallet.smartAccountAddress)
    : null;

  const userWallets = portfolio?.wallets || (activeWallet ? [activeWallet] : []);
  const availableChainsToAdd = tenantAllowedChains.filter(
    (c) => c.status !== 'paused' && !userWallets.some((w) => w.chainId === c.chainId)
  );

  useEffect(() => {
    if (availableChainsToAdd.length > 0 && !availableChainsToAdd.some((c) => c.chainId === activateChainId)) {
      setActivateChainId(availableChainsToAdd[0].chainId);
    }
  }, [availableChainsToAdd, activateChainId]);

  const currentOtpKey =
    tenant && email.trim() ? `${tenant.id}:${email.trim().toLowerCase()}` : '';
  const currentOtpTimer = currentOtpKey ? otpTimersByKey[currentOtpKey] : undefined;
  const resendRemainingSec = currentOtpTimer
    ? Math.max(0, Math.ceil((currentOtpTimer.resendUntil - nowMs) / 1000))
    : 0;
  const otpExpiresRemainingSec =
    currentOtpTimer?.expiresAt && currentOtpTimer.expiresAt > 0
      ? Math.max(0, Math.ceil((currentOtpTimer.expiresAt - nowMs) / 1000))
      : null;

  useEffect(() => {
    const hasActiveCountdown = Object.values(otpTimersByKey).some(
      (entry) => entry.resendUntil > nowMs || (entry.expiresAt !== null && entry.expiresAt > nowMs)
    );
    if (!hasActiveCountdown) return;
    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(id);
  }, [otpTimersByKey, nowMs]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const persistWalletActivitySnapshot = () => {
    writeSessionJson(WALLET_ACTIVITY_STORAGE_KEY, {
      tenantId: selectedTenantId,
      selectedTokenId,
      activeWalletId: activeWallet?.id,
      tab,
      assetViewMode,
      hideBalances,
      hideZeroBalances,
      assetSearch,
      email,
      authMethod,
      otpRequested,
      otpCode,
      swapUsdc,
      sendTo,
      sendAmount,
      receiveRequestAmount,
      clientSecretKey,
      scrollY: typeof window !== 'undefined' ? Math.round(window.scrollY) : 0,
      savedAt: Date.now(),
    } satisfies WalletActivityDraft);
  };

  useEffect(() => {
    persistWalletActivitySnapshot();
  }, [
    selectedTenantId,
    selectedTokenId,
    activeWallet?.id,
    tab,
    assetViewMode,
    hideBalances,
    hideZeroBalances,
    assetSearch,
    email,
    authMethod,
    otpRequested,
    otpCode,
    swapUsdc,
    sendTo,
    sendAmount,
    receiveRequestAmount,
    clientSecretKey,
  ]);

  const quietSyncAfterResume = async () => {
    if (!activeWallet || !tenant || backgroundRefreshLockRef.current) return;
    backgroundRefreshLockRef.current = true;
    try {
      const synced = await api.syncUserPortfolio({
        tenantId: tenant.id,
        email: activeWallet.email,
        syncOnChain: true,
      });
      setPortfolio(synced.portfolio);
      setPortal(synced.portal);
      const updated = synced.portfolio.wallets.find((w) => w.id === activeWallet.id);
      if (updated) setActiveWallet(updated);
    } catch {
      // Keep active view uninterrupted if offline or transient error on resume
    } finally {
      backgroundRefreshLockRef.current = false;
    }
  };

  useAndroidLifecycle({
    onBackground: () => {
      persistWalletActivitySnapshot();
    },
    onResume: ({ hiddenDurationMs, fromBfCache }) => {
      setNowMs(Date.now());
      if (activeWallet && (hiddenDurationMs >= 20_000 || fromBfCache)) {
        void quietSyncAfterResume();
      }
    },
    protectUnload: busy,
  });

  const {
    navigateTab,
    exitPromptMessage,
    dismissExitPrompt,
    confirmExitNow,
  } = useBackNavigation<WalletTab>({
    portal: 'wallet',
    currentTab: tab,
    rootTab: 'overview',
    onTabChange: (nextTab) => {
      setTab(nextTab);
    },
    dismissTopLayer: () => {
      if (scannerOpen) {
        setScannerOpen(false);
        return true;
      }
      if (!activeWallet && authMethod === 'email' && otpRequested) {
        setOtpRequested(false);
        setError(null);
        return true;
      }
      if (activeWallet && tab === 'overview' && assetViewMode === 'networks') {
        setAssetViewMode('assets');
        return true;
      }
      return false;
    },
    isBusy: busy,
    hasDraft: Boolean(
      sendTo.trim() || otpCode.trim() || otpRequested || (activeWallet && tab !== 'overview')
    ),
    queryParam: 'tab',
    disabled: isEmbeddedMode,
  });

  const recordOtpTiming = (otpKey: string, resendSeconds: number, expiresAt: number | null) => {
    const now = Date.now();
    setNowMs(now);
    setOtpTimersByKey((prev) => {
      const next: Record<string, OtpTimingEntry> = {
        ...prev,
        [otpKey]: {
          resendUntil: now + Math.max(1, resendSeconds) * 1000,
          expiresAt: expiresAt ?? prev[otpKey]?.expiresAt ?? null,
        },
      };
      saveStoredOtpTimers(next);
      return next;
    });
  };

  const clearOtpTiming = (otpKey: string) => {
    setOtpTimersByKey((prev) => {
      if (!prev[otpKey]) return prev;
      const next = { ...prev };
      delete next[otpKey];
      saveStoredOtpTimers(next);
      return next;
    });
  };

  const handleCopy = (id: string, val: string) => {
    navigator.clipboard.writeText(val);
    setCopied(id);
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = window.setTimeout(() => setCopied(null), 1500);
  };

  const handleRequestOtp = async () => {
    if (!tenant || authSubmitLockRef.current) return;
    const cleanEmail = email.trim().toLowerCase();
    const otpKey = `${tenant.id}:${cleanEmail}`;
    const activeCooldown = otpTimersByKey[otpKey]
      ? Math.max(0, Math.ceil((otpTimersByKey[otpKey].resendUntil - Date.now()) / 1000))
      : 0;
    if (activeCooldown > 0) {
      setError(`Please wait ${activeCooldown}s before requesting another verification code.`);
      return;
    }
    authSubmitLockRef.current = true;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.requestWalletOtp({ tenantId: tenant.id, email: cleanEmail });
      const cooldownSec = res.resendCooldownSeconds ?? 45;
      const expiresAt = res.expiresAt ?? Date.now() + res.expiresInMinutes * 60 * 1000;
      recordOtpTiming(otpKey, cooldownSec, expiresAt);
      setOtpRequested(true);
      setNotice(`Verification code sent to ${cleanEmail}. Expires in ${res.expiresInMinutes} minutes.`);
    } catch (err) {
      if (err instanceof ApiError && err.retryAfterSeconds) {
        recordOtpTiming(otpKey, err.retryAfterSeconds, null);
        if (err.code === 'OTP_RESEND_COOLDOWN') {
          setOtpRequested(true);
        }
      }
      setError(err instanceof Error ? err.message : 'Failed to send verification email.');
    } finally {
      authSubmitLockRef.current = false;
      setBusy(false);
    }
  };

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tenant || authSubmitLockRef.current) return;

    if (authMethod === 'email' && !otpRequested) {
      await handleRequestOtp();
      return;
    }

    authSubmitLockRef.current = true;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      let ownerAddress: string | undefined;
      let secretKey: string | null = null;
      let challengeId: string | undefined;
      let signature: string | undefined;
      let passkeyResponse:
        | {
            credentialId: string;
            clientDataJSON: string;
            authenticatorData: string;
            signature: string;
          }
        | undefined;

      const targetChainId = activeToken?.chainId || tenant.defaultChainId;

      if (authMethod === 'browser-wallet') {
        const eth = (window as unknown as { ethereum?: ethers.Eip1193Provider }).ethereum;
        if (!eth) {
          throw new Error('No browser EVM wallet detected. Install MetaMask/Rabby or choose Email OTP.');
        }
        const provider = new ethers.BrowserProvider(eth);
        const signer = await provider.getSigner();
        ownerAddress = await signer.getAddress();
        const ch = await api.requestWalletChallenge({
          tenantId: tenant.id,
          email,
          purpose: 'browser-wallet',
          ownerEoa: ownerAddress,
          chainId: targetChainId,
        });
        if (!ch.message) throw new Error('Could not generate wallet sign-in message.');
        challengeId = ch.challengeId;
        signature = await signer.signMessage(ch.message);
      } else if (authMethod === 'passkey') {
        if (!window.PublicKeyCredential || !navigator.credentials?.get) {
          throw new Error('This browser does not support WebAuthn passkeys.');
        }
        const ch = await api.requestWalletChallenge({
          tenantId: tenant.id,
          email,
          purpose: 'passkey-auth',
          chainId: targetChainId,
        });
        challengeId = ch.challengeId;
        const credential = (await navigator.credentials.get({
          publicKey: {
            challenge: base64UrlToBuf(ch.challenge),
            rpId: ch.rpId,
            allowCredentials: (ch.allowCredentials || []).map((c) => ({
              id: base64UrlToBuf(c.id),
              type: 'public-key' as const,
            })),
            userVerification: 'preferred',
            timeout: 60_000,
          },
        })) as PublicKeyCredential | null;
        if (!credential) {
          throw new Error('Passkey verification was cancelled.');
        }
        const assertion = credential.response as AuthenticatorAssertionResponse;
        passkeyResponse = {
          credentialId: bufToBase64Url(credential.rawId),
          clientDataJSON: bufToBase64Url(assertion.clientDataJSON),
          authenticatorData: bufToBase64Url(assertion.authenticatorData),
          signature: bufToBase64Url(assertion.signature),
        };
      } else {
        const cleanOtp = otpCode.trim();
        if (!/^\d{6}$/.test(cleanOtp)) {
          throw new Error('Enter the exact 6-digit numeric verification code from your email.');
        }
        const clientWallet = ethers.Wallet.createRandom();
        ownerAddress = clientWallet.address;
        secretKey = clientWallet.privateKey;
      }

      const res = await api.authWallet({
        tenantId: tenant.id,
        email,
        authMethod,
        otpCode: authMethod === 'email' ? otpCode.trim() : undefined,
        challengeId,
        signature,
        passkeyResponse,
        chainId: targetChainId,
        ownerEoa: ownerAddress,
      });

      const cleanEmail = email.trim().toLowerCase();
      setWalletSessionToken(res.walletToken);
      setClientSecretKey(secretKey);
      setPortal(res.portal);
      setActiveWallet(res.wallet);
      setPortfolio(res.portfolio);
      clearOtpTiming(`${tenant.id}:${cleanEmail}`);
      setEmail('');
      setOtpCode('');
      setOtpRequested(false);
      setTab('overview');
      setNotice('Wallet unlocked. Syncing live multi-chain balances & USD quotes...');
      emitHostEvent('arzrail:authenticated', {
        walletId: res.wallet.id,
        smartAccountAddress: res.wallet.smartAccountAddress,
        ownerEoa: res.wallet.ownerEoa,
        chainId: res.wallet.chainId,
        vmType: res.wallet.vmType,
        email: res.wallet.email,
        authMethod,
      });

      // Immediately run live on-chain + market valuation sync for user's portfolio
      try {
        const synced = await api.syncUserPortfolio({
          tenantId: res.wallet.tenantId,
          email: res.wallet.email,
          syncOnChain: true,
        });
        setPortfolio(synced.portfolio);
        setPortal(synced.portal);
        const refreshedActive = synced.portfolio.wallets.find((w) => w.id === res.wallet.id);
        if (refreshedActive) setActiveWallet(refreshedActive);
        setNotice(
          `Synced ${synced.portfolio.ownedAssetCount} assets across ${synced.portfolio.chainCount} chain(s) · Total ${formatUsd(
            synced.portfolio.totalUsdValue
          )}`
        );
      } catch {
        setNotice('Non-custodial wallet unlocked. Your signing key stays in your browser.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in.');
    } finally {
      authSubmitLockRef.current = false;
      setBusy(false);
    }
  };

  const handleAddPasskey = async () => {
    if (!activeWallet) return;
    if (!window.PublicKeyCredential || !navigator.credentials?.create) {
      setError('This browser does not support registering WebAuthn passkeys.');
      return;
    }
    setPasskeyBusy(true);
    setError(null);
    setNotice(null);
    try {
      const opts = await api.requestPasskeyRegisterOptions({
        tenantId: activeWallet.tenantId,
        email: activeWallet.email,
      });
      const credential = (await navigator.credentials.create({
        publicKey: {
          challenge: base64UrlToBuf(opts.challenge),
          rp: { name: tenant?.name || 'ArzRail Wallet', id: opts.rpId },
          user: {
            id: base64UrlToBuf(opts.user.id),
            name: opts.user.name,
            displayName: opts.user.displayName,
          },
          pubKeyCredParams: [
            { type: 'public-key', alg: -7 },
            { type: 'public-key', alg: -257 },
            { type: 'public-key', alg: -8 },
          ],
          excludeCredentials: (opts.excludeCredentials || []).map((c) => ({
            id: base64UrlToBuf(c.id),
            type: 'public-key' as const,
          })),
          authenticatorSelection: {
            residentKey: 'preferred',
            userVerification: 'preferred',
          },
          attestation: 'none',
          timeout: 60_000,
        },
      })) as PublicKeyCredential | null;
      if (!credential) throw new Error('Passkey setup cancelled.');
      const attResp = credential.response as AuthenticatorAttestationResponse;
      const res = await api.registerWalletPasskey({
        tenantId: activeWallet.tenantId,
        email: activeWallet.email,
        challengeId: opts.challengeId,
        credentialId: bufToBase64Url(credential.rawId),
        clientDataJSON: bufToBase64Url(attResp.clientDataJSON),
        attestationObject: bufToBase64Url(attResp.attestationObject),
        label: passkeyLabel.trim() || undefined,
      });
      setPasskeys(res.passkeys);
      setPasskeyLabel('');
      setNotice(`Passkey "${res.passkey.label}" registered. You can now use it to sign in.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to register passkey.');
    } finally {
      setPasskeyBusy(false);
    }
  };

  const handleRemovePasskey = async (passkeyId: string) => {
    if (!activeWallet) return;
    setPasskeyBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.deleteWalletPasskey(
        activeWallet.tenantId,
        activeWallet.email,
        passkeyId
      );
      setPasskeys(res.passkeys);
      setNotice('Passkey removed from this account.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to remove passkey.');
    } finally {
      setPasskeyBusy(false);
    }
  };

  const handleSavePreferences = async () => {
    if (!activeWallet) return;
    setPrefBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.updateWalletPreferences({
        tenantId: activeWallet.tenantId,
        email: activeWallet.email,
        emailReceiptsEnabled: prefEmailReceipts,
        preferredChainId: prefChainId ? Number(prefChainId) : undefined,
        displayLabel: prefDisplayLabel.trim(),
      });
      setPortfolio(res.portfolio);
      setNotice('Saved your wallet preferences.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save wallet preferences.');
    } finally {
      setPrefBusy(false);
    }
  };

  const handleSyncPortfolio = async () => {
    if (!activeWallet || !tenant) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.syncUserPortfolio({
        tenantId: tenant.id,
        email: activeWallet.email,
        syncOnChain: true,
      });
      setPortal(res.portal);
      setPortfolio(res.portfolio);
      const updatedActive = res.portfolio.wallets.find((w) => w.id === activeWallet.id) || res.portfolio.wallets[0];
      if (updatedActive) setActiveWallet(updatedActive);
      setNotice(
        `Portfolio synced (${res.portfolio.priceFeedStatus} quotes) · Total ${formatUsd(
          res.portfolio.totalUsdValue
        )} across ${res.portfolio.chainCount} network(s).`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Live portfolio sync failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleActivateChain = async () => {
    if (!activeWallet || !tenant || !activateChainId) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.activateWalletChain({
        tenantId: tenant.id,
        email: activeWallet.email,
        chainId: activateChainId,
      });
      setPortal(res.portal);
      setPortfolio(res.portfolio);
      setActiveWallet(res.wallet);
      setNotice(`Added network wallet on ${portal?.chains.find((c) => c.chainId === activateChainId)?.name || activateChainId}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to activate additional network.');
    } finally {
      setBusy(false);
    }
  };

  const handleSelectAssetRow = (asset: PortfolioAssetItem, targetTab?: WalletTab) => {
    const targetWallet = userWallets.find((w) => w.id === asset.walletId);
    if (targetWallet) setActiveWallet(targetWallet);
    if (asset.tokenId) setSelectedTokenId(asset.tokenId);
    if (targetTab) navigateTab(targetTab);
  };

  const usdcNum = Number(swapUsdc) || 0;
  let estTokenOut = 0;
  if (activeToken?.liquidityPool.initialized && usdcNum > 0) {
    const feeMult = 1 - activeToken.liquidityPool.feeTierBps / 1_000_000;
    const eff = usdcNum * feeMult;
    estTokenOut =
      (activeToken.liquidityPool.tokenReserve * eff) /
      (activeToken.liquidityPool.usdcReserve + eff);
  }

  const handleSwap = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeWallet || !activeToken) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.gaslessSwap({
        walletId: activeWallet.id,
        tokenId: activeToken.id,
        usdcAmount: Number(swapUsdc),
      });
      setPortal(res.portal);
      if (res.wallet) setActiveWallet(res.wallet);
      if (res.portfolio) setPortfolio(res.portfolio);
      setNotice(`Swapped ${swapUsdc} USDC → ${res.tokenOut} ${activeToken.symbol} with $0.00 gas fee.`);
      emitHostEvent('arzrail:tx-complete', {
        action: 'swap',
        txHash: res.txHash,
        chainId: activeWallet.chainId,
        symbol: activeToken.symbol,
        amountOut: res.tokenOut,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Swap failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeWallet || !activeToken) return;
    if (!isAddressValidForVm(sendTo, activeVm)) {
      setError(
        activeVm === 'TRON'
          ? 'Enter a valid TRON address starting with T (34 chars).'
          : 'Enter a valid EVM 0x address (42 hex chars).'
      );
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.gaslessTransfer({
        walletId: activeWallet.id,
        tokenId: activeToken.id,
        toAddress: sendTo.trim(),
        amount: Number(sendAmount),
      });
      setPortal(res.portal);
      if (res.wallet) setActiveWallet(res.wallet);
      if (res.portfolio) setPortfolio(res.portfolio);
      setNotice(`Sent ${sendAmount} ${activeToken.symbol} → ${shortHex(sendTo)} ($0.00 fee).`);
      emitHostEvent('arzrail:tx-complete', {
        action: 'transfer',
        txHash: res.txHash,
        chainId: activeWallet.chainId,
        symbol: activeToken.symbol,
        amount: Number(sendAmount),
      });
      setSendTo('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Transfer failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleQrScanned = (parsed: ParsedQrPayload) => {
    setSendTo(parsed.address);
    if (parsed.amount && Number(parsed.amount) > 0) {
      setSendAmount(parsed.amount);
    }
    navigateTab('send');
    setError(null);
    setNotice(
      `QR scanned: ${shortHex(parsed.address, 6, 5)}${
        parsed.amount ? ` · ${parsed.amount} ${parsed.token || activeToken?.symbol || ''}` : ''
      }`
    );
  };

  if (loadErr) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-rose-200 rounded-2xl p-6 text-sm text-rose-800">
          {loadErr}
        </div>
      </div>
    );
  }

  if (!portal || resumingSession) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6 text-sm text-slate-600">
        {resumingSession ? 'Resuming your wallet activity...' : 'Loading ArzRail wallet...'}
      </div>
    );
  }

  if (!tenant) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-2xl p-7 text-center space-y-3">
          <div className="w-10 h-10 rounded-xl bg-slate-900 text-white font-bold text-sm flex items-center justify-center mx-auto">
            AZ
          </div>
          <h1 className="text-lg font-semibold text-slate-900">No Application Wallet Configured Yet</h1>
          <p className="text-sm text-slate-600 leading-relaxed">
            This ArzRail instance is live and ready. Platform administrators can claim admin access and provision the first white-label tenant, token, and SMTP mailserver at <code className="font-mono text-xs">/admin</code>.
          </p>
        </div>
      </div>
    );
  }

  const receiveQrUri = activeWallet
    ? buildPaymentQrUri({
        address: activeWallet.smartAccountAddress,
        chainId: activeToken?.chainId || activeWallet.chainId,
        amount: receiveRequestAmount,
        tokenSymbol: activeToken?.symbol,
      })
    : '';

  const walletActivity = portal.events.filter((e) => e.tenantId === tenant.id).slice(0, 15);
  const tokenBalance = activeWallet && activeToken ? activeWallet.tokenBalances[activeToken.id] || 0 : 0;

  const totalUsd = portfolio?.totalUsdValue ?? activeWallet?.usdcBalance ?? 0;
  const tokenUsd = portfolio?.tokenAssetsUsd ?? 0;
  const stableUsd = portfolio?.stablecoinsUsd ?? activeWallet?.usdcBalance ?? 0;
  const nativeUsd = portfolio?.nativeAssetsUsd ?? 0;

  const filteredAssets = (portfolio?.assets || []).filter((item) => {
    if (hideZeroBalances && item.balance <= 0) return false;
    const q = assetSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      item.symbol.toLowerCase().includes(q) ||
      item.name.toLowerCase().includes(q) ||
      item.chainName.toLowerCase().includes(q)
    );
  });

  const maskValue = (txt: string) => (hideBalances ? '••••••' : txt);

  const tokenSharePct = totalUsd > 0 ? Math.round((tokenUsd / totalUsd) * 100) : 0;
  const stableSharePct = totalUsd > 0 ? Math.round((stableUsd / totalUsd) * 100) : 0;
  const nativeSharePct = totalUsd > 0 ? Math.max(0, 100 - tokenSharePct - stableSharePct) : 0;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {/* Clean End-User Header (zero admin navigation exposed to end users) */}
      <header className="h-14 sm:h-16 bg-white border-b border-slate-200 px-4 sm:px-8 flex items-center justify-between gap-3 sticky top-0 z-20">
        <div className="flex items-center gap-2.5 min-w-0">
          <div
            className="w-8 h-8 rounded-lg flex items-center justify-center text-white font-bold text-xs shrink-0"
            style={{ backgroundColor: tenant.primaryColor }}
          >
            {tenant.logoMonogram}
          </div>
          <span className="font-display font-semibold text-sm sm:text-base text-slate-900 truncate whitespace-nowrap">
            {tenant.name} Wallet
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {userWallets.length > 1 && activeWallet && (
            <select
              value={activeWallet.id}
              onChange={(e) => {
                const nextW = userWallets.find((w) => w.id === e.target.value);
                if (nextW) setActiveWallet(nextW);
              }}
              aria-label="Active Network Wallet"
              className="hidden sm:block min-h-[40px] px-2.5 py-1.5 text-xs font-medium border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600"
            >
              {userWallets.map((w) => {
                const ch = portal.chains.find((c) => c.chainId === w.chainId);
                return (
                  <option key={w.id} value={w.id}>
                    {ch?.shortName || `Chain ${w.chainId}`} · {shortHex(w.smartAccountAddress, 4, 4)}
                  </option>
                );
              })}
            </select>
          )}

          {!isEmbeddedMode && <PWAInstallButton compact />}

          {!portal.matchedTenantId && !(isEmbeddedMode && Boolean(initialTenantId)) && portal.tenants.length > 1 && (
            <select
              value={tenant.id}
              onChange={(e) => {
                const nextId = e.target.value;
                setSelectedTenantId(nextId);
                const nextTenant = portal.tenants.find((t) => t.id === nextId);
                setSelectedTokenId(nextTenant?.assignedTokenId || '');
                if (getWalletSessionToken()) {
                  api.logoutWallet().catch(() => undefined);
                }
                setActiveWallet(null);
                setPortfolio(null);
                setClientSecretKey(null);
                setWalletSessionToken(null);
                removeSessionKey(WALLET_ACTIVITY_STORAGE_KEY);
                setOtpRequested(false);
                setOtpCode('');
                navigateTab('overview');
                setNotice(null);
                setError(null);
                emitHostEvent('arzrail:locked', { reason: 'tenant_switched' });
              }}
              aria-label="Select App"
              className="px-2.5 py-1.5 min-h-[40px] text-xs font-medium border border-slate-300 rounded-lg bg-white max-w-[140px] sm:max-w-[200px] focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600"
            >
              {portal.tenants.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          )}
        </div>
      </header>

      <main
        className={`flex-1 max-w-5xl w-full mx-auto px-4 sm:px-6 py-5 sm:py-8 ${
          activeWallet ? 'pb-24 md:pb-8' : ''
        }`}
      >
        {!activeWallet ? (
          <div className="grid grid-cols-1 md:grid-cols-12 gap-6 sm:gap-8 items-start">
            <div className="md:col-span-7 bg-white border border-slate-200 rounded-2xl p-5 sm:p-8 space-y-6">
              <div>
                <div className="text-xs font-medium text-slate-500">
                  {activeChain?.name} ({activeChain?.vmType}) · Multi-Chain Asset Portfolio
                </div>
                <h1 className="mt-1 text-xl sm:text-2xl font-semibold text-slate-900 text-balance">
                  Access Your Non-Custodial {activeToken?.symbol || tenant.name} Wallet
                </h1>
                <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                  Verify your email via OTP, use a Passkey, or connect a browser wallet. Track all
                  owned tokens, USDC, and native assets with live USD valuations across chains while{' '}
                  {tenant.name} sponsors network fees.
                </p>
              </div>

              {error && (
                <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-800">
                  {error}
                </div>
              )}
              {notice && (
                <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800">
                  {notice}
                </div>
              )}

              <form onSubmit={handleSignIn} className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">Email Address</label>
                  <input
                    required
                    type="email"
                    autoComplete="email"
                    value={email}
                    onChange={(e) => {
                      const nextEmail = e.target.value;
                      setEmail(nextEmail);
                      const nextKey =
                        tenant && nextEmail.trim() ? `${tenant.id}:${nextEmail.trim().toLowerCase()}` : '';
                      const nextTimer = nextKey ? otpTimersByKey[nextKey] : undefined;
                      const hasValidOtp = Boolean(
                        nextTimer &&
                          ((nextTimer.expiresAt !== null && nextTimer.expiresAt > Date.now()) ||
                            nextTimer.resendUntil > Date.now())
                      );
                      setOtpRequested(hasValidOtp);
                      if (!hasValidOtp) {
                        setOtpCode('');
                      }
                    }}
                    placeholder="you@example.com"
                    className={INPUT_CLASS}
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">Sign-In Method</label>
                  {(() => {
                    const ap = tenant?.authPolicy;
                    const methods: Array<['email' | 'passkey' | 'browser-wallet', string]> = [];
                    if (ap?.allowEmailOtp !== false) methods.push(['email', 'Email OTP']);
                    if (ap?.allowPasskey !== false) methods.push(['passkey', 'Passkey']);
                    if (ap?.allowBrowserWallet !== false) methods.push(['browser-wallet', 'Browser Wallet']);
                    const list = methods.length > 0 ? methods : ([['email', 'Email OTP']] as const);
                    const colsClass = list.length === 1 ? 'grid-cols-1' : list.length === 2 ? 'grid-cols-2' : 'grid-cols-3';
                    return (
                      <div className={`grid ${colsClass} gap-2`}>
                        {list.map(([m, label]) => (
                          <button
                            type="button"
                            key={m}
                            onClick={() => {
                              setAuthMethod(m);
                              if (m === 'email' && currentOtpTimer && ((currentOtpTimer.expiresAt !== null && currentOtpTimer.expiresAt > Date.now()) || currentOtpTimer.resendUntil > Date.now())) {
                                setOtpRequested(true);
                              } else {
                                setOtpRequested(false);
                                setOtpCode('');
                              }
                              setError(null);
                            }}
                            className={`min-h-[44px] py-2 px-1 text-xs font-medium rounded-lg border cursor-pointer ${
                              authMethod === m
                                ? 'border-slate-900 bg-slate-900 text-white'
                                : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                            }`}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    );
                  })()}
                </div>

                {authMethod === 'email' && !tenantMailEnabled && (
                  <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
                    Email OTP delivery is not active for {tenant.name}. Configure Mailserver settings in admin, or sign in with Passkey / Browser Wallet.
                  </div>
                )}

                {authMethod === 'passkey' && (
                  <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-600">
                    Uses your device&apos;s cryptographic passkey (Touch ID, Face ID, Windows Hello, or YubiKey). First time? Sign in with Email OTP or Browser Wallet, then add a passkey under <strong>Security</strong>.
                  </div>
                )}

                {authMethod === 'browser-wallet' && (
                  <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-600">
                    Prompts your MetaMask or Rabby wallet to sign a one-time verification message (no gas fee, proves ownership before unlocking).
                  </div>
                )}

                {authMethod === 'email' && otpRequested && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <label className="block text-xs font-medium text-slate-700">6-Digit Email Code</label>
                        {otpExpiresRemainingSec !== null && (
                          <span
                            className={`text-[11px] font-mono tabular-nums ${
                              otpExpiresRemainingSec === 0 ? 'text-rose-600 font-medium' : 'text-slate-500'
                            }`}
                          >
                            {otpExpiresRemainingSec === 0
                              ? 'Expired'
                              : `Expires ${formatMmSs(otpExpiresRemainingSec)}`}
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        disabled={busy || resendRemainingSec > 0}
                        onClick={handleRequestOtp}
                        className="min-h-[36px] text-xs font-medium text-blue-600 hover:text-blue-700 disabled:text-slate-400 disabled:cursor-not-allowed cursor-pointer tabular-nums shrink-0"
                      >
                        {resendRemainingSec > 0 ? `Resend in ${resendRemainingSec}s` : 'Resend code'}
                      </button>
                    </div>
                    <input
                      required
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      pattern="[0-9]{6}"
                      maxLength={6}
                      value={otpCode}
                      onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      placeholder="123456"
                      className="w-full min-h-[44px] px-3.5 py-2.5 text-base font-mono tracking-[0.25em] border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600"
                    />
                  </div>
                )}

                <button
                  type="submit"
                  disabled={
                    busy ||
                    (authMethod === 'email' &&
                      (!tenantMailEnabled || (!otpRequested && resendRemainingSec > 0)))
                  }
                  className="w-full min-h-[44px] py-2.5 text-sm font-semibold text-white rounded-lg cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed tabular-nums"
                  style={{ backgroundColor: tenant.primaryColor }}
                >
                  {busy
                    ? 'Processing...'
                    : authMethod === 'email' && !otpRequested
                      ? resendRemainingSec > 0
                        ? `Wait ${resendRemainingSec}s to Resend`
                        : 'Send Verification Code'
                      : 'Unlock My Wallet'}
                </button>
              </form>
            </div>

            <div className="md:col-span-5 bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4">
              <h2 className="text-sm font-semibold text-slate-900">Unified Portfolio &amp; Payments</h2>
              <div className="space-y-3 text-xs text-slate-600 leading-relaxed">
                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                  <div className="font-semibold text-slate-900">1. Aggregate Multi-Chain Balance</div>
                  <div className="mt-0.5">
                    View total USD holdings across tokens, USDC, and native coins on EVM &amp; TRON in real time.
                  </div>
                </div>
                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                  <div className="font-semibold text-slate-900">2. Zero Gas / Zero TRX Required</div>
                  <div className="mt-0.5">
                    {activeChain?.vmType === 'TRON'
                      ? 'TRON Bandwidth & Energy are covered automatically so you never need TRX.'
                      : 'Network gas fees are relayed seamlessly so you never need POL or ETH.'}
                  </div>
                </div>
                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                  <div className="font-semibold text-slate-900">3. QR Scan &amp; Non-Custodial Control</div>
                  <div className="mt-0.5">
                    Scan payment QR codes with your camera and export your signing key anytime.
                  </div>
                </div>
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-5">
            {/* TrustWallet-Style Aggregate Portfolio Hero Card */}
            <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                <div className="space-y-1.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <span className="font-medium text-slate-700">Total Owned Assets</span>
                    <span aria-hidden="true">·</span>
                    <span className="truncate">{activeWallet.email}</span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">
                      {portfolio?.nonZeroAssetCount ?? 0} funded / {portfolio?.ownedAssetCount ?? 0} tracked
                    </span>
                  </div>

                  <div className="flex items-center gap-3 flex-wrap">
                    <div className="text-3xl sm:text-4xl font-semibold text-slate-900 font-mono tabular-nums tracking-tight">
                      {maskValue(formatUsd(totalUsd))}
                    </div>
                    <button
                      type="button"
                      onClick={() => setHideBalances((v) => !v)}
                      aria-label={hideBalances ? 'Show asset balances' : 'Hide asset balances'}
                      className="min-w-[40px] min-h-[40px] inline-flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
                    >
                      {hideBalances ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
                    </button>
                  </div>

                  <div className="flex items-center gap-2 flex-wrap text-xs text-slate-500">
                    <span>
                      {portfolio?.priceFeedStatus === 'live'
                        ? 'Live Market Prices + On-Chain RPC'
                        : portfolio?.priceFeedStatus === 'partial'
                          ? 'Live / Cached Prices + On-Chain RPC'
                          : 'On-Chain RPC + Cached Quotes'}
                    </span>
                    {portfolio?.lastSyncedAt && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">
                          Synced{' '}
                          {new Date(portfolio.lastSyncedAt).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                            second: '2-digit',
                          })}
                        </span>
                      </>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleSyncPortfolio}
                    className="inline-flex items-center gap-1.5 px-3.5 min-h-[44px] text-xs font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-xl cursor-pointer disabled:opacity-50 whitespace-nowrap"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
                    Sync Live
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (getWalletSessionToken()) {
                        api.logoutWallet().catch(() => undefined);
                      }
                      setActiveWallet(null);
                      setPortfolio(null);
                      setClientSecretKey(null);
                      setWalletSessionToken(null);
                      removeSessionKey(WALLET_ACTIVITY_STORAGE_KEY);
                      navigateTab('overview');
                      setSendTo('');
                      setOtpRequested(false);
                      setOtpCode('');
                      setError(null);
                      setNotice(null);
                      emitHostEvent('arzrail:locked', { reason: 'user_logout' });
                    }}
                    className="inline-flex items-center gap-1.5 px-3 min-h-[44px] text-xs font-medium text-slate-700 border border-slate-300 rounded-xl hover:bg-slate-50 cursor-pointer whitespace-nowrap"
                  >
                    <LogOut className="w-3.5 h-3.5" /> Lock
                  </button>
                </div>
              </div>

              {/* Allocation Bar & USD Breakdown */}
              <div className="space-y-2.5 pt-3 border-t border-slate-100">
                <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden flex">
                  {totalUsd > 0 ? (
                    <>
                      {tokenSharePct > 0 && (
                        <div
                          style={{ width: `${tokenSharePct}%`, backgroundColor: tenant.primaryColor }}
                          title={`Tokens ${tokenSharePct}%`}
                        />
                      )}
                      {stableSharePct > 0 && (
                        <div
                          className="bg-emerald-500"
                          style={{ width: `${stableSharePct}%` }}
                          title={`USDC ${stableSharePct}%`}
                        />
                      )}
                      {nativeSharePct > 0 && (
                        <div
                          className="bg-slate-400"
                          style={{ width: `${nativeSharePct}%` }}
                          title={`Native Gas ${nativeSharePct}%`}
                        />
                      )}
                    </>
                  ) : null}
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                  <div>
                    <div className="text-slate-500">App Tokens</div>
                    <div className="font-mono font-semibold text-slate-900 tabular-nums mt-0.5">
                      {maskValue(formatUsd(tokenUsd))}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">Stablecoins (USDC)</div>
                    <div className="font-mono font-semibold text-slate-900 tabular-nums mt-0.5">
                      {maskValue(formatUsd(stableUsd))}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">Native Coins</div>
                    <div className="font-mono font-semibold text-slate-900 tabular-nums mt-0.5">
                      {maskValue(formatUsd(nativeUsd))}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">Active Networks</div>
                    <div className="font-mono font-semibold text-slate-900 tabular-nums mt-0.5">
                      {portfolio?.chainCount ?? userWallets.length} chain{(portfolio?.chainCount ?? 1) === 1 ? '' : 's'}
                    </div>
                  </div>
                </div>
              </div>

              {/* Active Network Address Strip */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100 text-xs">
                <div className="flex items-center gap-2 min-w-0">
                  <ChainIcon chainId={activeWallet.chainId} size={18} />
                  <span className="font-medium text-slate-700">{activeChain?.name}</span>
                  <button
                    type="button"
                    onClick={() => handleCopy('addr', activeWallet.smartAccountAddress)}
                    className="inline-flex items-center gap-1.5 font-mono text-slate-600 hover:text-blue-600 cursor-pointer"
                  >
                    <span className="hidden sm:inline">{activeWallet.smartAccountAddress}</span>
                    <span className="sm:hidden">{shortHex(activeWallet.smartAccountAddress, 8, 6)}</span>
                    {copied === 'addr' ? (
                      <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    ) : (
                      <Copy className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    )}
                  </button>
                </div>
                {walletExplorerUrl && (
                  <a
                    href={walletExplorerUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-slate-500 hover:text-blue-600 whitespace-nowrap"
                  >
                    View on Explorer <ExternalLink className="w-3 h-3" />
                  </a>
                )}
              </div>

              {/* Quick Actions Bar */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => navigateTab('receive')}
                  className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-800 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-xl cursor-pointer whitespace-nowrap"
                >
                  <QrCode className="w-4 h-4" /> Receive QR
                </button>
                <button
                  type="button"
                  onClick={() => setScannerOpen(true)}
                  className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-white rounded-xl cursor-pointer whitespace-nowrap"
                  style={{ backgroundColor: tenant.primaryColor }}
                >
                  <ScanLine className="w-4 h-4" /> Scan &amp; Pay
                </button>
                <button
                  type="button"
                  onClick={() => navigateTab('swap')}
                  className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-800 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-xl cursor-pointer whitespace-nowrap"
                >
                  <ArrowDownUp className="w-4 h-4" /> Swap USDC
                </button>
                <button
                  type="button"
                  onClick={() => navigateTab('security')}
                  className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-800 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-xl cursor-pointer whitespace-nowrap"
                >
                  <KeyRound className="w-4 h-4" /> Keys
                </button>
              </div>
            </div>

            {error && (
              <div className="p-3.5 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-800">
                {error}
              </div>
            )}
            {notice && (
              <div className="p-3.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800">
                {notice}
              </div>
            )}

            {/* Desktop Tab Switcher */}
            <div className="hidden md:flex items-center gap-1 p-1 bg-slate-200/70 rounded-xl w-fit">
              {(
                [
                  ['overview', 'Assets & Portfolio', Wallet],
                  ['swap', 'Swap USDC', ArrowDownUp],
                  ['send', 'Send', Send],
                  ['receive', 'Receive QR', QrCode],
                  ['activity', 'Activity', History],
                  ['security', 'Keys & Backup', KeyRound],
                ] as const
              ).map(([id, label, Icon]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => navigateTab(id)}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg cursor-pointer transition-colors whitespace-nowrap ${
                    tab === id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" /> {label}
                </button>
              ))}
            </div>

            {tab === 'overview' && (
              <div className="space-y-4">
                {/* Portfolio Filter, View Mode & Multi-Chain Activation Controls */}
                <div className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-3">
                    <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                      <button
                        type="button"
                        onClick={() => setAssetViewMode('assets')}
                        className={`min-h-[36px] px-3 py-1 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap ${
                          assetViewMode === 'assets'
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        All Assets
                      </button>
                      <button
                        type="button"
                        onClick={() => setAssetViewMode('networks')}
                        className={`min-h-[36px] px-3 py-1 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap ${
                          assetViewMode === 'networks'
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        By Network ({userWallets.length})
                      </button>
                    </div>

                    <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none min-h-[36px]">
                      <input
                        type="checkbox"
                        checked={hideZeroBalances}
                        onChange={(e) => setHideZeroBalances(e.target.checked)}
                        className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                      />
                      Hide empty balances
                    </label>
                  </div>

                  <div className="flex flex-col sm:flex-row sm:items-center gap-2 w-full lg:w-auto">
                    <div className="relative flex-1 sm:w-52">
                      <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        value={assetSearch}
                        onChange={(e) => setAssetSearch(e.target.value)}
                        placeholder="Filter asset or network..."
                        className={`${INPUT_CLASS} pl-9`}
                      />
                    </div>

                    {availableChainsToAdd.length > 0 && (
                      <div className="flex items-center gap-2">
                        <select
                          value={activateChainId}
                          onChange={(e) => setActivateChainId(Number(e.target.value))}
                          aria-label="Select network to add"
                          className={`${INPUT_CLASS} sm:w-40`}
                        >
                          {availableChainsToAdd.map((c) => (
                            <option key={c.id} value={c.chainId}>
                              {c.shortName} ({c.nativeSymbol})
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={handleActivateChain}
                          className="inline-flex items-center justify-center gap-1 min-h-[44px] px-3.5 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                        >
                          <Plus className="w-3.5 h-3.5" /> Add Chain
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                {assetViewMode === 'assets' ? (
                  <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
                    <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between text-xs text-slate-500">
                      <span className="font-semibold text-slate-900 text-sm">Owned Assets Breakdown</span>
                      <span className="tabular-nums">{filteredAssets.length} items</span>
                    </div>

                    {filteredAssets.length === 0 ? (
                      <div className="p-8 text-center text-xs text-slate-500">
                        No matching assets found. Toggle off &ldquo;Hide empty balances&rdquo; or add another network above.
                      </div>
                    ) : (
                      <div className="divide-y divide-slate-100">
                        {filteredAssets.map((item) => {
                          const itemChain = portal.chains.find((c) => c.chainId === item.chainId);
                          const explorerLink = item.contractAddress
                            ? getAddressExplorerUrl(itemChain, item.contractAddress)
                            : getAddressExplorerUrl(itemChain, item.walletAddress);
                          return (
                            <div
                              key={item.id}
                              onClick={() => handleSelectAssetRow(item)}
                              className="p-4 sm:px-5 flex items-center justify-between gap-3 hover:bg-slate-50/80 transition-colors cursor-pointer"
                            >
                              <div className="flex items-center gap-3 min-w-0">
                                <ChainIcon chainId={item.chainId} size={30} />
                                <div className="min-w-0">
                                  <div className="flex items-center gap-2 flex-wrap">
                                    <span className="font-semibold text-slate-900 text-sm">
                                      {item.symbol}
                                    </span>
                                    <span className="text-xs text-slate-500 truncate">{item.name}</span>
                                  </div>
                                  <div className="text-xs text-slate-500 flex items-center gap-1.5 flex-wrap mt-0.5">
                                    <span>{item.chainName}</span>
                                    <span aria-hidden="true">·</span>
                                    <span>{item.standard}</span>
                                    <span aria-hidden="true">·</span>
                                    <span className="font-mono tabular-nums">
                                      {formatUnitPrice(item.unitPriceUsd)}
                                    </span>
                                    {item.change24hPct !== null && (
                                      <span
                                        className={`font-mono tabular-nums font-medium ${
                                          item.change24hPct >= 0 ? 'text-emerald-700' : 'text-rose-700'
                                        }`}
                                      >
                                        ({item.change24hPct >= 0 ? '+' : ''}
                                        {item.change24hPct.toFixed(2)}%)
                                      </span>
                                    )}
                                    {explorerLink && (
                                      <a
                                        href={explorerLink}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        onClick={(e) => e.stopPropagation()}
                                        className="text-slate-400 hover:text-blue-600"
                                        aria-label={`Inspect ${item.symbol} on block explorer`}
                                      >
                                        <ExternalLink className="w-3 h-3" />
                                      </a>
                                    )}
                                  </div>
                                </div>
                              </div>

                              <div className="text-right shrink-0 space-y-0.5">
                                <div className="font-mono font-semibold text-slate-900 tabular-nums text-sm">
                                  {maskValue(formatUsd(item.usdValue))}
                                </div>
                                <div className="text-xs text-slate-500 font-mono tabular-nums">
                                  {maskValue(`${item.balance.toLocaleString()} ${item.symbol}`)}
                                  {totalUsd > 0 && item.allocationPct > 0 ? ` · ${item.allocationPct}%` : ''}
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="space-y-4">
                    {userWallets.map((w) => {
                      const chain = portal.chains.find((c) => c.chainId === w.chainId);
                      const chainAssets = filteredAssets.filter((a) => a.walletId === w.id);
                      const networkTotalUsd = chainAssets.reduce((sum, a) => sum + a.usdValue, 0);
                      const wExplorer = getAddressExplorerUrl(chain, w.smartAccountAddress);
                      return (
                        <div key={w.id} className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
                          <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-slate-50/70">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <ChainIcon chainId={w.chainId} size={22} />
                              <div className="min-w-0">
                                <div className="text-sm font-semibold text-slate-900">
                                  {chain?.name || `Chain ${w.chainId}`}
                                </div>
                                <div className="flex items-center gap-2 text-xs text-slate-500 font-mono">
                                  <span>{shortHex(w.smartAccountAddress, 8, 6)}</span>
                                  {wExplorer && (
                                    <a
                                      href={wExplorer}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="text-slate-400 hover:text-blue-600"
                                      aria-label="Open wallet in explorer"
                                    >
                                      <ExternalLink className="w-3 h-3" />
                                    </a>
                                  )}
                                </div>
                              </div>
                            </div>
                            <div className="flex items-center gap-3 shrink-0">
                              <div className="text-right">
                                <div className="text-xs text-slate-500">Network Subtotal</div>
                                <div className="text-sm font-mono font-semibold text-slate-900 tabular-nums">
                                  {maskValue(formatUsd(networkTotalUsd))}
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() => setActiveWallet(w)}
                                className="min-h-[36px] px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                              >
                                {activeWallet.id === w.id ? 'Selected' : 'Use'}
                              </button>
                            </div>
                          </div>
                          <div className="divide-y divide-slate-100">
                            {chainAssets.map((item) => (
                              <div key={item.id} className="px-5 py-3 flex items-center justify-between gap-3 text-xs">
                                <div>
                                  <span className="font-semibold text-slate-900">{item.symbol}</span>
                                  <span className="text-slate-500 ml-2">
                                    {item.standard} · {formatUnitPrice(item.unitPriceUsd)}
                                  </span>
                                </div>
                                <div className="text-right font-mono tabular-nums">
                                  <div className="font-semibold text-slate-900">
                                    {maskValue(formatUsd(item.usdValue))}
                                  </div>
                                  <div className="text-slate-500">
                                    {maskValue(`${item.balance.toLocaleString()} ${item.symbol}`)}
                                  </div>
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {tab === 'swap' && (
              <form onSubmit={handleSwap} className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 max-w-lg space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-base font-semibold text-slate-900">
                    Zero-Fee Swap (USDC → {activeToken?.symbol || 'Token'})
                  </h2>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleSyncPortfolio}
                    className="inline-flex items-center gap-1 min-h-[36px] text-xs font-medium text-blue-600 hover:text-blue-700 cursor-pointer shrink-0"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} /> Sync On-Chain
                  </button>
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs text-slate-600">Amount in USDC</label>
                    <button
                      type="button"
                      onClick={() => setSwapUsdc(String(activeWallet.usdcBalance))}
                      className="text-xs font-mono text-blue-600 hover:underline cursor-pointer"
                    >
                      Max: {activeWallet.usdcBalance.toLocaleString()}
                    </button>
                  </div>
                  <input
                    type="number"
                    min="1"
                    step="0.01"
                    value={swapUsdc}
                    onChange={(e) => setSwapUsdc(e.target.value)}
                    className={`${INPUT_CLASS} text-lg font-mono tabular-nums`}
                  />
                </div>
                <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between gap-2 text-xs">
                  <span className="text-slate-600">Estimated Receive ({activeToken?.liquidityPool.dex || 'DEX'})</span>
                  <span className="font-mono font-semibold text-slate-900 text-sm tabular-nums">
                    {estTokenOut.toFixed(4)} {activeToken?.symbol}
                  </span>
                </div>
                <div className="flex items-center justify-between text-xs text-emerald-700">
                  <span className="inline-flex items-center gap-1 font-medium">
                    <ShieldCheck className="w-4 h-4 shrink-0" /> Network Fee Covered by {tenant.name}
                  </span>
                  <span className="font-mono">$0.00</span>
                </div>
                <button
                  type="submit"
                  disabled={busy || !activeToken || estTokenOut <= 0}
                  className="w-full min-h-[44px] py-2.5 text-sm font-semibold text-white rounded-lg cursor-pointer disabled:opacity-50"
                  style={{ backgroundColor: tenant.primaryColor }}
                >
                  {busy ? 'Swapping...' : `Swap USDC → ${activeToken?.symbol || 'Token'}`}
                </button>
              </form>
            )}

            {tab === 'send' && (
              <form onSubmit={handleSend} className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 max-w-lg space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-base font-semibold text-slate-900">
                    Send {activeToken?.symbol || 'Token'} (Zero Gas)
                  </h2>
                  <button
                    type="button"
                    onClick={() => setScannerOpen(true)}
                    className="inline-flex items-center gap-1.5 px-3 min-h-[44px] text-xs font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                  >
                    <ScanLine className="w-3.5 h-3.5" /> Scan QR
                  </button>
                </div>
                <div>
                  <label className="block text-xs text-slate-600 mb-1">
                    Recipient Address ({activeVm === 'TRON' ? 'T... TRON' : '0x... EVM'})
                  </label>
                  <input
                    required
                    value={sendTo}
                    onChange={(e) => setSendTo(e.target.value)}
                    placeholder={activeVm === 'TRON' ? 'T...' : '0x...'}
                    className={`${INPUT_CLASS} font-mono`}
                  />
                  {!sendRecipientValid && (
                    <p className="mt-1 text-xs text-rose-700">
                      {activeVm === 'TRON'
                        ? 'Expected TRON Base58 address starting with T (34 chars).'
                        : 'Expected EVM 0x hex address (42 chars).'}
                    </p>
                  )}
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs text-slate-600">Amount ({activeToken?.symbol || 'Token'})</label>
                    <button
                      type="button"
                      onClick={() => setSendAmount(String(tokenBalance))}
                      className="text-xs font-mono text-blue-600 hover:underline cursor-pointer"
                    >
                      Max: {tokenBalance.toLocaleString()}
                    </button>
                  </div>
                  <input
                    required
                    type="number"
                    min="0.01"
                    step="0.01"
                    value={sendAmount}
                    onChange={(e) => setSendAmount(e.target.value)}
                    className={`${INPUT_CLASS} font-mono tabular-nums`}
                  />
                </div>
                <button
                  type="submit"
                  disabled={busy || !activeToken || !sendRecipientValid}
                  className="w-full min-h-[44px] py-2.5 text-sm font-semibold text-white rounded-lg cursor-pointer disabled:opacity-50"
                  style={{ backgroundColor: tenant.primaryColor }}
                >
                  {busy ? 'Sending...' : `Send ${activeToken?.symbol || 'Token'}`}
                </button>
              </form>
            )}

            {tab === 'receive' && (
              <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 max-w-lg space-y-5">
                <div>
                  <h2 className="text-base font-semibold text-slate-900">
                    Receive {activeToken?.symbol || 'USDC'} via QR
                  </h2>
                  <p className="mt-1 text-xs text-slate-600">
                    Share your wallet QR to deposit USDC or {activeToken?.symbol || 'tokens'}, or set a payment amount request.
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    Optional Payment Request Amount ({activeToken?.symbol || 'Tokens'})
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={receiveRequestAmount}
                    onChange={(e) => setReceiveRequestAmount(e.target.value)}
                    placeholder="Leave blank for raw wallet address QR"
                    className={`${INPUT_CLASS} font-mono tabular-nums`}
                  />
                </div>

                <div className="py-2 flex justify-center">
                  <QrCodeDisplay
                    value={receiveQrUri}
                    size={192}
                    label={receiveQrUri}
                    fileName={`${tenant.slug}-${activeToken?.symbol || 'wallet'}-qr.png`}
                  />
                </div>

                <div className="pt-4 border-t border-slate-200 flex items-center justify-between gap-2 text-xs">
                  <span className="text-slate-500">Sent USDC to this address on-chain?</span>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleSyncPortfolio}
                    className="inline-flex items-center gap-1.5 px-3 min-h-[44px] font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg cursor-pointer shrink-0"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} /> Sync Portfolio
                  </button>
                </div>
              </div>
            )}

            {tab === 'activity' && (
              <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
                <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
                  <h2 className="text-sm font-semibold text-slate-900">Recent Wallet Activity</h2>
                  <span className="text-xs text-slate-500 tabular-nums">{walletActivity.length} events</span>
                </div>
                <div className="divide-y divide-slate-100">
                  {walletActivity.length === 0 ? (
                    <div className="p-6 text-center text-xs text-slate-500">
                      No transactions recorded yet for {tenant.name}.
                    </div>
                  ) : (
                    walletActivity.map((ev) => {
                      const evChain = portal.chains.find((c) => c.chainId === ev.chainId) || activeChain;
                      const txUrl = getTxExplorerUrl(evChain, ev.txHash);
                      return (
                        <div key={ev.id} className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                          <div className="space-y-0.5 min-w-0">
                            <div className="font-medium text-slate-900">{ev.summary}</div>
                            <div className="font-mono text-slate-500 flex items-center gap-2 flex-wrap">
                              <span>{shortHex(ev.txHash, 10, 6)}</span>
                              <span aria-hidden="true">·</span>
                              <span>{new Date(ev.timestamp).toLocaleTimeString()}</span>
                              {txUrl && (
                                <a
                                  href={txUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-0.5 text-blue-600 hover:underline font-sans"
                                >
                                  Explorer <ExternalLink className="w-3 h-3" />
                                </a>
                              )}
                            </div>
                          </div>
                          <span className="shrink-0 font-mono text-emerald-700 font-medium">
                            {ev.feeSponsoredUsd > 0 ? `$0.00 fee (sponsored $${ev.feeSponsoredUsd.toFixed(3)})` : 'Confirmed'}
                          </span>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            )}

            {tab === 'security' && (
              <div className="space-y-4 max-w-lg">
                <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4">
                  <h2 className="text-base font-semibold text-slate-900">Wallet Preferences</h2>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    Customize notifications, label, and default network strictly for your wallet account.
                  </p>
                  <label className="flex items-center gap-2.5 min-h-[40px] text-xs font-medium text-slate-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={prefEmailReceipts}
                      onChange={(e) => setPrefEmailReceipts(e.target.checked)}
                      className="w-4 h-4 rounded border-slate-300 text-blue-600"
                    />
                    Email me transaction receipts
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1.5">Display Label</label>
                      <input
                        type="text"
                        maxLength={48}
                        value={prefDisplayLabel}
                        onChange={(e) => setPrefDisplayLabel(e.target.value)}
                        placeholder="e.g. Primary Treasury"
                        className={INPUT_CLASS}
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1.5">Preferred Network</label>
                      <select
                        value={prefChainId}
                        onChange={(e) => setPrefChainId(e.target.value)}
                        className={INPUT_CLASS}
                      >
                        <option value="">Tenant Default</option>
                        {tenantAllowedChains.map((c) => (
                          <option key={c.chainId} value={String(c.chainId)}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={prefBusy}
                    onClick={handleSavePreferences}
                    className="min-h-[44px] px-4 py-2 text-xs font-semibold text-white rounded-lg cursor-pointer disabled:opacity-60"
                    style={{ backgroundColor: tenant.primaryColor }}
                  >
                    {prefBusy ? 'Saving...' : 'Save Preferences'}
                  </button>
                  {tenant.mailPolicy?.supportEmail && (
                    <div className="pt-2 border-t border-slate-100 text-[11px] text-slate-500">
                      Need help with {tenant.name}? Contact{' '}
                      <a
                        href={`mailto:${tenant.mailPolicy.supportEmail}`}
                        className="font-medium underline"
                        style={{ color: tenant.primaryColor }}
                      >
                        {tenant.mailPolicy.supportEmail}
                      </a>
                    </div>
                  )}
                </div>

                <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-base font-semibold text-slate-900">Passkeys (Biometric / Hardware)</h2>
                    <span className="text-xs font-mono text-slate-500">{passkeys.length} active</span>
                  </div>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    Add a cryptographic WebAuthn passkey on this device so future sign-ins use Touch ID,
                    Face ID, Windows Hello, or a hardware security key.
                  </p>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      value={passkeyLabel}
                      onChange={(e) => setPasskeyLabel(e.target.value)}
                      maxLength={60}
                      placeholder="Label (e.g. MacBook Touch ID)"
                      className={INPUT_CLASS}
                    />
                    <button
                      type="button"
                      disabled={passkeyBusy}
                      onClick={handleAddPasskey}
                      className="min-h-[44px] px-4 py-2 text-xs font-semibold text-white rounded-lg cursor-pointer shrink-0 disabled:opacity-60"
                      style={{ backgroundColor: tenant.primaryColor }}
                    >
                      {passkeyBusy ? 'Saving...' : 'Add Passkey'}
                    </button>
                  </div>
                  {passkeys.length > 0 && (
                    <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg">
                      {passkeys.map((pk) => (
                        <div key={pk.id} className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs">
                          <div className="min-w-0">
                            <div className="font-medium text-slate-900 truncate">{pk.label}</div>
                            <div className="text-[11px] text-slate-500 font-mono">
                              {pk.algorithm} · Added {new Date(pk.createdAt).toLocaleDateString()}
                            </div>
                          </div>
                          <button
                            type="button"
                            disabled={passkeyBusy}
                            onClick={() => handleRemovePasskey(pk.id)}
                            aria-label={`Remove passkey ${pk.label}`}
                            className="min-h-[36px] inline-flex items-center gap-1 px-2.5 text-rose-700 hover:bg-rose-50 rounded-md cursor-pointer disabled:opacity-50"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            Remove
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4">
                  <h2 className="text-base font-semibold text-slate-900">Non-Custodial Key Backup</h2>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    Your private key is generated and held strictly in your browser. Back up your
                    signing key to retain direct control across all activated networks.
                  </p>
                  <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 space-y-2 text-xs">
                    <div className="flex flex-col sm:flex-row sm:justify-between gap-1">
                      <span className="text-slate-500">Owner Address</span>
                      <span className="font-mono text-slate-900 break-all">{activeWallet.ownerEoa}</span>
                    </div>
                    {clientSecretKey && (
                      <div className="pt-2 border-t border-slate-200">
                        <div className="flex items-center justify-between mb-1">
                          <span className="text-slate-500">Browser-Held Private Key</span>
                          <button
                            type="button"
                            onClick={() => setShowKey((v) => !v)}
                            className="inline-flex items-center gap-1 min-h-[36px] text-blue-600 cursor-pointer"
                          >
                            {showKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                            {showKey ? 'Hide' : 'Reveal'}
                          </button>
                        </div>
                        <div className="font-mono text-[11px] break-all text-slate-800">
                          {showKey ? clientSecretKey : '••••••••••••••••••••••••••••••••••••••••••••'}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </main>

      {/* Mobile Bottom Navigation Bar (compact <=15% height, >=44px touch targets) */}
      {activeWallet && (
        <nav
          aria-label="Wallet Navigation"
          className="md:hidden fixed bottom-0 inset-x-0 bg-white/95 backdrop-blur-md border-t border-slate-200 z-30 grid grid-cols-5 h-16"
        >
          {(
            [
              ['overview', 'Portfolio', Wallet],
              ['swap', 'Swap', ArrowDownUp],
              ['send', 'Send', Send],
              ['receive', 'Receive', QrCode],
              ['activity', 'Activity', History],
            ] as const
          ).map(([id, label, Icon]) => {
            const active = tab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => navigateTab(id)}
                className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium cursor-pointer ${
                  active ? 'text-slate-900' : 'text-slate-500'
                }`}
                style={active ? { color: tenant.primaryColor } : undefined}
              >
                <Icon className="w-4 h-4" />
                <span>{label}</span>
              </button>
            );
          })}
        </nav>
      )}

      <QrScannerModal
        isOpen={scannerOpen}
        onClose={() => setScannerOpen(false)}
        onScan={handleQrScanned}
        expectedVmType={activeVm}
        accentColor={tenant.primaryColor}
      />

      <OfflineIndicator
        onReconnect={() => {
          if (activeWallet) {
            void quietSyncAfterResume();
          }
        }}
      />

      <BackExitToast
        message={exitPromptMessage}
        hasBottomNav={Boolean(activeWallet)}
        onStay={dismissExitPrompt}
        onExit={confirmExitNow}
      />
    </div>
  );
};
