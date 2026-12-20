import React, { useEffect, useRef, useState } from 'react';
import {
  Plus,
  Save,
  Check,
  ExternalLink,
  Fuel,
  QrCode,
  Webhook,
  Globe,
  Copy,
  KeyRound,
  Eye,
  EyeOff,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { api, ApiError } from '../api';
import type { DomainDiagnosticsResult, FeeSponsorPolicy, PlatformSnapshot, TenantApp } from '../types';
import { QrCodeDisplay } from './QrComponents';

interface TenantsViewProps {
  snapshot: PlatformSnapshot;
  onSnapshot: (s: PlatformSnapshot) => void;
  onOpenUserPortal: (tenantId: string) => void;
}

const inputClass =
  'w-full min-h-[44px] px-3 py-2 text-base sm:text-sm border border-slate-300 rounded-lg bg-white text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600 transition-colors';

const monoInputClass =
  'w-full min-h-[44px] px-3 py-2 text-base sm:text-sm font-mono border border-slate-300 rounded-lg bg-white text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600 transition-colors';

function appendOriginIfMissing(existingCsv: string, urlStr: string): string {
  const clean = urlStr.trim();
  if (!clean) return existingCsv;
  try {
    const withScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(clean) ? clean : `https://${clean}`;
    const origin = new URL(withScheme).origin;
    const list = existingCsv.split(',').map((s) => s.trim()).filter(Boolean);
    if (!list.includes(origin)) {
      return [...list, origin].join(', ');
    }
  } catch {
    // Ignore while typing incomplete domain
  }
  return existingCsv;
}

export const TenantsView: React.FC<TenantsViewProps> = ({
  snapshot,
  onSnapshot,
  onOpenUserPortal,
}) => {
  const [selectedId, setSelectedId] = useState(snapshot.tenants[0]?.id || '');
  const [showCreate, setShowCreate] = useState(false);

  const [newName, setNewName] = useState('');
  const [newCategory, setNewCategory] = useState('Web3 Application');
  const [newColor, setNewColor] = useState('#1D4ED8');
  const [newWalletUrl, setNewWalletUrl] = useState('');
  const [newOrigins, setNewOrigins] = useState('');
  const [newChainId, setNewChainId] = useState(137);
  const [newBudget, setNewBudget] = useState('150');

  const [busy, setBusy] = useState(false);
  const [testingWebhook, setTestingWebhook] = useState(false);
  const [webhookCooldownUntilByTenant, setWebhookCooldownUntilByTenant] = useState<Record<string, number>>({});
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [copiedEmbedUrl, setCopiedEmbedUrl] = useState(false);
  const webhookLockRef = useRef(false);
  const copyTimerRef = useRef<number | null>(null);
  const embedCopyTimerRef = useRef<number | null>(null);
  const secretCopyTimerRef = useRef<number | null>(null);

  const webhookCooldownRemainingSec = selectedId
    ? Math.max(0, Math.ceil(((webhookCooldownUntilByTenant[selectedId] || 0) - nowMs) / 1000))
    : 0;

  useEffect(() => {
    const active = Object.values(webhookCooldownUntilByTenant).some((until) => until > nowMs);
    if (!active) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [webhookCooldownUntilByTenant, nowMs]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      if (embedCopyTimerRef.current !== null) window.clearTimeout(embedCopyTimerRef.current);
      if (secretCopyTimerRef.current !== null) window.clearTimeout(secretCopyTimerRef.current);
    };
  }, []);

  // Webhook Signing Secret controls
  const [secretAction, setSecretAction] = useState<'reveal' | 'rotate' | null>(null);
  const [secretPasscode, setSecretPasscode] = useState('');
  const [secretBusy, setSecretBusy] = useState(false);
  const [secretError, setSecretError] = useState<string | null>(null);
  const [revealedSecret, setRevealedSecret] = useState<string | null>(null);
  const [copiedSecret, setCopiedSecret] = useState(false);

  // Wallet Domain DNS & HTTPS checker
  const [dnsBusy, setDnsBusy] = useState(false);
  const [dnsResult, setDnsResult] = useState<DomainDiagnosticsResult | null>(null);

  // On-chain Relayer Vault & Escrow Signer controls
  const [onChainChainId, setOnChainChainId] = useState<number>(
    snapshot.chains.find((c) => c.vmType === 'EVM')?.chainId || 137
  );
  const [onChainTankAmount, setOnChainTankAmount] = useState('0.5');
  const [onChainBusy, setOnChainBusy] = useState(false);

  useEffect(() => {
    if (!selectedId && snapshot.tenants.length > 0) {
      setSelectedId(snapshot.tenants[0].id);
    }
  }, [snapshot.tenants, selectedId]);

  const activeTenant: TenantApp | undefined =
    snapshot.tenants.find((t) => t.id === selectedId) || snapshot.tenants[0];

  const [editName, setEditName] = useState(activeTenant?.name || '');
  const [editColor, setEditColor] = useState(activeTenant?.primaryColor || '#1D4ED8');
  const [editWalletUrl, setEditWalletUrl] = useState(activeTenant?.walletUrl || '');
  const [editOrigins, setEditOrigins] = useState(activeTenant?.allowedOrigins.join(', ') || '');
  const [editTokenId, setEditTokenId] = useState(activeTenant?.assignedTokenId || '');
  const [editWebhook, setEditWebhook] = useState(activeTenant?.webhookUrl || '');
  const [editSponsorEnabled, setEditSponsorEnabled] = useState(
    activeTenant?.sponsorPolicy.enabled ?? true
  );
  const [editSponsorMode, setEditSponsorMode] = useState<FeeSponsorPolicy['mode']>(
    activeTenant?.sponsorPolicy.mode ?? 'hybrid-relayer'
  );
  const [editBudget, setEditBudget] = useState(
    String(activeTenant?.sponsorPolicy.dailyBudgetUsd ?? 100)
  );
  const [editMaxTxFee, setEditMaxTxFee] = useState(
    String(activeTenant?.sponsorPolicy.maxTxFeeUsd ?? 0.15)
  );
  const [sponsorOnboarding, setSponsorOnboarding] = useState(
    activeTenant?.sponsorPolicy.sponsorOnboarding ?? true
  );
  const [sponsorSwaps, setSponsorSwaps] = useState(
    activeTenant?.sponsorPolicy.sponsorSwaps ?? true
  );
  const [sponsorTransfers, setSponsorTransfers] = useState(
    activeTenant?.sponsorPolicy.sponsorTransfers ?? true
  );
  const [sponsorEscrow, setSponsorEscrow] = useState(
    activeTenant?.sponsorPolicy.sponsorEscrow ?? true
  );

  // Per-tenant Mail & Auth Isolation Policies
  const [mailSendOtp, setMailSendOtp] = useState(activeTenant?.mailPolicy?.sendOtpEmails ?? true);
  const [mailSendReceipts, setMailSendReceipts] = useState(
    activeTenant?.mailPolicy?.sendReceiptEmails ?? true
  );
  const [mailOtpExpiry, setMailOtpExpiry] = useState(
    String(activeTenant?.mailPolicy?.otpExpiryMinutes ?? 10)
  );
  const [mailFromName, setMailFromName] = useState(activeTenant?.mailPolicy?.fromName || '');
  const [mailFromEmail, setMailFromEmail] = useState(activeTenant?.mailPolicy?.fromEmail || '');
  const [mailReplyTo, setMailReplyTo] = useState(activeTenant?.mailPolicy?.replyToEmail || '');
  const [mailSupportEmail, setMailSupportEmail] = useState(
    activeTenant?.mailPolicy?.supportEmail || ''
  );
  const [mailAlertEmail, setMailAlertEmail] = useState(activeTenant?.mailPolicy?.alertEmail || '');
  const [mailWhiteLabel, setMailWhiteLabel] = useState(
    Boolean(activeTenant?.mailPolicy?.whiteLabelBrand)
  );
  const [allowEmailOtp, setAllowEmailOtp] = useState(
    activeTenant?.authPolicy?.allowEmailOtp ?? true
  );
  const [allowPasskey, setAllowPasskey] = useState(activeTenant?.authPolicy?.allowPasskey ?? true);
  const [allowBrowserWallet, setAllowBrowserWallet] = useState(
    activeTenant?.authPolicy?.allowBrowserWallet ?? true
  );
  const [allowedChainIds, setAllowedChainIds] = useState<number[]>(
    activeTenant?.authPolicy?.allowedChainIds || []
  );

  useEffect(() => {
    if (!activeTenant) return;
    setEditName(activeTenant.name);
    setEditColor(activeTenant.primaryColor);
    setEditWalletUrl(activeTenant.walletUrl || '');
    setEditOrigins(activeTenant.allowedOrigins.join(', '));
    setEditTokenId(activeTenant.assignedTokenId || '');
    setEditWebhook(activeTenant.webhookUrl);
    setEditSponsorEnabled(activeTenant.sponsorPolicy.enabled);
    setEditSponsorMode(activeTenant.sponsorPolicy.mode);
    setEditBudget(String(activeTenant.sponsorPolicy.dailyBudgetUsd));
    setEditMaxTxFee(String(activeTenant.sponsorPolicy.maxTxFeeUsd));
    setSponsorOnboarding(activeTenant.sponsorPolicy.sponsorOnboarding);
    setSponsorSwaps(activeTenant.sponsorPolicy.sponsorSwaps);
    setSponsorTransfers(activeTenant.sponsorPolicy.sponsorTransfers);
    setSponsorEscrow(activeTenant.sponsorPolicy.sponsorEscrow);
    setMailSendOtp(activeTenant.mailPolicy?.sendOtpEmails ?? true);
    setMailSendReceipts(activeTenant.mailPolicy?.sendReceiptEmails ?? true);
    setMailOtpExpiry(String(activeTenant.mailPolicy?.otpExpiryMinutes ?? 10));
    setMailFromName(activeTenant.mailPolicy?.fromName || '');
    setMailFromEmail(activeTenant.mailPolicy?.fromEmail || '');
    setMailReplyTo(activeTenant.mailPolicy?.replyToEmail || '');
    setMailSupportEmail(activeTenant.mailPolicy?.supportEmail || '');
    setMailAlertEmail(activeTenant.mailPolicy?.alertEmail || '');
    setMailWhiteLabel(Boolean(activeTenant.mailPolicy?.whiteLabelBrand));
    setAllowEmailOtp(activeTenant.authPolicy?.allowEmailOtp ?? true);
    setAllowPasskey(activeTenant.authPolicy?.allowPasskey ?? true);
    setAllowBrowserWallet(activeTenant.authPolicy?.allowBrowserWallet ?? true);
    setAllowedChainIds(activeTenant.authPolicy?.allowedChainIds || []);
  }, [activeTenant?.id]);

  const selectTenant = (t: TenantApp) => {
    setSelectedId(t.id);
    setStatusMsg(null);
    setError(null);
    setRevealedSecret(null);
    setSecretAction(null);
    setSecretPasscode('');
    setSecretError(null);
    setDnsResult(null);
  };

  const handleCreateTenant = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const mergedOrigins = appendOriginIfMissing(newOrigins, newWalletUrl)
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);

      const res = await api.createTenant({
        name: newName,
        category: newCategory,
        primaryColor: newColor,
        walletUrl: newWalletUrl,
        allowedOrigins: mergedOrigins,
        defaultChainId: newChainId,
        dailyBudgetUsd: Number(newBudget),
      });
      onSnapshot(res.snapshot);
      const created = res.snapshot.tenants[res.snapshot.tenants.length - 1];
      if (created) selectTenant(created);
      setShowCreate(false);
      setNewName('');
      setNewWalletUrl('');
      setNewOrigins('');
      setStatusMsg(`Created tenant "${created.name}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create tenant.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveTenant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTenant) return;
    setBusy(true);
    setError(null);
    setStatusMsg(null);
    try {
      const finalOrigins = appendOriginIfMissing(editOrigins, editWalletUrl)
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      setEditOrigins(finalOrigins.join(', '));

      const res = await api.updateTenant(activeTenant.id, {
        name: editName,
        primaryColor: editColor,
        walletUrl: editWalletUrl,
        allowedOrigins: finalOrigins,
        assignedTokenId: editTokenId || null,
        webhookUrl: editWebhook,
        sponsorPolicy: {
          enabled: editSponsorEnabled,
          mode: editSponsorMode,
          dailyBudgetUsd: Number(editBudget),
          maxTxFeeUsd: Number(editMaxTxFee),
          sponsorOnboarding,
          sponsorSwaps,
          sponsorTransfers,
          sponsorEscrow,
        },
        mailPolicy: {
          sendOtpEmails: mailSendOtp,
          sendReceiptEmails: mailSendReceipts,
          otpExpiryMinutes: Math.min(30, Math.max(3, Number(mailOtpExpiry) || 10)),
          fromName: mailFromName.trim(),
          fromEmail: mailFromEmail.trim(),
          replyToEmail: mailReplyTo.trim(),
          supportEmail: mailSupportEmail.trim(),
          alertEmail: mailAlertEmail.trim(),
          whiteLabelBrand: mailWhiteLabel,
        },
        authPolicy: {
          allowEmailOtp,
          allowPasskey,
          allowBrowserWallet,
          allowedChainIds,
        },
      });
      onSnapshot(res.snapshot);
      setStatusMsg('Tenant branding, mail/auth policies, wallet URL, and Relayer Sponsor rules saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save tenant.');
    } finally {
      setBusy(false);
    }
  };

  const handleTopUpTank = async (amountUsd: number) => {
    if (!activeTenant) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api.fundSponsorTank(activeTenant.id, amountUsd);
      onSnapshot(res.snapshot);
      setStatusMsg(`Deposited $${amountUsd.toFixed(2)} into ${activeTenant.name} Sponsor Tank.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to fund sponsor tank.');
    } finally {
      setBusy(false);
    }
  };

  const handleTestWebhook = async () => {
    if (!activeTenant || webhookLockRef.current || webhookCooldownRemainingSec > 0) return;
    webhookLockRef.current = true;
    setTestingWebhook(true);
    setError(null);
    setStatusMsg(null);
    const tid = activeTenant.id;
    try {
      const res = await api.testTenantWebhook(tid);
      onSnapshot(res.snapshot);
      const now = Date.now();
      setNowMs(now);
      setWebhookCooldownUntilByTenant((prev) => ({ ...prev, [tid]: now + 10_000 }));
      if (res.record.status === 'delivered') {
        setStatusMsg(`Test webhook delivered (HTTP ${res.record.httpStatus || 200}) to ${res.record.webhookUrl}.`);
      } else {
        setError(`Test webhook ${res.record.status}: ${res.record.error || 'Verify URL and try again.'}`);
      }
    } catch (err) {
      if (err instanceof ApiError && err.retryAfterSeconds) {
        const now = Date.now();
        setNowMs(now);
        setWebhookCooldownUntilByTenant((prev) => ({
          ...prev,
          [tid]: now + err.retryAfterSeconds! * 1000,
        }));
      }
      setError(err instanceof Error ? err.message : 'Webhook test failed.');
    } finally {
      webhookLockRef.current = false;
      setTestingWebhook(false);
    }
  };

  const handleWebhookSecretSubmit = async () => {
    if (!activeTenant || !secretAction) return;
    setSecretBusy(true);
    setSecretError(null);
    try {
      if (secretAction === 'reveal') {
        const res = await api.revealWebhookSecret(activeTenant.id, secretPasscode);
        setRevealedSecret(res.rawSecret);
        setSecretPasscode('');
        setSecretAction(null);
      } else {
        const res = await api.rotateWebhookSecret(activeTenant.id, secretPasscode);
        onSnapshot(res.snapshot);
        setRevealedSecret(res.rawSecret);
        setSecretPasscode('');
        setSecretAction(null);
        setStatusMsg('Rotated HMAC webhook signing secret. Copy the new value and update your backend.');
      }
    } catch (err) {
      setSecretError(err instanceof Error ? err.message : 'Passcode verification failed.');
    } finally {
      setSecretBusy(false);
    }
  };

  const handleCheckWalletDns = async () => {
    if (!activeTenant) return;
    const targetUrl = (editWalletUrl || activeTenant.walletUrl || '').trim();
    if (!targetUrl) {
      setError('Enter a custom End-User Wallet URL (e.g. https://wallet.app.com) first.');
      return;
    }
    setDnsBusy(true);
    setError(null);
    setDnsResult(null);
    try {
      const res = await api.runDnsDiagnostics({ walletUrl: targetUrl });
      setDnsResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'DNS & HTTPS check failed.');
    } finally {
      setDnsBusy(false);
    }
  };

  const handleBindEscrowOnChain = async () => {
    if (!activeTenant) return;
    setOnChainBusy(true);
    setError(null);
    setStatusMsg(null);
    try {
      const res = await api.bindEscrowSignerOnChain(activeTenant.id, onChainChainId);
      onSnapshot(res.snapshot);
      setStatusMsg(
        `Bound approval stamp signer on-chain for ${activeTenant.name} (Tx: ${res.result.txHash.slice(0, 12)}…).`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to bind escrow signer on-chain.');
    } finally {
      setOnChainBusy(false);
    }
  };

  const handleFundRelayerOnChain = async () => {
    if (!activeTenant) return;
    setOnChainBusy(true);
    setError(null);
    setStatusMsg(null);
    try {
      const res = await api.fundRelayerTankOnChain(
        activeTenant.id,
        onChainChainId,
        Number(onChainTankAmount)
      );
      onSnapshot(res.snapshot);
      setStatusMsg(
        `Sent ${res.result.amountNative} ${res.result.nativeSymbol} on-chain into SponsorRelayerVault (vault balance: ${res.result.tankBalanceNative} ${res.result.nativeSymbol}).`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to fund on-chain relayer tank.');
    } finally {
      setOnChainBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-slate-200">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            White-Label Tenants &amp; Custom Relayer Sponsor Tank
          </h1>
          <p className="mt-1 text-sm text-slate-600 max-w-2xl">
            Configure custom app branding, token-locked wallet assets, custom End-User Wallet URLs (<code className="font-mono text-xs">wallet.app.com</code>), and your in-house Fee Sponsor Vault.
          </p>
        </div>
        <button
          onClick={() => setShowCreate((v) => !v)}
          className="inline-flex items-center justify-center gap-2 px-4 py-2 min-h-[44px] text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          {showCreate ? 'Close' : 'New App Tenant'}
        </button>
      </div>

      {error && (
        <div className="p-3.5 rounded-lg border border-rose-200 bg-rose-50 text-sm text-rose-800">
          {error}
        </div>
      )}
      {statusMsg && (
        <div className="p-3.5 rounded-lg border border-emerald-200 bg-emerald-50 text-sm text-emerald-800 flex items-center gap-2">
          <Check className="w-4 h-4 shrink-0" /> {statusMsg}
        </div>
      )}

      {showCreate && (
        <form
          onSubmit={handleCreateTenant}
          className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4"
        >
          <h2 className="text-base font-semibold text-slate-900">Create White-Label Tenant</h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">App Name</label>
              <input
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="e.g. AceClub Wallet"
                className={inputClass}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">Vertical / Category</label>
              <input
                value={newCategory}
                onChange={(e) => setNewCategory(e.target.value)}
                placeholder="e.g. FinTech / Commerce"
                className={inputClass}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">Brand Color</label>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={newColor}
                    onChange={(e) => setNewColor(e.target.value)}
                    className="h-[44px] w-12 rounded-lg border border-slate-300 cursor-pointer shrink-0 p-1 bg-white"
                  />
                  <input
                    value={newColor}
                    onChange={(e) => setNewColor(e.target.value)}
                    className={monoInputClass}
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">Daily Budget ($)</label>
                <input
                  type="number"
                  inputMode="decimal"
                  min="1"
                  value={newBudget}
                  onChange={(e) => setNewBudget(e.target.value)}
                  className={monoInputClass}
                />
              </div>
            </div>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                End-User Wallet URL (Custom Domain)
              </label>
              <input
                value={newWalletUrl}
                onChange={(e) => setNewWalletUrl(e.target.value)}
                onBlur={() => setNewOrigins((prev) => appendOriginIfMissing(prev, newWalletUrl))}
                placeholder="https://wallet.app.com"
                className={monoInputClass}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">Allowed Origins (comma-separated)</label>
              <input
                value={newOrigins}
                onChange={(e) => setNewOrigins(e.target.value)}
                placeholder="Auto-filled from Wallet URL"
                className={monoInputClass}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">Default Chain</label>
              <select
                value={newChainId}
                onChange={(e) => setNewChainId(Number(e.target.value))}
                className={inputClass}
              >
                {snapshot.chains.map((c) => (
                  <option key={c.id} value={c.chainId}>
                    {c.name} ({c.vmType})
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="flex flex-col-reverse sm:flex-row justify-end gap-3 pt-1">
            <button
              type="button"
              onClick={() => setShowCreate(false)}
              className="w-full sm:w-auto min-h-[44px] px-4 py-2 text-sm font-medium text-slate-700 border border-slate-300 rounded-lg cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="w-full sm:w-auto min-h-[44px] px-4 py-2 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 cursor-pointer"
            >
              Create Tenant
            </button>
          </div>
        </form>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {snapshot.tenants.length === 0 && (
          <div className="lg:col-span-12 bg-white border border-slate-200 rounded-xl p-8 text-center space-y-2">
            <h2 className="text-base font-semibold text-slate-900">No App Tenants Provisioned Yet</h2>
            <p className="text-sm text-slate-600 max-w-lg mx-auto">
              Click <strong>New App Tenant</strong> above to create your first white-label application, configure its custom Wallet URL, and fund its Custom Fee Sponsor Tank.
            </p>
          </div>
        )}

        {/* Tenant List */}
        <div className="lg:col-span-4 space-y-3">
          {snapshot.tenants.map((t) => {
            const assigned = snapshot.tokens.find((tok) => tok.id === t.assignedTokenId);
            const selected = activeTenant?.id === t.id;
            return (
              <button
                key={t.id}
                onClick={() => selectTenant(t)}
                className={`w-full text-left p-4 rounded-xl border transition-colors cursor-pointer ${
                  selected
                    ? 'bg-white border-blue-600 ring-1 ring-blue-600'
                    : 'bg-white border-slate-200 hover:border-slate-300'
                }`}
              >
                <div className="flex items-center gap-3">
                  <div
                    className="w-10 h-10 rounded-lg flex items-center justify-center text-white font-semibold text-sm shrink-0"
                    style={{ backgroundColor: t.primaryColor }}
                  >
                    {t.logoMonogram}
                  </div>
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-900 truncate">{t.name}</div>
                    <div className="text-xs text-slate-500 truncate tabular-nums">
                      {assigned ? `${assigned.symbol} (${assigned.tokenStandard})` : 'No token'} · Tank $
                      {t.sponsorPolicy.tankBalanceUsd.toFixed(2)}
                    </div>
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        {/* Tenant Configurator */}
        {activeTenant && (
          <form
            onSubmit={handleSaveTenant}
            className="lg:col-span-8 bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-6"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
              <div className="min-w-0">
                <h2 className="text-base font-semibold text-slate-900 truncate">{activeTenant.name} Configuration</h2>
                <div className="text-xs font-mono text-slate-500 mt-0.5 truncate">Tenant ID: {activeTenant.id}</div>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => onOpenUserPortal(activeTenant.id)}
                  className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                >
                  Open User Wallet App <ExternalLink className="w-3.5 h-3.5" />
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-60 cursor-pointer"
                >
                  <Save className="w-4 h-4" /> Save Changes
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">Display Name</label>
                <input
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className={inputClass}
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">Widget Primary Accent</label>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={editColor}
                    onChange={(e) => setEditColor(e.target.value)}
                    className="h-[44px] w-12 rounded-lg border border-slate-300 cursor-pointer shrink-0 p-1 bg-white"
                  />
                  <input
                    value={editColor}
                    onChange={(e) => setEditColor(e.target.value)}
                    className={monoInputClass}
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Token-Locked Wallet Asset
                </label>
                <select
                  value={editTokenId}
                  onChange={(e) => setEditTokenId(e.target.value)}
                  className={inputClass}
                >
                  <option value="">Unassigned (USDC only)</option>
                  {snapshot.tokens
                    .slice()
                    .sort((a, b) => Number(b.tenantId === activeTenant.id) - Number(a.tenantId === activeTenant.id))
                    .map((tok) => (
                      <option key={tok.id} value={tok.id}>
                        {tok.name} ({tok.symbol} · {tok.tokenStandard}) — {tok.chainName}
                      </option>
                    ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Allowed Widget Origins
                </label>
                <input
                  value={editOrigins}
                  onChange={(e) => setEditOrigins(e.target.value)}
                  placeholder="https://play.myapp.io"
                  className={monoInputClass}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  End-User Wallet URL (Custom Domain)
                </label>
                <input
                  value={editWalletUrl}
                  onChange={(e) => setEditWalletUrl(e.target.value)}
                  onBlur={() => setEditOrigins((prev) => appendOriginIfMissing(prev, editWalletUrl))}
                  placeholder="https://wallet.app.com"
                  className={monoInputClass}
                />
                <p className="mt-1 text-[11px] text-slate-500">
                  Point DNS/reverse-proxy for <code className="font-mono">wallet.app.com</code> to ArzRail. Incoming traffic on that host is automatically locked to this tenant&apos;s wallet.
                </p>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Settlement Webhook URL (HMAC-SHA256 Signed)
                </label>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="url"
                    value={editWebhook}
                    onChange={(e) => setEditWebhook(e.target.value)}
                    placeholder="https://api.myapp.io/webhooks/arzrail"
                    className={monoInputClass}
                  />
                  <button
                    type="button"
                    disabled={testingWebhook || !activeTenant.webhookUrl || webhookCooldownRemainingSec > 0}
                    onClick={handleTestWebhook}
                    className="min-h-[44px] px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap shrink-0 cursor-pointer tabular-nums"
                    title={activeTenant.webhookUrl ? 'Send signed test event to saved webhook URL' : 'Save a webhook URL first'}
                  >
                    {testingWebhook
                      ? 'Sending...'
                      : webhookCooldownRemainingSec > 0
                        ? `Wait ${webhookCooldownRemainingSec}s`
                        : 'Test Webhook'}
                  </button>
                </div>
              </div>
            </div>

            {/* Active End-User Wallet Link Bar */}
            {(() => {
              const fallbackUrl =
                typeof window !== 'undefined'
                  ? `${window.location.origin}/?tenant=${activeTenant.id}`
                  : `/?tenant=${activeTenant.id}`;
              const resolvedWalletUrl = activeTenant.walletUrl || fallbackUrl;
              const resolvedEmbedUrl = `${resolvedWalletUrl}${resolvedWalletUrl.includes('?') ? '&' : '?'}embed=1`;
              const enabledAuthModes = [
                activeTenant.authPolicy?.allowEmailOtp !== false ? 'Email OTP' : null,
                activeTenant.authPolicy?.allowPasskey !== false ? 'Passkey' : null,
                activeTenant.authPolicy?.allowBrowserWallet !== false ? 'Browser Wallet' : null,
              ]
                .filter(Boolean)
                .join(' · ');
              return (
                <div className="space-y-3">
                  <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 flex flex-col gap-3 text-xs">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <Globe className="w-4 h-4 text-blue-600 shrink-0" />
                        <div className="min-w-0">
                          <div className="text-slate-500">
                            {activeTenant.walletUrl ? 'Configured Custom End-User Wallet URL' : 'Default End-User Wallet URL'}
                          </div>
                          <div className="font-mono text-slate-900 truncate">{resolvedWalletUrl}</div>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          disabled={dnsBusy || !(editWalletUrl || activeTenant.walletUrl)}
                          onClick={handleCheckWalletDns}
                          className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 disabled:opacity-50 cursor-pointer"
                        >
                          <ShieldCheck className={`w-3.5 h-3.5 text-blue-600 ${dnsBusy ? 'animate-pulse' : ''}`} />
                          {dnsBusy ? 'Checking...' : 'Check Wallet Domain & TLS'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard.writeText(resolvedWalletUrl);
                            setCopiedUrl(true);
                            if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
                            copyTimerRef.current = window.setTimeout(() => setCopiedUrl(false), 1500);
                          }}
                          className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 cursor-pointer"
                        >
                          {copiedUrl ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                          {copiedUrl ? 'Copied' : 'Copy URL'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard.writeText(resolvedEmbedUrl);
                            setCopiedEmbedUrl(true);
                            if (embedCopyTimerRef.current !== null) window.clearTimeout(embedCopyTimerRef.current);
                            embedCopyTimerRef.current = window.setTimeout(() => setCopiedEmbedUrl(false), 1500);
                          }}
                          className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 cursor-pointer"
                        >
                          {copiedEmbedUrl ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                          {copiedEmbedUrl ? 'Copied' : 'Copy Embed URL'}
                        </button>
                      </div>
                    </div>

                    <div className="pt-2 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
                      <span>
                        Auth: <strong className="text-slate-800">{enabledAuthModes || 'Email OTP'}</strong>
                        {' · '}OTP Expiry {activeTenant.mailPolicy?.otpExpiryMinutes ?? 10}m (45s resend cooldown)
                      </span>
                      <span className="font-mono">
                        {activeTenant.authPolicy?.allowedChainIds?.length
                          ? `${activeTenant.authPolicy.allowedChainIds.length} allowed chain(s)`
                          : 'All active chains allowed'}
                      </span>
                    </div>
                  </div>

                  {dnsResult && (
                    <div className="p-3.5 rounded-lg bg-white border border-slate-200 space-y-2 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-slate-900">
                          Domain &amp; TLS Diagnostics ({dnsResult.walletHost || 'custom host'})
                        </span>
                        <span className="font-mono text-[11px] text-slate-600 tabular-nums">
                          {dnsResult.summary.passed} pass · {dnsResult.summary.warned} warn · {dnsResult.summary.failed} fail
                        </span>
                      </div>
                      <div className="divide-y divide-slate-100">
                        {dnsResult.records.map((rec, idx) => (
                          <div key={`${rec.type}-${rec.host}-${idx}`} className="py-2 flex flex-col sm:flex-row sm:items-start justify-between gap-1.5">
                            <div className="min-w-0">
                              <span className="font-mono font-medium text-slate-900">{rec.type}</span>{' '}
                              <span className="font-mono text-slate-500">{rec.host}</span>
                              <div className="text-[11px] text-slate-600 break-all mt-0.5">{rec.found || rec.expected}</div>
                            </div>
                            <span
                              className={`font-medium shrink-0 ${
                                rec.status === 'pass'
                                  ? 'text-emerald-700'
                                  : rec.status === 'warn'
                                    ? 'text-amber-700'
                                    : 'text-rose-700'
                              }`}
                            >
                              {rec.status.toUpperCase()}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Webhook Signing Secret Vault */}
                  <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 space-y-3 text-xs">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 font-semibold text-slate-900">
                          <KeyRound className="w-3.5 h-3.5 text-slate-600 shrink-0" />
                          Webhook Signing Secret (Encrypted Vault)
                        </div>
                        <div className="mt-0.5 text-slate-600 font-mono truncate tabular-nums">
                          {activeTenant.webhookSecretHint || 'whsec_••••••••'}
                          {activeTenant.webhookSecretRotatedAt
                            ? ` · Rotated ${new Date(activeTenant.webhookSecretRotatedAt).toLocaleDateString()}`
                            : ''}
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {revealedSecret ? (
                          <button
                            type="button"
                            onClick={() => setRevealedSecret(null)}
                            className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 cursor-pointer"
                          >
                            <EyeOff className="w-3.5 h-3.5" /> Hide Secret
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setSecretAction(secretAction === 'reveal' ? null : 'reveal');
                              setSecretPasscode('');
                              setSecretError(null);
                            }}
                            className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" /> Reveal Secret
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setSecretAction(secretAction === 'rotate' ? null : 'rotate');
                            setSecretPasscode('');
                            setSecretError(null);
                          }}
                          className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 cursor-pointer"
                        >
                          <RefreshCw className="w-3.5 h-3.5" /> Rotate Secret
                        </button>
                      </div>
                    </div>

                    {secretAction && (
                      <div className="pt-2.5 border-t border-slate-200 space-y-2">
                        <p className="text-[11px] text-slate-600">
                          Enter your current admin passcode to{' '}
                          {secretAction === 'reveal'
                            ? 'reveal this tenant’s HMAC signing secret.'
                            : 'generate a brand-new HMAC signing secret (immediately invalidates the old one).'}
                        </p>
                        <div className="flex flex-col sm:flex-row gap-2">
                          <input
                            type="password"
                            autoComplete="current-password"
                            value={secretPasscode}
                            onChange={(e) => setSecretPasscode(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                handleWebhookSecretSubmit();
                              }
                            }}
                            placeholder="Current admin passcode"
                            className={`${inputClass} flex-1`}
                          />
                          <button
                            type="button"
                            disabled={secretBusy || !secretPasscode}
                            onClick={handleWebhookSecretSubmit}
                            className="min-h-[44px] px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 shrink-0 cursor-pointer"
                          >
                            {secretBusy
                              ? 'Verifying...'
                              : secretAction === 'reveal'
                                ? 'Confirm Reveal'
                                : 'Confirm Rotate'}
                          </button>
                        </div>
                        {secretError && <p className="text-[11px] text-rose-700">{secretError}</p>}
                      </div>
                    )}

                    {revealedSecret && (
                      <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 space-y-2">
                        <div className="text-[11px] font-medium text-amber-900">
                          Store this secret in your backend env vars and verify <code className="font-mono">X-ArzRail-Signature</code> on incoming webhooks.
                        </div>
                        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                          <div className="font-mono text-xs break-all bg-white border border-amber-200 rounded px-2.5 py-2 text-slate-900 flex-1 select-all">
                            {revealedSecret}
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              navigator.clipboard.writeText(revealedSecret);
                              setCopiedSecret(true);
                              if (secretCopyTimerRef.current !== null) {
                                window.clearTimeout(secretCopyTimerRef.current);
                              }
                              secretCopyTimerRef.current = window.setTimeout(() => setCopiedSecret(false), 1500);
                            }}
                            className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 shrink-0 cursor-pointer"
                          >
                            {copiedSecret ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                            {copiedSecret ? 'Copied' : 'Copy'}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              );
            })()}

            {/* Custom Fee Sponsor & Relayer Vault */}
            <div className="pt-4 border-t border-slate-200 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">
                    Custom Fee Sponsor Vault &amp; Relayer Policy
                  </h3>
                  <p className="text-xs text-slate-500">
                    Replaces external Paymasters: sponsors EVM gas via SponsorRelayerVault.sol or TRON Energy/Bandwidth delegation.
                  </p>
                </div>
                <label className="inline-flex items-center gap-2 min-h-[40px] text-sm font-medium text-slate-800 cursor-pointer shrink-0">
                  <input
                    type="checkbox"
                    checked={editSponsorEnabled}
                    onChange={(e) => setEditSponsorEnabled(e.target.checked)}
                    className="w-4 h-4 rounded border-slate-300 text-blue-600"
                  />
                  Sponsor Relayer Active
                </label>
              </div>

              {/* Tank Balance & Top-Up */}
              <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <Fuel className="w-5 h-5 text-blue-600 shrink-0" />
                  <div>
                    <div className="text-xs text-slate-500">Sponsor Tank Reserve</div>
                    <div className="text-lg font-semibold text-slate-900 font-mono tabular-nums">
                      ${activeTenant.sponsorPolicy.tankBalanceUsd.toFixed(2)} USD
                      <span className="text-xs font-normal text-slate-500 ml-2">
                        (${activeTenant.sponsorPolicy.spentTodayUsd.toFixed(2)} spent today)
                      </span>
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleTopUpTank(100)}
                    className="min-h-[40px] px-3 py-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 cursor-pointer"
                  >
                    +$100 Tank
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleTopUpTank(500)}
                    className="min-h-[40px] px-3 py-1.5 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer"
                  >
                    +$500 Tank
                  </button>
                </div>
              </div>

              {/* Real On-Chain SponsorRelayerVault Funding & Escrow Signer Binding */}
              <div className="p-4 rounded-lg bg-white border border-slate-200 space-y-3 text-xs">
                <div className="font-semibold text-slate-900">
                  Direct On-Chain Sync (via Chain Fee Wallet)
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                  <div className="sm:col-span-4">
                    <label className="block text-[11px] text-slate-600 mb-1">EVM Network</label>
                    <select
                      value={onChainChainId}
                      onChange={(e) => setOnChainChainId(Number(e.target.value))}
                      className={inputClass}
                    >
                      {snapshot.chains
                        .filter((c) => c.vmType === 'EVM')
                        .map((c) => (
                          <option key={c.id} value={c.chainId}>
                            {c.shortName} ({c.nativeSymbol})
                          </option>
                        ))}
                    </select>
                  </div>
                  <div className="sm:col-span-3">
                    <label className="block text-[11px] text-slate-600 mb-1">Deposit Amount</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0.001"
                      value={onChainTankAmount}
                      onChange={(e) => setOnChainTankAmount(e.target.value)}
                      className={monoInputClass}
                    />
                  </div>
                  <div className="sm:col-span-5 flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={onChainBusy || !snapshot.chainWallets?.[onChainChainId]?.hasPrivateKey}
                      onClick={handleFundRelayerOnChain}
                      className="flex-1 min-h-[44px] px-3 py-2 text-xs font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                    >
                      {onChainBusy ? 'Sending...' : 'Fund Vault On-Chain'}
                    </button>
                    <button
                      type="button"
                      disabled={onChainBusy || !snapshot.chainWallets?.[onChainChainId]?.hasPrivateKey}
                      onClick={handleBindEscrowOnChain}
                      className="flex-1 min-h-[44px] px-3 py-2 text-xs font-medium text-slate-800 bg-slate-100 rounded-lg hover:bg-slate-200 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                    >
                      Bind Escrow Signer
                    </button>
                  </div>
                </div>
                <p className="text-[11px] text-slate-500">
                  Sends native gas straight from your chain Fee Wallet to <code className="font-mono">SponsorRelayerVault.fundTenantTank()</code>, and authorizes your Approval Stamp on <code className="font-mono">EscrowSettlementRouter</code>.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">Relayer Mechanism</label>
                  <select
                    value={editSponsorMode}
                    onChange={(e) => setEditSponsorMode(e.target.value as FeeSponsorPolicy['mode'])}
                    className={inputClass}
                  >
                    <option value="hybrid-relayer">Hybrid (EVM Meta-Tx + TRON Energy)</option>
                    <option value="meta-tx-relayer">EVM Meta-Tx Relayer (EIP-2771)</option>
                    <option value="tron-energy-delegation">TRON Energy &amp; Bandwidth</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">Daily Cap (USD)</label>
                  <input
                    type="number"
                    inputMode="decimal"
                    min="1"
                    value={editBudget}
                    onChange={(e) => setEditBudget(e.target.value)}
                    className={`${monoInputClass} tabular-nums`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">Max Fee / Tx (USD)</label>
                  <input
                    type="number"
                    inputMode="decimal"
                    step="0.01"
                    min="0.01"
                    value={editMaxTxFee}
                    onChange={(e) => setEditMaxTxFee(e.target.value)}
                    className={`${monoInputClass} tabular-nums`}
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
                {[
                  ['Onboarding', sponsorOnboarding, setSponsorOnboarding],
                  ['USDC Swaps', sponsorSwaps, setSponsorSwaps],
                  ['Transfers', sponsorTransfers, setSponsorTransfers],
                  ['Escrow Ops', sponsorEscrow, setSponsorEscrow],
                ].map(([label, checked, setter]) => (
                  <label
                    key={label as string}
                    className="flex items-center gap-2 min-h-[44px] p-2.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 cursor-pointer hover:bg-slate-50"
                  >
                    <input
                      type="checkbox"
                      checked={checked as boolean}
                      onChange={(e) => (setter as (v: boolean) => void)(e.target.checked)}
                      className="w-4 h-4 rounded border-slate-300 text-blue-600"
                    />
                    {label as string}
                  </label>
                ))}
              </div>

              <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-[11px] text-slate-600 leading-relaxed">
                <strong className="text-slate-800">Enterprise Relayer Guardrails:</strong>{' '}
                Set tight <code className="font-mono">Max Fee / Tx</code> and <code className="font-mono">Daily Cap</code> limits per tenant to isolate gas spikes, keep <code className="font-mono">Allowed Widget Origins</code> scoped to exact HTTPS origins, and verify <code className="font-mono">X-ArzRail-Signature</code> on every webhook endpoint.
              </div>
            </div>

            {/* Independent Tenant Mail, Auth & Network Policies */}
            <div className="pt-4 border-t border-slate-200 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">
                    Independent Mail, Auth &amp; Network Policies
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Isolate sender identity, sign-in methods, OTP expiry, white-label branding, and allowed blockchains for {activeTenant.name}. Configure a dedicated SMTP server in <strong>SMTP &amp; Mail</strong>.
                  </p>
                </div>
                <span className="text-[11px] font-mono text-slate-600">
                  {activeTenant.mailPolicy?.useCustomSmtp && activeTenant.smtpConfig?.enabled
                    ? 'Dedicated SMTP active'
                    : 'Platform SMTP fallback'}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {[
                  ['Allow Email OTP Sign-In', allowEmailOtp, setAllowEmailOtp],
                  ['Allow Passkey Sign-In', allowPasskey, setAllowPasskey],
                  ['Allow Browser Wallet', allowBrowserWallet, setAllowBrowserWallet],
                  ['Send OTP Emails', mailSendOtp, setMailSendOtp],
                  ['Send Tx Receipt Emails', mailSendReceipts, setMailSendReceipts],
                  ['White-Label Emails (Hide ArzRail)', mailWhiteLabel, setMailWhiteLabel],
                ].map(([label, checked, setter]) => (
                  <label
                    key={label as string}
                    className="flex items-center gap-2 min-h-[42px] px-3 py-2 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 cursor-pointer hover:bg-slate-50"
                  >
                    <input
                      type="checkbox"
                      checked={checked as boolean}
                      onChange={(e) => (setter as (v: boolean) => void)(e.target.checked)}
                      className="w-4 h-4 rounded border-slate-300 text-blue-600"
                    />
                    {label as string}
                  </label>
                ))}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    OTP Expiry (Minutes, 3–30)
                  </label>
                  <input
                    type="number"
                    min="3"
                    max="30"
                    value={mailOtpExpiry}
                    onChange={(e) => setMailOtpExpiry(e.target.value)}
                    className={`${monoInputClass} tabular-nums`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    Sender Name Override
                  </label>
                  <input
                    value={mailFromName}
                    onChange={(e) => setMailFromName(e.target.value)}
                    placeholder={activeTenant.name}
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    Sender From Email Override
                  </label>
                  <input
                    type="email"
                    value={mailFromEmail}
                    onChange={(e) => setMailFromEmail(e.target.value)}
                    placeholder="noreply@brand.com"
                    className={monoInputClass}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    Reply-To Email
                  </label>
                  <input
                    type="email"
                    value={mailReplyTo}
                    onChange={(e) => setMailReplyTo(e.target.value)}
                    placeholder="replies@brand.com"
                    className={monoInputClass}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    Support Email (Shown in Emails &amp; Footer)
                  </label>
                  <input
                    type="email"
                    value={mailSupportEmail}
                    onChange={(e) => setMailSupportEmail(e.target.value)}
                    placeholder="support@brand.com"
                    className={monoInputClass}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    Tenant Alert Email
                  </label>
                  <input
                    type="email"
                    value={mailAlertEmail}
                    onChange={(e) => setMailAlertEmail(e.target.value)}
                    placeholder="ops@brand.com"
                    className={monoInputClass}
                  />
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-medium text-slate-700">
                    Allowed Networks (leave unchecked to allow all active chains)
                  </label>
                  {allowedChainIds.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setAllowedChainIds([])}
                      className="text-[11px] font-medium text-blue-600 hover:underline cursor-pointer"
                    >
                      Allow all chains
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap gap-2">
                  {snapshot.chains
                    .filter((c) => c.status !== 'paused')
                    .map((c) => {
                      const active = allowedChainIds.includes(c.chainId);
                      return (
                        <button
                          type="button"
                          key={c.chainId}
                          onClick={() =>
                            setAllowedChainIds((prev) =>
                              prev.includes(c.chainId)
                                ? prev.filter((id) => id !== c.chainId)
                                : [...prev, c.chainId]
                            )
                          }
                          className={`min-h-[36px] px-3 py-1 rounded-lg border text-xs font-medium cursor-pointer transition-colors ${
                            active
                              ? 'bg-slate-900 text-white border-slate-900'
                              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                          }`}
                        >
                          {c.shortName}
                        </button>
                      );
                    })}
                </div>
              </div>
            </div>

            {/* Tenant Wallet Launch QR & Webhook Log */}
            <div className="pt-4 border-t border-slate-200 grid grid-cols-1 md:grid-cols-12 gap-5 items-start">
              <div className="md:col-span-5 p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
                  <QrCode className="w-4 h-4 text-blue-600" />
                  Player Wallet Launch QR
                </div>
                <p className="text-xs text-slate-500">
                  Users scan this QR to open {activeTenant.name}&apos;s branded wallet directly.
                </p>
                <div className="flex justify-center">
                  <QrCodeDisplay
                    value={
                      activeTenant.walletUrl ||
                      `${typeof window !== 'undefined' ? window.location.origin : ''}/?tenant=${activeTenant.id}`
                    }
                    size={132}
                    fileName={`${activeTenant.slug}-launch-qr.png`}
                  />
                </div>
              </div>

              <div className="md:col-span-7 p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
                    <Webhook className="w-4 h-4 text-blue-600" />
                    Recent HMAC-SHA256 Webhook Log
                  </div>
                  <span className="text-[11px] text-slate-500 font-mono">X-ArzRail-Signature</span>
                </div>
                <div className="space-y-2 max-h-56 overflow-y-auto">
                  {snapshot.webhookDeliveries.filter((w) => w.tenantId === activeTenant.id).length === 0 ? (
                    <div className="text-xs text-slate-500 py-4 text-center">
                      No webhook dispatches yet for {activeTenant.name}.
                    </div>
                  ) : (
                    snapshot.webhookDeliveries
                      .filter((w) => w.tenantId === activeTenant.id)
                      .slice(0, 6)
                      .map((w) => (
                        <div key={w.id} className="p-2.5 rounded-lg bg-white border border-slate-200 text-[11px] space-y-1">
                          <div className="flex items-center justify-between font-medium">
                            <span className="text-slate-900">{w.eventType}</span>
                            <span
                              className={
                                w.status === 'delivered'
                                  ? 'text-emerald-700'
                                  : w.status === 'blocked_ssrf' || w.status === 'failed'
                                    ? 'text-rose-700'
                                    : 'text-amber-700'
                              }
                            >
                              {w.status}
                              {w.httpStatus ? ` (${w.httpStatus})` : ''}
                            </span>
                          </div>
                          <div className="font-mono text-slate-500 truncate">{w.payloadPreview}</div>
                          <div className="font-mono text-slate-400 truncate">
                            {w.error ? w.error : w.signatureHeader}
                          </div>
                        </div>
                      ))
                  )}
                </div>
              </div>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
