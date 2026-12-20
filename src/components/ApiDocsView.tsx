import React, { useEffect, useRef, useState } from 'react';
import { Key, Plus, Trash2, Play, Copy, Check, BookOpen, ShieldCheck, AlertTriangle } from 'lucide-react';
import { api, getAdminBearerToken } from '../api';
import type { PlatformSnapshot } from '../types';

interface ApiDocsViewProps {
  snapshot: PlatformSnapshot;
  onSnapshot: (s: PlatformSnapshot) => void;
}

const INPUT_CLASS =
  'w-full min-h-[44px] px-3 py-2 text-base sm:text-sm border border-slate-300 rounded-lg bg-white text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600 transition-colors';

export const ApiDocsView: React.FC<ApiDocsViewProps> = ({ snapshot, onSnapshot }) => {
  const [selectedTenantId, setSelectedTenantId] = useState(snapshot.tenants[0]?.id || '');
  const [keyLabel, setKeyLabel] = useState('');
  const [revealedSecret, setRevealedSecret] = useState<string | null>(null);
  const [keyError, setKeyError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  const [guideTab, setGuideTab] = useState<'custody' | 'contracts' | 'domains' | 'webhooks' | 'mail' | 'registry'>('custody');

  const [endpoint, setEndpoint] = useState<'health' | 'balance' | 'tokens' | 'escrows'>('balance');
  const [apiResponse, setApiResponse] = useState<string>('');
  const [testingApi, setTestingApi] = useState(false);

  useEffect(() => {
    if (!selectedTenantId && snapshot.tenants.length > 0) {
      setSelectedTenantId(snapshot.tenants[0].id);
    }
  }, [snapshot.tenants, selectedTenantId]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  const tenant = snapshot.tenants.find((t) => t.id === selectedTenantId) || snapshot.tenants[0];
  const sampleWallet = snapshot.wallets.find((w) => w.tenantId === tenant?.id) || snapshot.wallets[0];
  const env = snapshot.enterpriseStatus;

  const handleCopy = (id: string, val: string) => {
    navigator.clipboard.writeText(val);
    setCopied(id);
    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => setCopied(null), 1500);
  };

  const handleCreateKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tenant || busy) return;
    setBusy(true);
    setKeyError(null);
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
    } catch (err) {
      setKeyError(err instanceof Error ? err.message : 'Unable to create API key.');
    } finally {
      setBusy(false);
    }
  };

  const handleRevoke = async (keyId: string) => {
    if (busy) return;
    setBusy(true);
    setKeyError(null);
    try {
      const res = await api.revokeApiKey(keyId);
      onSnapshot(res.snapshot);
    } catch (err) {
      setKeyError(err instanceof Error ? err.message : 'Unable to revoke API key.');
    } finally {
      setBusy(false);
    }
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
      const token = getAdminBearerToken();
      const res = await fetch(url, token ? { headers: { Authorization: `Bearer ${token}` } } : undefined);
      const json = await res.json();
      setApiResponse(JSON.stringify(json, null, 2));
    } catch (err) {
      setApiResponse(JSON.stringify({ error: err instanceof Error ? err.message : 'Request error' }, null, 2));
    } finally {
      setTestingApi(false);
    }
  };

  const safeCustomHost = (() => {
    if (!tenant?.walletUrl) return 'wallet.app.com';
    try {
      return new URL(tenant.walletUrl).hostname;
    } catch {
      return 'wallet.app.com';
    }
  })();

  const safeWalletOrigin = (() => {
    if (!tenant?.walletUrl) return 'https://wallet.yourapp.com';
    try {
      return new URL(tenant.walletUrl).origin;
    } catch {
      return 'https://wallet.yourapp.com';
    }
  })();

  const nginxProxySnippet = `server {
  listen 443 ssl http2;
  server_name ${safeCustomHost};

  # TLS cert managed by Certbot / Cloudflare / Caddy
  location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Host $host;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header X-Real-IP $remote_addr;
  }
}`;

  const webhookVerifySnippet = `import crypto from 'node:crypto';

// Verify X-ArzRail-Signature header using your Tenant Webhook Signing Secret (whsec_...)
export function verifyArzRailWebhook(rawBody: string, header: string, webhookSecret: string) {
  const parts = Object.fromEntries(header.split(',').map((p) => p.split('=')));
  const timestamp = Number(parts.t);
  if (!timestamp || Math.abs(Date.now() / 1000 - timestamp) > 300) return false; // 5m replay window

  const expected = crypto.createHmac('sha256', webhookSecret).update(\`\${timestamp}.\${rawBody}\`).digest('hex');
  const providedBuf = Buffer.from(parts.v1 || '', 'hex');
  const expectedBuf = Buffer.from(expected, 'hex');
  return providedBuf.length === expectedBuf.length && crypto.timingSafeEqual(providedBuf, expectedBuf);
}`;

  const composeUpdateSnippet = `# 1. Optional pre-upgrade backup of /app/data persistent volume
docker run --rm -v arzrail_data:/data:ro -v "$(pwd)":/backup \\
  alpine tar czf "/backup/arzrail-backup-$(date +%F-%H%M).tar.gz" -C /data .

# 2. Pull the latest container image from GHCR and recreate (preserves arzrail_data)
docker compose pull arzrail
docker compose up -d arzrail

# 3. Verify health & prune old image layers
curl -fsS http://localhost:\${ARZRAIL_PORT:-3000}/api/v1/health
docker image prune -f`;

  const sdkExample = `// External Tenant Integration (EVM Meta-Tx / TRON TRC-20)
// Add your frontend origin to Tenants -> Allowed Widget Origins for CORS & Retry-After access.
const ARZRAIL_URL = '${safeWalletOrigin}';
const TENANT_ID = '${tenant?.id || '<TENANT_ID>'}';

// 1. Discover tenant auth, mail & network policy
const portal = await fetch(\`\${ARZRAIL_URL}/api/v1/public/portal?tenant=\${TENANT_ID}\`).then(r => r.json());

// 2A. End-User OTP Flow (handles 45s cooldown & 429 Retry-After)
const otpRes = await fetch(\`\${ARZRAIL_URL}/api/v1/wallet/request-otp\`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ tenantId: TENANT_ID, email: 'user@domain.com' })
});
if (otpRes.status === 429) {
  const retrySec = Number(otpRes.headers.get('Retry-After')) || (await otpRes.json()).retryAfterSeconds;
  console.warn(\`Wait \${retrySec}s before requesting another code.\`);
}

// 2B. Authenticate (end-user otpCode/passkey/signature, OR backend Partner API key Bearer az_live_...)
const { wallet, walletToken } = await fetch(\`\${ARZRAIL_URL}/api/v1/wallet/auth\`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' }, // Backend only: add 'Authorization': 'Bearer az_live_...'
  body: JSON.stringify({
    tenantId: TENANT_ID,
    email: 'user@domain.com',
    authMethod: 'email',
    otpCode: '123456' // Omit when authenticating server-to-server with wallet:auth API key
  })
}).then(r => r.json());

// 3. Resume sliding 12h session after mobile minimize/reload
const resumed = await fetch(\`\${ARZRAIL_URL}/api/v1/wallet/session\`, {
  headers: { 'X-Wallet-Token': walletToken }
}).then(r => r.json());

// 4. Execute zero-fee swap using X-Wallet-Token (or backend Bearer key with gasless:swap)
const swap = await fetch(\`\${ARZRAIL_URL}/api/v1/wallet/gasless-swap\`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', 'X-Wallet-Token': walletToken },
  body: JSON.stringify({
    walletId: wallet.id,
    tokenId: '${tenant?.assignedTokenId || '<TOKEN_ID>'}',
    usdcAmount: 50
  })
}).then(r => r.json());

// 5. Lock session on sign-out or embed directly:
// Embed URL: \${ARZRAIL_URL}/?tenant=\${TENANT_ID}&embed=1
await fetch(\`\${ARZRAIL_URL}/api/v1/wallet/logout\`, {
  method: 'POST',
  headers: { 'X-Wallet-Token': walletToken }
});`;

  const envRows = [
    {
      name: 'ADMIN_PASSCODE',
      status: env.adminPasscodeViaEnv
        ? 'ok'
        : env.adminPasscodeBootstrapped
          ? 'ok'
          : 'warn',
      statusLabel: env.adminPasscodeViaEnv
        ? 'Locked in .env'
        : env.adminPasscodeBootstrapped
          ? 'Protected (UI Passcode)'
          : 'Not Set',
      purpose:
        'Master password for this /admin dashboard. Your UI-claimed scrypt passcode is already stored securely on the server.',
      rec: 'Optional in .env: set a 24+ char ADMIN_PASSCODE only if you want an immutable override or env-based recovery path.',
    },
    {
      name: 'ESCROW_SIGNER_KEY',
      status: env.escrowSignerConfigured ? 'ok' : 'warn',
      statusLabel:
        env.escrowSignerSource === 'env'
          ? 'Locked in .env'
          : env.escrowSignerConfigured
            ? 'Configured (Admin Vault)'
            : 'Temporary (Generate in UI)',
      purpose:
        'Digital approval stamp (holds NO money). Proves escrow payout approvals genuinely came from your server.',
      rec: 'Automated in Chains & Adapters (click Generate Permanent Stamp). Setting in .env is optional.',
    },
    {
      name: 'RELAYER_PRIVATE_KEY',
      status: env.relayerKeyConfigured ? 'ok' : 'warn',
      statusLabel:
        env.relayerFeeWalletCount > 0
          ? `Automated (${env.relayerFeeWalletCount} Fee Wallet${env.relayerFeeWalletCount === 1 ? '' : 's'})`
          : env.relayerEnvConfigured
            ? 'Configured (.env fallback)'
            : 'Create in Chains & Adapters',
      purpose:
        'Legacy single-wallet .env fallback for paying EVM gas fees. Replaced by isolated per-chain encrypted Fee Wallets managed right in Admin.',
      rec: 'No .env needed. Create a Fee Wallet per chain in Chains & Adapters, fund only a small working float, and cap dailyBudgetUsd per tenant.',
    },
    {
      name: 'TRON_PRO_API_KEY',
      status: env.tronApiKeyConfigured ? 'ok' : 'optional',
      statusLabel: env.tronEnvApiKeyConfigured
        ? 'Configured (.env)'
        : env.tronApiKeyConfigured
          ? 'Configured (Admin Vault)'
          : 'Optional (TRON only)',
      purpose:
        'Free API key (holds NO money) for faster, rate-limit-free TRON balance checks.',
      rec: 'Optional: paste directly on any TRON card in Chains & Adapters (no restart or .env edit needed).',
    },
    {
      name: 'SETTINGS_ENCRYPTION_KEY',
      status: 'ok',
      statusLabel: env.vaultKeyViaEnv ? 'Locked in .env' : 'Auto-Generated (data/.vault-key)',
      purpose:
        'AES-256-GCM master key that encrypts every Fee Wallet key, Approval Stamp, SMTP password, webhook secret, and API key at rest.',
      rec: 'Works automatically via data/.vault-key inside your Docker volume. Back up /app/data or optionally pin in .env.',
    },
  ];

  return (
    <div className="space-y-6">
      <div className="pb-5 border-b border-slate-200">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
          Enterprise Runbook, API Keys &amp; SDK
        </h1>
        <p className="mt-1 text-sm text-slate-600 max-w-2xl">
          Production deployment checklist, security &amp; custody controls, custom domain proxy setup, tenant API keys, and live REST explorer.
        </p>
      </div>

      {/* Live Environment & Key Custody Audit */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-4 sm:px-6 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <BookOpen className="w-4 h-4 text-blue-600 shrink-0" />
            <h2 className="text-base font-semibold text-slate-900">
              Enterprise Operations Runbook &amp; Environment Audit
            </h2>
          </div>
          <span className="text-xs font-mono text-slate-500">
            Runtime: {env.nodeEnv} · Store: {env.storePath}
          </span>
        </div>

        {/* Interactive Guide Tabs */}
        <div className="px-4 sm:px-6 pt-4 border-b border-slate-100 flex items-center gap-1 overflow-x-auto">
          {(
            [
              ['custody', '01. Secrets & Key Custody'],
              ['contracts', '02. Contracts & Chain Binding'],
              ['domains', '03. Custom Wallet Domains'],
              ['webhooks', '04. Relayer Caps & Webhooks'],
              ['mail', '05. Mail & DNS Deliverability'],
              ['registry', '06. Registry & Compose Updates'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setGuideTab(id)}
              className={`min-h-[40px] px-3.5 py-2 text-xs font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                guideTab === id
                  ? 'border-blue-600 text-blue-700'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="p-4 sm:p-6">
          {guideTab === 'custody' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs leading-relaxed">
                <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 space-y-1">
                  <div className="font-semibold text-slate-900">Approval Stamp (No .env Needed)</div>
                  <div className="text-slate-500">Digital seal · Holds no money</div>
                  <p className="text-slate-600">
                    Generated in one click in <strong>Chains &amp; Adapters</strong> and saved in your encrypted server vault. <code className="font-mono">ESCROW_SIGNER_KEY</code> in <code className="font-mono">.env</code> is optional.
                  </p>
                </div>
                <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 space-y-1">
                  <div className="font-semibold text-slate-900">Per-Chain Fee Wallets (Automated)</div>
                  <div className="text-slate-500">Petty-cash gas float · Encrypted per chain</div>
                  <p className="text-slate-600">
                    Created automatically in <strong>Chains &amp; Adapters</strong> with a Deposit QR—no <code className="font-mono">RELAYER_PRIVATE_KEY</code> needed in <code className="font-mono">.env</code>. Just fund gas and set daily caps.
                  </p>
                </div>
                <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 space-y-1">
                  <div className="font-semibold text-slate-900">TRON API Key (Optional Speed-Pass)</div>
                  <div className="text-slate-500">Read-only key · Holds no money</div>
                  <p className="text-slate-600">
                    Free key from <code className="font-mono">trongrid.io</code> pasted directly onto any TRON card—safe to skip if you only use EVM networks.
                  </p>
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500 font-medium">
                      <th className="py-2 pr-4">Variable</th>
                      <th className="py-2 px-4">Live Status</th>
                      <th className="py-2 px-4">Role</th>
                      <th className="py-2 pl-4">Enterprise Requirement</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {envRows.map((row) => (
                      <tr key={row.name}>
                        <td className="py-3 pr-4 font-mono font-semibold text-slate-900 whitespace-nowrap">
                          {row.name}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          {row.status === 'ok' ? (
                            <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                              <ShieldCheck className="w-3.5 h-3.5" /> {row.statusLabel}
                            </span>
                          ) : row.status === 'optional' ? (
                            <span className="inline-flex items-center gap-1 text-slate-600 font-medium">
                              {row.statusLabel}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-amber-700 font-medium">
                              <AlertTriangle className="w-3.5 h-3.5" /> {row.statusLabel}
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-slate-600">{row.purpose}</td>
                        <td className="py-3 pl-4 text-slate-700">{row.rec}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-700 leading-relaxed">
                <strong>Persistence &amp; Backups:</strong> Mount <code className="font-mono">/app/data</code> to a persistent volume in Docker Compose (<code className="font-mono">arzrail_data:/app/data</code>) and take scheduled encrypted snapshots of <code className="font-mono">arzrail-store.json</code> alongside your <code className="font-mono">.env</code> secrets manager.
              </div>
            </div>
          )}

          {guideTab === 'contracts' && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs text-slate-600 leading-relaxed">
              <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 space-y-1.5">
                <div className="font-semibold text-slate-900">1. Deploy Core Contracts</div>
                <p>
                  Compile and deploy <code className="font-mono">MultiTokenFactory.sol</code>,{' '}
                  <code className="font-mono">EscrowSettlementRouter.sol</code>, and{' '}
                  <code className="font-mono">SponsorRelayerVault.sol</code> from <code className="font-mono">/contracts</code>{' '}
                  (or <code className="font-mono">TronTRC20AndSponsor.sol</code> on TRON) using Foundry/Hardhat/TronBox and verify source on Polygonscan/Basescan/Tronscan.
                </p>
              </div>
              <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 space-y-1.5">
                <div className="font-semibold text-slate-900">2. Bind Deployed Addresses</div>
                <p>
                  Open <strong>Chains &amp; Adapters → Configure</strong> on each network, paste your deployed contract addresses plus a dedicated production RPC endpoint (Alchemy/QuickNode/Infura/TronGrid Pro), then click <strong>Ping RPC</strong> to verify live block height and contract bytecode.
                </p>
              </div>
              <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 space-y-1.5">
                <div className="font-semibold text-slate-900">3. On-Chain Sync &amp; Signer</div>
                <p>
                  In <strong>Token Factory</strong>, choose <strong>Live Signer</strong> for real factory deployments or <strong>Import On-Chain</strong> to sync any existing ERC-20 / TRC-20 contract and DEX pool directly from mainnet RPCs.
                </p>
              </div>
            </div>
          )}

          {guideTab === 'domains' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              <div className="lg:col-span-5 space-y-3 text-xs text-slate-600 leading-relaxed">
                <div className="font-semibold text-sm text-slate-900">
                  Serving White-Label Wallets on Custom Domains (e.g. wallet.app.com)
                </div>
                <p>
                  1. Create a DNS <code className="font-mono">CNAME</code> or <code className="font-mono">A</code> record pointing{' '}
                  <code className="font-mono">wallet.app.com</code> to your reverse proxy / load balancer.
                </p>
                <p>
                  2. Ensure your proxy forwards the <code className="font-mono">Host</code> and{' '}
                  <code className="font-mono">X-Forwarded-Host</code> headers to ArzRail. Express runs with{' '}
                  <code className="font-mono">trust proxy = 1</code>.
                </p>
                <p>
                  3. Set <strong>End-User Wallet URL</strong> in <strong>Tenants &amp; Relayer</strong>. ArzRail automatically locks incoming requests for that hostname to that single tenant, hides the tenant switcher, and updates launch QR codes.
                </p>
                <p>
                  4. Restrict <code className="font-mono">/admin</code> at your reverse proxy or firewall by corporate VPN / IP allowlist in addition to <code className="font-mono">ADMIN_PASSCODE</code>.
                </p>
              </div>
              <div className="lg:col-span-7 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-700">Nginx TLS Reverse Proxy Template</span>
                  <button
                    type="button"
                    onClick={() => handleCopy('nginx', nginxProxySnippet)}
                    className="inline-flex items-center gap-1 min-h-[36px] text-blue-600 hover:text-blue-700 font-medium cursor-pointer"
                  >
                    {copied === 'nginx' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    Copy Nginx Config
                  </button>
                </div>
                <pre className="p-4 rounded-lg bg-slate-950 text-slate-100 text-[11px] font-mono overflow-x-auto leading-relaxed">
                  {nginxProxySnippet}
                </pre>
              </div>
            </div>
          )}

          {guideTab === 'webhooks' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              <div className="lg:col-span-5 space-y-3 text-xs text-slate-600 leading-relaxed">
                <div className="font-semibold text-sm text-slate-900">
                  Relayer Budget Protection &amp; Webhook Signatures
                </div>
                <p>
                  <strong>Sponsor Tank Guardrails:</strong> Configure conservative{' '}
                  <code className="font-mono">dailyBudgetUsd</code> and <code className="font-mono">maxTxFeeUsd</code> limits per tenant under <strong>Tenants &amp; Relayer</strong> so gas spikes or spam cannot drain your relayer reserve.
                </p>
                <p>
                  <strong>Webhook Verification:</strong> Every webhook includes an{' '}
                  <code className="font-mono">X-ArzRail-Signature</code> header formatted as{' '}
                  <code className="font-mono">t=&lt;unix&gt;,v1=&lt;hmac_sha256&gt;</code>. Always verify the signature and reject timestamps older than 5 minutes.
                </p>
                <p>
                  <strong>API Key Scopes:</strong> Issue separate keys per backend service (<code className="font-mono">wallet:auth</code>, <code className="font-mono">escrow:settle</code>) and revoke unused keys immediately below.
                </p>
              </div>
              <div className="lg:col-span-7 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-700">Node.js HMAC Webhook Verifier</span>
                  <button
                    type="button"
                    onClick={() => handleCopy('wh-verify', webhookVerifySnippet)}
                    className="inline-flex items-center gap-1 min-h-[36px] text-blue-600 hover:text-blue-700 font-medium cursor-pointer"
                  >
                    {copied === 'wh-verify' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    Copy Verifier
                  </button>
                </div>
                <pre className="p-4 rounded-lg bg-slate-950 text-slate-100 text-[11px] font-mono overflow-x-auto leading-relaxed">
                  {webhookVerifySnippet}
                </pre>
              </div>
            </div>
          )}

          {guideTab === 'mail' && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs text-slate-600 leading-relaxed">
              <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 space-y-1.5">
                <div className="font-semibold text-slate-900">1. DNS &amp; Reverse PTR</div>
                <p>
                  Publish valid <code className="font-mono">A</code>, <code className="font-mono">MX</code>, and reverse DNS (<code className="font-mono">PTR</code>) records for your <code className="font-mono">MAIL_HOSTNAME</code> so Gmail/Outlook accept OTP emails into the primary inbox.
                </p>
              </div>
              <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 space-y-1.5">
                <div className="font-semibold text-slate-900">2. SPF, DKIM &amp; DMARC</div>
                <p>
                  Run <code className="font-mono">docker exec -ti arzrail-mailserver setup config dkim</code> and publish the generated TXT key alongside SPF (<code className="font-mono">v=spf1 mx -all</code>) and DMARC (<code className="font-mono">v=DMARC1; p=quarantine</code>).
                </p>
              </div>
              <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 space-y-1.5">
                <div className="font-semibold text-slate-900">3. Strict TLS &amp; Port Flexibility</div>
                <p>
                  When using an external SMTP provider or a Let&apos;s Encrypt cert on Docker Mailserver, enable <strong>Strict TLS Cert Validation</strong> in <strong>SMTP &amp; Mail</strong> and customize <code className="font-mono">MAIL_*_PORT</code> in <code className="font-mono">.env</code> if ports 25/465/587 are occupied.
                </p>
              </div>
            </div>
          )}

          {guideTab === 'registry' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              <div className="lg:col-span-5 space-y-3 text-xs text-slate-600 leading-relaxed">
                <div className="font-semibold text-sm text-slate-900">
                  GHCR Image Setup &amp; Zero-Data-Loss Upgrades
                </div>
                <p>
                  <strong>Multi-Arch Registry Images:</strong> GitHub Actions publishes <code className="font-mono">linux/amd64</code> and <code className="font-mono">linux/arm64</code> images to <code className="font-mono">ghcr.io/&lt;owner&gt;/&lt;repo&gt;</code> on every <code className="font-mono">main</code> push or <code className="font-mono">v*</code> release tag.
                </p>
                <p>
                  <strong>Persistent Storage:</strong> Tenants, wallets, API keys, and SMTP configuration live inside <code className="font-mono">arzrail_data:/app/data</code>, so pulling a newer image tag and recreating the container never clears platform data.
                </p>
                <p>
                  <strong>App-Only vs Full Stack:</strong> Run <code className="font-mono">docker compose up -d</code> to launch both ArzRail and Docker Mailserver, or <code className="font-mono">docker compose up -d arzrail</code> when relaying through an external SMTP service.
                </p>
              </div>
              <div className="lg:col-span-7 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-700">Backup, Pull &amp; Upgrade Commands</span>
                  <button
                    type="button"
                    onClick={() => handleCopy('compose-update', composeUpdateSnippet)}
                    className="inline-flex items-center gap-1 min-h-[36px] text-blue-600 hover:text-blue-700 font-medium cursor-pointer"
                  >
                    {copied === 'compose-update' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    Copy Commands
                  </button>
                </div>
                <pre className="p-4 rounded-lg bg-slate-950 text-slate-100 text-[11px] font-mono overflow-x-auto leading-relaxed">
                  {composeUpdateSnippet}
                </pre>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* API Keys */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Key className="w-4 h-4 text-slate-500" />
            <h2 className="text-base font-semibold text-slate-900">Tenant API Keys</h2>
          </div>
          <form onSubmit={handleCreateKey} className="flex flex-col sm:flex-row sm:items-center gap-2 w-full lg:w-auto">
            <select
              value={selectedTenantId}
              onChange={(e) => setSelectedTenantId(e.target.value)}
              className={`${INPUT_CLASS} sm:w-44`}
            >
              {snapshot.tenants.length === 0 && <option value="">No tenants yet</option>}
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
              className={`${INPUT_CLASS} sm:w-52`}
            />
            <button
              type="submit"
              disabled={busy || !tenant}
              className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 py-2 text-xs font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> Generate Key
            </button>
          </form>
        </div>

        {keyError && (
          <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-800">
            {keyError}
          </div>
        )}

        {revealedSecret && (
          <div className="p-4 rounded-lg bg-amber-50 border border-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="text-xs font-semibold text-amber-900">
                Save this API secret now — it will not be displayed again
              </div>
              <div className="font-mono text-xs text-amber-800 mt-1 break-all">{revealedSecret}</div>
            </div>
            <button
              type="button"
              onClick={() => handleCopy('secret', revealedSecret)}
              className="inline-flex items-center gap-1.5 min-h-[40px] px-3 py-1.5 text-xs font-medium text-amber-900 bg-white border border-amber-300 rounded-lg shrink-0 cursor-pointer"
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
              {snapshot.apiKeys.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-6 text-center text-slate-500">
                    No API keys issued yet. Create a tenant and generate an API key above.
                  </td>
                </tr>
              ) : (
                snapshot.apiKeys.map((k) => (
                  <tr key={k.id}>
                    <td className="py-3 pr-4 font-medium text-slate-900 whitespace-nowrap">{k.label}</td>
                    <td className="py-3 px-4 font-mono text-slate-600 whitespace-nowrap">{k.keyPrefix}...</td>
                    <td className="py-3 px-4 font-mono text-slate-500">{k.scopes.join(' · ')}</td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <span className={k.revoked ? 'text-rose-700 font-medium' : 'text-emerald-700 font-medium'}>
                        {k.revoked ? 'Revoked' : 'Active'}
                      </span>
                    </td>
                    <td className="py-3 pl-4 text-right whitespace-nowrap">
                      {!k.revoked && (
                        <button
                          type="button"
                          onClick={() => handleRevoke(k.id)}
                          className="inline-flex items-center gap-1 min-h-[36px] text-rose-700 hover:text-rose-900 font-medium cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" /> Revoke
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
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
              type="button"
              onClick={() => handleCopy('sdk', sdkExample)}
              className="inline-flex items-center gap-1 min-h-[36px] text-xs font-medium text-blue-600 hover:text-blue-700 cursor-pointer"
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
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-900">Live Backend API Tester</h2>
            <button
              type="button"
              onClick={runLiveTest}
              disabled={testingApi}
              className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-1.5 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer"
            >
              <Play className="w-3.5 h-3.5" /> {testingApi ? 'Calling...' : 'Send Request'}
            </button>
          </div>

          <select
            value={endpoint}
            onChange={(e) => setEndpoint(e.target.value as 'health' | 'balance' | 'tokens' | 'escrows')}
            className={`${INPUT_CLASS} font-mono`}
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
