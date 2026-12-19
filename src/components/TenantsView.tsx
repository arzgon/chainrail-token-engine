import React, { useEffect, useState } from 'react';
import { Plus, Save, Check, ExternalLink, Fuel, QrCode, Webhook, Globe, Copy } from 'lucide-react';
import { api } from '../api';
import type { FeeSponsorPolicy, PlatformSnapshot, TenantApp } from '../types';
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
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);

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
  }, [activeTenant?.id]);

  const selectTenant = (t: TenantApp) => {
    setSelectedId(t.id);
    setStatusMsg(null);
    setError(null);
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
      });
      onSnapshot(res.snapshot);
      setStatusMsg('Tenant branding, end-user wallet URL, and Relayer Sponsor rules saved.');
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
    if (!activeTenant) return;
    setTestingWebhook(true);
    setError(null);
    setStatusMsg(null);
    try {
      const res = await api.testTenantWebhook(activeTenant.id);
      onSnapshot(res.snapshot);
      if (res.record.status === 'delivered') {
        setStatusMsg(`Test webhook delivered (HTTP ${res.record.httpStatus || 200}) to ${res.record.webhookUrl}.`);
      } else {
        setError(`Test webhook ${res.record.status}: ${res.record.error || 'Verify URL and try again.'}`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Webhook test failed.');
    } finally {
      setTestingWebhook(false);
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
                    disabled={testingWebhook || !activeTenant.webhookUrl}
                    onClick={handleTestWebhook}
                    className="min-h-[44px] px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                    title={activeTenant.webhookUrl ? 'Send signed test event to saved webhook URL' : 'Save a webhook URL first'}
                  >
                    {testingWebhook ? 'Sending...' : 'Test Webhook'}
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
              return (
                <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2 min-w-0">
                    <Globe className="w-4 h-4 text-blue-600 shrink-0" />
                    <div className="min-w-0">
                      <div className="text-slate-500">
                        {activeTenant.walletUrl ? 'Configured Custom End-User Wallet URL' : 'Default End-User Wallet URL'}
                      </div>
                      <div className="font-mono text-slate-900 truncate">{resolvedWalletUrl}</div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard.writeText(resolvedWalletUrl);
                      setCopiedUrl(true);
                      setTimeout(() => setCopiedUrl(false), 1500);
                    }}
                    className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 shrink-0 cursor-pointer"
                  >
                    {copiedUrl ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                    {copiedUrl ? 'Copied' : 'Copy URL'}
                  </button>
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
