export type ChainRole = 'Primary Hub' | 'L2 Expansion' | 'Testnet' | 'Custom Plugin';
export type ChainStatus = 'active' | 'standby' | 'paused';

export interface ChainAdapter {
  id: string;
  chainId: number;
  name: string;
  shortName: string;
  role: ChainRole;
  nativeSymbol: string;
  rpcUrl: string;
  explorerUrl: string;
  factoryAddress: string;
  escrowRouterAddress: string;
  usdcAddress: string;
  uniswapV3Factory: string;
  entryPoint4337: string;
  paymasterAddress: string;
  avgGasSponsorUsd: number;
  blockTimeSec: number;
  status: ChainStatus;
  isPrimary: boolean;
}

export interface PaymasterPolicy {
  enabled: boolean;
  dailyBudgetUsd: number;
  spentTodayUsd: number;
  maxUserOpGasUsd: number;
  sponsorOnboarding: boolean;
  sponsorSwaps: boolean;
  sponsorTransfers: boolean;
  sponsorEscrow: boolean;
}

export interface TenantApp {
  id: string;
  name: string;
  slug: string;
  category: string;
  primaryColor: string;
  logoMonogram: string;
  allowedOrigins: string[];
  assignedTokenId: string | null;
  defaultChainId: number;
  paymasterPolicy: PaymasterPolicy;
  webhookUrl: string;
  webhookSecretHint: string;
  escrowSignerAddress: string;
  createdAt: string;
}

export interface ApiKeyRecord {
  id: string;
  tenantId: string;
  label: string;
  keyPrefix: string;
  scopes: string[];
  lastUsedAt: string | null;
  createdAt: string;
  revoked: boolean;
}

export interface LiquidityPoolInfo {
  initialized: boolean;
  dex: 'Uniswap V3' | 'QuickSwap V3';
  poolAddress: string | null;
  feeTierBps: 500 | 3000 | 10000;
  usdcReserve: number;
  tokenReserve: number;
  priceUsdc: number;
}

export interface DeployedToken {
  id: string;
  tenantId: string;
  chainId: number;
  chainName: string;
  name: string;
  symbol: string;
  decimals: number;
  initialSupply: number;
  maxSupply: number;
  circulatingSupply: number;
  contractAddress: string;
  deployerAddress: string;
  txHash: string;
  paused: boolean;
  mintable: boolean;
  liquidityPool: LiquidityPoolInfo;
  deploymentMode: 'sandbox-evm' | 'live-testnet' | 'live-mainnet';
  createdAt: string;
}

export interface SmartWalletAccount {
  id: string;
  tenantId: string;
  chainId: number;
  email: string;
  authMethod: 'email' | 'google' | 'passkey';
  ownerEoa: string;
  smartAccountAddress: string;
  usdcBalance: number;
  tokenBalances: Record<string, number>;
  gasSponsoredUsd: number;
  createdAt: string;
}

export interface EscrowRecord {
  id: string;
  escrowIdBytes32: string;
  tenantId: string;
  chainId: number;
  tokenId: string;
  tokenSymbol: string;
  depositorAddress: string;
  recipientAddress: string | null;
  amount: number;
  payoutAmount: number | null;
  nonce: number;
  deadline: number;
  signature: string | null;
  signerAddress: string;
  status: 'LOCKED' | 'SETTLED' | 'REFUNDED';
  txHash: string;
  createdAt: string;
  settledAt: string | null;
}

export type LedgerEventType =
  | 'TOKEN_DEPLOYED'
  | 'LP_FUNDED'
  | 'WALLET_CREATED'
  | 'GASLESS_SWAP'
  | 'GASLESS_TRANSFER'
  | 'ESCROW_LOCKED'
  | 'ESCROW_SETTLED'
  | 'CHAIN_PLUGGED'
  | 'ADMIN_ACTION';

export interface LedgerEvent {
  id: string;
  timestamp: string;
  type: LedgerEventType;
  chainId: number;
  tenantId: string;
  summary: string;
  txHash: string;
  gasSponsoredUsd: number;
}

export interface PlatformSnapshot {
  chains: ChainAdapter[];
  tenants: TenantApp[];
  apiKeys: ApiKeyRecord[];
  tokens: DeployedToken[];
  wallets: SmartWalletAccount[];
  escrows: EscrowRecord[];
  events: LedgerEvent[];
  escrowSignerAddress: string;
}
