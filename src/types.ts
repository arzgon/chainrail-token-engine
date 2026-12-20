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

export interface TenantMailPolicy {
  useCustomSmtp: boolean;
  sendOtpEmails: boolean;
  sendReceiptEmails: boolean;
  otpExpiryMinutes: number;
  fromName?: string;
  fromEmail?: string;
  replyToEmail?: string;
  supportEmail?: string;
  alertEmail?: string;
  whiteLabelBrand?: boolean;
}

export interface TenantAuthPolicy {
  allowEmailOtp: boolean;
  allowPasskey: boolean;
  allowBrowserWallet: boolean;
  allowedChainIds?: number[];
}

export interface WalletPreferences {
  emailReceiptsEnabled?: boolean;
  preferredChainId?: number;
  displayLabel?: string;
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
  mailPolicy?: TenantMailPolicy;
  authPolicy?: TenantAuthPolicy;
  mailEnabled?: boolean;
  otpResendCooldownSeconds?: number;
  smtpConfig?: SmtpPublicConfig | null;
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
  preferences?: WalletPreferences;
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
  replyToEmail?: string;
  rejectUnauthorized: boolean;
}

export interface MailDeliveryRecord {
  id: string;
  to: string;
  subject: string;
  kind: 'otp' | 'receipt' | 'test';
  status: 'sent' | 'failed';
  tenantId?: string;
  smtpScope?: 'platform' | 'tenant';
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

export type OmnichainFramework = 'LAYERZERO_OFT' | 'CHAINLINK_CCIP' | 'HYBRID_ADAPTER';

export interface OmnichainProtocolProfile {
  chainId: number;
  vmType: VMType;
  isCustomProfile: boolean;
  lzEid: number;
  lzEndpoint: string;
  ccipSelector: string;
  ccipRouter: string;
  recommendedBridgeRole: string;
  notes: string;
}

export interface OmnichainDeployment {
  chainId: number;
  chainName: string;
  vmType: VMType;
  role: 'home' | 'satellite';
  contractStandard: 'ERC-20 Lockbox' | 'TRC-20 Lockbox' | 'ERC-20 OFT Satellite' | 'TRC-20 OFT Satellite';
  tokenId: string;
  tokenAddress: string;
  lockboxAddress: string | null;
  domainId: number; // LayerZero EID or custom uint64 domain ID
  ccipSelector?: string; // Exact 64-bit Chainlink CCIP selector string (avoids JS Number precision loss)
  messagingEndpoint: string;
  peerBytes32: string;
  dailyCap: number; // 0 = uncapped
  dailyUsed: number;
  dailyMintUsed?: number;
  dailyWindowStart?: string;
  peerWiringStatus?: Record<number, 'wired' | 'pending' | 'ledger'>;
  circulatingOnChain: number;
  lockedOnChain: number;
  onChainSupply?: number | null;
  onChainLocked?: number | null;
  lastSyncedAt?: string | null;
  dexPoolReady: boolean;
  status: 'active' | 'paused';
  deploymentMode: 'ledger-settlement' | 'on-chain';
  deployTxHash: string;
  wiredAt: string;
}

export interface OmnichainPeerWireResult {
  srcChainId: number;
  srcChainName: string;
  dstChainId: number;
  dstChainName: string;
  status: 'wired' | 'skipped' | 'failed';
  txHash?: string;
  error?: string;
}

export interface OmnichainSyncChainResult {
  chainId: number;
  chainName: string;
  role: 'home' | 'satellite';
  ok: boolean;
  onChainSupply: number | null;
  onChainLocked: number | null;
  error?: string;
}

export interface OmnichainSyncResult {
  clusterId: string;
  checkedAt: string;
  chains: OmnichainSyncChainResult[];
  onChainDrift: number | null;
  onChainInvariantOk: boolean | null;
}

export interface OmnichainCluster {
  id: string;
  tenantId: string;
  symbol: string;
  name: string;
  decimals: number;
  framework: OmnichainFramework;
  homeChainId: number;
  homeTokenId: string;
  canonicalMaxSupply: number; // Immutable source-of-truth cap (e.g. 1,000,000,000)
  maxSingleTransfer: number; // 0 = uncapped
  defaultDailyCap: number; // 0 = uncapped
  deployments: OmnichainDeployment[];
  createdAt: string;
  updatedAt: string;
}

export interface OmnichainTransferRecord {
  id: string;
  clusterId: string;
  symbol: string;
  framework: OmnichainFramework;
  srcChainId: number;
  srcChainName: string;
  dstChainId: number;
  dstChainName: string;
  direction: 'lock-and-mint' | 'burn-and-release' | 'burn-and-mint';
  amount: number;
  recipient: string;
  messageId: string;
  txHash: string;
  status: 'completed' | 'blocked';
  executionMode: 'ledger-settlement' | 'on-chain';
  globalSupplyAfter: number;
  canonicalMaxSupply: number;
  createdAt: string;
}

export interface OmnichainSupplyAudit {
  clusterId: string;
  symbol: string;
  homeChainId: number;
  canonicalMaxSupply: number;
  homeTotalSupply: number;
  homeLockedSupply: number;
  homeCirculatingSupply: number;
  satelliteTotalMinted: number;
  globalCirculatingSupply: number;
  supplyDrift: number; // Must always be 0
  invariantOk: boolean;
  byChain: Array<{
    chainId: number;
    chainName: string;
    role: 'home' | 'satellite';
    circulating: number;
    locked: number;
    sharePct: number;
  }>;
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
  omnichainClusters?: OmnichainCluster[];
  omnichainTransfers?: OmnichainTransferRecord[];
  omnichainProfiles?: Record<number, OmnichainProtocolProfile>;
}
