import React, { useEffect, useState } from 'react';
import { ethers } from 'ethers';
import {
  LayoutDashboard,
  Network,
  Coins,
  Building2,
  Wallet,
  ShieldCheck,
  FileCode2,
  Terminal,
  Menu,
  X,
  Lock,
  ExternalLink,
  LogOut,
  Mail,
  ListChecks,
  SlidersHorizontal,
  Wand2,
  BookOpen,
  GitBranch,
} from 'lucide-react';
import { api, setAdminBearerToken, type AdminAuthStatus } from './api';
import type { PlatformSnapshot } from './types';
import { ChainIcon, shortHex } from './components/ChainIcon';
import { OverviewView } from './components/OverviewView';
import { ChainsView } from './components/ChainsView';
import { TokenFactoryView } from './components/TokenFactoryView';
import { TenantsView } from './components/TenantsView';
import { WalletWidgetView } from './components/WalletWidgetView';
import { EscrowView } from './components/EscrowView';
import { ContractsView } from './components/ContractsView';
import { ApiDocsView } from './components/ApiDocsView';
import { MailSettingsView } from './components/MailSettingsView';
import { ChecklistView } from './components/ChecklistView';
import { AutomationView } from './components/AutomationView';
import { SetupWizardModal } from './components/SetupWizardModal';
import { TokenPlaybookView } from './components/TokenPlaybookView';
import { MultichainView } from './components/MultichainView';
import { UserWalletPortal } from './components/UserWalletPortal';

import {
  readSessionJson,
  removeSessionKey,
  useAndroidLifecycle,
  writeSessionJson,
} from './hooks/useAndroidLifecycle';
import { useBackNavigation } from './hooks/useBackNavigation';
import { BackExitToast, OfflineIndicator, PWAInstallButton } from './components/PwaStatusBar';

type NavTab =
  | 'overview'
  | 'checklist'
  | 'chains'
  | 'factory'
  | 'multichain'
  | 'playbook'
  | 'tenants'
  | 'wallet'
  | 'escrow'
  | 'mail'
  | 'automation'
  | 'contracts'
  | 'api';

const NAV_ITEMS: Array<{ id: NavTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'checklist', label: 'Go-Live Checklist', icon: ListChecks },
  { id: 'chains', label: 'Chains & Adapters', icon: Network },
  { id: 'factory', label: 'Token Factory', icon: Coins },
  { id: 'multichain', label: 'Multichain OFT', icon: GitBranch },
  { id: 'playbook', label: 'Token Playbook', icon: BookOpen },
  { id: 'tenants', label: 'Tenants & Relayer', icon: Building2 },
  { id: 'wallet', label: 'Wallet & Swap', icon: Wallet },
  { id: 'escrow', label: 'Escrow & Settlement', icon: ShieldCheck },
  { id: 'mail', label: 'SMTP & Mail', icon: Mail },
  { id: 'automation', label: 'Ops & Automation', icon: SlidersHorizontal },
  { id: 'contracts', label: 'Smart Contracts', icon: FileCode2 },
  { id: 'api', label: 'Docs & API', icon: Terminal },
];

const VALID_ADMIN_TABS = new Set<NavTab>(NAV_ITEMS.map((item) => item.id));
const ADMIN_ACTIVITY_STORAGE_KEY = 'arzrail_admin_activity_v1';

interface AdminActivityDraft {
  activeTab?: NavTab;
  selectedChainId?: number;
  scrollY?: number;
  savedAt?: number;
}

function resolveInitialAdminTab(draftTab?: NavTab): NavTab {
  if (typeof window !== 'undefined') {
    const t = new URLSearchParams(window.location.search).get('adminTab') as NavTab | null;
    if (t && VALID_ADMIN_TABS.has(t)) return t;
  }
  if (draftTab && VALID_ADMIN_TABS.has(draftTab)) return draftTab;
  return 'overview';
}

function resolveRouteState(): { mode: 'admin' | 'wallet'; tenantId?: string } {
  if (typeof window === 'undefined') {
    return { mode: 'wallet' };
  }
  const pathname = window.location.pathname;
  const params = new URLSearchParams(window.location.search);
  const isAdmin =
    pathname === '/admin' ||
    pathname.startsWith('/admin/') ||
    params.get('portal') === 'admin';

  return {
    mode: isAdmin ? 'admin' : 'wallet',
    tenantId: params.get('tenant') || undefined,
  };
}

export default function App() {
  const initial = resolveRouteState();
  const [portalMode, setPortalMode] = useState<'admin' | 'wallet'>(initial.mode);
  const [portalTenantId, setPortalTenantId] = useState<string | undefined>(initial.tenantId);

  useEffect(() => {
    const onPopState = () => {
      const next = resolveRouteState();
      setPortalMode(next.mode);
      setPortalTenantId(next.tenantId);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const openUserPortal = (tenantId?: string) => {
    const nextUrl = tenantId ? `/?tenant=${encodeURIComponent(tenantId)}` : '/';
    if (typeof window !== 'undefined') {
      window.history.pushState({ portal: 'wallet', tab: 'overview' }, '', nextUrl);
    }
    setPortalTenantId(tenantId);
    setPortalMode('wallet');
  };

  if (portalMode === 'wallet') {
    return <UserWalletPortal initialTenantId={portalTenantId} />;
  }

  return (
    <AdminConsole
      onOpenUserPortal={openUserPortal}
      onExternalPopState={() => {
        const next = resolveRouteState();
        setPortalMode(next.mode);
        setPortalTenantId(next.tenantId);
      }}
    />
  );
}

const AdminConsole: React.FC<{
  onOpenUserPortal: (tenantId?: string) => void;
  onExternalPopState: () => void;
}> = ({ onOpenUserPortal, onExternalPopState }) => {
  const initialDraft = readSessionJson<AdminActivityDraft>(ADMIN_ACTIVITY_STORAGE_KEY) || {};

  const [authStatus, setAuthStatus] = useState<AdminAuthStatus | null>(null);
  const [adminPassword, setAdminPassword] = useState('');
  const [adminPasswordConfirm, setAdminPasswordConfirm] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<NavTab>(() =>
    resolveInitialAdminTab(initialDraft.activeTab)
  );
  const [snapshot, setSnapshot] = useState<PlatformSnapshot | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [selectedChainId, setSelectedChainId] = useState<number>(
    initialDraft.selectedChainId || 137
  );
  const [connectedSigner, setConnectedSigner] = useState<string | null>(null);
  const [signerNotice, setSignerNotice] = useState<string | null>(null);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [wizardOpen, setWizardOpen] = useState(false);

  const persistAdminActivity = () => {
    writeSessionJson(ADMIN_ACTIVITY_STORAGE_KEY, {
      activeTab,
      selectedChainId,
      scrollY: typeof window !== 'undefined' ? Math.round(window.scrollY) : 0,
      savedAt: Date.now(),
    } satisfies AdminActivityDraft);
  };

  useEffect(() => {
    persistAdminActivity();
  }, [activeTab, selectedChainId]);

  const loadAdminState = async () => {
    setLoading(true);
    try {
      const data = await api.getState();
      setSnapshot(data);
      setLoadError(null);
      if (initialDraft.scrollY && initialDraft.scrollY > 0) {
        const y = initialDraft.scrollY;
        window.requestAnimationFrame(() => window.scrollTo(0, y));
      }
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Failed to load ArzRail engine.');
    } finally {
      setLoading(false);
    }
  };

  const quietRefreshAdminState = async () => {
    if (!authStatus?.authenticated) return;
    try {
      const data = await api.getState();
      setSnapshot(data);
      setLoadError(null);
    } catch {
      // Keep active admin view intact on background refresh error
    }
  };

  useAndroidLifecycle({
    onBackground: () => {
      persistAdminActivity();
    },
    onResume: ({ hiddenDurationMs, fromBfCache }) => {
      if (authStatus?.authenticated && (hiddenDurationMs >= 30_000 || fromBfCache)) {
        void quietRefreshAdminState();
      }
    },
    protectUnload: authBusy || loading,
  });

  const {
    navigateTab,
    exitPromptMessage,
    dismissExitPrompt,
    confirmExitNow,
  } = useBackNavigation<NavTab>({
    portal: 'admin',
    currentTab: activeTab,
    rootTab: 'overview',
    onTabChange: setActiveTab,
    onExternalPopState,
    dismissTopLayer: () => {
      if (mobileNavOpen) {
        setMobileNavOpen(false);
        return true;
      }
      if (wizardOpen) {
        setWizardOpen(false);
        return true;
      }
      return false;
    },
    isBusy: authBusy || loading,
    hasDraft: Boolean(snapshot && activeTab !== 'overview'),
    queryParam: 'adminTab',
  });

  useEffect(() => {
    setLoading(true);
    api
      .getAdminAuthStatus()
      .then((status) => {
        setAuthStatus(status);
        if (status.authenticated) {
          void loadAdminState();
        } else {
          setLoading(false);
        }
      })
      .catch((err) => {
        setLoadError(err instanceof Error ? err.message : 'Failed to reach backend.');
        setLoading(false);
      });
  }, []);

  const handleBootstrap = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    if (adminPassword.length < 6) {
      setAuthError('Passcode must be at least 6 characters.');
      return;
    }
    if (adminPassword !== adminPasswordConfirm) {
      setAuthError('Passcodes do not match.');
      return;
    }
    setAuthBusy(true);
    try {
      const res = await api.bootstrapAdmin(adminPassword);
      setAdminBearerToken(res.token);
      setAuthStatus({
        envConfigured: res.envConfigured,
        bootstrapped: res.bootstrapped,
        authenticated: true,
      });
      setAdminPassword('');
      setAdminPasswordConfirm('');
      await loadAdminState();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Bootstrap failed.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthBusy(true);
    try {
      const res = await api.loginAdmin(adminPassword);
      setAdminBearerToken(res.token);
      setAuthStatus({
        envConfigured: res.envConfigured,
        bootstrapped: res.bootstrapped,
        authenticated: true,
      });
      setAdminPassword('');
      await loadAdminState();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleLogout = async () => {
    try {
      await api.logoutAdmin();
    } catch {
      // Ignore network errors on logout
    }
    setAdminBearerToken(null);
    removeSessionKey(ADMIN_ACTIVITY_STORAGE_KEY);
    setSnapshot(null);
    const status = await api.getAdminAuthStatus();
    setAuthStatus(status);
  };

  const handleConnectSigner = async () => {
    setSignerNotice(null);
    const eth = (window as unknown as { ethereum?: ethers.Eip1193Provider }).ethereum;
    if (!eth) {
      setSignerNotice('No browser EVM extension detected. Ledger Settlement mode remains fully active.');
      return;
    }
    try {
      const provider = new ethers.BrowserProvider(eth);
      const signer = await provider.getSigner();
      const addr = await signer.getAddress();
      setConnectedSigner(addr);
    } catch {
      setSignerNotice('Wallet connection was dismissed.');
    }
  };

  // Admin Bootstrap or Sign-In Gate (only reachable on /admin or ?portal=admin)
  if (!authStatus || !authStatus.authenticated) {
    const needsBootstrap = authStatus ? !authStatus.envConfigured && !authStatus.bootstrapped : false;
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col justify-center items-center p-4">
        <div className="w-full max-w-md bg-white border border-slate-200 rounded-2xl p-6 sm:p-7 space-y-6">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <rect width="24" height="24" rx="6" fill="#0F172A" />
                <path d="M7.5 12L12 7.5L16.5 12L12 16.5L7.5 12Z" stroke="#60A5FA" strokeWidth="1.75" />
                <circle cx="12" cy="12" r="1.5" fill="#FFFFFF" />
              </svg>
              <span className="font-display font-bold text-base text-slate-900">ArzRail Admin</span>
            </div>
            <button
              type="button"
              onClick={() => onOpenUserPortal()}
              className="inline-flex items-center gap-1 min-h-[36px] text-xs font-medium text-blue-600 hover:text-blue-700 cursor-pointer"
            >
              End-User Wallet <ExternalLink className="w-3.5 h-3.5" />
            </button>
          </div>

          {!authStatus ? (
            <div className="py-8 text-center text-sm text-slate-500">
              {loadError ? (
                <span className="text-rose-700">{loadError}</span>
              ) : (
                'Checking admin authentication...'
              )}
            </div>
          ) : (
            <>
              <div>
                <div className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500">
                  <Lock className="w-3.5 h-3.5" />
                  {needsBootstrap ? 'First-Run Admin Setup' : 'Admin Console Sign-In'}
                </div>
                <h1 className="mt-1 text-xl font-semibold text-slate-900">
                  {needsBootstrap ? 'Claim Admin Access' : 'Sign in to ArzRail Admin'}
                </h1>
                <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                  {needsBootstrap
                    ? 'No ADMIN_PASSCODE environment secret is set yet. Choose an admin passcode to claim control of this instance (persisted with scrypt hashing on the server).'
                    : authStatus.envConfigured
                      ? 'Enter the ADMIN_PASSCODE configured in your server environment.'
                      : 'Enter your claimed admin passcode to unlock token factory, chain adapter, and relayer controls.'}
                </p>
              </div>

              {authError && (
                <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-800">
                  {authError}
                </div>
              )}

              {needsBootstrap ? (
                <form onSubmit={handleBootstrap} className="space-y-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1.5">
                      New Admin Passcode (min 6 chars)
                    </label>
                    <input
                      required
                      type="password"
                      autoComplete="new-password"
                      minLength={6}
                      value={adminPassword}
                      onChange={(e) => setAdminPassword(e.target.value)}
                      placeholder="Enter admin passcode"
                      className="w-full min-h-[44px] px-3.5 py-2 text-base sm:text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600 transition-colors"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1.5">
                      Confirm Passcode
                    </label>
                    <input
                      required
                      type="password"
                      autoComplete="new-password"
                      minLength={6}
                      value={adminPasswordConfirm}
                      onChange={(e) => setAdminPasswordConfirm(e.target.value)}
                      placeholder="Re-enter passcode"
                      className="w-full min-h-[44px] px-3.5 py-2 text-base sm:text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600 transition-colors"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={authBusy}
                    className="w-full min-h-[44px] py-2.5 text-sm font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer disabled:opacity-60"
                  >
                    {authBusy ? 'Claiming Admin...' : 'Claim & Open Admin Console'}
                  </button>
                </form>
              ) : (
                <form onSubmit={handleLogin} className="space-y-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1.5">
                      Admin Passcode
                    </label>
                    <input
                      required
                      type="password"
                      autoComplete="current-password"
                      value={adminPassword}
                      onChange={(e) => setAdminPassword(e.target.value)}
                      placeholder="Enter passcode"
                      className="w-full min-h-[44px] px-3.5 py-2 text-base sm:text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600 transition-colors"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={authBusy}
                    className="w-full min-h-[44px] py-2.5 text-sm font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer disabled:opacity-60"
                  >
                    {authBusy ? 'Verifying...' : 'Sign In'}
                  </button>
                </form>
              )}
            </>
          )}

          <div className="pt-4 border-t border-slate-200 text-xs text-slate-500 flex items-center justify-between gap-2">
            <span>Are you an end user?</span>
            <button
              type="button"
              onClick={() => onOpenUserPortal()}
              className="font-medium text-blue-600 hover:text-blue-700 cursor-pointer"
            >
              Return to Web Wallet →
            </button>
          </div>
        </div>
        <OfflineIndicator />
        <BackExitToast
          message={exitPromptMessage}
          onStay={dismissExitPrompt}
          onExit={confirmExitNow}
        />
      </div>
    );
  }

  const activeNav = NAV_ITEMS.find((item) => item.id === activeTab) || NAV_ITEMS[0];

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 bg-white border-r border-slate-200 z-30">
        <div className="h-16 px-6 flex items-center gap-2.5 border-b border-slate-200 shrink-0">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <rect width="24" height="24" rx="6" fill="#0F172A" />
            <path d="M7.5 12L12 7.5L16.5 12L12 16.5L7.5 12Z" stroke="#60A5FA" strokeWidth="1.75" />
            <circle cx="12" cy="12" r="1.5" fill="#FFFFFF" />
          </svg>
          <span className="font-display font-bold text-base tracking-tight text-slate-900 whitespace-nowrap">
            ArzRail Admin
          </span>
        </div>

        <nav className="flex-1 px-3 py-5 space-y-1 overflow-y-auto">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => navigateTab(item.id)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-200 space-y-2.5">
          <PWAInstallButton />
          {snapshot && (
            <button
              onClick={() => setWizardOpen(true)}
              className="w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 transition-colors cursor-pointer"
            >
              <span>Setup Wizard</span>
              <Wand2 className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            onClick={() => onOpenUserPortal()}
            className="w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 transition-colors cursor-pointer"
          >
            <span>End-User Wallet App</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={handleLogout}
            className="w-full flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" /> Sign Out Admin
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={() => setMobileNavOpen(false)}
          />
          <aside className="relative w-72 max-w-[85vw] bg-white h-full border-r border-slate-200 flex flex-col z-10">
            <div className="h-16 px-5 flex items-center justify-between border-b border-slate-200">
              <span className="font-display font-bold text-base text-slate-900">ArzRail Admin</span>
              <button
                onClick={() => setMobileNavOpen(false)}
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
                aria-label="Close navigation"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="p-3 space-y-1 flex-1 overflow-y-auto">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    onClick={() => {
                      navigateTab(item.id);
                      setMobileNavOpen(false);
                    }}
                    className={`w-full min-h-[44px] flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium cursor-pointer ${
                      active
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
            <div className="p-4 border-t border-slate-200 space-y-2">
              <PWAInstallButton />
              {snapshot && (
                <button
                  onClick={() => {
                    setMobileNavOpen(false);
                    setWizardOpen(true);
                  }}
                  className="w-full min-h-[44px] flex items-center justify-between px-3 py-2 rounded-lg text-xs font-medium text-slate-800 bg-slate-100 cursor-pointer"
                >
                  <span>Setup Wizard</span>
                  <Wand2 className="w-3.5 h-3.5" />
                </button>
              )}
              <button
                onClick={() => {
                  setMobileNavOpen(false);
                  onOpenUserPortal();
                }}
                className="w-full min-h-[44px] flex items-center justify-between px-3 py-2 rounded-lg text-xs font-medium text-blue-700 bg-blue-50 cursor-pointer"
              >
                <span>End-User Wallet App</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() => {
                  setMobileNavOpen(false);
                  handleLogout();
                }}
                className="w-full min-h-[44px] flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" /> Sign Out Admin
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Column */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        <header className="h-16 bg-white border-b border-slate-200 px-4 sm:px-8 flex items-center justify-between gap-3 sticky top-0 z-20">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              onClick={() => setMobileNavOpen(true)}
              className="lg:hidden min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 cursor-pointer"
              aria-label="Open navigation"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm truncate">
              <span className="text-slate-400 hidden sm:inline">ArzRail</span>
              <span className="text-slate-300 hidden sm:inline">/</span>
              <span className="font-medium text-slate-900 truncate">{activeNav.label}</span>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <div className="lg:hidden">
              <PWAInstallButton compact />
            </div>

            {snapshot && (
              <div className="flex items-center gap-1.5 px-2.5 py-1.5 border border-slate-200 rounded-lg bg-slate-50">
                <ChainIcon chainId={selectedChainId} size={16} />
                <select
                  value={selectedChainId}
                  onChange={(e) => setSelectedChainId(Number(e.target.value))}
                  aria-label="Active Chain"
                  className="text-xs font-medium text-slate-800 bg-transparent focus:outline-none cursor-pointer max-w-[115px] sm:max-w-none"
                >
                  {snapshot.chains.map((c) => (
                    <option key={c.id} value={c.chainId}>
                      {c.shortName} · {c.vmType}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <button
              onClick={handleConnectSigner}
              className="px-3.5 py-2 min-h-[40px] text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {connectedSigner ? `Signer ${shortHex(connectedSigner)}` : 'Connect Signer'}
            </button>
          </div>
        </header>

        {signerNotice && (
          <div className="mx-4 sm:mx-8 mt-4 p-3 rounded-lg border border-slate-200 bg-white text-xs text-slate-700 flex items-center justify-between gap-3">
            <span>{signerNotice}</span>
            <button
              onClick={() => setSignerNotice(null)}
              className="text-slate-500 hover:text-slate-900 font-medium cursor-pointer shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        <main className="flex-1 px-4 sm:px-8 py-6 sm:py-7 max-w-[1360px] w-full mx-auto">
          {loading ? (
            <div className="space-y-4">
              <div className="h-8 w-64 bg-slate-200 rounded animate-pulse" />
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
                {[1, 2, 3, 4].map((i) => (
                  <div key={i} className="h-28 bg-white border border-slate-200 rounded-xl" />
                ))}
              </div>
            </div>
          ) : loadError || !snapshot ? (
            <div className="p-6 rounded-xl border border-rose-200 bg-rose-50 text-sm text-rose-800">
              {loadError || 'Unable to reach ArzRail backend.'}
            </div>
          ) : (
            <>
              {activeTab === 'overview' && (
                <OverviewView
                  snapshot={snapshot}
                  onNavigate={(tab) => navigateTab(tab as NavTab)}
                />
              )}
              {activeTab === 'checklist' && (
                <ChecklistView
                  snapshot={snapshot}
                  onSnapshot={setSnapshot}
                  onNavigate={(tab) => navigateTab(tab as NavTab)}
                  envPasscodeLocked={Boolean(authStatus?.envConfigured)}
                  onOpenWizard={() => setWizardOpen(true)}
                />
              )}
              {activeTab === 'chains' && (
                <ChainsView snapshot={snapshot} onSnapshot={setSnapshot} />
              )}
              {activeTab === 'factory' && (
                <TokenFactoryView
                  snapshot={snapshot}
                  selectedChainId={selectedChainId}
                  connectedSigner={connectedSigner}
                  onSnapshot={setSnapshot}
                  onOpenPlaybook={() => navigateTab('playbook')}
                  onOpenMultichain={() => navigateTab('multichain')}
                />
              )}
              {activeTab === 'multichain' && (
                <MultichainView
                  snapshot={snapshot}
                  onSnapshot={setSnapshot}
                  onOpenTab={(tab) => navigateTab(tab)}
                />
              )}
              {activeTab === 'playbook' && (
                <TokenPlaybookView
                  snapshot={snapshot}
                  onSnapshot={setSnapshot}
                  onNavigate={(tab) => navigateTab(tab as NavTab)}
                />
              )}
              {activeTab === 'tenants' && (
                <TenantsView
                  snapshot={snapshot}
                  onSnapshot={setSnapshot}
                  onOpenUserPortal={(tId) => onOpenUserPortal(tId)}
                />
              )}
              {activeTab === 'wallet' && (
                <WalletWidgetView
                  snapshot={snapshot}
                  onSnapshot={setSnapshot}
                  onOpenUserPortal={(tId) => onOpenUserPortal(tId)}
                />
              )}
              {activeTab === 'escrow' && (
                <EscrowView snapshot={snapshot} onSnapshot={setSnapshot} />
              )}
              {activeTab === 'mail' && (
                <MailSettingsView snapshot={snapshot} onSnapshot={setSnapshot} />
              )}
              {activeTab === 'automation' && (
                <AutomationView
                  snapshot={snapshot}
                  onSnapshot={setSnapshot}
                  onOpenWizard={() => setWizardOpen(true)}
                />
              )}
              {activeTab === 'contracts' && <ContractsView />}
              {activeTab === 'api' && (
                <ApiDocsView snapshot={snapshot} onSnapshot={setSnapshot} />
              )}
            </>
          )}
        </main>
      </div>
      {snapshot && (
        <SetupWizardModal
          isOpen={wizardOpen}
          onClose={() => setWizardOpen(false)}
          snapshot={snapshot}
          onSnapshot={setSnapshot}
          onNavigate={(tab) => navigateTab(tab as NavTab)}
        />
      )}
      <OfflineIndicator onReconnect={() => void quietRefreshAdminState()} />
      <BackExitToast
        message={exitPromptMessage}
        onStay={dismissExitPrompt}
        onExit={confirmExitNow}
      />
    </div>
  );
};
