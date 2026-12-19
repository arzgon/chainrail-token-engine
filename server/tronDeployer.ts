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
const BASE58_ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

let cachedBundle: CompiledBundle | null = null;

function loadBundle(): CompiledBundle {
  if (cachedBundle) return cachedBundle;
  if (!fs.existsSync(BUNDLE_PATH)) {
    throw new Error('Compiled contracts bundle not found. Run npm run compile:contracts first.');
  }
  cachedBundle = JSON.parse(fs.readFileSync(BUNDLE_PATH, 'utf8')) as CompiledBundle;
  return cachedBundle;
}

function base58Encode(bytes: Uint8Array): string {
  let num = BigInt('0x' + Buffer.from(bytes).toString('hex'));
  let out = '';
  while (num > 0n) {
    const rem = Number(num % 58n);
    out = BASE58_ALPHABET[rem] + out;
    num = num / 58n;
  }
  for (let i = 0; i < bytes.length && bytes[i] === 0; i++) {
    out = '1' + out;
  }
  return out;
}

function base58Decode(str: string): Uint8Array {
  let num = 0n;
  for (const ch of str) {
    const idx = BASE58_ALPHABET.indexOf(ch);
    if (idx === -1) throw new Error(`Invalid Base58 character in TRON address: ${ch}`);
    num = num * 58n + BigInt(idx);
  }
  let hex = num.toString(16);
  if (hex.length % 2 !== 0) hex = '0' + hex;
  const raw = Buffer.from(hex, 'hex');
  let leadingZeros = 0;
  for (const ch of str) {
    if (ch === '1') leadingZeros++;
    else break;
  }
  return leadingZeros > 0 ? Buffer.concat([Buffer.alloc(leadingZeros), raw]) : raw;
}

export function tronBase58ToHex41(addr: string): string {
  const clean = addr.trim();
  if (/^41[0-9a-fA-F]{40}$/.test(clean)) return clean.toLowerCase();
  if (/^0x[0-9a-fA-F]{40}$/.test(clean)) return '41' + clean.slice(2).toLowerCase();
  const decoded = base58Decode(clean);
  if (decoded.length !== 25) {
    throw new Error(`Invalid TRON Base58 address length: ${clean}`);
  }
  const payload = decoded.subarray(0, 21);
  const checksum = decoded.subarray(21, 25);
  const hash1 = Buffer.from(ethers.getBytes(ethers.sha256(payload)));
  const hash2 = Buffer.from(ethers.getBytes(ethers.sha256(hash1)));
  if (!Buffer.from(checksum).equals(hash2.subarray(0, 4))) {
    throw new Error(`Invalid TRON Base58 checksum: ${clean}`);
  }
  return Buffer.from(payload).toString('hex').toLowerCase();
}

export function tronHex41ToBase58(hex41: string): string {
  const clean = hex41.replace(/^0x/, '').toLowerCase();
  const payloadHex = clean.length === 40 ? `41${clean}` : clean;
  if (!/^41[0-9a-f]{40}$/.test(payloadHex)) {
    throw new Error(`Invalid TRON hex41 address: ${hex41}`);
  }
  const payload = Buffer.from(payloadHex, 'hex');
  const hash1 = Buffer.from(ethers.getBytes(ethers.sha256(payload)));
  const hash2 = Buffer.from(ethers.getBytes(ethers.sha256(hash1)));
  return base58Encode(Buffer.concat([payload, hash2.subarray(0, 4)]));
}

export function tronToEvmAddress(addr: string): string {
  const hex41 = tronBase58ToHex41(addr);
  return ethers.getAddress('0x' + hex41.slice(2));
}

export function privateKeyToTronHex41(privateKey: string): string {
  const wallet = new ethers.Wallet(privateKey.startsWith('0x') ? privateKey : `0x${privateKey}`);
  return '41' + wallet.address.slice(2).toLowerCase();
}

export function signTronTxId(txId: string, privateKey: string): string {
  const normalizedPk = privateKey.startsWith('0x') ? privateKey : `0x${privateKey}`;
  const sk = new ethers.SigningKey(normalizedPk);
  const sig = sk.sign(`0x${txId.replace(/^0x/, '')}`);
  const r = sig.r.slice(2).padStart(64, '0');
  const s = sig.s.slice(2).padStart(64, '0');
  const v = sig.yParity.toString(16).padStart(2, '0');
  return `${r}${s}${v}`;
}

interface TronApiResponse {
  result?: boolean | { result?: boolean; message?: string };
  txID?: string;
  raw_data?: unknown;
  raw_data_hex?: string;
  transaction?: {
    txID: string;
    raw_data: unknown;
    raw_data_hex: string;
  };
  constant_result?: string[];
  code?: string;
  message?: string;
  contract_address?: string;
}

function decodeHexMessage(msg?: string): string {
  if (!msg) return '';
  if (/^[0-9a-fA-F]+$/.test(msg) && msg.length % 2 === 0) {
    try {
      const decoded = Buffer.from(msg, 'hex').toString('utf8');
      if (/^[\x20-\x7e]+$/.test(decoded)) return decoded;
    } catch {
      // Fallback to raw message
    }
  }
  return msg;
}

function buildHeaders(apiKey?: string | null): Record<string, string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (apiKey?.trim()) headers['TRON-PRO-API-KEY'] = apiKey.trim();
  return headers;
}

async function tronPost(
  rpcUrl: string,
  endpoint: string,
  body: Record<string, unknown>,
  apiKey?: string | null,
  timeoutMs = 12000
): Promise<TronApiResponse> {
  const base = rpcUrl.replace(/\/$/, '');
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${base}${endpoint}`, {
      method: 'POST',
      headers: buildHeaders(apiKey),
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`TRON RPC HTTP ${res.status}: ${text.slice(0, 160) || res.statusText}`);
    }
    return (await res.json()) as TronApiResponse;
  } finally {
    clearTimeout(timeout);
  }
}

async function getTronBalanceSun(
  rpcUrl: string,
  hex41: string,
  apiKey?: string | null
): Promise<bigint> {
  const data = (await tronPost(
    rpcUrl,
    '/wallet/getaccount',
    { address: hex41, visible: false },
    apiKey,
    6000
  )) as { balance?: number };
  return BigInt(Math.max(0, Math.floor(data?.balance || 0)));
}

async function waitForTronTxReceipt(
  rpcUrl: string,
  txId: string,
  apiKey?: string | null,
  maxWaitMs = 24000
): Promise<{ contractAddressBase58?: string; feeTrx: string }> {
  const deadline = Date.now() + maxWaitMs;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 2500));
    const info = (await tronPost(
      rpcUrl,
      '/wallet/gettransactioninfobyid',
      { value: txId },
      apiKey,
      8000
    )) as {
      id?: string;
      fee?: number;
      contract_address?: string;
      receipt?: { result?: string };
      resMessage?: string;
    };

    if (info && info.id) {
      if (info.receipt?.result && info.receipt.result !== 'SUCCESS') {
        const msg = decodeHexMessage(info.resMessage) || info.receipt.result;
        throw new Error(`TRON transaction ${txId.slice(0, 12)}… failed: ${msg}`);
      }
      return {
        contractAddressBase58: info.contract_address ? tronHex41ToBase58(info.contract_address) : undefined,
        feeTrx: ((info.fee || 0) / 1e6).toFixed(4),
      };
    }
  }
  return { feeTrx: '0.0000' };
}

export async function readTronTrc20Balance(opts: {
  rpcUrl: string;
  contractAddress: string;
  ownerAddress: string;
  apiKey?: string | null;
}): Promise<number | null> {
  const contractHex41 = tronBase58ToHex41(opts.contractAddress);
  const ownerHex41 = tronBase58ToHex41(opts.ownerAddress);
  const ownerEvm = '0x' + ownerHex41.slice(2);

  const coder = ethers.AbiCoder.defaultAbiCoder();
  const balParam = coder.encode(['address'], [ownerEvm]).slice(2);

  const [balRes, decRes] = await Promise.all([
    tronPost(
      opts.rpcUrl,
      '/wallet/triggerconstantcontract',
      {
        owner_address: ownerHex41,
        contract_address: contractHex41,
        function_selector: 'balanceOf(address)',
        parameter: balParam,
        visible: false,
      },
      opts.apiKey,
      6000
    ),
    tronPost(
      opts.rpcUrl,
      '/wallet/triggerconstantcontract',
      {
        owner_address: ownerHex41,
        contract_address: contractHex41,
        function_selector: 'decimals()',
        parameter: '',
        visible: false,
      },
      opts.apiKey,
      6000
    ).catch(() => null),
  ]);

  const balHex = balRes.constant_result?.[0];
  if (!balHex) return null;
  const rawBal = BigInt('0x' + balHex);
  const decHex = decRes?.constant_result?.[0];
  const decimals = decHex ? Number(BigInt('0x' + decHex)) : 6;
  return Number(Number(ethers.formatUnits(rawBal, decimals)).toFixed(4));
}

export async function deployTronContract(opts: {
  rpcUrl: string;
  privateKey: string;
  apiKey?: string | null;
  contractName: 'TronTokenFactory' | 'ChainRailTRC20';
  constructorParamsHex?: string;
  feeLimitSun?: number;
}): Promise<{
  contractAddress: string;
  txHash: string;
  deployerAddress: string;
  feeTrx: string;
}> {
  const bundle = loadBundle();
  const artifact = bundle.contracts[opts.contractName];
  if (!artifact) {
    throw new Error(`TRON contract artifact ${opts.contractName} missing from server/compiledContracts.json.`);
  }

  const ownerHex41 = privateKeyToTronHex41(opts.privateKey);
  const deployerAddress = tronHex41ToBase58(ownerHex41);

  const balSun = await getTronBalanceSun(opts.rpcUrl, ownerHex41, opts.apiKey);
  if (balSun === 0n) {
    throw new Error(
      `TRON Fee Wallet (${deployerAddress}) has 0 TRX. Deposit TRX to cover TRON Energy/deployment fees, then try again.`
    );
  }

  const unsignedTx = await tronPost(
    opts.rpcUrl,
    '/wallet/deploycontract',
    {
      abi: JSON.stringify(artifact.abi),
      bytecode: artifact.bytecode.replace(/^0x/, ''),
      owner_address: ownerHex41,
      fee_limit: opts.feeLimitSun ?? 1_000_000_000,
      call_value: 0,
      consume_user_resource_percent: 100,
      origin_energy_limit: 10_000_000,
      name: opts.contractName,
      parameter: (opts.constructorParamsHex || '').replace(/^0x/, ''),
      visible: false,
    },
    opts.apiKey
  );

  if (!unsignedTx.txID || !unsignedTx.raw_data_hex) {
    throw new Error(
      `Failed to build TRON deploy transaction: ${decodeHexMessage(unsignedTx.message) || unsignedTx.code || 'Unknown error'}`
    );
  }

  const signature = signTronTxId(unsignedTx.txID, opts.privateKey);
  const broadcast = await tronPost(
    opts.rpcUrl,
    '/wallet/broadcasttransaction',
    {
      visible: false,
      signature: [signature],
      txID: unsignedTx.txID,
      raw_data: unsignedTx.raw_data,
      raw_data_hex: unsignedTx.raw_data_hex,
    },
    opts.apiKey
  );

  const ok = broadcast.result === true || (typeof broadcast.result === 'object' && broadcast.result?.result === true);
  if (!ok) {
    throw new Error(
      `TRON broadcast rejected: ${decodeHexMessage(broadcast.message) || broadcast.code || 'Check TRX balance & Energy'}`
    );
  }

  const expectedAddress = unsignedTx.contract_address
    ? tronHex41ToBase58(unsignedTx.contract_address)
    : '';
  const receipt = await waitForTronTxReceipt(opts.rpcUrl, unsignedTx.txID, opts.apiKey);

  return {
    contractAddress: receipt.contractAddressBase58 || expectedAddress,
    txHash: unsignedTx.txID,
    deployerAddress,
    feeTrx: receipt.feeTrx,
  };
}

export async function deployTronTokenDirect(opts: {
  rpcUrl: string;
  privateKey: string;
  apiKey?: string | null;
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
  feeTrx: string;
}> {
  const ownerHex41 = privateKeyToTronHex41(opts.privateKey);
  const adminEvm = '0x' + ownerHex41.slice(2);
  const initUnits = ethers.parseUnits(String(opts.initialSupply), opts.decimals);
  const maxUnits = opts.maxSupply > 0 ? ethers.parseUnits(String(opts.maxSupply), opts.decimals) : 0n;

  const coder = ethers.AbiCoder.defaultAbiCoder();
  const paramsHex = coder.encode(
    ['string', 'string', 'uint8', 'uint256', 'uint256', 'address', 'string'],
    [opts.name, opts.symbol, opts.decimals, initUnits, maxUnits, adminEvm, opts.tenantId]
  );

  return deployTronContract({
    rpcUrl: opts.rpcUrl,
    privateKey: opts.privateKey,
    apiKey: opts.apiKey,
    contractName: 'ChainRailTRC20',
    constructorParamsHex: paramsHex,
    feeLimitSun: 1_000_000_000,
  });
}

export async function executeTronTokenAdminCall(opts: {
  rpcUrl: string;
  privateKey: string;
  apiKey?: string | null;
  contractAddress: string;
  action:
    | { type: 'pause' }
    | { type: 'unpause' }
    | { type: 'mint'; amount: number; decimals: number };
}): Promise<{ txHash: string; feeTrx: string }> {
  const ownerHex41 = privateKeyToTronHex41(opts.privateKey);
  const contractHex41 = tronBase58ToHex41(opts.contractAddress);
  const adminEvm = '0x' + ownerHex41.slice(2);
  const coder = ethers.AbiCoder.defaultAbiCoder();

  let selector: string;
  let paramHex: string;

  if (opts.action.type === 'pause') {
    selector = 'setPaused(bool)';
    paramHex = coder.encode(['bool'], [true]).slice(2);
  } else if (opts.action.type === 'unpause') {
    selector = 'setPaused(bool)';
    paramHex = coder.encode(['bool'], [false]).slice(2);
  } else {
    const units = ethers.parseUnits(String(opts.action.amount), opts.action.decimals);
    selector = 'mint(address,uint256)';
    paramHex = coder.encode(['address', 'uint256'], [adminEvm, units]).slice(2);
  }

  const trigger = await tronPost(
    opts.rpcUrl,
    '/wallet/triggersmartcontract',
    {
      owner_address: ownerHex41,
      contract_address: contractHex41,
      function_selector: selector,
      parameter: paramHex,
      fee_limit: 200_000_000,
      call_value: 0,
      visible: false,
    },
    opts.apiKey
  );

  if (!trigger.transaction?.txID || !trigger.transaction.raw_data_hex) {
    const errMsg =
      typeof trigger.result === 'object' ? decodeHexMessage(trigger.result?.message) : '';
    throw new Error(`TRON contract call failed to build: ${errMsg || trigger.message || 'Check admin ownership'}`);
  }

  const signature = signTronTxId(trigger.transaction.txID, opts.privateKey);
  const broadcast = await tronPost(
    opts.rpcUrl,
    '/wallet/broadcasttransaction',
    {
      visible: false,
      signature: [signature],
      txID: trigger.transaction.txID,
      raw_data: trigger.transaction.raw_data,
      raw_data_hex: trigger.transaction.raw_data_hex,
    },
    opts.apiKey
  );

  const ok = broadcast.result === true || (typeof broadcast.result === 'object' && broadcast.result?.result === true);
  if (!ok) {
    throw new Error(`TRON broadcast rejected: ${decodeHexMessage(broadcast.message) || broadcast.code || 'Rejected'}`);
  }

  const receipt = await waitForTronTxReceipt(opts.rpcUrl, trigger.transaction.txID, opts.apiKey);
  return {
    txHash: trigger.transaction.txID,
    feeTrx: receipt.feeTrx,
  };
}
