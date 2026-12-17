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
} from 'lucide-react';
import { api } from '../api';
import type { PlatformSnapshot, SmartWalletAccount } from '../types';
import { ChainIcon, shortHex } from './ChainIcon';

interface WalletWidgetViewProps {
  snapshot: PlatformSnapshot;
  onSnapshot: (s: PlatformSnapshot) => void;
}

export const WalletWidgetView: React.FC<WalletWidgetViewProps> = ({ snapshot, onSnapshot }) => {
  const [selectedTenantId, setSelectedTenantId] = useState(snapshot.tenants[0]?.id || '');
  const [selectedWalletId, setSelectedWalletId] = useState(snapshot.wallets[0]?.id || '');
  const [widgetTab, setWidgetTab] = useState<'assets' | 'swap' | 'send'>('assets');

  // Non-custodial onboarding state
  const [loginEmail, setLoginEmail] = useState('');
  const [authMethod, setAuthMethod] = useState<'email' | 'google' | 'passkey'>('email');
  const [localPrivateKeyHint, setLocalPrivateKeyHint] = useState<string | null>(null);

  // Swap & Send inputs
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
      // Generate real non-custodial client-side owner keypair (never leaves browser)
      const clientSigner = ethers.Wallet.createRandom();
      setLocalPrivateKeyHint(`${clientSigner.address} (non-custodial owner key held client-side)`);

      const res = await api.authWallet({
        tenantId: tenant.id,
        email: loginEmail,
        authMethod,
        chainId: assignedToken?.chainId || tenant.defaultChainId,
        ownerEoa: clientSigner.address,
      });
      onSnapshot(res.snapshot);
      setSelectedWalletId(res.wallet.id);
      setLoginEmail('');
      setLastReceipt(`Non-custodial Smart Wallet ready · Owner EOA ${shortHex(clientSigner.address)}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Onboarding failed.');
    } finally {
      setBusy(false);
    }
  };

  // Estimate Uniswap V3 constant-product output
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
      onSnapshot(res.snapshot);
      setLastReceipt(
        `Swapped ${swapUsdc} USDC → ${res.tokenOut} ${assignedToken.symbol} · Gas paid by user: $0.00 (Paymaster $${res.gasSponsoredUsd.toFixed(3)})`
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
      onSnapshot(res.snapshot);
      setLastReceipt(
        `Transferred ${sendAmount} ${assignedToken.symbol} → ${shortHex(sendTo)} · Gas paid by user: $0.00`
      );
      setSendTo('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Transfer failed.');
    } finally {
      setBusy(false);
    }
  };

  const reactEmbedSnippet = tenant
    ? `import { ChainRailWallet } from '@chainrail/widget';

export function PlayerWalletModal() {
  return (
    <ChainRailWallet
      tenantId="${tenant.id}"
      chainId={${assignedToken?.chainId || tenant.defaultChainId}}
      tokenAddress="${assignedToken?.contractAddress || '0x...'}"
      primaryColor="${tenant.primaryColor}"
      sponsorGas={${tenant.paymasterPolicy.enabled}}
      onAuthenticated={(smartAccount) => console.log(smartAccount)}
    />
  );
}`
    : '';

  return (
    <div className="space-y-6">
      <div className="pb-5 border-b border-slate-200">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
          White-Label Non-Custodial Wallet &amp; Gasless Swap
        </h1>
        <p className="mt-1 text-sm text-slate-600 max-w-2xl">
          Preview the embeddable ERC-4337 Smart Wallet widget styled per tenant. The widget is
          token-locked to the tenant&apos;s custom ERC-20 asset and sponsors POL/ETH gas via Paymaster.
        </p>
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
                  {snapshot.tenants.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Active Player Wallet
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
              <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 space-y-1.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">ERC-4337 Smart Account</span>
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
                  <span className="text-slate-500">Total Gas Sponsored</span>
                  <span className="font-mono tabular-nums text-emerald-700">
                    ${activeWallet.gasSponsoredUsd.toFixed(3)} USD (0.00 {activeChain?.nativeSymbol} paid)
                  </span>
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
              <h2 className="text-base font-semibold text-slate-900">2. Onboard End-User (Non-Custodial)</h2>
              <KeyRound className="w-4 h-4 text-slate-400" />
            </div>
            <p className="text-xs text-slate-500">
              Generates an ECDSA owner keypair in the browser and derives a counterfactual ERC-4337
              Smart Account with $500 sandbox USDC to test gasless swaps.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <input
                required
                type="email"
                value={loginEmail}
                onChange={(e) => setLoginEmail(e.target.value)}
                placeholder="player@domain.com"
                className="sm:col-span-2 px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
              <select
                value={authMethod}
                onChange={(e) => setAuthMethod(e.target.value as 'email' | 'google' | 'passkey')}
                className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                <option value="email">Email OTP</option>
                <option value="google">Google OAuth</option>
                <option value="passkey">WebAuthn Passkey</option>
              </select>
            </div>
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs text-slate-500 truncate">
                {localPrivateKeyHint || 'Keys stay client-side; server never holds custody.'}
              </span>
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-2 text-sm font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
              >
                Create Smart Wallet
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
              <span>Embedded Iframe Preview · {tenant?.allowedOrigins[0] || 'localhost'}</span>
              <span className="font-mono">ERC-4337</span>
            </div>

            {/* White-label Widget Surface */}
            <div className="bg-white rounded-xl overflow-hidden border border-slate-200">
              {/* Branded Header */}
              <div
                className="px-5 py-4 text-white flex items-center justify-between"
                style={{ backgroundColor: tenant?.primaryColor || '#1D4ED8' }}
              >
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-lg bg-white/20 flex items-center justify-center font-bold text-xs">
                    {tenant?.logoMonogram || 'CR'}
                  </div>
                  <div>
                    <div className="font-semibold text-sm leading-tight">{tenant?.name}</div>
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

              {/* Navigation Tabs inside Widget */}
              <div className="grid grid-cols-3 border-b border-slate-200 bg-slate-50 text-xs font-medium">
                {[
                  ['assets', 'Balance', Wallet],
                  ['swap', 'Gasless Swap', ArrowDownUp],
                  ['send', 'Send', Send],
                ].map(([key, label, Icon]) => {
                  const active = widgetTab === key;
                  const IconComp = Icon as React.ComponentType<{ className?: string }>;
                  return (
                    <button
                      key={key as string}
                      onClick={() => {
                        setWidgetTab(key as 'assets' | 'swap' | 'send');
                        setError(null);
                      }}
                      className={`py-3 flex items-center justify-center gap-1.5 border-b-2 transition-colors cursor-pointer ${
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
                        Token-Locked Balance ({assignedToken ? assignedToken.symbol : 'No Token'})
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
                              <div className="text-xs text-slate-500">{assignedToken.chainName}</div>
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
                        <ShieldCheck className="w-3.5 h-3.5" /> Paymaster Gasless Mode Active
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
                        <span>Receive {assignedToken?.symbol || 'Token'} (Uniswap V3 Route)</span>
                        <span>0% User Gas</span>
                      </div>
                      <div className="text-xl font-mono font-semibold text-slate-900 tabular-nums">
                        {estimatedOut > 0 ? `${estimatedOut.toFixed(4)} ${assignedToken?.symbol}` : '0.0000'}
                      </div>
                    </div>

                    <div className="text-xs text-slate-500 flex items-center justify-between px-1">
                      <span>Network Gas Fee ({activeChain?.nativeSymbol})</span>
                      <span className="font-mono text-emerald-700 font-medium">
                        $0.00 (Sponsored by {tenant?.name})
                      </span>
                    </div>

                    <button
                      type="submit"
                      disabled={busy || !assignedToken || estimatedOut <= 0}
                      className="w-full py-2.5 text-sm font-semibold text-white rounded-lg transition-opacity disabled:opacity-50 cursor-pointer"
                      style={{ backgroundColor: tenant?.primaryColor || '#1D4ED8' }}
                    >
                      {busy ? 'Executing UserOp...' : `Gasless Swap USDC → ${assignedToken?.symbol || 'Token'}`}
                    </button>
                  </form>
                ) : (
                  <form onSubmit={handleTransfer} className="space-y-4">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1.5">
                        Recipient Smart Wallet / EVM Address
                      </label>
                      <input
                        required
                        value={sendTo}
                        onChange={(e) => setSendTo(e.target.value)}
                        placeholder="0x..."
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
                      <span>Paymaster Sponsorship</span>
                      <span className="font-mono text-emerald-700 font-medium">Included ($0.00 user gas)</span>
                    </div>
                    <button
                      type="submit"
                      disabled={busy || !assignedToken}
                      className="w-full py-2.5 text-sm font-semibold text-white rounded-lg transition-opacity disabled:opacity-50 cursor-pointer"
                      style={{ backgroundColor: tenant?.primaryColor || '#1D4ED8' }}
                    >
                      {busy ? 'Sending UserOp...' : `Send ${assignedToken?.symbol || 'Token'} Gaslessly`}
                    </button>
                  </form>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
