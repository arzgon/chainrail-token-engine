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
  QrCode,
  ScanLine,
  History,
  RefreshCw,
} from 'lucide-react';
import { api, type PublicPortalSnapshot } from '../api';
import type { SmartWalletAccount } from '../types';
import { ChainIcon, shortHex } from './ChainIcon';
import {
  buildPaymentQrUri,
  QrCodeDisplay,
  QrScannerModal,
  type ParsedQrPayload,
} from './QrComponents';

interface UserWalletPortalProps {
  initialTenantId?: string;
}

type WalletTab = 'overview' | 'swap' | 'send' | 'receive' | 'activity' | 'security';

export const UserWalletPortal: React.FC<UserWalletPortalProps> = ({ initialTenantId }) => {
  const [portal, setPortal] = useState<PublicPortalSnapshot | null>(null);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [selectedTenantId, setSelectedTenantId] = useState<string>(initialTenantId || '');
  const [selectedTokenId, setSelectedTokenId] = useState<string>('');
  const [activeWallet, setActiveWallet] = useState<SmartWalletAccount | null>(null);
  const [clientSecretKey, setClientSecretKey] = useState<string | null>(null);
  const [showKey, setShowKey] = useState(false);

  const [email, setEmail] = useState('');
  const [authMethod, setAuthMethod] = useState<'email' | 'passkey' | 'browser-wallet'>('email');
  const [otpRequested, setOtpRequested] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [tab, setTab] = useState<WalletTab>('overview');

  const [swapUsdc, setSwapUsdc] = useState('25');
  const [sendTo, setSendTo] = useState('');
  const [sendAmount, setSendAmount] = useState('10');
  const [receiveRequestAmount, setReceiveRequestAmount] = useState('');
  const [scannerOpen, setScannerOpen] = useState(false);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  useEffect(() => {
    api
      .getPublicPortal()
      .then((data) => {
        setPortal(data);
        const targetTenant =
          data.tenants.find((t) => t.id === (initialTenantId || selectedTenantId)) ||
          data.tenants[0];
        if (targetTenant) {
          setSelectedTenantId(targetTenant.id);
          if (targetTenant.assignedTokenId) {
            setSelectedTokenId(targetTenant.assignedTokenId);
          }
        }
      })
      .catch((err) => {
        setLoadErr(err instanceof Error ? err.message : 'Unable to reach ArzRail service.');
      });
  }, []);

  const tenant = portal?.tenants.find((t) => t.id === selectedTenantId) || portal?.tenants[0];
  const tenantTokens = portal?.tokens.filter((t) => t.tenantId === tenant?.id) || [];
  const activeToken =
    tenantTokens.find((t) => t.id === selectedTokenId) ||
    portal?.tokens.find((t) => t.id === tenant?.assignedTokenId) ||
    tenantTokens[0];
  const activeChain = portal?.chains.find(
    (c) => c.chainId === (activeToken?.chainId || activeWallet?.chainId || tenant?.defaultChainId || 137)
  );

  const handleCopy = (id: string, val: string) => {
    navigator.clipboard.writeText(val);
    setCopied(id);
    setTimeout(() => setCopied(null), 1500);
  };

  const handleRequestOtp = async () => {
    if (!tenant) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.requestWalletOtp({ tenantId: tenant.id, email });
      setOtpRequested(true);
      setNotice(`Verification code sent to ${email}. Expires in ${res.expiresInMinutes} minutes.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send verification email.');
    } finally {
      setBusy(false);
    }
  };

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tenant) return;

    if (authMethod === 'email' && !otpRequested) {
      await handleRequestOtp();
      return;
    }

    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      let ownerAddress: string;
      let secretKey: string | null = null;

      if (authMethod === 'browser-wallet') {
        const eth = (window as unknown as { ethereum?: ethers.Eip1193Provider }).ethereum;
        if (!eth) {
          throw new Error('No browser EVM wallet detected. Choose Email OTP or Passkey instead.');
        }
        const provider = new ethers.BrowserProvider(eth);
        const signer = await provider.getSigner();
        ownerAddress = await signer.getAddress();
      } else {
        const clientWallet = ethers.Wallet.createRandom();
        ownerAddress = clientWallet.address;
        secretKey = clientWallet.privateKey;
      }

      const res = await api.authWallet({
        tenantId: tenant.id,
        email,
        authMethod,
        otpCode: authMethod === 'email' ? otpCode : undefined,
        chainId: activeToken?.chainId || tenant.defaultChainId,
        ownerEoa: ownerAddress,
      });

      setClientSecretKey(secretKey);
      setPortal(res.portal);
      setActiveWallet(res.wallet);
      setEmail('');
      setOtpCode('');
      setOtpRequested(false);
      setNotice('Non-custodial wallet unlocked. Your signing key stays in your browser.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in.');
    } finally {
      setBusy(false);
    }
  };

  const handleSyncBalance = async () => {
    if (!activeWallet) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.syncWalletBalances(activeWallet.id);
      setPortal(res.portal);
      setActiveWallet(res.wallet);
      setNotice(`Synced on-chain balances at ${new Date(res.syncedAt).toLocaleTimeString()} ($${res.onChainUsdc} USDC).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'On-chain balance sync failed.');
    } finally {
      setBusy(false);
    }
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
      const updatedWallet = res.portal.wallets.find((w) => w.id === activeWallet.id);
      if (updatedWallet) setActiveWallet(updatedWallet);
      setNotice(`Swapped ${swapUsdc} USDC → ${res.tokenOut} ${activeToken.symbol} with $0.00 gas fee.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Swap failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeWallet || !activeToken) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.gaslessTransfer({
        walletId: activeWallet.id,
        tokenId: activeToken.id,
        toAddress: sendTo,
        amount: Number(sendAmount),
      });
      setPortal(res.portal);
      const updatedWallet = res.portal.wallets.find((w) => w.id === activeWallet.id);
      if (updatedWallet) setActiveWallet(updatedWallet);
      setNotice(`Sent ${sendAmount} ${activeToken.symbol} → ${shortHex(sendTo)} ($0.00 fee).`);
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
    setTab('send');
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

  if (!portal) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6 text-sm text-slate-600">
        Loading ArzRail wallet...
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
          <span className="font-display font-semibold text-sm sm:text-base text-slate-900 truncate">
            {tenant.name} Wallet
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {tenantTokens.length > 1 && activeWallet && (
            <select
              value={activeToken?.id || ''}
              onChange={(e) => setSelectedTokenId(e.target.value)}
              aria-label="Select Network Token"
              className="hidden sm:block px-2.5 py-1.5 text-xs font-medium border border-slate-300 rounded-lg bg-white"
            >
              {tenantTokens.map((tok) => (
                <option key={tok.id} value={tok.id}>
                  {tok.symbol} · {tok.chainName}
                </option>
              ))}
            </select>
          )}

          {portal.tenants.length > 1 && (
            <select
              value={tenant.id}
              onChange={(e) => {
                const nextId = e.target.value;
                setSelectedTenantId(nextId);
                const nextTenant = portal.tenants.find((t) => t.id === nextId);
                setSelectedTokenId(nextTenant?.assignedTokenId || '');
                setActiveWallet(null);
                setOtpRequested(false);
                setOtpCode('');
                setNotice(null);
                setError(null);
              }}
              aria-label="Select App"
              className="px-2.5 py-1.5 min-h-[38px] text-xs font-medium border border-slate-300 rounded-lg bg-white max-w-[140px] sm:max-w-[200px]"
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
        className={`flex-1 max-w-4xl w-full mx-auto px-4 sm:px-6 py-5 sm:py-8 ${
          activeWallet ? 'pb-24 md:pb-8' : ''
        }`}
      >
        {!activeWallet ? (
          <div className="grid grid-cols-1 md:grid-cols-12 gap-6 sm:gap-8 items-start">
            <div className="md:col-span-7 bg-white border border-slate-200 rounded-2xl p-5 sm:p-8 space-y-6">
              <div>
                <div className="text-xs font-medium text-slate-500">
                  {activeChain?.name} ({activeChain?.vmType}) · Zero Network Fees
                </div>
                <h1 className="mt-1 text-xl sm:text-2xl font-semibold text-slate-900 text-balance">
                  Access Your Non-Custodial {activeToken?.symbol || tenant.name} Wallet
                </h1>
                <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                  Verify your email via OTP, use a Passkey, or connect a browser wallet. You hold
                  your signing key directly while {tenant.name} sponsors network gas and TRON energy.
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
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      if (otpRequested) {
                        setOtpRequested(false);
                        setOtpCode('');
                      }
                    }}
                    placeholder="you@example.com"
                    className="w-full min-h-[44px] px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">Sign-In Method</label>
                  <div className="grid grid-cols-3 gap-2">
                    {(
                      [
                        ['email', 'Email OTP'],
                        ['passkey', 'Passkey'],
                        ['browser-wallet', 'Browser Wallet'],
                      ] as const
                    ).map(([m, label]) => (
                      <button
                        type="button"
                        key={m}
                        onClick={() => {
                          setAuthMethod(m);
                          setOtpRequested(false);
                          setOtpCode('');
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
                </div>

                {authMethod === 'email' && !portal.mailEnabled && (
                  <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
                    SMTP mail delivery is not configured yet. Configure your Docker Mailserver in admin settings or sign in with Passkey / Browser Wallet.
                  </div>
                )}

                {authMethod === 'email' && otpRequested && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <label className="block text-xs font-medium text-slate-700">6-Digit Email Code</label>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={handleRequestOtp}
                        className="text-xs font-medium text-blue-600 hover:text-blue-700 cursor-pointer"
                      >
                        Resend code
                      </button>
                    </div>
                    <input
                      required
                      inputMode="numeric"
                      pattern="[0-9]{6}"
                      maxLength={6}
                      value={otpCode}
                      onChange={(e) => setOtpCode(e.target.value)}
                      placeholder="123456"
                      className="w-full min-h-[44px] px-3.5 py-2.5 text-base font-mono tracking-[0.25em] border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                )}

                <button
                  type="submit"
                  disabled={busy || (authMethod === 'email' && !portal.mailEnabled)}
                  className="w-full min-h-[44px] py-2.5 text-sm font-semibold text-white rounded-lg cursor-pointer disabled:opacity-55"
                  style={{ backgroundColor: tenant.primaryColor }}
                >
                  {busy
                    ? 'Processing...'
                    : authMethod === 'email' && !otpRequested
                      ? 'Send Verification Code'
                      : 'Unlock My Wallet'}
                </button>
              </form>
            </div>

            <div className="md:col-span-5 bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4">
              <h2 className="text-sm font-semibold text-slate-900">Built for Instant Payments</h2>
              <div className="space-y-3 text-xs text-slate-600 leading-relaxed">
                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                  <div className="font-semibold text-slate-900">1. Zero Gas / Zero TRX Required</div>
                  <div className="mt-0.5">
                    {activeChain?.vmType === 'TRON'
                      ? 'TRON Bandwidth & Energy are covered automatically so you never need TRX.'
                      : 'Network gas fees are relayed seamlessly so you never need POL or ETH.'}
                  </div>
                </div>
                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                  <div className="font-semibold text-slate-900">2. QR Scan &amp; Payment Requests</div>
                  <div className="mt-0.5">
                    Scan recipient QR codes with your camera or share a payment-request QR code.
                  </div>
                </div>
                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                  <div className="font-semibold text-slate-900">3. Non-Custodial Key Control</div>
                  <div className="mt-0.5">
                    Export your browser-held signing key anytime from Keys &amp; Backup.
                  </div>
                </div>
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-5">
            {/* Wallet Hero Card */}
            <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                <div className="space-y-1.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <ChainIcon chainId={activeToken?.chainId || activeWallet.chainId} size={18} />
                    <span className="font-medium text-slate-700">{activeChain?.name}</span>
                    <span aria-hidden="true">·</span>
                    <span className="truncate">{activeWallet.email}</span>
                  </div>
                  <div className="text-2xl sm:text-3xl font-semibold text-slate-900 font-mono tabular-nums">
                    {activeToken
                      ? `${(activeWallet.tokenBalances[activeToken.id] || 0).toLocaleString()} ${activeToken.symbol}`
                      : `${activeWallet.usdcBalance.toLocaleString()} USDC`}
                  </div>
                  <button
                    onClick={() => handleCopy('addr', activeWallet.smartAccountAddress)}
                    className="inline-flex items-center gap-1.5 font-mono text-xs text-slate-600 hover:text-blue-600 cursor-pointer break-all text-left"
                  >
                    <span className="hidden sm:inline">{activeWallet.smartAccountAddress}</span>
                    <span className="sm:hidden">{shortHex(activeWallet.smartAccountAddress, 10, 8)}</span>
                    {copied === 'addr' ? (
                      <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    ) : (
                      <Copy className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    )}
                  </button>
                </div>

                <div className="flex flex-wrap items-center justify-between sm:justify-end gap-3 pt-3 sm:pt-0 border-t sm:border-t-0 border-slate-100">
                  <div className="text-left sm:text-right text-xs">
                    <div className="text-slate-500">USDC Balance</div>
                    <div className="font-mono font-semibold text-slate-900 tabular-nums text-sm">
                      ${activeWallet.usdcBalance.toLocaleString()} USDC
                    </div>
                  </div>
                  <button
                    onClick={() => {
                      setActiveWallet(null);
                      setClientSecretKey(null);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 min-h-[40px] text-xs font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" /> Lock
                  </button>
                </div>
              </div>

              {/* Quick Actions Bar */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setTab('receive')}
                  className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-800 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-xl cursor-pointer"
                >
                  <QrCode className="w-4 h-4" /> Receive QR
                </button>
                <button
                  type="button"
                  onClick={() => setScannerOpen(true)}
                  className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-white rounded-xl cursor-pointer"
                  style={{ backgroundColor: tenant.primaryColor }}
                >
                  <ScanLine className="w-4 h-4" /> Scan &amp; Pay
                </button>
                <button
                  type="button"
                  onClick={() => setTab('swap')}
                  className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-800 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-xl cursor-pointer"
                >
                  <ArrowDownUp className="w-4 h-4" /> Swap USDC
                </button>
                <button
                  type="button"
                  onClick={() => setTab('security')}
                  className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-800 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-xl cursor-pointer"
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
                  ['overview', 'Balances', Wallet],
                  ['swap', 'Swap USDC', ArrowDownUp],
                  ['send', 'Send', Send],
                  ['receive', 'Receive QR', QrCode],
                  ['activity', 'Activity', History],
                  ['security', 'Keys & Backup', KeyRound],
                ] as const
              ).map(([id, label, Icon]) => (
                <button
                  key={id}
                  onClick={() => setTab(id)}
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
                {tenantTokens.length > 1 && (
                  <div className="sm:hidden bg-white border border-slate-200 rounded-xl p-3">
                    <label className="block text-xs font-medium text-slate-600 mb-1">
                      Active Chain Token
                    </label>
                    <select
                      value={activeToken?.id || ''}
                      onChange={(e) => setSelectedTokenId(e.target.value)}
                      className="w-full min-h-[44px] px-3 py-2 text-xs font-medium border border-slate-300 rounded-lg bg-white"
                    >
                      {tenantTokens.map((tok) => (
                        <option key={tok.id} value={tok.id}>
                          {tok.symbol} · {tok.chainName}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div className="bg-white border border-slate-200 rounded-2xl divide-y divide-slate-100">
                  {activeToken && (
                    <div className="p-5 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <ChainIcon chainId={activeToken.chainId} size={28} />
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-900 truncate">{activeToken.name}</div>
                          <div className="text-xs text-slate-500">
                            {activeToken.chainName} · {activeToken.tokenStandard}
                          </div>
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="font-mono font-semibold text-slate-900 tabular-nums">
                          {(activeWallet.tokenBalances[activeToken.id] || 0).toLocaleString()} {activeToken.symbol}
                        </div>
                        <div className="text-xs text-slate-500 tabular-nums">
                          $
                          {(
                            (activeWallet.tokenBalances[activeToken.id] || 0) *
                            activeToken.liquidityPool.priceUsdc
                          ).toFixed(2)}{' '}
                          USD
                        </div>
                      </div>
                    </div>
                  )}

                  <div className="p-5 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-7 h-7 rounded-full bg-blue-100 text-blue-700 font-bold text-xs flex items-center justify-center shrink-0">
                        $
                      </div>
                      <div className="min-w-0">
                        <div className="font-semibold text-slate-900">USD Coin (USDC)</div>
                        <div className="text-xs text-slate-500">Deposit USDC to your address on {activeChain?.name}</div>
                      </div>
                    </div>
                    <div className="text-right shrink-0 space-y-1">
                      <div className="font-mono font-semibold text-slate-900 tabular-nums">
                        {activeWallet.usdcBalance.toLocaleString()} USDC
                      </div>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={handleSyncBalance}
                        className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:text-blue-700 cursor-pointer disabled:opacity-50"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} /> Sync On-Chain Balance
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {tab === 'swap' && (
              <form onSubmit={handleSwap} className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 max-w-lg space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-semibold text-slate-900">
                    Zero-Fee Swap (USDC → {activeToken?.symbol || 'Token'})
                  </h2>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleSyncBalance}
                    className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:text-blue-700 cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" /> Sync On-Chain
                  </button>
                </div>
                <div>
                  <label className="block text-xs text-slate-600 mb-1">Amount in USDC</label>
                  <input
                    type="number"
                    min="1"
                    step="0.01"
                    value={swapUsdc}
                    onChange={(e) => setSwapUsdc(e.target.value)}
                    className="w-full min-h-[44px] px-3.5 py-2.5 text-lg font-mono tabular-nums border border-slate-300 rounded-lg"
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
                    className="inline-flex items-center gap-1.5 px-3 min-h-[40px] text-xs font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                  >
                    <ScanLine className="w-3.5 h-3.5" /> Scan QR
                  </button>
                </div>
                <div>
                  <label className="block text-xs text-slate-600 mb-1">
                    Recipient Address ({activeChain?.vmType === 'TRON' ? 'T... TRON' : '0x... EVM'})
                  </label>
                  <input
                    required
                    value={sendTo}
                    onChange={(e) => setSendTo(e.target.value)}
                    placeholder={activeChain?.vmType === 'TRON' ? 'T...' : '0x...'}
                    className="w-full min-h-[44px] px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-600 mb-1">Amount ({activeToken?.symbol || 'Token'})</label>
                  <input
                    required
                    type="number"
                    min="0.01"
                    step="0.01"
                    value={sendAmount}
                    onChange={(e) => setSendAmount(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg"
                  />
                </div>
                <button
                  type="submit"
                  disabled={busy || !activeToken}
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
                    className="w-full min-h-[44px] px-3.5 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg"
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

                <div className="pt-4 border-t border-slate-200 flex items-center justify-between text-xs">
                  <span className="text-slate-500">Sent USDC to this address on-chain?</span>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleSyncBalance}
                    className="inline-flex items-center gap-1.5 px-3 min-h-[40px] font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} /> Sync On-Chain Balance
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
                    walletActivity.map((ev) => (
                      <div key={ev.id} className="px-5 py-3.5 flex items-start justify-between gap-3 text-xs">
                        <div className="space-y-0.5 min-w-0">
                          <div className="font-medium text-slate-900">{ev.summary}</div>
                          <div className="font-mono text-slate-500">
                            {shortHex(ev.txHash, 10, 6)} · {new Date(ev.timestamp).toLocaleTimeString()}
                          </div>
                        </div>
                        <span className="shrink-0 font-mono text-emerald-700 font-medium">
                          {ev.feeSponsoredUsd > 0 ? `$0.00 fee (sponsored $${ev.feeSponsoredUsd.toFixed(3)})` : 'Confirmed'}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

            {tab === 'security' && (
              <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 max-w-lg space-y-4">
                <h2 className="text-base font-semibold text-slate-900">Non-Custodial Key Backup</h2>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Your private key is generated and held strictly in your browser. Back up your
                  signing key to retain direct control on {activeChain?.vmType === 'TRON' ? 'TRON' : 'EVM'}.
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
            )}
          </div>
        )}
      </main>

      {/* Mobile Bottom Navigation Bar (compact <=15% height, >=44px touch targets) */}
      {activeWallet && (
        <nav
          aria-label="Wallet Navigation"
          className="md:hidden fixed bottom-0 inset-x-0 bg-white border-t border-slate-200 z-30 grid grid-cols-5 h-16"
        >
          {(
            [
              ['overview', 'Assets', Wallet],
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
                onClick={() => setTab(id)}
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
        expectedVmType={activeChain?.vmType || 'EVM'}
        accentColor={tenant.primaryColor}
      />
    </div>
  );
};
