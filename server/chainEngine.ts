import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ethers } from 'ethers';
import type {
  AlertLogRecord,
  ApiKeyRecord,
  AutomationConfig,
  BackupFileInfo,
  ChainAdapter,
  ChainFeeWalletPublic,
  ChecklistItemState,
  ContractVerificationResult,
  DeployContractsResult,
  DeployedToken,
  EscrowRecord,
  LedgerEvent,
  LedgerEventType,
  MailDeliveryRecord,
  NativePriceQuote,
  OnChainEscrowBindResult,
  OnChainPoolResult,
  OnChainTankFundResult,
  OnChainTokenActionResult,
  PlatformSnapshot,
  PortfolioAssetItem,
  RpcPingResult,
  SmartWalletAccount,
  TenantApp,
  UserPortfolioSummary,
  VMType,
  WebhookDeliveryRecord,
} from '../src/types.ts';
import { fetchLiveNativePrices, getCachedNativePrices } from './priceOracle.ts';
import {
  bindEscrowTenantSignerOnChain,
  createAndFundUniswapV3Pool,
  deployEvmPlatformSuite,
  deployEvmTokenViaFactory,
  executeEvmTokenAdminOnChain,
  fundRelayerTenantTankOnChain,
  isCompiledBundleReady,
  readEvmErc20Balance,
} from './contractDeployer.ts';
import {
  deployTronContract,
  deployTronTokenDirect,
  executeTronTokenAdminCall,
  readTronTrc20Balance,
} from './tronDeployer.ts';
import {
  decryptSecret,
  encryptSecret,
  isEncryptionKeyViaEnv,
  type EncryptedSecret,
} from './keyVault.ts';
import {
  buildOtpEmailContent,
  buildReceiptEmailContent,
  resolveEffectiveSmtp,
  sendMailViaSmtp,
  toPublicSmtpConfig,
  verifySmtpConnection,
  type StoredSmtpConfig,
} from './mailer.ts';

interface StoredApiKey extends ApiKeyRecord {
  keyHash: string;
}

export interface AdminCredHash {
  salt: string;
  hash: string;
}

interface PendingOtp {
  codeHash: string;
  expiresAt: number;
  attempts: number;
}

interface StoredChainFeeWallet {
  chainId: number;
  vmType: VMType;
  address: string | null;
  source: 'admin-generated' | 'admin-imported';
  encryptedPrivateKey: EncryptedSecret | null;
  encryptedRpcApiKey: EncryptedSecret | null;
  nativeBalance: number | null;
  usdcBalance?: number | null;
  lastBalanceCheckAt: string | null;
  balanceError?: string;
  createdAt: string | null;
}

interface StoredEscrowSigner {
  address: string;
  source: 'admin-generated' | 'admin-imported';
  encryptedPrivateKey: EncryptedSecret;
  createdAt: string;
}

interface InternalStore {
  chains: ChainAdapter[];
  tenants: TenantApp[];
  apiKeys: StoredApiKey[];
  tokens: DeployedToken[];
  wallets: SmartWalletAccount[];
  escrows: EscrowRecord[];
  events: LedgerEvent[];
  webhookDeliveries: WebhookDeliveryRecord[];
  mailLogs: MailDeliveryRecord[];
  smtpConfig: StoredSmtpConfig | null;
  signerNonces: Record<string, number>;
  adminCredHash: AdminCredHash | null;
  checklistState: Record<string, ChecklistItemState>;
  rpcChecks: Record<number, RpcPingResult>;
  chainFeeWallets: Record<number, StoredChainFeeWallet>;
  escrowSignerVault: StoredEscrowSigner | null;
  tenantWebhookSecrets: Record<string, EncryptedSecret>;
  automationConfig: AutomationConfig;
  alertLogs: AlertLogRecord[];
  lastAutoCheckAt: string | null;
  lastAutoBackupAt: string | null;
}

const DEFAULT_AUTOMATION_CONFIG: AutomationConfig = {
  enabled: true,
  balanceCheckIntervalMinutes: 30,
  lowBalanceThresholdUsd: 5,
  alertEmail: '',
  alertCooldownHours: 6,
  autoBackupEnabled: true,
  backupIntervalHours: 24,
  maxLocalBackups: 14,
  autoSyncSponsorTanks: false,
};

const STORE_FILE = path.resolve(process.cwd(), 'data/arzrail-store.json');
const BACKUPS_DIR = path.resolve(process.cwd(), 'data/backups');

const rawSignerKey = process.env.ESCROW_SIGNER_KEY?.trim();
const escrowSigner =
  rawSignerKey && /^0x[0-9a-fA-F]{64}$/.test(rawSignerKey)
    ? new ethers.Wallet(rawSignerKey)
    : ethers.Wallet.createRandom();

export function getEscrowSignerAddress(): string {
  return escrowSigner.address;
}

export function deterministicTxHash(seed: string): string {
  return ethers.keccak256(ethers.toUtf8Bytes(`${seed}:${Date.now()}:${crypto.randomBytes(8).toString('hex')}`));
}

function checksum(addr: string): string {
  return ethers.getAddress(addr.toLowerCase());
}

// Base58Check implementation for authentic TRON T... addresses (0x41 prefix + 20-byte address + 4-byte double-SHA256 checksum)
const BASE58_ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

function encodeBase58(buffer: Buffer): string {
  const digits = [0];
  for (let i = 0; i < buffer.length; i++) {
    let carry = buffer[i];
    for (let j = 0; j < digits.length; j++) {
      carry += digits[j] << 8;
      digits[j] = carry % 58;
      carry = (carry / 58) | 0;
    }
    while (carry > 0) {
      digits.push(carry % 58);
      carry = (carry / 58) | 0;
    }
  }
  let res = '';
  for (let k = 0; k < buffer.length && buffer[k] === 0; k++) {
    res += BASE58_ALPHABET[0];
  }
  for (let q = digits.length - 1; q >= 0; q--) {
    res += BASE58_ALPHABET[digits[q]];
  }
  return res;
}

function decodeBase58(str: string): Buffer | null {
  const bytes = [0];
  for (let i = 0; i < str.length; i++) {
    const value = BASE58_ALPHABET.indexOf(str[i]);
    if (value < 0) return null;
    let carry = value;
    for (let j = 0; j < bytes.length; j++) {
      carry += bytes[j] * 58;
      bytes[j] = carry & 0xff;
      carry >>= 8;
    }
    while (carry > 0) {
      bytes.push(carry & 0xff);
      carry >>= 8;
    }
  }
  for (let k = 0; k < str.length && str[k] === BASE58_ALPHABET[0]; k++) {
    bytes.push(0);
  }
  return Buffer.from(bytes.reverse());
}

export function evmToTronAddress(evmHex: string): string {
  const cleanHex = checksum(evmHex).slice(2);
  const payload = Buffer.from(`41${cleanHex}`, 'hex');
  const h1 = crypto.createHash('sha256').update(payload).digest();
  const h2 = crypto.createHash('sha256').update(h1).digest();
  const full = Buffer.concat([payload, h2.subarray(0, 4)]);
  return encodeBase58(full);
}

export function tronToEvmHex(tronAddr: string): string | null {
  const decoded = decodeBase58(tronAddr);
  if (!decoded || decoded.length !== 25 || decoded[0] !== 0x41) return null;
  const payload = decoded.subarray(0, 21);
  const check = decoded.subarray(21, 25);
  const h1 = crypto.createHash('sha256').update(payload).digest();
  const h2 = crypto.createHash('sha256').update(h1).digest();
  if (!check.equals(h2.subarray(0, 4))) return null;
  return checksum(`0x${payload.subarray(1).toString('hex')}`);
}

export function isValidChainAddress(addr: string, vmType: VMType): boolean {
  if (vmType === 'TRON') {
    return addr.startsWith('T') && tronToEvmHex(addr) !== null;
  }
  return ethers.isAddress(addr);
}

export function normalizeChainAddress(addr: string, vmType: VMType): string {
  if (vmType === 'TRON') {
    if (!isValidChainAddress(addr, 'TRON')) throw new Error('Invalid TRON Base58Check address.');
    return addr;
  }
  return checksum(addr);
}

export function deterministicCreate2Address(
  deployerHex: string,
  saltSeed: string,
  initHashSeed: string,
  vmType: VMType = 'EVM'
): string {
  const salt = ethers.keccak256(ethers.toUtf8Bytes(saltSeed));
  const initCodeHash = ethers.keccak256(ethers.toUtf8Bytes(initHashSeed));
  const evmAddr = ethers.getCreate2Address(checksum(deployerHex), salt, initCodeHash);
  return vmType === 'TRON' ? evmToTronAddress(evmAddr) : evmAddr;
}

export function hashApiKey(rawKey: string): string {
  return crypto.createHash('sha256').update(rawKey).digest('hex');
}

export function isSafeWebhookUrl(input: string): boolean {
  if (!input) return true;
  try {
    const parsed = new URL(input);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host === '169.254.169.254' ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function normalizeWalletUrl(input?: string): string {
  const raw = (input || '').trim();
  if (!raw) return '';
  const withScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(raw) ? raw : `https://${raw}`;
  let parsed: URL;
  try {
    parsed = new URL(withScheme);
  } catch {
    throw new Error('End-User Wallet URL must be a valid domain or URL (e.g. https://wallet.app.com).');
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('End-User Wallet URL must use https:// or http://.');
  }
  if (!parsed.hostname || /\s/.test(parsed.hostname)) {
    throw new Error('End-User Wallet URL contains an invalid hostname.');
  }
  const cleanPath = parsed.pathname === '/' ? '' : parsed.pathname.replace(/\/+$/, '');
  return `${parsed.origin}${cleanPath}`;
}

function extractHostname(hostHeader?: string): string {
  if (!hostHeader) return '';
  const first = hostHeader.split(',')[0].trim().toLowerCase();
  if (!first) return '';
  if (first.startsWith('[')) {
    const end = first.indexOf(']');
    return end >= 0 ? first.slice(1, end) : first;
  }
  return first.split(':')[0];
}

// Verified keyless public RPC fallbacks (used only on 401/429/5xx/network failure, with chainId check)
const EVM_RPC_FALLBACKS: Record<number, string[]> = {
  1: ['https://eth.drpc.org', 'https://1rpc.io/eth'],
  10: ['https://optimism.drpc.org', 'https://1rpc.io/op'],
  56: ['https://bsc.drpc.org', 'https://1rpc.io/bnb'],
  137: ['https://polygon.drpc.org', 'https://1rpc.io/matic'],
  8453: ['https://base.drpc.org', 'https://1rpc.io/base'],
  42161: ['https://arbitrum.drpc.org', 'https://1rpc.io/arb'],
  43114: ['https://avalanche.drpc.org', 'https://1rpc.io/avax/c'],
  80002: ['https://polygon-amoy-bor-rpc.publicnode.com', 'https://polygon-amoy.gateway.tenderly.co', 'https://polygon-amoy.drpc.org'],
  84532: ['https://base-sepolia.drpc.org'],
  421614: ['https://arbitrum-sepolia.drpc.org'],
  11155111: ['https://ethereum-sepolia-rpc.publicnode.com', 'https://sepolia.drpc.org'],
};

// Canonical EVM & TRON network infrastructure adapters (no mock tenants/tokens/wallets)
const DEFAULT_CHAINS: ChainAdapter[] = [
  {
    id: 'polygon-pos',
    chainId: 137,
    vmType: 'EVM',
    name: 'Polygon PoS',
    shortName: 'Polygon',
    role: 'Primary Hub',
    nativeSymbol: 'POL',
    gasModel: 'EIP-1559 Gas',
    dexName: 'Uniswap V3',
    rpcUrl: 'https://polygon.drpc.org',
    explorerUrl: 'https://polygonscan.com',
    factoryAddress: checksum('0x742d35cc6634c0532925a3b844bc454e4438f44e'),
    escrowRouterAddress: checksum('0x9a8f92a830a5cb89a3816e3d267cb7791c16b047'),
    usdcAddress: checksum('0x3c499c542cef5e3811e1192ce70d8cc03d5c3359'),
    dexFactoryAddress: checksum('0x1f98431c8ad98523631ae4a59f267346ea31f984'),
    relayerVaultAddress: checksum('0x4e11ac10f0a4a3f6b7bd28f4a9e11c7f20a8b312'),
    avgSponsorCostUsd: 0.004,
    blockTimeSec: 2.1,
    status: 'active',
    isPrimary: true,
  },
  {
    id: 'polygon-amoy',
    chainId: 80002,
    vmType: 'EVM',
    name: 'Polygon Amoy Testnet',
    shortName: 'Amoy',
    role: 'Testnet',
    nativeSymbol: 'POL',
    gasModel: 'EIP-1559 Gas',
    dexName: 'Uniswap V3',
    rpcUrl: 'https://polygon-amoy-bor-rpc.publicnode.com',
    explorerUrl: 'https://amoy.polygonscan.com',
    factoryAddress: checksum('0x5b38da6a701c568545dcfcb03fcb875f56beddc4'),
    escrowRouterAddress: checksum('0xab8483f64d9c6d1ecf9b849ae677dd3315835cb2'),
    usdcAddress: checksum('0x41e94eb019c0762f9bfcf9fb1e58725bfb0e7582'),
    dexFactoryAddress: checksum('0x1f98431c8ad98523631ae4a59f267346ea31f984'),
    relayerVaultAddress: checksum('0x78731d3ca6b7e34ac0f824c42a7cc18a495cabab'),
    avgSponsorCostUsd: 0.001,
    blockTimeSec: 2.0,
    status: 'active',
    isPrimary: false,
  },
  {
    id: 'tron-mainnet',
    chainId: 728126428,
    vmType: 'TRON',
    name: 'TRON Mainnet',
    shortName: 'TRON',
    role: 'TVM Network',
    nativeSymbol: 'TRX',
    gasModel: 'Bandwidth & Energy',
    dexName: 'SunSwap V3',
    rpcUrl: 'https://api.trongrid.io',
    explorerUrl: 'https://tronscan.org',
    factoryAddress: evmToTronAddress('0x8b4d2c10e8a13f4b56c29d0a11b2c3d4e5f60718'),
    escrowRouterAddress: evmToTronAddress('0x9c5e3d21f9b24e5c67d3ae1b22c3d4e5f6071829'),
    usdcAddress: 'TEkxiTehnzSmSe2XqrBj4w32RUN966rdz8',
    dexFactoryAddress: 'TThJt8zaJzJMhCEScH7zWKnp5buVZqys9x',
    relayerVaultAddress: evmToTronAddress('0x33e2b9d4c5e6f708192a3b4c5d6e7f8091a2b3c4'),
    avgSponsorCostUsd: 0.002,
    blockTimeSec: 3.0,
    status: 'active',
    isPrimary: false,
  },
  {
    id: 'tron-nile',
    chainId: 3448148188,
    vmType: 'TRON',
    name: 'TRON Nile Testnet',
    shortName: 'TRON Nile',
    role: 'Testnet',
    nativeSymbol: 'TRX',
    gasModel: 'Bandwidth & Energy',
    dexName: 'SunSwap V3',
    rpcUrl: 'https://nile.trongrid.io',
    explorerUrl: 'https://nile.tronscan.org',
    factoryAddress: evmToTronAddress('0x44f3c0e5d6f708192a3b4c5d6e7f8091a2b3c4d5'),
    escrowRouterAddress: evmToTronAddress('0x55a4d1f6e708192a3b4c5d6e7f8091a2b3c4d5e6'),
    usdcAddress: 'TXYZopYRdj2D9XRtbG411XZZ3kM5VkAeBf',
    dexFactoryAddress: evmToTronAddress('0x66b5e207f8192a3b4c5d6e7f8091a2b3c4d5e6f7'),
    relayerVaultAddress: evmToTronAddress('0x77c6f318092a3b4c5d6e7f8091a2b3c4d5e6f708'),
    avgSponsorCostUsd: 0.001,
    blockTimeSec: 3.0,
    status: 'active',
    isPrimary: false,
  },
  {
    id: 'base-mainnet',
    chainId: 8453,
    vmType: 'EVM',
    name: 'Base Mainnet',
    shortName: 'Base',
    role: 'L2 Expansion',
    nativeSymbol: 'ETH',
    gasModel: 'EIP-1559 Gas',
    dexName: 'Uniswap V3',
    rpcUrl: 'https://mainnet.base.org',
    explorerUrl: 'https://basescan.org',
    factoryAddress: checksum('0x88a2b4597cf7f4e11129c7a3c3b5518e654d1a90'),
    escrowRouterAddress: checksum('0x2c4f91e43c87a01e98b3b87f3d192837219a0c31'),
    usdcAddress: checksum('0x833589fcd6edb6e08f4c7c32d4f71b54bda02913'),
    dexFactoryAddress: checksum('0x33128a8fc17869897dce68ed026d694621f6fdfd'),
    relayerVaultAddress: checksum('0x19c2f9d1e3a8541a8b32a2f7c0d4e21889f5b120'),
    avgSponsorCostUsd: 0.006,
    blockTimeSec: 2.0,
    status: 'active',
    isPrimary: false,
  },
  {
    id: 'base-sepolia',
    chainId: 84532,
    vmType: 'EVM',
    name: 'Base Sepolia',
    shortName: 'Base Sepolia',
    role: 'Testnet',
    nativeSymbol: 'ETH',
    gasModel: 'EIP-1559 Gas',
    dexName: 'Uniswap V3',
    rpcUrl: 'https://sepolia.base.org',
    explorerUrl: 'https://sepolia.basescan.org',
    factoryAddress: checksum('0x4b20993bc481177ec7e8f571cecae8a9e22c02db'),
    escrowRouterAddress: checksum('0x617f2e2fd72fd9d5503197092ac168c91465e7f2'),
    usdcAddress: checksum('0x036cbd53842c5426634e7929541ec2318f3dcf7e'),
    dexFactoryAddress: checksum('0x4752ba5dbc23f44d87826276bf6fd6b1c372ad24'),
    relayerVaultAddress: checksum('0x17f6ad8ef982297579c203069c1dbffe4348c372'),
    avgSponsorCostUsd: 0.001,
    blockTimeSec: 2.0,
    status: 'active',
    isPrimary: false,
  },
  {
    id: 'arbitrum-one',
    chainId: 42161,
    vmType: 'EVM',
    name: 'Arbitrum One',
    shortName: 'Arbitrum',
    role: 'L2 Expansion',
    nativeSymbol: 'ETH',
    gasModel: 'EIP-1559 Gas',
    dexName: 'Uniswap V3',
    rpcUrl: 'https://arb1.arbitrum.io/rpc',
    explorerUrl: 'https://arbiscan.io',
    factoryAddress: checksum('0x31a9c85d1f42b7b293c8e1f00921e34c874b6c19'),
    escrowRouterAddress: checksum('0x59f1d70ba72984ee2a99c621f4b9e2b4d187c29f'),
    usdcAddress: checksum('0xaf88d065e77c8cc2239327c5edb3a432268e5831'),
    dexFactoryAddress: checksum('0x1f98431c8ad98523631ae4a59f267346ea31f984'),
    relayerVaultAddress: checksum('0x9b3a78e5f6b9f40f62d13d5f9c783049f2c89d1a'),
    avgSponsorCostUsd: 0.008,
    blockTimeSec: 0.3,
    status: 'standby',
    isPrimary: false,
  },
  {
    id: 'ethereum-mainnet',
    chainId: 1,
    vmType: 'EVM',
    name: 'Ethereum Mainnet',
    shortName: 'Ethereum',
    role: 'Settlement L1',
    nativeSymbol: 'ETH',
    gasModel: 'EIP-1559 Gas',
    dexName: 'Uniswap V3',
    rpcUrl: 'https://ethereum-rpc.publicnode.com',
    explorerUrl: 'https://etherscan.io',
    factoryAddress: checksum('0x10a1c85d1f42b7b293c8e1f00921e34c874b0001'),
    escrowRouterAddress: checksum('0x10b2d70ba72984ee2a99c621f4b9e2b4d1870001'),
    usdcAddress: checksum('0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48'),
    dexFactoryAddress: checksum('0x1F98431c8aD98523631AE4a59f267346ea31F984'),
    relayerVaultAddress: checksum('0x10c378e5f6b9f40f62d13d5f9c783049f2c80001'),
    avgSponsorCostUsd: 0.45,
    blockTimeSec: 12.0,
    status: 'standby',
    isPrimary: false,
  },
  {
    id: 'bsc-mainnet',
    chainId: 56,
    vmType: 'EVM',
    name: 'BNB Smart Chain',
    shortName: 'BNB Chain',
    role: 'High-Volume L1',
    nativeSymbol: 'BNB',
    gasModel: 'EIP-1559 Gas',
    dexName: 'Uniswap V3',
    rpcUrl: 'https://bsc-dataseed.binance.org',
    explorerUrl: 'https://bscscan.com',
    factoryAddress: checksum('0x56a1c85d1f42b7b293c8e1f00921e34c874b0056'),
    escrowRouterAddress: checksum('0x56b2d70ba72984ee2a99c621f4b9e2b4d1870056'),
    usdcAddress: checksum('0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d'),
    dexFactoryAddress: checksum('0xdB1d10011AD0Ff90774D0C6Bb92e5C5c8b4461F7'),
    relayerVaultAddress: checksum('0x56c378e5f6b9f40f62d13d5f9c783049f2c80056'),
    avgSponsorCostUsd: 0.015,
    blockTimeSec: 3.0,
    status: 'standby',
    isPrimary: false,
  },
  {
    id: 'optimism-mainnet',
    chainId: 10,
    vmType: 'EVM',
    name: 'OP Mainnet',
    shortName: 'Optimism',
    role: 'L2 Expansion',
    nativeSymbol: 'ETH',
    gasModel: 'EIP-1559 Gas',
    dexName: 'Uniswap V3',
    rpcUrl: 'https://mainnet.optimism.io',
    explorerUrl: 'https://optimistic.etherscan.io',
    factoryAddress: checksum('0x0aa1c85d1f42b7b293c8e1f00921e34c874b0010'),
    escrowRouterAddress: checksum('0x0ab2d70ba72984ee2a99c621f4b9e2b4d1870010'),
    usdcAddress: checksum('0x0b2C639c533813f4Aa9D7837CAf62653d097Ff85'),
    dexFactoryAddress: checksum('0x1F98431c8aD98523631AE4a59f267346ea31F984'),
    relayerVaultAddress: checksum('0x0ac378e5f6b9f40f62d13d5f9c783049f2c80010'),
    avgSponsorCostUsd: 0.005,
    blockTimeSec: 2.0,
    status: 'standby',
    isPrimary: false,
  },
  {
    id: 'avalanche-c-chain',
    chainId: 43114,
    vmType: 'EVM',
    name: 'Avalanche C-Chain',
    shortName: 'Avalanche',
    role: 'Fast Finality L1',
    nativeSymbol: 'AVAX',
    gasModel: 'EIP-1559 Gas',
    dexName: 'Uniswap V3',
    rpcUrl: 'https://api.avax.network/ext/bc/C/rpc',
    explorerUrl: 'https://snowtrace.io',
    factoryAddress: checksum('0x43a1c85d1f42b7b293c8e1f00921e34c874b4311'),
    escrowRouterAddress: checksum('0x43b2d70ba72984ee2a99c621f4b9e2b4d1874311'),
    usdcAddress: checksum('0xB97EF9Ef8734C71904D8002F8b6Bc66Dd9c48a6E'),
    dexFactoryAddress: checksum('0x740b1c1de25031C31FF4fC9A62f554A55cdC1baD'),
    relayerVaultAddress: checksum('0x43c378e5f6b9f40f62d13d5f9c783049f2c84311'),
    avgSponsorCostUsd: 0.012,
    blockTimeSec: 1.5,
    status: 'standby',
    isPrimary: false,
  },
  {
    id: 'arbitrum-sepolia',
    chainId: 421614,
    vmType: 'EVM',
    name: 'Arbitrum Sepolia',
    shortName: 'Arb Sepolia',
    role: 'Testnet',
    nativeSymbol: 'ETH',
    gasModel: 'EIP-1559 Gas',
    dexName: 'Uniswap V3',
    rpcUrl: 'https://sepolia-rollup.arbitrum.io/rpc',
    explorerUrl: 'https://sepolia.arbiscan.io',
    factoryAddress: checksum('0x42a1c85d1f42b7b293c8e1f00921e34c874b4216'),
    escrowRouterAddress: checksum('0x42b2d70ba72984ee2a99c621f4b9e2b4d1874216'),
    usdcAddress: checksum('0x75faf114eafb1BDbe2F0316DF893fd58CE46AA4d'),
    dexFactoryAddress: checksum('0x248AB79Bbb9bC29bB72f7Cd42F17e054Fc40188e'),
    relayerVaultAddress: checksum('0x42c378e5f6b9f40f62d13d5f9c783049f2c84216'),
    avgSponsorCostUsd: 0.001,
    blockTimeSec: 0.3,
    status: 'standby',
    isPrimary: false,
  },
  {
    id: 'ethereum-sepolia',
    chainId: 11155111,
    vmType: 'EVM',
    name: 'Ethereum Sepolia',
    shortName: 'Sepolia',
    role: 'Testnet',
    nativeSymbol: 'ETH',
    gasModel: 'EIP-1559 Gas',
    dexName: 'Uniswap V3',
    rpcUrl: 'https://ethereum-sepolia-rpc.publicnode.com',
    explorerUrl: 'https://sepolia.etherscan.io',
    factoryAddress: checksum('0x11a1c85d1f42b7b293c8e1f00921e34c874b1115'),
    escrowRouterAddress: checksum('0x11b2d70ba72984ee2a99c621f4b9e2b4d1871115'),
    usdcAddress: checksum('0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238'),
    dexFactoryAddress: checksum('0x0227628f3F023bb0B980b67D528571c95c6DaC1c'),
    relayerVaultAddress: checksum('0x11c378e5f6b9f40f62d13d5f9c783049f2c81115'),
    avgSponsorCostUsd: 0.002,
    blockTimeSec: 12.0,
    status: 'standby',
    isPrimary: false,
  },
];

function createEmptyProductionStore(): InternalStore {
  return {
    chains: DEFAULT_CHAINS,
    tenants: [],
    apiKeys: [],
    tokens: [],
    wallets: [],
    escrows: [],
    events: [],
    webhookDeliveries: [],
    mailLogs: [],
    smtpConfig: null,
    signerNonces: {
      [escrowSigner.address]: 1,
    },
    adminCredHash: null,
    checklistState: {},
    rpcChecks: {},
    chainFeeWallets: {},
    escrowSignerVault: null,
    tenantWebhookSecrets: {},
    automationConfig: { ...DEFAULT_AUTOMATION_CONFIG },
    alertLogs: [],
    lastAutoCheckAt: null,
    lastAutoBackupAt: null,
  };
}

class ArzRailEngineStore {
  private store: InternalStore;
  private pendingOtps = new Map<string, PendingOtp>();
  private lastAlertSentAt = new Map<string, number>();

  constructor() {
    this.store = this.loadPersistedStore() || createEmptyProductionStore();
    this.persistStore();
  }

  private loadPersistedStore(): InternalStore | null {
    try {
      if (!fs.existsSync(STORE_FILE)) return null;
      const raw = fs.readFileSync(STORE_FILE, 'utf8');
      const parsed = JSON.parse(raw) as Partial<InternalStore>;
      if (!Array.isArray(parsed.chains)) return null;
      const existingChainIds = new Set(parsed.chains.map((c) => c.chainId));
      const oldTronMainnetDex = evmToTronAddress('0x22f1a8c3b4d5e6f708192a3b4c5d6e7f8091a2b3');
      const healedChains = parsed.chains.map((c) => {
        if (c.chainId === 137 && c.rpcUrl.replace(/\/+$/, '') === 'https://polygon-rpc.com') {
          return { ...c, rpcUrl: 'https://polygon.drpc.org' };
        }
        if (
          c.chainId === 80002 &&
          c.rpcUrl.replace(/\/+$/, '') === 'https://rpc-amoy.polygon.technology'
        ) {
          return { ...c, rpcUrl: 'https://polygon-amoy-bor-rpc.publicnode.com' };
        }
        if (c.chainId === 728126428 && c.dexFactoryAddress === oldTronMainnetDex) {
          return { ...c, dexFactoryAddress: 'TThJt8zaJzJMhCEScH7zWKnp5buVZqys9x' };
        }
        if (c.chainId === 3448148188 && c.usdcAddress === 'TEMVynWYntEq3b8E3yT1z3w5hX8M3bQ3cZ') {
          return { ...c, usdcAddress: 'TXYZopYRdj2D9XRtbG411XZZ3kM5VkAeBf' };
        }
        return c;
      });
      const mergedChains = [
        ...healedChains,
        ...DEFAULT_CHAINS.filter((d) => !existingChainIds.has(d.chainId)),
      ];
      return {
        chains: mergedChains,
        tenants: Array.isArray(parsed.tenants)
          ? parsed.tenants.map((t) => ({ ...t, walletUrl: typeof t.walletUrl === 'string' ? t.walletUrl : '' }))
          : [],
        apiKeys: Array.isArray(parsed.apiKeys) ? parsed.apiKeys : [],
        tokens: Array.isArray(parsed.tokens) ? parsed.tokens : [],
        wallets: Array.isArray(parsed.wallets) ? parsed.wallets : [],
        escrows: Array.isArray(parsed.escrows) ? parsed.escrows : [],
        events: Array.isArray(parsed.events) ? parsed.events : [],
        webhookDeliveries: Array.isArray(parsed.webhookDeliveries) ? parsed.webhookDeliveries : [],
        mailLogs: Array.isArray(parsed.mailLogs) ? parsed.mailLogs : [],
        smtpConfig: parsed.smtpConfig ?? null,
        signerNonces: parsed.signerNonces || { [escrowSigner.address]: 1 },
        adminCredHash: parsed.adminCredHash ?? null,
        checklistState:
          parsed.checklistState && typeof parsed.checklistState === 'object' ? parsed.checklistState : {},
        rpcChecks: parsed.rpcChecks && typeof parsed.rpcChecks === 'object' ? parsed.rpcChecks : {},
        chainFeeWallets:
          parsed.chainFeeWallets && typeof parsed.chainFeeWallets === 'object' ? parsed.chainFeeWallets : {},
        escrowSignerVault: parsed.escrowSignerVault ?? null,
        tenantWebhookSecrets:
          parsed.tenantWebhookSecrets && typeof parsed.tenantWebhookSecrets === 'object'
            ? parsed.tenantWebhookSecrets
            : {},
        automationConfig: {
          ...DEFAULT_AUTOMATION_CONFIG,
          ...(parsed.automationConfig && typeof parsed.automationConfig === 'object'
            ? parsed.automationConfig
            : {}),
        },
        alertLogs: Array.isArray(parsed.alertLogs) ? parsed.alertLogs : [],
        lastAutoCheckAt: typeof parsed.lastAutoCheckAt === 'string' ? parsed.lastAutoCheckAt : null,
        lastAutoBackupAt: typeof parsed.lastAutoBackupAt === 'string' ? parsed.lastAutoBackupAt : null,
      };
    } catch {
      return null;
    }
  }

  private persistStore(): void {
    try {
      const dir = path.dirname(STORE_FILE);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      const tmp = `${STORE_FILE}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(this.store, null, 2), 'utf8');
      fs.renameSync(tmp, STORE_FILE);
    } catch (err) {
      console.error('ArzRail store persistence warning:', err);
    }
  }

  getClaimedAdminHash(): AdminCredHash | null {
    return this.store.adminCredHash;
  }

  setClaimedAdminHash(hash: AdminCredHash): void {
    this.store.adminCredHash = hash;
    this.persistStore();
  }

  getActiveEscrowSigner(): {
    wallet: ethers.Wallet | ethers.HDNodeWallet;
    source: 'env' | 'admin-generated' | 'admin-imported' | 'temporary';
  } {
    const envRaw = process.env.ESCROW_SIGNER_KEY?.trim();
    if (envRaw && /^0x[0-9a-fA-F]{64}$/.test(envRaw)) {
      return { wallet: new ethers.Wallet(envRaw), source: 'env' };
    }
    if (this.store.escrowSignerVault?.encryptedPrivateKey) {
      try {
        const pk = decryptSecret(this.store.escrowSignerVault.encryptedPrivateKey);
        if (/^0x[0-9a-fA-F]{64}$/.test(pk)) {
          return { wallet: new ethers.Wallet(pk), source: this.store.escrowSignerVault.source };
        }
      } catch {
        // Fall through to boot signer if master key changed
      }
    }
    return { wallet: escrowSigner, source: 'temporary' };
  }

  private getEffectiveRelayerKey(chainId: number): string | null {
    const entry = this.store.chainFeeWallets[chainId];
    if (entry?.encryptedPrivateKey) {
      try {
        const pk = decryptSecret(entry.encryptedPrivateKey);
        if (/^0x[0-9a-fA-F]{64}$/.test(pk)) return pk;
      } catch {
        // Ignore unreadable vault entry
      }
    }
    const chain = this.getChain(chainId);
    const envRelayer = process.env.RELAYER_PRIVATE_KEY?.trim();
    if (chain?.vmType === 'EVM' && envRelayer && /^0x[0-9a-fA-F]{64}$/.test(envRelayer)) {
      return envRelayer;
    }
    return null;
  }

  private getEffectiveTronApiKey(chainId?: number): string {
    if (chainId !== undefined) {
      const entry = this.store.chainFeeWallets[chainId];
      if (entry?.encryptedRpcApiKey) {
        try {
          const val = decryptSecret(entry.encryptedRpcApiKey).trim();
          if (val) return val;
        } catch {
          // Fall through to env
        }
      }
    }
    return process.env.TRON_PRO_API_KEY?.trim() || '';
  }

  private buildChainFeeWalletsPublic(): Record<number, ChainFeeWalletPublic> {
    const envRelayer = process.env.RELAYER_PRIVATE_KEY?.trim() || '';
    const hasEnvRelayer = /^0x[0-9a-fA-F]{64}$/.test(envRelayer);
    let envRelayerAddr: string | null = null;
    if (hasEnvRelayer) {
      try {
        envRelayerAddr = new ethers.Wallet(envRelayer).address;
      } catch {
        envRelayerAddr = null;
      }
    }
    const hasEnvTronKey = Boolean(process.env.TRON_PRO_API_KEY?.trim());
    const map: Record<number, ChainFeeWalletPublic> = {};

    for (const chain of this.store.chains) {
      const stored = this.store.chainFeeWallets[chain.chainId];
      const hasStoredKey = Boolean(stored?.encryptedPrivateKey);
      const hasStoredApi = Boolean(stored?.encryptedRpcApiKey);

      let address: string | null = stored?.address || null;
      let source: ChainFeeWalletPublic['source'] = hasStoredKey
        ? stored.source
        : 'none';
      if (!hasStoredKey && chain.vmType === 'EVM' && envRelayerAddr) {
        address = envRelayerAddr;
        source = 'env';
      }

      map[chain.chainId] = {
        chainId: chain.chainId,
        vmType: chain.vmType,
        address,
        source,
        hasPrivateKey: hasStoredKey || (chain.vmType === 'EVM' && hasEnvRelayer),
        hasRpcApiKey: hasStoredApi || (chain.vmType === 'TRON' && hasEnvTronKey),
        rpcApiKeySource: hasStoredApi
          ? 'admin'
          : chain.vmType === 'TRON' && hasEnvTronKey
            ? 'env'
            : 'none',
        nativeBalance: stored?.nativeBalance ?? null,
        usdcBalance: stored?.usdcBalance ?? null,
        lastBalanceCheckAt: stored?.lastBalanceCheckAt ?? null,
        ...(stored?.balanceError ? { balanceError: stored.balanceError } : {}),
        createdAt: stored?.createdAt ?? null,
      };
    }
    return map;
  }

  private normalizePrivateKeyHex(raw: string): string {
    const trimmed = raw.trim();
    const withPrefix = trimmed.startsWith('0x') || trimmed.startsWith('0X') ? `0x${trimmed.slice(2)}` : `0x${trimmed}`;
    if (!/^0x[0-9a-fA-F]{64}$/.test(withPrefix)) {
      throw new Error('Private key must be 64 hex characters (with or without leading 0x).');
    }
    return withPrefix;
  }

  generateChainFeeWallet(chainId: number): ChainFeeWalletPublic {
    const chain = this.getChain(chainId);
    if (!chain) throw new Error('Chain adapter not found.');
    const randomWallet = ethers.Wallet.createRandom();
    const address =
      chain.vmType === 'TRON' ? evmToTronAddress(randomWallet.address) : randomWallet.address;
    const existing = this.store.chainFeeWallets[chainId];
    const now = new Date().toISOString();
    this.store.chainFeeWallets[chainId] = {
      chainId,
      vmType: chain.vmType,
      address,
      source: 'admin-generated',
      encryptedPrivateKey: encryptSecret(randomWallet.privateKey),
      encryptedRpcApiKey: existing?.encryptedRpcApiKey ?? null,
      nativeBalance: 0,
      lastBalanceCheckAt: now,
      createdAt: now,
    };
    this.pushEvent({
      type: 'ADMIN_ACTION',
      chainId,
      tenantId: 'platform',
      summary: `Created encrypted ${chain.shortName} fee wallet (${address.slice(0, 8)}…${address.slice(-6)})`,
      txHash: deterministicTxHash(`fee-wallet-gen:${chainId}:${address}`),
      feeSponsoredUsd: 0,
    });
    this.persistStore();
    return this.buildChainFeeWalletsPublic()[chainId];
  }

  importChainFeeWallet(chainId: number, rawPrivateKey: string): ChainFeeWalletPublic {
    const chain = this.getChain(chainId);
    if (!chain) throw new Error('Chain adapter not found.');
    const pk = this.normalizePrivateKeyHex(rawPrivateKey);
    const evmWallet = new ethers.Wallet(pk);
    const address =
      chain.vmType === 'TRON' ? evmToTronAddress(evmWallet.address) : evmWallet.address;
    const existing = this.store.chainFeeWallets[chainId];
    const now = new Date().toISOString();
    this.store.chainFeeWallets[chainId] = {
      chainId,
      vmType: chain.vmType,
      address,
      source: 'admin-imported',
      encryptedPrivateKey: encryptSecret(pk),
      encryptedRpcApiKey: existing?.encryptedRpcApiKey ?? null,
      nativeBalance: null,
      lastBalanceCheckAt: null,
      createdAt: now,
    };
    this.pushEvent({
      type: 'ADMIN_ACTION',
      chainId,
      tenantId: 'platform',
      summary: `Imported ${chain.shortName} fee wallet (${address.slice(0, 8)}…${address.slice(-6)})`,
      txHash: deterministicTxHash(`fee-wallet-import:${chainId}:${address}`),
      feeSponsoredUsd: 0,
    });
    this.persistStore();
    return this.buildChainFeeWalletsPublic()[chainId];
  }

  updateChainRpcApiKey(chainId: number, apiKey: string, clear = false): ChainFeeWalletPublic {
    const chain = this.getChain(chainId);
    if (!chain) throw new Error('Chain adapter not found.');
    const existing = this.store.chainFeeWallets[chainId];
    const cleanKey = apiKey.trim();
    this.store.chainFeeWallets[chainId] = {
      chainId,
      vmType: chain.vmType,
      address: existing?.address ?? null,
      source: existing?.source ?? 'admin-generated',
      encryptedPrivateKey: existing?.encryptedPrivateKey ?? null,
      encryptedRpcApiKey: clear || !cleanKey ? null : encryptSecret(cleanKey),
      nativeBalance: existing?.nativeBalance ?? null,
      lastBalanceCheckAt: existing?.lastBalanceCheckAt ?? null,
      createdAt: existing?.createdAt ?? null,
    };
    this.persistStore();
    return this.buildChainFeeWalletsPublic()[chainId];
  }

  deleteChainFeeWallet(chainId: number): ChainFeeWalletPublic {
    const chain = this.getChain(chainId);
    if (!chain) throw new Error('Chain adapter not found.');
    const existing = this.store.chainFeeWallets[chainId];
    if (existing) {
      if (existing.encryptedRpcApiKey) {
        this.store.chainFeeWallets[chainId] = {
          chainId,
          vmType: chain.vmType,
          address: null,
          source: 'admin-generated',
          encryptedPrivateKey: null,
          encryptedRpcApiKey: existing.encryptedRpcApiKey,
          nativeBalance: null,
          lastBalanceCheckAt: null,
          createdAt: null,
        };
      } else {
        delete this.store.chainFeeWallets[chainId];
      }
      this.persistStore();
    }
    return this.buildChainFeeWalletsPublic()[chainId];
  }

  exportChainFeeWalletPrivateKey(chainId: number): { address: string; privateKey: string; vmType: VMType } {
    const existing = this.store.chainFeeWallets[chainId];
    if (!existing?.encryptedPrivateKey || !existing.address) {
      throw new Error('No admin-managed fee wallet key is stored for this chain.');
    }
    return {
      address: existing.address,
      privateKey: decryptSecret(existing.encryptedPrivateKey),
      vmType: existing.vmType,
    };
  }

  async refreshChainFeeWalletBalance(chainId: number): Promise<ChainFeeWalletPublic> {
    const chain = this.getChain(chainId);
    if (!chain) throw new Error('Chain adapter not found.');
    const pub = this.buildChainFeeWalletsPublic()[chainId];
    if (!pub?.address) {
      throw new Error('Create or import a fee wallet for this chain first.');
    }
    if (!isSafeWebhookUrl(chain.rpcUrl)) {
      throw new Error('Blocked unsafe or private RPC URL.');
    }
    const now = new Date().toISOString();
    let balance: number | null = null;
    let usdcBalance: number | null = null;
    let errorMsg: string | undefined;

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5500);
    try {
      if (chain.vmType === 'TRON') {
        const base = chain.rpcUrl.replace(/\/$/, '');
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        const tronKey = this.getEffectiveTronApiKey(chainId);
        if (tronKey) headers['TRON-PRO-API-KEY'] = tronKey;
        const res = await fetch(`${base}/wallet/getaccount`, {
          method: 'POST',
          headers,
          body: JSON.stringify({ address: pub.address, visible: true }),
          signal: controller.signal,
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = (await res.json()) as { balance?: number };
        balance = typeof data?.balance === 'number' ? Number((data.balance / 1e6).toFixed(6)) : 0;
        usdcBalance = await readTronTrc20Balance({
          rpcUrl: chain.rpcUrl,
          contractAddress: chain.usdcAddress,
          ownerAddress: pub.address,
          apiKey: tronKey || null,
        }).catch(() => null);
      } else {
        const candidates = [
          chain.rpcUrl,
          ...(EVM_RPC_FALLBACKS[chainId] || []).filter((u) => u !== chain.rpcUrl),
        ];
        let workingRpc = chain.rpcUrl;
        let lastErr = 'Unexpected RPC response';
        let gotBal = false;

        for (let i = 0; i < candidates.length; i++) {
          const candidateUrl = candidates[i];
          const attemptController = new AbortController();
          const attemptTimer = setTimeout(() => attemptController.abort(), 4500);
          try {
            const res = await fetch(candidateUrl, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                jsonrpc: '2.0',
                id: 1,
                method: 'eth_getBalance',
                params: [pub.address, 'latest'],
              }),
              signal: attemptController.signal,
            });
            if (!res.ok) {
              lastErr = `HTTP ${res.status}`;
              continue;
            }
            const data = (await res.json()) as { result?: string; error?: { message?: string } };
            if (!data?.result) {
              lastErr = data?.error?.message || 'Unexpected RPC response';
              continue;
            }
            if (i > 0) {
              const cidRes = await fetch(candidateUrl, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'eth_chainId', params: [] }),
                signal: attemptController.signal,
              });
              const cidJson = cidRes.ok ? ((await cidRes.json()) as { result?: string }) : null;
              if (!cidJson?.result || Number.parseInt(cidJson.result, 16) !== chainId) {
                lastErr = 'Backup RPC chainId mismatch';
                continue;
              }
            }
            balance = Number(Number(ethers.formatEther(BigInt(data.result))).toFixed(6));
            workingRpc = candidateUrl;
            gotBal = true;
            break;
          } catch (attemptErr) {
            lastErr = attemptErr instanceof Error ? attemptErr.message : 'Balance check failed';
          } finally {
            clearTimeout(attemptTimer);
          }
        }
        if (!gotBal) throw new Error(lastErr);

        usdcBalance = await readEvmErc20Balance({
          rpcUrl: workingRpc,
          chainId,
          tokenAddress: chain.usdcAddress,
          ownerAddress: pub.address,
        }).catch(() => null);
      }
    } catch (err) {
      errorMsg = err instanceof Error ? err.message : 'Balance check failed';
    } finally {
      clearTimeout(timeout);
    }

    const existing = this.store.chainFeeWallets[chainId];
    this.store.chainFeeWallets[chainId] = {
      chainId,
      vmType: chain.vmType,
      address: existing?.address ?? pub.address,
      source: existing?.source ?? 'admin-generated',
      encryptedPrivateKey: existing?.encryptedPrivateKey ?? null,
      encryptedRpcApiKey: existing?.encryptedRpcApiKey ?? null,
      nativeBalance: balance ?? existing?.nativeBalance ?? null,
      usdcBalance: usdcBalance ?? existing?.usdcBalance ?? null,
      lastBalanceCheckAt: now,
      ...(errorMsg ? { balanceError: errorMsg } : {}),
      createdAt: existing?.createdAt ?? null,
    };
    this.persistStore();
    return this.buildChainFeeWalletsPublic()[chainId];
  }

  generateOrImportEscrowSigner(rawPrivateKey?: string): { address: string; source: 'admin-generated' | 'admin-imported' } {
    if (process.env.ESCROW_SIGNER_KEY?.trim()) {
      throw new Error('ESCROW_SIGNER_KEY is locked by server environment variable. Update it in .env instead.');
    }
    const wallet = rawPrivateKey
      ? new ethers.Wallet(this.normalizePrivateKeyHex(rawPrivateKey))
      : ethers.Wallet.createRandom();
    const source = rawPrivateKey ? 'admin-imported' : 'admin-generated';
    this.store.escrowSignerVault = {
      address: wallet.address,
      source,
      encryptedPrivateKey: encryptSecret(wallet.privateKey),
      createdAt: new Date().toISOString(),
    };
    this.store.signerNonces[wallet.address] = this.store.signerNonces[wallet.address] || 1;
    this.persistStore();
    return { address: wallet.address, source };
  }

  getSnapshot(): PlatformSnapshot {
    const rawRelayerKey = process.env.RELAYER_PRIVATE_KEY?.trim() || '';
    const hasEnvRelayerKey = Boolean(rawRelayerKey && /^0x[0-9a-fA-F]{64}$/.test(rawRelayerKey));
    const rawAdminPass = process.env.ADMIN_PASSCODE?.trim() || '';
    const rawTronKey = process.env.TRON_PRO_API_KEY?.trim() || '';
    const activeSigner = this.getActiveEscrowSigner();
    const chainWallets = this.buildChainFeeWalletsPublic();
    const feeWalletEntries = Object.values(chainWallets);
    const relayerFeeWalletCount = feeWalletEntries.filter(
      (w) => w.source === 'admin-generated' || w.source === 'admin-imported'
    ).length;
    const relayerFundedWalletCount = feeWalletEntries.filter(
      (w) => w.hasPrivateKey && typeof w.nativeBalance === 'number' && w.nativeBalance > 0
    ).length;
    const anyRelayerConfigured =
      hasEnvRelayerKey || feeWalletEntries.some((w) => w.hasPrivateKey);
    const anyTronKeyConfigured =
      rawTronKey.length > 0 ||
      feeWalletEntries.some((w) => w.vmType === 'TRON' && w.hasRpcApiKey);
    const chainSymbols = this.store.chains.map((c) => c.nativeSymbol);
    const nativePrices = getCachedNativePrices([...chainSymbols, 'USDC']);

    let totalUserAssetsUsd = 0;
    for (const wallet of this.store.wallets) {
      const chain = this.getChain(wallet.chainId);
      const usdcPrice = nativePrices['USDC']?.usd || 1;
      const nativePrice = chain ? nativePrices[chain.nativeSymbol]?.usd || 0 : 0;
      totalUserAssetsUsd += wallet.usdcBalance * usdcPrice;
      totalUserAssetsUsd += (wallet.nativeBalance || 0) * nativePrice;
      for (const [tokId, bal] of Object.entries(wallet.tokenBalances)) {
        if (!bal) continue;
        const tok = this.store.tokens.find((t) => t.id === tokId);
        const unitPrice = tok?.liquidityPool.initialized ? tok.liquidityPool.priceUsdc : 0;
        totalUserAssetsUsd += bal * unitPrice;
      }
    }

    let totalFundedFeeUsd = 0;
    for (const chain of this.store.chains) {
      const cw = chainWallets[chain.chainId];
      if (!cw?.nativeBalance || cw.nativeBalance <= 0) continue;
      const price = nativePrices[chain.nativeSymbol]?.usd || 0;
      totalFundedFeeUsd += cw.nativeBalance * price;
    }

    const publicTenants: TenantApp[] = this.store.tenants.map((t) => ({
      ...t,
      hasWebhookSecret: Boolean(this.store.tenantWebhookSecrets[t.id]),
    }));

    return {
      chains: this.store.chains,
      tenants: publicTenants,
      apiKeys: this.store.apiKeys.map(({ keyHash: _omit, ...rest }) => rest),
      tokens: this.store.tokens,
      wallets: this.store.wallets,
      escrows: this.store.escrows,
      events: this.store.events,
      webhookDeliveries: this.store.webhookDeliveries,
      smtpConfig: toPublicSmtpConfig(this.store.smtpConfig),
      mailLogs: this.store.mailLogs,
      escrowSignerAddress: activeSigner.wallet.address,
      enterpriseStatus: {
        adminPasscodeViaEnv: rawAdminPass.length > 0,
        adminPasscodeBootstrapped: Boolean(this.store.adminCredHash),
        escrowSignerConfigured: activeSigner.source !== 'temporary',
        escrowSignerSource: activeSigner.source,
        relayerKeyConfigured: anyRelayerConfigured,
        relayerEnvConfigured: hasEnvRelayerKey,
        relayerFeeWalletCount,
        relayerFundedWalletCount,
        tronApiKeyConfigured: anyTronKeyConfigured,
        tronEnvApiKeyConfigured: rawTronKey.length > 0,
        vaultKeyViaEnv: isEncryptionKeyViaEnv(),
        nodeEnv: process.env.NODE_ENV || 'development',
        storePath: STORE_FILE,
      },
      nativePrices,
      totalUserAssetsUsd: Number(totalUserAssetsUsd.toFixed(2)),
      checklistState: this.store.checklistState,
      rpcChecks: this.store.rpcChecks,
      chainWallets,
      automationConfig: this.store.automationConfig,
      alertLogs: this.store.alertLogs,
      lastAutoCheckAt: this.store.lastAutoCheckAt,
      lastAutoBackupAt: this.store.lastAutoBackupAt,
      totalFundedFeeUsd: Number(totalFundedFeeUsd.toFixed(2)),
      compiledContractsReady: isCompiledBundleReady(),
    };
  }

  private pushAlert(alert: Omit<AlertLogRecord, 'id' | 'timestamp'>): AlertLogRecord {
    const rec: AlertLogRecord = {
      id: `alt_${crypto.randomBytes(4).toString('hex')}`,
      ...alert,
      timestamp: new Date().toISOString(),
    };
    this.store.alertLogs = [rec, ...this.store.alertLogs].slice(0, 60);
    return rec;
  }

  updateAutomationConfig(patch: Partial<AutomationConfig>): AutomationConfig {
    const cur = this.store.automationConfig;
    const next: AutomationConfig = {
      enabled: patch.enabled !== undefined ? Boolean(patch.enabled) : cur.enabled,
      balanceCheckIntervalMinutes: Math.max(
        5,
        Math.min(1440, Number(patch.balanceCheckIntervalMinutes ?? cur.balanceCheckIntervalMinutes) || 30)
      ),
      lowBalanceThresholdUsd: Math.max(
        0,
        Number(patch.lowBalanceThresholdUsd ?? cur.lowBalanceThresholdUsd)
      ),
      alertEmail:
        patch.alertEmail !== undefined ? String(patch.alertEmail).trim().slice(0, 160) : cur.alertEmail,
      alertCooldownHours: Math.max(
        1,
        Math.min(168, Number(patch.alertCooldownHours ?? cur.alertCooldownHours) || 6)
      ),
      autoBackupEnabled:
        patch.autoBackupEnabled !== undefined ? Boolean(patch.autoBackupEnabled) : cur.autoBackupEnabled,
      backupIntervalHours: Math.max(
        1,
        Math.min(168, Number(patch.backupIntervalHours ?? cur.backupIntervalHours) || 24)
      ),
      maxLocalBackups: Math.max(
        3,
        Math.min(90, Number(patch.maxLocalBackups ?? cur.maxLocalBackups) || 14)
      ),
      autoSyncSponsorTanks:
        patch.autoSyncSponsorTanks !== undefined
          ? Boolean(patch.autoSyncSponsorTanks)
          : cur.autoSyncSponsorTanks,
    };
    this.store.automationConfig = next;
    this.persistStore();
    return next;
  }

  private getOrCreateTenantWebhookSecret(tenantId: string): string {
    const stored = this.store.tenantWebhookSecrets[tenantId];
    if (stored) {
      try {
        return decryptSecret(stored);
      } catch {
        // Regenerate if unreadable
      }
    }
    const raw = `whsec_${crypto.randomBytes(32).toString('hex')}`;
    const tenant = this.store.tenants.find((t) => t.id === tenantId);
    this.store.tenantWebhookSecrets[tenantId] = encryptSecret(raw);
    if (tenant) {
      tenant.webhookSecretHint = `whsec_...${raw.slice(-6)}`;
      tenant.webhookSecretRotatedAt = new Date().toISOString();
    }
    this.persistStore();
    return raw;
  }

  rotateTenantWebhookSecret(tenantId: string): { rawSecret: string; hint: string; rotatedAt: string } {
    const tenant = this.store.tenants.find((t) => t.id === tenantId);
    if (!tenant) throw new Error('Tenant not found.');
    const raw = `whsec_${crypto.randomBytes(32).toString('hex')}`;
    const rotatedAt = new Date().toISOString();
    this.store.tenantWebhookSecrets[tenantId] = encryptSecret(raw);
    tenant.webhookSecretHint = `whsec_...${raw.slice(-6)}`;
    tenant.webhookSecretRotatedAt = rotatedAt;
    this.persistStore();
    return { rawSecret: raw, hint: tenant.webhookSecretHint, rotatedAt };
  }

  revealTenantWebhookSecret(tenantId: string): { rawSecret: string; hint: string } {
    const tenant = this.store.tenants.find((t) => t.id === tenantId);
    if (!tenant) throw new Error('Tenant not found.');
    const raw = this.getOrCreateTenantWebhookSecret(tenantId);
    return { rawSecret: raw, hint: tenant.webhookSecretHint };
  }

  private assertSafeBackupFilename(filename: string): string {
    const clean = path.basename(filename.trim());
    if (!/^[a-zA-Z0-9._-]+\.json$/.test(clean)) {
      throw new Error('Invalid backup filename.');
    }
    const full = path.resolve(BACKUPS_DIR, clean);
    if (!full.startsWith(BACKUPS_DIR + path.sep)) {
      throw new Error('Invalid backup path.');
    }
    return full;
  }

  listBackups(): BackupFileInfo[] {
    try {
      if (!fs.existsSync(BACKUPS_DIR)) return [];
      const files = fs.readdirSync(BACKUPS_DIR).filter((f) => f.endsWith('.json'));
      const infos: BackupFileInfo[] = [];
      for (const f of files) {
        const full = path.join(BACKUPS_DIR, f);
        const stat = fs.statSync(full);
        const kind: BackupFileInfo['kind'] = f.includes('pre-restore')
          ? 'pre-restore'
          : f.includes('-auto-')
            ? 'auto'
            : 'manual';
        infos.push({
          filename: f,
          sizeBytes: stat.size,
          createdAt: stat.mtime.toISOString(),
          kind,
        });
      }
      return infos.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
    } catch {
      return [];
    }
  }

  createLocalBackup(kind: 'auto' | 'manual' | 'pre-restore' = 'manual'): BackupFileInfo {
    if (!fs.existsSync(BACKUPS_DIR)) {
      fs.mkdirSync(BACKUPS_DIR, { recursive: true });
    }
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const filename = `arzrail-${kind}-${stamp}.json`;
    const fullPath = path.join(BACKUPS_DIR, filename);
    const payload = this.getSanitizedBackup();
    const raw = JSON.stringify(payload, null, 2);
    fs.writeFileSync(fullPath, raw, { encoding: 'utf8', mode: 0o600 });

    // Prune older backups past retention limit
    const all = this.listBackups();
    const limit = Math.max(3, this.store.automationConfig.maxLocalBackups || 14);
    for (const old of all.slice(limit)) {
      try {
        fs.unlinkSync(path.join(BACKUPS_DIR, old.filename));
      } catch {
        // Ignore prune warning
      }
    }

    if (kind === 'auto') {
      this.store.lastAutoBackupAt = new Date().toISOString();
    }
    this.pushAlert({
      kind: 'backup-ok',
      message: `Saved ${kind} backup (${filename})`,
      emailed: false,
    });
    this.persistStore();

    const stat = fs.statSync(fullPath);
    return {
      filename,
      sizeBytes: stat.size,
      createdAt: stat.mtime.toISOString(),
      kind,
    };
  }

  readBackupFile(filename: string): string {
    const fullPath = this.assertSafeBackupFilename(filename);
    if (!fs.existsSync(fullPath)) {
      throw new Error('Backup file not found.');
    }
    return fs.readFileSync(fullPath, 'utf8');
  }

  deleteBackupFile(filename: string): void {
    const fullPath = this.assertSafeBackupFilename(filename);
    if (!fs.existsSync(fullPath)) {
      throw new Error('Backup file not found.');
    }
    fs.unlinkSync(fullPath);
  }

  restoreFromBackupData(input: unknown): { preRestoreFile: string } {
    if (!input || typeof input !== 'object') {
      throw new Error('Invalid backup JSON payload.');
    }
    const envelope = input as { data?: Partial<PlatformSnapshot> };
    const snap = envelope.data && typeof envelope.data === 'object' ? envelope.data : (input as Partial<PlatformSnapshot>);
    if (!Array.isArray(snap.chains) || !Array.isArray(snap.tenants) || !Array.isArray(snap.tokens)) {
      throw new Error('Backup file is missing required chains, tenants, or tokens arrays.');
    }

    const safety = this.createLocalBackup('pre-restore');

    this.store.chains = snap.chains;
    this.store.tenants = snap.tenants;
    this.store.tokens = snap.tokens;
    if (Array.isArray(snap.wallets)) this.store.wallets = snap.wallets;
    if (Array.isArray(snap.escrows)) this.store.escrows = snap.escrows;
    if (Array.isArray(snap.events)) this.store.events = snap.events;
    if (snap.checklistState && typeof snap.checklistState === 'object') {
      this.store.checklistState = snap.checklistState;
    }
    if (snap.rpcChecks && typeof snap.rpcChecks === 'object') {
      this.store.rpcChecks = snap.rpcChecks;
    }
    if (snap.automationConfig && typeof snap.automationConfig === 'object') {
      this.store.automationConfig = { ...DEFAULT_AUTOMATION_CONFIG, ...snap.automationConfig };
    }
    // Preserve adminCredHash, encrypted vault secrets, and API key hashes intentionally
    this.persistStore();
    return { preRestoreFile: safety.filename };
  }

  syncSponsorTanksToWallets(): { totalFundedFeeUsd: number; updatedTenants: number } {
    const chainWallets = this.buildChainFeeWalletsPublic();
    const nativePrices = getCachedNativePrices([...this.store.chains.map((c) => c.nativeSymbol), 'USDC']);
    let totalFundedFeeUsd = 0;
    for (const chain of this.store.chains) {
      const cw = chainWallets[chain.chainId];
      if (!cw?.nativeBalance || cw.nativeBalance <= 0) continue;
      const price = nativePrices[chain.nativeSymbol]?.usd || 0;
      totalFundedFeeUsd += cw.nativeBalance * price;
    }
    const roundedTotal = Number(totalFundedFeeUsd.toFixed(2));
    let updatedTenants = 0;
    if (this.store.tenants.length > 0 && roundedTotal > 0) {
      const perTenantCap = Number((roundedTotal / this.store.tenants.length).toFixed(2));
      for (const tenant of this.store.tenants) {
        if (tenant.sponsorPolicy.tankBalanceUsd > perTenantCap) {
          tenant.sponsorPolicy.tankBalanceUsd = perTenantCap;
          updatedTenants += 1;
        }
      }
    }
    this.pushAlert({
      kind: 'tank-sync',
      message: `Synced Sponsor Tanks against $${roundedTotal.toFixed(2)} in funded Fee Wallets (${updatedTenants} tenant cap${updatedTenants === 1 ? '' : 's'} adjusted).`,
      emailed: false,
    });
    this.persistStore();
    return { totalFundedFeeUsd: roundedTotal, updatedTenants };
  }

  async deployPlatformContractsForChain(chainId: number): Promise<DeployContractsResult> {
    const chain = this.getChain(chainId);
    if (!chain) throw new Error('Chain adapter not found.');
    const pk = this.getEffectiveRelayerKey(chainId);
    if (!pk) {
      throw new Error(`Create or import a ${chain.shortName} Fee Wallet first so the server has a wallet to deploy from.`);
    }
    if (!isSafeWebhookUrl(chain.rpcUrl)) {
      throw new Error('Blocked unsafe or private RPC URL.');
    }

    if (chain.vmType === 'TRON') {
      const tronKey = this.getEffectiveTronApiKey(chainId);
      const deployed = await deployTronContract({
        rpcUrl: chain.rpcUrl,
        privateKey: pk,
        apiKey: tronKey || null,
        contractName: 'TronTokenFactory',
      });
      chain.factoryAddress = deployed.contractAddress;

      const ping = await this.pingChainRpc(chainId).catch(() => undefined);
      await this.refreshChainFeeWalletBalance(chainId).catch(() => undefined);

      this.pushEvent({
        type: 'ADMIN_ACTION',
        chainId,
        tenantId: 'platform',
        summary: `Deployed TronTokenFactory on ${chain.shortName} (${deployed.feeTrx} TRX fee)`,
        txHash: deployed.txHash,
        feeSponsoredUsd: 0,
        executionMode: 'on-chain',
      });
      this.pushAlert({
        kind: 'contract-deploy',
        chainId,
        message: `Deployed & bound TronTokenFactory on ${chain.shortName} (${deployed.contractAddress.slice(0, 8)}…)`,
        emailed: false,
      });
      this.persistStore();

      return {
        chainId,
        vmType: 'TRON',
        factoryAddress: deployed.contractAddress,
        escrowRouterAddress: chain.escrowRouterAddress,
        relayerVaultAddress: chain.relayerVaultAddress,
        deployerAddress: deployed.deployerAddress,
        txHashes: {
          factory: deployed.txHash,
          escrow: '',
          relayer: '',
        },
        gasCostNative: deployed.feeTrx,
        nativeSymbol: chain.nativeSymbol,
        ping,
      };
    }

    const deployed = await deployEvmPlatformSuite({
      rpcUrl: chain.rpcUrl,
      privateKey: pk,
      chainId,
      nativeSymbol: chain.nativeSymbol,
    });

    chain.factoryAddress = deployed.factoryAddress;
    chain.escrowRouterAddress = deployed.escrowRouterAddress;
    chain.relayerVaultAddress = deployed.relayerVaultAddress;

    // Auto-bind the platform approval stamp (escrow signer) for every existing tenant on-chain
    const signerAddress = this.getActiveEscrowSigner().wallet.address;
    let escrowBoundTenants = 0;
    for (const tenant of this.store.tenants) {
      try {
        await bindEscrowTenantSignerOnChain({
          rpcUrl: chain.rpcUrl,
          privateKey: pk,
          chainId,
          escrowRouterAddress: deployed.escrowRouterAddress,
          tenantId: tenant.id,
          signerAddress,
        });
        escrowBoundTenants += 1;
      } catch {
        // Non-blocking: admin can bind individual tenants later from Tenants & Relayer
      }
    }

    const ping = await this.pingChainRpc(chainId).catch(() => undefined);
    await this.refreshChainFeeWalletBalance(chainId).catch(() => undefined);

    this.pushEvent({
      type: 'ADMIN_ACTION',
      chainId,
      tenantId: 'platform',
      summary: `Deployed Factory, Escrow & Relayer contracts on ${chain.shortName} (${deployed.gasCostNative} ${chain.nativeSymbol} gas${escrowBoundTenants > 0 ? `, bound ${escrowBoundTenants} tenant signer(s)` : ''})`,
      txHash: deployed.txHashes.factory,
      feeSponsoredUsd: 0,
      executionMode: 'on-chain',
    });
    this.pushAlert({
      kind: 'contract-deploy',
      chainId,
      message: `Deployed & bound platform contracts on ${chain.shortName} (Factory ${deployed.factoryAddress.slice(0, 8)}…)`,
      emailed: false,
    });
    this.persistStore();

    return {
      chainId,
      vmType: 'EVM',
      factoryAddress: deployed.factoryAddress,
      escrowRouterAddress: deployed.escrowRouterAddress,
      relayerVaultAddress: deployed.relayerVaultAddress,
      deployerAddress: deployed.deployerAddress,
      txHashes: deployed.txHashes,
      gasCostNative: deployed.gasCostNative,
      nativeSymbol: chain.nativeSymbol,
      escrowBoundTenants,
      ping,
    };
  }

  async deployTokenViaFeeWallet(input: {
    tenantId: string;
    chainId: number;
    name: string;
    symbol: string;
    decimals: number;
    initialSupply: number;
    maxSupply: number;
    mintable: boolean;
  }): Promise<DeployedToken> {
    const chain = this.getChain(input.chainId);
    if (!chain) throw new Error('Chain adapter not found.');
    const pk = this.getEffectiveRelayerKey(input.chainId);
    if (!pk) {
      throw new Error(`Create a ${chain.shortName} Fee Wallet and deposit a small gas balance first.`);
    }
    if (!isSafeWebhookUrl(chain.rpcUrl)) {
      throw new Error('Blocked unsafe or private RPC URL.');
    }

    if (chain.vmType === 'TRON') {
      const tronKey = this.getEffectiveTronApiKey(input.chainId);
      const res = await deployTronTokenDirect({
        rpcUrl: chain.rpcUrl,
        privateKey: pk,
        apiKey: tronKey || null,
        name: input.name.trim(),
        symbol: input.symbol.trim().toUpperCase(),
        decimals: Number(input.decimals) || 6,
        initialSupply: Number(input.initialSupply),
        maxSupply: Number(input.maxSupply || 0),
        tenantId: input.tenantId,
      });

      await this.refreshChainFeeWalletBalance(input.chainId).catch(() => undefined);

      return this.deployToken({
        tenantId: input.tenantId,
        chainId: input.chainId,
        name: input.name,
        symbol: input.symbol,
        decimals: Number(input.decimals) || 6,
        initialSupply: input.initialSupply,
        maxSupply: input.maxSupply,
        mintable: input.mintable,
        contractAddress: res.contractAddress,
        txHash: res.txHash,
        deployerAddress: res.deployerAddress,
        deploymentMode: chain.role === 'Testnet' ? 'live-testnet' : 'live-mainnet',
      });
    }

    const res = await deployEvmTokenViaFactory({
      rpcUrl: chain.rpcUrl,
      privateKey: pk,
      chainId: input.chainId,
      nativeSymbol: chain.nativeSymbol,
      factoryAddress: chain.factoryAddress,
      name: input.name.trim(),
      symbol: input.symbol.trim().toUpperCase(),
      decimals: Number(input.decimals) || 18,
      initialSupply: Number(input.initialSupply),
      maxSupply: Number(input.maxSupply || 0),
      tenantId: input.tenantId,
    });

    await this.refreshChainFeeWalletBalance(input.chainId).catch(() => undefined);

    return this.deployToken({
      tenantId: input.tenantId,
      chainId: input.chainId,
      name: input.name,
      symbol: input.symbol,
      decimals: input.decimals,
      initialSupply: input.initialSupply,
      maxSupply: input.maxSupply,
      mintable: input.mintable,
      contractAddress: res.contractAddress,
      txHash: res.txHash,
      deployerAddress: res.deployerAddress,
      deploymentMode: chain.role === 'Testnet' ? 'live-testnet' : 'live-mainnet',
    });
  }

  async fundUniswapPoolViaFeeWallet(input: {
    tokenId: string;
    usdcReserve: number;
    tokenReserve: number;
    feeTierBps: 500 | 3000 | 10000;
  }): Promise<{ token: DeployedToken; result: OnChainPoolResult }> {
    const token = this.store.tokens.find((t) => t.id === input.tokenId);
    if (!token) throw new Error('Token not found.');
    const chain = this.getChain(token.chainId);
    if (!chain) throw new Error('Chain adapter not found.');
    if (chain.vmType !== 'EVM') {
      throw new Error('Automated on-chain Uniswap V3 pool funding is available for EVM chains. For TRON SunSwap, use the SunSwap link.');
    }
    const pk = this.getEffectiveRelayerKey(token.chainId);
    if (!pk) {
      throw new Error(`Create a ${chain.shortName} Fee Wallet and deposit ${chain.nativeSymbol} + USDC first.`);
    }
    if (!isSafeWebhookUrl(chain.rpcUrl)) {
      throw new Error('Blocked unsafe or private RPC URL.');
    }
    const usdc = Number(input.usdcReserve);
    const tokAmt = Number(input.tokenReserve);
    if (!Number.isFinite(usdc) || usdc <= 0 || !Number.isFinite(tokAmt) || tokAmt <= 0) {
      throw new Error('Pool reserves must be positive numbers.');
    }

    const res = await createAndFundUniswapV3Pool({
      rpcUrl: chain.rpcUrl,
      privateKey: pk,
      chainId: token.chainId,
      nativeSymbol: chain.nativeSymbol,
      tokenAddress: token.contractAddress,
      tokenDecimals: token.decimals,
      usdcAddress: chain.usdcAddress,
      usdcReserve: usdc,
      tokenReserve: tokAmt,
      feeTierBps: input.feeTierBps,
    });

    token.liquidityPool = {
      initialized: true,
      dex: 'Uniswap V3',
      poolAddress: res.poolAddress,
      feeTierBps: input.feeTierBps,
      usdcReserve: (token.liquidityPool.initialized ? token.liquidityPool.usdcReserve : 0) + usdc,
      tokenReserve: (token.liquidityPool.initialized ? token.liquidityPool.tokenReserve : 0) + tokAmt,
      priceUsdc: Number((usdc / tokAmt).toFixed(6)),
    };

    this.pushEvent({
      type: 'LP_FUNDED',
      chainId: token.chainId,
      tenantId: token.tenantId,
      summary: `Funded real Uniswap V3 pool for ${token.symbol}/USDC (+$${usdc.toLocaleString()} USDC / +${tokAmt.toLocaleString()} ${token.symbol}${res.positionTokenId ? `, NFT #${res.positionTokenId}` : ''})`,
      txHash: res.txHash,
      feeSponsoredUsd: 0,
      executionMode: 'on-chain',
    });
    this.persistStore();
    await this.refreshChainFeeWalletBalance(token.chainId).catch(() => undefined);

    return {
      token,
      result: {
        ...res,
        nativeSymbol: chain.nativeSymbol,
        usdcReserve: usdc,
        tokenReserve: tokAmt,
        feeTierBps: input.feeTierBps,
      },
    };
  }

  async executeLiveTokenAction(
    tokenId: string,
    action:
      | { type: 'pause' }
      | { type: 'unpause' }
      | { type: 'mint'; amount: number }
      | { type: 'burn'; amount: number }
  ): Promise<{ token: DeployedToken; result: OnChainTokenActionResult }> {
    const token = this.store.tokens.find((t) => t.id === tokenId);
    if (!token) throw new Error('Token not found.');
    const chain = this.getChain(token.chainId);
    if (!chain) throw new Error('Chain adapter not found.');
    const pk = this.getEffectiveRelayerKey(token.chainId);
    if (!pk) {
      throw new Error(`No Fee Wallet configured for ${chain.shortName} to sign this on-chain action.`);
    }
    if (!isSafeWebhookUrl(chain.rpcUrl)) {
      throw new Error('Blocked unsafe or private RPC URL.');
    }

    if (action.type === 'mint') {
      if (!token.mintable) throw new Error(`${token.symbol} has fixed supply and minting is disabled.`);
      const amt = Number(action.amount);
      if (!Number.isFinite(amt) || amt <= 0) throw new Error('Mint amount must be positive.');
      if (token.maxSupply > 0 && token.circulatingSupply + amt > token.maxSupply) {
        throw new Error(`Mint exceeds max supply cap of ${token.maxSupply.toLocaleString()} ${token.symbol}.`);
      }
    } else if (action.type === 'burn') {
      if (chain.vmType === 'TRON') {
        throw new Error('Burn is not implemented on ChainRailTRC20. Use Pause or Mint on TRON.');
      }
      const amt = Number(action.amount);
      if (!Number.isFinite(amt) || amt <= 0 || amt > token.circulatingSupply) {
        throw new Error('Invalid burn amount.');
      }
    }

    let txHash: string;
    let feeDisplay: string | undefined;

    if (chain.vmType === 'TRON') {
      const tronKey = this.getEffectiveTronApiKey(token.chainId);
      const res = await executeTronTokenAdminCall({
        rpcUrl: chain.rpcUrl,
        privateKey: pk,
        apiKey: tronKey || null,
        contractAddress: token.contractAddress,
        action:
          action.type === 'mint'
            ? { type: 'mint', amount: Number(action.amount), decimals: token.decimals }
            : { type: action.type as 'pause' | 'unpause' },
      });
      txHash = res.txHash;
      feeDisplay = `${res.feeTrx} TRX`;
    } else {
      const res = await executeEvmTokenAdminOnChain({
        rpcUrl: chain.rpcUrl,
        privateKey: pk,
        chainId: token.chainId,
        nativeSymbol: chain.nativeSymbol,
        contractAddress: token.contractAddress,
        decimals: token.decimals,
        action,
      });
      txHash = res.txHash;
    }

    if (action.type === 'pause') token.paused = true;
    else if (action.type === 'unpause') token.paused = false;
    else if (action.type === 'mint') token.circulatingSupply += Number(action.amount);
    else if (action.type === 'burn') token.circulatingSupply -= Number(action.amount);

    this.pushEvent({
      type: 'ADMIN_ACTION',
      chainId: token.chainId,
      tenantId: token.tenantId,
      summary: `Executed on-chain ${action.type}${'amount' in action ? ` (${Number(action.amount).toLocaleString()} ${token.symbol})` : ''} on ${token.chainName}`,
      txHash,
      feeSponsoredUsd: 0,
      executionMode: 'on-chain',
    });
    this.persistStore();
    await this.refreshChainFeeWalletBalance(token.chainId).catch(() => undefined);

    return {
      token,
      result: {
        txHash,
        action: action.type,
        amount: 'amount' in action ? Number(action.amount) : undefined,
        feeDisplay,
      },
    };
  }

  async bindEscrowSignerOnChain(tenantId: string, chainId?: number): Promise<OnChainEscrowBindResult> {
    const tenant = this.store.tenants.find((t) => t.id === tenantId);
    if (!tenant) throw new Error('Tenant not found.');
    const targetChainId = chainId || tenant.defaultChainId;
    const chain = this.getChain(targetChainId);
    if (!chain) throw new Error('Chain adapter not found.');
    if (chain.vmType !== 'EVM') {
      throw new Error('On-chain EscrowSettlementRouter binding applies to EVM chains.');
    }
    const pk = this.getEffectiveRelayerKey(targetChainId);
    if (!pk) {
      throw new Error(`Create and fund a ${chain.shortName} Fee Wallet first.`);
    }
    if (!isSafeWebhookUrl(chain.rpcUrl)) {
      throw new Error('Blocked unsafe or private RPC URL.');
    }

    const signerAddress = this.getActiveEscrowSigner().wallet.address;
    const res = await bindEscrowTenantSignerOnChain({
      rpcUrl: chain.rpcUrl,
      privateKey: pk,
      chainId: targetChainId,
      escrowRouterAddress: chain.escrowRouterAddress,
      tenantId: tenant.id,
      signerAddress,
    });

    this.pushEvent({
      type: 'ADMIN_ACTION',
      chainId: targetChainId,
      tenantId: tenant.id,
      summary: `Bound Escrow signer (${signerAddress.slice(0, 8)}…) on-chain for ${tenant.name} on ${chain.shortName}`,
      txHash: res.txHash,
      feeSponsoredUsd: 0,
      executionMode: 'on-chain',
    });
    this.persistStore();
    await this.refreshChainFeeWalletBalance(targetChainId).catch(() => undefined);

    return {
      tenantId: tenant.id,
      chainId: targetChainId,
      txHash: res.txHash,
      signerAddress,
    };
  }

  async fundRelayerTankOnChain(
    tenantId: string,
    chainId: number,
    amountNative: number
  ): Promise<OnChainTankFundResult> {
    const tenant = this.store.tenants.find((t) => t.id === tenantId);
    if (!tenant) throw new Error('Tenant not found.');
    const chain = this.getChain(chainId);
    if (!chain) throw new Error('Chain adapter not found.');
    if (chain.vmType !== 'EVM') {
      throw new Error('Direct SponsorRelayerVault funding applies to EVM chains. On TRON, stake TRX in your Fee Wallet for Energy.');
    }
    const amt = Number(amountNative);
    if (!Number.isFinite(amt) || amt <= 0) {
      throw new Error(`Enter a positive ${chain.nativeSymbol} amount.`);
    }
    const pk = this.getEffectiveRelayerKey(chainId);
    if (!pk) {
      throw new Error(`Create and fund a ${chain.shortName} Fee Wallet first.`);
    }
    if (!isSafeWebhookUrl(chain.rpcUrl)) {
      throw new Error('Blocked unsafe or private RPC URL.');
    }

    const res = await fundRelayerTenantTankOnChain({
      rpcUrl: chain.rpcUrl,
      privateKey: pk,
      chainId,
      nativeSymbol: chain.nativeSymbol,
      relayerVaultAddress: chain.relayerVaultAddress,
      tenantId: tenant.id,
      amountNative: amt,
    });

    const nativePrice = getCachedNativePrices([chain.nativeSymbol])[chain.nativeSymbol.toUpperCase()]?.usd || 0;
    const usdEquiv = nativePrice > 0 ? Number((amt * nativePrice).toFixed(2)) : 0;
    if (usdEquiv > 0) {
      tenant.sponsorPolicy.tankBalanceUsd = Number(
        (tenant.sponsorPolicy.tankBalanceUsd + usdEquiv).toFixed(2)
      );
    }

    this.pushEvent({
      type: 'ADMIN_ACTION',
      chainId,
      tenantId: tenant.id,
      summary: `Deposited ${amt} ${chain.nativeSymbol}${usdEquiv > 0 ? ` (~$${usdEquiv})` : ''} on-chain into SponsorRelayerVault for ${tenant.name}`,
      txHash: res.txHash,
      feeSponsoredUsd: 0,
      executionMode: 'on-chain',
    });
    this.persistStore();
    await this.refreshChainFeeWalletBalance(chainId).catch(() => undefined);

    return {
      chainId,
      tenantId: tenant.id,
      txHash: res.txHash,
      amountNative: res.amountNative,
      nativeSymbol: chain.nativeSymbol,
      tankBalanceNative: res.tankBalanceNative,
    };
  }

  private async maybeSendAlertEmail(alertKey: string, subject: string, bodyText: string): Promise<boolean> {
    const cfg = this.store.automationConfig;
    const to = cfg.alertEmail.trim();
    if (!to || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) return false;

    const cooldownMs = Math.max(1, cfg.alertCooldownHours) * 60 * 60 * 1000;
    const lastSent = this.lastAlertSentAt.get(alertKey) || 0;
    if (Date.now() - lastSent < cooldownMs) return false;

    const { config: smtp } = resolveEffectiveSmtp(this.store.smtpConfig);
    if (!smtp.enabled || !smtp.host) return false;

    const escapeHtml = (s: string) =>
      s
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');

    const result = await sendMailViaSmtp(this.store.smtpConfig, {
      to,
      subject,
      kind: 'test',
      text: bodyText,
      html: `<div style="font-family:Inter,Arial,sans-serif;max-width:560px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:12px;"><h2 style="margin:0 0 12px;color:#0f172a;font-size:18px;">${escapeHtml(subject)}</h2><p style="margin:0;color:#334155;font-size:14px;line-height:1.6;">${escapeHtml(bodyText).replace(/\n/g, '<br/>')}</p></div>`,
    });
    this.store.mailLogs = [result, ...this.store.mailLogs].slice(0, 60);
    if (result.status === 'sent') {
      this.lastAlertSentAt.set(alertKey, Date.now());
      return true;
    }
    return false;
  }

  async runAutomationCycle(opts: { force?: boolean; triggerBackup?: boolean } = {}): Promise<{
    checkedChains: number;
    alertsCreated: number;
    backupCreated: boolean;
  }> {
    const cfg = this.store.automationConfig;
    if (!opts.force && !cfg.enabled) {
      return { checkedChains: 0, alertsCreated: 0, backupCreated: false };
    }

    const activeChains = this.store.chains.filter((c) => c.status === 'active');
    let alertsCreated = 0;

    // 1. Refresh prices so low-balance USD threshold is accurate
    await this.refreshMarketPrices().catch(() => undefined);
    const nativePrices = getCachedNativePrices([...this.store.chains.map((c) => c.nativeSymbol), 'USDC']);

    // 2. Ping active RPCs & check funded fee wallets
    for (const chain of activeChains) {
      const ping = await this.pingChainRpc(chain.chainId).catch(() => null);
      if (ping && !ping.ok) {
        const emailed = await this.maybeSendAlertEmail(
          `rpc-down:${chain.chainId}`,
          `ArzRail Alert: ${chain.shortName} RPC unreachable`,
          `Your ${chain.name} RPC endpoint (${chain.rpcUrl}) failed its automated health check.\nError: ${ping.error || 'Timeout'}\nChecked at: ${ping.checkedAt}`
        );
        this.pushAlert({
          kind: 'rpc-down',
          chainId: chain.chainId,
          message: `${chain.shortName} RPC unreachable: ${ping.error || 'Timeout'}`,
          emailed,
        });
        alertsCreated += 1;
      }

      const cw = this.buildChainFeeWalletsPublic()[chain.chainId];
      if (cw?.address && cw.hasPrivateKey) {
        const updated = await this.refreshChainFeeWalletBalance(chain.chainId).catch(() => null);
        if (updated && updated.nativeBalance !== null && cfg.lowBalanceThresholdUsd > 0) {
          const price = nativePrices[chain.nativeSymbol]?.usd || 0;
          const usdValue = updated.nativeBalance * price;
          if (price > 0 && usdValue < cfg.lowBalanceThresholdUsd) {
            const emailed = await this.maybeSendAlertEmail(
              `low-gas:${chain.chainId}`,
              `ArzRail Alert: Low ${chain.nativeSymbol} Fee Wallet on ${chain.shortName}`,
              `Your ${chain.shortName} Fee Wallet (${updated.address}) has ${updated.nativeBalance.toFixed(4)} ${chain.nativeSymbol} (~$${usdValue.toFixed(2)}), which is below your $${cfg.lowBalanceThresholdUsd.toFixed(2)} alert threshold.\nTop it up via Chains & Adapters → Deposit QR to keep user transactions free.`
            );
            this.pushAlert({
              kind: 'low-gas',
              chainId: chain.chainId,
              message: `${chain.shortName} Fee Wallet low: ${updated.nativeBalance.toFixed(4)} ${chain.nativeSymbol} (~$${usdValue.toFixed(2)})`,
              emailed,
            });
            alertsCreated += 1;
          }
        }
      }
    }

    // 3. Optional Sponsor Tank auto-sync
    if (cfg.autoSyncSponsorTanks) {
      this.syncSponsorTanksToWallets();
    }

    // 4. Optional scheduled backup
    let backupCreated = false;
    const backupDue =
      opts.triggerBackup ||
      (cfg.autoBackupEnabled &&
        (!this.store.lastAutoBackupAt ||
          Date.now() - new Date(this.store.lastAutoBackupAt).getTime() >=
            cfg.backupIntervalHours * 60 * 60 * 1000));
    if (backupDue) {
      try {
        this.createLocalBackup('auto');
        backupCreated = true;
      } catch (err) {
        this.pushAlert({
          kind: 'backup-fail',
          message: `Auto-backup failed: ${err instanceof Error ? err.message : 'Unknown error'}`,
          emailed: false,
        });
        alertsCreated += 1;
      }
    }

    this.store.lastAutoCheckAt = new Date().toISOString();
    this.persistStore();
    return { checkedChains: activeChains.length, alertsCreated, backupCreated };
  }

  updateChecklistItem(itemId: string, checked: boolean, note?: string): Record<string, ChecklistItemState> {
    const cleanId = itemId.trim().slice(0, 80);
    if (!cleanId || !/^[a-z0-9._-]+$/i.test(cleanId)) {
      throw new Error('Invalid checklist item identifier.');
    }
    const existing = this.store.checklistState[cleanId];
    const cleanNote =
      note !== undefined ? String(note).trim().slice(0, 500) : existing?.note;
    this.store.checklistState[cleanId] = {
      checked: Boolean(checked),
      ...(cleanNote ? { note: cleanNote } : {}),
      updatedAt: new Date().toISOString(),
    };
    this.persistStore();
    return this.store.checklistState;
  }

  resetChecklistManual(): Record<string, ChecklistItemState> {
    const preserved: Record<string, ChecklistItemState> = {};
    for (const [key, val] of Object.entries(this.store.checklistState)) {
      if (key.startsWith('econ-')) {
        preserved[key] = val;
      }
    }
    this.store.checklistState = preserved;
    this.persistStore();
    return this.store.checklistState;
  }

  getSanitizedBackup() {
    const snapshot = this.getSnapshot();
    return {
      schemaVersion: 1,
      exportedAt: new Date().toISOString(),
      platform: 'ArzRail',
      notice:
        'Sanitized operational backup (excludes ADMIN_PASSCODE hash, SMTP password, API key hashes, encrypted fee wallet private keys, encrypted RPC API keys, and server env keys).',
      data: snapshot,
    };
  }

  resolveTenantByHost(hostHeader?: string): TenantApp | null {
    const incomingHost = extractHostname(hostHeader);
    if (!incomingHost) return null;
    for (const tenant of this.store.tenants) {
      if (!tenant.walletUrl) continue;
      try {
        const tenantHost = new URL(tenant.walletUrl).hostname.toLowerCase();
        if (tenantHost === incomingHost) {
          return tenant;
        }
      } catch {
        // Ignore malformed persisted URL
      }
    }
    return null;
  }

  getPublicPortalSnapshot(matchedTenantId?: string | null) {
    const smtp = toPublicSmtpConfig(this.store.smtpConfig);
    const scopedTenant = matchedTenantId
      ? this.store.tenants.find((t) => t.id === matchedTenantId) || null
      : null;

    const tenants = scopedTenant ? [scopedTenant] : this.store.tenants;
    const tokens = scopedTenant
      ? this.store.tokens.filter((tok) => tok.tenantId === scopedTenant.id)
      : this.store.tokens;
    const events = scopedTenant
      ? this.store.events.filter((ev) => ev.tenantId === scopedTenant.id).slice(0, 20)
      : this.store.events.slice(0, 20);

    return {
      chains: this.store.chains,
      tenants,
      tokens,
      wallets: [] as SmartWalletAccount[],
      events,
      mailEnabled: smtp.enabled && Boolean(smtp.host),
      matchedTenantId: scopedTenant ? scopedTenant.id : null,
    };
  }

  verifyTenantApiKey(rawKey: string, requiredScope?: string): TenantApp | null {
    const candidateHash = hashApiKey(rawKey);
    const match = this.store.apiKeys.find((k) => !k.revoked && k.keyHash === candidateHash);
    if (!match) return null;
    if (requiredScope && !match.scopes.includes(requiredScope)) return null;
    const tenant = this.store.tenants.find((t) => t.id === match.tenantId);
    if (!tenant) return null;
    match.lastUsedAt = new Date().toISOString();
    this.persistStore();
    return tenant;
  }

  private pushEvent(event: Omit<LedgerEvent, 'id' | 'timestamp'>): LedgerEvent {
    const full: LedgerEvent = {
      ...event,
      id: `evt_${crypto.randomBytes(4).toString('hex')}`,
      timestamp: new Date().toISOString(),
    };
    this.store.events = [full, ...this.store.events].slice(0, 100);
    return full;
  }

  private pushMailLog(record: MailDeliveryRecord): void {
    this.store.mailLogs = [record, ...this.store.mailLogs].slice(0, 60);
    this.persistStore();
  }

  updateSmtpConfig(input: Partial<StoredSmtpConfig> & { clearPassword?: boolean }): ReturnType<typeof toPublicSmtpConfig> {
    const current = resolveEffectiveSmtp(this.store.smtpConfig).config;
    const clearPassword = Boolean(input.clearPassword);
    const hasNewPass = typeof input.pass === 'string' && input.pass.length > 0;
    const next: StoredSmtpConfig = {
      enabled: input.enabled !== undefined ? Boolean(input.enabled) : current.enabled,
      host: input.host !== undefined ? input.host.trim() : current.host,
      port: input.port !== undefined ? Math.min(65535, Math.max(1, Number(input.port) || 587)) : current.port,
      secure: input.secure !== undefined ? Boolean(input.secure) : current.secure,
      user: input.user !== undefined ? input.user.trim() : current.user,
      pass: clearPassword
        ? ''
        : hasNewPass
          ? input.pass!
          : this.store.smtpConfig?.pass || '',
      passCleared: clearPassword ? true : hasNewPass ? false : this.store.smtpConfig?.passCleared,
      fromName: input.fromName !== undefined ? input.fromName.trim() : current.fromName,
      fromEmail: input.fromEmail !== undefined ? input.fromEmail.trim() : current.fromEmail,
      rejectUnauthorized:
        input.rejectUnauthorized !== undefined ? Boolean(input.rejectUnauthorized) : current.rejectUnauthorized,
    };

    if (next.enabled && !next.host) {
      throw new Error('SMTP host is required when mail delivery is enabled.');
    }

    this.store.smtpConfig = next;
    this.pushEvent({
      type: 'ADMIN_ACTION',
      chainId: 137,
      tenantId: 'platform',
      summary: `Updated SMTP / Docker Mailserver settings (${next.host || 'unconfigured'}:${next.port}, ${next.enabled ? 'enabled' : 'disabled'})`,
      txHash: deterministicTxHash(`smtp:${next.host}:${next.port}`),
      feeSponsoredUsd: 0,
    });
    this.persistStore();
    return toPublicSmtpConfig(this.store.smtpConfig);
  }

  async verifySmtp() {
    return verifySmtpConnection(this.store.smtpConfig);
  }

  async sendTestMail(recipientEmail: string): Promise<MailDeliveryRecord> {
    const cleanTo = recipientEmail.trim();
    if (!cleanTo || !cleanTo.includes('@')) {
      throw new Error('A valid recipient email address is required.');
    }
    const record = await sendMailViaSmtp(this.store.smtpConfig, {
      to: cleanTo,
      subject: 'ArzRail SMTP & Docker Mailserver Test',
      text: `This is a live SMTP verification email from your ArzRail instance (${new Date().toISOString()}).`,
      html: `<div style="font-family:sans-serif;padding:20px;border:1px solid #e2e8f0;border-radius:10px;max-width:480px">
        <h2 style="margin:0 0 8px;font-size:18px;color:#0f172a">ArzRail Mail Delivery Verified</h2>
        <p style="margin:0;font-size:14px;color:#334155">Your SMTP / Docker Mailserver relay is connected and ready for user OTP authentication and transaction receipts.</p>
      </div>`,
      kind: 'test',
    });
    this.pushMailLog(record);
    if (record.status === 'failed') {
      throw new Error(record.error || 'SMTP test email failed.');
    }
    return record;
  }

  async requestWalletOtp(tenantId: string, email: string): Promise<{ sent: boolean; expiresInMinutes: number }> {
    const tenant = this.store.tenants.find((t) => t.id === tenantId);
    if (!tenant) throw new Error('Tenant not found.');

    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      throw new Error('Please enter a valid email address.');
    }

    const { config } = resolveEffectiveSmtp(this.store.smtpConfig);
    if (!config.enabled || !config.host) {
      throw new Error('SMTP mail delivery is not configured yet. Set up your Docker Mailserver in /admin -> SMTP & Mail.');
    }

    const code = String(crypto.randomInt(100000, 1000000));
    const expiresMinutes = 10;
    const key = `${tenant.id}:${cleanEmail}`;
    this.pendingOtps.set(key, {
      codeHash: crypto.createHash('sha256').update(`${key}:${code}`).digest('hex'),
      expiresAt: Date.now() + expiresMinutes * 60 * 1000,
      attempts: 0,
    });

    const content = buildOtpEmailContent({
      tenantName: tenant.name,
      code,
      expiresMinutes,
    });

    const log = await sendMailViaSmtp(this.store.smtpConfig, {
      to: cleanEmail,
      subject: content.subject,
      text: content.text,
      html: content.html,
      kind: 'otp',
    });
    this.pushMailLog(log);

    if (log.status === 'failed') {
      this.pendingOtps.delete(key);
      throw new Error(log.error || 'Failed to send verification email.');
    }

    return { sent: true, expiresInMinutes: expiresMinutes };
  }

  private async dispatchWebhook(
    tenant: TenantApp,
    eventType: LedgerEventType,
    payload: Record<string, unknown>
  ): Promise<WebhookDeliveryRecord> {
    const timestamp = Math.floor(Date.now() / 1000);
    const bodyStr = JSON.stringify({ event: eventType, tenantId: tenant.id, timestamp, ...payload });
    const signingKey = this.getOrCreateTenantWebhookSecret(tenant.id);
    const sigHex = crypto
      .createHmac('sha256', signingKey)
      .update(`${timestamp}.${bodyStr}`)
      .digest('hex');
    const signatureHeader = `t=${timestamp},v1=${sigHex}`;

    let status: WebhookDeliveryRecord['status'] = 'skipped_no_url';
    let httpStatus: number | undefined;
    let errorMsg: string | undefined;

    if (tenant.webhookUrl) {
      if (!isSafeWebhookUrl(tenant.webhookUrl)) {
        status = 'blocked_ssrf';
        errorMsg = 'Blocked unsafe or private network URL';
      } else {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 4000);
        try {
          const res = await fetch(tenant.webhookUrl, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-ArzRail-Signature': signatureHeader,
            },
            body: bodyStr,
            signal: controller.signal,
          });
          httpStatus = res.status;
          status = res.ok ? 'delivered' : 'failed';
          if (!res.ok) {
            errorMsg = `HTTP ${res.status}`;
          }
        } catch (err) {
          status = 'failed';
          errorMsg = err instanceof Error ? err.message : 'Delivery error';
        } finally {
          clearTimeout(timeout);
        }
      }
    }

    const record: WebhookDeliveryRecord = {
      id: `wh_${crypto.randomBytes(4).toString('hex')}`,
      tenantId: tenant.id,
      eventType,
      webhookUrl: tenant.webhookUrl || 'Not configured',
      signatureHeader,
      payloadPreview: bodyStr.slice(0, 180),
      status,
      httpStatus,
      error: errorMsg,
      timestamp: new Date().toISOString(),
    };

    this.store.webhookDeliveries = [record, ...this.store.webhookDeliveries].slice(0, 50);
    this.persistStore();
    return record;
  }

  async sendTestWebhook(tenantId: string): Promise<WebhookDeliveryRecord> {
    const tenant = this.store.tenants.find((t) => t.id === tenantId);
    if (!tenant) throw new Error('Tenant not found.');
    if (!tenant.webhookUrl) {
      throw new Error('Configure and save a Settlement Webhook URL first.');
    }
    return this.dispatchWebhook(tenant, 'ADMIN_ACTION', {
      test: true,
      message: 'ArzRail webhook connectivity & HMAC signature test event',
    });
  }

  private maybeSendReceiptEmail(
    wallet: SmartWalletAccount,
    tenant: TenantApp,
    chain: ChainAdapter,
    title: string,
    summary: string,
    txHash: string
  ): void {
    const { config } = resolveEffectiveSmtp(this.store.smtpConfig);
    if (!config.enabled || !config.host || !wallet.email) return;

    const mail = buildReceiptEmailContent({
      tenantName: tenant.name,
      title,
      summary,
      txHash,
      chainName: chain.name,
    });

    void sendMailViaSmtp(this.store.smtpConfig, {
      to: wallet.email,
      subject: mail.subject,
      text: mail.text,
      html: mail.html,
      kind: 'receipt',
    }).then((log) => {
      this.pushMailLog(log);
    });
  }

  private chargeSponsorTank(
    tenant: TenantApp,
    chain: ChainAdapter,
    opKind: 'onboarding' | 'swap' | 'transfer' | 'escrow'
  ): number {
    const policy = tenant.sponsorPolicy;
    if (!policy.enabled) return 0;

    const allowed =
      (opKind === 'onboarding' && policy.sponsorOnboarding) ||
      (opKind === 'swap' && policy.sponsorSwaps) ||
      (opKind === 'transfer' && policy.sponsorTransfers) ||
      (opKind === 'escrow' && policy.sponsorEscrow);

    if (!allowed) return 0;

    const feeUsd = chain.avgSponsorCostUsd;
    if (feeUsd > policy.maxTxFeeUsd) {
      throw new Error(`Relayer fee $${feeUsd} exceeds tenant maxTxFeeUsd cap ($${policy.maxTxFeeUsd}).`);
    }
    if (policy.spentTodayUsd + feeUsd > policy.dailyBudgetUsd) {
      throw new Error(`Tenant daily sponsor budget ($${policy.dailyBudgetUsd}) exhausted.`);
    }
    if (policy.tankBalanceUsd < feeUsd) {
      throw new Error('Tenant Sponsor Vault Tank has insufficient balance. Top up the Sponsor Tank in Tenants & Relayer.');
    }

    policy.spentTodayUsd = Number((policy.spentTodayUsd + feeUsd).toFixed(4));
    policy.tankBalanceUsd = Number((policy.tankBalanceUsd - feeUsd).toFixed(4));
    return feeUsd;
  }

  getChain(chainId: number): ChainAdapter | undefined {
    return this.store.chains.find((c) => c.chainId === chainId);
  }

  plugChain(input: {
    chainId: number;
    vmType?: VMType;
    name: string;
    shortName: string;
    nativeSymbol: string;
    rpcUrl: string;
    explorerUrl: string;
    usdcAddress: string;
    dexFactoryAddress?: string;
    role?: ChainAdapter['role'];
  }): ChainAdapter {
    if (!Number.isInteger(input.chainId) || input.chainId <= 0) {
      throw new Error('Chain ID must be a positive integer.');
    }
    if (this.store.chains.some((c) => c.chainId === input.chainId)) {
      throw new Error(`Chain ID ${input.chainId} is already plugged in.`);
    }

    if (!isSafeWebhookUrl(input.rpcUrl) || !isSafeWebhookUrl(input.explorerUrl)) {
      throw new Error('RPC and Explorer URLs must use public http/https endpoints.');
    }

    const vmType: VMType = input.vmType === 'TRON' ? 'TRON' : 'EVM';
    if (!isValidChainAddress(input.usdcAddress, vmType)) {
      throw new Error(
        vmType === 'TRON'
          ? 'USDC address must be a valid TRON Base58Check address starting with T.'
          : 'USDC address must be a valid EVM 0x address.'
      );
    }

    const factoryAddress = deterministicCreate2Address(
      '0x000000000000000000000000000000000000dEaD',
      `factory:${input.chainId}`,
      'MultiTokenFactory',
      vmType
    );
    const escrowRouterAddress = deterministicCreate2Address(
      '0x000000000000000000000000000000000000dEaD',
      `escrow:${input.chainId}`,
      'EscrowSettlementRouter',
      vmType
    );
    const relayerVaultAddress = deterministicCreate2Address(
      '0x000000000000000000000000000000000000dEaD',
      `relayer:${input.chainId}`,
      'SponsorRelayerVault',
      vmType
    );

    const defaultDexFactory =
      vmType === 'TRON'
        ? evmToTronAddress('0x22f1a8c3b4d5e6f708192a3b4c5d6e7f8091a2b3')
        : checksum('0x1f98431c8ad98523631ae4a59f267346ea31f984');

    const adapter: ChainAdapter = {
      id: `${input.shortName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${input.chainId}`,
      chainId: input.chainId,
      vmType,
      name: input.name.trim(),
      shortName: input.shortName.trim(),
      role: input.role || (vmType === 'TRON' ? 'TVM Network' : 'Custom Plugin'),
      nativeSymbol: input.nativeSymbol.trim().toUpperCase(),
      gasModel: vmType === 'TRON' ? 'Bandwidth & Energy' : 'EIP-1559 Gas',
      dexName: vmType === 'TRON' ? 'SunSwap V3' : 'Uniswap V3',
      rpcUrl: input.rpcUrl.trim(),
      explorerUrl: input.explorerUrl.trim(),
      factoryAddress,
      escrowRouterAddress,
      usdcAddress: normalizeChainAddress(input.usdcAddress, vmType),
      dexFactoryAddress:
        input.dexFactoryAddress && isValidChainAddress(input.dexFactoryAddress, vmType)
          ? normalizeChainAddress(input.dexFactoryAddress, vmType)
          : defaultDexFactory,
      relayerVaultAddress,
      avgSponsorCostUsd: vmType === 'TRON' ? 0.002 : 0.005,
      blockTimeSec: vmType === 'TRON' ? 3.0 : 2.0,
      status: 'active',
      isPrimary: false,
    };

    this.store.chains.push(adapter);
    this.pushEvent({
      type: 'CHAIN_PLUGGED',
      chainId: adapter.chainId,
      tenantId: 'platform',
      summary: `Plugged ${adapter.name} (${vmType} · Chain ID ${adapter.chainId}) into adapter registry`,
      txHash: deterministicTxHash(`plug:${adapter.chainId}`),
      feeSponsoredUsd: 0,
    });
    this.persistStore();
    return adapter;
  }

  private saveRpcCheck(result: RpcPingResult): RpcPingResult {
    this.store.rpcChecks[result.chainId] = result;
    this.persistStore();
    return result;
  }

  async pingAllActiveRpcs(): Promise<Record<number, RpcPingResult>> {
    const active = this.store.chains.filter((c) => c.status === 'active');
    const targets = active.length > 0 ? active : this.store.chains.slice(0, 4);
    const results = await Promise.all(targets.map((c) => this.pingChainRpc(c.chainId)));
    const map: Record<number, RpcPingResult> = {};
    for (const r of results) {
      map[r.chainId] = r;
    }
    return map;
  }

  async pingChainRpc(chainId: number): Promise<RpcPingResult> {
    const chain = this.getChain(chainId);
    if (!chain) throw new Error('Chain adapter not found.');
    const checkedAt = new Date().toISOString();

    if (!isSafeWebhookUrl(chain.rpcUrl)) {
      return this.saveRpcCheck({
        chainId,
        ok: false,
        blockHeight: null,
        latencyMs: 0,
        checkedAt,
        error: 'Blocked unsafe or private RPC host',
      });
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5500);
    const start = Date.now();

    try {
      if (chain.vmType === 'TRON') {
        const base = chain.rpcUrl.replace(/\/$/, '');
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        const tronKey = this.getEffectiveTronApiKey(chainId);
        if (tronKey) {
          headers['TRON-PRO-API-KEY'] = tronKey;
        }
        const res = await fetch(`${base}/wallet/getnowblock`, {
          method: 'POST',
          headers,
          body: '{}',
          signal: controller.signal,
        });
        const latencyMs = Date.now() - start;
        if (!res.ok) {
          return this.saveRpcCheck({ chainId, ok: false, blockHeight: null, latencyMs, checkedAt, error: `HTTP ${res.status}` });
        }
        const data = (await res.json()) as { block_header?: { raw_data?: { number?: number } } };
        const blockHeight = data?.block_header?.raw_data?.number ?? null;

        const checkTronContract = async (addr: string): Promise<boolean | null> => {
          try {
            const r = await fetch(`${base}/wallet/getcontract`, {
              method: 'POST',
              headers,
              body: JSON.stringify({ value: addr, visible: true }),
              signal: controller.signal,
            });
            if (!r.ok) return null;
            const c = (await r.json()) as { bytecode?: string; contract_address?: string };
            return Boolean(c?.bytecode && c.bytecode.length > 4);
          } catch {
            return null;
          }
        };

        const [factoryDeployed, escrowDeployed, relayerDeployed, usdcDeployed] = await Promise.all([
          checkTronContract(chain.factoryAddress),
          checkTronContract(chain.escrowRouterAddress),
          checkTronContract(chain.relayerVaultAddress),
          checkTronContract(chain.usdcAddress),
        ]);

        return this.saveRpcCheck({
          chainId,
          ok: blockHeight !== null,
          blockHeight,
          latencyMs,
          checkedAt,
          contracts: { factoryDeployed, escrowDeployed, relayerDeployed, usdcDeployed },
        });
      } else {
        const candidates = [chain.rpcUrl, ...(EVM_RPC_FALLBACKS[chainId] || []).filter((u) => u !== chain.rpcUrl)];
        let lastErr = 'RPC unreachable';
        let lastLatency = 0;

        for (let i = 0; i < candidates.length; i++) {
          const candidateUrl = candidates[i];
          const attemptStart = Date.now();
          const attemptController = new AbortController();
          const attemptTimer = setTimeout(() => attemptController.abort(), 4500);
          try {
            const res = await fetch(candidateUrl, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_blockNumber', params: [] }),
              signal: attemptController.signal,
            });
            lastLatency = Date.now() - attemptStart;
            if (!res.ok) {
              lastErr = `HTTP ${res.status}`;
              continue;
            }
            const data = (await res.json()) as { result?: string; error?: { message?: string } };
            if (!data?.result || typeof data.result !== 'string') {
              lastErr = data?.error?.message || 'Unexpected JSON-RPC response';
              continue;
            }

            // When failing over to a backup public RPC, verify eth_chainId matches
            if (i > 0) {
              const cidRes = await fetch(candidateUrl, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'eth_chainId', params: [] }),
                signal: attemptController.signal,
              });
              if (!cidRes.ok) {
                lastErr = `Backup chainId HTTP ${cidRes.status}`;
                continue;
              }
              const cidJson = (await cidRes.json()) as { result?: string };
              const gotChainId = cidJson?.result ? Number.parseInt(cidJson.result, 16) : NaN;
              if (gotChainId !== chainId) {
                lastErr = `Backup chainId mismatch (${gotChainId})`;
                continue;
              }
            }

            const blockHeight = Number.parseInt(data.result, 16);
            const checkEvmCode = async (addr: string): Promise<boolean | null> => {
              try {
                const r = await fetch(candidateUrl, {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'eth_getCode', params: [addr, 'latest'] }),
                  signal: attemptController.signal,
                });
                if (!r.ok) return null;
                const j = (await r.json()) as { result?: string };
                return Boolean(j?.result && j.result !== '0x' && j.result.length > 4);
              } catch {
                return null;
              }
            };

            const [factoryDeployed, escrowDeployed, relayerDeployed, usdcDeployed] = await Promise.all([
              checkEvmCode(chain.factoryAddress),
              checkEvmCode(chain.escrowRouterAddress),
              checkEvmCode(chain.relayerVaultAddress),
              checkEvmCode(chain.usdcAddress),
            ]);

            const contracts: ContractVerificationResult = {
              factoryDeployed,
              escrowDeployed,
              relayerDeployed,
              usdcDeployed,
            };

            return this.saveRpcCheck({
              chainId,
              ok: true,
              blockHeight,
              latencyMs: lastLatency,
              checkedAt,
              contracts,
            });
          } catch (attemptErr) {
            lastLatency = Date.now() - attemptStart;
            lastErr = attemptErr instanceof Error ? attemptErr.message : 'RPC ping failed';
          } finally {
            clearTimeout(attemptTimer);
          }
        }

        return this.saveRpcCheck({
          chainId,
          ok: false,
          blockHeight: null,
          latencyMs: lastLatency || Date.now() - start,
          checkedAt,
          error: lastErr,
        });
      }
    } catch (err) {
      return this.saveRpcCheck({
        chainId,
        ok: false,
        blockHeight: null,
        latencyMs: Date.now() - start,
        checkedAt,
        error: err instanceof Error ? err.message : 'RPC ping failed',
      });
    } finally {
      clearTimeout(timeout);
    }
  }

  updateChainStatus(chainId: number, status: ChainAdapter['status']): ChainAdapter {
    const chain = this.getChain(chainId);
    if (!chain) throw new Error('Chain adapter not found.');
    chain.status = status;
    this.pushEvent({
      type: 'ADMIN_ACTION',
      chainId,
      tenantId: 'platform',
      summary: `Set ${chain.name} adapter status to ${status}`,
      txHash: deterministicTxHash(`chain-status:${chainId}:${status}`),
      feeSponsoredUsd: 0,
    });
    this.persistStore();
    return chain;
  }

  updateChainAdapter(
    chainId: number,
    patch: Partial<
      Pick<
        ChainAdapter,
        | 'rpcUrl'
        | 'explorerUrl'
        | 'factoryAddress'
        | 'escrowRouterAddress'
        | 'usdcAddress'
        | 'dexFactoryAddress'
        | 'relayerVaultAddress'
      >
    >
  ): ChainAdapter {
    const chain = this.getChain(chainId);
    if (!chain) throw new Error('Chain adapter not found.');

    if (patch.rpcUrl !== undefined) {
      const cleanRpc = patch.rpcUrl.trim();
      if (!cleanRpc || !isSafeWebhookUrl(cleanRpc)) {
        throw new Error('RPC URL must use http/https and cannot target private/loopback networks.');
      }
      chain.rpcUrl = cleanRpc;
    }
    if (patch.explorerUrl !== undefined) {
      const cleanExp = patch.explorerUrl.trim();
      if (!cleanExp || !isSafeWebhookUrl(cleanExp)) {
        throw new Error('Explorer URL must be a valid public http/https URL.');
      }
      chain.explorerUrl = cleanExp;
    }

    const addressFields = [
      'factoryAddress',
      'escrowRouterAddress',
      'usdcAddress',
      'dexFactoryAddress',
      'relayerVaultAddress',
    ] as const;

    for (const field of addressFields) {
      const raw = patch[field];
      if (raw !== undefined && raw.trim() !== '') {
        if (!isValidChainAddress(raw.trim(), chain.vmType)) {
          throw new Error(
            `${field} must be a valid ${chain.vmType === 'TRON' ? 'TRON Base58Check (T...)' : 'EVM (0x...)'} address.`
          );
        }
        chain[field] = normalizeChainAddress(raw.trim(), chain.vmType);
      }
    }

    this.pushEvent({
      type: 'ADMIN_ACTION',
      chainId,
      tenantId: 'platform',
      summary: `Updated contract bindings & RPC configuration for ${chain.name}`,
      txHash: deterministicTxHash(`chain-config:${chainId}`),
      feeSponsoredUsd: 0,
    });
    this.persistStore();
    return chain;
  }

  createTenant(input: {
    name: string;
    category: string;
    primaryColor: string;
    allowedOrigins: string[];
    walletUrl?: string;
    defaultChainId: number;
    webhookUrl?: string;
    dailyBudgetUsd?: number;
  }): TenantApp {
    const cleanName = input.name.trim();
    if (!cleanName) throw new Error('Tenant name is required.');
    if (input.webhookUrl && !isSafeWebhookUrl(input.webhookUrl)) {
      throw new Error('Webhook URL must use http/https and cannot target private/loopback networks.');
    }

    const cleanWalletUrl = normalizeWalletUrl(input.walletUrl);
    if (cleanWalletUrl) {
      const host = new URL(cleanWalletUrl).hostname.toLowerCase();
      const collision = this.store.tenants.find((t) => {
        if (!t.walletUrl) return false;
        try {
          return new URL(t.walletUrl).hostname.toLowerCase() === host;
        } catch {
          return false;
        }
      });
      if (collision) {
        throw new Error(`Wallet URL host "${host}" is already assigned to tenant "${collision.name}".`);
      }
    }

    const slug = cleanName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
    const id = `ten_${slug.slice(0, 12)}_${crypto.randomBytes(2).toString('hex')}`;
    const words = cleanName.split(/\s+/).filter(Boolean);
    const monogram =
      words.length >= 2
        ? `${words[0][0]}${words[1][0]}`.toUpperCase()
        : cleanName.slice(0, 2).toUpperCase();

    const defaultChain = this.getChain(input.defaultChainId || 137);
    const mode = defaultChain?.vmType === 'TRON' ? 'tron-energy-delegation' : 'hybrid-relayer';

    const mergedOrigins = Array.from(
      new Set([
        ...input.allowedOrigins.map((s) => s.trim()).filter(Boolean),
        ...(cleanWalletUrl ? [new URL(cleanWalletUrl).origin] : []),
      ])
    );

    const realSecret = `whsec_${crypto.randomBytes(32).toString('hex')}`;
    const nowIso = new Date().toISOString();
    const tenant: TenantApp = {
      id,
      name: cleanName,
      slug,
      category: input.category.trim() || 'Web3 Application',
      primaryColor: /^#[0-9a-fA-F]{6}$/.test(input.primaryColor) ? input.primaryColor : '#1D4ED8',
      logoMonogram: monogram,
      allowedOrigins: mergedOrigins,
      walletUrl: cleanWalletUrl,
      assignedTokenId: null,
      defaultChainId: input.defaultChainId || 137,
      sponsorPolicy: {
        enabled: true,
        mode,
        tankBalanceUsd: Number(input.dailyBudgetUsd) || 100,
        dailyBudgetUsd: Math.max(10, Number(input.dailyBudgetUsd) || 100),
        spentTodayUsd: 0,
        maxTxFeeUsd: 0.15,
        sponsorOnboarding: true,
        sponsorSwaps: true,
        sponsorTransfers: true,
        sponsorEscrow: true,
      },
      webhookUrl: input.webhookUrl?.trim() || '',
      webhookSecretHint: `whsec_...${realSecret.slice(-6)}`,
      webhookSecretRotatedAt: nowIso,
      escrowSignerAddress: this.getActiveEscrowSigner().wallet.address,
      createdAt: nowIso,
    };

    this.store.tenantWebhookSecrets[id] = encryptSecret(realSecret);
    this.store.tenants.push(tenant);
    this.pushEvent({
      type: 'ADMIN_ACTION',
      chainId: tenant.defaultChainId,
      tenantId: tenant.id,
      summary: `Provisioned tenant "${tenant.name}" with Custom Fee Sponsor Tank ($${tenant.sponsorPolicy.tankBalanceUsd.toFixed(2)})`,
      txHash: deterministicTxHash(`tenant:${tenant.id}`),
      feeSponsoredUsd: 0,
    });
    this.persistStore();
    return tenant;
  }

  updateTenant(
    tenantId: string,
    patch: Partial<Pick<TenantApp, 'name' | 'primaryColor' | 'allowedOrigins' | 'walletUrl' | 'assignedTokenId' | 'defaultChainId' | 'webhookUrl'>> & {
      sponsorPolicy?: Partial<TenantApp['sponsorPolicy']>;
    }
  ): TenantApp {
    const tenant = this.store.tenants.find((t) => t.id === tenantId);
    if (!tenant) throw new Error('Tenant not found.');

    if (patch.webhookUrl !== undefined && !isSafeWebhookUrl(patch.webhookUrl)) {
      throw new Error('Webhook URL must use http/https and cannot target private/loopback networks.');
    }

    if (patch.walletUrl !== undefined) {
      const cleanWalletUrl = normalizeWalletUrl(patch.walletUrl);
      if (cleanWalletUrl) {
        const host = new URL(cleanWalletUrl).hostname.toLowerCase();
        const collision = this.store.tenants.find((t) => {
          if (t.id === tenant.id || !t.walletUrl) return false;
          try {
            return new URL(t.walletUrl).hostname.toLowerCase() === host;
          } catch {
            return false;
          }
        });
        if (collision) {
          throw new Error(`Wallet URL host "${host}" is already assigned to tenant "${collision.name}".`);
        }
      }
      tenant.walletUrl = cleanWalletUrl;
    }

    if (patch.name !== undefined && patch.name.trim()) tenant.name = patch.name.trim();
    if (patch.primaryColor && /^#[0-9a-fA-F]{6}$/.test(patch.primaryColor)) {
      tenant.primaryColor = patch.primaryColor;
    }
    if (patch.allowedOrigins !== undefined) tenant.allowedOrigins = patch.allowedOrigins.filter(Boolean);
    if (patch.assignedTokenId !== undefined) tenant.assignedTokenId = patch.assignedTokenId;
    if (patch.defaultChainId !== undefined) tenant.defaultChainId = patch.defaultChainId;
    if (patch.webhookUrl !== undefined) tenant.webhookUrl = patch.webhookUrl.trim();
    if (patch.sponsorPolicy) {
      tenant.sponsorPolicy = { ...tenant.sponsorPolicy, ...patch.sponsorPolicy };
    }

    this.pushEvent({
      type: 'ADMIN_ACTION',
      chainId: tenant.defaultChainId,
      tenantId: tenant.id,
      summary: `Updated branding, wallet URL & Relayer Sponsor rules for ${tenant.name}`,
      txHash: deterministicTxHash(`update-tenant:${tenant.id}`),
      feeSponsoredUsd: 0,
    });
    this.persistStore();
    return tenant;
  }

  fundSponsorTank(tenantId: string, amountUsd: number): TenantApp {
    const tenant = this.store.tenants.find((t) => t.id === tenantId);
    if (!tenant) throw new Error('Tenant not found.');
    const amt = Number(amountUsd);
    if (!Number.isFinite(amt) || amt <= 0) throw new Error('Deposit amount must be positive.');

    tenant.sponsorPolicy.tankBalanceUsd = Number((tenant.sponsorPolicy.tankBalanceUsd + amt).toFixed(2));
    this.pushEvent({
      type: 'SPONSOR_FUNDED',
      chainId: tenant.defaultChainId,
      tenantId: tenant.id,
      summary: `Funded ${tenant.name} Sponsor Relayer Tank (+$${amt.toFixed(2)} USD)`,
      txHash: deterministicTxHash(`fund-tank:${tenant.id}:${amt}`),
      feeSponsoredUsd: 0,
    });
    this.persistStore();
    return tenant;
  }

  createApiKey(tenantId: string, label: string, scopes: string[]): { record: ApiKeyRecord; rawSecret: string } {
    const tenant = this.store.tenants.find((t) => t.id === tenantId);
    if (!tenant) throw new Error('Tenant not found.');

    const randomSecret = crypto.randomBytes(20).toString('hex');
    const prefix = `az_live_${randomSecret.slice(0, 8)}`;
    const rawSecret = `${prefix}_${randomSecret.slice(8)}`;

    const stored: StoredApiKey = {
      id: `key_${crypto.randomBytes(4).toString('hex')}`,
      tenantId,
      label: label.trim() || `${tenant.name} Server Key`,
      keyPrefix: prefix,
      keyHash: hashApiKey(rawSecret),
      scopes: scopes.length > 0 ? scopes : ['wallet:auth', 'token:read', 'gasless:swap', 'escrow:settle'],
      lastUsedAt: null,
      createdAt: new Date().toISOString(),
      revoked: false,
    };

    this.store.apiKeys.unshift(stored);
    this.pushEvent({
      type: 'ADMIN_ACTION',
      chainId: tenant.defaultChainId,
      tenantId,
      summary: `Issued API key ${prefix}... for ${tenant.name}`,
      txHash: deterministicTxHash(`apikey:${stored.id}`),
      feeSponsoredUsd: 0,
    });
    this.persistStore();

    const { keyHash: _omit, ...record } = stored;
    return { record, rawSecret };
  }

  revokeApiKey(keyId: string): ApiKeyRecord {
    const found = this.store.apiKeys.find((k) => k.id === keyId);
    if (!found) throw new Error('API key not found.');
    found.revoked = true;
    this.persistStore();
    const { keyHash: _omit, ...record } = found;
    return record;
  }

  deployToken(input: {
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
    deploymentMode?: DeployedToken['deploymentMode'];
  }): DeployedToken {
    const tenant = this.store.tenants.find((t) => t.id === input.tenantId);
    if (!tenant) throw new Error('Tenant not found.');
    const chain = this.getChain(input.chainId);
    if (!chain) throw new Error('Target chain adapter not found.');
    if (chain.status === 'paused') throw new Error(`Chain ${chain.name} is currently paused by admin.`);

    const initialSupply = Number(input.initialSupply);
    const maxSupply = Number(input.maxSupply);
    if (!Number.isFinite(initialSupply) || initialSupply <= 0) {
      throw new Error('Initial supply must be greater than 0.');
    }
    if (maxSupply > 0 && maxSupply < initialSupply) {
      throw new Error('Max supply cannot be less than initial supply.');
    }

    const symbol = input.symbol.trim().toUpperCase();
    const factoryHex =
      chain.vmType === 'TRON'
        ? tronToEvmHex(chain.factoryAddress) || '0x000000000000000000000000000000000000dEaD'
        : chain.factoryAddress;

    const contractAddress =
      input.contractAddress && isValidChainAddress(input.contractAddress, chain.vmType)
        ? normalizeChainAddress(input.contractAddress, chain.vmType)
        : deterministicCreate2Address(
            factoryHex,
            `${tenant.id}:${symbol}:${chain.chainId}:${Date.now()}`,
            `${chain.vmType === 'TRON' ? 'ArzRailTRC20' : 'ArzRailERC20'}:${symbol}`,
            chain.vmType
          );

    const txHash =
      input.txHash && /^0x[0-9a-fA-F]{64}$/.test(input.txHash)
        ? input.txHash
        : deterministicTxHash(`deploy:${symbol}:${chain.chainId}`);

    const tokenStandard = chain.vmType === 'TRON' ? 'TRC-20' : 'ERC-20';
    const token: DeployedToken = {
      id: `tok_${symbol.toLowerCase().replace(/[^a-z0-9]/g, '')}_${crypto.randomBytes(3).toString('hex')}`,
      tenantId: tenant.id,
      chainId: chain.chainId,
      vmType: chain.vmType,
      tokenStandard,
      chainName: chain.name,
      name: input.name.trim(),
      symbol,
      decimals: Math.min(18, Math.max(0, Number(input.decimals) || 6)),
      initialSupply,
      maxSupply,
      circulatingSupply: initialSupply,
      contractAddress,
      deployerAddress:
        input.deployerAddress && isValidChainAddress(input.deployerAddress, chain.vmType)
          ? normalizeChainAddress(input.deployerAddress, chain.vmType)
          : chain.factoryAddress,
      txHash,
      paused: false,
      mintable: Boolean(input.mintable),
      liquidityPool: {
        initialized: false,
        dex: chain.dexName,
        poolAddress: null,
        feeTierBps: 3000,
        usdcReserve: 0,
        tokenReserve: 0,
        priceUsdc: 0,
      },
      deploymentMode: input.deploymentMode || (chain.role === 'Testnet' ? 'live-testnet' : 'ledger-settlement'),
      createdAt: new Date().toISOString(),
    };

    this.store.tokens.unshift(token);
    if (!tenant.assignedTokenId) {
      tenant.assignedTokenId = token.id;
    }

    this.pushEvent({
      type: 'TOKEN_DEPLOYED',
      chainId: chain.chainId,
      tenantId: tenant.id,
      summary: `Deployed ${tokenStandard} ${token.name} (${token.symbol}) on ${chain.name} · ${initialSupply.toLocaleString()} supply`,
      txHash,
      feeSponsoredUsd: 0,
    });
    this.persistStore();

    return token;
  }

  tokenAdminAction(
    tokenId: string,
    action:
      | { type: 'pause' }
      | { type: 'unpause' }
      | { type: 'mint'; amount: number }
      | { type: 'burn'; amount: number }
      | { type: 'init-pool'; usdcReserve: number; tokenReserve: number; feeTierBps: 500 | 3000 | 10000 }
  ): DeployedToken {
    const token = this.store.tokens.find((t) => t.id === tokenId);
    if (!token) throw new Error('Token not found.');
    const chain = this.getChain(token.chainId);
    const vmType = token.vmType;

    if (action.type === 'pause') {
      token.paused = true;
      this.pushEvent({
        type: 'ADMIN_ACTION',
        chainId: token.chainId,
        tenantId: token.tenantId,
        summary: `Paused transfers on ${token.symbol} (${token.chainName})`,
        txHash: deterministicTxHash(`pause:${token.id}`),
        feeSponsoredUsd: 0,
      });
    } else if (action.type === 'unpause') {
      token.paused = false;
      this.pushEvent({
        type: 'ADMIN_ACTION',
        chainId: token.chainId,
        tenantId: token.tenantId,
        summary: `Resumed transfers on ${token.symbol} (${token.chainName})`,
        txHash: deterministicTxHash(`unpause:${token.id}`),
        feeSponsoredUsd: 0,
      });
    } else if (action.type === 'mint') {
      if (!token.mintable) throw new Error(`${token.symbol} has fixed supply and minting is disabled.`);
      const amt = Number(action.amount);
      if (!Number.isFinite(amt) || amt <= 0) throw new Error('Mint amount must be positive.');
      if (token.maxSupply > 0 && token.circulatingSupply + amt > token.maxSupply) {
        throw new Error(`Mint exceeds max supply cap of ${token.maxSupply.toLocaleString()} ${token.symbol}.`);
      }
      token.circulatingSupply += amt;
      this.pushEvent({
        type: 'ADMIN_ACTION',
        chainId: token.chainId,
        tenantId: token.tenantId,
        summary: `Minted ${amt.toLocaleString()} ${token.symbol} on ${token.chainName}`,
        txHash: deterministicTxHash(`mint:${token.id}:${amt}`),
        feeSponsoredUsd: 0,
      });
    } else if (action.type === 'burn') {
      const amt = Number(action.amount);
      if (!Number.isFinite(amt) || amt <= 0 || amt > token.circulatingSupply) {
        throw new Error('Invalid burn amount.');
      }
      token.circulatingSupply -= amt;
      this.pushEvent({
        type: 'ADMIN_ACTION',
        chainId: token.chainId,
        tenantId: token.tenantId,
        summary: `Burned ${amt.toLocaleString()} ${token.symbol} from treasury`,
        txHash: deterministicTxHash(`burn:${token.id}:${amt}`),
        feeSponsoredUsd: 0,
      });
    } else if (action.type === 'init-pool') {
      const usdc = Number(action.usdcReserve);
      const tokAmt = Number(action.tokenReserve);
      if (!Number.isFinite(usdc) || usdc <= 0 || !Number.isFinite(tokAmt) || tokAmt <= 0) {
        throw new Error('Pool reserves must be positive numbers.');
      }
      const dexFactoryHex =
        vmType === 'TRON'
          ? tronToEvmHex(chain?.dexFactoryAddress || '') || '0x22f1a8c3b4d5e6f708192a3b4c5d6e7f8091a2b3'
          : chain?.dexFactoryAddress || '0x1F98431c8aD98523631AE4a59f267346ea31F984';

      const poolAddress = deterministicCreate2Address(
        dexFactoryHex,
        `${token.contractAddress}:USDC:${action.feeTierBps}`,
        vmType === 'TRON' ? 'SunSwapPool' : 'UniV3Pool',
        vmType
      );

      token.liquidityPool = {
        initialized: true,
        dex: chain?.dexName || (vmType === 'TRON' ? 'SunSwap V3' : 'Uniswap V3'),
        poolAddress,
        feeTierBps: action.feeTierBps,
        usdcReserve: (token.liquidityPool.initialized ? token.liquidityPool.usdcReserve : 0) + usdc,
        tokenReserve: (token.liquidityPool.initialized ? token.liquidityPool.tokenReserve : 0) + tokAmt,
        priceUsdc: Number((usdc / tokAmt).toFixed(6)),
      };
      this.pushEvent({
        type: 'LP_FUNDED',
        chainId: token.chainId,
        tenantId: token.tenantId,
        summary: `Funded ${token.symbol}/USDC ${token.liquidityPool.dex} pool (+$${usdc.toLocaleString()} USDC / +${tokAmt.toLocaleString()} ${token.symbol})`,
        txHash: deterministicTxHash(`lp:${token.id}:${usdc}`),
        feeSponsoredUsd: 0,
      });
    }

    this.persistStore();
    return token;
  }

  private async readOnChainTokenMetadata(
    chain: ChainAdapter,
    contractAddress: string
  ): Promise<{
    name: string;
    symbol: string;
    decimals: number;
    totalSupply: number;
    paused: boolean;
    maxSupply: number;
  }> {
    if (!isSafeWebhookUrl(chain.rpcUrl)) {
      throw new Error('RPC endpoint blocked by host safety checks.');
    }

    if (chain.vmType === 'EVM') {
      const provider = new ethers.JsonRpcProvider(chain.rpcUrl, chain.chainId, { staticNetwork: true, batchMaxCount: 1 });
      const code = await provider.getCode(contractAddress);
      if (!code || code === '0x') {
        throw new Error(`No smart contract bytecode found at ${contractAddress} on ${chain.name}.`);
      }

      const erc20 = new ethers.Contract(
        contractAddress,
        [
          'function name() view returns (string)',
          'function symbol() view returns (string)',
          'function decimals() view returns (uint8)',
          'function totalSupply() view returns (uint256)',
          'function paused() view returns (bool)',
          'function maxSupply() view returns (uint256)',
        ],
        provider
      );

      const [name, symbol, rawDecimals, rawSupply] = await Promise.all([
        erc20.name() as Promise<string>,
        erc20.symbol() as Promise<string>,
        erc20.decimals() as Promise<bigint>,
        erc20.totalSupply() as Promise<bigint>,
      ]);

      let paused = false;
      try {
        paused = Boolean(await erc20.paused());
      } catch {
        paused = false;
      }

      let maxSupply = 0;
      const decimals = Number(rawDecimals);
      try {
        const rawMax = (await erc20.maxSupply()) as bigint;
        maxSupply = Number(ethers.formatUnits(rawMax, decimals));
      } catch {
        maxSupply = 0;
      }

      return {
        name: String(name || 'Imported Token'),
        symbol: String(symbol || 'TOKEN').toUpperCase(),
        decimals,
        totalSupply: Number(ethers.formatUnits(rawSupply, decimals)),
        paused,
        maxSupply,
      };
    }

    // TRON TVM triggerconstantcontract reader
    const base = chain.rpcUrl.replace(/\/$/, '');
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    const tronKey = this.getEffectiveTronApiKey(chain.chainId);
    if (tronKey) {
      headers['TRON-PRO-API-KEY'] = tronKey;
    }

    const contractRes = await fetch(`${base}/wallet/getcontract`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ value: contractAddress, visible: true }),
    });
    const contractData = (await contractRes.json()) as { bytecode?: string };
    if (!contractData?.bytecode || contractData.bytecode.length < 4) {
      throw new Error(`No TRC-20 smart contract found at ${contractAddress} on ${chain.name}.`);
    }

    const iface = new ethers.Interface([
      'function name() view returns (string)',
      'function symbol() view returns (string)',
      'function decimals() view returns (uint8)',
      'function totalSupply() view returns (uint256)',
      'function paused() view returns (bool)',
    ]);

    const callTronView = async <T,>(fn: string, fallback: T): Promise<T> => {
      try {
        const res = await fetch(`${base}/wallet/triggerconstantcontract`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            owner_address: chain.factoryAddress,
            contract_address: contractAddress,
            function_selector: `${fn}()`,
            parameter: '',
            visible: true,
          }),
        });
        const data = (await res.json()) as { constant_result?: string[]; result?: { result?: boolean } };
        const hex = data?.constant_result?.[0];
        if (!hex) return fallback;
        const decoded = iface.decodeFunctionResult(fn, `0x${hex}`);
        return decoded[0] as T;
      } catch {
        return fallback;
      }
    };

    const [rawName, rawSymbol, rawDec, rawSup, rawPaused] = await Promise.all([
      callTronView<string>('name', 'Imported TRC20'),
      callTronView<string>('symbol', 'TRC20'),
      callTronView<bigint>('decimals', 6n),
      callTronView<bigint>('totalSupply', 0n),
      callTronView<boolean>('paused', false),
    ]);

    const decimals = Number(rawDec);
    return {
      name: String(rawName || 'Imported TRC20'),
      symbol: String(rawSymbol || 'TRC20').toUpperCase(),
      decimals,
      totalSupply: Number(ethers.formatUnits(rawSup, decimals)),
      paused: Boolean(rawPaused),
      maxSupply: 0,
    };
  }

  async importOnChainToken(input: {
    tenantId: string;
    chainId: number;
    contractAddress: string;
    txHash?: string;
  }): Promise<DeployedToken> {
    const tenant = this.store.tenants.find((t) => t.id === input.tenantId);
    if (!tenant) throw new Error('Tenant not found.');
    const chain = this.getChain(Number(input.chainId));
    if (!chain) throw new Error('Target chain adapter not found.');

    const normalizedAddr = normalizeChainAddress(input.contractAddress.trim(), chain.vmType);
    const duplicate = this.store.tokens.find(
      (t) => t.chainId === chain.chainId && t.contractAddress.toLowerCase() === normalizedAddr.toLowerCase()
    );
    if (duplicate) {
      return this.syncTokenOnChain(duplicate.id);
    }

    const meta = await this.readOnChainTokenMetadata(chain, normalizedAddr);
    const tokenStandard = chain.vmType === 'TRON' ? 'TRC-20' : 'ERC-20';
    const deploymentMode: DeployedToken['deploymentMode'] =
      chain.role === 'Testnet' ? 'live-testnet' : 'live-mainnet';
    const now = new Date().toISOString();
    const txHash =
      input.txHash && /^0x[0-9a-fA-F]{64}$/.test(input.txHash)
        ? input.txHash
        : deterministicTxHash(`import:${chain.chainId}:${normalizedAddr}`);

    const token: DeployedToken = {
      id: `tok_${meta.symbol.toLowerCase().replace(/[^a-z0-9]/g, '')}_${crypto.randomBytes(3).toString('hex')}`,
      tenantId: tenant.id,
      chainId: chain.chainId,
      vmType: chain.vmType,
      tokenStandard,
      chainName: chain.name,
      name: meta.name,
      symbol: meta.symbol,
      decimals: meta.decimals,
      initialSupply: meta.totalSupply,
      maxSupply: meta.maxSupply,
      circulatingSupply: meta.totalSupply,
      contractAddress: normalizedAddr,
      deployerAddress: chain.factoryAddress,
      txHash,
      paused: meta.paused,
      mintable: meta.maxSupply === 0 || meta.maxSupply > meta.totalSupply,
      liquidityPool: {
        initialized: false,
        dex: chain.dexName,
        poolAddress: null,
        feeTierBps: 3000,
        usdcReserve: 0,
        tokenReserve: 0,
        priceUsdc: 0,
      },
      deploymentMode,
      lastSyncedAt: now,
      createdAt: now,
    };

    // Attempt live Uniswap V3 pool discovery on EVM networks
    if (chain.vmType === 'EVM' && isSafeWebhookUrl(chain.rpcUrl)) {
      await this.trySyncEvmUniswapPool(chain, token);
    }

    this.store.tokens.unshift(token);
    if (!tenant.assignedTokenId) {
      tenant.assignedTokenId = token.id;
    }

    this.pushEvent({
      type: 'TOKEN_DEPLOYED',
      chainId: chain.chainId,
      tenantId: tenant.id,
      summary: `Imported & synced live ${tokenStandard} ${token.name} (${token.symbol}) from ${chain.name}`,
      txHash,
      feeSponsoredUsd: 0,
      executionMode: 'on-chain',
    });
    this.persistStore();
    return token;
  }

  private async trySyncEvmUniswapPool(chain: ChainAdapter, token: DeployedToken): Promise<void> {
    try {
      const provider = new ethers.JsonRpcProvider(chain.rpcUrl, chain.chainId, { staticNetwork: true, batchMaxCount: 1 });
      const dexCode = await provider.getCode(chain.dexFactoryAddress);
      if (!dexCode || dexCode === '0x') return;

      const factory = new ethers.Contract(
        chain.dexFactoryAddress,
        ['function getPool(address tokenA, address tokenB, uint24 fee) view returns (address)'],
        provider
      );

      for (const fee of [3000, 500, 10000] as const) {
        const poolAddr = (await factory.getPool(chain.usdcAddress, token.contractAddress, fee)) as string;
        if (poolAddr && poolAddr !== ethers.ZeroAddress) {
          const erc20Abi = ['function balanceOf(address owner) view returns (uint256)'];
          const usdcContract = new ethers.Contract(chain.usdcAddress, erc20Abi, provider);
          const tokContract = new ethers.Contract(token.contractAddress, erc20Abi, provider);
          const [rawUsdc, rawTok] = await Promise.all([
            usdcContract.balanceOf(poolAddr) as Promise<bigint>,
            tokContract.balanceOf(poolAddr) as Promise<bigint>,
          ]);
          const usdcReserve = Number(ethers.formatUnits(rawUsdc, 6));
          const tokenReserve = Number(ethers.formatUnits(rawTok, token.decimals));
          token.liquidityPool = {
            initialized: usdcReserve > 0 && tokenReserve > 0,
            dex: chain.dexName,
            poolAddress: checksum(poolAddr),
            feeTierBps: fee,
            usdcReserve: Number(usdcReserve.toFixed(2)),
            tokenReserve: Number(tokenReserve.toFixed(2)),
            priceUsdc: tokenReserve > 0 ? Number((usdcReserve / tokenReserve).toFixed(6)) : 0,
          };
          return;
        }
      }
    } catch {
      // Non-fatal: keep existing LP state if DEX factory doesn't expose a pool yet
    }
  }

  async syncTokenOnChain(tokenId: string): Promise<DeployedToken> {
    const token = this.store.tokens.find((t) => t.id === tokenId);
    if (!token) throw new Error('Token not found.');
    const chain = this.getChain(token.chainId);
    if (!chain) throw new Error('Chain adapter not found.');

    const meta = await this.readOnChainTokenMetadata(chain, token.contractAddress);
    token.name = meta.name;
    token.symbol = meta.symbol;
    token.decimals = meta.decimals;
    token.circulatingSupply = meta.totalSupply;
    token.paused = meta.paused;
    if (meta.maxSupply > 0) token.maxSupply = meta.maxSupply;
    token.deploymentMode = chain.role === 'Testnet' ? 'live-testnet' : 'live-mainnet';
    token.lastSyncedAt = new Date().toISOString();

    if (chain.vmType === 'EVM') {
      await this.trySyncEvmUniswapPool(chain, token);
    }

    this.pushEvent({
      type: 'ADMIN_ACTION',
      chainId: token.chainId,
      tenantId: token.tenantId,
      summary: `Synced on-chain state for ${token.symbol} on ${chain.name} (supply ${token.circulatingSupply.toLocaleString()})`,
      txHash: token.txHash,
      feeSponsoredUsd: 0,
      executionMode: 'on-chain',
    });
    this.persistStore();
    return token;
  }

  authenticateWallet(input: {
    tenantId: string;
    email: string;
    authMethod: 'email' | 'passkey' | 'browser-wallet' | 'google';
    otpCode?: string;
    chainId?: number;
    ownerEoa?: string;
    trustedPartnerApiCall?: boolean;
  }): SmartWalletAccount {
    const tenant = this.store.tenants.find((t) => t.id === input.tenantId);
    if (!tenant) throw new Error('Tenant not found.');

    const cleanEmail = input.email.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      throw new Error('Valid email is required for wallet authentication.');
    }

    // Require real OTP verification when authenticating via email (unless called directly by an authenticated partner backend with a valid API key)
    if (input.authMethod === 'email' && !input.trustedPartnerApiCall) {
      const otpKey = `${tenant.id}:${cleanEmail}`;
      const pending = this.pendingOtps.get(otpKey);
      const code = (input.otpCode || '').trim();
      if (!pending || pending.expiresAt < Date.now()) {
        this.pendingOtps.delete(otpKey);
        throw new Error('Verification code expired or not requested. Request an OTP code first.');
      }
      pending.attempts += 1;
      if (pending.attempts > 5) {
        this.pendingOtps.delete(otpKey);
        throw new Error('Too many invalid OTP attempts. Request a new code.');
      }
      const candidateHash = crypto.createHash('sha256').update(`${otpKey}:${code}`).digest('hex');
      const a = Buffer.from(candidateHash, 'hex');
      const b = Buffer.from(pending.codeHash, 'hex');
      if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
        throw new Error('Invalid email verification code.');
      }
      this.pendingOtps.delete(otpKey);
    }

    const assignedToken = this.store.tokens.find((t) => t.id === tenant.assignedTokenId);
    const targetChainId = input.chainId || assignedToken?.chainId || tenant.defaultChainId;
    const chain = this.getChain(targetChainId) || this.store.chains[0];

    const existing = this.store.wallets.find(
      (w) => w.tenantId === tenant.id && w.email === cleanEmail && w.chainId === chain.chainId
    );
    if (existing) return existing;

    const rawOwnerHex =
      input.ownerEoa && ethers.isAddress(input.ownerEoa)
        ? checksum(input.ownerEoa)
        : ethers.Wallet.createRandom().address;

    const ownerAddress = chain.vmType === 'TRON' ? evmToTronAddress(rawOwnerHex) : rawOwnerHex;
    const relayerHex =
      chain.vmType === 'TRON'
        ? tronToEvmHex(chain.relayerVaultAddress) || '0x33e2b9d4c5e6f708192a3b4c5d6e7f8091a2b3c4'
        : chain.relayerVaultAddress;

    const smartAccountAddress = deterministicCreate2Address(
      relayerHex,
      `${cleanEmail}:${tenant.id}:${chain.chainId}`,
      `${chain.vmType === 'TRON' ? 'TronDelegatedWallet' : 'ArzRailRelayerAccount'}:${rawOwnerHex}`,
      chain.vmType
    );

    const feeSponsoredUsd = this.chargeSponsorTank(tenant, chain, 'onboarding');
    const energyDelegatedUnits = chain.vmType === 'TRON' && feeSponsoredUsd > 0 ? 65_000 : 0;

    const wallet: SmartWalletAccount = {
      id: `wal_${crypto.randomBytes(4).toString('hex')}`,
      tenantId: tenant.id,
      chainId: chain.chainId,
      vmType: chain.vmType,
      email: cleanEmail,
      authMethod: input.authMethod || 'email',
      ownerEoa: ownerAddress,
      smartAccountAddress,
      usdcBalance: 0,
      tokenBalances: {},
      feesSponsoredUsd: feeSponsoredUsd,
      energyDelegatedUnits,
      createdAt: new Date().toISOString(),
    };

    this.store.wallets.unshift(wallet);
    this.pushEvent({
      type: 'WALLET_CREATED',
      chainId: chain.chainId,
      tenantId: tenant.id,
      summary: `Provisioned non-custodial ${chain.vmType} wallet for ${cleanEmail} (${smartAccountAddress.slice(0, 8)}...)`,
      txHash: deterministicTxHash(`wallet:${wallet.id}`),
      feeSponsoredUsd,
    });
    this.persistStore();

    return wallet;
  }

  async syncWalletBalances(walletId: string): Promise<{
    wallet: SmartWalletAccount;
    onChainUsdc: number;
    nativeBalance: number;
    syncedAt: string;
  }> {
    const wallet = this.store.wallets.find((w) => w.id === walletId);
    if (!wallet) throw new Error('Wallet not found.');
    const chain = this.getChain(wallet.chainId);
    if (!chain) throw new Error('Chain adapter not found.');
    if (!isSafeWebhookUrl(chain.rpcUrl)) {
      throw new Error('RPC endpoint blocked by host safety checks.');
    }

    let onChainUsdc = wallet.usdcBalance;
    let nativeBalance = wallet.nativeBalance ?? 0;
    const syncedAt = new Date().toISOString();

    if (chain.vmType === 'EVM') {
      const provider = new ethers.JsonRpcProvider(chain.rpcUrl, chain.chainId, { staticNetwork: true, batchMaxCount: 1 });
      const usdcContract = new ethers.Contract(
        chain.usdcAddress,
        ['function balanceOf(address owner) view returns (uint256)'],
        provider
      );
      const [rawUsdc, rawNative] = await Promise.all([
        usdcContract.balanceOf(wallet.smartAccountAddress) as Promise<bigint>,
        provider.getBalance(wallet.smartAccountAddress),
      ]);
      onChainUsdc = Number(ethers.formatUnits(rawUsdc, 6));
      wallet.usdcBalance = onChainUsdc;
      nativeBalance = Number(Number(ethers.formatEther(rawNative)).toFixed(6));
      wallet.nativeBalance = nativeBalance;

      const tenantTokens = this.store.tokens.filter(
        (t) => t.tenantId === wallet.tenantId && t.chainId === chain.chainId && t.deploymentMode !== 'ledger-settlement'
      );
      for (const tok of tenantTokens) {
        try {
          const code = await provider.getCode(tok.contractAddress);
          if (code && code !== '0x') {
            const tokContract = new ethers.Contract(
              tok.contractAddress,
              ['function balanceOf(address owner) view returns (uint256)'],
              provider
            );
            const rawTok = (await tokContract.balanceOf(wallet.smartAccountAddress)) as bigint;
            wallet.tokenBalances[tok.id] = Number(ethers.formatUnits(rawTok, tok.decimals));
          }
        } catch {
          // Skip unreadable contract
        }
      }
      wallet.lastSyncedAt = syncedAt;
      this.persistStore();
    } else {
      const base = chain.rpcUrl.replace(/\/$/, '');
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      const tronKey = this.getEffectiveTronApiKey(chain.chainId);
      if (tronKey) {
        headers['TRON-PRO-API-KEY'] = tronKey;
      }
      const res = await fetch(`${base}/v1/accounts/${encodeURIComponent(wallet.smartAccountAddress)}`, { headers });
      if (res.ok) {
        const data = (await res.json()) as {
          data?: Array<{ balance?: number; trc20?: Array<Record<string, string>> }>;
        };
        const account = data?.data?.[0];
        if (typeof account?.balance === 'number') {
          nativeBalance = Number((account.balance / 1e6).toFixed(6));
          wallet.nativeBalance = nativeBalance;
        }
        const trc20List = account?.trc20 || [];
        const trc20Map: Record<string, string> = {};
        for (const entry of trc20List) {
          for (const [k, v] of Object.entries(entry)) {
            trc20Map[k] = v;
          }
        }

        if (trc20Map[chain.usdcAddress]) {
          onChainUsdc = Number(trc20Map[chain.usdcAddress]) / 1e6;
          wallet.usdcBalance = onChainUsdc;
        }

        const tenantTokens = this.store.tokens.filter(
          (t) => t.tenantId === wallet.tenantId && t.chainId === chain.chainId && t.deploymentMode !== 'ledger-settlement'
        );
        for (const tok of tenantTokens) {
          if (trc20Map[tok.contractAddress] !== undefined) {
            wallet.tokenBalances[tok.id] = Number(
              ethers.formatUnits(BigInt(trc20Map[tok.contractAddress]), tok.decimals)
            );
          }
        }
        wallet.lastSyncedAt = syncedAt;
        this.persistStore();
      }
    }

    return {
      wallet,
      onChainUsdc,
      nativeBalance,
      syncedAt,
    };
  }

  adminCreditWallet(walletId: string, usdcDelta: number, tokenId?: string, tokenDelta?: number): SmartWalletAccount {
    const wallet = this.store.wallets.find((w) => w.id === walletId);
    if (!wallet) throw new Error('Wallet not found.');
    const usdcAmt = Number(usdcDelta) || 0;
    if (usdcAmt !== 0) {
      if (wallet.usdcBalance + usdcAmt < 0) throw new Error('Resulting USDC balance cannot be negative.');
      wallet.usdcBalance = Number((wallet.usdcBalance + usdcAmt).toFixed(4));
    }
    if (tokenId && tokenDelta) {
      const tokAmt = Number(tokenDelta);
      const cur = wallet.tokenBalances[tokenId] || 0;
      if (cur + tokAmt < 0) throw new Error('Resulting token balance cannot be negative.');
      wallet.tokenBalances[tokenId] = Number((cur + tokAmt).toFixed(4));
    }
    this.pushEvent({
      type: 'ADMIN_ACTION',
      chainId: wallet.chainId,
      tenantId: wallet.tenantId,
      summary: `Treasury settlement credit to ${wallet.email} (${usdcAmt ? `+$${usdcAmt} USDC` : ''}${tokenDelta ? ` +${tokenDelta} tokens` : ''})`,
      txHash: deterministicTxHash(`credit:${wallet.id}:${usdcAmt}`),
      feeSponsoredUsd: 0,
    });
    this.persistStore();
    return wallet;
  }

  gaslessSwap(input: {
    walletId: string;
    tokenId: string;
    usdcAmount: number;
  }): {
    wallet: SmartWalletAccount;
    tokenOut: number;
    feeSponsoredUsd: number;
    sponsorMechanism: string;
    txHash: string;
  } {
    const wallet = this.store.wallets.find((w) => w.id === input.walletId);
    if (!wallet) throw new Error('Wallet not found.');
    const tenant = this.store.tenants.find((t) => t.id === wallet.tenantId);
    if (!tenant) throw new Error('Tenant not found.');
    const token = this.store.tokens.find((t) => t.id === input.tokenId);
    if (!token) throw new Error('Target token not found.');
    if (token.paused) throw new Error(`${token.symbol} transfers are currently paused by admin.`);
    if (!token.liquidityPool.initialized || token.liquidityPool.usdcReserve <= 0) {
      throw new Error(`No active ${token.liquidityPool.dex} USDC liquidity pool for ${token.symbol}.`);
    }

    const usdcIn = Number(input.usdcAmount);
    if (!Number.isFinite(usdcIn) || usdcIn <= 0) throw new Error('Swap amount must be positive.');
    if (wallet.usdcBalance < usdcIn) throw new Error('Insufficient USDC balance in wallet.');

    const chain = this.getChain(token.chainId) || this.store.chains[0];
    const feeSponsoredUsd = this.chargeSponsorTank(tenant, chain, 'swap');

    const feeMultiplier = 1 - token.liquidityPool.feeTierBps / 1_000_000;
    const effectiveUsdc = usdcIn * feeMultiplier;
    const x = token.liquidityPool.usdcReserve;
    const y = token.liquidityPool.tokenReserve;
    const tokenOut = Number(((y * effectiveUsdc) / (x + effectiveUsdc)).toFixed(4));

    wallet.usdcBalance = Number((wallet.usdcBalance - usdcIn).toFixed(4));
    wallet.tokenBalances[token.id] = Number(((wallet.tokenBalances[token.id] || 0) + tokenOut).toFixed(4));

    token.liquidityPool.usdcReserve = Number((x + usdcIn).toFixed(2));
    token.liquidityPool.tokenReserve = Number((y - tokenOut).toFixed(2));
    token.liquidityPool.priceUsdc = Number((token.liquidityPool.usdcReserve / token.liquidityPool.tokenReserve).toFixed(6));

    if (feeSponsoredUsd > 0) {
      wallet.feesSponsoredUsd = Number((wallet.feesSponsoredUsd + feeSponsoredUsd).toFixed(4));
      if (chain.vmType === 'TRON') {
        wallet.energyDelegatedUnits += 65_000;
      }
    }

    const sponsorMechanism =
      chain.vmType === 'TRON'
        ? 'TRON Energy & Bandwidth Delegation (0 TRX paid)'
        : 'Custom EIP-2771 Meta-Tx Relayer Vault (0 POL/ETH paid)';

    const txHash = deterministicTxHash(`swap:${wallet.id}:${token.id}:${usdcIn}`);
    const summary = `Fee-Sponsored Swap: ${usdcIn} USDC → ${tokenOut} ${token.symbol} on ${token.liquidityPool.dex}`;
    this.pushEvent({
      type: 'GASLESS_SWAP',
      chainId: token.chainId,
      tenantId: tenant.id,
      summary,
      txHash,
      feeSponsoredUsd,
    });
    void this.dispatchWebhook(tenant, 'GASLESS_SWAP', {
      walletAddress: wallet.smartAccountAddress,
      usdcIn,
      tokenOut,
      symbol: token.symbol,
      txHash,
    });
    this.maybeSendReceiptEmail(wallet, tenant, chain, `Swapped ${usdcIn} USDC → ${tokenOut} ${token.symbol}`, summary, txHash);
    this.persistStore();

    return { wallet, tokenOut, feeSponsoredUsd, sponsorMechanism, txHash };
  }

  gaslessTransfer(input: {
    walletId: string;
    tokenId: string;
    toAddress: string;
    amount: number;
  }): { wallet: SmartWalletAccount; txHash: string; feeSponsoredUsd: number; sponsorMechanism: string } {
    const wallet = this.store.wallets.find((w) => w.id === input.walletId);
    if (!wallet) throw new Error('Wallet not found.');
    const tenant = this.store.tenants.find((t) => t.id === wallet.tenantId);
    if (!tenant) throw new Error('Tenant not found.');
    const token = this.store.tokens.find((t) => t.id === input.tokenId);
    if (!token) throw new Error('Token not found.');
    if (token.paused) throw new Error(`${token.symbol} is currently paused.`);
    if (!isValidChainAddress(input.toAddress, token.vmType)) {
      throw new Error(
        token.vmType === 'TRON'
          ? 'Recipient must be a valid TRON Base58Check address starting with T.'
          : 'Recipient must be a valid EVM 0x address.'
      );
    }

    const amount = Number(input.amount);
    if (!Number.isFinite(amount) || amount <= 0) throw new Error('Transfer amount must be positive.');
    const currentBal = wallet.tokenBalances[token.id] || 0;
    if (currentBal < amount) throw new Error(`Insufficient ${token.symbol} balance.`);

    const chain = this.getChain(token.chainId) || this.store.chains[0];
    const feeSponsoredUsd = this.chargeSponsorTank(tenant, chain, 'transfer');

    wallet.tokenBalances[token.id] = Number((currentBal - amount).toFixed(4));
    const recipientWallet = this.store.wallets.find(
      (w) => w.smartAccountAddress.toLowerCase() === input.toAddress.toLowerCase()
    );
    if (recipientWallet) {
      recipientWallet.tokenBalances[token.id] = Number(((recipientWallet.tokenBalances[token.id] || 0) + amount).toFixed(4));
    }

    if (feeSponsoredUsd > 0) {
      wallet.feesSponsoredUsd = Number((wallet.feesSponsoredUsd + feeSponsoredUsd).toFixed(4));
      if (chain.vmType === 'TRON') {
        wallet.energyDelegatedUnits += 32_000;
      }
    }

    const sponsorMechanism =
      chain.vmType === 'TRON'
        ? 'TRON Energy & Bandwidth Delegation'
        : 'Custom EIP-2771 Meta-Tx Relayer';

    const txHash = deterministicTxHash(`transfer:${wallet.id}:${input.toAddress}:${amount}`);
    const summary = `Fee-Sponsored Transfer: ${amount} ${token.symbol} → ${input.toAddress.slice(0, 8)}...`;
    this.pushEvent({
      type: 'GASLESS_TRANSFER',
      chainId: token.chainId,
      tenantId: tenant.id,
      summary,
      txHash,
      feeSponsoredUsd,
    });
    void this.dispatchWebhook(tenant, 'GASLESS_TRANSFER', {
      from: wallet.smartAccountAddress,
      to: input.toAddress,
      amount,
      symbol: token.symbol,
      txHash,
    });
    this.maybeSendReceiptEmail(wallet, tenant, chain, `Sent ${amount} ${token.symbol}`, summary, txHash);
    this.persistStore();

    return { wallet, txHash, feeSponsoredUsd, sponsorMechanism };
  }

  lockEscrow(input: {
    tenantId: string;
    tokenId: string;
    depositorAddress: string;
    amount: number;
    referenceId?: string;
  }): EscrowRecord {
    const tenant = this.store.tenants.find((t) => t.id === input.tenantId);
    if (!tenant) throw new Error('Tenant not found.');
    const token = this.store.tokens.find((t) => t.id === input.tokenId);
    if (!token) throw new Error('Token not found.');
    if (token.paused) throw new Error(`${token.symbol} is paused.`);
    if (!isValidChainAddress(input.depositorAddress, token.vmType)) {
      throw new Error(
        token.vmType === 'TRON'
          ? 'Invalid TRON depositor address (must start with T).'
          : 'Invalid depositor EVM address.'
      );
    }

    const amount = Number(input.amount);
    if (!Number.isFinite(amount) || amount <= 0) throw new Error('Lock amount must be positive.');

    const chain = this.getChain(token.chainId) || this.store.chains[0];
    const feeSponsoredUsd = this.chargeSponsorTank(tenant, chain, 'escrow');

    const wallet = this.store.wallets.find(
      (w) => w.smartAccountAddress.toLowerCase() === input.depositorAddress.toLowerCase()
    );
    if (wallet) {
      const bal = wallet.tokenBalances[token.id] || 0;
      if (bal < amount) throw new Error(`Wallet has insufficient ${token.symbol} balance (${bal}).`);
      wallet.tokenBalances[token.id] = Number((bal - amount).toFixed(4));
    }

    const escrowIdStr = input.referenceId?.trim() || `esc_${crypto.randomBytes(4).toString('hex')}`;
    const escrowIdBytes32 = ethers.keccak256(ethers.toUtf8Bytes(`${tenant.id}:${escrowIdStr}:${Date.now()}`));
    const activeSigner = this.getActiveEscrowSigner().wallet;
    const currentNonce = this.store.signerNonces[activeSigner.address] || 1;
    this.store.signerNonces[activeSigner.address] = currentNonce + 1;

    const txHash = deterministicTxHash(`escrow-lock:${escrowIdBytes32}`);
    const record: EscrowRecord = {
      id: escrowIdStr,
      escrowIdBytes32,
      tenantId: tenant.id,
      chainId: token.chainId,
      vmType: token.vmType,
      tokenId: token.id,
      tokenSymbol: token.symbol,
      depositorAddress: normalizeChainAddress(input.depositorAddress, token.vmType),
      recipientAddress: null,
      amount,
      payoutAmount: null,
      nonce: currentNonce,
      deadline: Math.floor(Date.now() / 1000) + 86400,
      signature: null,
      signerAddress: activeSigner.address,
      status: 'LOCKED',
      txHash,
      createdAt: new Date().toISOString(),
      settledAt: null,
    };

    this.store.escrows.unshift(record);
    this.pushEvent({
      type: 'ESCROW_LOCKED',
      chainId: token.chainId,
      tenantId: tenant.id,
      summary: `Locked ${amount} ${token.symbol} in Escrow (${escrowIdStr})`,
      txHash,
      feeSponsoredUsd,
    });
    void this.dispatchWebhook(tenant, 'ESCROW_LOCKED', {
      escrowId: record.id,
      depositor: record.depositorAddress,
      amount: record.amount,
      symbol: record.tokenSymbol,
    });
    this.persistStore();

    return record;
  }

  async settleEscrow(input: {
    escrowId: string;
    recipientAddress: string;
    payoutAmount: number;
  }): Promise<{ escrow: EscrowRecord; eip712DigestVerified: boolean; recoveredSigner: string }> {
    const escrow = this.store.escrows.find((e) => e.id === input.escrowId || e.escrowIdBytes32 === input.escrowId);
    if (!escrow) throw new Error('Escrow position not found.');
    if (escrow.status !== 'LOCKED') throw new Error(`Escrow is already ${escrow.status}.`);
    if (!isValidChainAddress(input.recipientAddress, escrow.vmType)) {
      throw new Error(
        escrow.vmType === 'TRON'
          ? 'Invalid TRON recipient address (must start with T).'
          : 'Invalid recipient EVM address.'
      );
    }

    const payoutAmount = Number(input.payoutAmount);
    if (!Number.isFinite(payoutAmount) || payoutAmount <= 0 || payoutAmount > escrow.amount) {
      throw new Error(`Payout must be between 0 and ${escrow.amount} ${escrow.tokenSymbol}.`);
    }

    const token = this.store.tokens.find((t) => t.id === escrow.tokenId);
    const chain = this.getChain(escrow.chainId);
    const tenant = this.store.tenants.find((t) => t.id === escrow.tenantId);
    if (!token || !chain || !tenant) throw new Error('Associated token, chain, or tenant not found.');

    const feeSponsoredUsd = this.chargeSponsorTank(tenant, chain, 'escrow');

    const recipientDisplay = normalizeChainAddress(input.recipientAddress, escrow.vmType);
    const recipientEvmHex =
      escrow.vmType === 'TRON'
        ? tronToEvmHex(recipientDisplay) || checksum('0x0000000000000000000000000000000000000001')
        : recipientDisplay;
    const tokenEvmHex =
      escrow.vmType === 'TRON'
        ? tronToEvmHex(token.contractAddress) || checksum('0x0000000000000000000000000000000000000001')
        : token.contractAddress;
    const routerEvmHex =
      escrow.vmType === 'TRON'
        ? tronToEvmHex(chain.escrowRouterAddress) || checksum('0x0000000000000000000000000000000000000001')
        : chain.escrowRouterAddress;

    const scaledPayout = ethers.parseUnits(payoutAmount.toString(), token.decimals);

    const domain = {
      name: escrow.vmType === 'TRON' ? 'ArzRailTronEscrow' : 'ArzRailEscrowRouter',
      version: '1',
      chainId: chain.chainId,
      verifyingContract: routerEvmHex,
    };

    const types = {
      EscrowSettlement: [
        { name: 'escrowId', type: 'bytes32' },
        { name: 'token', type: 'address' },
        { name: 'recipient', type: 'address' },
        { name: 'amount', type: 'uint256' },
        { name: 'nonce', type: 'uint256' },
        { name: 'deadline', type: 'uint256' },
      ],
    };

    const value = {
      escrowId: escrow.escrowIdBytes32,
      token: tokenEvmHex,
      recipient: recipientEvmHex,
      amount: scaledPayout,
      nonce: BigInt(escrow.nonce),
      deadline: BigInt(escrow.deadline),
    };

    const activeSigner = this.getActiveEscrowSigner().wallet;
    const signature = await activeSigner.signTypedData(domain, types, value);
    const recoveredSigner = ethers.verifyTypedData(domain, types, value, signature);
    const eip712DigestVerified = recoveredSigner.toLowerCase() === activeSigner.address.toLowerCase();

    if (!eip712DigestVerified) {
      throw new Error('Typed-data signature verification mismatch.');
    }

    escrow.recipientAddress = recipientDisplay;
    escrow.payoutAmount = payoutAmount;
    escrow.signature = signature;
    escrow.status = 'SETTLED';
    escrow.settledAt = new Date().toISOString();

    let executionMode: 'on-chain' | 'ledger-settlement' = 'ledger-settlement';
    let finalTxHash = deterministicTxHash(`escrow-settle:${escrow.escrowIdBytes32}:${recipientDisplay}`);

    // Use per-chain admin-managed fee wallet (falling back to RELAYER_PRIVATE_KEY env var) when broadcasting live
    const rawRelayerKey = this.getEffectiveRelayerKey(chain.chainId);
    if (
      chain.vmType === 'EVM' &&
      rawRelayerKey &&
      /^0x[0-9a-fA-F]{64}$/.test(rawRelayerKey) &&
      isSafeWebhookUrl(chain.rpcUrl)
    ) {
      try {
        const provider = new ethers.JsonRpcProvider(chain.rpcUrl, chain.chainId, { staticNetwork: true, batchMaxCount: 1 });
        const routerCode = await provider.getCode(chain.escrowRouterAddress);
        if (routerCode && routerCode !== '0x') {
          const signerWallet = new ethers.Wallet(rawRelayerKey, provider);
          const routerContract = new ethers.Contract(
            chain.escrowRouterAddress,
            [
              'function escrows(bytes32) view returns (bytes32 escrowId,string tenantId,address token,address depositor,address verifierSigner,uint256 amount,uint64 expiresAt,uint8 status)',
              'function settleEscrow(bytes32 escrowId,address recipient,uint256 payoutAmount,uint256 nonce,uint256 deadline,bytes signature) external',
            ],
            signerWallet
          );
          const pos = (await routerContract.escrows(escrow.escrowIdBytes32)) as { status: bigint };
          if (Number(pos.status) === 1) {
            const tx = await routerContract.settleEscrow(
              escrow.escrowIdBytes32,
              recipientEvmHex,
              scaledPayout,
              BigInt(escrow.nonce),
              BigInt(escrow.deadline),
              signature
            );
            const receipt = await tx.wait();
            if (receipt?.hash) {
              finalTxHash = receipt.hash;
              executionMode = 'on-chain';
            }
          }
        }
      } catch {
        // Fallback to signed ledger settlement if RPC call or relayer gas balance fails
      }
    }

    escrow.txHash = finalTxHash;
    escrow.executionMode = executionMode;

    const recipientWallet = this.store.wallets.find(
      (w) => w.smartAccountAddress.toLowerCase() === recipientDisplay.toLowerCase()
    );
    if (recipientWallet) {
      recipientWallet.tokenBalances[token.id] = Number(((recipientWallet.tokenBalances[token.id] || 0) + payoutAmount).toFixed(4));
    }

    const remainder = escrow.amount - payoutAmount;
    if (remainder > 0) {
      const depositorWallet = this.store.wallets.find(
        (w) => w.smartAccountAddress.toLowerCase() === escrow.depositorAddress.toLowerCase()
      );
      if (depositorWallet) {
        depositorWallet.tokenBalances[token.id] = Number(((depositorWallet.tokenBalances[token.id] || 0) + remainder).toFixed(4));
      }
    }

    this.pushEvent({
      type: 'ESCROW_SETTLED',
      chainId: chain.chainId,
      tenantId: escrow.tenantId,
      summary: `${escrow.vmType === 'TRON' ? 'TIP-712' : 'EIP-712'} Settled ${payoutAmount} ${escrow.tokenSymbol} → ${recipientDisplay.slice(0, 8)}... (${escrow.id})`,
      txHash: escrow.txHash,
      feeSponsoredUsd,
      executionMode,
    });
    void this.dispatchWebhook(tenant, 'ESCROW_SETTLED', {
      escrowId: escrow.id,
      recipient: recipientDisplay,
      payoutAmount,
      symbol: escrow.tokenSymbol,
      executionMode,
      txHash: escrow.txHash,
      signature: escrow.signature,
    });
    this.persistStore();

    return { escrow, eip712DigestVerified, recoveredSigner };
  }

  getWalletBalanceForApi(tenantId: string, walletAddress: string) {
    const tenant = this.store.tenants.find((t) => t.id === tenantId);
    if (!tenant) throw new Error('Tenant not found.');
    const wallet = this.store.wallets.find(
      (w) => w.tenantId === tenantId && w.smartAccountAddress.toLowerCase() === walletAddress.toLowerCase()
    );
    if (!wallet) throw new Error('Wallet not found for tenant.');
    const assignedToken = this.store.tokens.find((t) => t.id === tenant.assignedTokenId);
    return {
      tenantId: tenant.id,
      vmType: wallet.vmType,
      smartAccountAddress: wallet.smartAccountAddress,
      chainId: wallet.chainId,
      usdcBalance: wallet.usdcBalance,
      token: assignedToken
        ? {
            id: assignedToken.id,
            standard: assignedToken.tokenStandard,
            symbol: assignedToken.symbol,
            contractAddress: assignedToken.contractAddress,
            balance: wallet.tokenBalances[assignedToken.id] || 0,
          }
        : null,
    };
  }

  buildUserPortfolio(
    tenantId: string,
    email: string,
    nativePrices?: Record<string, NativePriceQuote>,
    priceFeedStatus: 'live' | 'cached' | 'partial' = 'cached'
  ): UserPortfolioSummary {
    const cleanEmail = email.trim().toLowerCase();
    const tenant = this.store.tenants.find((t) => t.id === tenantId);
    if (!tenant) throw new Error('Tenant not found.');

    const wallets = this.store.wallets.filter(
      (w) => w.tenantId === tenant.id && w.email === cleanEmail
    );
    const chainSymbols = this.store.chains.map((c) => c.nativeSymbol);
    const quotes = nativePrices || getCachedNativePrices([...chainSymbols, 'USDC']);
    const usdcQuote = quotes['USDC'] || {
      symbol: 'USDC',
      usd: 1,
      change24hPct: 0,
      source: 'cached' as const,
      updatedAt: new Date().toISOString(),
    };

    const items: PortfolioAssetItem[] = [];
    let tokenAssetsUsd = 0;
    let stablecoinsUsd = 0;
    let nativeAssetsUsd = 0;

    const tenantTokens = this.store.tokens.filter((t) => t.tenantId === tenant.id);

    for (const wallet of wallets) {
      const chain = this.getChain(wallet.chainId);
      if (!chain) continue;

      // 1. Tenant / Factory tokens on this wallet's chain
      const tokensOnChain = tenantTokens.filter((t) => t.chainId === chain.chainId);
      const includedTokenIds = new Set<string>();
      for (const tok of tokensOnChain) {
        includedTokenIds.add(tok.id);
        const bal = Number((wallet.tokenBalances[tok.id] || 0).toFixed(4));
        const unitPriceUsd = tok.liquidityPool.initialized ? tok.liquidityPool.priceUsdc : 0;
        const usdValue = Number((bal * unitPriceUsd).toFixed(2));
        tokenAssetsUsd += usdValue;
        items.push({
          id: `${wallet.id}:tok:${tok.id}`,
          kind: 'token',
          symbol: tok.symbol,
          name: tok.name,
          standard: tok.tokenStandard,
          chainId: chain.chainId,
          chainName: chain.name,
          vmType: chain.vmType,
          walletId: wallet.id,
          walletAddress: wallet.smartAccountAddress,
          contractAddress: tok.contractAddress,
          tokenId: tok.id,
          balance: bal,
          unitPriceUsd,
          usdValue,
          change24hPct: null,
          allocationPct: 0,
        });
      }

      // Include any extra token balances held on wallet not already listed above
      for (const [tokId, rawBal] of Object.entries(wallet.tokenBalances)) {
        if (includedTokenIds.has(tokId) || !rawBal) continue;
        const tok = this.store.tokens.find((t) => t.id === tokId);
        if (!tok) continue;
        const unitPriceUsd = tok.liquidityPool.initialized ? tok.liquidityPool.priceUsdc : 0;
        const usdValue = Number((rawBal * unitPriceUsd).toFixed(2));
        tokenAssetsUsd += usdValue;
        items.push({
          id: `${wallet.id}:tok:${tok.id}`,
          kind: 'token',
          symbol: tok.symbol,
          name: tok.name,
          standard: tok.tokenStandard,
          chainId: tok.chainId,
          chainName: tok.chainName,
          vmType: tok.vmType,
          walletId: wallet.id,
          walletAddress: wallet.smartAccountAddress,
          contractAddress: tok.contractAddress,
          tokenId: tok.id,
          balance: Number(rawBal.toFixed(4)),
          unitPriceUsd,
          usdValue,
          change24hPct: null,
          allocationPct: 0,
        });
      }

      // 2. USDC on this chain
      const usdcBal = Number((wallet.usdcBalance || 0).toFixed(4));
      const usdcUsd = Number((usdcBal * usdcQuote.usd).toFixed(2));
      stablecoinsUsd += usdcUsd;
      items.push({
        id: `${wallet.id}:usdc`,
        kind: 'usdc',
        symbol: 'USDC',
        name: 'USD Coin',
        standard: chain.vmType === 'TRON' ? 'TRC-20' : 'ERC-20',
        chainId: chain.chainId,
        chainName: chain.name,
        vmType: chain.vmType,
        walletId: wallet.id,
        walletAddress: wallet.smartAccountAddress,
        contractAddress: chain.usdcAddress,
        balance: usdcBal,
        unitPriceUsd: Number(usdcQuote.usd.toFixed(4)),
        usdValue: usdcUsd,
        change24hPct: usdcQuote.change24hPct,
        allocationPct: 0,
      });

      // 3. Native gas asset (POL, ETH, TRX, etc.)
      const nativeBal = Number((wallet.nativeBalance || 0).toFixed(6));
      const nativeQuote = quotes[chain.nativeSymbol];
      const nativeUnit = nativeQuote?.usd || 0;
      const nativeUsd = Number((nativeBal * nativeUnit).toFixed(2));
      nativeAssetsUsd += nativeUsd;
      items.push({
        id: `${wallet.id}:native`,
        kind: 'native',
        symbol: chain.nativeSymbol,
        name: `${chain.shortName} (${chain.nativeSymbol})`,
        standard: 'Native Gas',
        chainId: chain.chainId,
        chainName: chain.name,
        vmType: chain.vmType,
        walletId: wallet.id,
        walletAddress: wallet.smartAccountAddress,
        contractAddress: null,
        balance: nativeBal,
        unitPriceUsd: nativeUnit,
        usdValue: nativeUsd,
        change24hPct: nativeQuote?.change24hPct ?? null,
        allocationPct: 0,
      });
    }

    const totalUsdValue = Number((tokenAssetsUsd + stablecoinsUsd + nativeAssetsUsd).toFixed(2));

    for (const item of items) {
      item.allocationPct =
        totalUsdValue > 0 ? Number(((item.usdValue / totalUsdValue) * 100).toFixed(1)) : 0;
    }

    items.sort((a, b) => {
      if (b.usdValue !== a.usdValue) return b.usdValue - a.usdValue;
      if (b.balance !== a.balance) return b.balance - a.balance;
      const rank = { token: 0, usdc: 1, native: 2 };
      return rank[a.kind] - rank[b.kind];
    });

    const latestWalletSync = wallets
      .map((w) => w.lastSyncedAt || w.createdAt)
      .sort()
      .pop();

    return {
      tenantId: tenant.id,
      email: cleanEmail,
      totalUsdValue,
      tokenAssetsUsd: Number(tokenAssetsUsd.toFixed(2)),
      stablecoinsUsd: Number(stablecoinsUsd.toFixed(2)),
      nativeAssetsUsd: Number(nativeAssetsUsd.toFixed(2)),
      ownedAssetCount: items.length,
      nonZeroAssetCount: items.filter((i) => i.balance > 0).length,
      chainCount: new Set(wallets.map((w) => w.chainId)).size,
      wallets,
      assets: items,
      nativePrices: quotes,
      priceFeedStatus,
      lastSyncedAt: latestWalletSync || new Date().toISOString(),
    };
  }

  async refreshMarketPrices(): Promise<{
    nativePrices: Record<string, NativePriceQuote>;
    status: 'live' | 'cached' | 'partial';
  }> {
    const chainSymbols = this.store.chains.map((c) => c.nativeSymbol);
    const { quotes, status } = await fetchLiveNativePrices([...chainSymbols, 'USDC'], true);
    return { nativePrices: quotes, status };
  }

  async syncUserPortfolio(input: {
    tenantId: string;
    email: string;
    syncOnChain?: boolean;
  }): Promise<UserPortfolioSummary> {
    const cleanEmail = input.email.trim().toLowerCase();
    const tenant = this.store.tenants.find((t) => t.id === input.tenantId);
    if (!tenant) throw new Error('Tenant not found.');

    const wallets = this.store.wallets.filter(
      (w) => w.tenantId === tenant.id && w.email === cleanEmail
    );
    const chainSymbols = this.store.chains.map((c) => c.nativeSymbol);
    const { quotes, status } = await fetchLiveNativePrices(
      [...chainSymbols, 'USDC'],
      Boolean(input.syncOnChain)
    );

    if (input.syncOnChain !== false && wallets.length > 0) {
      await Promise.allSettled(wallets.map((w) => this.syncWalletBalances(w.id)));

      const liveTokens = this.store.tokens.filter(
        (t) => t.tenantId === tenant.id && t.vmType === 'EVM' && t.deploymentMode !== 'ledger-settlement'
      );
      await Promise.allSettled(
        liveTokens.map(async (tok) => {
          const chain = this.getChain(tok.chainId);
          if (chain && isSafeWebhookUrl(chain.rpcUrl)) {
            await this.trySyncEvmUniswapPool(chain, tok);
          }
        })
      );
      this.persistStore();
    }

    return this.buildUserPortfolio(tenant.id, cleanEmail, quotes, status);
  }

  activateWalletChain(input: {
    tenantId: string;
    email: string;
    chainId: number;
    ownerEoa?: string;
  }): SmartWalletAccount {
    const cleanEmail = input.email.trim().toLowerCase();
    const tenant = this.store.tenants.find((t) => t.id === input.tenantId);
    if (!tenant) throw new Error('Tenant not found.');
    const targetChain = this.getChain(Number(input.chainId));
    if (!targetChain) throw new Error('Target chain adapter not found.');
    if (targetChain.status === 'paused') {
      throw new Error(`Chain ${targetChain.name} is currently paused.`);
    }

    const existingOnTarget = this.store.wallets.find(
      (w) => w.tenantId === tenant.id && w.email === cleanEmail && w.chainId === targetChain.chainId
    );
    if (existingOnTarget) return existingOnTarget;

    const existingAnyChain = this.store.wallets.find(
      (w) => w.tenantId === tenant.id && w.email === cleanEmail
    );
    if (!existingAnyChain) {
      throw new Error('Unlock your primary wallet first before activating additional chains.');
    }

    // Derive owner EVM hex strictly from user's existing authenticated wallet
    const derivedOwnerHex =
      existingAnyChain.vmType === 'TRON'
        ? tronToEvmHex(existingAnyChain.ownerEoa) || ethers.Wallet.createRandom().address
        : existingAnyChain.ownerEoa;

    const ownerAddress =
      targetChain.vmType === 'TRON' ? evmToTronAddress(derivedOwnerHex) : derivedOwnerHex;
    const relayerHex =
      targetChain.vmType === 'TRON'
        ? tronToEvmHex(targetChain.relayerVaultAddress) || '0x33e2b9d4c5e6f708192a3b4c5d6e7f8091a2b3c4'
        : targetChain.relayerVaultAddress;

    const smartAccountAddress = deterministicCreate2Address(
      relayerHex,
      `${cleanEmail}:${tenant.id}:${targetChain.chainId}`,
      `${targetChain.vmType === 'TRON' ? 'TronDelegatedWallet' : 'ArzRailRelayerAccount'}:${derivedOwnerHex}`,
      targetChain.vmType
    );

    const feeSponsoredUsd = this.chargeSponsorTank(tenant, targetChain, 'onboarding');
    const energyDelegatedUnits =
      targetChain.vmType === 'TRON' && feeSponsoredUsd > 0 ? 65_000 : 0;

    const wallet: SmartWalletAccount = {
      id: `wal_${crypto.randomBytes(4).toString('hex')}`,
      tenantId: tenant.id,
      chainId: targetChain.chainId,
      vmType: targetChain.vmType,
      email: cleanEmail,
      authMethod: existingAnyChain.authMethod,
      ownerEoa: ownerAddress,
      smartAccountAddress,
      usdcBalance: 0,
      nativeBalance: 0,
      tokenBalances: {},
      feesSponsoredUsd: feeSponsoredUsd,
      energyDelegatedUnits,
      createdAt: new Date().toISOString(),
    };

    this.store.wallets.unshift(wallet);
    this.pushEvent({
      type: 'WALLET_CREATED',
      chainId: targetChain.chainId,
      tenantId: tenant.id,
      summary: `Activated ${targetChain.name} (${targetChain.vmType}) wallet for ${cleanEmail}`,
      txHash: deterministicTxHash(`wallet-chain:${wallet.id}:${targetChain.chainId}`),
      feeSponsoredUsd,
    });
    this.persistStore();
    return wallet;
  }
}

export const chainEngine = new ArzRailEngineStore();
