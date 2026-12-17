export type ChainRole = 'Primary Hub' | 'L2 Expansion' | 'TVM Network' | 'Testnet' | 'Custom Plugin';
export type ChainStatus = 'active' | 'standby' | 'paused';
export type VMType = 'EVM' | 'TRON';

export interface ChainAdapter {
  id: string;
  chainId: number;
  vmType: VMType;
  name: string;
  shortName: string;
  role: ChainRole;
  nativeSymbol: string;
  gasModel: 'EIP-1559 Gas' | 'Bandwidth & Energy';
  dexName: 'Uniswap V3' | 'SunSwap V3';
  rpcUrl: string;
  explorerUrl: string;
  factoryAddress: string;
  escrowRouterAddress: string;
  usdcAddress: string;
  dexFactoryAddress: string;
  relayerVaultAddress: string;
  avgSponsorCostUsd: number;
  blockTimeSec: number;
  status: ChainStatus;
  isPrimary: boolean;
}

export interface FeeSponsorPolicy {
  enabled: boolean;
  mode: 'meta-tx-relayer' | 'tron-energy-delegation' | 'hybrid-relayer';
  tankBalanceUsd: number;
  dailyBudgetUsd: number;
  spentTodayUsd: number;
  maxTxFeeUsd: number;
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
  sponsorPolicy: FeeSponsorPolicy;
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
  dex: 'Uniswap V3' | 'SunSwap V3';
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
  vmType: VMType;
  tokenStandard: 'ERC-20' | 'TRC-20';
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
  deploymentMode: 'ledger-settlement' | 'live-testnet' | 'live-mainnet';
  createdAt: string;
}

export interface SmartWalletAccount {
  id: string;
  tenantId: string;
  chainId: number;
  vmType: VMType;
  email: string;
  authMethod: 'email' | 'passkey' | 'browser-wallet' | 'google';
  ownerEoa: string;
  smartAccountAddress: string;
  usdcBalance: number;
  tokenBalances: Record<string, number>;
  feesSponsoredUsd: number;
  energyDelegatedUnits: number;
  createdAt: string;
}

export interface EscrowRecord {
  id: string;
  escrowIdBytes32: string;
  tenantId: string;
  chainId: number;
  vmType: VMType;
  tokenId: string;
  tokenSymbol: string;
  depositorAddress: string;
  recipientAddress: string | null;
  amount: number;
  payoutAmount: number | null;
  feeRecipientAddress?: string | null;
  feeAmount?: number | null;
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
  | 'ESCROW_REFUNDED'
  | 'CHAIN_PLUGGED'
  | 'SPONSOR_FUNDED'
  | 'ADMIN_ACTION';

export interface LedgerEvent {
  id: string;
  timestamp: string;
  type: LedgerEventType;
  chainId: number;
  tenantId: string;
  summary: string;
  txHash: string;
  feeSponsoredUsd: number;
}

export interface WebhookDeliveryRecord {
  id: string;
  tenantId: string;
  eventType: LedgerEventType;
  webhookUrl: string;
  signatureHeader: string;
  payloadPreview: string;
  status: 'delivered' | 'failed' | 'skipped_no_url' | 'blocked_ssrf';
  httpStatus?: number;
  error?: string;
  timestamp: string;
}

export interface RpcPingResult {
  chainId: number;
  ok: boolean;
  blockHeight: number | null;
  latencyMs: number;
  checkedAt: string;
  error?: string;
}

export interface SmtpPublicConfig {
  enabled: boolean;
  host: string;
  port: number;
  secure: boolean;
  user: string;
  hasPassword: boolean;
  passwordSource: 'env' | 'store' | 'unset';
  fromName: string;
  fromEmail: string;
  rejectUnauthorized: boolean;
}

export interface MailDeliveryRecord {
  id: string;
  to: string;
  subject: string;
  kind: 'otp' | 'receipt' | 'test';
  status: 'sent' | 'failed';
  messageId?: string;
  error?: string;
  timestamp: string;
}

export interface PlatformSnapshot {
  chains: ChainAdapter[];
  tenants: TenantApp[];
  apiKeys: ApiKeyRecord[];
  tokens: DeployedToken[];
  wallets: SmartWalletAccount[];
  escrows: EscrowRecord[];
  events: LedgerEvent[];
  webhookDeliveries: WebhookDeliveryRecord[];
  smtpConfig: SmtpPublicConfig;
  mailLogs: MailDeliveryRecord[];
  escrowSignerAddress: string;
}
