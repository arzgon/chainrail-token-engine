import React, { useState } from 'react';
import { Plus, Save, Check, ExternalLink, Fuel, QrCode, Webhook } from 'lucide-react';
import { api } from '../api';
import type { FeeSponsorPolicy, PlatformSnapshot, TenantApp } from '../types';
import { QrCodeDisplay } from './QrComponents';

interface TenantsViewProps {
  snapshot: PlatformSnapshot;
  onSnapshot: (s: PlatformSnapshot) => void;
  onOpenUserPortal: (tenantId: string) => void;
}

export const TenantsView: React.FC<TenantsViewProps> = ({
  snapshot,
  onSnapshot,
  onOpenUserPortal,
}) => {
  const [selectedId, setSelectedId] = useState(snapshot.tenants[0]?.id || '');
  const [showCreate, setShowCreate] = useState(false);

  const [newName, setNewName] = useState('');
  const [newCategory, setNewCategory] = useState('Betting & Gaming');
  const [newColor, setNewColor] = useState('#1D4ED8');
  const [newOrigins, setNewOrigins] = useState('https://app.example.com');
  const [newChainId, setNewChainId] = useState(137);
  const [newBudget, setNewBudget] = useState('150');

  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const activeTenant: TenantApp | undefined =
    snapshot.tenants.find((t) => t.id === selectedId) || snapshot.tenants[0];

  const [editName, setEditName] = useState(activeTenant?.name || '');
  const [editColor, setEditColor] = useState(activeTenant?.primaryColor || '#1D4ED8');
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

  const selectTenant = (t: TenantApp) => {
    setSelectedId(t.id);
    setEditName(t.name);
    setEditColor(t.primaryColor);
    setEditOrigins(t.allowedOrigins.join(', '));
    setEditTokenId(t.assignedTokenId || '');
    setEditWebhook(t.webhookUrl);
    setEditSponsorEnabled(t.sponsorPolicy.enabled);
    setEditSponsorMode(t.sponsorPolicy.mode);
    setEditBudget(String(t.sponsorPolicy.dailyBudgetUsd));
    setEditMaxTxFee(String(t.sponsorPolicy.maxTxFeeUsd));
    setSponsorOnboarding(t.sponsorPolicy.sponsorOnboarding);
    setSponsorSwaps(t.sponsorPolicy.sponsorSwaps);
    setSponsorTransfers(t.sponsorPolicy.sponsorTransfers);
    setSponsorEscrow(t.sponsorPolicy.sponsorEscrow);
    setStatusMsg(null);
    setError(null);
  };

  const handleCreateTenant = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await api.createTenant({
        name: newName,
        category: newCategory,
        primaryColor: newColor,
        allowedOrigins: newOrigins.split(',').map((s) => s.trim()).filter(Boolean),
        defaultChainId: newChainId,
        dailyBudgetUsd: Number(newBudget),
      });
      onSnapshot(res.snapshot);
      const created = res.snapshot.tenants[res.snapshot.tenants.length - 1];
      if (created) selectTenant(created);
      setShowCreate(false);
      setNewName('');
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
      const res = await api.updateTenant(activeTenant.id, {
        name: editName,
        primaryColor: editColor,
        allowedOrigins: editOrigins.split(',').map((s) => s.trim()).filter(Boolean),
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
      setStatusMsg('Tenant branding and Custom Fee Sponsor Relayer rules saved.');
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

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-slate-200">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            White-Label Tenants &amp; Custom Relayer Sponsor Tank
          </h1>
          <p className="mt-1 text-sm text-slate-600 max-w-2xl">
            Configure custom app branding, token-locked wallet assets, and your in-house Fee Sponsor
            Vault (EIP-2771 Meta-Tx Relayer on EVM + Energy Delegation on TRON) with zero external Paymaster lock-in.
          </p>
        </div>
        <button
          onClick={() => setShowCreate((v) => !v)}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 whitespace-nowrap shrink-0 cursor-pointer"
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
          <Check className="w-4 h-4" /> {statusMsg}
        </div>
      )}

      {showCreate && (
        <form
          onSubmit={handleCreateTenant}
          className="bg-white border border-slate-200 rounded-xl p-6 space-y-4"
        >
          <h2 className="text-base font-semibold text-slate-900">Create White-Label Tenant</h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">App Name</label>
              <input
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="e.g. AcePoker Club"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">Vertical</label>
              <input
                value={newCategory}
                onChange={(e) => setNewCategory(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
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
                    className="h-9 w-11 rounded border border-slate-300 cursor-pointer"
                  />
                  <input
                    value={newColor}
                    onChange={(e) => setNewColor(e.target.value)}
                    className="w-full px-2 py-2 text-xs font-mono border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">Daily Budget ($)</label>
                <input
                  type="number"
                  value={newBudget}
                  onChange={(e) => setNewBudget(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                />
              </div>
            </div>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">Allowed Origins (comma-separated)</label>
              <input
                value={newOrigins}
                onChange={(e) => setNewOrigins(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">Default Chain</label>
              <select
                value={newChainId}
                onChange={(e) => setNewChainId(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                {snapshot.chains.map((c) => (
                  <option key={c.id} value={c.chainId}>
                    {c.name} ({c.vmType})
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="flex justify-end gap-3">
            <button
              type="button"
              onClick={() => setShowCreate(false)}
              className="px-4 py-2 text-sm font-medium text-slate-700 border border-slate-300 rounded-lg cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="px-4 py-2 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 cursor-pointer"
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
              Click <strong>New App Tenant</strong> above to create your first white-label application, customize its branding colors, and fund its Custom Fee Sponsor Tank.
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
            className="lg:col-span-8 bg-white border border-slate-200 rounded-xl p-6 space-y-6"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
              <div>
                <h2 className="text-base font-semibold text-slate-900">{activeTenant.name} Configuration</h2>
                <div className="text-xs font-mono text-slate-500 mt-0.5">Tenant ID: {activeTenant.id}</div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onOpenUserPortal(activeTenant.id)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                >
                  Open User Wallet App <ExternalLink className="w-3.5 h-3.5" />
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-60 cursor-pointer"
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
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">Widget Primary Accent</label>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={editColor}
                    onChange={(e) => setEditColor(e.target.value)}
                    className="h-9 w-12 rounded border border-slate-300 cursor-pointer"
                  />
                  <input
                    value={editColor}
                    onChange={(e) => setEditColor(e.target.value)}
                    className="flex-1 px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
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
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  <option value="">Unassigned (USDC only)</option>
                  {snapshot.tokens.map((tok) => (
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
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Settlement Webhook URL (HMAC-SHA256 Signed)
              </label>
              <input
                type="url"
                value={editWebhook}
                onChange={(e) => setEditWebhook(e.target.value)}
                placeholder="https://api.myapp.io/webhooks/arzrail"
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
              />
            </div>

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
                <label className="inline-flex items-center gap-2 text-sm font-medium text-slate-800 cursor-pointer shrink-0">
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
                    className="px-3 py-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 cursor-pointer"
                  >
                    +$100 Tank
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleTopUpTank(500)}
                    className="px-3 py-1.5 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer"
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
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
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
                    min="1"
                    value={editBudget}
                    onChange={(e) => setEditBudget(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">Max Fee / Tx (USD)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    value={editMaxTxFee}
                    onChange={(e) => setEditMaxTxFee(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg"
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
                    className="flex items-center gap-2 p-2.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 cursor-pointer hover:bg-slate-50"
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
                    value={`${typeof window !== 'undefined' ? window.location.origin : ''}/?tenant=${activeTenant.id}`}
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
