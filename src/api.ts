import type {
  AlertLogRecord,
  AutomationConfig,
  BackupFileInfo,
  ChainAdapter,
  ChainFeeWalletPublic,
  ChecklistItemState,
  DeployContractsResult,
  DeployedToken,
  DomainDiagnosticsResult,
  LedgerEvent,
  MailDeliveryRecord,
  NativePriceQuote,
  OnChainEscrowBindResult,
  OnChainPoolResult,
  OnChainTankFundResult,
  OnChainTokenActionResult,
  OmnichainCluster,
  OmnichainFramework,
  OmnichainPeerWireResult,
  OmnichainSupplyAudit,
  OmnichainSyncResult,
  OmnichainTransferRecord,
  PlatformSnapshot,
  RpcPingResult,
  SmartWalletAccount,
  SmtpPublicConfig,
  TenantApp,
  UserPortfolioSummary,
  VMType,
  WebhookDeliveryRecord,
} from './types';

const ADMIN_TOKEN_STORAGE_KEY = 'arzrail_admin_token_v1';
const WALLET_TOKEN_STORAGE_KEY = 'arzrail_wallet_token_v1';

function readSessionToken(key: string): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.sessionStorage.getItem(key) || null;
  } catch {
    return null;
  }
}

function writeSessionToken(key: string, token: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (token) {
      window.sessionStorage.setItem(key, token);
    } else {
      window.sessionStorage.removeItem(key);
    }
  } catch {
    // Ignore storage privacy restrictions
  }
}

let adminBearerToken: string | null = readSessionToken(ADMIN_TOKEN_STORAGE_KEY);
let walletSessionToken: string | null = readSessionToken(WALLET_TOKEN_STORAGE_KEY);

export function setAdminBearerToken(token: string | null): void {
  adminBearerToken = token;
  writeSessionToken(ADMIN_TOKEN_STORAGE_KEY, token);
}

export function getAdminBearerToken(): string | null {
  if (!adminBearerToken) {
    adminBearerToken = readSessionToken(ADMIN_TOKEN_STORAGE_KEY);
  }
  return adminBearerToken;
}

export function setWalletSessionToken(token: string | null): void {
  walletSessionToken = token;
  writeSessionToken(WALLET_TOKEN_STORAGE_KEY, token);
}

export function getWalletSessionToken(): string | null {
  if (!walletSessionToken) {
    walletSessionToken = readSessionToken(WALLET_TOKEN_STORAGE_KEY);
  }
  return walletSessionToken;
}

export class ApiError extends Error {
  readonly status: number;
  readonly retryAfterSeconds?: number;
  readonly code?: string;

  constructor(
    message: string,
    status: number,
    opts?: { retryAfterSeconds?: number; code?: string }
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.retryAfterSeconds = opts?.retryAfterSeconds;
    this.code = opts?.code;
  }
}

async function request<T>(
  url: string,
  options?: RequestInit & { omitAdminAuth?: boolean; timeoutMs?: number }
): Promise<T> {
  const { omitAdminAuth, timeoutMs = 45_000, ...fetchOpts } = options || {};
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  const activeAdminToken = !omitAdminAuth ? getAdminBearerToken() : null;
  const activeWalletToken = getWalletSessionToken();
  if (activeAdminToken) {
    headers.Authorization = `Bearer ${activeAdminToken}`;
  }
  if (activeWalletToken) {
    headers['X-Wallet-Token'] = activeWalletToken;
  }

  const controller = new AbortController();
  const externalSignal = fetchOpts.signal;
  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort();
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  let res: Response;
  try {
    res = await fetch(url, {
      ...fetchOpts,
      signal: controller.signal,
      headers: {
        ...headers,
        ...(fetchOpts?.headers as Record<string, string> | undefined),
      },
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new ApiError('Request timed out. Check your connection and try again.', 408, {
        code: 'REQUEST_TIMEOUT',
      });
    }
    throw err;
  } finally {
    clearTimeout(timer);
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }

  const rawText = await res.text();
  let data: Record<string, unknown> = {};
  if (rawText) {
    try {
      data = JSON.parse(rawText) as Record<string, unknown>;
    } catch {
      if (!res.ok) {
        throw new ApiError(`Request failed (${res.status})`, res.status);
      }
      throw new ApiError('Received unexpected response format from server.', res.status);
    }
  }

  if (!res.ok) {
    if (res.status === 401) {
      if (activeAdminToken && url.includes('/admin')) {
        setAdminBearerToken(null);
      }
      if (activeWalletToken && url.includes('/wallet') && !url.endsWith('/wallet/auth')) {
        setWalletSessionToken(null);
      }
    }
    const retryHeader = res.headers.get('Retry-After');
    const parsedRetry =
      typeof data?.retryAfterSeconds === 'number'
        ? data.retryAfterSeconds
        : retryHeader && /^\d+$/.test(retryHeader)
          ? Number(retryHeader)
          : undefined;
    throw new ApiError(
      (typeof data?.error === 'string' && data.error) || `Request failed (${res.status})`,
      res.status,
      {
        retryAfterSeconds: parsedRetry,
        code: typeof data?.code === 'string' ? data.code : undefined,
      }
    );
  }
  return data as T;
}

export interface AdminAuthStatus {
  envConfigured: boolean;
  bootstrapped: boolean;
  authenticated: boolean;
}

export interface PublicPortalSnapshot {
  chains: ChainAdapter[];
  tenants: TenantApp[];
  tokens: DeployedToken[];
  wallets: SmartWalletAccount[];
  events: LedgerEvent[];
  mailEnabled: boolean;
  otpResendCooldownSeconds?: number;
  matchedTenantId: string | null;
}

export const api = {
  getAdminAuthStatus: () => request<AdminAuthStatus>('/api/v1/admin/auth-status'),
  bootstrapAdmin: (password: string) =>
    request<AdminAuthStatus & { token: string }>('/api/v1/admin/bootstrap', {
      method: 'POST',
      body: JSON.stringify({ password }),
    }),
  loginAdmin: (password: string) =>
    request<AdminAuthStatus & { token: string }>('/api/v1/admin/login', {
      method: 'POST',
      body: JSON.stringify({ password }),
    }),
  logoutAdmin: () =>
    request<{ ok: boolean }>('/api/v1/admin/logout', {
      method: 'POST',
    }),

  updateSmtpConfig: (payload: {
    enabled: boolean;
    host: string;
    port: number;
    secure: boolean;
    user: string;
    pass?: string;
    clearPassword?: boolean;
    fromName: string;
    fromEmail: string;
    replyToEmail?: string;
    rejectUnauthorized: boolean;
  }) =>
    request<{ smtpConfig: SmtpPublicConfig; snapshot: PlatformSnapshot }>('/api/v1/admin/smtp', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  verifySmtp: () =>
    request<{ ok: boolean; host: string; port: number; error?: string }>('/api/v1/admin/smtp/verify', {
      method: 'POST',
    }),

  sendTestMail: (to: string) =>
    request<{ record: MailDeliveryRecord; snapshot: PlatformSnapshot }>('/api/v1/admin/smtp/test', {
      method: 'POST',
      body: JSON.stringify({ to }),
    }),

  updateTenantSmtpConfig: (
    tenantId: string,
    payload: {
      enabled: boolean;
      useCustomSmtp?: boolean;
      host: string;
      port: number;
      secure: boolean;
      user: string;
      pass?: string;
      clearPassword?: boolean;
      fromName: string;
      fromEmail: string;
      replyToEmail?: string;
      rejectUnauthorized: boolean;
    }
  ) =>
    request<{ smtpConfig: SmtpPublicConfig; snapshot: PlatformSnapshot }>(
      `/api/v1/tenants/${tenantId}/smtp`,
      {
        method: 'PUT',
        body: JSON.stringify(payload),
      }
    ),

  deleteTenantSmtpConfig: (tenantId: string) =>
    request<{ ok: boolean; snapshot: PlatformSnapshot }>(`/api/v1/tenants/${tenantId}/smtp`, {
      method: 'DELETE',
    }),

  verifyTenantSmtp: (tenantId: string) =>
    request<{ ok: boolean; host: string; port: number; error?: string }>(
      `/api/v1/tenants/${tenantId}/smtp/verify`,
      { method: 'POST' }
    ),

  sendTenantTestMail: (tenantId: string, to: string) =>
    request<{ record: MailDeliveryRecord; snapshot: PlatformSnapshot }>(
      `/api/v1/tenants/${tenantId}/smtp/test`,
      {
        method: 'POST',
        body: JSON.stringify({ to }),
      }
    ),

  getPublicPortal: (tenantId?: string) =>
    request<PublicPortalSnapshot>(
      tenantId ? `/api/v1/public/portal?tenant=${encodeURIComponent(tenantId)}` : '/api/v1/public/portal'
    ),
  getState: () => request<PlatformSnapshot>('/api/v1/state'),
  getContracts: () => request<{ contracts: Record<string, string> }>('/api/v1/contracts'),

  updateChecklistItem: (itemId: string, checked: boolean, note?: string) =>
    request<{ checklistState: Record<string, ChecklistItemState>; snapshot: PlatformSnapshot }>(
      '/api/v1/admin/checklist',
      {
        method: 'PATCH',
        body: JSON.stringify({ itemId, checked, ...(note !== undefined ? { note } : {}) }),
      }
    ),

  resetChecklistManual: () =>
    request<{ checklistState: Record<string, ChecklistItemState>; snapshot: PlatformSnapshot }>(
      '/api/v1/admin/checklist/reset',
      { method: 'POST' }
    ),

  changeAdminPassword: (currentPassword: string, newPassword: string) =>
    request<{ ok: boolean; token: string }>('/api/v1/admin/change-password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword }),
    }),

  downloadSanitizedBackup: async (): Promise<void> => {
    const headers: Record<string, string> = {};
    if (adminBearerToken) {
      headers.Authorization = `Bearer ${adminBearerToken}`;
    }
    const res = await fetch('/api/v1/admin/backup', { headers });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data?.error || `Backup export failed (${res.status})`);
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `arzrail-backup-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  },

  plugChain: (payload: {
    chainId: number;
    vmType: VMType;
    name: string;
    shortName: string;
    nativeSymbol: string;
    rpcUrl: string;
    explorerUrl: string;
    usdcAddress: string;
    dexFactoryAddress?: string;
    role?: string;
  }) =>
    request<{ snapshot: PlatformSnapshot }>('/api/v1/chains', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateChainAdapter: (
    chainId: number,
    payload: {
      rpcUrl?: string;
      explorerUrl?: string;
      factoryAddress?: string;
      escrowRouterAddress?: string;
      usdcAddress?: string;
      dexFactoryAddress?: string;
      relayerVaultAddress?: string;
    }
  ) =>
    request<{ snapshot: PlatformSnapshot }>(`/api/v1/chains/${chainId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  updateChainStatus: (chainId: number, status: 'active' | 'standby' | 'paused') =>
    request<{ snapshot: PlatformSnapshot }>(`/api/v1/chains/${chainId}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    }),

  pingAllActiveRpcs: () =>
    request<{ results: Record<number, RpcPingResult>; snapshot: PlatformSnapshot }>('/api/v1/chains/ping-all', {
      method: 'POST',
    }),

  pingChainRpc: (chainId: number) =>
    request<RpcPingResult & { snapshot?: PlatformSnapshot }>(`/api/v1/chains/${chainId}/ping`, {
      method: 'POST',
    }),

  generateChainFeeWallet: (chainId: number) =>
    request<{ wallet: ChainFeeWalletPublic; snapshot: PlatformSnapshot }>(
      `/api/v1/chains/${chainId}/fee-wallet/generate`,
      { method: 'POST' }
    ),

  importChainFeeWallet: (chainId: number, privateKey: string) =>
    request<{ wallet: ChainFeeWalletPublic; snapshot: PlatformSnapshot }>(
      `/api/v1/chains/${chainId}/fee-wallet/import`,
      {
        method: 'POST',
        body: JSON.stringify({ privateKey }),
      }
    ),

  refreshChainFeeWalletBalance: (chainId: number) =>
    request<{ wallet: ChainFeeWalletPublic; snapshot: PlatformSnapshot }>(
      `/api/v1/chains/${chainId}/fee-wallet/balance`,
      { method: 'POST' }
    ),

  updateChainRpcApiKey: (chainId: number, apiKey: string, clear = false) =>
    request<{ wallet: ChainFeeWalletPublic; snapshot: PlatformSnapshot }>(
      `/api/v1/chains/${chainId}/rpc-api-key`,
      {
        method: 'PATCH',
        body: JSON.stringify({ apiKey, clear }),
      }
    ),

  deleteChainFeeWallet: (chainId: number) =>
    request<{ wallet: ChainFeeWalletPublic; snapshot: PlatformSnapshot }>(
      `/api/v1/chains/${chainId}/fee-wallet`,
      { method: 'DELETE' }
    ),

  exportChainFeeWalletPrivateKey: (chainId: number, adminPassword: string) =>
    request<{
      chainId: number;
      chainName: string;
      address: string;
      privateKey: string;
      privateKeyPrefixed: string;
      privateKeyRawHex: string;
      importFormatNote: string;
      vmType: VMType;
      snapshot?: PlatformSnapshot;
    }>(`/api/v1/chains/${chainId}/fee-wallet/export`, {
      method: 'POST',
      body: JSON.stringify({ adminPassword }),
    }),

  exportChainFeeWalletKeystore: (
    chainId: number,
    adminPassword: string,
    keystorePassword: string
  ) =>
    request<{
      filename: string;
      chainId: number;
      chainName: string;
      address: string;
      vmType: VMType;
      keystore: string;
      snapshot?: PlatformSnapshot;
    }>(`/api/v1/chains/${chainId}/fee-wallet/export-keystore`, {
      method: 'POST',
      body: JSON.stringify({ adminPassword, keystorePassword }),
    }),

  exportAllFeeWalletsVault: (adminPassword: string, vaultPassword: string) =>
    request<{
      filename: string;
      walletCount: number;
      vault: Record<string, unknown>;
      snapshot?: PlatformSnapshot;
    }>('/api/v1/chains/fee-wallets/export-vault', {
      method: 'POST',
      body: JSON.stringify({ adminPassword, vaultPassword }),
    }),

  generateEscrowSigner: () =>
    request<{ address: string; source: 'admin-generated' | 'admin-imported'; snapshot: PlatformSnapshot }>(
      '/api/v1/admin/escrow-signer/generate',
      { method: 'POST' }
    ),

  importEscrowSigner: (privateKey: string) =>
    request<{ address: string; source: 'admin-generated' | 'admin-imported'; snapshot: PlatformSnapshot }>(
      '/api/v1/admin/escrow-signer/import',
      {
        method: 'POST',
        body: JSON.stringify({ privateKey }),
      }
    ),

  deployPlatformContracts: (chainId: number) =>
    request<{ result: DeployContractsResult; snapshot: PlatformSnapshot }>(
      `/api/v1/chains/${chainId}/deploy-contracts`,
      { method: 'POST', timeoutMs: 180_000 }
    ),

  deployTokenOnChain: (payload: {
    tenantId: string;
    chainId: number;
    name: string;
    symbol: string;
    decimals: number;
    initialSupply: number;
    maxSupply: number;
    mintable: boolean;
  }) =>
    request<{ token: DeployedToken; snapshot: PlatformSnapshot }>('/api/v1/tokens/deploy-onchain', {
      method: 'POST',
      timeoutMs: 120_000,
      body: JSON.stringify(payload),
    }),

  getAutomationStatus: () =>
    request<{
      automationConfig: AutomationConfig;
      alertLogs: AlertLogRecord[];
      lastAutoCheckAt: string | null;
      lastAutoBackupAt: string | null;
      totalFundedFeeUsd: number;
      backups: BackupFileInfo[];
    }>('/api/v1/admin/automation'),

  updateAutomationConfig: (patch: Partial<AutomationConfig>) =>
    request<{ automationConfig: AutomationConfig; snapshot: PlatformSnapshot }>(
      '/api/v1/admin/automation',
      {
        method: 'PATCH',
        body: JSON.stringify(patch),
      }
    ),

  runAutomationNow: (triggerBackup = false) =>
    request<{
      result: { checkedChains: number; alertsCreated: number; backupCreated: boolean };
      backups: BackupFileInfo[];
      snapshot: PlatformSnapshot;
    }>('/api/v1/admin/automation/run', {
      method: 'POST',
      body: JSON.stringify({ triggerBackup }),
    }),

  syncSponsorTanks: () =>
    request<{
      result: { totalFundedFeeUsd: number; updatedTenants: number };
      snapshot: PlatformSnapshot;
    }>('/api/v1/admin/sponsor-tanks/sync', { method: 'POST' }),

  createLocalBackup: () =>
    request<{ backup: BackupFileInfo; backups: BackupFileInfo[]; snapshot: PlatformSnapshot }>(
      '/api/v1/admin/backups',
      { method: 'POST' }
    ),

  downloadLocalBackup: async (filename: string): Promise<void> => {
    const headers: Record<string, string> = {};
    if (adminBearerToken) headers.Authorization = `Bearer ${adminBearerToken}`;
    const res = await fetch(`/api/v1/admin/backups/${encodeURIComponent(filename)}`, { headers });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data?.error || `Failed to download backup (${res.status})`);
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  },

  deleteLocalBackup: (filename: string) =>
    request<{ backups: BackupFileInfo[] }>(
      `/api/v1/admin/backups/${encodeURIComponent(filename)}`,
      { method: 'DELETE' }
    ),

  restoreFromBackup: (payload: { adminPassword: string; filename?: string; backupData?: unknown }) =>
    request<{
      result: { preRestoreFile: string };
      backups: BackupFileInfo[];
      snapshot: PlatformSnapshot;
    }>('/api/v1/admin/backups/restore', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  runDnsDiagnostics: (payload: { mailDomain?: string | null; walletUrl?: string | null }) =>
    request<DomainDiagnosticsResult>('/api/v1/admin/diagnostics/dns', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  revealWebhookSecret: (tenantId: string, adminPassword: string) =>
    request<{ rawSecret: string; hint: string }>(
      `/api/v1/tenants/${tenantId}/webhook-secret/reveal`,
      {
        method: 'POST',
        body: JSON.stringify({ adminPassword }),
      }
    ),

  rotateWebhookSecret: (tenantId: string, adminPassword: string) =>
    request<{ rawSecret: string; hint: string; rotatedAt: string; snapshot: PlatformSnapshot }>(
      `/api/v1/tenants/${tenantId}/webhook-secret/rotate`,
      {
        method: 'POST',
        body: JSON.stringify({ adminPassword }),
      }
    ),

  createTenant: (payload: {
    name: string;
    category: string;
    primaryColor: string;
    allowedOrigins: string[];
    walletUrl?: string;
    defaultChainId: number;
    webhookUrl?: string;
    dailyBudgetUsd?: number;
  }) =>
    request<{ snapshot: PlatformSnapshot }>('/api/v1/tenants', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateTenant: (tenantId: string, payload: Record<string, unknown>) =>
    request<{ snapshot: PlatformSnapshot }>(`/api/v1/tenants/${tenantId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  fundSponsorTank: (tenantId: string, amountUsd: number) =>
    request<{ snapshot: PlatformSnapshot }>(`/api/v1/tenants/${tenantId}/fund-sponsor`, {
      method: 'POST',
      body: JSON.stringify({ amountUsd }),
    }),

  bindEscrowSignerOnChain: (tenantId: string, chainId?: number) =>
    request<{ result: OnChainEscrowBindResult; snapshot: PlatformSnapshot }>(
      `/api/v1/tenants/${tenantId}/bind-escrow-onchain`,
      {
        method: 'POST',
        body: JSON.stringify({ chainId }),
      }
    ),

  fundRelayerTankOnChain: (tenantId: string, chainId: number, amountNative: number) =>
    request<{ result: OnChainTankFundResult; snapshot: PlatformSnapshot }>(
      `/api/v1/tenants/${tenantId}/fund-tank-onchain`,
      {
        method: 'POST',
        body: JSON.stringify({ chainId, amountNative }),
      }
    ),

  fundPoolOnChain: (
    tokenId: string,
    payload: { usdcReserve: number; tokenReserve: number; feeTierBps: 500 | 3000 | 10000 }
  ) =>
    request<{ token: DeployedToken; result: OnChainPoolResult; snapshot: PlatformSnapshot }>(
      `/api/v1/tokens/${tokenId}/fund-pool-onchain`,
      {
        method: 'POST',
        timeoutMs: 120_000,
        body: JSON.stringify(payload),
      }
    ),

  tokenActionOnChain: (
    tokenId: string,
    action: { type: 'pause' } | { type: 'unpause' } | { type: 'mint'; amount: number } | { type: 'burn'; amount: number }
  ) =>
    request<{ token: DeployedToken; result: OnChainTokenActionResult; snapshot: PlatformSnapshot }>(
      `/api/v1/tokens/${tokenId}/admin-action-onchain`,
      {
        method: 'POST',
        body: JSON.stringify(action),
      }
    ),

  testTenantWebhook: (tenantId: string) =>
    request<{ record: WebhookDeliveryRecord; snapshot: PlatformSnapshot }>(
      `/api/v1/tenants/${tenantId}/test-webhook`,
      { method: 'POST' }
    ),

  createApiKey: (tenantId: string, label: string, scopes: string[]) =>
    request<{ apiKey: { id: string; keyPrefix: string }; rawSecret: string; snapshot: PlatformSnapshot }>(
      `/api/v1/tenants/${tenantId}/api-keys`,
      {
        method: 'POST',
        body: JSON.stringify({ label, scopes }),
      }
    ),

  revokeApiKey: (keyId: string) =>
    request<{ snapshot: PlatformSnapshot }>(`/api/v1/api-keys/${keyId}`, {
      method: 'DELETE',
    }),

  deployToken: (payload: {
    tenantId: string;
    chainId: number;
    name: string;
    symbol: string;
    decimals: number;
    initialSupply: number;
    maxSupply: number;
    mintable: boolean;
    contractAddress?: string;
    txHash?: string;
    deployerAddress?: string;
    deploymentMode?: 'ledger-settlement' | 'live-testnet' | 'live-mainnet';
  }) =>
    request<{ snapshot: PlatformSnapshot }>('/api/v1/tokens/deploy', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  importOnChainToken: (payload: {
    tenantId: string;
    chainId: number;
    contractAddress: string;
    txHash?: string;
  }) =>
    request<{ token: DeployedToken; snapshot: PlatformSnapshot }>('/api/v1/tokens/import', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  syncTokenOnChain: (tokenId: string) =>
    request<{ token: DeployedToken; snapshot: PlatformSnapshot }>(`/api/v1/tokens/${tokenId}/sync-onchain`, {
      method: 'POST',
    }),

  tokenAction: (
    tokenId: string,
    payload:
      | { type: 'pause' }
      | { type: 'unpause' }
      | { type: 'mint'; amount: number }
      | { type: 'burn'; amount: number }
      | { type: 'init-pool'; usdcReserve: number; tokenReserve: number; feeTierBps: 500 | 3000 | 10000 }
  ) =>
    request<{ snapshot: PlatformSnapshot }>(`/api/v1/tokens/${tokenId}/action`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  requestWalletOtp: (payload: { tenantId: string; email: string }) =>
    request<{
      sent: boolean;
      expiresInMinutes: number;
      resendCooldownSeconds?: number;
      expiresAt?: number;
    }>('/api/v1/wallet/request-otp', {
      method: 'POST',
      omitAdminAuth: true,
      body: JSON.stringify(payload),
    }),

  requestWalletChallenge: (payload: {
    tenantId: string;
    email: string;
    purpose: 'browser-wallet' | 'passkey-auth';
    ownerEoa?: string;
    chainId?: number;
  }) =>
    request<{
      challengeId: string;
      challenge: string;
      expiresInSeconds: number;
      rpId?: string;
      message?: string;
      allowCredentials?: Array<{ id: string; type: 'public-key' }>;
    }>('/api/v1/wallet/challenge', {
      method: 'POST',
      omitAdminAuth: true,
      body: JSON.stringify(payload),
    }),

  getWalletPasskeys: (tenantId: string, email: string) =>
    request<{
      passkeys: Array<{
        id: string;
        label: string;
        algorithm: 'ES256' | 'RS256' | 'EdDSA';
        createdAt: string;
        lastUsedAt: string | null;
      }>;
    }>(
      `/api/v1/wallet/passkeys?tenantId=${encodeURIComponent(tenantId)}&email=${encodeURIComponent(email)}`,
      { omitAdminAuth: true }
    ),

  requestPasskeyRegisterOptions: (payload: { tenantId: string; email: string }) =>
    request<{
      challengeId: string;
      challenge: string;
      expiresInSeconds: number;
      rpId: string;
      excludeCredentials?: Array<{ id: string; type: 'public-key' }>;
      user: { id: string; name: string; displayName: string };
    }>('/api/v1/wallet/passkey/register-options', {
      method: 'POST',
      omitAdminAuth: true,
      body: JSON.stringify(payload),
    }),

  registerWalletPasskey: (payload: {
    tenantId: string;
    email: string;
    challengeId: string;
    credentialId: string;
    clientDataJSON: string;
    attestationObject: string;
    label?: string;
  }) =>
    request<{
      passkey: { id: string; label: string; algorithm: 'ES256' | 'RS256' | 'EdDSA'; createdAt: string };
      passkeys: Array<{
        id: string;
        label: string;
        algorithm: 'ES256' | 'RS256' | 'EdDSA';
        createdAt: string;
        lastUsedAt: string | null;
      }>;
    }>('/api/v1/wallet/passkey/register', {
      method: 'POST',
      omitAdminAuth: true,
      body: JSON.stringify(payload),
    }),

  deleteWalletPasskey: (tenantId: string, email: string, passkeyId: string) =>
    request<{
      passkeys: Array<{
        id: string;
        label: string;
        algorithm: 'ES256' | 'RS256' | 'EdDSA';
        createdAt: string;
        lastUsedAt: string | null;
      }>;
    }>(
      `/api/v1/wallet/passkeys/${encodeURIComponent(passkeyId)}?tenantId=${encodeURIComponent(tenantId)}&email=${encodeURIComponent(email)}`,
      { method: 'DELETE', omitAdminAuth: true }
    ),

  refreshMarketPrices: () =>
    request<{
      nativePrices: Record<string, NativePriceQuote>;
      status: 'live' | 'cached' | 'partial';
      snapshot: PlatformSnapshot;
    }>('/api/v1/admin/market/refresh', {
      method: 'POST',
    }),

  authWallet: (payload: {
    tenantId: string;
    email: string;
    authMethod: 'email' | 'passkey' | 'browser-wallet' | 'google';
    otpCode?: string;
    challengeId?: string;
    signature?: string;
    passkeyResponse?: {
      credentialId: string;
      clientDataJSON: string;
      authenticatorData: string;
      signature: string;
    };
    chainId?: number;
    ownerEoa?: string;
  }) =>
    request<{
      wallet: SmartWalletAccount;
      walletToken: string;
      portfolio: UserPortfolioSummary;
      portal: PublicPortalSnapshot;
      snapshot?: PlatformSnapshot;
    }>('/api/v1/wallet/auth', {
      method: 'POST',
      omitAdminAuth: true,
      body: JSON.stringify(payload),
    }),

  resumeWalletSession: (preferredWalletId?: string) =>
    request<{
      authenticated: boolean;
      wallet?: SmartWalletAccount;
      portfolio?: UserPortfolioSummary;
      portal?: PublicPortalSnapshot;
    }>(
      `/api/v1/wallet/session${preferredWalletId ? `?walletId=${encodeURIComponent(preferredWalletId)}` : ''}`,
      { omitAdminAuth: true }
    ),

  logoutWallet: () =>
    request<{ ok: boolean }>('/api/v1/wallet/logout', {
      method: 'POST',
      omitAdminAuth: true,
    }),

  adminProvisionWallet: (payload: {
    tenantId: string;
    email: string;
    authMethod: 'email' | 'passkey' | 'browser-wallet' | 'google';
    chainId?: number;
    ownerEoa?: string;
  }) =>
    request<{
      wallet: SmartWalletAccount;
      portfolio: UserPortfolioSummary;
      snapshot: PlatformSnapshot;
    }>('/api/v1/admin/wallets/provision', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  syncUserPortfolio: (payload: { tenantId: string; email: string; syncOnChain?: boolean }) =>
    request<{
      portfolio: UserPortfolioSummary;
      portal: PublicPortalSnapshot;
      snapshot?: PlatformSnapshot;
    }>('/api/v1/wallet/portfolio', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  activateWalletChain: (payload: {
    tenantId: string;
    email: string;
    chainId: number;
    ownerEoa?: string;
  }) =>
    request<{
      wallet: SmartWalletAccount;
      portfolio: UserPortfolioSummary;
      portal: PublicPortalSnapshot;
    }>('/api/v1/wallet/activate-chain', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateWalletPreferences: (payload: {
    tenantId: string;
    email: string;
    emailReceiptsEnabled?: boolean;
    preferredChainId?: number;
    displayLabel?: string;
  }) =>
    request<{
      preferences: {
        emailReceiptsEnabled?: boolean;
        preferredChainId?: number;
        displayLabel?: string;
      };
      portfolio: UserPortfolioSummary;
    }>('/api/v1/wallet/preferences', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  syncWalletBalances: (walletId: string) =>
    request<{
      wallet: SmartWalletAccount;
      onChainUsdc: number;
      nativeBalance: number;
      syncedAt: string;
      portfolio: UserPortfolioSummary;
      portal: PublicPortalSnapshot;
    }>('/api/v1/wallet/sync-balance', {
      method: 'POST',
      body: JSON.stringify({ walletId }),
    }),

  adminCreditWallet: (payload: {
    walletId: string;
    usdcDelta?: number;
    tokenId?: string;
    tokenDelta?: number;
  }) =>
    request<{ wallet: SmartWalletAccount; snapshot: PlatformSnapshot }>('/api/v1/admin/wallets/credit', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  gaslessSwap: (payload: { walletId: string; tokenId: string; usdcAmount: number }) =>
    request<{
      wallet: SmartWalletAccount;
      tokenOut: number;
      feeSponsoredUsd: number;
      sponsorMechanism: string;
      txHash: string;
      portfolio: UserPortfolioSummary;
      portal: PublicPortalSnapshot;
      snapshot?: PlatformSnapshot;
    }>('/api/v1/wallet/gasless-swap', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  gaslessTransfer: (payload: { walletId: string; tokenId: string; toAddress: string; amount: number }) =>
    request<{
      wallet: SmartWalletAccount;
      txHash: string;
      feeSponsoredUsd: number;
      sponsorMechanism: string;
      portfolio: UserPortfolioSummary;
      portal: PublicPortalSnapshot;
      snapshot?: PlatformSnapshot;
    }>('/api/v1/wallet/gasless-transfer', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  lockEscrow: (payload: {
    tenantId: string;
    tokenId: string;
    depositorAddress: string;
    amount: number;
    referenceId?: string;
  }) =>
    request<{ snapshot: PlatformSnapshot }>('/api/v1/escrows/lock', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  settleEscrow: (payload: { escrowId: string; recipientAddress: string; payoutAmount: number }) =>
    request<{
      escrow: { executionMode?: 'on-chain' | 'ledger-settlement'; txHash: string };
      eip712DigestVerified: boolean;
      recoveredSigner: string;
      snapshot: PlatformSnapshot;
    }>('/api/v1/escrows/settle', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  createOmnichainCluster: (payload: {
    homeTokenId: string;
    framework: OmnichainFramework;
    maxSingleTransfer?: number;
    defaultDailyCap?: number;
    domainId?: number;
    ccipSelector?: string;
    messagingEndpoint?: string;
    deployOnChain?: boolean;
  }) =>
    request<{ cluster: OmnichainCluster; audit: OmnichainSupplyAudit; snapshot: PlatformSnapshot }>(
      '/api/v1/omnichain/clusters',
      {
        method: 'POST',
        timeoutMs: 120_000,
        body: JSON.stringify(payload),
      }
    ),

  expandOmnichainToChain: (
    clusterId: string,
    payload: {
      chainId: number;
      dailyCap?: number;
      domainId?: number;
      ccipSelector?: string;
      messagingEndpoint?: string;
      deployOnChain?: boolean;
    }
  ) =>
    request<{ cluster: OmnichainCluster; audit: OmnichainSupplyAudit; snapshot: PlatformSnapshot }>(
      `/api/v1/omnichain/clusters/${encodeURIComponent(clusterId)}/expand`,
      {
        method: 'POST',
        timeoutMs: 120_000,
        body: JSON.stringify(payload),
      }
    ),

  updateOmnichainDeployment: (
    clusterId: string,
    chainId: number,
    payload: {
      dailyCap?: number;
      domainId?: number;
      ccipSelector?: string;
      messagingEndpoint?: string;
      status?: 'active' | 'paused';
      maxSingleTransfer?: number;
      defaultDailyCap?: number;
      framework?: OmnichainFramework;
    }
  ) =>
    request<{ cluster: OmnichainCluster; audit: OmnichainSupplyAudit; snapshot: PlatformSnapshot }>(
      `/api/v1/omnichain/clusters/${encodeURIComponent(clusterId)}/chains/${chainId}`,
      {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }
    ),

  executeOmnichainTransfer: (
    clusterId: string,
    payload: {
      srcChainId: number;
      dstChainId: number;
      amount: number;
      recipient: string;
    }
  ) =>
    request<{
      transfer: OmnichainTransferRecord;
      cluster: OmnichainCluster;
      audit: OmnichainSupplyAudit;
      snapshot: PlatformSnapshot;
    }>(`/api/v1/omnichain/clusters/${encodeURIComponent(clusterId)}/bridge`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  wireOmnichainPeers: (clusterId: string) =>
    request<{
      cluster: OmnichainCluster;
      results: OmnichainPeerWireResult[];
      audit: OmnichainSupplyAudit;
      snapshot: PlatformSnapshot;
    }>(`/api/v1/omnichain/clusters/${encodeURIComponent(clusterId)}/wire-peers`, {
      method: 'POST',
      timeoutMs: 180_000,
    }),

  syncOmnichainOnChain: (clusterId: string) =>
    request<{
      cluster: OmnichainCluster;
      sync: OmnichainSyncResult;
      audit: OmnichainSupplyAudit;
      snapshot: PlatformSnapshot;
    }>(`/api/v1/omnichain/clusters/${encodeURIComponent(clusterId)}/sync-onchain`, {
      method: 'POST',
    }),

  getOmnichainWiringManifest: (clusterId: string) =>
    request<{
      clusterId: string;
      symbol: string;
      framework: OmnichainFramework;
      homeChainId: number;
      canonicalMaxSupply: number;
      manifest: Record<string, unknown>;
      castCommands: string[];
      layerZeroConfig: string;
      ccipUpdatesJson: Record<string, unknown>;
      audit: OmnichainSupplyAudit;
    }>(`/api/v1/omnichain/clusters/${encodeURIComponent(clusterId)}/wiring-manifest`),
};
