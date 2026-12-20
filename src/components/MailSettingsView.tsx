import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Mail,
  Check,
  Server,
  Send,
  ShieldAlert,
  Copy,
  RefreshCw,
  Globe,
  RotateCcw,
} from 'lucide-react';
import { api, ApiError } from '../api';
import type { DomainDiagnosticsResult, PlatformSnapshot, SmtpPublicConfig } from '../types';

interface MailSettingsViewProps {
  snapshot: PlatformSnapshot;
  onSnapshot: (s: PlatformSnapshot) => void;
}

const inputClass =
  'w-full min-h-[44px] px-3 py-2 text-base sm:text-sm border border-slate-300 rounded-lg bg-white text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600 transition-colors';

const monoInputClass =
  'w-full min-h-[44px] px-3 py-2 text-base sm:text-sm font-mono border border-slate-300 rounded-lg bg-white text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600 transition-colors';

export const MailSettingsView: React.FC<MailSettingsViewProps> = ({
  snapshot,
  onSnapshot,
}) => {
  // 'platform' or tenant.id
  const [scope, setScope] = useState<string>('platform');
  const selectedTenant = useMemo(
    () => (scope === 'platform' ? null : snapshot.tenants.find((t) => t.id === scope) || null),
    [scope, snapshot.tenants]
  );

  const activeCfg: SmtpPublicConfig = useMemo(() => {
    if (selectedTenant?.smtpConfig) return selectedTenant.smtpConfig;
    if (selectedTenant) {
      return {
        enabled: false,
        host: '',
        port: 587,
        secure: false,
        user: '',
        hasPassword: false,
        passwordSource: 'unset',
        fromName: selectedTenant.mailPolicy?.fromName || selectedTenant.name,
        fromEmail: selectedTenant.mailPolicy?.fromEmail || '',
        replyToEmail: selectedTenant.mailPolicy?.replyToEmail || '',
        rejectUnauthorized: true,
      };
    }
    return snapshot.smtpConfig;
  }, [selectedTenant, snapshot.smtpConfig]);

  const [enabled, setEnabled] = useState(activeCfg.enabled);
  const [useCustomSmtp, setUseCustomSmtp] = useState(
    Boolean(selectedTenant?.mailPolicy?.useCustomSmtp)
  );
  const [host, setHost] = useState(activeCfg.host);
  const [port, setPort] = useState(String(activeCfg.port || 587));
  const [secure, setSecure] = useState(activeCfg.secure);
  const [user, setUser] = useState(activeCfg.user);
  const [pass, setPass] = useState('');
  const [clearPassword, setClearPassword] = useState(false);
  const [fromName, setFromName] = useState(activeCfg.fromName || 'ArzRail');
  const [fromEmail, setFromEmail] = useState(activeCfg.fromEmail || '');
  const [replyToEmail, setReplyToEmail] = useState(activeCfg.replyToEmail || '');
  const [rejectUnauthorized, setRejectUnauthorized] = useState(activeCfg.rejectUnauthorized);

  const [testTo, setTestTo] = useState('');
  const [busy, setBusy] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [testingMail, setTestingMail] = useState(false);
  const [testMailCooldownUntilByScope, setTestMailCooldownUntilByScope] = useState<Record<string, number>>({});
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [copiedCmd, setCopiedCmd] = useState(false);
  const copyTimerRef = useRef<number | null>(null);
  const testMailLockRef = useRef(false);
  const [dnsBusy, setDnsBusy] = useState(false);
  const [dnsResult, setDnsResult] = useState<DomainDiagnosticsResult | null>(null);

  const testCooldownUntil = testMailCooldownUntilByScope[scope] || 0;
  const testCooldownRemainingSec = Math.max(0, Math.ceil((testCooldownUntil - nowMs) / 1000));

  useEffect(() => {
    const active = Object.values(testMailCooldownUntilByScope).some((until) => until > nowMs);
    if (!active) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [testMailCooldownUntilByScope, nowMs]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  useEffect(() => {
    setEnabled(activeCfg.enabled);
    setUseCustomSmtp(Boolean(selectedTenant?.mailPolicy?.useCustomSmtp));
    setHost(activeCfg.host);
    setPort(String(activeCfg.port || 587));
    setSecure(activeCfg.secure);
    setUser(activeCfg.user);
    setFromName(activeCfg.fromName || (selectedTenant ? selectedTenant.name : 'ArzRail'));
    setFromEmail(activeCfg.fromEmail || (selectedTenant ? '' : 'noreply@arzrail.local'));
    setReplyToEmail(activeCfg.replyToEmail || '');
    setRejectUnauthorized(activeCfg.rejectUnauthorized);
    setPass('');
    setClearPassword(false);
    setDnsResult(null);
  }, [activeCfg, selectedTenant]);

  const filteredLogs = useMemo(() => {
    if (!selectedTenant) return snapshot.mailLogs;
    return snapshot.mailLogs.filter((l) => l.tenantId === selectedTenant.id);
  }, [selectedTenant, snapshot.mailLogs]);

  const dockerSetupCmd = `docker exec -ti arzrail-mailserver setup email add ${fromEmail || 'noreply@arzrail.local'} 'CHANGE_ME_PASSWORD'`;

  const handleToggleSecure = (checked: boolean) => {
    setSecure(checked);
    if (checked && (port === '587' || port === '25' || !port)) {
      setPort('465');
    } else if (!checked && port === '465') {
      setPort('587');
    }
  };

  const handleUserChange = (nextUser: string) => {
    setUser(nextUser);
    if (
      nextUser.includes('@') &&
      (!fromEmail || fromEmail === 'noreply@arzrail.local' || fromEmail === user)
    ) {
      setFromEmail(nextUser.trim());
    }
  };

  const applyDockerMailserverPreset = () => {
    setEnabled(true);
    if (selectedTenant) setUseCustomSmtp(true);
    setHost('mailserver');
    setPort('587');
    setSecure(false);
    setRejectUnauthorized(false);
    if (!user) setUser('noreply@arzrail.local');
    if (!fromName) setFromName(selectedTenant ? selectedTenant.name : 'ArzRail');
    if (!fromEmail) setFromEmail('noreply@arzrail.local');
    setStatusMsg('Applied Docker Mailserver compose preset (host: mailserver, STARTTLS port 587). Click Save to apply.');
    setError(null);
  };

  const persistConfig = async () => {
    if (selectedTenant) {
      const res = await api.updateTenantSmtpConfig(selectedTenant.id, {
        enabled,
        useCustomSmtp,
        host,
        port: Number(port) || 587,
        secure,
        user,
        pass: pass.trim() ? pass : undefined,
        clearPassword,
        fromName,
        fromEmail,
        replyToEmail,
        rejectUnauthorized,
      });
      onSnapshot(res.snapshot);
      setPass('');
      setClearPassword(false);
      return res;
    }

    const res = await api.updateSmtpConfig({
      enabled,
      host,
      port: Number(port) || 587,
      secure,
      user,
      pass: pass.trim() ? pass : undefined,
      clearPassword,
      fromName,
      fromEmail,
      replyToEmail,
      rejectUnauthorized,
    });
    onSnapshot(res.snapshot);
    setPass('');
    setClearPassword(false);
    return res;
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setStatusMsg(null);
    try {
      await persistConfig();
      setStatusMsg(
        selectedTenant
          ? `Dedicated SMTP settings saved (encrypted at rest) for ${selectedTenant.name}.`
          : 'Platform SMTP settings saved (encrypted at rest) and applied immediately.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save SMTP settings.');
    } finally {
      setBusy(false);
    }
  };

  const handleVerify = async () => {
    setVerifying(true);
    setError(null);
    setStatusMsg(null);
    try {
      await persistConfig();
      const res = selectedTenant
        ? await api.verifyTenantSmtp(selectedTenant.id)
        : await api.verifySmtp();
      if (res.ok) {
        setStatusMsg(`Settings saved & SMTP handshake succeeded with ${res.host}:${res.port}.`);
      } else {
        setError(res.error || `Could not verify ${res.host}:${res.port}.`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'SMTP verification failed.');
    } finally {
      setVerifying(false);
    }
  };

  const handleRevertTenantSmtp = async () => {
    if (!selectedTenant) return;
    setBusy(true);
    setError(null);
    setStatusMsg(null);
    try {
      const res = await api.deleteTenantSmtpConfig(selectedTenant.id);
      onSnapshot(res.snapshot);
      setStatusMsg(`${selectedTenant.name} reverted to the Platform Default SMTP relay.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to revert tenant SMTP.');
    } finally {
      setBusy(false);
    }
  };

  const handleSendTest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (testMailLockRef.current || testCooldownRemainingSec > 0) return;
    testMailLockRef.current = true;
    setTestingMail(true);
    setError(null);
    setStatusMsg(null);
    const activeScope = scope;
    try {
      const res = selectedTenant
        ? await api.sendTenantTestMail(selectedTenant.id, testTo)
        : await api.sendTestMail(testTo);
      onSnapshot(res.snapshot);
      const now = Date.now();
      setNowMs(now);
      setTestMailCooldownUntilByScope((prev) => ({ ...prev, [activeScope]: now + 10_000 }));
      setStatusMsg(
        `Test email delivered to ${res.record.to}${selectedTenant ? ` (${res.record.smtpScope === 'tenant' ? 'dedicated tenant SMTP' : 'platform SMTP fallback'})` : ''}.`
      );
      setTestTo('');
    } catch (err) {
      if (err instanceof ApiError && err.retryAfterSeconds) {
        const now = Date.now();
        setNowMs(now);
        setTestMailCooldownUntilByScope((prev) => ({
          ...prev,
          [activeScope]: now + err.retryAfterSeconds! * 1000,
        }));
      }
      setError(err instanceof Error ? err.message : 'Failed to send test email.');
    } finally {
      testMailLockRef.current = false;
      setTestingMail(false);
    }
  };

  const handleCopyCmd = () => {
    navigator.clipboard.writeText(dockerSetupCmd);
    setCopiedCmd(true);
    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => setCopiedCmd(false), 1500);
  };

  const handleCheckMailDns = async () => {
    setDnsBusy(true);
    setError(null);
    setDnsResult(null);
    try {
      const res = await api.runDnsDiagnostics({ mailDomain: fromEmail });
      setDnsResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Mail DNS check failed.');
    } finally {
      setDnsBusy(false);
    }
  };

  const tenantNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const t of snapshot.tenants) map.set(t.id, t.name);
    return map;
  }, [snapshot.tenants]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-slate-200">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            SMTP &amp; Multi-Tenant Mailserver
          </h1>
          <p className="mt-1 text-sm text-slate-600 max-w-2xl">
            Configure the shared platform relay or isolate any tenant onto its own encrypted SMTP server, sender identity, and Reply-To address.
          </p>
        </div>
        <button
          type="button"
          onClick={applyDockerMailserverPreset}
          className="inline-flex items-center justify-center gap-2 px-4 py-2 min-h-[44px] text-sm font-medium text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Server className="w-4 h-4 text-blue-600" />
          Docker Mailserver Preset
        </button>
      </div>

      {/* Scope Switcher */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-4">
        <button
          type="button"
          onClick={() => {
            setScope('platform');
            setError(null);
            setStatusMsg(null);
          }}
          className={`min-h-[40px] px-3.5 py-1.5 text-xs font-medium rounded-lg border cursor-pointer transition-colors ${
            scope === 'platform'
              ? 'bg-slate-900 text-white border-slate-900'
              : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
          }`}
        >
          Platform Default SMTP
        </button>
        {snapshot.tenants.map((t) => {
          const isDedicated = Boolean(t.mailPolicy?.useCustomSmtp && t.smtpConfig?.enabled && t.smtpConfig?.host);
          return (
            <button
              type="button"
              key={t.id}
              onClick={() => {
                setScope(t.id);
                setError(null);
                setStatusMsg(null);
              }}
              className={`min-h-[40px] inline-flex items-center gap-2 px-3.5 py-1.5 text-xs font-medium rounded-lg border cursor-pointer transition-colors ${
                scope === t.id
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
              }`}
            >
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{ backgroundColor: t.primaryColor }}
              />
              <span>{t.name}</span>
              <span
                className={`text-[10px] ${
                  scope === t.id
                    ? 'text-slate-300'
                    : isDedicated
                      ? 'text-emerald-700'
                      : 'text-slate-500'
                }`}
              >
                {isDedicated ? 'Dedicated' : 'Fallback'}
              </span>
            </button>
          );
        })}
      </div>

      {error && (
        <div className="p-3.5 rounded-lg border border-rose-200 bg-rose-50 text-sm text-rose-800">
          {error}
        </div>
      )}
      {statusMsg && (
        <div className="p-3.5 rounded-lg border border-emerald-200 bg-emerald-50 text-sm text-emerald-800 flex items-center gap-2">
          <Check className="w-4 h-4 shrink-0" />
          <span>{statusMsg}</span>
        </div>
      )}

      <form onSubmit={handleSave} className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
          <div className="flex items-center gap-2.5">
            <Mail className="w-5 h-5 text-blue-600 shrink-0" />
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                {selectedTenant ? `${selectedTenant.name} Dedicated SMTP Relay` : 'Platform Default Mail Transport'}
              </h2>
              <div className="text-xs text-slate-500">
                Delivery:{' '}
                <span className={activeCfg.enabled ? 'font-medium text-emerald-700' : 'font-medium text-slate-700'}>
                  {activeCfg.enabled ? 'Enabled' : 'Disabled'}
                </span>{' '}
                · Password:{' '}
                <span className="font-mono text-slate-700">
                  {activeCfg.passwordSource === 'env'
                    ? 'Injected from SMTP_PASS env'
                    : activeCfg.passwordSource === 'store'
                      ? 'Encrypted in vault'
                      : 'Not set'}
                </span>
                {selectedTenant && (
                  <>
                    {' '}· Routing:{' '}
                    <span className="font-medium text-slate-700">
                      {useCustomSmtp && enabled && host ? 'Isolated tenant relay' : 'Platform fallback'}
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-4">
            {selectedTenant && (
              <label className="inline-flex items-center gap-2 min-h-[40px] text-sm font-medium text-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={useCustomSmtp}
                  onChange={(e) => setUseCustomSmtp(e.target.checked)}
                  className="w-4 h-4 rounded border-slate-300 text-blue-600"
                />
                Route tenant through dedicated relay
              </label>
            )}
            <label className="inline-flex items-center gap-2 min-h-[40px] text-sm font-medium text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={enabled}
                onChange={(e) => setEnabled(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 text-blue-600"
              />
              Enable SMTP
            </label>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <div className="md:col-span-2">
            <label className="block text-xs font-medium text-slate-700 mb-1.5">SMTP Hostname</label>
            <input
              value={host}
              onChange={(e) => setHost(e.target.value)}
              placeholder="mailserver or smtp.yourdomain.com"
              className={monoInputClass}
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">SMTP Port</label>
            <input
              type="number"
              inputMode="numeric"
              min="1"
              max="65535"
              value={port}
              onChange={(e) => setPort(e.target.value)}
              className={`${monoInputClass} tabular-nums`}
            />
          </div>
          <div className="flex flex-col justify-end gap-2 pb-1">
            <label className="inline-flex items-center gap-2 min-h-[36px] text-xs font-medium text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={secure}
                onChange={(e) => handleToggleSecure(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 text-blue-600"
              />
              Implicit TLS (Port 465)
            </label>
            <label className="inline-flex items-center gap-2 min-h-[36px] text-xs font-medium text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={rejectUnauthorized}
                onChange={(e) => setRejectUnauthorized(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 text-blue-600"
              />
              Strict TLS Cert Validation
            </label>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">SMTP Username</label>
            <input
              value={user}
              onChange={(e) => handleUserChange(e.target.value)}
              placeholder="noreply@yourdomain.com (optional for internal relay)"
              autoComplete="username"
              className={monoInputClass}
            />
          </div>
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="block text-xs font-medium text-slate-700">SMTP Password (AES-256 Encrypted)</label>
              {activeCfg.hasPassword && (
                <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={clearPassword}
                    onChange={(e) => setClearPassword(e.target.checked)}
                    className="w-3.5 h-3.5 rounded border-slate-300 text-rose-600"
                  />
                  Clear saved password
                </label>
              )}
            </div>
            <input
              type="password"
              autoComplete="new-password"
              disabled={clearPassword}
              value={pass}
              onChange={(e) => setPass(e.target.value)}
              placeholder={
                clearPassword
                  ? 'Password will be cleared on save'
                  : activeCfg.hasPassword
                    ? '•••••••• (leave blank to keep existing)'
                    : 'Enter SMTP mailbox password'
              }
              className={`${inputClass} disabled:bg-slate-100`}
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">Sender Display Name</label>
            <input
              value={fromName}
              onChange={(e) => setFromName(e.target.value)}
              placeholder={selectedTenant ? selectedTenant.name : 'ArzRail'}
              className={inputClass}
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">Sender From Email</label>
            <input
              type="email"
              value={fromEmail}
              onChange={(e) => setFromEmail(e.target.value)}
              placeholder="noreply@yourdomain.com"
              className={monoInputClass}
            />
          </div>
          <div className="md:col-span-2">
            <label className="block text-xs font-medium text-slate-700 mb-1.5">Reply-To Email (Optional)</label>
            <input
              type="email"
              value={replyToEmail}
              onChange={(e) => setReplyToEmail(e.target.value)}
              placeholder="support@yourdomain.com"
              className={monoInputClass}
            />
          </div>
        </div>

        <div className="flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-3 pt-2">
          <div>
            {selectedTenant && selectedTenant.smtpConfig && (
              <button
                type="button"
                disabled={busy || verifying}
                onClick={handleRevertTenantSmtp}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-3.5 py-2 min-h-[44px] text-xs font-medium text-rose-700 bg-white border border-rose-200 rounded-lg hover:bg-rose-50 cursor-pointer disabled:opacity-50"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Revert to Platform Default
              </button>
            )}
          </div>
          <div className="flex flex-col-reverse sm:flex-row sm:items-center gap-3">
            <button
              type="button"
              disabled={verifying || busy}
              onClick={handleVerify}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-4 py-2 min-h-[44px] text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-4 h-4 ${verifying ? 'animate-spin' : ''}`} />
              {verifying ? 'Saving & Verifying...' : 'Save & Verify Connection'}
            </button>
            <button
              type="submit"
              disabled={busy || verifying}
              className="w-full sm:w-auto px-5 py-2 min-h-[44px] text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 cursor-pointer disabled:opacity-50"
            >
              {busy ? 'Saving...' : selectedTenant ? 'Save Tenant SMTP' : 'Save Platform SMTP'}
            </button>
          </div>
        </div>
      </form>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-5 space-y-5">
          <form onSubmit={handleSendTest} className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4">
            <h2 className="text-base font-semibold text-slate-900">
              {selectedTenant ? `Send Test (${selectedTenant.name})` : 'Send Live Test Email'}
            </h2>
            <p className="text-xs text-slate-600">
              {selectedTenant
                ? `Dispatch a branded verification test email using ${selectedTenant.name}'s active relay (dedicated or platform fallback).`
                : 'Dispatch a real verification email through your configured platform SMTP / Docker Mailserver to confirm inbox delivery.'}
            </p>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">Recipient Address</label>
              <input
                required
                type="email"
                value={testTo}
                onChange={(e) => setTestTo(e.target.value)}
                placeholder="admin@yourdomain.com"
                className={inputClass}
              />
            </div>
            <button
              type="submit"
              disabled={testingMail || testCooldownRemainingSec > 0}
              className="w-full inline-flex items-center justify-center gap-2 min-h-[44px] py-2 text-sm font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed tabular-nums"
            >
              <Send className="w-4 h-4" />
              {testingMail
                ? 'Sending...'
                : testCooldownRemainingSec > 0
                  ? `Wait ${testCooldownRemainingSec}s before next test`
                  : 'Send Test Email'}
            </button>
          </form>

          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3 text-xs text-slate-600 leading-relaxed">
            <div className="flex items-center gap-2 font-semibold text-slate-900">
              <ShieldAlert className="w-4 h-4 text-blue-600" />
              Docker Mailserver &amp; Enterprise Deliverability
            </div>
            <p>
              After running <code className="font-mono text-[11px]">docker compose up -d</code>, create the relay mailbox inside <code className="font-mono text-[11px]">arzrail-mailserver</code>:
            </p>
            <div className="p-3 rounded-lg bg-slate-950 text-slate-100 font-mono text-[11px] flex items-center justify-between gap-2">
              <span className="break-all">{dockerSetupCmd}</span>
              <button
                type="button"
                onClick={handleCopyCmd}
                className="p-2 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 shrink-0 cursor-pointer"
                aria-label="Copy Docker command"
              >
                {copiedCmd ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              </button>
            </div>
            <p>
              <strong>Production DNS Checklist:</strong> Configure <code className="font-mono text-[11px]">MX</code>, reverse <code className="font-mono text-[11px]">PTR</code>, <code className="font-mono text-[11px]">SPF</code>, <code className="font-mono text-[11px]">DKIM</code> (<code className="font-mono text-[11px]">setup config dkim</code>), and <code className="font-mono text-[11px]">DMARC</code> TXT records per sender domain.
            </p>
            <button
              type="button"
              disabled={dnsBusy || !fromEmail.includes('@')}
              onClick={handleCheckMailDns}
              className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium text-slate-800 bg-slate-50 border border-slate-300 rounded-lg hover:bg-slate-100 disabled:opacity-50 cursor-pointer"
            >
              <Globe className={`w-4 h-4 text-blue-600 ${dnsBusy ? 'animate-pulse' : ''}`} />
              {dnsBusy ? 'Checking DNS Records...' : 'Check Mail DNS Records'}
            </button>

            {dnsResult && (
              <div className="pt-2 border-t border-slate-200 space-y-2">
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="font-semibold text-slate-900">
                    {dnsResult.mailDomain || 'Mail domain'}
                  </span>
                  <span className="font-mono text-slate-600 tabular-nums">
                    {dnsResult.summary.passed} pass · {dnsResult.summary.warned} warn · {dnsResult.summary.failed} fail
                  </span>
                </div>
                <div className="divide-y divide-slate-100">
                  {dnsResult.records.map((rec, idx) => (
                    <div key={`${rec.type}-${rec.host}-${idx}`} className="py-2 space-y-0.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-medium text-slate-900">
                          {rec.type} <span className="text-slate-500 font-normal">{rec.host}</span>
                        </span>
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
                      <div className="text-[11px] text-slate-600 break-all">{rec.found || 'Not found'}</div>
                      {rec.status !== 'pass' && (
                        <div className="text-[11px] font-mono text-slate-500 break-all">
                          Expected: {rec.expected}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 sm:px-6 py-4 border-b border-slate-200 flex items-center justify-between">
            <h2 className="text-base font-semibold text-slate-900">
              {selectedTenant ? `${selectedTenant.name} Mail Log` : 'Mail Delivery Log'}
            </h2>
            <span className="text-xs text-slate-500 tabular-nums">{filteredLogs.length} messages</span>
          </div>

          {filteredLogs.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">
              No emails dispatched yet{selectedTenant ? ` for ${selectedTenant.name}` : ''}. Save your SMTP configuration above and send a test message or trigger wallet OTP login.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {filteredLogs.slice(0, 20).map((log) => (
                <div key={log.id} className="px-5 sm:px-6 py-3.5 flex items-start justify-between gap-4 text-xs">
                  <div className="min-w-0 space-y-0.5">
                    <div className="font-medium text-slate-900 truncate">{log.subject}</div>
                    <div className="text-slate-500 font-mono truncate">
                      To: {log.to} · {log.kind.toUpperCase()}
                      {log.tenantId ? ` · ${tenantNameById.get(log.tenantId) || log.tenantId}` : ''}
                      {log.smtpScope ? ` · ${log.smtpScope === 'tenant' ? 'Tenant SMTP' : 'Platform SMTP'}` : ''}
                      {' '}· {new Date(log.timestamp).toLocaleTimeString()}
                    </div>
                    {log.error && (
                      <div className="text-rose-700">{log.error}</div>
                    )}
                  </div>
                  <span
                    className={`shrink-0 font-medium ${
                      log.status === 'sent' ? 'text-emerald-700' : 'text-rose-700'
                    }`}
                  >
                    {log.status === 'sent' ? 'Delivered' : 'Failed'}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
