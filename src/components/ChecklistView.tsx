import React, { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Circle,
  Copy,
  Download,
  KeyRound,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Wand2,
  SlidersHorizontal,
} from 'lucide-react';
import { api, setAdminBearerToken } from '../api';
import type { PlatformSnapshot } from '../types';
import { shortHex } from './ChainIcon';

interface ChecklistViewProps {
  snapshot: PlatformSnapshot;
  onSnapshot: (s: PlatformSnapshot) => void;
  onNavigate: (tab: string) => void;
  envPasscodeLocked: boolean;
  onOpenWizard?: () => void;
}

type ChecklistFilter = 'all' | 'remaining' | 'done' | 'auto' | 'manual';

interface ChecklistTask {
  id: string;
  phase: string;
  phaseOrder: number;
  title: string;
  mode: 'auto' | 'manual';
  done: boolean;
  priority: 'Required' | 'Recommended';
  summary: string;
  liveDetail: string;
  steps: string[];
  hint: string;
  snippetLabel?: string;
  snippet?: string;
  actionLabel?: string;
  actionTab?: string;
  runAction?: 'ping-all' | 'refresh-market' | 'backup';
}

const INPUT_CLASS =
  'w-full min-h-[44px] px-3 py-2 text-base sm:text-sm border border-slate-300 rounded-lg bg-white text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600 transition-colors';

export const ChecklistView: React.FC<ChecklistViewProps> = ({
  snapshot,
  onSnapshot,
  onNavigate,
  envPasscodeLocked,
  onOpenWizard,
}) => {
  const [filter, setFilter] = useState<ChecklistFilter>('all');
  const [query, setQuery] = useState('');
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});
  const [savingId, setSavingId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [bannerMsg, setBannerMsg] = useState<string | null>(null);
  const [bannerError, setBannerError] = useState<string | null>(null);

  const [showRotateForm, setShowRotateForm] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [rotating, setRotating] = useState(false);

  const savedChecklist = snapshot.checklistState || {};
  const env = snapshot.enterpriseStatus;
  const rpcChecks = snapshot.rpcChecks || {};
  const activeChains = snapshot.chains.filter((c) => c.status === 'active');

  const isManualChecked = (id: string) => Boolean(savedChecklist[id]?.checked);

  const verifiedRpcChains = activeChains.filter((c) => rpcChecks[c.chainId]?.ok);
  const feeWalletChains = activeChains.filter((c) => snapshot.chainWallets?.[c.chainId]?.hasPrivateKey);
  const contractVerifiedChains = activeChains.filter((c) => {
    const res = rpcChecks[c.chainId]?.contracts;
    return Boolean(res?.factoryDeployed && res?.escrowDeployed && res?.relayerDeployed);
  });

  const lastSentTestMail = snapshot.mailLogs.find((m) => m.kind === 'test' && m.status === 'sent');
  const lastDeliveredWebhook = snapshot.webhookDeliveries.find((w) => w.status === 'delivered');
  const primaryTenant = snapshot.tenants[0];
  const hasCustomWalletDomain = snapshot.tenants.some((t) => /^https?:\/\//i.test(t.walletUrl));
  const hasFundedSponsorTank = snapshot.tenants.some((t) => t.sponsorPolicy.tankBalanceUsd > 0);
  const hasTokenWithLp = snapshot.tokens.some((t) => t.liquidityPool.initialized);
  const activeApiKeyCount = snapshot.apiKeys.filter((k) => !k.revoked).length;
  const hasLivePrices = Object.values(snapshot.nativePrices || {}).some((q) => q.source === 'live-market');
  const hasWallet = snapshot.wallets.length > 0;
  const hasSettledEscrow = snapshot.escrows.some((e) => e.status === 'SETTLED');
  const sampleHost = (() => {
    if (!primaryTenant?.walletUrl) return 'wallet.yourdomain.com';
    try {
      return new URL(primaryTenant.walletUrl).hostname;
    } catch {
      return 'wallet.yourdomain.com';
    }
  })();

  const tasks = useMemo<ChecklistTask[]>(() => {
    return [
      // Phase 01: Access & Edge Security
      {
        id: 'admin-env-passcode',
        phase: '01. Admin Access & Edge Security',
        phaseOrder: 1,
        title: 'Admin Passcode secured (bootstrapped scrypt hash or .env override)',
        mode: 'auto',
        done: env.adminPasscodeViaEnv || env.adminPasscodeBootstrapped,
        priority: 'Required',
        summary: 'Protect /admin with a strong scrypt-hashed passcode saved on the server. Bootstrapping in the browser already completes this requirement; setting ADMIN_PASSCODE in .env is strictly optional.',
        liveDetail: env.adminPasscodeViaEnv
          ? 'ADMIN_PASSCODE is locked via server environment variable (immutable override).'
          : env.adminPasscodeBootstrapped
            ? 'Secured with your bootstrapped scrypt-hashed Admin Passcode persisted on the server. Setting ADMIN_PASSCODE in .env is optional.'
            : 'No Admin Passcode configured yet. Claim access on the /admin setup screen or set ADMIN_PASSCODE in .env.',
        steps: [
          'Done automatically when you claim your Admin Passcode on first launch (stored as a scrypt hash in store.json).',
          'You can rotate it anytime using the Admin Passcode Rotation card below.',
          'Optional: set ADMIN_PASSCODE=<24+ char secret> in .env only if you want an immutable override or env-based recovery path.',
        ],
        hint: 'When ADMIN_PASSCODE is set in env, it overrides the UI-claimed passcode immediately—making it useful as an emergency recovery path.',
        snippetLabel: 'Optional: generate strong ADMIN_PASSCODE for .env',
        snippet: `openssl rand -base64 32`,
      },
      {
        id: 'edge-tls-proxy',
        phase: '01. Admin Access & Edge Security',
        phaseOrder: 1,
        title: 'Terminate HTTPS via reverse proxy and restrict /admin access',
        mode: 'manual',
        done: isManualChecked('edge-tls-proxy'),
        priority: 'Required',
        summary: 'Put ArzRail behind Nginx, Caddy, or Traefik with TLS and restrict /admin to operator IPs or VPN.',
        liveDetail: isManualChecked('edge-tls-proxy')
          ? `Signed off ${new Date(savedChecklist['edge-tls-proxy'].updatedAt).toLocaleDateString()}`
          : 'Manual verification required after configuring DNS and TLS proxy.',
        steps: [
          'Set ARZRAIL_BIND_IP=127.0.0.1 in .env so the container port is not exposed directly to the public internet.',
          'Terminate TLS (Let’s Encrypt / Cloudflare) and forward Host, X-Forwarded-Host, and X-Forwarded-Proto headers.',
          'Add IP allowlisting or VPN / Cloudflare Access gating on the /admin path.',
          'Confirm visiting / shows only the end-user wallet with zero admin links.',
        ],
        hint: 'Modern browsers block WebAuthn Passkeys and camera QR scanning on insecure HTTP origins (except localhost). HTTPS is mandatory for end-user wallet onboarding.',
        snippetLabel: 'Nginx reverse proxy excerpt',
        snippet: `location /admin {
  allow YOUR_OFFICE_OR_VPN_IP;
  deny all;
  proxy_pass http://127.0.0.1:3000;
  proxy_set_header Host $host;
  proxy_set_header X-Forwarded-Host $host;
  proxy_set_header X-Forwarded-Proto $scheme;
}`,
      },

      // Phase 02: Signing Keys & Server Secrets
      {
        id: 'escrow-signer-key',
        phase: '02. Signing Keys & Server Secrets',
        phaseOrder: 2,
        title: 'Approval Stamp (ESCROW_SIGNER_KEY) — holds no money',
        mode: 'auto',
        done: env.escrowSignerConfigured,
        priority: 'Required',
        summary: 'Think of this like your company’s wax seal or digital rubber stamp. When a held payment (escrow) is ready to pay someone out, the server uses this secret stamp to prove the approval really came from you. You can generate it in one click inside Chains & Adapters—no .env editing needed.',
        liveDetail: env.escrowSignerConfigured
          ? `Permanent stamp active (${shortHex(snapshot.escrowSignerAddress, 10, 6)}) — ${
              env.escrowSignerSource === 'env' ? 'locked by server .env' : 'saved in encrypted server vault'
            }.`
          : `Temporary stamp in use (${shortHex(snapshot.escrowSignerAddress, 10, 6)}) — click Generate Permanent Stamp in Chains & Adapters so it never resets on restart.`,
        steps: [
          'Open Chains & Adapters and find the Platform Approval Stamp card at the top.',
          'Click Generate Permanent Stamp—your server creates and encrypts the key automatically.',
          'Optional: if you prefer server files, set ESCROW_SIGNER_KEY=0x... in .env instead (it overrides the UI).',
        ],
        hint: 'Zero crypto knowledge needed: you do NOT need to buy coins, install a wallet app, or pay anything. Once generated, keep it the same after going live.',
        actionLabel: 'Open Chains & Adapters',
        actionTab: 'chains',
        snippetLabel: 'Optional .env generator (if not using Admin UI)',
        snippet: `node -e "console.log('0x' + require('crypto').randomBytes(32).toString('hex'))"`,
      },
      {
        id: 'relayer-private-key',
        phase: '02. Signing Keys & Server Secrets',
        phaseOrder: 2,
        title: 'Per-Chain Fee Wallets — petty cash that pays user fees',
        mode: 'auto',
        done: env.relayerKeyConfigured,
        priority: 'Required',
        summary: 'Blockchains charge a tiny fee (usually pennies) whenever someone sends or swaps coins. Create a separate Fee Wallet per network right in Chains & Adapters—the server saves and encrypts each key on the fly, then shows you a deposit address and QR code to fund it.',
        liveDetail: env.relayerKeyConfigured
          ? `Fee wallet ready on ${feeWalletChains.length} of ${activeChains.length} active chain${activeChains.length === 1 ? '' : 's'}. Deposit a small working balance (e.g. POL, ETH, or TRX) to cover user fees.`
          : 'No Fee Wallet created yet. Open Chains & Adapters and click Create Fee Wallet on each chain you want to support.',
        steps: [
          'Open Chains & Adapters and pick any built-in network (Ethereum, BNB Chain, Polygon, Base, Arbitrum, Optimism, Avalanche, or TRON).',
          'Click Create Fee Wallet—the server generates a brand-new encrypted wallet on the fly.',
          'Click Deposit QR to scan/copy the public address and send a small working balance (like $20–$100 of native gas).',
          'Optional: click Backup Key inside the card (requires your admin passcode) to store a copy in your password manager.',
        ],
        hint: 'Each chain can have its own isolated petty-cash wallet. You can also set daily spending limits per app in Tenants & Relayer so no single app drains your fee balance.',
        actionLabel: 'Manage Fee Wallets',
        actionTab: 'chains',
      },
      {
        id: 'tron-api-key',
        phase: '02. Signing Keys & Server Secrets',
        phaseOrder: 2,
        title: 'TRON API Key — free speed-pass for TRON balances (holds no money)',
        mode: 'auto',
        done: env.tronApiKeyConfigured,
        priority: 'Recommended',
        summary: 'This is just a normal website API key (like a Google Maps key) that lets your server look up balances on the TRON network reliably without getting slowed down or blocked. Paste it directly on the TRON card in Chains & Adapters—no restart needed.',
        liveDetail: env.tronApiKeyConfigured
          ? 'TRON API key is configured (either encrypted in Admin vault or via TRON_PRO_API_KEY in .env).'
          : 'Not set yet. Optional if you only use EVM chains (Ethereum, BNB, Polygon, Base, Arbitrum, Optimism, Avalanche); strongly recommended if your users hold TRON (TRX / TRC-20) assets.',
        steps: [
          'Go to https://www.trongrid.io and create a free developer account.',
          'Open the API Keys section in your dashboard and click Create API Key.',
          'Open Chains & Adapters, click Set API Key on your TRON network card, and paste it in.',
        ],
        hint: 'Even if this key leaks or expires, nobody can steal any money with it—you simply delete it on trongrid.io and paste a new one. You can leave it blank if you do not use TRON.',
        actionLabel: 'Configure on TRON Card',
        actionTab: 'chains',
      },
      {
        id: 'secrets-vault-backup',
        phase: '02. Signing Keys & Server Secrets',
        phaseOrder: 2,
        title: 'Save a private backup of your vault & .env passwords',
        mode: 'manual',
        done: isManualChecked('secrets-vault-backup'),
        priority: 'Recommended',
        summary: 'If your server ever crashes or moves to a new machine, keep an off-server backup of your Admin Passcode, each Fee Wallet key, and the encryption vault key (data/.vault-key or optional SETTINGS_ENCRYPTION_KEY in .env).',
        liveDetail: isManualChecked('secrets-vault-backup')
          ? `Signed off ${new Date(savedChecklist['secrets-vault-backup'].updatedAt).toLocaleDateString()}`
          : env.vaultKeyViaEnv
            ? 'Vault encryption uses SETTINGS_ENCRYPTION_KEY from .env — confirm it is backed up off-server.'
            : 'Vault encryption uses auto-generated data/.vault-key inside your Docker volume — back up that file or set SETTINGS_ENCRYPTION_KEY in .env.',
        steps: [
          'Use Backup Key on each Fee Wallet card (in Chains & Adapters) to copy and store each key in 1Password or Bitwarden.',
          'Back up your Docker data/ directory (which holds store.json and .vault-key), or set a permanent SETTINGS_ENCRYPTION_KEY in .env.',
          'Never email keys, paste them in group chats, or commit .env to GitHub.',
        ],
        hint: 'Think of your vault key like the master key to a safe: keep the Docker data volume backed up off-server so you can restore everything cleanly.',
      },

      // Phase 03: Chains, RPCs & Core Contracts
      {
        id: 'rpc-health-verified',
        phase: '03. Chains, RPCs & Core Contracts',
        phaseOrder: 3,
        title: 'Verify live RPC connectivity across all active chains',
        mode: 'auto',
        done: activeChains.length > 0 && verifiedRpcChains.length === activeChains.length,
        priority: 'Required',
        summary: 'Ping every active EVM and TRON adapter to confirm block height retrieval and low RPC latency.',
        liveDetail:
          activeChains.length === 0
            ? 'No active chain adapters enabled.'
            : `${verifiedRpcChains.length} / ${activeChains.length} active chain RPCs passed last live ping.`,
        steps: [
          'Click Run RPC Ping All below (or configure dedicated Alchemy/QuickNode/Infura/TronGrid Pro URLs).',
          'Avoid public shared RPC endpoints in production to prevent HTTP 429 failures during user logins.',
          'Confirm every active network reports a live block height with acceptable latency.',
        ],
        hint: 'Last RPC check results are now persisted on the server so your whole admin team sees verified chain health immediately after login.',
        actionLabel: 'Manage Chains',
        actionTab: 'chains',
        runAction: 'ping-all',
      },
      {
        id: 'contracts-deployed-bound',
        phase: '03. Chains, RPCs & Core Contracts',
        phaseOrder: 3,
        title: 'Deploy, bind & verify core Solidity contracts on active networks',
        mode: 'auto',
        done: activeChains.length > 0 && contractVerifiedChains.length > 0,
        priority: 'Required',
        summary: 'Compile and deploy MultiTokenFactory, EscrowSettlementRouter, and SponsorRelayerVault (or TronTRC20AndSponsor) and bind addresses.',
        liveDetail:
          contractVerifiedChains.length > 0
            ? `Bytecode verified for Factory, Escrow & Relayer on ${contractVerifiedChains.map((c) => c.shortName).join(', ')}.`
            : 'No active chain has confirmed bytecode across Factory, Escrow Router, and Relayer Vault yet.',
        steps: [
          'EVM: Create & fund a Fee Wallet on any EVM chain card in Chains & Adapters, then click Deploy Platform Contracts—deploys all 3 contracts and auto-binds existing tenant escrow signers.',
          'TRON: Create & fund a TRON Fee Wallet, then click Deploy TRON Factory directly on the TRON card.',
          'Click Ping RPC to confirm live bytecode exists across deployed contracts.',
        ],
        hint: 'Once Factory, Escrow, and Relayer contracts all show bytecode present, ArzRail switches from ledger settlement to full on-chain contract verification.',
        actionLabel: 'Chains & Adapters',
        actionTab: 'chains',
      },
      {
        id: 'relayer-gas-float-funded',
        phase: '03. Chains, RPCs & Core Contracts',
        phaseOrder: 3,
        title: 'Fund Fee Wallet gas float & TRON Energy delegation',
        mode: 'auto',
        done: env.relayerFundedWalletCount > 0 || isManualChecked('relayer-gas-float-funded'),
        priority: 'Required',
        summary: 'Keep a small native gas balance (POL, ETH, BNB, AVAX, or TRX) in each active chain Fee Wallet so sponsored user transactions never stall.',
        liveDetail:
          env.relayerFundedWalletCount > 0
            ? `${env.relayerFundedWalletCount} Fee Wallet${env.relayerFundedWalletCount === 1 ? '' : 's'} detected with live native gas balance.`
            : isManualChecked('relayer-gas-float-funded')
              ? `Signed off ${new Date(savedChecklist['relayer-gas-float-funded'].updatedAt).toLocaleDateString()}`
              : 'No funded Fee Wallet balance detected yet. Click Deposit QR on your chain card in Chains & Adapters, then click Refresh Balance.',
        steps: [
          'Open Chains & Adapters and click Deposit QR on each active chain Fee Wallet card.',
          'Send a small operational gas float (POL/ETH/BNB/AVAX/TRX) directly to that address—no .env key required.',
          'For TRON networks, stake TRX for Energy & Bandwidth or keep extra TRX in the Fee Wallet.',
          'Enable low-balance email alerts in Ops & Automation so you get notified before funds run low.',
        ],
        hint: 'Users pay zero gas because your encrypted Fee Wallet sponsors the network fee automatically. Keep only a working float there, separate from company reserves.',
        actionLabel: 'Open Fee Wallets',
        actionTab: 'chains',
      },

      // Phase 04: SMTP & Mail Deliverability
      {
        id: 'smtp-configured',
        phase: '04. SMTP & Mail Deliverability',
        phaseOrder: 4,
        title: 'Enable SMTP relay and pass a real test email delivery',
        mode: 'auto',
        done: snapshot.smtpConfig.enabled && Boolean(snapshot.smtpConfig.host) && Boolean(lastSentTestMail),
        priority: 'Required',
        summary: 'Required so end-users receive 6-digit Email OTP verification codes and transaction receipts.',
        liveDetail:
          snapshot.smtpConfig.enabled && lastSentTestMail
            ? `Relay active (${snapshot.smtpConfig.host}:${snapshot.smtpConfig.port}) · last test sent to ${lastSentTestMail.to}.`
            : snapshot.smtpConfig.enabled
              ? `Relay enabled (${snapshot.smtpConfig.host}:${snapshot.smtpConfig.port}), but no successful test email recorded yet.`
              : 'SMTP mail delivery is currently disabled.',
        steps: [
          'Open SMTP & Mail and choose Docker Mailserver preset or enter your external SMTP provider (Postmark/SES/Resend/Gmail).',
          'Save credentials, click Verify Connection, then send a real Test Email to an external inbox.',
          'Confirm the test message arrives in the Primary inbox (not Spam).',
        ],
        hint: 'If running the bundled Docker Mailserver container, create the mailbox first using the CLI command below.',
        snippetLabel: 'Create Docker Mailserver mailbox',
        snippet: `docker exec -ti arzrail-mailserver setup email add noreply@yourdomain.com 'STRONG_SMTP_PASSWORD'`,
        actionLabel: 'SMTP & Mail',
        actionTab: 'mail',
      },
      {
        id: 'mail-dns-deliverability',
        phase: '04. SMTP & Mail Deliverability',
        phaseOrder: 4,
        title: 'Publish DNS A, MX, PTR, SPF, DKIM, and DMARC records',
        mode: 'manual',
        done: isManualChecked('mail-dns-deliverability'),
        priority: 'Recommended',
        summary: 'Prevents OTP emails from landing in spam folders when sending from Docker Mailserver.',
        liveDetail: isManualChecked('mail-dns-deliverability')
          ? `Signed off ${new Date(savedChecklist['mail-dns-deliverability'].updatedAt).toLocaleDateString()}`
          : 'Complete DNS verification and enable Strict TLS Cert Validation in SMTP & Mail.',
        steps: [
          'Publish A and MX records for MAIL_HOSTNAME and request reverse DNS (PTR) from your VPS provider.',
          'Run setup config dkim inside arzrail-mailserver and publish the generated TXT record.',
          'Add SPF (v=spf1 mx -all) and DMARC (v=DMARC1; p=quarantine; rua=mailto:postmaster@yourdomain.com).',
          'Enable Strict TLS Cert Validation once valid Let’s Encrypt certificates are installed.',
        ],
        hint: 'Use the live Check Mail DNS Records button inside SMTP & Mail to verify MX, SPF, DKIM, and DMARC instantly. If your VPS blocks outbound port 25, relay through SES/Postmark/Brevo/Resend.',
        actionLabel: 'Check Mail DNS',
        actionTab: 'mail',
        snippetLabel: 'Generate DKIM record',
        snippet: `docker exec -ti arzrail-mailserver setup config dkim`,
      },

      // Phase 05: Tenant & White-Label Wallet Domain
      {
        id: 'tenant-domain-configured',
        phase: '05. White-Label Tenant & Wallet Domain',
        phaseOrder: 5,
        title: 'Provision tenant app and bind custom End-User Wallet URL',
        mode: 'auto',
        done: snapshot.tenants.length > 0 && hasCustomWalletDomain,
        priority: 'Required',
        summary: 'Create your branded application tenant and lock a dedicated hostname (e.g. https://wallet.app.com) to it.',
        liveDetail:
          snapshot.tenants.length === 0
            ? 'No white-label tenant created yet.'
            : hasCustomWalletDomain
              ? `${snapshot.tenants.filter((t) => /^https?:\/\//i.test(t.walletUrl)).length} / ${snapshot.tenants.length} tenant(s) bound to a custom wallet URL.`
              : `${snapshot.tenants.length} tenant(s) exist, but no full https://wallet.app.com URL is saved yet.`,
        steps: [
          'Open Tenants & Relayer and create (or select) your production application tenant.',
          'Set branding color, category, Allowed Widget Origins (exact HTTPS origins), and End-User Wallet URL.',
          'Point your DNS CNAME/A record for that hostname to your reverse proxy.',
        ],
        hint: `When traffic arrives on ${sampleHost}, ArzRail automatically locks the wallet view to that single tenant and hides the tenant switcher.`,
        actionLabel: 'Tenants & Relayer',
        actionTab: 'tenants',
      },
      {
        id: 'sponsor-tank-funded',
        phase: '05. White-Label Tenant & Wallet Domain',
        phaseOrder: 5,
        title: 'Fund tenant Sponsor Tank and verify daily budget caps',
        mode: 'auto',
        done: hasFundedSponsorTank,
        priority: 'Required',
        summary: 'Allocate sponsored gas budget and cap per-transaction fee exposure per tenant.',
        liveDetail: hasFundedSponsorTank
          ? `Total Sponsor Tank reserve: $${snapshot.tenants.reduce((s, t) => s + t.sponsorPolicy.tankBalanceUsd, 0).toFixed(2)}.`
          : 'Tenant Sponsor Tank balance is $0.00 — sponsored onboarding/swaps will be rejected.',
        steps: [
          'Open Tenants & Relayer and pick your tenant.',
          'Review Daily Cap (USD), Max Fee / Tx (USD), and which operations are sponsored (Onboarding, Swaps, Transfers, Escrow).',
          'Top up the Sponsor Tank reserve to match your initial launch traffic.',
        ],
        hint: 'Match your Sponsor Tank accounting in ArzRail to the real native gas balance inside your relayer hot wallet so reported reserves stay honest.',
        actionLabel: 'Configure Tank',
        actionTab: 'tenants',
      },

      // Phase 06: Token, Liquidity Pool & Partner API
      {
        id: 'token-lp-ready',
        phase: '06. Token, Liquidity Pool & Partner API',
        phaseOrder: 6,
        title: 'Deploy or import token and initialize DEX liquidity pool',
        mode: 'auto',
        done: hasTokenWithLp,
        priority: 'Required',
        summary: 'Your tenant wallet needs an assigned ERC-20/TRC-20 token with active USDC reserve pricing for swaps and USD portfolio valuation.',
        liveDetail: hasTokenWithLp
          ? `${snapshot.tokens.filter((t) => t.liquidityPool.initialized).length} / ${snapshot.tokens.length} token(s) have initialized liquidity pools.`
          : snapshot.tokens.length === 0
            ? 'No tokens deployed or imported yet.'
            : `${snapshot.tokens.length} token(s) registered, none have initialized liquidity pool reserves yet.`,
        steps: [
          'Open Token Factory → Fee Wallet (Auto) and deploy a real ERC-20 (EVM) or TRC-20 (TRON) straight from your funded Fee Wallet.',
          'EVM Liquidity: Deposit USDC + gas to your Fee Wallet QR, then click Fund On-Chain (Uniswap V3) inside Token Factory to create & fund the pool automatically.',
          'Assign the token to your tenant in Tenants & Relayer so end-users see it by default.',
        ],
        hint: 'Token USD valuations inside the TrustWallet-style aggregate portfolio read directly from each token’s live liquidity pool reserve ratio.',
        actionLabel: 'Token Factory',
        actionTab: 'factory',
      },
      {
        id: 'partner-api-key',
        phase: '06. Token, Liquidity Pool & Partner API',
        phaseOrder: 6,
        title: 'Issue scoped Partner API key for backend integration',
        mode: 'auto',
        done: activeApiKeyCount > 0,
        priority: 'Required',
        summary: 'Use scoped keys (wallet:auth, token:read, gasless:swap, escrow:settle) instead of sharing admin credentials with app backends.',
        liveDetail:
          activeApiKeyCount > 0
            ? `${activeApiKeyCount} active (non-revoked) partner API key(s) issued.`
            : 'No active partner API keys created yet.',
        steps: [
          'Open Docs & API → Tenant API Keys and create a key labeled for your production backend service.',
          'Save the revealed raw secret immediately in your backend secrets manager.',
          'Revoke unused or staging keys promptly.',
        ],
        hint: 'Raw API key secrets are shown only once at creation time and stored exclusively as SHA-256 hashes on the server.',
        actionLabel: 'Docs & API',
        actionTab: 'api',
      },
      {
        id: 'webhook-verified',
        phase: '06. Token, Liquidity Pool & Partner API',
        phaseOrder: 6,
        title: 'Deliver and verify a signed test webhook (X-ArzRail-Signature)',
        mode: 'auto',
        done: Boolean(lastDeliveredWebhook),
        priority: 'Recommended',
        summary: 'Confirm your backend receives settlement notifications and validates the HMAC-SHA256 timestamp + signature header.',
        liveDetail: lastDeliveredWebhook
          ? `Last delivered webhook HTTP ${lastDeliveredWebhook.httpStatus || 200} to ${lastDeliveredWebhook.webhookUrl}.`
          : 'No HTTP 2xx webhook delivery recorded yet. Configure a URL in Tenants & Relayer and click Send Test Webhook.',
        steps: [
          'Save an HTTPS Settlement Webhook URL in Tenants & Relayer.',
          'Implement HMAC-SHA256 verification using the Node.js snippet in Docs & API → 04. Relayer Caps & Webhooks.',
          'Click Send Test Webhook in Tenants & Relayer and confirm HTTP 200.',
        ],
        hint: 'ArzRail blocks private/loopback webhook destinations by default to prevent SSRF attacks.',
        actionLabel: 'Test Webhook',
        actionTab: 'tenants',
      },

      // Phase 07: Live Market Quotes, Backups & Go-Live Verification
      {
        id: 'market-oracle-live',
        phase: '07. Market Quotes, Backups & Cutover',
        phaseOrder: 7,
        title: 'Confirm live market price oracle sync (CoinGecko / CryptoCompare)',
        mode: 'auto',
        done: hasLivePrices,
        priority: 'Recommended',
        summary: 'Ensures total USD asset aggregation across POL, ETH, TRX, and USDC reflects real live spot prices and 24h changes.',
        liveDetail: hasLivePrices
          ? 'Live market quotes are currently cached and active.'
          : 'Market quotes have not been refreshed since startup yet — click Refresh Quotes below.',
        steps: [
          'Click Refresh Quotes below to test outbound HTTPS access to CoinGecko and CryptoCompare.',
          'Confirm server firewall permits outbound TCP 443.',
        ],
        hint: 'If CoinGecko is rate-limited from your server IP, ArzRail automatically falls back to CryptoCompare with a 45-second cache.',
        runAction: 'refresh-market',
      },
      {
        id: 'volume-backup-tested',
        phase: '07. Market Quotes, Backups & Cutover',
        phaseOrder: 7,
        title: 'Automate persistent volume backups & test a JSON export',
        mode: 'manual',
        done: isManualChecked('volume-backup-tested'),
        priority: 'Required',
        summary: 'Schedule encrypted snapshots of /app/data (arzrail_data volume) before every upgrade.',
        liveDetail: isManualChecked('volume-backup-tested')
          ? `Signed off ${new Date(savedChecklist['volume-backup-tested'].updatedAt).toLocaleDateString()}`
          : 'Test an immediate sanitized backup download above and schedule cron backups for arzrail_data.',
        steps: [
          'Verify docker-compose.yml mounts arzrail_data:/app/data.',
          'Schedule a daily cron backup tarball of the arzrail_data volume to off-host object storage (S3/R2/B2).',
          'Practice restoring a backup onto a staging container at least once before launch.',
        ],
        hint: 'Container updates (docker compose pull arzrail && docker compose up -d arzrail) keep arzrail_data intact with zero data loss.',
        snippetLabel: 'Docker volume backup command',
        snippet: `docker run --rm -v arzrail_data:/data:ro -v "$(pwd)":/backup \\
  alpine tar czf "/backup/arzrail-backup-$(date +%F-%H%M).tar.gz" -C /data .`,
        runAction: 'backup',
      },
      {
        id: 'e2e-smoke-test',
        phase: '07. Market Quotes, Backups & Cutover',
        phaseOrder: 7,
        title: 'Complete end-to-end smoke test (Login, QR Scan, Swap & Escrow)',
        mode: 'auto',
        done: hasWallet && hasSettledEscrow,
        priority: 'Recommended',
        summary: 'Walk through the exact user journey on a real mobile device over HTTPS before announcing launch.',
        liveDetail: `${hasWallet ? 'User wallet created' : 'No user wallet yet'} · ${
          hasSettledEscrow ? 'Escrow settlement verified' : 'No settled escrow yet'
        }.`,
        steps: [
          'Open the custom wallet URL on a mobile phone, request an Email OTP, and sign in.',
          'Confirm multi-chain aggregate USD balance renders, test QR receive/scan, and confirm touch targets feel crisp.',
          'Run one small swap and one lock-and-settle escrow test via Wallet & Swap and Escrow & Settlement.',
        ],
        hint: 'Test both EVM (e.g. Polygon) and TRON flows if your tenant supports both networks so users can activate their second chain in one click.',
        actionLabel: 'Wallet Preview',
        actionTab: 'wallet',
      },
    ];
  }, [
    snapshot,
    savedChecklist,
    env,
    activeChains,
    verifiedRpcChains,
    contractVerifiedChains,
    lastSentTestMail,
    lastDeliveredWebhook,
    hasCustomWalletDomain,
    hasFundedSponsorTank,
    hasTokenWithLp,
    activeApiKeyCount,
    hasLivePrices,
    hasWallet,
    hasSettledEscrow,
    sampleHost,
  ]);

  const totalTasks = tasks.length;
  const doneTasks = tasks.filter((t) => t.done).length;
  const requiredTasks = tasks.filter((t) => t.priority === 'Required');
  const requiredDone = requiredTasks.filter((t) => t.done).length;
  const progressPct = totalTasks > 0 ? Math.round((doneTasks / totalTasks) * 100) : 0;

  const filteredTasks = useMemo(() => {
    const q = query.trim().toLowerCase();
    return tasks.filter((t) => {
      if (filter === 'remaining' && t.done) return false;
      if (filter === 'done' && !t.done) return false;
      if (filter === 'auto' && t.mode !== 'auto') return false;
      if (filter === 'manual' && t.mode !== 'manual') return false;
      if (!q) return true;
      return (
        t.title.toLowerCase().includes(q) ||
        t.summary.toLowerCase().includes(q) ||
        t.phase.toLowerCase().includes(q) ||
        t.hint.toLowerCase().includes(q)
      );
    });
  }, [tasks, filter, query]);

  const groupedPhases = useMemo(() => {
    const map = new Map<string, { order: number; items: ChecklistTask[] }>();
    for (const task of filteredTasks) {
      const existing = map.get(task.phase);
      if (existing) {
        existing.items.push(task);
      } else {
        map.set(task.phase, { order: task.phaseOrder, items: [task] });
      }
    }
    return [...map.entries()].sort((a, b) => a[1].order - b[1].order);
  }, [filteredTasks]);

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleCopy = (id: string, text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1500);
  };

  const handleToggleManual = async (task: ChecklistTask) => {
    if (task.mode !== 'manual') return;
    setSavingId(task.id);
    setBannerError(null);
    setBannerMsg(null);
    try {
      const res = await api.updateChecklistItem(task.id, !task.done);
      onSnapshot(res.snapshot);
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Failed to update checklist item.');
    } finally {
      setSavingId(null);
    }
  };

  const handleSaveNote = async (task: ChecklistTask) => {
    setSavingId(task.id);
    setBannerError(null);
    setBannerMsg(null);
    try {
      const draft = noteDrafts[task.id] ?? savedChecklist[task.id]?.note ?? '';
      const res = await api.updateChecklistItem(task.id, Boolean(savedChecklist[task.id]?.checked), draft);
      onSnapshot(res.snapshot);
      setBannerMsg(`Saved operator note for "${task.title}".`);
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Failed to save note.');
    } finally {
      setSavingId(null);
    }
  };

  const handleResetManual = async () => {
    setBusyAction('reset');
    setBannerError(null);
    setBannerMsg(null);
    try {
      const res = await api.resetChecklistManual();
      onSnapshot(res.snapshot);
      setNoteDrafts({});
      setBannerMsg('Cleared all manual sign-offs and notes. Automated checks remain live.');
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Failed to reset manual checks.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleRunAction = async (kind: NonNullable<ChecklistTask['runAction']>) => {
    setBusyAction(kind);
    setBannerError(null);
    setBannerMsg(null);
    try {
      if (kind === 'ping-all') {
        const res = await api.pingAllActiveRpcs();
        onSnapshot(res.snapshot);
        const total = Object.keys(res.results).length;
        const okCount = Object.values(res.results).filter((r) => r.ok).length;
        setBannerMsg(`Pinged ${total} chain RPC${total === 1 ? '' : 's'} — ${okCount} healthy.`);
      } else if (kind === 'refresh-market') {
        const res = await api.refreshMarketPrices();
        onSnapshot(res.snapshot);
        setBannerMsg(`Market price quotes refreshed (status: ${res.status}).`);
      } else if (kind === 'backup') {
        await api.downloadSanitizedBackup();
        setBannerMsg('Downloaded sanitized operational backup JSON (secrets excluded).');
      }
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Diagnostic action failed.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleRotatePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setBannerError(null);
    setBannerMsg(null);
    if (newPassword.length < 8) {
      setBannerError('New admin passcode must be at least 8 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setBannerError('New passcode confirmation does not match.');
      return;
    }
    setRotating(true);
    try {
      const res = await api.changeAdminPassword(currentPassword, newPassword);
      setAdminBearerToken(res.token);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setShowRotateForm(false);
      setBannerMsg('Admin passcode rotated. Previous sessions have been signed out.');
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Failed to rotate passcode.');
    } finally {
      setRotating(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-5 border-b border-slate-200">
        <div className="max-w-2xl">
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 text-balance">
            Production Go-Live Checklist
          </h1>
          <p className="mt-1.5 text-sm text-slate-600 leading-relaxed">
            Step-by-step operator guide combining live server diagnostics with persistent manual sign-offs, hints, and copyable setup commands to take ArzRail cleanly to production.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {onOpenWizard && (
            <button
              type="button"
              onClick={onOpenWizard}
              className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3.5 py-2 text-xs font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Wand2 className="w-3.5 h-3.5" />
              Open Setup Wizard
            </button>
          )}
          <button
            type="button"
            onClick={() => onNavigate('automation')}
            className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            Ops &amp; Automation
          </button>
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => handleRunAction('ping-all')}
            className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3.5 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Activity className={`w-3.5 h-3.5 ${busyAction === 'ping-all' ? 'animate-spin' : ''}`} />
            {busyAction === 'ping-all' ? 'Pinging RPCs...' : 'Ping All RPCs'}
          </button>
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => handleRunAction('refresh-market')}
            className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${busyAction === 'refresh-market' ? 'animate-spin' : ''}`} />
            Refresh Quotes
          </button>
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => handleRunAction('backup')}
            className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Export Backup
          </button>
        </div>
      </div>

      {bannerError && (
        <div className="p-3.5 rounded-lg border border-rose-200 bg-rose-50 text-sm text-rose-800 flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{bannerError}</span>
        </div>
      )}
      {bannerMsg && (
        <div className="p-3.5 rounded-lg border border-emerald-200 bg-emerald-50 text-sm text-emerald-800 flex items-start gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{bannerMsg}</span>
        </div>
      )}

      {/* Progress Summary */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-2">
          <div>
            <div className="text-sm font-semibold text-slate-900">Launch Readiness Progress</div>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-600 tabular-nums">
              <span>{doneTasks} of {totalTasks} complete</span>
              <span aria-hidden="true">·</span>
              <span>{requiredDone} of {requiredTasks.length} required items ready</span>
              <span aria-hidden="true">·</span>
              <span>Runtime: {env.nodeEnv}</span>
            </div>
          </div>
          <div className="text-2xl font-semibold text-slate-900 font-mono tabular-nums">
            {progressPct}%
          </div>
        </div>

        <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
          <div
            className="h-full bg-blue-600 transition-transform duration-300 origin-left"
            style={{ transform: `scaleX(${Math.max(0, Math.min(1, progressPct / 100))})` }}
          />
        </div>

        <div className="pt-2 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto max-w-full">
            {(
              [
                ['all', 'All'],
                ['remaining', 'Remaining'],
                ['done', 'Completed'],
                ['auto', 'Auto-Checked'],
                ['manual', 'Manual'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setFilter(id)}
                className={`min-h-[36px] px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  filter === id
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Filter checklist..."
                className="w-full sm:w-56 min-h-[40px] pl-9 pr-3 py-1.5 text-base sm:text-xs border border-slate-300 rounded-lg bg-white text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600"
              />
            </div>
            <button
              type="button"
              onClick={handleResetManual}
              disabled={busyAction !== null}
              className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3 py-1.5 text-xs font-medium text-slate-600 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 hover:text-slate-900 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset Manual
            </button>
          </div>
        </div>
      </section>

      {/* Admin Passcode Rotation Utility (when UI-bootstrapped) */}
      {!envPasscodeLocked && (
        <section className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <KeyRound className="w-4 h-4 text-slate-500 mt-0.5 shrink-0" />
              <div>
                <div className="text-sm font-semibold text-slate-900">Admin Passcode Rotation</div>
                <p className="text-xs text-slate-600 mt-0.5">
                  This instance is secured with your bootstrapped scrypt-hashed Admin Passcode. Rotate it anytime here—setting <code className="font-mono">ADMIN_PASSCODE</code> in <code className="font-mono">.env</code> is optional (only needed as an immutable override).
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowRotateForm((v) => !v)}
              className="self-start sm:self-center min-h-[40px] px-3.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {showRotateForm ? 'Close' : 'Change Passcode'}
            </button>
          </div>

          {showRotateForm && (
            <form onSubmit={handleRotatePassword} className="grid grid-cols-1 sm:grid-cols-4 gap-3 pt-2 border-t border-slate-100">
              <input
                type="password"
                required
                autoComplete="current-password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="Current passcode"
                className={INPUT_CLASS}
              />
              <input
                type="password"
                required
                minLength={8}
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="New passcode (8+ chars)"
                className={INPUT_CLASS}
              />
              <input
                type="password"
                required
                minLength={8}
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Confirm new passcode"
                className={INPUT_CLASS}
              />
              <button
                type="submit"
                disabled={rotating}
                className="min-h-[44px] px-4 py-2 text-xs font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap cursor-pointer"
              >
                {rotating ? 'Rotating...' : 'Update Passcode'}
              </button>
            </form>
          )}
        </section>
      )}

      {/* Checklist Phases */}
      {groupedPhases.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-2">
          <div className="text-sm font-medium text-slate-900">No checklist items match this filter</div>
          <p className="text-xs text-slate-500">Try clearing the search box or switching back to All items.</p>
          <button
            type="button"
            onClick={() => {
              setFilter('all');
              setQuery('');
            }}
            className="mt-2 min-h-[40px] px-4 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 rounded-lg hover:bg-blue-100 cursor-pointer"
          >
            Show All Items
          </button>
        </div>
      ) : (
        <div className="space-y-5">
          {groupedPhases.map(([phaseName, group]) => {
            const phaseDone = group.items.filter((i) => i.done).length;
            return (
              <section key={phaseName} className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-4 sm:px-6 py-3.5 border-b border-slate-200 flex items-center justify-between gap-3 bg-slate-50/70">
                  <h2 className="text-sm font-semibold text-slate-900">{phaseName}</h2>
                  <span className="text-xs font-mono tabular-nums text-slate-600 shrink-0">
                    {phaseDone} / {group.items.length} ready
                  </span>
                </div>

                <div className="divide-y divide-slate-100">
                  {group.items.map((task) => {
                    const expanded = Boolean(expandedIds[task.id]);
                    const noteVal = noteDrafts[task.id] ?? savedChecklist[task.id]?.note ?? '';

                    return (
                      <div key={task.id} className="transition-colors">
                        <div className="px-4 sm:px-6 py-4 flex items-start justify-between gap-3 hover:bg-slate-50/60">
                          <div className="flex items-start gap-3 min-w-0 flex-1">
                            {task.mode === 'manual' ? (
                              <button
                                type="button"
                                disabled={savingId === task.id}
                                onClick={() => handleToggleManual(task)}
                                aria-label={task.done ? `Mark "${task.title}" incomplete` : `Mark "${task.title}" complete`}
                                className="min-w-[28px] min-h-[28px] mt-0.5 flex items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 cursor-pointer shrink-0"
                              >
                                {task.done ? (
                                  <CheckCircle2 className="w-5 h-5 text-emerald-600" />
                                ) : (
                                  <Circle className="w-5 h-5 text-slate-300" />
                                )}
                              </button>
                            ) : (
                              <div className="min-w-[28px] min-h-[28px] mt-0.5 flex items-center justify-center shrink-0">
                                {task.done ? (
                                  <CheckCircle2 className="w-5 h-5 text-emerald-600" />
                                ) : (
                                  <AlertTriangle className="w-5 h-5 text-amber-600" />
                                )}
                              </div>
                            )}

                            <div className="min-w-0 flex-1">
                              <button
                                type="button"
                                onClick={() => toggleExpand(task.id)}
                                className="text-left w-full group cursor-pointer"
                              >
                                <div className="text-sm font-medium text-slate-900 group-hover:text-blue-700 transition-colors">
                                  {task.title}
                                </div>
                                <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
                                  <span className={task.done ? 'text-emerald-700 font-medium' : 'text-amber-700 font-medium'}>
                                    {task.done ? 'Ready' : 'Action needed'}
                                  </span>
                                  <span aria-hidden="true">·</span>
                                  <span>{task.mode === 'auto' ? 'Auto-verified' : 'Manual sign-off'}</span>
                                  <span aria-hidden="true">·</span>
                                  <span>{task.priority}</span>
                                </div>
                                <p className="mt-1.5 text-xs text-slate-600 leading-relaxed">
                                  {task.liveDetail}
                                </p>
                              </button>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            {task.runAction && (
                              <button
                                type="button"
                                disabled={busyAction !== null}
                                onClick={() => handleRunAction(task.runAction!)}
                                className="hidden sm:inline-flex items-center gap-1 min-h-[36px] px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                              >
                                {busyAction === task.runAction
                                  ? 'Running...'
                                  : task.runAction === 'ping-all'
                                    ? 'Ping All'
                                    : task.runAction === 'refresh-market'
                                      ? 'Refresh'
                                      : 'Export JSON'}
                              </button>
                            )}
                            {task.actionTab && task.actionLabel && (
                              <button
                                type="button"
                                onClick={() => onNavigate(task.actionTab!)}
                                className="hidden sm:inline-flex items-center gap-1 min-h-[36px] px-3 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 rounded-lg hover:bg-blue-100 whitespace-nowrap cursor-pointer"
                              >
                                {task.actionLabel}
                                <ArrowUpRight className="w-3.5 h-3.5" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => toggleExpand(task.id)}
                              aria-label={expanded ? 'Collapse details' : 'Expand details'}
                              className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
                            >
                              {expanded ? (
                                <ChevronDown className="w-4 h-4" />
                              ) : (
                                <ChevronRight className="w-4 h-4" />
                              )}
                            </button>
                          </div>
                        </div>

                        {expanded && (
                          <div className="px-4 sm:px-6 pb-5 pt-1 pl-12 sm:pl-[64px] space-y-4 bg-slate-50/40">
                            <p className="text-xs text-slate-700 leading-relaxed max-w-3xl">
                              {task.summary}
                            </p>

                            <div className="space-y-1.5">
                              <div className="text-xs font-semibold text-slate-900">Steps to Complete</div>
                              <ol className="list-decimal list-inside space-y-1 text-xs text-slate-600 leading-relaxed">
                                {task.steps.map((step, idx) => (
                                  <li key={idx}>{step}</li>
                                ))}
                              </ol>
                            </div>

                            <div className="text-xs text-slate-700 leading-relaxed bg-white border border-slate-200 rounded-lg p-3.5">
                              <strong className="text-slate-900">Operator Hint:</strong> {task.hint}
                            </div>

                            {task.snippet && (
                              <div className="space-y-1.5 max-w-3xl">
                                <div className="flex items-center justify-between text-xs">
                                  <span className="font-medium text-slate-700">
                                    {task.snippetLabel || 'Command'}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => handleCopy(task.id, task.snippet!)}
                                    className="inline-flex items-center gap-1 min-h-[32px] text-blue-600 hover:text-blue-700 font-medium cursor-pointer"
                                  >
                                    {copiedId === task.id ? (
                                      <Check className="w-3.5 h-3.5" />
                                    ) : (
                                      <Copy className="w-3.5 h-3.5" />
                                    )}
                                    {copiedId === task.id ? 'Copied' : 'Copy'}
                                  </button>
                                </div>
                                <pre className="p-3.5 rounded-lg bg-slate-950 text-slate-100 text-[11px] font-mono overflow-x-auto leading-relaxed">
                                  {task.snippet}
                                </pre>
                              </div>
                            )}

                            {/* Mobile quick buttons */}
                            <div className="flex flex-wrap items-center gap-2 sm:hidden">
                              {task.runAction && (
                                <button
                                  type="button"
                                  disabled={busyAction !== null}
                                  onClick={() => handleRunAction(task.runAction!)}
                                  className="inline-flex items-center gap-1 min-h-[40px] px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg cursor-pointer"
                                >
                                  {task.runAction === 'ping-all'
                                    ? 'Ping All RPCs'
                                    : task.runAction === 'refresh-market'
                                      ? 'Refresh Quotes'
                                      : 'Export Backup'}
                                </button>
                              )}
                              {task.actionTab && task.actionLabel && (
                                <button
                                  type="button"
                                  onClick={() => onNavigate(task.actionTab!)}
                                  className="inline-flex items-center gap-1 min-h-[40px] px-3 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 rounded-lg cursor-pointer"
                                >
                                  {task.actionLabel}
                                  <ArrowUpRight className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>

                            {/* Operator Note (persisted server-side) */}
                            <div className="pt-2 border-t border-slate-200 max-w-2xl space-y-2">
                              <label className="block text-xs font-medium text-slate-700">
                                Operator Note (saved to server for your team)
                              </label>
                              <div className="flex flex-col sm:flex-row gap-2">
                                <input
                                  type="text"
                                  value={noteVal}
                                  onChange={(e) =>
                                    setNoteDrafts((prev) => ({ ...prev, [task.id]: e.target.value }))
                                  }
                                  placeholder="e.g. Polygonscan link, DNS ticket, or backup bucket path..."
                                  className={INPUT_CLASS}
                                />
                                <button
                                  type="button"
                                  disabled={savingId === task.id}
                                  onClick={() => handleSaveNote(task)}
                                  className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                                >
                                  <Save className="w-3.5 h-3.5" />
                                  Save Note
                                </button>
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
};
