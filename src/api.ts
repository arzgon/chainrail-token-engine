import type {
  ChainAdapter,
  DeployedToken,
  LedgerEvent,
  PlatformSnapshot,
  RpcPingResult,
  SmartWalletAccount,
  TenantApp,
  VMType,
} from './types';

let adminBearerToken: string | null = null;

export function setAdminBearerToken(token: string | null): void {
  adminBearerToken = token;
}

export function getAdminBearerToken(): string | null {
  return adminBearerToken;
}

async function request<T>(url: string, options?: RequestInit): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (adminBearerToken) {
    headers.Authorization = `Bearer ${adminBearerToken}`;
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
    deploymentMode?: 'sandbox-vm' | 'live-testnet' | 'live-mainnet';
  }) =>
    request<{ snapshot: PlatformSnapshot }>('/api/v1/tokens/deploy', {
      method: 'POST',
      body: JSON.stringify(payload),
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

  authWallet: (payload: {
    tenantId: string;
    email: string;
    authMethod: 'email' | 'google' | 'passkey';
    chainId?: number;
    ownerEoa?: string;
  }) =>
    request<{ wallet: SmartWalletAccount; snapshot: PlatformSnapshot }>('/api/v1/wallet/auth', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  gaslessSwap: (payload: { walletId: string; tokenId: string; usdcAmount: number }) =>
    request<{
      tokenOut: number;
      feeSponsoredUsd: number;
      sponsorMechanism: string;
      txHash: string;
      snapshot: PlatformSnapshot;
    }>('/api/v1/wallet/gasless-swap', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  gaslessTransfer: (payload: { walletId: string; tokenId: string; toAddress: string; amount: number }) =>
    request<{
      txHash: string;
      feeSponsoredUsd: number;
      sponsorMechanism: string;
      snapshot: PlatformSnapshot;
    }>('/api/v1/wallet/gasless-transfer', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  faucetUsdc: (payload: { walletId: string; amountUsd?: number }) =>
    request<{
      wallet: SmartWalletAccount;
      creditedUsd: number;
      snapshot: PlatformSnapshot;
    }>('/api/v1/wallet/faucet', {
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
      eip712DigestVerified: boolean;
      recoveredSigner: string;
      snapshot: PlatformSnapshot;
    }>('/api/v1/escrows/settle', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
};
