import React, { useState } from 'react';
import { Key, Plus, Trash2, Play, Copy, Check } from 'lucide-react';
import { api } from '../api';
import type { PlatformSnapshot } from '../types';

interface ApiDocsViewProps {
  snapshot: PlatformSnapshot;
  onSnapshot: (s: PlatformSnapshot) => void;
}

export const ApiDocsView: React.FC<ApiDocsViewProps> = ({ snapshot, onSnapshot }) => {
  const [selectedTenantId, setSelectedTenantId] = useState(snapshot.tenants[0]?.id || '');
  const [keyLabel, setKeyLabel] = useState('');
  const [revealedSecret, setRevealedSecret] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);

  // Live API Explorer
  const [endpoint, setEndpoint] = useState<'health' | 'balance' | 'tokens' | 'escrows'>('balance');
  const [apiResponse, setApiResponse] = useState<string>('');
  const [testingApi, setTestingApi] = useState(false);

  const tenant = snapshot.tenants.find((t) => t.id === selectedTenantId) || snapshot.tenants[0];
  const sampleWallet = snapshot.wallets.find((w) => w.tenantId === tenant?.id) || snapshot.wallets[0];

  const handleCopy = (id: string, val: string) => {
    navigator.clipboard.writeText(val);
    setCopied(id);
    setTimeout(() => setCopied(null), 1500);
  };

  const handleCreateKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tenant) return;
    setBusy(true);
    try {
      const res = await api.createApiKey(tenant.id, keyLabel || `${tenant.name} API Key`, [
        'wallet:auth',
        'token:read',
        'gasless:swap',
        'escrow:settle',
      ]);
      onSnapshot(res.snapshot);
      setRevealedSecret(res.rawSecret);
      setKeyLabel('');
    } finally {
      setBusy(false);
    }
  };

  const handleRevoke = async (keyId: string) => {
    const res = await api.revokeApiKey(keyId);
    onSnapshot(res.snapshot);
  };

  const runLiveTest = async () => {
    setTestingApi(true);
    try {
      let url = '/api/v1/health';
      if (endpoint === 'balance' && tenant && sampleWallet) {
        url = `/api/v1/wallet/balance?tenantId=${encodeURIComponent(tenant.id)}&address=${encodeURIComponent(
          sampleWallet.smartAccountAddress
        )}`;
      } else if (endpoint === 'tokens') {
        url = '/api/v1/tokens';
      } else if (endpoint === 'escrows') {
        url = '/api/v1/escrows';
      }
      const res = await fetch(url);
      const json = await res.json();
      setApiResponse(JSON.stringify(json, null, 2));
    } catch (err) {
      setApiResponse(JSON.stringify({ error: err instanceof Error ? err.message : 'Request error' }, null, 2));
    } finally {
      setTestingApi(false);
    }
  };

  const sdkExample = `// External Betting App Integration (@chainrail/sdk pattern)
const CHAINRAIL_URL = window.location.origin;

// 1. Authenticate user's non-custodial ERC-4337 Smart Wallet
const { wallet } = await fetch(\`\${CHAINRAIL_URL}/api/v1/wallet/auth\`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer cr_live_...' },
  body: JSON.stringify({
    tenantId: '${tenant?.id || 'ten_apexwager'}',
    email: 'player@domain.com',
    authMethod: 'email'
  })
}).then(r => r.json());

// 2. Query user's token-locked balance
const bal = await fetch(
  \`\${CHAINRAIL_URL}/api/v1/wallet/balance?tenantId=${tenant?.id || 'ten_apexwager'}&address=\${wallet.smartAccountAddress}\`
).then(r => r.json());

// 3. Lock wager into non-custodial Escrow Router
const { escrow } = await fetch(\`\${CHAINRAIL_URL}/api/v1/escrows/lock\`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    tenantId: '${tenant?.id || 'ten_apexwager'}',
    tokenId: '${tenant?.assignedTokenId || 'tok_apx_pol'}',
    depositorAddress: wallet.smartAccountAddress,
    amount: 100,
    referenceId: 'match_9042'
  })
}).then(r => r.json());

// 4. Settle payout to winner with backend EIP-712 signature
const settlement = await fetch(\`\${CHAINRAIL_URL}/api/v1/escrows/settle\`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    escrowId: escrow.id,
    recipientAddress: winnerSmartWalletAddress,
    payoutAmount: 100
  })
}).then(r => r.json());`;

  return (
    <div className="space-y-6">
      <div className="pb-5 border-b border-slate-200">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
          API Keys, REST Endpoints &amp; JavaScript SDK
        </h1>
        <p className="mt-1 text-sm text-slate-600 max-w-2xl">
          Connect your betting app or partner games to ChainRail&apos;s REST API. Keys are SHA-256
          hashed at rest on the server and scoped per tenant.
        </p>
      </div>

      {/* API Keys */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Key className="w-4 h-4 text-slate-500" />
            <h2 className="text-base font-semibold text-slate-900">Tenant API Keys</h2>
          </div>
          <form onSubmit={handleCreateKey} className="flex flex-wrap items-center gap-2">
            <select
              value={selectedTenantId}
              onChange={(e) => setSelectedTenantId(e.target.value)}
              className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
            >
              {snapshot.tenants.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
            <input
              value={keyLabel}
              onChange={(e) => setKeyLabel(e.target.value)}
              placeholder="Key label (e.g. Prod Backend)"
              className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg w-48"
            />
            <button
              type="submit"
              disabled={busy}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> Generate Key
            </button>
          </form>
        </div>

        {revealedSecret && (
          <div className="p-4 rounded-lg bg-amber-50 border border-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="text-xs font-semibold text-amber-900">
                Save this API secret now — it will not be displayed again
              </div>
              <div className="font-mono text-xs text-amber-800 mt-1 break-all">{revealedSecret}</div>
            </div>
            <button
              onClick={() => handleCopy('secret', revealedSecret)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-amber-900 bg-white border border-amber-300 rounded-lg shrink-0 cursor-pointer"
            >
              {copied === 'secret' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              Copy Secret
            </button>
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
                <th className="py-2 pr-4">Label</th>
                <th className="py-2 px-4">Prefix</th>
                <th className="py-2 px-4">Scopes</th>
                <th className="py-2 px-4">Status</th>
                <th className="py-2 pl-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {snapshot.apiKeys.map((k) => (
                <tr key={k.id}>
                  <td className="py-3 pr-4 font-medium text-slate-900">{k.label}</td>
                  <td className="py-3 px-4 font-mono text-slate-600">{k.keyPrefix}...</td>
                  <td className="py-3 px-4 font-mono text-slate-500">{k.scopes.join(' · ')}</td>
                  <td className="py-3 px-4">
                    <span className={k.revoked ? 'text-rose-700 font-medium' : 'text-emerald-700 font-medium'}>
                      {k.revoked ? 'Revoked' : 'Active'}
                    </span>
                  </td>
                  <td className="py-3 pl-4 text-right">
                    {!k.revoked && (
                      <button
                        onClick={() => handleRevoke(k.id)}
                        className="inline-flex items-center gap-1 text-rose-700 hover:text-rose-900 font-medium cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" /> Revoke
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* SDK Code & Live REST Tester */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">JavaScript / TypeScript SDK Flow</h2>
            <button
              onClick={() => handleCopy('sdk', sdkExample)}
              className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:text-blue-700 cursor-pointer"
            >
              {copied === 'sdk' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              Copy Example
            </button>
          </div>
          <pre className="p-5 bg-slate-950 text-slate-100 text-xs font-mono overflow-x-auto leading-relaxed">
            {sdkExample}
          </pre>
        </div>

        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">Live Backend API Tester</h2>
            <button
              onClick={runLiveTest}
              disabled={testingApi}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer"
            >
              <Play className="w-3.5 h-3.5" /> {testingApi ? 'Calling...' : 'Send Request'}
            </button>
          </div>

          <select
            value={endpoint}
            onChange={(e) => setEndpoint(e.target.value as 'health' | 'balance' | 'tokens' | 'escrows')}
            className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg bg-white"
          >
            <option value="balance">GET /api/v1/wallet/balance</option>
            <option value="tokens">GET /api/v1/tokens</option>
            <option value="escrows">GET /api/v1/escrows</option>
            <option value="health">GET /api/v1/health</option>
          </select>

          <pre className="p-4 rounded-lg bg-slate-950 text-emerald-300 text-xs font-mono overflow-x-auto min-h-[260px] max-h-[380px]">
            {apiResponse || '// Click "Send Request" to inspect live JSON response from Express /api/v1/*'}
          </pre>
        </div>
      </div>
    </div>
  );
};
