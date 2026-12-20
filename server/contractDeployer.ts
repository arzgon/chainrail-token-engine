import fs from 'node:fs';
import path from 'node:path';
import { ethers } from 'ethers';

interface CompiledArtifact {
  abi: ethers.InterfaceAbi;
  bytecode: string;
}

interface CompiledBundle {
  compilerVersion: string;
  compiledAt: string;
  contracts: Record<string, CompiledArtifact>;
}

const BUNDLE_PATH = path.resolve(process.cwd(), 'server', 'compiledContracts.json');

let cachedBundle: CompiledBundle | null = null;

export function isCompiledBundleReady(): boolean {
  try {
    return fs.existsSync(BUNDLE_PATH);
  } catch {
    return false;
  }
}

function loadBundle(): CompiledBundle {
  if (cachedBundle) return cachedBundle;
  if (!fs.existsSync(BUNDLE_PATH)) {
    throw new Error('Compiled contracts bundle not found. Run npm run compile:contracts first.');
  }
  cachedBundle = JSON.parse(fs.readFileSync(BUNDLE_PATH, 'utf8')) as CompiledBundle;
  return cachedBundle;
}

function makeProvider(rpcUrl: string, chainId: number): ethers.JsonRpcProvider {
  return new ethers.JsonRpcProvider(rpcUrl, chainId, {
    staticNetwork: true,
    batchMaxCount: 1,
  });
}

export interface EvmDeploySuiteOutput {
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
}

export async function deployEvmPlatformSuite(opts: {
  rpcUrl: string;
  privateKey: string;
  chainId: number;
  nativeSymbol: string;
}): Promise<EvmDeploySuiteOutput> {
  const bundle = loadBundle();
  const factoryArt = bundle.contracts.MultiTokenFactory;
  const escrowArt = bundle.contracts.EscrowSettlementRouter;
  const relayerArt = bundle.contracts.SponsorRelayerVault;
  if (!factoryArt || !escrowArt || !relayerArt) {
    throw new Error('Compiled contract bundle is incomplete.');
  }

  const provider = makeProvider(opts.rpcUrl, opts.chainId);
  const wallet = new ethers.Wallet(opts.privateKey, provider);
  const deployerAddress = wallet.address;

  const balance = await provider.getBalance(deployerAddress);
  if (balance === 0n) {
    throw new Error(
      `Fee Wallet (${deployerAddress}) has 0 ${opts.nativeSymbol}. Deposit a small amount of ${opts.nativeSymbol} to cover one-time contract deployment gas, then try again.`
    );
  }

  const startBalance = balance;

  const factoryFactory = new ethers.ContractFactory(factoryArt.abi, factoryArt.bytecode, wallet);
  const factoryContract = await factoryFactory.deploy(deployerAddress);
  const factoryTx = factoryContract.deploymentTransaction();
  await factoryContract.waitForDeployment();
  const factoryAddress = await factoryContract.getAddress();

  const escrowFactory = new ethers.ContractFactory(escrowArt.abi, escrowArt.bytecode, wallet);
  const escrowContract = await escrowFactory.deploy(deployerAddress);
  const escrowTx = escrowContract.deploymentTransaction();
  await escrowContract.waitForDeployment();
  const escrowRouterAddress = await escrowContract.getAddress();

  const relayerFactory = new ethers.ContractFactory(relayerArt.abi, relayerArt.bytecode, wallet);
  const relayerContract = await relayerFactory.deploy(deployerAddress);
  const relayerTx = relayerContract.deploymentTransaction();
  await relayerContract.waitForDeployment();
  const relayerVaultAddress = await relayerContract.getAddress();

  const endBalance = await provider.getBalance(deployerAddress);
  const spent = startBalance > endBalance ? startBalance - endBalance : 0n;

  return {
    factoryAddress,
    escrowRouterAddress,
    relayerVaultAddress,
    deployerAddress,
    txHashes: {
      factory: factoryTx?.hash || '',
      escrow: escrowTx?.hash || '',
      relayer: relayerTx?.hash || '',
    },
    gasCostNative: Number(ethers.formatEther(spent)).toFixed(6),
  };
}

export async function deployEvmTokenViaFactory(opts: {
  rpcUrl: string;
  privateKey: string;
  chainId: number;
  nativeSymbol: string;
  factoryAddress: string;
  name: string;
  symbol: string;
  decimals: number;
  initialSupply: number;
  maxSupply: number;
  tenantId: string;
}): Promise<{
  contractAddress: string;
  txHash: string;
  deployerAddress: string;
}> {
  const bundle = loadBundle();
  const factoryArt = bundle.contracts.MultiTokenFactory;
  if (!factoryArt) {
    throw new Error('MultiTokenFactory bytecode missing from compiled bundle.');
  }

  const provider = makeProvider(opts.rpcUrl, opts.chainId);
  const wallet = new ethers.Wallet(opts.privateKey, provider);
  const balance = await provider.getBalance(wallet.address);
  if (balance === 0n) {
    throw new Error(
      `Fee Wallet (${wallet.address}) has 0 ${opts.nativeSymbol}. Deposit gas first before deploying live tokens.`
    );
  }

  const code = await provider.getCode(opts.factoryAddress);
  if (!code || code === '0x') {
    throw new Error(
      `MultiTokenFactory is not deployed yet on this network (${opts.factoryAddress}). Open Chains & Adapters and click Deploy Platform Contracts first.`
    );
  }

  const factory = new ethers.Contract(opts.factoryAddress, factoryArt.abi, wallet);
  const salt = ethers.keccak256(ethers.toUtf8Bytes(`${opts.tenantId}:${opts.symbol}:${Date.now()}`));
  const initUnits = ethers.parseUnits(String(opts.initialSupply), opts.decimals);
  const maxUnits = opts.maxSupply > 0 ? ethers.parseUnits(String(opts.maxSupply), opts.decimals) : 0n;

  const tx = await factory.deployToken(
    opts.name,
    opts.symbol,
    opts.decimals,
    initUnits,
    maxUnits,
    wallet.address,
    opts.tenantId,
    salt
  );
  const receipt = await tx.wait();
  if (!receipt) {
    throw new Error('Transaction receipt missing after deployment.');
  }

  const iface = new ethers.Interface(factoryArt.abi);
  let deployedAddr = '';
  for (const log of receipt.logs) {
    try {
      const parsed = iface.parseLog({ topics: [...log.topics], data: log.data });
      if (parsed?.name === 'TokenDeployed' && parsed.args?.tokenAddress) {
        deployedAddr = String(parsed.args.tokenAddress);
        break;
      }
    } catch {
      // Skip non-matching logs
    }
  }

  if (!deployedAddr) {
    throw new Error('Token deployed transaction confirmed, but TokenDeployed event was not found.');
  }

  return {
    contractAddress: deployedAddr,
    txHash: receipt.hash,
    deployerAddress: wallet.address,
  };
}

export const UNISWAP_V3_POSITION_MANAGERS: Record<number, string> = {
  1: '0xC36442b4a4522E871399CD717aBDD847Ab11FE88',
  10: '0xC36442b4a4522E871399CD717aBDD847Ab11FE88',
  56: '0x7b8A01B39D58278b5DE7e48c8449c9f4F5170613',
  137: '0xC36442b4a4522E871399CD717aBDD847Ab11FE88',
  8453: '0x03a520b32C04BF3bEEf7BEb72E919cf822Ed34f1',
  42161: '0xC36442b4a4522E871399CD717aBDD847Ab11FE88',
  43114: '0x655C406EBFa14EE2006250925e54ec43AD184f8B',
  84532: '0x27F971cb582BF9E50F397e4d29a5C7A34f11faA2',
  421614: '0x6b2937Bde17889EDCf8fbD8dE31C3C2a70Bc4d65',
  11155111: '0x1238536071E1c677A632429e3655c799b22cDA52',
};

const ERC20_MIN_ABI = [
  'function balanceOf(address owner) view returns (uint256)',
  'function decimals() view returns (uint8)',
  'function allowance(address owner, address spender) view returns (uint256)',
  'function approve(address spender, uint256 value) returns (bool)',
  'function mint(address to, uint256 amount)',
  'function burn(uint256 value)',
  'function pause()',
  'function unpause()',
];

const UNISWAP_V3_NPM_ABI = [
  'function factory() view returns (address)',
  'function createAndInitializePoolIfNecessary(address token0, address token1, uint24 fee, uint160 sqrtPriceX96) payable returns (address pool)',
  'function mint((address token0, address token1, uint24 fee, int24 tickLower, int24 tickUpper, uint256 amount0Desired, uint256 amount1Desired, uint256 amount0Min, uint256 amount1Min, address recipient, uint256 deadline)) payable returns (uint256 tokenId, uint128 liquidity, uint256 amount0, uint256 amount1)',
  'event IncreaseLiquidity(uint256 indexed tokenId, uint128 liquidity, uint256 amount0, uint256 amount1)',
];

const UNISWAP_V3_FACTORY_ABI = [
  'function getPool(address tokenA, address tokenB, uint24 fee) view returns (address pool)',
];

function bigIntSqrt(value: bigint): bigint {
  if (value < 0n) throw new Error('Square root of negative number');
  if (value < 2n) return value;
  let x0 = value / 2n;
  let x1 = (x0 + value / x0) / 2n;
  while (x1 < x0) {
    x0 = x1;
    x1 = (x0 + value / x0) / 2n;
  }
  return x0;
}

function getFullRangeTicks(feeTierBps: 500 | 3000 | 10000): { tickLower: number; tickUpper: number } {
  const tickSpacing = feeTierBps === 500 ? 10 : feeTierBps === 3000 ? 60 : 200;
  const maxTick = Math.floor(887272 / tickSpacing) * tickSpacing;
  return { tickLower: -maxTick, tickUpper: maxTick };
}

export async function readEvmErc20Balance(opts: {
  rpcUrl: string;
  chainId: number;
  tokenAddress: string;
  ownerAddress: string;
}): Promise<number | null> {
  if (!ethers.isAddress(opts.tokenAddress) || !ethers.isAddress(opts.ownerAddress)) return null;
  const provider = makeProvider(opts.rpcUrl, opts.chainId);
  const code = await provider.getCode(opts.tokenAddress);
  if (!code || code === '0x') return null;
  const token = new ethers.Contract(opts.tokenAddress, ERC20_MIN_ABI, provider);
  const [rawBal, dec] = await Promise.all([
    token.balanceOf(opts.ownerAddress) as Promise<bigint>,
    token.decimals().catch(() => 6) as Promise<number | bigint>,
  ]);
  return Number(Number(ethers.formatUnits(rawBal, Number(dec))).toFixed(4));
}

export async function bindEscrowTenantSignerOnChain(opts: {
  rpcUrl: string;
  privateKey: string;
  chainId: number;
  escrowRouterAddress: string;
  tenantId: string;
  signerAddress: string;
}): Promise<{ txHash: string }> {
  const bundle = loadBundle();
  const escrowArt = bundle.contracts.EscrowSettlementRouter;
  if (!escrowArt) throw new Error('EscrowSettlementRouter ABI missing.');

  const provider = makeProvider(opts.rpcUrl, opts.chainId);
  const wallet = new ethers.Wallet(opts.privateKey, provider);
  const code = await provider.getCode(opts.escrowRouterAddress);
  if (!code || code === '0x') {
    throw new Error('EscrowSettlementRouter is not deployed on this chain yet. Deploy Platform Contracts first.');
  }

  const escrow = new ethers.Contract(opts.escrowRouterAddress, escrowArt.abi, wallet);
  const tx = await escrow.setTenantSigner(opts.tenantId, opts.signerAddress);
  const receipt = await tx.wait();
  return { txHash: receipt?.hash || tx.hash };
}

export async function fundRelayerTenantTankOnChain(opts: {
  rpcUrl: string;
  privateKey: string;
  chainId: number;
  nativeSymbol: string;
  relayerVaultAddress: string;
  tenantId: string;
  amountNative: number;
}): Promise<{ txHash: string; amountNative: string; tankBalanceNative: string }> {
  const bundle = loadBundle();
  const relayerArt = bundle.contracts.SponsorRelayerVault;
  if (!relayerArt) throw new Error('SponsorRelayerVault ABI missing.');

  const provider = makeProvider(opts.rpcUrl, opts.chainId);
  const wallet = new ethers.Wallet(opts.privateKey, provider);
  const code = await provider.getCode(opts.relayerVaultAddress);
  if (!code || code === '0x') {
    throw new Error('SponsorRelayerVault is not deployed on this chain yet. Deploy Platform Contracts first.');
  }

  const valueWei = ethers.parseEther(String(opts.amountNative));
  const balance = await provider.getBalance(wallet.address);
  if (balance <= valueWei) {
    throw new Error(
      `Insufficient ${opts.nativeSymbol} in Fee Wallet (${Number(ethers.formatEther(balance)).toFixed(4)} ${opts.nativeSymbol}). Deposit more ${opts.nativeSymbol} to cover the tank deposit plus gas.`
    );
  }

  const relayer = new ethers.Contract(opts.relayerVaultAddress, relayerArt.abi, wallet);
  const tx = await relayer.fundTenantTank(opts.tenantId, { value: valueWei });
  const receipt = await tx.wait();
  const newTankWei = (await relayer.tenantGasTanks(opts.tenantId)) as bigint;

  return {
    txHash: receipt?.hash || tx.hash,
    amountNative: String(opts.amountNative),
    tankBalanceNative: Number(ethers.formatEther(newTankWei)).toFixed(6),
  };
}

export async function executeEvmTokenAdminOnChain(opts: {
  rpcUrl: string;
  privateKey: string;
  chainId: number;
  nativeSymbol: string;
  contractAddress: string;
  decimals: number;
  action:
    | { type: 'pause' }
    | { type: 'unpause' }
    | { type: 'mint'; amount: number }
    | { type: 'burn'; amount: number };
}): Promise<{ txHash: string }> {
  const provider = makeProvider(opts.rpcUrl, opts.chainId);
  const wallet = new ethers.Wallet(opts.privateKey, provider);
  const bal = await provider.getBalance(wallet.address);
  if (bal === 0n) {
    throw new Error(`Fee Wallet has 0 ${opts.nativeSymbol}. Deposit gas before executing on-chain token actions.`);
  }

  const token = new ethers.Contract(opts.contractAddress, ERC20_MIN_ABI, wallet);
  let tx;
  if (opts.action.type === 'pause') {
    tx = await token.pause();
  } else if (opts.action.type === 'unpause') {
    tx = await token.unpause();
  } else if (opts.action.type === 'mint') {
    tx = await token.mint(wallet.address, ethers.parseUnits(String(opts.action.amount), opts.decimals));
  } else {
    tx = await token.burn(ethers.parseUnits(String(opts.action.amount), opts.decimals));
  }
  const receipt = await tx.wait();
  return { txHash: receipt?.hash || tx.hash };
}

export async function createAndFundUniswapV3Pool(opts: {
  rpcUrl: string;
  privateKey: string;
  chainId: number;
  nativeSymbol: string;
  tokenAddress: string;
  tokenDecimals: number;
  usdcAddress: string;
  usdcReserve: number;
  tokenReserve: number;
  feeTierBps: 500 | 3000 | 10000;
}): Promise<{
  poolAddress: string;
  positionTokenId: string;
  txHash: string;
  positionManagerAddress: string;
  gasCostNative: string;
}> {
  const npmAddress = UNISWAP_V3_POSITION_MANAGERS[opts.chainId];
  if (!npmAddress) {
    throw new Error(
      `No canonical Uniswap V3 PositionManager configured for chain ID ${opts.chainId}. Supported networks: Ethereum (1), Optimism (10), BNB Chain (56), Polygon (137), Base (8453), Arbitrum (42161), Avalanche (43114), Base Sepolia (84532), Arbitrum Sepolia (421614), and Sepolia (11155111).`
    );
  }

  const provider = makeProvider(opts.rpcUrl, opts.chainId);
  const wallet = new ethers.Wallet(opts.privateKey, provider);
  const startBalance = await provider.getBalance(wallet.address);
  if (startBalance === 0n) {
    throw new Error(`Fee Wallet (${wallet.address}) has 0 ${opts.nativeSymbol}. Deposit gas first.`);
  }

  const npmCode = await provider.getCode(npmAddress);
  if (!npmCode || npmCode === '0x') {
    throw new Error(`Uniswap V3 PositionManager not found at ${npmAddress} on chain ${opts.chainId}.`);
  }

  const usdcContract = new ethers.Contract(opts.usdcAddress, ERC20_MIN_ABI, wallet);
  const tokenContract = new ethers.Contract(opts.tokenAddress, ERC20_MIN_ABI, wallet);
  const usdcDecimals = Number(await usdcContract.decimals().catch(() => 6));

  const usdcAmountRaw = ethers.parseUnits(String(opts.usdcReserve), usdcDecimals);
  const tokenAmountRaw = ethers.parseUnits(String(opts.tokenReserve), opts.tokenDecimals);

  const [usdcBal, tokenBal] = await Promise.all([
    usdcContract.balanceOf(wallet.address) as Promise<bigint>,
    tokenContract.balanceOf(wallet.address) as Promise<bigint>,
  ]);

  if (usdcBal < usdcAmountRaw) {
    throw new Error(
      `Fee Wallet holds ${Number(ethers.formatUnits(usdcBal, usdcDecimals)).toFixed(2)} USDC, need ${opts.usdcReserve} USDC. Deposit USDC to the Fee Wallet Deposit QR first.`
    );
  }
  if (tokenBal < tokenAmountRaw) {
    throw new Error(
      `Fee Wallet holds ${Number(ethers.formatUnits(tokenBal, opts.tokenDecimals)).toFixed(2)} tokens, need ${opts.tokenReserve}. Mint or transfer tokens to the Fee Wallet first.`
    );
  }

  const tokenLower = opts.tokenAddress.toLowerCase();
  const usdcLower = opts.usdcAddress.toLowerCase();
  if (tokenLower === usdcLower) {
    throw new Error('Token address cannot match USDC address.');
  }

  const tokenIs0 = tokenLower < usdcLower;
  const token0 = tokenIs0 ? ethers.getAddress(opts.tokenAddress) : ethers.getAddress(opts.usdcAddress);
  const token1 = tokenIs0 ? ethers.getAddress(opts.usdcAddress) : ethers.getAddress(opts.tokenAddress);
  const amount0Desired = tokenIs0 ? tokenAmountRaw : usdcAmountRaw;
  const amount1Desired = tokenIs0 ? usdcAmountRaw : tokenAmountRaw;

  const Q192 = 1n << 192n;
  const sqrtPriceX96 = bigIntSqrt((amount1Desired * Q192) / amount0Desired);

  const npm = new ethers.Contract(npmAddress, UNISWAP_V3_NPM_ABI, wallet);

  const initTx = await npm.createAndInitializePoolIfNecessary(token0, token1, opts.feeTierBps, sqrtPriceX96);
  await initTx.wait();

  const [usdcAllowance, tokenAllowance] = await Promise.all([
    usdcContract.allowance(wallet.address, npmAddress) as Promise<bigint>,
    tokenContract.allowance(wallet.address, npmAddress) as Promise<bigint>,
  ]);

  if (usdcAllowance < usdcAmountRaw) {
    const appTx = await usdcContract.approve(npmAddress, usdcAmountRaw);
    await appTx.wait();
  }
  if (tokenAllowance < tokenAmountRaw) {
    const appTx = await tokenContract.approve(npmAddress, tokenAmountRaw);
    await appTx.wait();
  }

  const { tickLower, tickUpper } = getFullRangeTicks(opts.feeTierBps);
  const deadline = Math.floor(Date.now() / 1000) + 1200;

  const mintTx = await npm.mint({
    token0,
    token1,
    fee: opts.feeTierBps,
    tickLower,
    tickUpper,
    amount0Desired,
    amount1Desired,
    amount0Min: (amount0Desired * 98n) / 100n,
    amount1Min: (amount1Desired * 98n) / 100n,
    recipient: wallet.address,
    deadline,
  });
  const receipt = await mintTx.wait();

  let positionTokenId = '';
  const npmIface = new ethers.Interface(UNISWAP_V3_NPM_ABI);
  if (receipt?.logs) {
    for (const log of receipt.logs) {
      try {
        const parsed = npmIface.parseLog({ topics: [...log.topics], data: log.data });
        if (parsed?.name === 'IncreaseLiquidity' && parsed.args?.tokenId != null) {
          positionTokenId = String(parsed.args.tokenId);
          break;
        }
      } catch {
        // Ignore unrelated log
      }
    }
  }

  const factoryAddr = (await npm.factory()) as string;
  const factoryContract = new ethers.Contract(factoryAddr, UNISWAP_V3_FACTORY_ABI, provider);
  const poolAddress = (await factoryContract.getPool(token0, token1, opts.feeTierBps)) as string;

  const endBalance = await provider.getBalance(wallet.address);
  const spent = startBalance > endBalance ? startBalance - endBalance : 0n;

  return {
    poolAddress,
    positionTokenId,
    txHash: receipt?.hash || mintTx.hash,
    positionManagerAddress: npmAddress,
    gasCostNative: Number(ethers.formatEther(spent)).toFixed(6),
  };
}

export async function deployEvmHomeLockbox(opts: {
  rpcUrl: string;
  privateKey: string;
  chainId: number;
  nativeSymbol: string;
  canonicalTokenAddress: string;
  canonicalMaxSupplyUnits: bigint;
  messagingEndpoint: string;
  frameworkCode: 0 | 1 | 2;
}): Promise<{
  lockboxAddress: string;
  txHash: string;
  deployerAddress: string;
  gasCostNative: string;
}> {
  const bundle = loadBundle();
  const art = bundle.contracts.ArzRailHomeLockbox;
  if (!art) {
    throw new Error('ArzRailHomeLockbox artifact missing. Run npm run compile:contracts first.');
  }

  const provider = makeProvider(opts.rpcUrl, opts.chainId);
  const wallet = new ethers.Wallet(opts.privateKey, provider);
  const startBalance = await provider.getBalance(wallet.address);
  if (startBalance === 0n) {
    throw new Error(
      `Fee Wallet (${wallet.address}) has 0 ${opts.nativeSymbol}. Deposit gas before deploying the Home Lockbox.`
    );
  }

  const factory = new ethers.ContractFactory(art.abi, art.bytecode, wallet);
  const endpoint =
    opts.messagingEndpoint && /^0x[0-9a-fA-F]{40}$/.test(opts.messagingEndpoint)
      ? opts.messagingEndpoint
      : ethers.ZeroAddress;
  const contract = await factory.deploy(
    opts.canonicalTokenAddress,
    opts.canonicalMaxSupplyUnits,
    wallet.address,
    endpoint,
    opts.frameworkCode
  );
  const deployTx = contract.deploymentTransaction();
  await contract.waitForDeployment();
  const lockboxAddress = await contract.getAddress();

  const endBalance = await provider.getBalance(wallet.address);
  const spent = startBalance > endBalance ? startBalance - endBalance : 0n;

  return {
    lockboxAddress,
    txHash: deployTx?.hash || '',
    deployerAddress: wallet.address,
    gasCostNative: Number(ethers.formatEther(spent)).toFixed(6),
  };
}

export async function deployEvmSatelliteOft(opts: {
  rpcUrl: string;
  privateKey: string;
  chainId: number;
  nativeSymbol: string;
  name: string;
  symbol: string;
  decimals: number;
  homeChainId: number;
  homeDomain: number;
  globalMaxSupplyUnits: bigint;
  messagingEndpoint: string;
  homeLockboxPeerBytes32: string;
}): Promise<{
  satelliteAddress: string;
  txHash: string;
  deployerAddress: string;
  gasCostNative: string;
}> {
  const bundle = loadBundle();
  const art = bundle.contracts.ArzRailSatelliteOFT;
  if (!art) {
    throw new Error('ArzRailSatelliteOFT artifact missing. Run npm run compile:contracts first.');
  }

  const provider = makeProvider(opts.rpcUrl, opts.chainId);
  const wallet = new ethers.Wallet(opts.privateKey, provider);
  const startBalance = await provider.getBalance(wallet.address);
  if (startBalance === 0n) {
    throw new Error(
      `Fee Wallet (${wallet.address}) has 0 ${opts.nativeSymbol}. Deposit gas before deploying the Satellite OFT.`
    );
  }

  const factory = new ethers.ContractFactory(art.abi, art.bytecode, wallet);
  const endpoint =
    opts.messagingEndpoint && /^0x[0-9a-fA-F]{40}$/.test(opts.messagingEndpoint)
      ? opts.messagingEndpoint
      : ethers.ZeroAddress;
  const contract = await factory.deploy(
    opts.name,
    opts.symbol,
    opts.decimals,
    opts.homeChainId,
    opts.homeDomain,
    opts.globalMaxSupplyUnits,
    wallet.address,
    endpoint,
    opts.homeLockboxPeerBytes32
  );
  const deployTx = contract.deploymentTransaction();
  await contract.waitForDeployment();
  const satelliteAddress = await contract.getAddress();

  const endBalance = await provider.getBalance(wallet.address);
  const spent = startBalance > endBalance ? startBalance - endBalance : 0n;

  return {
    satelliteAddress,
    txHash: deployTx?.hash || '',
    deployerAddress: wallet.address,
    gasCostNative: Number(ethers.formatEther(spent)).toFixed(6),
  };
}

export async function configureOmnichainPeerOnChain(opts: {
  rpcUrl: string;
  privateKey: string;
  chainId: number;
  contractAddress: string;
  remoteDomain: number;
  peerBytes32: string;
  dailyCapUnits: bigint;
}): Promise<{ txHash: string }> {
  const provider = makeProvider(opts.rpcUrl, opts.chainId);
  const wallet = new ethers.Wallet(opts.privateKey, provider);
  const abi = [
    'function setPeer(uint64 remoteDomain, bytes32 peer, uint256 dailyCap) external',
  ];
  const contract = new ethers.Contract(opts.contractAddress, abi, wallet);
  const tx = await contract.setPeer(opts.remoteDomain, opts.peerBytes32, opts.dailyCapUnits);
  const receipt = await tx.wait();
  return { txHash: receipt?.hash || tx.hash };
}

export async function readEvmOmnichainState(opts: {
  rpcUrl: string;
  chainId: number;
  tokenAddress: string;
  decimals: number;
  lockboxAddress?: string | null;
}): Promise<{
  totalSupply: number;
  lockedSupply: number | null;
}> {
  const provider = makeProvider(opts.rpcUrl, opts.chainId);
  const erc20 = new ethers.Contract(
    opts.tokenAddress,
    ['function totalSupply() view returns (uint256)'],
    provider
  );
  const rawSupply = (await erc20.totalSupply()) as bigint;
  const totalSupply = Number(ethers.formatUnits(rawSupply, opts.decimals));

  let lockedSupply: number | null = null;
  if (opts.lockboxAddress && /^0x[0-9a-fA-F]{40}$/.test(opts.lockboxAddress)) {
    const lockbox = new ethers.Contract(
      opts.lockboxAddress,
      ['function lockedSupply() view returns (uint256)'],
      provider
    );
    const rawLocked = (await lockbox.lockedSupply()) as bigint;
    lockedSupply = Number(ethers.formatUnits(rawLocked, opts.decimals));
  }
  return { totalSupply, lockedSupply };
}

