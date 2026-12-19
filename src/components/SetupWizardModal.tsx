import React, { useState } from 'react';
import { Check, Copy, KeyRound, ShieldCheck, Wallet, X, Building2, Bell, Server } from 'lucide-react';
import { api } from '../api';
import type { PlatformSnapshot } from '../types';
import { shortHex } from './ChainIcon';
import { generateTraefikComposeLabels } from '../utils/traefik';

interface SetupWizardModalProps {
  isOpen: boolean;
  onClose: () => void;
  snapshot: PlatformSnapshot;
  onSnapshot: (s: PlatformSnapshot) => void;
  onNavigate: (tab: string) => void;
}

const inputClass =
  'w-full min-h-[44px] px-3 py-2 text-base sm:text-sm border border-slate-300 rounded-lg bg-white text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600 transition-colors';

export const SetupWizardModal: React.FC<SetupWizardModalProps> = ({
  isOpen,
  onClose,
  snapshot,
  onSnapshot,
  onNavigate,
}) => {
  const [step, setStep] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);

  // Step 2: Chain selection for Fee Wallets
  const [selectedChainIds, setSelectedChainIds] = useState<number[]>(
    () => snapshot.chains.filter((c) => c.status === 'active').map((c) => c.chainId)
  );

  // Step 3: Alert Email
  const [alertEmail, setAlertEmail] = useState(snapshot.automationConfig?.alertEmail || '');

  // Step 4: First Tenant
  const [tenantName, setTenantName] = useState('');
  const [walletUrl, setWalletUrl] = useState('');
  const [primaryColor, setPrimaryColor] = useState('#1D4ED8');
  const [createdApiKey, setCreatedApiKey] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState(false);
  const [copiedTraefik, setCopiedTraefik] = useState(false);

  if (!isOpen) return null;

  const stampReady = snapshot.enterpriseStatus.escrowSignerSource !== 'temporary';

  const handleGenerateStamp = async () => {
    setBusy(true);
    setError(null);
    setStatus(null);
    try {
      const res = await api.generateEscrowSigner();
      onSnapshot(res.snapshot);
      setStatus(`Permanent approval stamp created (${shortHex(res.address, 8, 6)}).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create approval stamp.');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateSelectedWallets = async () => {
    setBusy(true);
    setError(null);
    setStatus(null);
    try {
      let latest = snapshot;
      let created = 0;
      for (const id of selectedChainIds) {
        if (latest.chainWallets?.[id]?.hasPrivateKey) continue;
        const res = await api.generateChainFeeWallet(id);
        latest = res.snapshot;
        created += 1;
      }
      onSnapshot(latest);
      setStatus(
        created > 0
          ? `Created ${created} encrypted Fee Wallet${created === 1 ? '' : 's'}. You can scan each QR code in Chains & Adapters to deposit gas.`
          : 'Selected chains already have Fee Wallets configured.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create fee wallets.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveAlerts = async () => {
    setBusy(true);
    setError(null);
    setStatus(null);
    try {
      const res = await api.updateAutomationConfig({
        enabled: true,
        autoBackupEnabled: true,
        alertEmail: alertEmail.trim(),
      });
      onSnapshot(res.snapshot);
      setStatus('Background monitoring, low-gas alerts, and daily backups enabled.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save monitoring settings.');
    } finally {
      setBusy(false);
    }
  };

  const handleProvisionTenant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tenantName.trim()) return;
    setBusy(true);
    setError(null);
    setStatus(null);
    try {
      const cleanUrl = walletUrl.trim();
      const origins = cleanUrl
        ? [new URL(/^https?:\/\//i.test(cleanUrl) ? cleanUrl : `https://${cleanUrl}`).origin]
        : [];
      const created = await api.createTenant({
        name: tenantName.trim(),
        category: 'Web3 Application',
        primaryColor,
        walletUrl: cleanUrl,
        allowedOrigins: origins,
        defaultChainId: selectedChainIds[0] || 137,
        dailyBudgetUsd: 100,
      });
      const newest = created.snapshot.tenants[created.snapshot.tenants.length - 1];
      let finalSnap = created.snapshot;
      if (newest) {
        const keyRes = await api.createApiKey(newest.id, 'Production Backend', [
          'wallet:auth',
          'token:read',
          'gasless:swap',
          'escrow:settle',
        ]);
        finalSnap = keyRes.snapshot;
        setCreatedApiKey(keyRes.rawSecret);
      }
      onSnapshot(finalSnap);
      setStatus(`Tenant "${tenantName.trim()}" created with an encrypted webhook secret and API key.`);
      setStep(5);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to provision tenant.');
    } finally {
      setBusy(false);
    }
  };

  const traefikSnippet = generateTraefikComposeLabels({
    domains: walletUrl.trim() ? [walletUrl.trim()] : snapshot.tenants.map((t) => t.walletUrl).filter(Boolean),
    port: 3000,
    network: 'traefik',
    entrypoint: 'websecure',
    certResolver: 'letsencrypt',
    adminAllowedIps: '',
  });

  const steps = [
    { n: 1, label: 'Stamp', icon: ShieldCheck },
    { n: 2, label: 'Wallets', icon: Wallet },
    { n: 3, label: 'Alerts', icon: Bell },
    { n: 4, label: 'Tenant', icon: Building2 },
    { n: 5, label: 'Traefik', icon: Server },
  ];

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-2xl bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xl max-h-[92vh] flex flex-col">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Guided One-Click Setup Wizard</h2>
            <p className="text-xs text-slate-500">Get ArzRail ready without editing .env or touching crypto CLIs.</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close setup wizard"
            className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Step Indicator */}
        <div className="px-6 py-3 bg-slate-50 border-b border-slate-200 grid grid-cols-5 gap-2">
          {steps.map((s) => {
            const Icon = s.icon;
            const active = step === s.n;
            const done = step > s.n;
            return (
              <button
                key={s.n}
                type="button"
                onClick={() => setStep(s.n)}
                className={`flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-medium cursor-pointer transition-colors ${
                  active
                    ? 'bg-slate-900 text-white'
                    : done
                      ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                      : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden sm:inline">{s.label}</span>
              </button>
            );
          })}
        </div>

        <div className="p-6 overflow-y-auto space-y-4 flex-1">
          {error && (
            <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-800">{error}</div>
          )}
          {status && (
            <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-center gap-2">
              <Check className="w-4 h-4 shrink-0" />
              <span>{status}</span>
            </div>
          )}

          {step === 1 && (
            <div className="space-y-4">
              <h3 className="text-base font-semibold text-slate-900">1. Create Your Permanent Approval Stamp</h3>
              <p className="text-sm text-slate-600 leading-relaxed">
                This acts as your platform&apos;s digital rubber stamp for approving escrow payouts. It holds <strong>zero money</strong> and is encrypted automatically inside your server volume.
              </p>
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <span className="font-mono text-slate-800">{shortHex(snapshot.escrowSignerAddress, 12, 8)}</span>
                <span className={`font-medium ${stampReady ? 'text-emerald-700' : 'text-amber-700'}`}>
                  {stampReady ? 'Permanent stamp active' : 'Temporary (needs generation)'}
                </span>
              </div>
              {!stampReady && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleGenerateStamp}
                  className="min-h-[44px] inline-flex items-center gap-2 px-5 py-2 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 cursor-pointer disabled:opacity-60"
                >
                  <KeyRound className="w-4 h-4" />
                  {busy ? 'Generating...' : 'Generate Permanent Stamp'}
                </button>
              )}
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4">
              <h3 className="text-base font-semibold text-slate-900">2. Auto-Create Fee Wallets per Chain</h3>
              <p className="text-sm text-slate-600 leading-relaxed">
                Pick the networks you want to support. ArzRail creates an encrypted wallet for each one automatically—afterwards, just scan the QR code to deposit a small gas balance.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {snapshot.chains.map((chain) => {
                  const exists = Boolean(snapshot.chainWallets?.[chain.chainId]?.hasPrivateKey);
                  const checked = selectedChainIds.includes(chain.chainId);
                  return (
                    <label
                      key={chain.id}
                      className="flex items-center justify-between gap-2 p-3 rounded-xl border border-slate-200 bg-white cursor-pointer hover:bg-slate-50 text-xs"
                    >
                      <div className="flex items-center gap-2.5">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => {
                            setSelectedChainIds((prev) =>
                              e.target.checked ? [...prev, chain.chainId] : prev.filter((id) => id !== chain.chainId)
                            );
                          }}
                          className="w-4 h-4 rounded border-slate-300 text-blue-600"
                        />
                        <div>
                          <div className="font-semibold text-slate-900">{chain.shortName}</div>
                          <div className="text-slate-500">{chain.nativeSymbol} · {chain.vmType}</div>
                        </div>
                      </div>
                      <span className={exists ? 'text-emerald-700 font-medium' : 'text-slate-400'}>
                        {exists ? 'Ready' : 'New'}
                      </span>
                    </label>
                  );
                })}
              </div>
              <button
                type="button"
                disabled={busy || selectedChainIds.length === 0}
                onClick={handleCreateSelectedWallets}
                className="min-h-[44px] inline-flex items-center gap-2 px-5 py-2 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 cursor-pointer disabled:opacity-60"
              >
                <Wallet className="w-4 h-4" />
                {busy ? 'Creating Wallets...' : 'Create Selected Fee Wallets'}
              </button>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-4">
              <h3 className="text-base font-semibold text-slate-900">3. Enable Auto-Monitoring &amp; Daily Backups</h3>
              <p className="text-sm text-slate-600 leading-relaxed">
                ArzRail will check your Fee Wallet balances and RPC health every 30 minutes, save daily volume backups automatically, and email you whenever a wallet runs low on gas.
              </p>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Operator Alert Email (uses your SMTP settings)
                </label>
                <input
                  type="email"
                  value={alertEmail}
                  onChange={(e) => setAlertEmail(e.target.value)}
                  placeholder="ops@yourdomain.com"
                  className={inputClass}
                />
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={handleSaveAlerts}
                className="min-h-[44px] inline-flex items-center gap-2 px-5 py-2 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 cursor-pointer disabled:opacity-60"
              >
                <Bell className="w-4 h-4" />
                {busy ? 'Saving...' : 'Enable Monitoring & Backups'}
              </button>
            </div>
          )}

          {step === 4 && (
            <form onSubmit={handleProvisionTenant} className="space-y-4">
              <h3 className="text-base font-semibold text-slate-900">4. Create Your First White-Label Tenant</h3>
              <p className="text-sm text-slate-600 leading-relaxed">
                This provisions your app brand, generates a real encrypted webhook secret, and issues your first scoped backend API key.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">App Name</label>
                  <input
                    required
                    value={tenantName}
                    onChange={(e) => setTenantName(e.target.value)}
                    placeholder="e.g. Acme Wallet"
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">Brand Color</label>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={primaryColor}
                      onChange={(e) => setPrimaryColor(e.target.value)}
                      className="h-[44px] w-12 rounded-lg border border-slate-300 bg-white p-1"
                    />
                    <input
                      value={primaryColor}
                      onChange={(e) => setPrimaryColor(e.target.value)}
                      className={`${inputClass} font-mono`}
                    />
                  </div>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Custom End-User Wallet URL (optional)
                </label>
                <input
                  value={walletUrl}
                  onChange={(e) => setWalletUrl(e.target.value)}
                  placeholder="https://wallet.yourdomain.com"
                  className={`${inputClass} font-mono`}
                />
              </div>
              <button
                type="submit"
                disabled={busy || !tenantName.trim()}
                className="min-h-[44px] inline-flex items-center gap-2 px-5 py-2 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 cursor-pointer disabled:opacity-60"
              >
                <Building2 className="w-4 h-4" />
                {busy ? 'Creating Tenant...' : 'Create Tenant & API Key'}
              </button>
            </form>
          )}

          {step === 5 && (
            <div className="space-y-4">
              <h3 className="text-base font-semibold text-slate-900">5. Ready for Traefik &amp; Gas Deposit</h3>
              {createdApiKey && (
                <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 space-y-2">
                  <div className="text-xs font-semibold text-amber-950">
                    Save your new Backend API Key (shown once)
                  </div>
                  <div className="flex items-center gap-2">
                    <code className="flex-1 text-xs font-mono bg-white border border-amber-200 rounded px-2.5 py-2 break-all">
                      {createdApiKey}
                    </code>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard.writeText(createdApiKey);
                        setCopiedKey(true);
                        setTimeout(() => setCopiedKey(false), 1500);
                      }}
                      className="min-h-[40px] px-3 py-1.5 text-xs font-medium bg-white border border-slate-300 rounded-lg cursor-pointer shrink-0"
                    >
                      {copiedKey ? 'Copied' : 'Copy'}
                    </button>
                  </div>
                </div>
              )}
              <p className="text-xs text-slate-600">
                Use <code className="font-mono">docker compose -f docker-compose.yml -f docker-compose.traefik.yml up -d</code> with the labels below, then deposit gas into each Fee Wallet QR code in <strong>Chains &amp; Adapters</strong>.
              </p>
              <div className="rounded-xl bg-slate-950 text-slate-100 p-4 space-y-2">
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard.writeText(traefikSnippet);
                      setCopiedTraefik(true);
                      setTimeout(() => setCopiedTraefik(false), 1500);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] bg-slate-800 hover:bg-slate-700 rounded cursor-pointer"
                  >
                    {copiedTraefik ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                    {copiedTraefik ? 'Copied' : 'Copy Traefik Labels'}
                  </button>
                </div>
                <pre className="text-[11px] font-mono overflow-x-auto leading-relaxed">{traefikSnippet}</pre>
              </div>
              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    onNavigate('chains');
                    onClose();
                  }}
                  className="min-h-[44px] px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer"
                >
                  Open Chains &amp; Deposit QR
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onNavigate('checklist');
                    onClose();
                  }}
                  className="min-h-[44px] px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                >
                  View Go-Live Checklist
                </button>
              </div>
            </div>
          )}
        </div>

        <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-2">
          <button
            type="button"
            disabled={step === 1}
            onClick={() => setStep((s) => Math.max(1, s - 1))}
            className="min-h-[40px] px-4 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 cursor-pointer disabled:opacity-40"
          >
            Back
          </button>
          <span className="text-xs text-slate-500 tabular-nums">Step {step} of 5</span>
          {step < 5 ? (
            <button
              type="button"
              onClick={() => {
                setError(null);
                setStatus(null);
                setStep((s) => Math.min(5, s + 1));
              }}
              className="min-h-[40px] px-4 py-1.5 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer"
            >
              Next
            </button>
          ) : (
            <button
              type="button"
              onClick={onClose}
              className="min-h-[40px] px-4 py-1.5 text-xs font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 cursor-pointer"
            >
              Done
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
