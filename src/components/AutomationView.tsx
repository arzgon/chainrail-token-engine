import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  Check,
  Copy,
  DatabaseBackup,
  Download,
  Fuel,
  Play,
  RefreshCw,
  RotateCcw,
  Save,
  Server,
  Trash2,
  Upload,
  Wand2,
} from 'lucide-react';
import { api } from '../api';
import type { AlertLogRecord, AutomationConfig, BackupFileInfo, PlatformSnapshot } from '../types';
import { generateTraefikComposeLabels, generateTraefikDynamicYaml } from '../utils/traefik';

interface AutomationViewProps {
  snapshot: PlatformSnapshot;
  onSnapshot: (s: PlatformSnapshot) => void;
  onOpenWizard: () => void;
}

const inputClass =
  'w-full min-h-[44px] px-3 py-2 text-base sm:text-sm border border-slate-300 rounded-lg bg-white text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600 transition-colors';

const monoInputClass =
  'w-full min-h-[44px] px-3 py-2 text-base sm:text-sm font-mono border border-slate-300 rounded-lg bg-white text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600 transition-colors';

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const AutomationView: React.FC<AutomationViewProps> = ({
  snapshot,
  onSnapshot,
  onOpenWizard,
}) => {
  const defaultCfg: AutomationConfig = snapshot.automationConfig || {
    enabled: true,
    balanceCheckIntervalMinutes: 30,
    lowBalanceThresholdUsd: 5,
    alertEmail: '',
    alertCooldownHours: 6,
    autoBackupEnabled: true,
    backupIntervalHours: 24,
    maxLocalBackups: 14,
    autoSyncSponsorTanks: false,
  };

  const [cfg, setCfg] = useState<AutomationConfig>(defaultCfg);
  const [backups, setBackups] = useState<BackupFileInfo[]>([]);
  const [alertLogs, setAlertLogs] = useState<AlertLogRecord[]>(snapshot.alertLogs || []);
  const [lastCheck, setLastCheck] = useState<string | null>(snapshot.lastAutoCheckAt || null);
  const [lastBackup, setLastBackup] = useState<string | null>(snapshot.lastAutoBackupAt || null);

  const [saving, setSaving] = useState(false);
  const [running, setRunning] = useState(false);
  const [syncingTanks, setSyncingTanks] = useState(false);
  const [creatingBackup, setCreatingBackup] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Restore controls
  const [restoreTarget, setRestoreTarget] = useState<{ filename?: string; backupData?: unknown; label: string } | null>(null);
  const [restorePassword, setRestorePassword] = useState('');
  const [restoring, setRestoring] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Traefik Generator state
  const detectedDomains = useMemo(() => {
    const urls = snapshot.tenants.map((t) => t.walletUrl).filter(Boolean);
    return urls.length > 0 ? urls.join(', ') : 'wallet.example.com';
  }, [snapshot.tenants]);

  const [traefikMode, setTraefikMode] = useState<'labels' | 'dynamic'>('labels');
  const [traefikDomains, setTraefikDomains] = useState(detectedDomains);
  const [traefikNetwork, setTraefikNetwork] = useState('traefik');
  const [traefikEntrypoint, setTraefikEntrypoint] = useState('websecure');
  const [traefikCertResolver, setTraefikCertResolver] = useState('letsencrypt');
  const [traefikPort, setTraefikPort] = useState('3000');
  const [traefikAllowedIps, setTraefikAllowedIps] = useState('');
  const [copiedTraefik, setCopiedTraefik] = useState(false);

  useEffect(() => {
    setTraefikDomains(detectedDomains);
  }, [detectedDomains]);

  useEffect(() => {
    let active = true;
    api
      .getAutomationStatus()
      .then((res) => {
        if (!active) return;
        setCfg(res.automationConfig);
        setBackups(res.backups);
        setAlertLogs(res.alertLogs);
        setLastCheck(res.lastAutoCheckAt);
        setLastBackup(res.lastAutoBackupAt);
      })
      .catch(() => {
        // Non-blocking initial load
      });
    return () => {
      active = false;
    };
  }, []);

  const totalTankUsd = snapshot.tenants.reduce((sum, t) => sum + t.sponsorPolicy.tankBalanceUsd, 0);
  const fundedFeeUsd = snapshot.totalFundedFeeUsd ?? 0;

  const traefikOutput = useMemo(() => {
    const opts = {
      domains: traefikDomains.split(',').map((d) => d.trim()).filter(Boolean),
      port: Number(traefikPort) || 3000,
      network: traefikNetwork.trim() || 'traefik',
      entrypoint: traefikEntrypoint.trim() || 'websecure',
      certResolver: traefikCertResolver.trim() || 'letsencrypt',
      adminAllowedIps: traefikAllowedIps,
    };
    return traefikMode === 'labels'
      ? generateTraefikComposeLabels(opts)
      : generateTraefikDynamicYaml(opts);
  }, [
    traefikMode,
    traefikDomains,
    traefikPort,
    traefikNetwork,
    traefikEntrypoint,
    traefikCertResolver,
    traefikAllowedIps,
  ]);

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setMsg(null);
    try {
      const res = await api.updateAutomationConfig(cfg);
      onSnapshot(res.snapshot);
      setCfg(res.automationConfig);
      setMsg('Automation schedule and alert settings saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save settings.');
    } finally {
      setSaving(false);
    }
  };

  const handleRunNow = async () => {
    setRunning(true);
    setError(null);
    setMsg(null);
    try {
      const res = await api.runAutomationNow(false);
      onSnapshot(res.snapshot);
      setBackups(res.backups);
      setAlertLogs(res.snapshot.alertLogs || []);
      setLastCheck(res.snapshot.lastAutoCheckAt || null);
      setLastBackup(res.snapshot.lastAutoBackupAt || null);
      setMsg(
        `Checked ${res.result.checkedChains} active chain(s) · ${res.result.alertsCreated} alert(s) logged${
          res.result.backupCreated ? ' · backup created' : ''
        }.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Health check failed.');
    } finally {
      setRunning(false);
    }
  };

  const handleSyncTanks = async () => {
    setSyncingTanks(true);
    setError(null);
    setMsg(null);
    try {
      const res = await api.syncSponsorTanks();
      onSnapshot(res.snapshot);
      setAlertLogs(res.snapshot.alertLogs || []);
      setMsg(
        `Synced Sponsor Tanks against $${res.result.totalFundedFeeUsd.toFixed(2)} in funded Fee Wallets (${res.result.updatedTenants} tenant cap${res.result.updatedTenants === 1 ? '' : 's'} adjusted).`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sponsor tank sync failed.');
    } finally {
      setSyncingTanks(false);
    }
  };

  const handleCreateBackup = async () => {
    setCreatingBackup(true);
    setError(null);
    setMsg(null);
    try {
      const res = await api.createLocalBackup();
      onSnapshot(res.snapshot);
      setBackups(res.backups);
      setAlertLogs(res.snapshot.alertLogs || []);
      setMsg(`Saved snapshot ${res.backup.filename} (${formatBytes(res.backup.sizeBytes)}).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Backup creation failed.');
    } finally {
      setCreatingBackup(false);
    }
  };

  const handleDeleteBackup = async (filename: string) => {
    setError(null);
    try {
      const res = await api.deleteLocalBackup(filename);
      setBackups(res.backups);
      setMsg(`Deleted backup ${filename}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete backup.');
    }
  };

  const handleUploadBackupFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        setRestoreTarget({ backupData: parsed, label: file.name });
        setRestorePassword('');
        setError(null);
      } catch {
        setError('Selected file is not valid JSON.');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleConfirmRestore = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!restoreTarget) return;
    setRestoring(true);
    setError(null);
    setMsg(null);
    try {
      const res = await api.restoreFromBackup({
        adminPassword: restorePassword,
        filename: restoreTarget.filename,
        backupData: restoreTarget.backupData,
      });
      onSnapshot(res.snapshot);
      setBackups(res.backups);
      setRestoreTarget(null);
      setRestorePassword('');
      setMsg(`Restored successfully. Safety snapshot saved as ${res.result.preRestoreFile}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Restore failed.');
    } finally {
      setRestoring(false);
    }
  };

  const handleCopyTraefik = () => {
    navigator.clipboard.writeText(traefikOutput);
    setCopiedTraefik(true);
    setTimeout(() => setCopiedTraefik(false), 1500);
  };

  const handleDownloadTraefik = () => {
    const blob = new Blob([traefikOutput], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = traefikMode === 'labels' ? 'docker-compose.traefik-labels.yml' : 'arzrail-dynamic.yml';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-slate-200">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Ops, Monitoring &amp; Traefik Automation
          </h1>
          <p className="mt-1 text-sm text-slate-600 max-w-2xl">
            Automate Fee Wallet balance monitoring, low-gas email alerts, Sponsor Tank syncing, scheduled volume backups, and ready-to-paste Traefik HTTPS routing.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            disabled={running}
            onClick={handleRunNow}
            className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer disabled:opacity-60"
          >
            <Play className="w-4 h-4 text-blue-600" />
            {running ? 'Running Checks...' : 'Run Health Check Now'}
          </button>
          <button
            type="button"
            onClick={onOpenWizard}
            className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer"
          >
            <Wand2 className="w-4 h-4" />
            Launch Setup Wizard
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3.5 rounded-lg border border-rose-200 bg-rose-50 text-sm text-rose-800">
          {error}
        </div>
      )}
      {msg && (
        <div className="p-3.5 rounded-lg border border-emerald-200 bg-emerald-50 text-sm text-emerald-800 flex items-center gap-2">
          <Check className="w-4 h-4 shrink-0" />
          <span>{msg}</span>
        </div>
      )}

      {/* Monitoring & Alert Rules */}
      <form onSubmit={handleSaveConfig} className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
          <div className="flex items-center gap-2.5">
            <Bell className="w-5 h-5 text-blue-600 shrink-0" />
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Background Health Checks &amp; Low-Gas Email Alerts
              </h2>
              <p className="text-xs text-slate-500">
                Last check:{' '}
                <span className="font-mono tabular-nums">
                  {lastCheck ? new Date(lastCheck).toLocaleString() : 'Never run yet'}
                </span>
              </p>
            </div>
          </div>
          <label className="inline-flex items-center gap-2 min-h-[40px] text-sm font-medium text-slate-800 cursor-pointer">
            <input
              type="checkbox"
              checked={cfg.enabled}
              onChange={(e) => setCfg((c) => ({ ...c, enabled: e.target.checked }))}
              className="w-4 h-4 rounded border-slate-300 text-blue-600"
            />
            Automation Enabled
          </label>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Check Interval (minutes)
            </label>
            <input
              type="number"
              min="5"
              max="1440"
              value={cfg.balanceCheckIntervalMinutes}
              onChange={(e) => setCfg((c) => ({ ...c, balanceCheckIntervalMinutes: Number(e.target.value) }))}
              className={`${monoInputClass} tabular-nums`}
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Low-Gas Alert Threshold (USD)
            </label>
            <input
              type="number"
              min="0"
              step="0.5"
              value={cfg.lowBalanceThresholdUsd}
              onChange={(e) => setCfg((c) => ({ ...c, lowBalanceThresholdUsd: Number(e.target.value) }))}
              className={`${monoInputClass} tabular-nums`}
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Alert Cooldown (hours)
            </label>
            <input
              type="number"
              min="1"
              max="168"
              value={cfg.alertCooldownHours}
              onChange={(e) => setCfg((c) => ({ ...c, alertCooldownHours: Number(e.target.value) }))}
              className={`${monoInputClass} tabular-nums`}
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Admin Alert Email
            </label>
            <input
              type="email"
              value={cfg.alertEmail}
              onChange={(e) => setCfg((c) => ({ ...c, alertEmail: e.target.value }))}
              placeholder="ops@yourdomain.com"
              className={inputClass}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 pt-2 border-t border-slate-100">
          <div className="flex items-end pb-1">
            <label className="inline-flex items-center gap-2 min-h-[40px] text-xs font-medium text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={cfg.autoBackupEnabled}
                onChange={(e) => setCfg((c) => ({ ...c, autoBackupEnabled: e.target.checked }))}
                className="w-4 h-4 rounded border-slate-300 text-blue-600"
              />
              Auto-Save Volume Backups
            </label>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Backup Interval (hours)
            </label>
            <input
              type="number"
              min="1"
              max="168"
              value={cfg.backupIntervalHours}
              onChange={(e) => setCfg((c) => ({ ...c, backupIntervalHours: Number(e.target.value) }))}
              className={`${monoInputClass} tabular-nums`}
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Keep Latest Backups
            </label>
            <input
              type="number"
              min="3"
              max="90"
              value={cfg.maxLocalBackups}
              onChange={(e) => setCfg((c) => ({ ...c, maxLocalBackups: Number(e.target.value) }))}
              className={`${monoInputClass} tabular-nums`}
            />
          </div>
          <div className="flex items-end pb-1">
            <label className="inline-flex items-center gap-2 min-h-[40px] text-xs font-medium text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={cfg.autoSyncSponsorTanks}
                onChange={(e) => setCfg((c) => ({ ...c, autoSyncSponsorTanks: e.target.checked }))}
                className="w-4 h-4 rounded border-slate-300 text-blue-600"
              />
              Auto-Cap Tanks to Real Gas
            </label>
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="min-h-[44px] inline-flex items-center gap-2 px-5 py-2 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 cursor-pointer disabled:opacity-60"
          >
            <Save className="w-4 h-4" />
            {saving ? 'Saving...' : 'Save Automation Rules'}
          </button>
        </div>
      </form>

      {/* Sponsor Tank Backing + Recent Alerts */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4">
          <div className="flex items-center gap-2">
            <Fuel className="w-5 h-5 text-blue-600" />
            <h2 className="text-base font-semibold text-slate-900">Fee Wallet vs. Sponsor Tanks</h2>
          </div>
          <p className="text-xs text-slate-600 leading-relaxed">
            Compare the real USD value held across all funded Fee Wallets against what your tenants can spend on free user transactions.
          </p>
          <div className="grid grid-cols-2 gap-3 text-xs">
            <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200">
              <div className="text-slate-500">Funded Fee Wallets</div>
              <div className="text-lg font-semibold font-mono tabular-nums text-slate-900 mt-1">
                ${fundedFeeUsd.toFixed(2)}
              </div>
            </div>
            <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200">
              <div className="text-slate-500">Tenant Tank Budgets</div>
              <div className="text-lg font-semibold font-mono tabular-nums text-slate-900 mt-1">
                ${totalTankUsd.toFixed(2)}
              </div>
            </div>
          </div>
          <button
            type="button"
            disabled={syncingTanks}
            onClick={handleSyncTanks}
            className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncingTanks ? 'animate-spin' : ''}`} />
            {syncingTanks ? 'Syncing...' : 'Sync Tank Caps to Real Wallet Balances'}
          </button>
        </div>

        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
            <h2 className="text-base font-semibold text-slate-900">Recent Automation Events</h2>
            <span className="text-xs text-slate-500 tabular-nums">{alertLogs.length} logged</span>
          </div>
          {alertLogs.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500">
              No automation events recorded yet. Click <strong>Run Health Check Now</strong> above to test RPC pings, wallet balances, and alerts.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 max-h-60 overflow-y-auto">
              {alertLogs.slice(0, 15).map((a) => (
                <div key={a.id} className="px-5 py-3 flex items-start justify-between gap-3 text-xs">
                  <div className="min-w-0 space-y-0.5">
                    <div className="font-medium text-slate-900">{a.message}</div>
                    <div className="font-mono text-[11px] text-slate-500">
                      {a.kind} · {new Date(a.timestamp).toLocaleString()}
                      {a.emailed ? ' · Email sent' : ''}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Scheduled Backups & Restore */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 sm:px-6 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <DatabaseBackup className="w-5 h-5 text-blue-600 shrink-0" />
            <div>
              <h2 className="text-base font-semibold text-slate-900">Scheduled Backups &amp; Safe Restore</h2>
              <p className="text-xs text-slate-500">
                Stored in <code className="font-mono">/app/data/backups</code> · Last auto backup:{' '}
                <span className="font-mono tabular-nums">
                  {lastBackup ? new Date(lastBackup).toLocaleString() : 'None yet'}
                </span>
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              onChange={handleUploadBackupFile}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" /> Restore JSON File
            </button>
            <button
              type="button"
              disabled={creatingBackup}
              onClick={handleCreateBackup}
              className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer disabled:opacity-60"
            >
              <DatabaseBackup className="w-3.5 h-3.5" />
              {creatingBackup ? 'Saving...' : 'Create Backup Now'}
            </button>
          </div>
        </div>

        {restoreTarget && (
          <form
            onSubmit={handleConfirmRestore}
            className="px-5 sm:px-6 py-4 bg-amber-50 border-b border-amber-200 flex flex-col md:flex-row md:items-center justify-between gap-3"
          >
            <div className="text-xs text-amber-950">
              <strong>Restore from {restoreTarget.label}?</strong> A safety backup of your current state is saved automatically first. Your admin passcode and encrypted vault keys are preserved.
            </div>
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 shrink-0">
              <input
                type="password"
                required
                autoComplete="current-password"
                value={restorePassword}
                onChange={(e) => setRestorePassword(e.target.value)}
                placeholder="Current admin passcode"
                className={`${inputClass} sm:w-52`}
              />
              <button
                type="submit"
                disabled={restoring}
                className="min-h-[44px] px-4 py-2 text-xs font-medium text-white bg-amber-700 rounded-lg hover:bg-amber-800 cursor-pointer disabled:opacity-60"
              >
                {restoring ? 'Restoring...' : 'Confirm Restore'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setRestoreTarget(null);
                  setRestorePassword('');
                }}
                className="min-h-[44px] px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </form>
        )}

        {backups.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500">
            No local backups saved yet. Click <strong>Create Backup Now</strong> to save your first snapshot.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {backups.map((b) => (
              <div
                key={b.filename}
                className="px-5 sm:px-6 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
              >
                <div className="min-w-0">
                  <div className="font-mono text-slate-900 truncate">{b.filename}</div>
                  <div className="text-slate-500 tabular-nums">
                    {b.kind} · {formatBytes(b.sizeBytes)} · {new Date(b.createdAt).toLocaleString()}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => api.downloadLocalBackup(b.filename).catch((err) => setError(err.message))}
                    className="min-h-[36px] inline-flex items-center gap-1 px-2.5 py-1 text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" /> Download
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setRestoreTarget({ filename: b.filename, label: b.filename });
                      setRestorePassword('');
                    }}
                    className="min-h-[36px] inline-flex items-center gap-1 px-2.5 py-1 text-blue-700 bg-white border border-blue-200 rounded-lg hover:bg-blue-50 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" /> Restore
                  </button>
                  <button
                    type="button"
                    aria-label={`Delete ${b.filename}`}
                    onClick={() => handleDeleteBackup(b.filename)}
                    className="min-h-[36px] inline-flex items-center justify-center px-2 py-1 text-rose-700 hover:bg-rose-50 rounded-lg cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Traefik Reverse Proxy Generator */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
          <div className="flex items-center gap-2.5">
            <Server className="w-5 h-5 text-blue-600 shrink-0" />
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Traefik Reverse Proxy Config Generator
              </h2>
              <p className="text-xs text-slate-500">
                Auto-built from your configured tenant wallet domain(s). Works with <code className="font-mono">docker-compose.traefik.yml</code> or Traefik v3 dynamic file provider.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg self-stretch sm:self-start">
            <button
              type="button"
              onClick={() => setTraefikMode('labels')}
              className={`min-h-[36px] px-3 py-1 text-xs font-medium rounded-md cursor-pointer ${
                traefikMode === 'labels' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              Compose Labels
            </button>
            <button
              type="button"
              onClick={() => setTraefikMode('dynamic')}
              className={`min-h-[36px] px-3 py-1 text-xs font-medium rounded-md cursor-pointer ${
                traefikMode === 'dynamic' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              dynamic.yml
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <div className="lg:col-span-2">
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Wallet Domain(s) (comma-separated)
            </label>
            <input
              value={traefikDomains}
              onChange={(e) => setTraefikDomains(e.target.value)}
              placeholder="wallet.yourdomain.com"
              className={monoInputClass}
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Container Port
            </label>
            <input
              type="number"
              min="1"
              max="65535"
              value={traefikPort}
              onChange={(e) => setTraefikPort(e.target.value)}
              className={`${monoInputClass} tabular-nums`}
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Traefik Docker Network
            </label>
            <input
              value={traefikNetwork}
              onChange={(e) => setTraefikNetwork(e.target.value)}
              placeholder="traefik"
              className={monoInputClass}
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              HTTPS Entrypoint
            </label>
            <input
              value={traefikEntrypoint}
              onChange={(e) => setTraefikEntrypoint(e.target.value)}
              placeholder="websecure"
              className={monoInputClass}
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Cert Resolver Name
            </label>
            <input
              value={traefikCertResolver}
              onChange={(e) => setTraefikCertResolver(e.target.value)}
              placeholder="letsencrypt"
              className={monoInputClass}
            />
          </div>
          <div className="sm:col-span-2 lg:col-span-3">
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Optional /admin IP Allowlist (CIDRs, comma-separated)
            </label>
            <input
              value={traefikAllowedIps}
              onChange={(e) => setTraefikAllowedIps(e.target.value)}
              placeholder="e.g. 203.0.113.10/32, 10.0.0.0/8 (leave blank to allow anywhere with passcode)"
              className={monoInputClass}
            />
          </div>
        </div>

        <div className="relative rounded-xl bg-slate-950 text-slate-100 p-4 overflow-x-auto">
          <div className="flex items-center justify-between gap-2 pb-3 mb-3 border-b border-slate-800 text-[11px] text-slate-400">
            <span>
              Run with:{' '}
              <code className="text-slate-200 font-mono">
                docker compose -f docker-compose.yml -f docker-compose.traefik.yml up -d
              </code>
            </span>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleCopyTraefik}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-100 cursor-pointer"
              >
                {copiedTraefik ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedTraefik ? 'Copied' : 'Copy'}
              </button>
              <button
                type="button"
                onClick={handleDownloadTraefik}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-100 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" /> Save File
              </button>
            </div>
          </div>
          <pre className="text-[11px] font-mono leading-relaxed whitespace-pre">{traefikOutput}</pre>
        </div>
      </div>
    </div>
  );
};
