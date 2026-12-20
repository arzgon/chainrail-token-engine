import React, { useEffect, useRef, useState } from 'react';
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
import type { PlatformSnapshot, SmartWalletAccount, UserPortfolioSummary } from '../types';
import { ChainIcon, shortHex } from './ChainIcon';
import { QrCodeDisplay, QrScannerModal, type ParsedQrPayload } from './QrComponents';
import { getAddressExplorerUrl, isAddressValidForVm } from '../utils/explorer';

interface WalletWidgetViewProps {
  snapshot: PlatformSnapshot;
  onSnapshot: (s: PlatformSnapshot) => void;
  onOpenUserPortal: (tenantId: string) => void;
}

const INPUT_CLASS =
  'w-full min-h-[44px] px-3 py-2 text-base sm:text-sm border border-slate-300 rounded-lg bg-white text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600 transition-colors';

function formatUsd(val: number): string {
  return `$${val.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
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

  const [portfolio, setPortfolio] = useState<UserPortfolioSummary | null>(null);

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
  const copyTimerRef = useRef<number | null>(null);
  const submitLockRef = useRef(false);

  useEffect(() => {
    if (!selectedTenantId && snapshot.tenants.length > 0) {
      setSelectedTenantId(snapshot.tenants[0].id);
    }
  }, [snapshot.tenants, selectedTenantId]);

  const tenant = snapshot.tenants.find((t) => t.id === selectedTenantId) || snapshot.tenants[0];
  const assignedToken = snapshot.tokens.find((tok) => tok.id === tenant?.assignedTokenId);
  const tenantWallets = snapshot.wallets.filter((w) => w.tenantId === tenant?.id);

  useEffect(() => {
    if (tenantWallets.length > 0 && !tenantWallets.some((w) => w.id === selectedWalletId)) {
      setSelectedWalletId(tenantWallets[0].id);
    }
  }, [tenantWallets, selectedWalletId]);

  const activeWallet: SmartWalletAccount | undefined =
    tenantWallets.find((w) => w.id === selectedWalletId) || tenantWallets[0];
  const allowedChainIds = tenant?.authPolicy?.allowedChainIds || [];
  const defaultEffectiveChainId =
    allowedChainIds.length > 0 && !allowedChainIds.includes(assignedToken?.chainId || tenant?.defaultChainId || 137)
      ? allowedChainIds[0]
      : assignedToken?.chainId || tenant?.defaultChainId || 137;
  const activeChain = snapshot.chains.find(
    (c) => c.chainId === (activeWallet?.chainId || defaultEffectiveChainId)
  );
  const activeVm = activeChain?.vmType || 'EVM';
  const sendRecipientValid = !sendTo.trim() || isAddressValidForVm(sendTo, activeVm);
  const walletExplorerUrl = activeWallet
    ? getAddressExplorerUrl(activeChain, activeWallet.smartAccountAddress)
    : null;

  useEffect(() => {
    const ap = tenant?.authPolicy;
    if (!ap) return;
    if (authMethod === 'email' && ap.allowEmailOtp === false) {
      setAuthMethod(ap.allowPasskey !== false ? 'passkey' : 'browser-wallet');
    } else if (authMethod === 'passkey' && ap.allowPasskey === false) {
      setAuthMethod(ap.allowEmailOtp !== false ? 'email' : 'browser-wallet');
    } else if (authMethod === 'browser-wallet' && ap.allowBrowserWallet === false) {
      setAuthMethod(ap.allowEmailOtp !== false ? 'email' : 'passkey');
    }
  }, [tenant?.authPolicy, authMethod]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!tenant || !activeWallet) {
      setPortfolio(null);
      return;
    }
    let active = true;
    api
      .syncUserPortfolio({ tenantId: tenant.id, email: activeWallet.email, syncOnChain: false })
      .then((res) => {
        if (active) setPortfolio(res.portfolio);
      })
      .catch(() => {
        // Silent fallback to local calculation
      });
    return () => {
      active = false;
    };
  }, [tenant?.id, activeWallet?.id, activeWallet?.email, snapshot.wallets]);

  const handleCopy = (k: string, val: string) => {
    navigator.clipboard.writeText(val);
    setCopiedKey(k);
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = window.setTimeout(() => setCopiedKey(null), 1500);
  };

  const handleOnboard = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tenant || submitLockRef.current) return;
    submitLockRef.current = true;
    setBusy(true);
    setError(null);
    setLastReceipt(null);
    try {
      const clientSigner = ethers.Wallet.createRandom();
      setLocalPrivateKeyHint(`${clientSigner.address} (non-custodial key held client-side)`);

      const res = await api.adminProvisionWallet({
        tenantId: tenant.id,
        email: loginEmail,
        authMethod,
        chainId: defaultEffectiveChainId,
        ownerEoa: clientSigner.address,
      });
      onSnapshot(res.snapshot);
      setSelectedWalletId(res.wallet.id);
      if (res.portfolio) setPortfolio(res.portfolio);
      setLoginEmail('');
      setLastReceipt(`Non-custodial ${activeChain?.vmType || 'EVM'} wallet provisioned.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Onboarding failed.');
    } finally {
      submitLockRef.current = false;
      setBusy(false);
    }
  };

  const handleTreasuryCredit = async () => {
    if (!activeWallet || !tenant || submitLockRef.current) return;
    submitLockRef.current = true;
    setBusy(true);
    setError(null);
    setLastReceipt(null);
    try {
      const res = await api.adminCreditWallet({ walletId: activeWallet.id, usdcDelta: 500 });
      onSnapshot(res.snapshot);
      const pRes = await api.syncUserPortfolio({
        tenantId: tenant.id,
        email: activeWallet.email,
        syncOnChain: false,
      });
      setPortfolio(pRes.portfolio);
      setLastReceipt(
        `Treasury credited +$500 USDC · Total User Portfolio: ${formatUsd(pRes.portfolio.totalUsdValue)}.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Treasury credit failed.');
    } finally {
      submitLockRef.current = false;
      setBusy(false);
    }
  };

  const handleSyncOnChain = async () => {
    if (!activeWallet || !tenant || submitLockRef.current) return;
    submitLockRef.current = true;
    setBusy(true);
    setError(null);
    setLastReceipt(null);
    try {
      const pRes = await api.syncUserPortfolio({
        tenantId: tenant.id,
        email: activeWallet.email,
        syncOnChain: true,
      });
      setPortfolio(pRes.portfolio);
      if (pRes.snapshot) onSnapshot(pRes.snapshot);
      else onSnapshot(await api.getState());
      setLastReceipt(
        `Live sync complete (${pRes.portfolio.priceFeedStatus}) · Total User Assets: ${formatUsd(
          pRes.portfolio.totalUsdValue
        )} across ${pRes.portfolio.chainCount} chain(s).`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'On-chain balance sync failed.');
    } finally {
      submitLockRef.current = false;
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
    if (!activeWallet || !assignedToken || submitLockRef.current) return;
    submitLockRef.current = true;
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
      if (res.portfolio) setPortfolio(res.portfolio);
      setLastReceipt(
        `Swapped ${swapUsdc} USDC → ${res.tokenOut} ${assignedToken.symbol} · ${res.sponsorMechanism}`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Swap failed.');
    } finally {
      submitLockRef.current = false;
      setBusy(false);
    }
  };

  const handleTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeWallet || !assignedToken || submitLockRef.current) return;
    if (!isAddressValidForVm(sendTo, activeVm)) {
      setError(
        activeVm === 'TRON'
          ? 'Enter a valid TRON Base58 address starting with T (34 chars).'
          : 'Enter a valid EVM 0x address (42 hex chars).'
      );
      return;
    }
    submitLockRef.current = true;
    setBusy(true);
    setError(null);
    setLastReceipt(null);
    try {
      const res = await api.gaslessTransfer({
        walletId: activeWallet.id,
        tokenId: assignedToken.id,
        toAddress: sendTo.trim(),
        amount: Number(sendAmount),
      });
      onSnapshot(res.snapshot || (await api.getState()));
      if (res.portfolio) setPortfolio(res.portfolio);
      setLastReceipt(
        `Transferred ${sendAmount} ${assignedToken.symbol} → ${shortHex(sendTo)} · ${res.sponsorMechanism}`
      );
      setSendTo('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Transfer failed.');
    } finally {
      submitLockRef.current = false;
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

  const resolvedTenantWalletUrl = tenant
    ? tenant.walletUrl || `${typeof window !== 'undefined' ? window.location.origin : ''}/?tenant=${tenant.id}`
    : '';
  const resolvedEmbedUrl = tenant
    ? `${resolvedTenantWalletUrl}${resolvedTenantWalletUrl.includes('?') ? '&' : '?'}embed=1`
    : '';
  const resolvedWidgetOrigin = (() => {
    try {
      return new URL(resolvedEmbedUrl).origin;
    } catch {
      return typeof window !== 'undefined' ? window.location.origin : 'https://wallet.yourapp.com';
    }
  })();

  const reactEmbedSnippet = tenant
    ? `import { useEffect, useState } from 'react';

// Embedded Non-Custodial Wallet with Android lifecycle, 45s OTP cooldown & session resumption.
// Add your host domain to Tenants -> Allowed Widget Origins for postMessage & CORS sync.
export function EmbeddedTenantWallet({ tab = 'overview' }: { tab?: string }) {
  const [account, setAccount] = useState<{ smartAccountAddress: string; chainId: number } | null>(null);
  const walletOrigin = '${resolvedWidgetOrigin}';
  const parentOrigin = typeof window !== 'undefined' ? encodeURIComponent(window.location.origin) : '';
  const src = \`\${walletOrigin}/?tenant=${tenant.id}&embed=1&tab=\${tab}&parentOrigin=\${parentOrigin}\`;

  useEffect(() => {
    const onMessage = (ev: MessageEvent) => {
      if (ev.origin !== walletOrigin || ev.data?.source !== 'arzrail-wallet') return;
      if (ev.data.type === 'arzrail:authenticated' || ev.data.type === 'arzrail:session-resumed') {
        setAccount({ smartAccountAddress: ev.data.smartAccountAddress, chainId: ev.data.chainId });
      } else if (ev.data.type === 'arzrail:locked') {
        setAccount(null);
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  return (
    <iframe
      src={src}
      title="${tenant.name} Wallet"
      allow="camera; publickey-credentials-get *; publickey-credentials-create *; clipboard-write"
      className="w-full min-h-[680px] rounded-2xl border border-slate-200 bg-white"
    />
  );
}`
    : '// Create an App Tenant in Tenants & Relayer to generate an embed snippet.';

  const tokenBalance =
    activeWallet && assignedToken ? activeWallet.tokenBalances[assignedToken.id] || 0 : 0;
  const nativeSymbol = activeChain?.nativeSymbol || 'GAS';
  const nativeUnitPrice =
    portfolio?.nativePrices[nativeSymbol]?.usd ?? snapshot.nativePrices?.[nativeSymbol]?.usd ?? 0;
  const nativeBal = activeWallet?.nativeBalance || 0;
  const nativeUsdVal = nativeBal * nativeUnitPrice;
  const tokenUsdVal =
    assignedToken?.liquidityPool.initialized ? tokenBalance * assignedToken.liquidityPool.priceUsdc : 0;
  const fallbackWalletTotal = (activeWallet?.usdcBalance || 0) + tokenUsdVal + nativeUsdVal;
  const userTotalUsd = portfolio?.totalUsdValue ?? fallbackWalletTotal;

  return (
    <div className="space-y-6">
      <div className="pb-5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            White-Label Wallet Widget &amp; Fee-Sponsored Swap
          </h1>
          <p className="mt-1 text-sm text-slate-600 max-w-2xl">
            Embed this aggregate portfolio widget inside your app or direct users to the standalone
            End-User Web Wallet App with live USD valuation across EVM &amp; TRON.
          </p>
        </div>
        {tenant && (
          <button
            type="button"
            onClick={() => onOpenUserPortal(tenant.id)}
            className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 whitespace-nowrap shrink-0 cursor-pointer"
          >
            Launch Standalone User Wallet <ExternalLink className="w-4 h-4" />
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-8 items-start">
        {/* Left: Simulator Controls & Onboarding */}
        <div className="xl:col-span-6 space-y-5">
          <div className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4">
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
                  className={INPUT_CLASS}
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
                  className={INPUT_CLASS}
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
                <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-200">
                  <span className="text-slate-600 font-medium">
                    User Total Owned Assets ({portfolio?.chainCount || 1} network{(portfolio?.chainCount || 1) === 1 ? '' : 's'})
                  </span>
                  <span className="font-mono text-sm font-semibold text-slate-900 tabular-nums">
                    {formatUsd(userTotalUsd)}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500 shrink-0">
                    {activeWallet.vmType === 'TRON' ? 'TRON Account (T...)' : 'EVM Meta-Tx Account'}
                  </span>
                  <div className="flex items-center gap-2 min-w-0">
                    <button
                      type="button"
                      onClick={() => handleCopy('sa', activeWallet.smartAccountAddress)}
                      className="inline-flex items-center gap-1 font-mono text-slate-800 hover:text-blue-600 cursor-pointer truncate"
                      title={activeWallet.smartAccountAddress}
                    >
                      <span className="sm:hidden">{shortHex(activeWallet.smartAccountAddress, 8, 6)}</span>
                      <span className="hidden sm:inline">{activeWallet.smartAccountAddress}</span>
                      {copiedKey === 'sa' ? (
                        <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      ) : (
                        <Copy className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      )}
                    </button>
                    {walletExplorerUrl && (
                      <a
                        href={walletExplorerUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-slate-400 hover:text-blue-600 shrink-0"
                        aria-label="View address on block explorer"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    )}
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500">Non-Custodial Owner Signer</span>
                  <span className="font-mono text-slate-700">{shortHex(activeWallet.ownerEoa, 8, 6)}</span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500">On-Chain Native Gas</span>
                  <span className="font-mono tabular-nums text-slate-800">
                    {nativeBal.toFixed(4)} {nativeSymbol}
                    {nativeUnitPrice > 0 ? ` (${formatUsd(nativeUsdVal)})` : ''}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500">Sponsored by Relayer</span>
                  <span className="font-mono tabular-nums text-emerald-700">
                    ${activeWallet.feesSponsoredUsd.toFixed(3)} USD
                    {activeWallet.vmType === 'TRON' && activeWallet.energyDelegatedUnits > 0
                      ? ` · ${activeWallet.energyDelegatedUnits.toLocaleString()} Energy`
                      : ` (0.00 ${nativeSymbol} user paid)`}
                  </span>
                </div>
                <div className="pt-2 border-t border-slate-200 flex flex-wrap items-center justify-end gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleSyncOnChain}
                    className="inline-flex items-center gap-1.5 min-h-[40px] px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} /> Sync Live Portfolio
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleTreasuryCredit}
                    className="inline-flex items-center gap-1.5 min-h-[40px] px-3 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 cursor-pointer disabled:opacity-50"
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
            className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4"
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
                className={`sm:col-span-2 ${INPUT_CLASS}`}
              />
              <select
                value={authMethod}
                onChange={(e) => setAuthMethod(e.target.value as 'email' | 'passkey' | 'browser-wallet')}
                className={INPUT_CLASS}
              >
                {tenant?.authPolicy?.allowEmailOtp !== false && (
                  <option value="email">Email OTP (45s resend cooldown)</option>
                )}
                {tenant?.authPolicy?.allowPasskey !== false && (
                  <option value="passkey">WebAuthn Passkey</option>
                )}
                {tenant?.authPolicy?.allowBrowserWallet !== false && (
                  <option value="browser-wallet">Browser Wallet</option>
                )}
              </select>
            </div>
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <span className="text-xs text-slate-500 truncate">
                {localPrivateKeyHint || 'Keys stay client-side; server never holds custody.'}
              </span>
              <button
                type="submit"
                disabled={busy || !tenant}
                className="min-h-[44px] px-4 py-2 text-sm font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
              >
                Create Wallet
              </button>
            </div>
          </form>

          {/* Embed Snippet */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Code2 className="w-4 h-4 text-slate-500" />
                <h2 className="text-sm font-semibold text-slate-900">Iframe + Event Bridge Snippet</h2>
              </div>
              <button
                type="button"
                onClick={() => handleCopy('embed', reactEmbedSnippet)}
                className="inline-flex items-center gap-1 min-h-[36px] text-xs font-medium text-blue-600 hover:text-blue-700 cursor-pointer"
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
            {tenant && (
              <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-[11px] text-slate-600 flex flex-wrap items-center justify-between gap-2">
                <span>
                  Synced Policy: <strong className="text-slate-800">{tenant.mailPolicy?.otpExpiryMinutes ?? 10}m OTP expiry</strong> · 45s cooldown ·{' '}
                  {allowedChainIds.length > 0 ? `${allowedChainIds.length} scoped chain(s)` : 'all active chains'}
                </span>
                <span className="font-mono text-slate-500 truncate">
                  {tenant.mailPolicy?.useCustomSmtp ? 'Custom SMTP' : 'Platform SMTP'}
                </span>
              </div>
            )}
            <pre className="p-4 rounded-lg bg-slate-950 text-slate-100 text-xs font-mono overflow-x-auto leading-relaxed">
              {reactEmbedSnippet}
            </pre>
          </div>
        </div>

        {/* Right: Live Embeddable White-Label Widget Preview */}
        <div className="xl:col-span-6 flex flex-col items-center">
          <div className="w-full max-w-md bg-slate-900 rounded-2xl p-4 sm:p-5 shadow-lg">
            <div className="flex items-center justify-between text-xs text-slate-400 mb-3 px-1">
              <span>Embedded Widget Preview · {activeChain?.vmType || 'EVM'}</span>
              <span className="font-mono">
                {activeChain?.vmType === 'TRON' ? 'TRON Energy Sponsor' : 'Custom Relayer'}
              </span>
            </div>

            <div className="bg-white rounded-xl overflow-hidden border border-slate-200">
              <div
                className="px-4 sm:px-5 py-4 text-white flex items-center justify-between gap-2"
                style={{ backgroundColor: tenant?.primaryColor || '#1D4ED8' }}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-lg bg-white/20 flex items-center justify-center font-bold text-xs shrink-0">
                    {tenant?.logoMonogram || 'AZ'}
                  </div>
                  <div className="min-w-0">
                    <div className="font-semibold text-sm leading-tight truncate">
                      {tenant?.name || 'ArzRail Wallet'}
                    </div>
                    <div className="text-xs text-white/80 flex items-center gap-1.5 truncate">
                      <span>{activeChain?.name || 'Polygon PoS Mainnet'}</span>
                      <span aria-hidden="true">·</span>
                      <span>Non-Custodial</span>
                    </div>
                  </div>
                </div>
                {activeWallet && (
                  <button
                    type="button"
                    onClick={() => handleCopy('widget-addr', activeWallet.smartAccountAddress)}
                    className="px-2.5 py-1.5 min-h-[36px] rounded-md bg-white/15 hover:bg-white/25 font-mono text-xs flex items-center gap-1 shrink-0 cursor-pointer"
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
                  ['assets', 'Portfolio', Wallet],
                  ['swap', 'Swap', ArrowDownUp],
                  ['send', 'Send', Send],
                  ['qr', 'QR', QrCode],
                ].map(([key, label, Icon]) => {
                  const active = widgetTab === key;
                  const IconComp = Icon as React.ComponentType<{ className?: string }>;
                  return (
                    <button
                      key={key as string}
                      type="button"
                      onClick={() => {
                        setWidgetTab(key as 'assets' | 'swap' | 'send' | 'qr');
                        setError(null);
                      }}
                      className={`min-h-[44px] py-2.5 flex items-center justify-center gap-1 border-b-2 transition-colors cursor-pointer ${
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

              <div className="p-4 sm:p-5 space-y-4">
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
                      <div className="flex items-center justify-between text-xs text-slate-500">
                        <span>Total Owned Assets (USD)</span>
                        <span className="tabular-nums">
                          {portfolio?.nonZeroAssetCount ?? 0} funded / {portfolio?.ownedAssetCount ?? 2} total
                        </span>
                      </div>
                      <div className="mt-1 text-2xl sm:text-3xl font-semibold text-slate-900 tabular-nums font-mono">
                        {formatUsd(userTotalUsd)}
                      </div>
                      <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-slate-500 tabular-nums">
                        <span>Tokens {formatUsd(portfolio?.tokenAssetsUsd ?? tokenUsdVal)}</span>
                        <span aria-hidden="true">·</span>
                        <span>USDC {formatUsd(portfolio?.stablecoinsUsd ?? activeWallet.usdcBalance)}</span>
                        <span aria-hidden="true">·</span>
                        <span>Gas {formatUsd(portfolio?.nativeAssetsUsd ?? nativeUsdVal)}</span>
                      </div>
                    </div>

                    <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl">
                      {assignedToken && (
                        <div className="px-4 py-3 flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <ChainIcon chainId={assignedToken.chainId} size={24} />
                            <div className="min-w-0">
                              <div className="text-sm font-medium text-slate-900 truncate">
                                {assignedToken.name}
                              </div>
                              <div className="text-xs text-slate-500">
                                {assignedToken.chainName} · {assignedToken.tokenStandard}
                              </div>
                            </div>
                          </div>
                          <div className="text-right font-mono tabular-nums shrink-0">
                            <div className="text-sm font-semibold text-slate-900">
                              {formatUsd(tokenUsdVal)}
                            </div>
                            <div className="text-xs text-slate-500">
                              {tokenBalance.toLocaleString()} {assignedToken.symbol}
                            </div>
                          </div>
                        </div>
                      )}

                      <div className="px-4 py-3 flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="w-6 h-6 rounded-full bg-blue-100 text-blue-700 font-bold text-xs flex items-center justify-center shrink-0">
                            $
                          </div>
                          <div className="min-w-0">
                            <div className="text-sm font-medium text-slate-900">USD Coin</div>
                            <div className="text-xs text-slate-500">Swap Funding Balance</div>
                          </div>
                        </div>
                        <div className="text-right font-mono tabular-nums shrink-0">
                          <div className="text-sm font-semibold text-slate-900">
                            {formatUsd(activeWallet.usdcBalance)}
                          </div>
                          <div className="text-xs text-slate-500">
                            {activeWallet.usdcBalance.toLocaleString()} USDC
                          </div>
                        </div>
                      </div>

                      <div className="px-4 py-3 flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <ChainIcon chainId={activeWallet.chainId} size={24} />
                          <div className="min-w-0">
                            <div className="text-sm font-medium text-slate-900">{nativeSymbol}</div>
                            <div className="text-xs text-slate-500">
                              Native Gas · {nativeUnitPrice > 0 ? `$${nativeUnitPrice.toFixed(2)}` : 'Cached'}
                            </div>
                          </div>
                        </div>
                        <div className="text-right font-mono tabular-nums shrink-0">
                          <div className="text-sm font-semibold text-slate-900">
                            {formatUsd(nativeUsdVal)}
                          </div>
                          <div className="text-xs text-slate-500">
                            {nativeBal.toFixed(4)} {nativeSymbol}
                          </div>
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
                      <span>Token-scoped</span>
                    </div>
                  </div>
                ) : widgetTab === 'swap' ? (
                  <form onSubmit={handleSwap} className="space-y-4">
                    <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
                      <div className="flex justify-between items-center text-xs text-slate-500">
                        <span>Pay with USDC</span>
                        <button
                          type="button"
                          onClick={() => setSwapUsdc(String(activeWallet.usdcBalance))}
                          className="font-mono tabular-nums text-blue-600 hover:underline cursor-pointer"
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
                        className="w-full min-h-[44px] text-xl font-mono font-semibold text-slate-900 bg-transparent focus:outline-none tabular-nums"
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
                      className="w-full min-h-[44px] py-2.5 text-sm font-semibold text-white rounded-lg transition-opacity disabled:opacity-50 cursor-pointer"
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
                          Recipient ({activeVm === 'TRON' ? 'T... TRON' : '0x... EVM'})
                        </label>
                        <button
                          type="button"
                          onClick={() => setScannerOpen(true)}
                          className="inline-flex items-center gap-1 min-h-[36px] text-xs font-medium text-blue-600 hover:text-blue-700 cursor-pointer"
                        >
                          <ScanLine className="w-3.5 h-3.5" /> Scan QR
                        </button>
                      </div>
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
                      <div className="flex items-center justify-between mb-1.5">
                        <label className="block text-xs font-medium text-slate-700">
                          Amount ({assignedToken?.symbol || 'Token'})
                        </label>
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
                    <div className="text-xs text-slate-500 flex items-center justify-between">
                      <span>Sponsor Relayer</span>
                      <span className="font-mono text-emerald-700 font-medium">$0.00 user fee</span>
                    </div>
                    <button
                      type="submit"
                      disabled={busy || !assignedToken || !sendRecipientValid}
                      className="w-full min-h-[44px] py-2.5 text-sm font-semibold text-white rounded-lg transition-opacity disabled:opacity-50 cursor-pointer"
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
        expectedVmType={activeVm}
        accentColor={tenant?.primaryColor || '#1D4ED8'}
      />
    </div>
  );
};
