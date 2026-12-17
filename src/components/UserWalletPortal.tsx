import React, { useEffect, useState } from 'react';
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
  ArrowLeft,
} from 'lucide-react';
import { api, type PublicPortalSnapshot } from '../api';
import type { SmartWalletAccount } from '../types';
import { ChainIcon, shortHex } from './ChainIcon';

interface UserWalletPortalProps {
  initialTenantId?: string;
  onExitToAdmin: () => void;
}

export const UserWalletPortal: React.FC<UserWalletPortalProps> = ({
  initialTenantId,
  onExitToAdmin,
}) => {
  const [portal, setPortal] = useState<PublicPortalSnapshot | null>(null);
  const [selectedTenantId, setSelectedTenantId] = useState<string>(initialTenantId || '');
  const [activeWallet, setActiveWallet] = useState<SmartWalletAccount | null>(null);
  const [clientSecretKey, setClientSecretKey] = useState<string | null>(null);
  const [showKey, setShowKey] = useState(false);

  const [email, setEmail] = useState('');
  const [authMethod, setAuthMethod] = useState<'email' | 'google' | 'passkey'>('email');
  const [tab, setTab] = useState<'overview' | 'swap' | 'send' | 'security'>('overview');

  const [swapUsdc, setSwapUsdc] = useState('25');
  const [sendTo, setSendTo] = useState('');
  const [sendAmount, setSendAmount] = useState('10');

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  useEffect(() => {
    api.getPublicPortal().then((data) => {
      setPortal(data);
      const targetTenant =
        data.tenants.find((t) => t.id === (initialTenantId || selectedTenantId)) || data.tenants[0];
      if (targetTenant) {
        setSelectedTenantId(targetTenant.id);
      }
    });
  }, []);

  const tenant = portal?.tenants.find((t) => t.id === selectedTenantId) || portal?.tenants[0];
  const assignedToken = portal?.tokens.find((t) => t.id === tenant?.assignedTokenId);
  const activeChain = portal?.chains.find(
    (c) => c.chainId === (assignedToken?.chainId || tenant?.defaultChainId || 137)
  );
  const tenantWallets = portal?.wallets.filter((w) => w.tenantId === tenant?.id) || [];

  const handleCopy = (id: string, val: string) => {
    navigator.clipboard.writeText(val);
    setCopied(id);
    setTimeout(() => setCopied(null), 1500);
  };

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tenant) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      // Create client-side non-custodial signer in browser memory
      const clientWallet = ethers.Wallet.createRandom();
      setClientSecretKey(clientWallet.privateKey);

      const res = await api.authWallet({
        tenantId: tenant.id,
        email,
        authMethod,
        chainId: assignedToken?.chainId || tenant.defaultChainId,
        ownerEoa: clientWallet.address,
      });

      const refreshed = await api.getPublicPortal();
      setPortal(refreshed);
      setActiveWallet(res.wallet);
      setEmail('');
      setNotice('Non-custodial wallet unlocked. Your signing key stays in your browser.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in.');
    } finally {
      setBusy(false);
    }
  };

  const handleQuickDemoWallet = (w: SmartWalletAccount) => {
    setActiveWallet(w);
    setClientSecretKey(null);
    setError(null);
    setNotice(`Connected to ${w.email} wallet.`);
  };

  const usdcNum = Number(swapUsdc) || 0;
  let estTokenOut = 0;
  if (assignedToken?.liquidityPool.initialized && usdcNum > 0) {
    const feeMult = 1 - assignedToken.liquidityPool.feeTierBps / 1_000_000;
    const eff = usdcNum * feeMult;
    estTokenOut =
      (assignedToken.liquidityPool.tokenReserve * eff) /
      (assignedToken.liquidityPool.usdcReserve + eff);
  }

  const handleSwap = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeWallet || !assignedToken) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.gaslessSwap({
        walletId: activeWallet.id,
        tokenId: assignedToken.id,
        usdcAmount: Number(swapUsdc),
      });
      const refreshed = await api.getPublicPortal();
      setPortal(refreshed);
      const updatedWallet = refreshed.wallets.find((w) => w.id === activeWallet.id);
      if (updatedWallet) setActiveWallet(updatedWallet);
      setNotice(`Swapped ${swapUsdc} USDC → ${res.tokenOut} ${assignedToken.symbol} with $0.00 fee.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Swap failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeWallet || !assignedToken) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await api.gaslessTransfer({
        walletId: activeWallet.id,
        tokenId: assignedToken.id,
        toAddress: sendTo,
        amount: Number(sendAmount),
      });
      const refreshed = await api.getPublicPortal();
      setPortal(refreshed);
      const updatedWallet = refreshed.wallets.find((w) => w.id === activeWallet.id);
      if (updatedWallet) setActiveWallet(updatedWallet);
      setNotice(`Sent ${sendAmount} ${assignedToken.symbol} → ${shortHex(sendTo)} ($0.00 fee).`);
      setSendTo('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Transfer failed.');
    } finally {
      setBusy(false);
    }
  };

  if (!portal || !tenant) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6 text-sm text-slate-600">
        Loading ChainRail End-User Wallet Portal...
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {/* Clean Top Bar for End-User Web App */}
      <header className="h-16 bg-white border-b border-slate-200 px-4 sm:px-8 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div
            className="w-8 h-8 rounded-lg flex items-center justify-center text-white font-bold text-xs shrink-0"
            style={{ backgroundColor: tenant.primaryColor }}
          >
            {tenant.logoMonogram}
          </div>
          <span className="font-display font-semibold text-base text-slate-900 whitespace-nowrap">
            {tenant.name} Wallet
          </span>
        </div>

        <div className="flex items-center gap-3">
          <select
            value={tenant.id}
            onChange={(e) => {
              setSelectedTenantId(e.target.value);
              setActiveWallet(null);
              setNotice(null);
              setError(null);
            }}
            aria-label="Switch App Wallet"
            className="px-3 py-1.5 text-xs font-medium border border-slate-300 rounded-lg bg-white"
          >
            {portal.tenants.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>

          <button
            onClick={onExitToAdmin}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> Admin Console
          </button>
        </div>
      </header>

      <main className="flex-1 max-w-5xl w-full mx-auto px-4 sm:px-6 py-8">
        {!activeWallet ? (
          <div className="grid grid-cols-1 md:grid-cols-12 gap-8 items-start">
            <div className="md:col-span-7 bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 space-y-6">
              <div>
                <div className="text-xs font-medium text-slate-500">
                  Powered by ChainRail · {activeChain?.name} ({activeChain?.vmType})
                </div>
                <h1 className="mt-1 text-2xl font-semibold text-slate-900 text-balance">
                  Access Your Non-Custodial {assignedToken?.symbol || tenant.name} Wallet
                </h1>
                <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                  Sign in with your email or passkey. You retain full cryptographic ownership of
                  your wallet, while {tenant.name} covers all network gas and TRON energy fees for you.
                </p>
              </div>

              {error && (
                <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-800">
                  {error}
                </div>
              )}

              <form onSubmit={handleSignIn} className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">Email Address</label>
                  <input
                    required
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">Sign-In Method</label>
                  <div className="grid grid-cols-3 gap-2">
                    {(
                      [
                        ['email', 'Email OTP'],
                        ['passkey', 'Passkey'],
                        ['google', 'Google'],
                      ] as const
                    ).map(([m, label]) => (
                      <button
                        type="button"
                        key={m}
                        onClick={() => setAuthMethod(m)}
                        className={`py-2 text-xs font-medium rounded-lg border cursor-pointer ${
                          authMethod === m
                            ? 'border-slate-900 bg-slate-900 text-white'
                            : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={busy}
                  className="w-full py-2.5 text-sm font-semibold text-white rounded-lg cursor-pointer disabled:opacity-60"
                  style={{ backgroundColor: tenant.primaryColor }}
                >
                  {busy ? 'Creating Wallet...' : 'Continue to My Wallet'}
                </button>
              </form>

              {tenantWallets.length > 0 && (
                <div className="pt-5 border-t border-slate-200 space-y-2.5">
                  <div className="text-xs font-medium text-slate-500">
                    Or jump into an existing player wallet on {tenant.name}:
                  </div>
                  <div className="space-y-2">
                    {tenantWallets.map((w) => (
                      <button
                        key={w.id}
                        onClick={() => handleQuickDemoWallet(w)}
                        className="w-full px-3.5 py-2.5 rounded-lg border border-slate-200 hover:border-slate-300 bg-slate-50 flex items-center justify-between text-xs cursor-pointer"
                      >
                        <span className="font-medium text-slate-800">{w.email}</span>
                        <span className="font-mono text-slate-500">{shortHex(w.smartAccountAddress, 6, 5)}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="md:col-span-5 bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
              <h2 className="text-sm font-semibold text-slate-900">Why This Wallet Is Different</h2>
              <div className="space-y-3 text-xs text-slate-600 leading-relaxed">
                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                  <div className="font-semibold text-slate-900">1. Zero Gas / Zero TRX Required</div>
                  <div className="mt-0.5">
                    {activeChain?.vmType === 'TRON'
                      ? 'TRON Bandwidth & Energy are delegated automatically so you never need TRX.'
                      : 'Meta-transactions are relayed through ChainRail SponsorRelayerVault so you never need POL or ETH.'}
                  </div>
                </div>
                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                  <div className="font-semibold text-slate-900">2. Token-Locked Focus</div>
                  <div className="mt-0.5">
                    Only displays {assignedToken ? `${assignedToken.name} (${assignedToken.symbol})` : 'your app asset'} and USDC — zero spam tokens or clutter.
                  </div>
                </div>
                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                  <div className="font-semibold text-slate-900">3. Non-Custodial Key Control</div>
                  <div className="mt-0.5">
                    You can export your signing key anytime from the Security tab inside your wallet.
                  </div>
                </div>
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-6">
            {/* Wallet Hero Card */}
            <div className="bg-white border border-slate-200 rounded-2xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-xs text-slate-500">
                  <ChainIcon chainId={activeWallet.chainId} size={18} />
                  <span>{activeChain?.name}</span>
                  <span aria-hidden="true">·</span>
                  <span>{activeWallet.email}</span>
                </div>
                <div className="text-3xl font-semibold text-slate-900 font-mono tabular-nums">
                  {assignedToken
                    ? `${(activeWallet.tokenBalances[assignedToken.id] || 0).toLocaleString()} ${assignedToken.symbol}`
                    : `${activeWallet.usdcBalance.toLocaleString()} USDC`}
                </div>
                <div className="flex items-center gap-3 text-xs text-slate-500">
                  <button
                    onClick={() => handleCopy('addr', activeWallet.smartAccountAddress)}
                    className="inline-flex items-center gap-1 font-mono text-slate-700 hover:text-blue-600 cursor-pointer"
                  >
                    {activeWallet.smartAccountAddress}
                    {copied === 'addr' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5 text-slate-400" />}
                  </button>
                </div>
              </div>

              <div className="flex items-center gap-3">
                <div className="text-right text-xs">
                  <div className="text-slate-500">USDC Balance</div>
                  <div className="font-mono font-semibold text-slate-900 tabular-nums text-sm">
                    ${activeWallet.usdcBalance.toLocaleString()} USDC
                  </div>
                </div>
                <button
                  onClick={() => setActiveWallet(null)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" /> Lock Wallet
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

            {/* Navigation */}
            <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-xl w-fit">
              {(
                [
                  ['overview', 'Balances', Wallet],
                  ['swap', 'Swap USDC', ArrowDownUp],
                  ['send', 'Send', Send],
                  ['security', 'Keys & Backup', KeyRound],
                ] as const
              ).map(([id, label, Icon]) => (
                <button
                  key={id}
                  onClick={() => setTab(id)}
                  className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg cursor-pointer transition-colors ${
                    tab === id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" /> {label}
                </button>
              ))}
            </div>

            {tab === 'overview' && (
              <div className="bg-white border border-slate-200 rounded-2xl divide-y divide-slate-100">
                {assignedToken && (
                  <div className="p-5 flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <ChainIcon chainId={assignedToken.chainId} size={28} />
                      <div>
                        <div className="font-semibold text-slate-900">{assignedToken.name}</div>
                        <div className="text-xs text-slate-500">
                          {assignedToken.chainName} · {assignedToken.tokenStandard}
                        </div>
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="font-mono font-semibold text-slate-900 tabular-nums">
                        {(activeWallet.tokenBalances[assignedToken.id] || 0).toLocaleString()} {assignedToken.symbol}
                      </div>
                      <div className="text-xs text-slate-500 tabular-nums">
                        ${((activeWallet.tokenBalances[assignedToken.id] || 0) * assignedToken.liquidityPool.priceUsdc).toFixed(2)} USD
                      </div>
                    </div>
                  </div>
                )}

                <div className="p-5 flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className="w-7 h-7 rounded-full bg-blue-100 text-blue-700 font-bold text-xs flex items-center justify-center">
                      $
                    </div>
                    <div>
                      <div className="font-semibold text-slate-900">USD Coin (USDC)</div>
                      <div className="text-xs text-slate-500">Funding currency for instant swaps</div>
                    </div>
                  </div>
                  <div className="font-mono font-semibold text-slate-900 tabular-nums">
                    {activeWallet.usdcBalance.toLocaleString()} USDC
                  </div>
                </div>
              </div>
            )}

            {tab === 'swap' && (
              <form onSubmit={handleSwap} className="bg-white border border-slate-200 rounded-2xl p-6 max-w-lg space-y-4">
                <h2 className="text-base font-semibold text-slate-900">
                  Zero-Fee Swap (USDC → {assignedToken?.symbol})
                </h2>
                <div>
                  <label className="block text-xs text-slate-600 mb-1">Amount in USDC</label>
                  <input
                    type="number"
                    min="1"
                    step="0.01"
                    value={swapUsdc}
                    onChange={(e) => setSwapUsdc(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-lg font-mono tabular-nums border border-slate-300 rounded-lg"
                  />
                </div>
                <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between text-xs">
                  <span className="text-slate-600">Estimated Receive ({assignedToken?.liquidityPool.dex})</span>
                  <span className="font-mono font-semibold text-slate-900 text-sm tabular-nums">
                    {estTokenOut.toFixed(4)} {assignedToken?.symbol}
                  </span>
                </div>
                <div className="flex items-center justify-between text-xs text-emerald-700">
                  <span className="inline-flex items-center gap-1 font-medium">
                    <ShieldCheck className="w-4 h-4" /> Network Fee Covered by {tenant.name}
                  </span>
                  <span className="font-mono">$0.00</span>
                </div>
                <button
                  type="submit"
                  disabled={busy || !assignedToken || estTokenOut <= 0}
                  className="w-full py-2.5 text-sm font-semibold text-white rounded-lg cursor-pointer disabled:opacity-50"
                  style={{ backgroundColor: tenant.primaryColor }}
                >
                  {busy ? 'Swapping...' : `Swap USDC → ${assignedToken?.symbol}`}
                </button>
              </form>
            )}

            {tab === 'send' && (
              <form onSubmit={handleSend} className="bg-white border border-slate-200 rounded-2xl p-6 max-w-lg space-y-4">
                <h2 className="text-base font-semibold text-slate-900">
                  Send {assignedToken?.symbol} (Zero Gas)
                </h2>
                <div>
                  <label className="block text-xs text-slate-600 mb-1">
                    Recipient Address ({activeChain?.vmType === 'TRON' ? 'T... TRON' : '0x... EVM'})
                  </label>
                  <input
                    required
                    value={sendTo}
                    onChange={(e) => setSendTo(e.target.value)}
                    placeholder={activeChain?.vmType === 'TRON' ? 'T...' : '0x...'}
                    className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-600 mb-1">Amount ({assignedToken?.symbol})</label>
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
                <button
                  type="submit"
                  disabled={busy || !assignedToken}
                  className="w-full py-2.5 text-sm font-semibold text-white rounded-lg cursor-pointer disabled:opacity-50"
                  style={{ backgroundColor: tenant.primaryColor }}
                >
                  {busy ? 'Sending...' : `Send ${assignedToken?.symbol}`}
                </button>
              </form>
            )}

            {tab === 'security' && (
              <div className="bg-white border border-slate-200 rounded-2xl p-6 max-w-lg space-y-4">
                <h2 className="text-base font-semibold text-slate-900">Non-Custodial Key Backup</h2>
                <p className="text-xs text-slate-600 leading-relaxed">
                  ChainRail never stores your private key on any server. Your owner key controls
                  your {activeChain?.vmType === 'TRON' ? 'TRON' : 'EVM'} wallet directly.
                </p>
                <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 space-y-2 text-xs">
                  <div className="flex justify-between">
                    <span className="text-slate-500">Owner Address</span>
                    <span className="font-mono text-slate-900">{activeWallet.ownerEoa}</span>
                  </div>
                  {clientSecretKey && (
                    <div className="pt-2 border-t border-slate-200">
                      <div className="flex items-center justify-between mb-1">
                        <span className="text-slate-500">Browser-Held Private Key</span>
                        <button
                          onClick={() => setShowKey((v) => !v)}
                          className="inline-flex items-center gap-1 text-blue-600 cursor-pointer"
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
            )}
          </div>
        )}
      </main>
    </div>
  );
};
