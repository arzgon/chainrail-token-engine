import type {
  ChainAdapter,
  DeployedToken,
  LedgerEvent,
  MailDeliveryRecord,
  NativePriceQuote,
  PlatformSnapshot,
  RpcPingResult,
  SmartWalletAccount,
  SmtpPublicConfig,
  TenantApp,
  UserPortfolioSummary,
  VMType,
} from './types';

let adminBearerToken: string | null = null;
let walletSessionToken: string | null = null;

export function setAdminBearerToken(token: string | null): void {
  adminBearerToken = token;
}

export function getAdminBearerToken(): string | null {
  return adminBearerToken;
}

export function setWalletSessionToken(token: string | null): void {
  walletSessionToken = token;
}

async function request<T>(url: string, options?: RequestInit): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (adminBearerToken) {
    headers.Authorization = `Bearer ${adminBearerToken}`;
  }
  if (walletSessionToken) {
    headers['X-Wallet-Token'] = walletSessionToken;
  }
  const res = await fetch(url, {
    ...options,
    headers: {
      ...headers,
      ...(options?.headers as Record<string, string> | undefined),
    },
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data?.error || `Request failed (${res.status})`);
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

  getPublicPortal: () => request<PublicPortalSnapshot>('/api/v1/public/portal'),
  getState: () => request<PlatformSnapshot>('/api/v1/state'),
  getContracts: () => request<{ contracts: Record<string, string> }>('/api/v1/contracts'),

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

  pingChainRpc: (chainId: number) =>
    request<RpcPingResult>(`/api/v1/chains/${chainId}/ping`, {
      method: 'POST',
    }),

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
    request<{ sent: boolean; expiresInMinutes: number }>('/api/v1/wallet/request-otp', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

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
};
