import crypto from 'node:crypto';
import { ethers } from 'ethers';
import type {
  ApiKeyRecord,
  ChainAdapter,
  DeployedToken,
  EscrowRecord,
  LedgerEvent,
  PlatformSnapshot,
  SmartWalletAccount,
  TenantApp,
} from '../src/types.ts';

interface StoredApiKey extends ApiKeyRecord {
  keyHash: string;
}

interface InternalStore {
  chains: ChainAdapter[];
  tenants: TenantApp[];
  apiKeys: StoredApiKey[];
  tokens: DeployedToken[];
  wallets: SmartWalletAccount[];
  escrows: EscrowRecord[];
  events: LedgerEvent[];
  signerNonces: Record<string, number>;
}

// Initialize server-side EIP-712 signer (reads process.env.ESCROW_SIGNER_KEY if configured,
// otherwise creates an ephemeral in-memory signer for sandbox verification).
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

export function deterministicCreate2Address(deployer: string, saltSeed: string, initHashSeed: string): string {
  const salt = ethers.keccak256(ethers.toUtf8Bytes(saltSeed));
  const initCodeHash = ethers.keccak256(ethers.toUtf8Bytes(initHashSeed));
  return ethers.getCreate2Address(checksum(deployer), salt, initCodeHash);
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

const DEFAULT_CHAINS: ChainAdapter[] = [
  {
    id: 'polygon-pos',
    chainId: 137,
    name: 'Polygon PoS',
    shortName: 'Polygon',
    role: 'Primary Hub',
    nativeSymbol: 'POL',
    rpcUrl: 'https://polygon-rpc.com',
    explorerUrl: 'https://polygonscan.com',
    factoryAddress: checksum('0x742d35cc6634c0532925a3b844bc454e4438f44e'),
    escrowRouterAddress: checksum('0x9a8f92a830a5cb89a3816e3d267cb7791c16b047'),
    usdcAddress: checksum('0x3c499c542cef5e3811e1192ce70d8cc03d5c3359'),
    uniswapV3Factory: checksum('0x1f98431c8ad98523631ae4a59f267346ea31f984'),
    entryPoint4337: checksum('0x0000000071727de22e5e9d8baf0edac6f37da032'),
    paymasterAddress: checksum('0x4e11ac10f0a4a3f6b7bd28f4a9e11c7f20a8b312'),
    avgGasSponsorUsd: 0.004,
    blockTimeSec: 2.1,
    status: 'active',
    isPrimary: true,
  },
  {
    id: 'polygon-amoy',
    chainId: 80002,
    name: 'Polygon Amoy Testnet',
    shortName: 'Amoy',
    role: 'Testnet',
    nativeSymbol: 'POL',
    rpcUrl: 'https://rpc-amoy.polygon.technology',
    explorerUrl: 'https://amoy.polygonscan.com',
    factoryAddress: checksum('0x5b38da6a701c568545dcfcb03fcb875f56beddc4'),
    escrowRouterAddress: checksum('0xab8483f64d9c6d1ecf9b849ae677dd3315835cb2'),
    usdcAddress: checksum('0x41e94eb019c0762f9bfcf9fb1e58725bfb0e7582'),
    uniswapV3Factory: checksum('0x1f98431c8ad98523631ae4a59f267346ea31f984'),
    entryPoint4337: checksum('0x0000000071727de22e5e9d8baf0edac6f37da032'),
    paymasterAddress: checksum('0x78731d3ca6b7e34ac0f824c42a7cc18a495cabab'),
    avgGasSponsorUsd: 0.001,
    blockTimeSec: 2.0,
    status: 'active',
    isPrimary: false,
  },
  {
    id: 'base-mainnet',
    chainId: 8453,
    name: 'Base Mainnet',
    shortName: 'Base',
    role: 'L2 Expansion',
    nativeSymbol: 'ETH',
    rpcUrl: 'https://mainnet.base.org',
    explorerUrl: 'https://basescan.org',
    factoryAddress: checksum('0x88a2b4597cf7f4e11129c7a3c3b5518e654d1a90'),
    escrowRouterAddress: checksum('0x2c4f91e43c87a01e98b3b87f3d192837219a0c31'),
    usdcAddress: checksum('0x833589fcd6edb6e08f4c7c32d4f71b54bda02913'),
    uniswapV3Factory: checksum('0x33128a8fc17869897dce68ed026d694621f6fdfd'),
    entryPoint4337: checksum('0x0000000071727de22e5e9d8baf0edac6f37da032'),
    paymasterAddress: checksum('0x19c2f9d1e3a8541a8b32a2f7c0d4e21889f5b120'),
    avgGasSponsorUsd: 0.006,
    blockTimeSec: 2.0,
    status: 'active',
    isPrimary: false,
  },
  {
    id: 'base-sepolia',
    chainId: 84532,
    name: 'Base Sepolia',
    shortName: 'Base Sepolia',
    role: 'Testnet',
    nativeSymbol: 'ETH',
    rpcUrl: 'https://sepolia.base.org',
    explorerUrl: 'https://sepolia.basescan.org',
    factoryAddress: checksum('0x4b20993bc481177ec7e8f571cecae8a9e22c02db'),
    escrowRouterAddress: checksum('0x617f2e2fd72fd9d5503197092ac168c91465e7f2'),
    usdcAddress: checksum('0x036cbd53842c5426634e7929541ec2318f3dcf7e'),
    uniswapV3Factory: checksum('0x4752ba5dbc23f44d87826276bf6fd6b1c372ad24'),
    entryPoint4337: checksum('0x0000000071727de22e5e9d8baf0edac6f37da032'),
    paymasterAddress: checksum('0x17f6ad8ef982297579c203069c1dbffe4348c372'),
    avgGasSponsorUsd: 0.001,
    blockTimeSec: 2.0,
    status: 'active',
    isPrimary: false,
  },
  {
    id: 'arbitrum-one',
    chainId: 42161,
    name: 'Arbitrum One',
    shortName: 'Arbitrum',
    role: 'L2 Expansion',
    nativeSymbol: 'ETH',
    rpcUrl: 'https://arb1.arbitrum.io/rpc',
    explorerUrl: 'https://arbiscan.io',
    factoryAddress: checksum('0x31a9c85d1f42b7b293c8e1f00921e34c874b6c19'),
    escrowRouterAddress: checksum('0x59f1d70ba72984ee2a99c621f4b9e2b4d187c29f'),
    usdcAddress: checksum('0xaf88d065e77c8cc2239327c5edb3a432268e5831'),
    uniswapV3Factory: checksum('0x1f98431c8ad98523631ae4a59f267346ea31f984'),
    entryPoint4337: checksum('0x0000000071727de22e5e9d8baf0edac6f37da032'),
    paymasterAddress: checksum('0x9b3a78e5f6b9f40f62d13d5f9c783049f2c89d1a'),
    avgGasSponsorUsd: 0.008,
    blockTimeSec: 0.3,
    status: 'standby',
    isPrimary: false,
  },
];

function createSeedStore(): InternalStore {
  const signerAddr = escrowSigner.address;

  const tenantBetting: TenantApp = {
    id: 'ten_apexwager',
    name: 'ApexWager Sportsbook',
    slug: 'apexwager',
    category: 'Betting & Gaming',
    primaryColor: '#1D4ED8',
    logoMonogram: 'AW',
    allowedOrigins: ['https://play.apexwager.io', 'https://staging.apexwager.io'],
    assignedTokenId: 'tok_apx_pol',
    defaultChainId: 137,
    paymasterPolicy: {
      enabled: true,
      dailyBudgetUsd: 250,
      spentTodayUsd: 42.18,
      maxUserOpGasUsd: 0.15,
      sponsorOnboarding: true,
      sponsorSwaps: true,
      sponsorTransfers: true,
      sponsorEscrow: true,
    },
    webhookUrl: 'https://api.apexwager.io/webhooks/chainrail',
    webhookSecretHint: 'whsec_...9f2a',
    escrowSignerAddress: signerAddr,
    createdAt: '2026-12-01T10:00:00.000Z',
  };

  const tenantArcade: TenantApp = {
    id: 'ten_novaplay',
    name: 'NovaPlay Arcade',
    slug: 'novaplay',
    category: 'Skill Gaming & Rewards',
    primaryColor: '#0F766E',
    logoMonogram: 'NP',
    allowedOrigins: ['https://novaplay.gg'],
    assignedTokenId: 'tok_nva_base',
    defaultChainId: 8453,
    paymasterPolicy: {
      enabled: true,
      dailyBudgetUsd: 120,
      spentTodayUsd: 14.92,
      maxUserOpGasUsd: 0.1,
      sponsorOnboarding: true,
      sponsorSwaps: true,
      sponsorTransfers: true,
      sponsorEscrow: false,
    },
    webhookUrl: 'https://hooks.novaplay.gg/settlements',
    webhookSecretHint: 'whsec_...41c8',
    escrowSignerAddress: signerAddr,
    createdAt: '2026-12-05T14:30:00.000Z',
  };

  const tokenApx: DeployedToken = {
    id: 'tok_apx_pol',
    tenantId: tenantBetting.id,
    chainId: 137,
    chainName: 'Polygon PoS',
    name: 'Apex Chip',
    symbol: 'APX',
    decimals: 6,
    initialSupply: 10_000_000,
    maxSupply: 10_000_000,
    circulatingSupply: 10_000_000,
    contractAddress: deterministicCreate2Address(DEFAULT_CHAINS[0].factoryAddress, 'apexwager:APX:137', 'ChainRailERC20:APX'),
    deployerAddress: '0x742d35Cc6634C0532925a3b844Bc454e4438f44e',
    txHash: ethers.keccak256(ethers.toUtf8Bytes('seed:deploy:APX:137')),
    paused: false,
    mintable: false,
    liquidityPool: {
      initialized: true,
      dex: 'Uniswap V3',
      poolAddress: deterministicCreate2Address(DEFAULT_CHAINS[0].uniswapV3Factory, 'APX:USDC:3000', 'UniV3Pool'),
      feeTierBps: 3000,
      usdcReserve: 125_000,
      tokenReserve: 250_000,
      priceUsdc: 0.5,
    },
    deploymentMode: 'sandbox-evm',
    createdAt: '2026-12-01T10:15:00.000Z',
  };

  const tokenApxAmoy: DeployedToken = {
    id: 'tok_apx_amoy',
    tenantId: tenantBetting.id,
    chainId: 80002,
    chainName: 'Polygon Amoy Testnet',
    name: 'Apex Chip',
    symbol: 'APX',
    decimals: 6,
    initialSupply: 1_000_000,
    maxSupply: 5_000_000,
    circulatingSupply: 1_000_000,
    contractAddress: deterministicCreate2Address(DEFAULT_CHAINS[1].factoryAddress, 'apexwager:APX:80002', 'ChainRailERC20:APX'),
    deployerAddress: '0x5B38Da6a701c568545dCfcB03FcB875f56beddC4',
    txHash: ethers.keccak256(ethers.toUtf8Bytes('seed:deploy:APX:80002')),
    paused: false,
    mintable: true,
    liquidityPool: {
      initialized: true,
      dex: 'Uniswap V3',
      poolAddress: deterministicCreate2Address(DEFAULT_CHAINS[1].uniswapV3Factory, 'APX:USDC:3000:amoy', 'UniV3Pool'),
      feeTierBps: 3000,
      usdcReserve: 25_000,
      tokenReserve: 50_000,
      priceUsdc: 0.5,
    },
    deploymentMode: 'live-testnet',
    createdAt: '2026-12-02T09:20:00.000Z',
  };

  const tokenNvaBase: DeployedToken = {
    id: 'tok_nva_base',
    tenantId: tenantArcade.id,
    chainId: 8453,
    chainName: 'Base Mainnet',
    name: 'Nova Credit',
    symbol: 'NVA',
    decimals: 18,
    initialSupply: 50_000_000,
    maxSupply: 100_000_000,
    circulatingSupply: 50_000_000,
    contractAddress: deterministicCreate2Address(DEFAULT_CHAINS[2].factoryAddress, 'novaplay:NVA:8453', 'ChainRailERC20:NVA'),
    deployerAddress: '0x88a2B4597cF7f4E11129c7A3c3b5518e654D1A90',
    txHash: ethers.keccak256(ethers.toUtf8Bytes('seed:deploy:NVA:8453')),
    paused: false,
    mintable: true,
    liquidityPool: {
      initialized: true,
      dex: 'Uniswap V3',
      poolAddress: deterministicCreate2Address(DEFAULT_CHAINS[2].uniswapV3Factory, 'NVA:USDC:500', 'UniV3Pool'),
      feeTierBps: 500,
      usdcReserve: 84_000,
      tokenReserve: 840_000,
      priceUsdc: 0.1,
    },
    deploymentMode: 'sandbox-evm',
    createdAt: '2026-12-05T15:00:00.000Z',
  };

  const demoWallet1: SmartWalletAccount = {
    id: 'wal_player_01',
    tenantId: tenantBetting.id,
    chainId: 137,
    email: 'alex.mercer@apexwager.io',
    authMethod: 'email',
    ownerEoa: '0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC',
    smartAccountAddress: deterministicCreate2Address(DEFAULT_CHAINS[0].entryPoint4337, 'alex.mercer@apexwager.io:ten_apexwager', 'ERC4337Account'),
    usdcBalance: 1250.0,
    tokenBalances: {
      [tokenApx.id]: 1840.5,
      [tokenApxAmoy.id]: 500,
    },
    gasSponsoredUsd: 0.084,
    createdAt: '2026-12-10T11:20:00.000Z',
  };

  const demoWallet2: SmartWalletAccount = {
    id: 'wal_player_02',
    tenantId: tenantArcade.id,
    chainId: 8453,
    email: 'maya.lin@novaplay.gg',
    authMethod: 'google',
    ownerEoa: '0x90F79bf6EB2c4f870365E785982E1f101E93b906',
    smartAccountAddress: deterministicCreate2Address(DEFAULT_CHAINS[2].entryPoint4337, 'maya.lin@novaplay.gg:ten_novaplay', 'ERC4337Account'),
    usdcBalance: 420.0,
    tokenBalances: {
      [tokenNvaBase.id]: 3200,
    },
    gasSponsoredUsd: 0.042,
    createdAt: '2026-12-11T16:40:00.000Z',
  };

  const seedKeys: StoredApiKey[] = [
    {
      id: 'key_apx_prod',
      tenantId: tenantBetting.id,
      label: 'ApexWager Match Settlement Server',
      keyPrefix: 'cr_live_apx94f2',
      keyHash: hashApiKey('cr_live_apx94f2_demo_only_rotate_in_prod'),
      scopes: ['wallet:auth', 'token:read', 'gasless:swap', 'escrow:settle'],
      lastUsedAt: '2026-12-16T20:42:00.000Z',
      createdAt: '2026-12-01T10:05:00.000Z',
      revoked: false,
    },
    {
      id: 'key_nva_prod',
      tenantId: tenantArcade.id,
      label: 'NovaPlay Tournament Runner',
      keyPrefix: 'cr_live_nva31c8',
      keyHash: hashApiKey('cr_live_nva31c8_demo_only_rotate_in_prod'),
      scopes: ['wallet:auth', 'token:read', 'gasless:transfer'],
      lastUsedAt: '2026-12-16T18:15:00.000Z',
      createdAt: '2026-12-05T14:40:00.000Z',
      revoked: false,
    },
  ];

  const seedEscrows: EscrowRecord[] = [
    {
      id: 'esc_match_9041',
      escrowIdBytes32: ethers.keccak256(ethers.toUtf8Bytes('match:9041:apexwager')),
      tenantId: tenantBetting.id,
      chainId: 137,
      tokenId: tokenApx.id,
      tokenSymbol: 'APX',
      depositorAddress: demoWallet1.smartAccountAddress,
      recipientAddress: null,
      amount: 250,
      payoutAmount: null,
      nonce: 1,
      deadline: Math.floor(Date.now() / 1000) + 86400,
      signature: null,
      signerAddress: signerAddr,
      status: 'LOCKED',
      txHash: ethers.keccak256(ethers.toUtf8Bytes('seed:escrow:9041')),
      createdAt: '2026-12-16T19:30:00.000Z',
      settledAt: null,
    },
  ];

  const seedEvents: LedgerEvent[] = [
    {
      id: 'evt_1',
      timestamp: '2026-12-16T19:30:00.000Z',
      type: 'ESCROW_LOCKED',
      chainId: 137,
      tenantId: tenantBetting.id,
      summary: 'Locked 250 APX into EscrowSettlementRouter for Match #9041',
      txHash: seedEscrows[0].txHash,
      gasSponsoredUsd: 0.004,
    },
    {
      id: 'evt_2',
      timestamp: '2026-12-16T17:12:00.000Z',
      type: 'GASLESS_SWAP',
      chainId: 137,
      tenantId: tenantBetting.id,
      summary: 'Sponsored swap: 200 USDC → 400 APX via Uniswap V3 (Paymaster $0.004)',
      txHash: ethers.keccak256(ethers.toUtf8Bytes('seed:swap:200usdc')),
      gasSponsoredUsd: 0.004,
    },
    {
      id: 'evt_3',
      timestamp: '2026-12-15T14:20:00.000Z',
      type: 'LP_FUNDED',
      chainId: 8453,
      tenantId: tenantArcade.id,
      summary: 'Initialized NVA/USDC Uniswap V3 pool (0.05% tier) with $84,000 USDC',
      txHash: ethers.keccak256(ethers.toUtf8Bytes('seed:lp:NVA:8453')),
      gasSponsoredUsd: 0,
    },
    {
      id: 'evt_4',
      timestamp: '2026-12-01T10:15:00.000Z',
      type: 'TOKEN_DEPLOYED',
      chainId: 137,
      tenantId: tenantBetting.id,
      summary: 'MultiTokenFactory deployed Apex Chip (APX) on Polygon PoS via CREATE2',
      txHash: tokenApx.txHash,
      gasSponsoredUsd: 0,
    },
  ];

  return {
    chains: DEFAULT_CHAINS,
    tenants: [tenantBetting, tenantArcade],
    apiKeys: seedKeys,
    tokens: [tokenApx, tokenApxAmoy, tokenNvaBase],
    wallets: [demoWallet1, demoWallet2],
    escrows: seedEscrows,
    events: seedEvents,
    signerNonces: {
      [signerAddr]: 2,
    },
  };
}

class ChainEngineStore {
  private store: InternalStore;

  constructor() {
    this.store = createSeedStore();
  }

  getSnapshot(): PlatformSnapshot {
    return {
      chains: this.store.chains,
      tenants: this.store.tenants,
      apiKeys: this.store.apiKeys.map(({ keyHash: _omit, ...rest }) => rest),
      tokens: this.store.tokens,
      wallets: this.store.wallets,
      escrows: this.store.escrows,
      events: this.store.events,
      escrowSignerAddress: escrowSigner.address,
    };
  }

  private pushEvent(event: Omit<LedgerEvent, 'id' | 'timestamp'>): LedgerEvent {
    const full: LedgerEvent = {
      ...event,
      id: `evt_${crypto.randomBytes(4).toString('hex')}`,
      timestamp: new Date().toISOString(),
    };
    this.store.events = [full, ...this.store.events].slice(0, 80);
    return full;
  }

  getChain(chainId: number): ChainAdapter | undefined {
    return this.store.chains.find((c) => c.chainId === chainId);
  }

  plugChain(input: {
    chainId: number;
    name: string;
    shortName: string;
    nativeSymbol: string;
    rpcUrl: string;
    explorerUrl: string;
    usdcAddress: string;
    uniswapV3Factory?: string;
    role?: ChainAdapter['role'];
  }): ChainAdapter {
    if (!Number.isInteger(input.chainId) || input.chainId <= 0) {
      throw new Error('Chain ID must be a positive integer.');
    }
    if (this.store.chains.some((c) => c.chainId === input.chainId)) {
      throw new Error(`Chain ID ${input.chainId} is already plugged in.`);
    }
    if (!ethers.isAddress(input.usdcAddress)) {
      throw new Error('USDC address must be a valid EVM address.');
    }

    const factoryAddress = deterministicCreate2Address(
      '0x000000000000000000000000000000000000dEaD',
      `factory:${input.chainId}`,
      'MultiTokenFactory'
    );
    const escrowRouterAddress = deterministicCreate2Address(
      '0x000000000000000000000000000000000000dEaD',
      `escrow:${input.chainId}`,
      'EscrowSettlementRouter'
    );
    const paymasterAddress = deterministicCreate2Address(
      '0x000000000000000000000000000000000000dEaD',
      `paymaster:${input.chainId}`,
      'ChainRailPaymaster'
    );

    const adapter: ChainAdapter = {
      id: `${input.shortName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${input.chainId}`,
      chainId: input.chainId,
      name: input.name.trim(),
      shortName: input.shortName.trim(),
      role: input.role || 'Custom Plugin',
      nativeSymbol: input.nativeSymbol.trim().toUpperCase(),
      rpcUrl: input.rpcUrl.trim(),
      explorerUrl: input.explorerUrl.trim(),
      factoryAddress,
      escrowRouterAddress,
      usdcAddress: ethers.getAddress(input.usdcAddress),
      uniswapV3Factory:
        input.uniswapV3Factory && ethers.isAddress(input.uniswapV3Factory)
          ? ethers.getAddress(input.uniswapV3Factory)
          : '0x1F98431c8aD98523631AE4a59f267346ea31F984',
      entryPoint4337: '0x0000000071727De22E5E9d8BAf0edAc6f37da032',
      paymasterAddress,
      avgGasSponsorUsd: 0.005,
      blockTimeSec: 2.0,
      status: 'active',
      isPrimary: false,
    };

    this.store.chains.push(adapter);
    this.pushEvent({
      type: 'CHAIN_PLUGGED',
      chainId: adapter.chainId,
      tenantId: 'platform',
      summary: `Plugged ${adapter.name} (Chain ID ${adapter.chainId}) into multi-chain adapter registry`,
      txHash: deterministicTxHash(`plug:${adapter.chainId}`),
      gasSponsoredUsd: 0,
    });
    return adapter;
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
      gasSponsoredUsd: 0,
    });
    return chain;
  }

  createTenant(input: {
    name: string;
    category: string;
    primaryColor: string;
    allowedOrigins: string[];
    defaultChainId: number;
    webhookUrl?: string;
    dailyBudgetUsd?: number;
  }): TenantApp {
    const cleanName = input.name.trim();
    if (!cleanName) throw new Error('Tenant name is required.');
    if (input.webhookUrl && !isSafeWebhookUrl(input.webhookUrl)) {
      throw new Error('Webhook URL must use http/https and cannot target private/loopback networks.');
    }

    const slug = cleanName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
    const id = `ten_${slug.slice(0, 12)}_${crypto.randomBytes(2).toString('hex')}`;
    const words = cleanName.split(/\s+/).filter(Boolean);
    const monogram =
      words.length >= 2
        ? `${words[0][0]}${words[1][0]}`.toUpperCase()
        : cleanName.slice(0, 2).toUpperCase();

    const tenant: TenantApp = {
      id,
      name: cleanName,
      slug,
      category: input.category.trim() || 'Web3 Application',
      primaryColor: /^#[0-9a-fA-F]{6}$/.test(input.primaryColor) ? input.primaryColor : '#1D4ED8',
      logoMonogram: monogram,
      allowedOrigins: input.allowedOrigins.filter(Boolean),
      assignedTokenId: null,
      defaultChainId: input.defaultChainId || 137,
      paymasterPolicy: {
        enabled: true,
        dailyBudgetUsd: Math.max(10, Number(input.dailyBudgetUsd) || 100),
        spentTodayUsd: 0,
        maxUserOpGasUsd: 0.15,
        sponsorOnboarding: true,
        sponsorSwaps: true,
        sponsorTransfers: true,
        sponsorEscrow: true,
      },
      webhookUrl: input.webhookUrl?.trim() || '',
      webhookSecretHint: `whsec_...${crypto.randomBytes(2).toString('hex')}`,
      escrowSignerAddress: escrowSigner.address,
      createdAt: new Date().toISOString(),
    };

    this.store.tenants.push(tenant);
    this.pushEvent({
      type: 'ADMIN_ACTION',
      chainId: tenant.defaultChainId,
      tenantId: tenant.id,
      summary: `Provisioned tenant "${tenant.name}" with Paymaster policy ($${tenant.paymasterPolicy.dailyBudgetUsd}/day)`,
      txHash: deterministicTxHash(`tenant:${tenant.id}`),
      gasSponsoredUsd: 0,
    });
    return tenant;
  }

  updateTenant(
    tenantId: string,
    patch: Partial<Pick<TenantApp, 'name' | 'primaryColor' | 'allowedOrigins' | 'assignedTokenId' | 'defaultChainId' | 'webhookUrl'>> & {
      paymasterPolicy?: Partial<TenantApp['paymasterPolicy']>;
    }
  ): TenantApp {
    const tenant = this.store.tenants.find((t) => t.id === tenantId);
    if (!tenant) throw new Error('Tenant not found.');

    if (patch.webhookUrl !== undefined && !isSafeWebhookUrl(patch.webhookUrl)) {
      throw new Error('Webhook URL must use http/https and cannot target private/loopback networks.');
    }

    if (patch.name !== undefined && patch.name.trim()) tenant.name = patch.name.trim();
    if (patch.primaryColor && /^#[0-9a-fA-F]{6}$/.test(patch.primaryColor)) {
      tenant.primaryColor = patch.primaryColor;
    }
    if (patch.allowedOrigins !== undefined) tenant.allowedOrigins = patch.allowedOrigins.filter(Boolean);
    if (patch.assignedTokenId !== undefined) tenant.assignedTokenId = patch.assignedTokenId;
    if (patch.defaultChainId !== undefined) tenant.defaultChainId = patch.defaultChainId;
    if (patch.webhookUrl !== undefined) tenant.webhookUrl = patch.webhookUrl.trim();
    if (patch.paymasterPolicy) {
      tenant.paymasterPolicy = { ...tenant.paymasterPolicy, ...patch.paymasterPolicy };
    }

    this.pushEvent({
      type: 'ADMIN_ACTION',
      chainId: tenant.defaultChainId,
      tenantId: tenant.id,
      summary: `Updated branding & Paymaster controls for ${tenant.name}`,
      txHash: deterministicTxHash(`update-tenant:${tenant.id}`),
      gasSponsoredUsd: 0,
    });
    return tenant;
  }

  createApiKey(tenantId: string, label: string, scopes: string[]): { record: ApiKeyRecord; rawSecret: string } {
    const tenant = this.store.tenants.find((t) => t.id === tenantId);
    if (!tenant) throw new Error('Tenant not found.');

    const randomSecret = crypto.randomBytes(20).toString('hex');
    const prefix = `cr_live_${randomSecret.slice(0, 8)}`;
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
      gasSponsoredUsd: 0,
    });

    const { keyHash: _omit, ...record } = stored;
    return { record, rawSecret };
  }

  revokeApiKey(keyId: string): ApiKeyRecord {
    const found = this.store.apiKeys.find((k) => k.id === keyId);
    if (!found) throw new Error('API key not found.');
    found.revoked = true;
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
    const contractAddress =
      input.contractAddress && ethers.isAddress(input.contractAddress)
        ? ethers.getAddress(input.contractAddress)
        : deterministicCreate2Address(
            chain.factoryAddress,
            `${tenant.id}:${symbol}:${chain.chainId}:${Date.now()}`,
            `ChainRailERC20:${symbol}`
          );

    const txHash = input.txHash && /^0x[0-9a-fA-F]{64}$/.test(input.txHash)
      ? input.txHash
      : deterministicTxHash(`deploy:${symbol}:${chain.chainId}`);

    const token: DeployedToken = {
      id: `tok_${symbol.toLowerCase().replace(/[^a-z0-9]/g, '')}_${crypto.randomBytes(3).toString('hex')}`,
      tenantId: tenant.id,
      chainId: chain.chainId,
      chainName: chain.name,
      name: input.name.trim(),
      symbol,
      decimals: Math.min(18, Math.max(0, Number(input.decimals) || 6)),
      initialSupply,
      maxSupply,
      circulatingSupply: initialSupply,
      contractAddress,
      deployerAddress:
        input.deployerAddress && ethers.isAddress(input.deployerAddress)
          ? ethers.getAddress(input.deployerAddress)
          : chain.factoryAddress,
      txHash,
      paused: false,
      mintable: Boolean(input.mintable),
      liquidityPool: {
        initialized: false,
        dex: 'Uniswap V3',
        poolAddress: null,
        feeTierBps: 3000,
        usdcReserve: 0,
        tokenReserve: 0,
        priceUsdc: 0,
      },
      deploymentMode: input.deploymentMode || (chain.role === 'Testnet' ? 'live-testnet' : 'sandbox-evm'),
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
      summary: `Deployed ${token.name} (${token.symbol}) on ${chain.name} · ${initialSupply.toLocaleString()} supply`,
      txHash,
      gasSponsoredUsd: 0,
    });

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

    if (action.type === 'pause') {
      token.paused = true;
      this.pushEvent({
        type: 'ADMIN_ACTION',
        chainId: token.chainId,
        tenantId: token.tenantId,
        summary: `Paused transfers on ${token.symbol} (${token.chainName})`,
        txHash: deterministicTxHash(`pause:${token.id}`),
        gasSponsoredUsd: 0,
      });
    } else if (action.type === 'unpause') {
      token.paused = false;
      this.pushEvent({
        type: 'ADMIN_ACTION',
        chainId: token.chainId,
        tenantId: token.tenantId,
        summary: `Resumed transfers on ${token.symbol} (${token.chainName})`,
        txHash: deterministicTxHash(`unpause:${token.id}`),
        gasSponsoredUsd: 0,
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
        gasSponsoredUsd: 0,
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
        gasSponsoredUsd: 0,
      });
    } else if (action.type === 'init-pool') {
      const usdc = Number(action.usdcReserve);
      const tokAmt = Number(action.tokenReserve);
      if (!Number.isFinite(usdc) || usdc <= 0 || !Number.isFinite(tokAmt) || tokAmt <= 0) {
        throw new Error('Pool reserves must be positive numbers.');
      }
      const poolAddress = deterministicCreate2Address(
        chain?.uniswapV3Factory || '0x1F98431c8aD98523631AE4a59f267346ea31F984',
        `${token.contractAddress}:USDC:${action.feeTierBps}`,
        'UniV3Pool'
      );
      token.liquidityPool = {
        initialized: true,
        dex: 'Uniswap V3',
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
        summary: `Funded ${token.symbol}/USDC Uniswap V3 pool (+$${usdc.toLocaleString()} USDC / +${tokAmt.toLocaleString()} ${token.symbol})`,
        txHash: deterministicTxHash(`lp:${token.id}:${usdc}`),
        gasSponsoredUsd: 0,
      });
    }

    return token;
  }

  authenticateWallet(input: {
    tenantId: string;
    email: string;
    authMethod: 'email' | 'google' | 'passkey';
    chainId?: number;
    ownerEoa?: string;
  }): SmartWalletAccount {
    const tenant = this.store.tenants.find((t) => t.id === input.tenantId);
    if (!tenant) throw new Error('Tenant not found.');

    const cleanEmail = input.email.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      throw new Error('Valid email is required for wallet authentication.');
    }

    const existing = this.store.wallets.find(
      (w) => w.tenantId === tenant.id && w.email === cleanEmail
    );
    if (existing) return existing;

    const targetChainId = input.chainId || tenant.defaultChainId;
    const chain = this.getChain(targetChainId) || this.store.chains[0];

    const ownerEoa =
      input.ownerEoa && ethers.isAddress(input.ownerEoa)
        ? ethers.getAddress(input.ownerEoa)
        : ethers.Wallet.createRandom().address;

    const smartAccountAddress = deterministicCreate2Address(
      chain.entryPoint4337,
      `${cleanEmail}:${tenant.id}`,
      `ERC4337Account:${ownerEoa}`
    );

    const sponsoredGas = tenant.paymasterPolicy.enabled && tenant.paymasterPolicy.sponsorOnboarding ? chain.avgGasSponsorUsd : 0;
    if (sponsoredGas > 0) {
      tenant.paymasterPolicy.spentTodayUsd = Number((tenant.paymasterPolicy.spentTodayUsd + sponsoredGas).toFixed(4));
    }

    const tokenBalances: Record<string, number> = {};
    if (tenant.assignedTokenId) {
      tokenBalances[tenant.assignedTokenId] = 100; // Welcome starter credit for sandbox UX
    }

    const wallet: SmartWalletAccount = {
      id: `wal_${crypto.randomBytes(4).toString('hex')}`,
      tenantId: tenant.id,
      chainId: chain.chainId,
      email: cleanEmail,
      authMethod: input.authMethod || 'email',
      ownerEoa,
      smartAccountAddress,
      usdcBalance: 500,
      tokenBalances,
      gasSponsoredUsd: sponsoredGas,
      createdAt: new Date().toISOString(),
    };

    this.store.wallets.unshift(wallet);
    this.pushEvent({
      type: 'WALLET_CREATED',
      chainId: chain.chainId,
      tenantId: tenant.id,
      summary: `Deployed non-custodial ERC-4337 Smart Wallet for ${cleanEmail} (${smartAccountAddress.slice(0, 8)}...)`,
      txHash: deterministicTxHash(`wallet:${wallet.id}`),
      gasSponsoredUsd: sponsoredGas,
    });

    return wallet;
  }

  gaslessSwap(input: {
    walletId: string;
    tokenId: string;
    usdcAmount: number;
  }): { wallet: SmartWalletAccount; tokenOut: number; gasSponsoredUsd: number; txHash: string } {
    const wallet = this.store.wallets.find((w) => w.id === input.walletId);
    if (!wallet) throw new Error('Smart wallet not found.');
    const tenant = this.store.tenants.find((t) => t.id === wallet.tenantId);
    if (!tenant) throw new Error('Tenant not found.');
    const token = this.store.tokens.find((t) => t.id === input.tokenId);
    if (!token) throw new Error('Target token not found.');
    if (token.paused) throw new Error(`${token.symbol} transfers are currently paused by admin.`);
    if (!token.liquidityPool.initialized || token.liquidityPool.usdcReserve <= 0) {
      throw new Error(`No active Uniswap V3 USDC liquidity pool for ${token.symbol}. Initialize LP first.`);
    }

    const usdcIn = Number(input.usdcAmount);
    if (!Number.isFinite(usdcIn) || usdcIn <= 0) throw new Error('Swap amount must be positive.');
    if (wallet.usdcBalance < usdcIn) throw new Error('Insufficient USDC balance in smart wallet.');

    // Constant-product Uniswap V3 quote estimation with fee tier deduction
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

    const chain = this.getChain(token.chainId);
    const gasSponsoredUsd =
      tenant.paymasterPolicy.enabled && tenant.paymasterPolicy.sponsorSwaps
        ? chain?.avgGasSponsorUsd || 0.004
        : 0;

    if (gasSponsoredUsd > 0) {
      wallet.gasSponsoredUsd = Number((wallet.gasSponsoredUsd + gasSponsoredUsd).toFixed(4));
      tenant.paymasterPolicy.spentTodayUsd = Number((tenant.paymasterPolicy.spentTodayUsd + gasSponsoredUsd).toFixed(4));
    }

    const txHash = deterministicTxHash(`swap:${wallet.id}:${token.id}:${usdcIn}`);
    this.pushEvent({
      type: 'GASLESS_SWAP',
      chainId: token.chainId,
      tenantId: tenant.id,
      summary: `Gasless Swap: ${usdcIn} USDC → ${tokenOut} ${token.symbol} for ${wallet.email}`,
      txHash,
      gasSponsoredUsd,
    });

    return { wallet, tokenOut, gasSponsoredUsd, txHash };
  }

  gaslessTransfer(input: {
    walletId: string;
    tokenId: string;
    toAddress: string;
    amount: number;
  }): { wallet: SmartWalletAccount; txHash: string; gasSponsoredUsd: number } {
    const wallet = this.store.wallets.find((w) => w.id === input.walletId);
    if (!wallet) throw new Error('Smart wallet not found.');
    const tenant = this.store.tenants.find((t) => t.id === wallet.tenantId);
    if (!tenant) throw new Error('Tenant not found.');
    const token = this.store.tokens.find((t) => t.id === input.tokenId);
    if (!token) throw new Error('Token not found.');
    if (token.paused) throw new Error(`${token.symbol} is currently paused.`);
    if (!ethers.isAddress(input.toAddress)) throw new Error('Recipient must be a valid EVM address.');

    const amount = Number(input.amount);
    if (!Number.isFinite(amount) || amount <= 0) throw new Error('Transfer amount must be positive.');
    const currentBal = wallet.tokenBalances[token.id] || 0;
    if (currentBal < amount) throw new Error(`Insufficient ${token.symbol} balance.`);

    wallet.tokenBalances[token.id] = Number((currentBal - amount).toFixed(4));
    const recipientWallet = this.store.wallets.find(
      (w) => w.smartAccountAddress.toLowerCase() === input.toAddress.toLowerCase()
    );
    if (recipientWallet) {
      recipientWallet.tokenBalances[token.id] = Number(((recipientWallet.tokenBalances[token.id] || 0) + amount).toFixed(4));
    }

    const chain = this.getChain(token.chainId);
    const gasSponsoredUsd =
      tenant.paymasterPolicy.enabled && tenant.paymasterPolicy.sponsorTransfers
        ? chain?.avgGasSponsorUsd || 0.004
        : 0;

    if (gasSponsoredUsd > 0) {
      wallet.gasSponsoredUsd = Number((wallet.gasSponsoredUsd + gasSponsoredUsd).toFixed(4));
      tenant.paymasterPolicy.spentTodayUsd = Number((tenant.paymasterPolicy.spentTodayUsd + gasSponsoredUsd).toFixed(4));
    }

    const txHash = deterministicTxHash(`transfer:${wallet.id}:${input.toAddress}:${amount}`);
    this.pushEvent({
      type: 'GASLESS_TRANSFER',
      chainId: token.chainId,
      tenantId: tenant.id,
      summary: `Gasless Transfer: ${amount} ${token.symbol} → ${input.toAddress.slice(0, 8)}...`,
      txHash,
      gasSponsoredUsd,
    });

    return { wallet, txHash, gasSponsoredUsd };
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
    if (!ethers.isAddress(input.depositorAddress)) throw new Error('Invalid depositor EVM address.');

    const amount = Number(input.amount);
    if (!Number.isFinite(amount) || amount <= 0) throw new Error('Lock amount must be positive.');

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
    const currentNonce = this.store.signerNonces[escrowSigner.address] || 1;
    this.store.signerNonces[escrowSigner.address] = currentNonce + 1;

    const txHash = deterministicTxHash(`escrow-lock:${escrowIdBytes32}`);
    const record: EscrowRecord = {
      id: escrowIdStr,
      escrowIdBytes32,
      tenantId: tenant.id,
      chainId: token.chainId,
      tokenId: token.id,
      tokenSymbol: token.symbol,
      depositorAddress: ethers.getAddress(input.depositorAddress),
      recipientAddress: null,
      amount,
      payoutAmount: null,
      nonce: currentNonce,
      deadline: Math.floor(Date.now() / 1000) + 86400,
      signature: null,
      signerAddress: escrowSigner.address,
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
      gasSponsoredUsd: 0.004,
    });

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
    if (!ethers.isAddress(input.recipientAddress)) throw new Error('Invalid recipient EVM address.');

    const payoutAmount = Number(input.payoutAmount);
    if (!Number.isFinite(payoutAmount) || payoutAmount <= 0 || payoutAmount > escrow.amount) {
      throw new Error(`Payout must be between 0 and ${escrow.amount} ${escrow.tokenSymbol}.`);
    }

    const token = this.store.tokens.find((t) => t.id === escrow.tokenId);
    const chain = this.getChain(escrow.chainId);
    if (!token || !chain) throw new Error('Associated token or chain not found.');

    const recipient = ethers.getAddress(input.recipientAddress);
    const scaledPayout = ethers.parseUnits(payoutAmount.toString(), token.decimals);

    const domain = {
      name: 'ChainRailEscrowRouter',
      version: '1',
      chainId: chain.chainId,
      verifyingContract: chain.escrowRouterAddress,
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
      token: token.contractAddress,
      recipient,
      amount: scaledPayout,
      nonce: BigInt(escrow.nonce),
      deadline: BigInt(escrow.deadline),
    };

    const signature = await escrowSigner.signTypedData(domain, types, value);
    const recoveredSigner = ethers.verifyTypedData(domain, types, value, signature);
    const eip712DigestVerified = recoveredSigner.toLowerCase() === escrowSigner.address.toLowerCase();

    if (!eip712DigestVerified) {
      throw new Error('EIP-712 verification mismatch.');
    }

    escrow.recipientAddress = recipient;
    escrow.payoutAmount = payoutAmount;
    escrow.signature = signature;
    escrow.status = 'SETTLED';
    escrow.settledAt = new Date().toISOString();
    escrow.txHash = deterministicTxHash(`escrow-settle:${escrow.escrowIdBytes32}:${recipient}`);

    const recipientWallet = this.store.wallets.find(
      (w) => w.smartAccountAddress.toLowerCase() === recipient.toLowerCase()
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
      summary: `EIP-712 Settled ${payoutAmount} ${escrow.tokenSymbol} → ${recipient.slice(0, 8)}... (${escrow.id})`,
      txHash: escrow.txHash,
      gasSponsoredUsd: 0.004,
    });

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
      smartAccountAddress: wallet.smartAccountAddress,
      chainId: wallet.chainId,
      usdcBalance: wallet.usdcBalance,
      token: assignedToken
        ? {
            id: assignedToken.id,
            symbol: assignedToken.symbol,
            contractAddress: assignedToken.contractAddress,
            balance: wallet.tokenBalances[assignedToken.id] || 0,
          }
        : null,
    };
  }
}

export const chainEngine = new ChainEngineStore();
