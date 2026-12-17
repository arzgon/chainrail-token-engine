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
} from 'lucide-react';
import { api } from './api';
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

type NavTab =
  | 'overview'
  | 'chains'
  | 'factory'
  | 'tenants'
  | 'wallet'
  | 'escrow'
  | 'contracts'
  | 'api';

const NAV_ITEMS: Array<{ id: NavTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'chains', label: 'Chains & Adapters', icon: Network },
  { id: 'factory', label: 'Token Factory', icon: Coins },
  { id: 'tenants', label: 'Tenants & Branding', icon: Building2 },
  { id: 'wallet', label: 'Wallet & Swap', icon: Wallet },
  { id: 'escrow', label: 'Escrow & Settlement', icon: ShieldCheck },
  { id: 'contracts', label: 'Smart Contracts', icon: FileCode2 },
  { id: 'api', label: 'API & SDK', icon: Terminal },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('overview');
  const [snapshot, setSnapshot] = useState<PlatformSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [selectedChainId, setSelectedChainId] = useState<number>(137);
  const [connectedSigner, setConnectedSigner] = useState<string | null>(null);
  const [signerNotice, setSignerNotice] = useState<string | null>(null);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  useEffect(() => {
    api
      .getState()
      .then((data) => {
        setSnapshot(data);
        setLoading(false);
      })
      .catch((err) => {
        setLoadError(err instanceof Error ? err.message : 'Failed to load ChainRail engine.');
        setLoading(false);
      });
  }, []);

  const handleConnectSigner = async () => {
    setSignerNotice(null);
    const eth = (window as unknown as { ethereum?: ethers.Eip1193Provider }).ethereum;
    if (!eth) {
      setSignerNotice('No browser EVM extension detected. Sandbox Engine remains fully active.');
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
            ChainRail
          </span>
        </div>

        <nav className="flex-1 px-3 py-5 space-y-1 overflow-y-auto">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setActiveTab(item.id)}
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

        <div className="p-4 border-t border-slate-200 text-xs text-slate-500 space-y-1">
          <div className="font-medium text-slate-800">Primary Hub: Polygon PoS</div>
          <div>Pluggable Multi-Chain EVM</div>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={() => setMobileNavOpen(false)}
          />
          <aside className="relative w-64 bg-white h-full border-r border-slate-200 flex flex-col z-10">
            <div className="h-16 px-5 flex items-center justify-between border-b border-slate-200">
              <span className="font-display font-bold text-base text-slate-900">ChainRail</span>
              <button
                onClick={() => setMobileNavOpen(false)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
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
                      setActiveTab(item.id);
                      setMobileNavOpen(false);
                    }}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium cursor-pointer ${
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
          </aside>
        </div>
      )}

      {/* Main Column */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        {/* Top Header */}
        <header className="h-16 bg-white border-b border-slate-200 px-4 sm:px-8 flex items-center justify-between gap-4 sticky top-0 z-20">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setMobileNavOpen(true)}
              className="lg:hidden p-2 rounded-lg text-slate-600 hover:bg-slate-100 cursor-pointer"
              aria-label="Open navigation"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm truncate">
              <span className="text-slate-400 hidden sm:inline">ChainRail</span>
              <span className="text-slate-300 hidden sm:inline">/</span>
              <span className="font-medium text-slate-900 truncate">{activeNav.label}</span>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {snapshot && (
              <div className="hidden sm:flex items-center gap-2 px-3 py-1.5 border border-slate-200 rounded-lg bg-slate-50">
                <ChainIcon chainId={selectedChainId} size={18} />
                <select
                  value={selectedChainId}
                  onChange={(e) => setSelectedChainId(Number(e.target.value))}
                  aria-label="Active EVM Chain"
                  className="text-xs font-medium text-slate-800 bg-transparent focus:outline-none cursor-pointer"
                >
                  {snapshot.chains.map((c) => (
                    <option key={c.id} value={c.chainId}>
                      {c.shortName} · {c.chainId}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <button
              onClick={handleConnectSigner}
              className="px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {connectedSigner ? `Signer ${shortHex(connectedSigner)}` : 'Connect Signer'}
            </button>
          </div>
        </header>

        {signerNotice && (
          <div className="mx-4 sm:mx-8 mt-4 p-3 rounded-lg border border-slate-200 bg-white text-xs text-slate-700 flex items-center justify-between">
            <span>{signerNotice}</span>
            <button
              onClick={() => setSignerNotice(null)}
              className="text-slate-500 hover:text-slate-900 font-medium cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        <main className="flex-1 px-4 sm:px-8 py-7 max-w-[1360px] w-full mx-auto">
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
              {loadError || 'Unable to reach ChainRail backend.'}
            </div>
          ) : (
            <>
              {activeTab === 'overview' && (
                <OverviewView
                  snapshot={snapshot}
                  onNavigate={(tab) => setActiveTab(tab as NavTab)}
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
                />
              )}
              {activeTab === 'tenants' && (
                <TenantsView snapshot={snapshot} onSnapshot={setSnapshot} />
              )}
              {activeTab === 'wallet' && (
                <WalletWidgetView snapshot={snapshot} onSnapshot={setSnapshot} />
              )}
              {activeTab === 'escrow' && (
                <EscrowView snapshot={snapshot} onSnapshot={setSnapshot} />
              )}
              {activeTab === 'contracts' && <ContractsView />}
              {activeTab === 'api' && (
                <ApiDocsView snapshot={snapshot} onSnapshot={setSnapshot} />
              )}
            </>
          )}
        </main>
      </div>
    </div>
  );
}
