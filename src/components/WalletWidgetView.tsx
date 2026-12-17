import React, { useState } from 'react';
import { ethers } from 'ethers';
import {
  ArrowDownUp,
  Send,
  Wallet,
  Copy,
  Check,
  KeyRound,
  ShieldCheck,
  Code2,
  ExternalLink,
  QrCode,
  ScanLine,
  RefreshCw,
  PlusCircle,
} from 'lucide-react';
import { api } from '../api';
import type { PlatformSnapshot, SmartWalletAccount } from '../types';
import { ChainIcon, shortHex } from './ChainIcon';
import { QrCodeDisplay, QrScannerModal, type ParsedQrPayload } from './QrComponents';

interface WalletWidgetViewProps {
  snapshot: PlatformSnapshot;
  onSnapshot: (s: PlatformSnapshot) => void;
  onOpenUserPortal: (tenantId: string) => void;
}

export const WalletWidgetView: React.FC<WalletWidgetViewProps> = ({
  snapshot,
  onSnapshot,
  onOpenUserPortal,
}) => {
  const [selectedTenantId, setSelectedTenantId] = useState(snapshot.tenants[0]?.id || '');
  const [selectedWalletId, setSelectedWalletId] = useState(snapshot.wallets[0]?.id || '');
  const [widgetTab, setWidgetTab] = useState<'assets' | 'swap' | 'send' | 'qr'>('assets');
  const [scannerOpen, setScannerOpen] = useState(false);

  const [loginEmail, setLoginEmail] = useState('');
  const [authMethod, setAuthMethod] = useState<'email' | 'passkey' | 'browser-wallet'>('email');
  const [localPrivateKeyHint, setLocalPrivateKeyHint] = useState<string | null>(null);

  const [swapUsdc, setSwapUsdc] = useState('50');
  const [sendTo, setSendTo] = useState('');
  const [sendAmount, setSendAmount] = useState('25');

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastReceipt, setLastReceipt] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const tenant = snapshot.tenants.find((t) => t.id === selectedTenantId) || snapshot.tenants[0];
  const assignedToken = snapshot.tokens.find((tok) => tok.id === tenant?.assignedTokenId);
  const tenantWallets = snapshot.wallets.filter((w) => w.tenantId === tenant?.id);
  const activeWallet: SmartWalletAccount | undefined =
    tenantWallets.find((w) => w.id === selectedWalletId) || tenantWallets[0];
  const activeChain = snapshot.chains.find(
    (c) => c.chainId === (assignedToken?.chainId || tenant?.defaultChainId || 137)
  );

  const handleCopy = (k: string, val: string) => {
    navigator.clipboard.writeText(val);
    setCopiedKey(k);
    setTimeout(() => setCopiedKey(null), 1500);
  };

  const handleOnboard = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tenant) return;
    setBusy(true);
    setError(null);
    setLastReceipt(null);
    try {
      const clientSigner = ethers.Wallet.createRandom();
      setLocalPrivateKeyHint(`${clientSigner.address} (non-custodial key held client-side)`);

      const res = await api.authWallet({
        tenantId: tenant.id,
        email: loginEmail,
        authMethod,
        chainId: assignedToken?.chainId || tenant.defaultChainId,
        ownerEoa: clientSigner.address,
      });
      onSnapshot(res.snapshot || (await api.getState()));
      setSelectedWalletId(res.wallet.id);
      setLoginEmail('');
      setLastReceipt(`Non-custodial ${activeChain?.vmType || 'EVM'} wallet provisioned.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Onboarding failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleTreasuryCredit = async () => {
    if (!activeWallet) return;
    setBusy(true);
    setError(null);
    setLastReceipt(null);
    try {
      const res = await api.adminCreditWallet({ walletId: activeWallet.id, usdcDelta: 500 });
      onSnapshot(res.snapshot);
      setLastReceipt(`Treasury credited +$500 USDC to ${activeWallet.email}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Treasury credit failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleSyncOnChain = async () => {
    if (!activeWallet) return;
    setBusy(true);
    setError(null);
    setLastReceipt(null);
    try {
      const res = await api.syncWalletBalances(activeWallet.id);
      onSnapshot(await api.getState());
      setLastReceipt(`Synced on-chain USDC balance: $${res.onChainUsdc} USDC.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'On-chain balance sync failed.');
    } finally {
      setBusy(false);
    }
  };

  const usdcNum = Number(swapUsdc) || 0;
  let estimatedOut = 0;
  if (assignedToken?.liquidityPool.initialized && usdcNum > 0) {
    const feeMult = 1 - assignedToken.liquidityPool.feeTierBps / 1_000_000;
    const eff = usdcNum * feeMult;
    estimatedOut =
      (assignedToken.liquidityPool.tokenReserve * eff) /
      (assignedToken.liquidityPool.usdcReserve + eff);
  }

  const handleSwap = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeWallet || !assignedToken) return;
    setBusy(true);
    setError(null);
    setLastReceipt(null);
    try {
      const res = await api.gaslessSwap({
        walletId: activeWallet.id,
        tokenId: assignedToken.id,
        usdcAmount: Number(swapUsdc),
      });
      onSnapshot(res.snapshot || (await api.getState()));
      setLastReceipt(
        `Swapped ${swapUsdc} USDC → ${res.tokenOut} ${assignedToken.symbol} · ${res.sponsorMechanism}`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Swap failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeWallet || !assignedToken) return;
    setBusy(true);
    setError(null);
    setLastReceipt(null);
    try {
      const res = await api.gaslessTransfer({
        walletId: activeWallet.id,
        tokenId: assignedToken.id,
        toAddress: sendTo,
        amount: Number(sendAmount),
      });
      onSnapshot(res.snapshot || (await api.getState()));
      setLastReceipt(
        `Transferred ${sendAmount} ${assignedToken.symbol} → ${shortHex(sendTo)} · ${res.sponsorMechanism}`
      );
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
    setWidgetTab('send');
    setError(null);
    setLastReceipt(`Scanned QR recipient ${shortHex(parsed.address, 6, 4)}`);
  };

  const reactEmbedSnippet = tenant
    ? `import { ArzRailWallet } from '@arzrail/widget';

// Drop into your app or direct users to the standalone end-user wallet URL:
// ${typeof window !== 'undefined' ? window.location.origin : ''}/?tenant=${tenant.id}
export function PlayerWalletModal() {
  return (
    <ArzRailWallet
      tenantId="${tenant.id}"
      chainId={${assignedToken?.chainId || tenant.defaultChainId}}
      tokenAddress="${assignedToken?.contractAddress || '0x...'}"
      primaryColor="${tenant.primaryColor}"
      feeSponsorMode="${tenant.sponsorPolicy.mode}"
      onAuthenticated={(account) => console.log(account)}
    />
  );
}`
    : '// Create an App Tenant in Tenants & Relayer to generate an embed snippet.';

  return (
    <div className="space-y-6">
      <div className="pb-5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            White-Label Wallet Widget &amp; Fee-Sponsored Swap
          </h1>
          <p className="mt-1 text-sm text-slate-600 max-w-2xl">
            Embed this token-locked widget inside your app or direct users to the standalone
            End-User Web Wallet App powered by your Custom Meta-Tx Relayer &amp; TRON Energy Sponsor.
          </p>
        </div>
        {tenant && (
          <button
            onClick={() => onOpenUserPortal(tenant.id)}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 whitespace-nowrap shrink-0 cursor-pointer"
          >
            Launch Standalone User Wallet <ExternalLink className="w-4 h-4" />
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-8 items-start">
        {/* Left: Simulator Controls & Onboarding */}
        <div className="xl:col-span-6 space-y-5">
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <h2 className="text-base font-semibold text-slate-900">1. Select Tenant Context</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">App Tenant</label>
                <select
                  value={tenant?.id || ''}
                  onChange={(e) => {
                    setSelectedTenantId(e.target.value);
                    setError(null);
                    setLastReceipt(null);
                  }}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  {snapshot.tenants.length === 0 && <option value="">No tenants created yet</option>}
                  {snapshot.tenants.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Active User Wallet
                </label>
                <select
                  value={activeWallet?.id || ''}
                  onChange={(e) => setSelectedWalletId(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  {tenantWallets.length === 0 && <option value="">No wallets yet — onboard below</option>}
                  {tenantWallets.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.email} ({shortHex(w.smartAccountAddress)})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {activeWallet && (
              <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">
                    {activeWallet.vmType === 'TRON' ? 'TRON Account (T...)' : 'EVM Meta-Tx Account'}
                  </span>
                  <button
                    onClick={() => handleCopy('sa', activeWallet.smartAccountAddress)}
                    className="inline-flex items-center gap-1 font-mono text-slate-800 hover:text-blue-600 cursor-pointer"
                  >
                    {activeWallet.smartAccountAddress}
                    {copiedKey === 'sa' ? (
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="w-3.5 h-3.5 text-slate-400" />
                    )}
                  </button>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">Non-Custodial Owner Signer</span>
                  <span className="font-mono text-slate-700">{shortHex(activeWallet.ownerEoa, 8, 6)}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">Sponsored by Relayer</span>
                  <span className="font-mono tabular-nums text-emerald-700">
                    ${activeWallet.feesSponsoredUsd.toFixed(3)} USD
                    {activeWallet.vmType === 'TRON' && activeWallet.energyDelegatedUnits > 0
                      ? ` · ${activeWallet.energyDelegatedUnits.toLocaleString()} Energy`
                      : ` (0.00 ${activeChain?.nativeSymbol} user paid)`}
                  </span>
                </div>
                <div className="pt-2 border-t border-slate-200 flex flex-wrap items-center justify-end gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleSyncOnChain}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" /> Sync On-Chain
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleTreasuryCredit}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 cursor-pointer"
                  >
                    <PlusCircle className="w-3.5 h-3.5" /> Credit +$500 Treasury USDC
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Onboard New User Wallet */}
          <form
            onSubmit={handleOnboard}
            className="bg-white border border-slate-200 rounded-xl p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900">2. Provision Non-Custodial Wallet</h2>
              <KeyRound className="w-4 h-4 text-slate-400" />
            </div>
            <p className="text-xs text-slate-500">
              Creates a client-owned {activeChain?.vmType === 'TRON' ? 'TRON Base58Check (T...)' : 'EVM Meta-Tx'} wallet
              with zero-gas sponsorship. Credit Treasury USDC or deposit on-chain USDC above.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <input
                required
                type="email"
                value={loginEmail}
                onChange={(e) => setLoginEmail(e.target.value)}
                placeholder="user@domain.com"
                className="sm:col-span-2 px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
              <select
                value={authMethod}
                onChange={(e) => setAuthMethod(e.target.value as 'email' | 'passkey' | 'browser-wallet')}
                className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                <option value="email">Email (Admin Provision)</option>
                <option value="passkey">WebAuthn Passkey</option>
                <option value="browser-wallet">Browser Wallet</option>
              </select>
            </div>
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs text-slate-500 truncate">
                {localPrivateKeyHint || 'Keys stay client-side; server never holds custody.'}
              </span>
              <button
                type="submit"
                disabled={busy || !tenant}
                className="px-4 py-2 text-sm font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
              >
                Create Wallet
              </button>
            </div>
          </form>

          {/* Embed Snippet */}
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Code2 className="w-4 h-4 text-slate-500" />
                <h2 className="text-sm font-semibold text-slate-900">Drop-in React Widget Snippet</h2>
              </div>
              <button
                onClick={() => handleCopy('embed', reactEmbedSnippet)}
                className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:text-blue-700 cursor-pointer"
              >
                {copiedKey === 'embed' ? (
                  <>
                    <Check className="w-3.5 h-3.5" /> Copied
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" /> Copy Snippet
                  </>
                )}
              </button>
            </div>
            <pre className="p-4 rounded-lg bg-slate-950 text-slate-100 text-xs font-mono overflow-x-auto leading-relaxed">
              {reactEmbedSnippet}
            </pre>
          </div>
        </div>

        {/* Right: Live Embeddable White-Label Widget Preview */}
        <div className="xl:col-span-6 flex flex-col items-center">
          <div className="w-full max-w-md bg-slate-900 rounded-2xl p-5 shadow-lg">
            <div className="flex items-center justify-between text-xs text-slate-400 mb-3 px-1">
              <span>Embedded Widget Preview · {activeChain?.vmType || 'EVM'}</span>
              <span className="font-mono">
                {activeChain?.vmType === 'TRON' ? 'TRON Energy Sponsor' : 'Custom Relayer'}
              </span>
            </div>

            <div className="bg-white rounded-xl overflow-hidden border border-slate-200">
              <div
                className="px-5 py-4 text-white flex items-center justify-between"
                style={{ backgroundColor: tenant?.primaryColor || '#1D4ED8' }}
              >
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-lg bg-white/20 flex items-center justify-center font-bold text-xs">
                    {tenant?.logoMonogram || 'AZ'}
                  </div>
                  <div>
                    <div className="font-semibold text-sm leading-tight">{tenant?.name || 'ArzRail Wallet'}</div>
                    <div className="text-xs text-white/80 flex items-center gap-1.5">
                      <span>{activeChain?.name || 'Polygon PoS'}</span>
                      <span aria-hidden="true">·</span>
                      <span>Non-Custodial</span>
                    </div>
                  </div>
                </div>
                {activeWallet && (
                  <button
                    onClick={() => handleCopy('widget-addr', activeWallet.smartAccountAddress)}
                    className="px-2.5 py-1 rounded-md bg-white/15 hover:bg-white/25 font-mono text-xs flex items-center gap-1 cursor-pointer"
                  >
                    {shortHex(activeWallet.smartAccountAddress, 4, 4)}
                    {copiedKey === 'widget-addr' ? (
                      <Check className="w-3 h-3" />
                    ) : (
                      <Copy className="w-3 h-3" />
                    )}
                  </button>
                )}
              </div>

              <div className="grid grid-cols-4 border-b border-slate-200 bg-slate-50 text-xs font-medium">
                {[
                  ['assets', 'Balance', Wallet],
                  ['swap', 'Swap', ArrowDownUp],
                  ['send', 'Send', Send],
                  ['qr', 'QR', QrCode],
                ].map(([key, label, Icon]) => {
                  const active = widgetTab === key;
                  const IconComp = Icon as React.ComponentType<{ className?: string }>;
                  return (
                    <button
                      key={key as string}
                      onClick={() => {
                        setWidgetTab(key as 'assets' | 'swap' | 'send' | 'qr');
                        setError(null);
                      }}
                      className={`py-3 flex items-center justify-center gap-1 border-b-2 transition-colors cursor-pointer ${
                        active
                          ? 'bg-white text-slate-900 border-slate-900'
                          : 'text-slate-500 border-transparent hover:text-slate-800'
                      }`}
                    >
                      <IconComp className="w-3.5 h-3.5" />
                      {label as string}
                    </button>
                  );
                })}
              </div>

              <div className="p-5 space-y-4">
                {error && (
                  <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-800">
                    {error}
                  </div>
                )}
                {lastReceipt && (
                  <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800">
                    {lastReceipt}
                  </div>
                )}

                {!activeWallet ? (
                  <div className="py-8 text-center text-sm text-slate-500">
                    Onboard a player wallet on the left to interact with this widget.
                  </div>
                ) : widgetTab === 'assets' ? (
                  <div className="space-y-4">
                    <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
                      <div className="text-xs text-slate-500">
                        Token-Locked Balance ({assignedToken ? `${assignedToken.symbol} · ${assignedToken.tokenStandard}` : 'No Token'})
                      </div>
                      <div className="mt-1 text-3xl font-semibold text-slate-900 tabular-nums font-mono">
                        {assignedToken
                          ? `${(activeWallet.tokenBalances[assignedToken.id] || 0).toLocaleString()} ${assignedToken.symbol}`
                          : '—'}
                      </div>
                      {assignedToken && assignedToken.liquidityPool.initialized && (
                        <div className="mt-1 text-xs text-slate-500 tabular-nums">
                          Est. Value: $
                          {(
                            (activeWallet.tokenBalances[assignedToken.id] || 0) *
                            assignedToken.liquidityPool.priceUsdc
                          ).toFixed(2)}{' '}
                          USDC
                        </div>
                      )}
                    </div>

                    <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl">
                      {assignedToken && (
                        <div className="px-4 py-3 flex items-center justify-between">
                          <div className="flex items-center gap-2.5">
                            <ChainIcon chainId={assignedToken.chainId} size={24} />
                            <div>
                              <div className="text-sm font-medium text-slate-900">
                                {assignedToken.name}
                              </div>
                              <div className="text-xs text-slate-500">
                                {assignedToken.chainName} · {assignedToken.tokenStandard}
                              </div>
                            </div>
                          </div>
                          <div className="text-right font-mono tabular-nums text-sm font-semibold text-slate-900">
                            {(activeWallet.tokenBalances[assignedToken.id] || 0).toLocaleString()}{' '}
                            {assignedToken.symbol}
                          </div>
                        </div>
                      )}

                      <div className="px-4 py-3 flex items-center justify-between">
                        <div className="flex items-center gap-2.5">
                          <div className="w-6 h-6 rounded-full bg-blue-100 text-blue-700 font-bold text-xs flex items-center justify-center">
                            $
                          </div>
                          <div>
                            <div className="text-sm font-medium text-slate-900">USD Coin</div>
                            <div className="text-xs text-slate-500">Swap Funding Balance</div>
                          </div>
                        </div>
                        <div className="text-right font-mono tabular-nums text-sm font-semibold text-slate-900">
                          {activeWallet.usdcBalance.toLocaleString()} USDC
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center justify-between text-xs text-slate-500 pt-1">
                      <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                        <ShieldCheck className="w-3.5 h-3.5" />
                        {activeChain?.vmType === 'TRON'
                          ? 'TRON Energy Sponsor Active'
                          : 'Custom Relayer Active'}
                      </span>
                      <span>Unrelated tokens hidden</span>
                    </div>
                  </div>
                ) : widgetTab === 'swap' ? (
                  <form onSubmit={handleSwap} className="space-y-4">
                    <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
                      <div className="flex justify-between text-xs text-slate-500">
                        <span>Pay with USDC</span>
                        <span className="font-mono tabular-nums">
                          Balance: {activeWallet.usdcBalance.toLocaleString()}
                        </span>
                      </div>
                      <input
                        type="number"
                        min="1"
                        step="0.01"
                        value={swapUsdc}
                        onChange={(e) => setSwapUsdc(e.target.value)}
                        className="w-full text-xl font-mono font-semibold text-slate-900 bg-transparent focus:outline-none tabular-nums"
                      />
                    </div>

                    <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
                      <div className="flex justify-between text-xs text-slate-500">
                        <span>
                          Receive {assignedToken?.symbol || 'Token'} ({assignedToken?.liquidityPool.dex || 'DEX'})
                        </span>
                        <span>0% User Gas</span>
                      </div>
                      <div className="text-xl font-mono font-semibold text-slate-900 tabular-nums">
                        {estimatedOut > 0 ? `${estimatedOut.toFixed(4)} ${assignedToken?.symbol}` : '0.0000'}
                      </div>
                    </div>

                    <div className="text-xs text-slate-500 flex items-center justify-between px-1">
                      <span>Network Fee ({activeChain?.nativeSymbol})</span>
                      <span className="font-mono text-emerald-700 font-medium">
                        $0.00 (Relayer Sponsored)
                      </span>
                    </div>

                    <button
                      type="submit"
                      disabled={busy || !assignedToken || estimatedOut <= 0}
                      className="w-full py-2.5 text-sm font-semibold text-white rounded-lg transition-opacity disabled:opacity-50 cursor-pointer"
                      style={{ backgroundColor: tenant?.primaryColor || '#1D4ED8' }}
                    >
                      {busy ? 'Executing via Relayer...' : `Sponsored Swap USDC → ${assignedToken?.symbol || 'Token'}`}
                    </button>
                  </form>
                ) : widgetTab === 'send' ? (
                  <form onSubmit={handleTransfer} className="space-y-4">
                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label className="text-xs font-medium text-slate-700">
                          Recipient ({activeChain?.vmType === 'TRON' ? 'T... TRON' : '0x... EVM'})
                        </label>
                        <button
                          type="button"
                          onClick={() => setScannerOpen(true)}
                          className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:text-blue-700 cursor-pointer"
                        >
                          <ScanLine className="w-3.5 h-3.5" /> Scan QR
                        </button>
                      </div>
                      <input
                        required
                        value={sendTo}
                        onChange={(e) => setSendTo(e.target.value)}
                        placeholder={activeChain?.vmType === 'TRON' ? 'T...' : '0x...'}
                        className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1.5">
                        Amount ({assignedToken?.symbol || 'Token'})
                      </label>
                      <input
                        required
                        type="number"
                        min="0.01"
                        step="0.01"
                        value={sendAmount}
                        onChange={(e) => setSendAmount(e.target.value)}
                        className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg"
                      />
                    </div>
                    <div className="text-xs text-slate-500 flex items-center justify-between">
                      <span>Sponsor Relayer</span>
                      <span className="font-mono text-emerald-700 font-medium">$0.00 user fee</span>
                    </div>
                    <button
                      type="submit"
                      disabled={busy || !assignedToken}
                      className="w-full py-2.5 text-sm font-semibold text-white rounded-lg transition-opacity disabled:opacity-50 cursor-pointer"
                      style={{ backgroundColor: tenant?.primaryColor || '#1D4ED8' }}
                    >
                      {busy ? 'Relaying...' : `Send ${assignedToken?.symbol || 'Token'} Zero-Fee`}
                    </button>
                  </form>
                ) : (
                  <div className="py-2 flex flex-col items-center space-y-3">
                    <div className="text-xs text-slate-600 text-center">
                      Scan to deposit {assignedToken?.symbol || 'USDC'} on {activeChain?.name}
                    </div>
                    <QrCodeDisplay
                      value={activeWallet.smartAccountAddress}
                      size={168}
                      label={activeWallet.smartAccountAddress}
                      fileName={`${tenant?.slug || 'wallet'}-address-qr.png`}
                    />
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      <QrScannerModal
        isOpen={scannerOpen}
        onClose={() => setScannerOpen(false)}
        onScan={handleQrScanned}
        expectedVmType={activeChain?.vmType || 'EVM'}
        accentColor={tenant?.primaryColor || '#1D4ED8'}
      />
    </div>
  );
};
