export type ChainRole =
  | 'Primary Hub'
  | 'Settlement L1'
  | 'High-Volume L1'
  | 'Fast Finality L1'
  | 'L2 Expansion'
  | 'TVM Network'
  | 'Testnet'
  | 'Custom Plugin';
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
  walletUrl: string;
  assignedTokenId: string | null;
  defaultChainId: number;
  sponsorPolicy: FeeSponsorPolicy;
  webhookUrl: string;
  webhookSecretHint: string;
  hasWebhookSecret?: boolean;
  webhookSecretRotatedAt?: string | null;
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
  lastSyncedAt?: string;
  createdAt: string;
}

export interface ContractVerificationResult {
  factoryDeployed: boolean | null;
  escrowDeployed: boolean | null;
  relayerDeployed: boolean | null;
  usdcDeployed: boolean | null;
}

export interface RpcPingResult {
  chainId: number;
  ok: boolean;
  blockHeight: number | null;
  latencyMs: number;
  checkedAt: string;
  contracts?: ContractVerificationResult;
  error?: string;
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
  nativeBalance?: number;
  tokenBalances: Record<string, number>;
  feesSponsoredUsd: number;
  energyDelegatedUnits: number;
  lastSyncedAt?: string;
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
  nonce: number;
  deadline: number;
  signature: string | null;
  signerAddress: string;
  status: 'LOCKED' | 'SETTLED' | 'REFUNDED';
  executionMode?: 'on-chain' | 'ledger-settlement';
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
  executionMode?: 'on-chain' | 'ledger-settlement';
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

export interface EnterpriseEnvironmentStatus {
  adminPasscodeViaEnv: boolean;
  adminPasscodeBootstrapped: boolean;
  escrowSignerConfigured: boolean;
  escrowSignerSource: 'env' | 'admin-generated' | 'admin-imported' | 'temporary';
  relayerKeyConfigured: boolean;
  relayerEnvConfigured: boolean;
  relayerFeeWalletCount: number;
  relayerFundedWalletCount: number;
  tronApiKeyConfigured: boolean;
  tronEnvApiKeyConfigured: boolean;
  vaultKeyViaEnv: boolean;
  nodeEnv: string;
  storePath: string;
}

export interface ChainFeeWalletPublic {
  chainId: number;
  vmType: VMType;
  address: string | null;
  source: 'admin-generated' | 'admin-imported' | 'env' | 'none';
  hasPrivateKey: boolean;
  hasRpcApiKey: boolean;
  rpcApiKeySource: 'admin' | 'env' | 'none';
  nativeBalance: number | null;
  usdcBalance?: number | null;
  lastBalanceCheckAt: string | null;
  balanceError?: string;
  createdAt: string | null;
}

export interface NativePriceQuote {
  symbol: string;
  usd: number;
  change24hPct: number | null;
  source: 'live-market' | 'cached' | 'unavailable';
  updatedAt: string;
}

export interface PortfolioAssetItem {
  id: string;
  kind: 'token' | 'usdc' | 'native';
  symbol: string;
  name: string;
  standard: string;
  chainId: number;
  chainName: string;
  vmType: VMType;
  walletId: string;
  walletAddress: string;
  contractAddress: string | null;
  tokenId?: string;
  balance: number;
  unitPriceUsd: number;
  usdValue: number;
  change24hPct: number | null;
  allocationPct: number;
}

export interface UserPortfolioSummary {
  tenantId: string;
  email: string;
  totalUsdValue: number;
  tokenAssetsUsd: number;
  stablecoinsUsd: number;
  nativeAssetsUsd: number;
  ownedAssetCount: number;
  nonZeroAssetCount: number;
  chainCount: number;
  wallets: SmartWalletAccount[];
  assets: PortfolioAssetItem[];
  nativePrices: Record<string, NativePriceQuote>;
  priceFeedStatus: 'live' | 'cached' | 'partial';
  lastSyncedAt: string;
}

export interface ChecklistItemState {
  checked: boolean;
  note?: string;
  updatedAt: string;
}

export interface AutomationConfig {
  enabled: boolean;
  balanceCheckIntervalMinutes: number;
  lowBalanceThresholdUsd: number;
  alertEmail: string;
  alertCooldownHours: number;
  autoBackupEnabled: boolean;
  backupIntervalHours: number;
  maxLocalBackups: number;
  autoSyncSponsorTanks: boolean;
}

export interface AlertLogRecord {
  id: string;
  kind: 'low-gas' | 'rpc-down' | 'backup-ok' | 'backup-fail' | 'contract-deploy' | 'tank-sync';
  chainId?: number;
  message: string;
  emailed: boolean;
  timestamp: string;
}

export interface BackupFileInfo {
  filename: string;
  sizeBytes: number;
  createdAt: string;
  kind: 'auto' | 'manual' | 'pre-restore';
}

export interface DnsCheckRecord {
  type: 'MX' | 'SPF' | 'DKIM' | 'DMARC' | 'A/AAAA' | 'CNAME' | 'HTTPS';
  host: string;
  status: 'pass' | 'warn' | 'fail';
  found: string;
  expected: string;
}

export interface DomainDiagnosticsResult {
  checkedAt: string;
  mailDomain: string | null;
  walletHost: string | null;
  records: DnsCheckRecord[];
  summary: {
    passed: number;
    warned: number;
    failed: number;
  };
}

export interface DeployContractsResult {
  chainId: number;
  vmType?: VMType;
  factoryAddress: string;
  escrowRouterAddress: string;
  relayerVaultAddress: string;
  deployerAddress: string;
  txHashes: {
    factory: string;
    escrow: string;
    relayer: string;
  };
  gasCostNative: string;
  nativeSymbol: string;
  escrowBoundTenants?: number;
  ping?: RpcPingResult;
}

export interface OnChainPoolResult {
  poolAddress: string;
  positionTokenId: string;
  txHash: string;
  positionManagerAddress: string;
  gasCostNative: string;
  nativeSymbol: string;
  usdcReserve: number;
  tokenReserve: number;
  feeTierBps: 500 | 3000 | 10000;
}

export interface OnChainTokenActionResult {
  txHash: string;
  action: 'pause' | 'unpause' | 'mint' | 'burn';
  amount?: number;
  feeDisplay?: string;
}

export interface OnChainTankFundResult {
  chainId: number;
  tenantId: string;
  txHash: string;
  amountNative: string;
  nativeSymbol: string;
  tankBalanceNative: string;
}

export interface OnChainEscrowBindResult {
  tenantId: string;
  chainId: number;
  txHash: string;
  signerAddress: string;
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
  enterpriseStatus: EnterpriseEnvironmentStatus;
  nativePrices?: Record<string, NativePriceQuote>;
  totalUserAssetsUsd?: number;
  checklistState?: Record<string, ChecklistItemState>;
  rpcChecks?: Record<number, RpcPingResult>;
  chainWallets?: Record<number, ChainFeeWalletPublic>;
  automationConfig?: AutomationConfig;
  alertLogs?: AlertLogRecord[];
  lastAutoCheckAt?: string | null;
  lastAutoBackupAt?: string | null;
  totalFundedFeeUsd?: number;
  compiledContractsReady?: boolean;
}
