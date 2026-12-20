import React, { useEffect, useState } from 'react';
import { ethers } from 'ethers';
import {
  Copy,
  Check,
  ExternalLink,
  Pause,
  Play,
  Plus,
  Flame,
  Droplets,
  Coins,
  RefreshCw,
  DownloadCloud,
  BookOpen,
  GitBranch,
} from 'lucide-react';
import { api } from '../api';
import type { DeployedToken, PlatformSnapshot } from '../types';
import { ChainIcon, shortHex } from './ChainIcon';
import { getAddressExplorerUrl, getTxExplorerUrl, isAddressValidForVm } from '../utils/explorer';

interface TokenFactoryViewProps {
  snapshot: PlatformSnapshot;
  selectedChainId: number;
  connectedSigner: string | null;
  onSnapshot: (s: PlatformSnapshot) => void;
  onOpenPlaybook?: () => void;
  onOpenMultichain?: () => void;
}

const inputClass =
  'w-full min-h-[44px] px-3 py-2 text-base sm:text-sm border border-slate-300 rounded-lg bg-white text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600 transition-colors';

const monoInputClass =
  'w-full min-h-[44px] px-3 py-2 text-base sm:text-sm font-mono tabular-nums border border-slate-300 rounded-lg bg-white text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600 transition-colors';

export const TokenFactoryView: React.FC<TokenFactoryViewProps> = ({
  snapshot,
  selectedChainId,
  connectedSigner,
  onSnapshot,
  onOpenPlaybook,
  onOpenMultichain,
}) => {
  const [tenantId, setTenantId] = useState(snapshot.tenants[0]?.id || '');
  const [chainId, setChainId] = useState(selectedChainId || snapshot.tenants[0]?.defaultChainId || 137);
  const [name, setName] = useState('');
  const [symbol, setSymbol] = useState('');
  const [decimals, setDecimals] = useState('6');
  const [initialSupply, setInitialSupply] = useState('10000000');
  const [maxSupply, setMaxSupply] = useState('10000000');
  const [maxSupplyEdited, setMaxSupplyEdited] = useState(false);
  const [mintable, setMintable] = useState(false);
  const [deployMode, setDeployMode] = useState<'ledger' | 'fee-wallet' | 'wallet' | 'import'>('ledger');
  const [importAddress, setImportAddress] = useState('');
  const [importTxHash, setImportTxHash] = useState('');

  const [busy, setBusy] = useState(false);
  const [syncingTokenId, setSyncingTokenId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [selectedTokenId, setSelectedTokenId] = useState<string>(snapshot.tokens[0]?.id || '');
  const [mintBurnAmount, setMintBurnAmount] = useState('50000');
  const [lpUsdcAmount, setLpUsdcAmount] = useState('25000');
  const [lpTokenAmount, setLpTokenAmount] = useState('50000');
  const [lpFeeTier, setLpFeeTier] = useState<500 | 3000 | 10000>(3000);
  const [searchQuery, setSearchQuery] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Sync top-header chain selection automatically
  useEffect(() => {
    if (selectedChainId) {
      setChainId(selectedChainId);
    }
  }, [selectedChainId]);

  // Auto-select first tenant when snapshot tenants populate
  useEffect(() => {
    if (!tenantId && snapshot.tenants.length > 0) {
      const first = snapshot.tenants[0];
      setTenantId(first.id);
      if (first.defaultChainId) setChainId(first.defaultChainId);
    }
  }, [snapshot.tenants, tenantId]);

  // Keep selected token valid when list updates
  useEffect(() => {
    if (!selectedTokenId && snapshot.tokens.length > 0) {
      setSelectedTokenId(snapshot.tokens[0].id);
    }
  }, [snapshot.tokens, selectedTokenId]);

  const targetChain = snapshot.chains.find((c) => c.chainId === chainId);
  const activeToken: DeployedToken | undefined =
    snapshot.tokens.find((t) => t.id === selectedTokenId) || snapshot.tokens[0];

  const handleTenantChange = (nextTenantId: string) => {
    setTenantId(nextTenantId);
    const t = snapshot.tenants.find((item) => item.id === nextTenantId);
    if (t?.defaultChainId) {
      setChainId(t.defaultChainId);
      const ch = snapshot.chains.find((c) => c.chainId === t.defaultChainId);
      if (ch?.vmType === 'TRON') setDecimals('6');
    }
  };

  const handleChainChange = (nextChainId: number) => {
    setChainId(nextChainId);
    const ch = snapshot.chains.find((c) => c.chainId === nextChainId);
    if (ch?.vmType === 'TRON') {
      setDecimals('6');
    }
  };

  const handleInitialSupplyChange = (val: string) => {
    setInitialSupply(val);
    if (!maxSupplyEdited) {
      setMaxSupply(val);
    }
  };

  const handleCopy = (id: string, val: string) => {
    navigator.clipboard.writeText(val);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1500);
  };

  const handleDeploy = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setSuccessMsg(null);

    try {
      if (deployMode === 'import') {
        const res = await api.importOnChainToken({
          tenantId,
          chainId,
          contractAddress: importAddress.trim(),
          txHash: importTxHash.trim() || undefined,
        });
        onSnapshot(res.snapshot);
        setSelectedTokenId(res.token.id);
        setImportAddress('');
        setImportTxHash('');
        setSuccessMsg(
          `Synced live on-chain ${res.token.tokenStandard} ${res.token.name} (${res.token.symbol}) from ${res.token.chainName}.`
        );
        return;
      }

      if (deployMode === 'fee-wallet') {
        if (!targetChain) {
          throw new Error('Select a target network first.');
        }
        const res = await api.deployTokenOnChain({
          tenantId,
          chainId,
          name: name.trim(),
          symbol: symbol.trim().toUpperCase(),
          decimals: Number(decimals),
          initialSupply: Number(initialSupply),
          maxSupply: Number(maxSupply || 0),
          mintable,
        });
        onSnapshot(res.snapshot);
        setSelectedTokenId(res.token.id);
        setName('');
        setSymbol('');
        setMaxSupplyEdited(false);
        setSuccessMsg(
          `Deployed real on-chain ${res.token.tokenStandard} ${res.token.name} (${res.token.symbol}) via ${targetChain.shortName} Fee Wallet at ${shortHex(res.token.contractAddress, 8, 6)}.`
        );
        return;
      }

      let liveTxHash: string | undefined;
      let liveContractAddress: string | undefined;
      let liveDeployer: string | undefined;
      let mode: DeployedToken['deploymentMode'] = 'ledger-settlement';

      if (deployMode === 'wallet') {
        if (targetChain?.vmType === 'TRON') {
          throw new Error(
            'Browser EIP-1193 signing applies to EVM chains only. Switch to the "Fee Wallet (Auto)" tab to deploy TRON TRC-20 contracts in one click from your encrypted TRON Fee Wallet.'
          );
        }
        const eth = (window as unknown as { ethereum?: ethers.Eip1193Provider }).ethereum;
        if (!eth) {
          throw new Error('No browser EVM wallet detected. Connect MetaMask/Rabby or use Ledger Mode.');
        }
        const provider = new ethers.BrowserProvider(eth);
        const net = await provider.getNetwork();
        if (Number(net.chainId) !== chainId) {
          try {
            await (eth as unknown as { request: (args: unknown) => Promise<void> }).request({
              method: 'wallet_switchEthereumChain',
              params: [{ chainId: `0x${chainId.toString(16)}` }],
            });
          } catch {
            throw new Error(`Please switch your browser wallet to Chain ID ${chainId} first.`);
          }
        }
        const signer = await provider.getSigner();
        liveDeployer = await signer.getAddress();
        if (!targetChain) throw new Error('Chain adapter not found.');

        const factoryCode = await provider.getCode(targetChain.factoryAddress);
        if (!factoryCode || factoryCode === '0x') {
          throw new Error(
            `No MultiTokenFactory contract deployed at ${targetChain.factoryAddress} on ${targetChain.name}. Configure your deployed factory address in Chains & Adapters first.`
          );
        }

        const iface = new ethers.Interface([
          'function deployToken(string name,string symbol,uint8 decimals_,uint256 initialSupply,uint256 maxSupply,address admin,string tenantId,bytes32 salt) returns (address)',
          'event TokenDeployed(address indexed tokenAddress,string indexed tenantIdHash,address indexed admin,string tenantId,string name,string symbol,uint8 decimals,uint256 initialSupply,uint256 maxSupply,bytes32 salt)',
        ]);
        const dec = Number(decimals);
        const cleanName = name.trim();
        const cleanSymbol = symbol.trim().toUpperCase();
        const salt = ethers.keccak256(ethers.toUtf8Bytes(`${tenantId}:${cleanSymbol}:${Date.now()}`));
        const data = iface.encodeFunctionData('deployToken', [
          cleanName,
          cleanSymbol,
          dec,
          ethers.parseUnits(initialSupply, dec),
          ethers.parseUnits(maxSupply || '0', dec),
          liveDeployer,
          tenantId,
          salt,
        ]);

        const tx = await signer.sendTransaction({
          to: targetChain.factoryAddress,
          data,
        });
        liveTxHash = tx.hash;
        setSuccessMsg(`Transaction ${shortHex(tx.hash)} submitted — awaiting confirmation...`);

        const receipt = await tx.wait();
        if (receipt) {
          for (const log of receipt.logs) {
            try {
              const parsed = iface.parseLog({ topics: [...log.topics], data: log.data });
              if (parsed?.name === 'TokenDeployed' && parsed.args?.tokenAddress) {
                liveContractAddress = String(parsed.args.tokenAddress);
                break;
              }
            } catch {
              // Ignore unrelated log topics
            }
          }
        }
        mode = targetChain.role === 'Testnet' ? 'live-testnet' : 'live-mainnet';
      }

      const res = await api.deployToken({
        tenantId,
        chainId,
        name,
        symbol,
        decimals: Number(decimals),
        initialSupply: Number(initialSupply),
        maxSupply: Number(maxSupply || 0),
        mintable,
        contractAddress: liveContractAddress,
        txHash: liveTxHash,
        deployerAddress: liveDeployer,
        deploymentMode: mode,
      });

      onSnapshot(res.snapshot);
      const newest = res.snapshot.tokens[0];
      if (newest) setSelectedTokenId(newest.id);
      setName('');
      setSymbol('');
      setMaxSupplyEdited(false);
      setSuccessMsg(`Deployed ${newest.tokenStandard} ${newest.name} (${newest.symbol}) on ${newest.chainName}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Token deployment failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleSyncToken = async (tokId: string) => {
    setSyncingTokenId(tokId);
    setError(null);
    setSuccessMsg(null);
    try {
      const res = await api.syncTokenOnChain(tokId);
      onSnapshot(res.snapshot);
      setSuccessMsg(
        `Synced ${res.token.symbol} on-chain state from ${res.token.chainName} (Supply: ${res.token.circulatingSupply.toLocaleString()}).`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to sync on-chain token state.');
    } finally {
      setSyncingTokenId(null);
    }
  };

  const handleTokenAdmin = async (
    action:
      | { type: 'pause' }
      | { type: 'unpause' }
      | { type: 'mint'; amount: number }
      | { type: 'burn'; amount: number }
      | { type: 'init-pool'; usdcReserve: number; tokenReserve: number; feeTierBps: 500 | 3000 | 10000 }
  ) => {
    if (!activeToken) return;
    setBusy(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const isLiveOnChain =
        action.type !== 'init-pool' &&
        (activeToken.deploymentMode === 'live-mainnet' || activeToken.deploymentMode === 'live-testnet') &&
        Boolean(snapshot.chainWallets?.[activeToken.chainId]?.hasPrivateKey);

      if (isLiveOnChain) {
        const res = await api.tokenActionOnChain(activeToken.id, action);
        onSnapshot(res.snapshot);
        setSuccessMsg(
          `Executed live on-chain ${action.type} on ${activeToken.symbol} (Tx: ${shortHex(res.result.txHash, 8, 6)}${res.result.feeDisplay ? `, fee: ${res.result.feeDisplay}` : ''}).`
        );
      } else {
        const res = await api.tokenAction(activeToken.id, action);
        onSnapshot(res.snapshot);
        setSuccessMsg(`Executed ${action.type} on ${activeToken.symbol}.`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleFundPoolOnChain = async () => {
    if (!activeToken) return;
    setBusy(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const res = await api.fundPoolOnChain(activeToken.id, {
        usdcReserve: Number(lpUsdcAmount),
        tokenReserve: Number(lpTokenAmount),
        feeTierBps: lpFeeTier,
      });
      onSnapshot(res.snapshot);
      setSuccessMsg(
        `Created & funded real Uniswap V3 pool for ${activeToken.symbol}/USDC (${shortHex(res.result.poolAddress, 8, 6)}${res.result.positionTokenId ? `, Position NFT #${res.result.positionTokenId}` : ''}, gas: ${res.result.gasCostNative} ${res.result.nativeSymbol}).`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'On-chain pool funding failed.');
    } finally {
      setBusy(false);
    }
  };

  const filteredTokens = snapshot.tokens.filter((t) => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      t.name.toLowerCase().includes(q) ||
      t.symbol.toLowerCase().includes(q) ||
      t.chainName.toLowerCase().includes(q) ||
      t.tokenStandard.toLowerCase().includes(q) ||
      t.contractAddress.toLowerCase().includes(q)
    );
  });

  const activeChain = activeToken
    ? snapshot.chains.find((c) => c.chainId === activeToken.chainId)
    : undefined;

  const uniChainSlug: Record<number, string> = {
    1: 'ethereum',
    10: 'optimism',
    56: 'bnb',
    137: 'polygon',
    8453: 'base',
    42161: 'arbitrum',
    43114: 'avalanche',
  };

  const dexPoolUrl =
    activeToken && activeChain
      ? activeToken.vmType === 'TRON'
        ? `https://sunswap.com/#/add?tokenA=${activeChain.usdcAddress}&tokenB=${activeToken.contractAddress}`
        : `https://app.uniswap.org/add/${activeChain.usdcAddress}/${activeToken.contractAddress}/${lpFeeTier}${
            uniChainSlug[activeChain.chainId] ? `?chain=${uniChainSlug[activeChain.chainId]}` : ''
          }`
      : 'https://app.uniswap.org';

  const importAddrInvalid =
    deployMode === 'import' &&
    importAddress.trim().length > 0 &&
    Boolean(targetChain) &&
    !isAddressValidForVm(importAddress, targetChain!.vmType);

  const activeContractExplorerUrl = getAddressExplorerUrl(activeChain, activeToken?.contractAddress);
  const activeTxExplorerUrl = getTxExplorerUrl(activeChain, activeToken?.txHash);

  return (
    <div className="space-y-6">
      <div className="pb-5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Multi-Chain Token Factory (ERC-20 &amp; TRON TRC-20)
          </h1>
          <p className="mt-1 text-sm text-slate-600 max-w-2xl">
            Deploy ERC-20 &amp; TRC-20 tokens across Ethereum, BNB Chain, Polygon, Base, Arbitrum, Optimism, Avalanche, and TRON — or import existing contracts with live Uniswap V3 / SunSwap V3 pool discovery.
          </p>
        </div>
        {onOpenPlaybook && (
          <button
            type="button"
            onClick={onOpenPlaybook}
            className="inline-flex items-center justify-center gap-2 min-h-[40px] px-3.5 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <BookOpen className="w-3.5 h-3.5" />
            Economics Playbook
          </button>
        )}
      </div>

      {error && (
        <div className="p-3.5 rounded-lg border border-rose-200 bg-rose-50 text-sm text-rose-800">
          {error}
        </div>
      )}
      {successMsg && (
        <div className="p-3.5 rounded-lg border border-emerald-200 bg-emerald-50 text-sm text-emerald-800">
          {successMsg}
        </div>
      )}

      {/* Deploy or Import Token Form */}
      <form onSubmit={handleDeploy} className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-slate-100 pb-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              {deployMode === 'import'
                ? `Import Existing On-Chain ${targetChain?.vmType === 'TRON' ? 'TRC-20' : 'ERC-20'}`
                : `Deploy New ${targetChain?.vmType === 'TRON' ? 'TRC-20' : 'ERC-20'} Token`}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Target Standard:{' '}
              <strong>
                {targetChain?.vmType === 'TRON'
                  ? 'TRON TRC-20 (T... Base58Check)'
                  : 'EVM ERC-20 + EIP-2612 Permit'}
              </strong>
            </p>
          </div>

          <div className="grid grid-cols-2 sm:flex items-center gap-1 p-1 bg-slate-100 rounded-lg self-stretch sm:self-start">
            <button
              type="button"
              onClick={() => setDeployMode('fee-wallet')}
              className={`min-h-[38px] px-2.5 sm:px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                deployMode === 'fee-wallet' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              Fee Wallet (Auto)
            </button>
            <button
              type="button"
              onClick={() => setDeployMode('ledger')}
              className={`min-h-[38px] px-2.5 sm:px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                deployMode === 'ledger' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              Ledger
            </button>
            <button
              type="button"
              onClick={() => setDeployMode('wallet')}
              className={`min-h-[38px] px-2.5 sm:px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap truncate ${
                deployMode === 'wallet' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              Live Signer {connectedSigner ? `(${shortHex(connectedSigner, 4, 3)})` : ''}
            </button>
            <button
              type="button"
              onClick={() => setDeployMode('import')}
              className={`min-h-[38px] px-2.5 sm:px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                deployMode === 'import' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              Import On-Chain
            </button>
          </div>
        </div>

        <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-600 leading-relaxed">
          <span className="font-semibold text-slate-900">Enterprise Issuance Hint:</span>{' '}
          {deployMode === 'import'
            ? 'Paste any already-deployed ERC-20 or TRC-20 contract address from Ethereum, BNB Chain, Polygon, Base, Arbitrum, Optimism, Avalanche, or TRON to automatically read its live supply, decimals, pause flag, and Uniswap V3 USDC liquidity pool reserves via RPC.'
            : deployMode === 'fee-wallet'
              ? snapshot.chainWallets?.[chainId]?.hasPrivateKey
                ? `Deploys a real on-chain ${targetChain?.vmType === 'TRON' ? 'TRC-20' : 'ERC-20'} directly from your encrypted ${targetChain?.shortName || ''} Fee Wallet—no browser wallet extension, TronBox, or Hardhat required.`
                : `Create and fund a ${targetChain?.shortName || 'chain'} Fee Wallet in Chains & Adapters first, then deploy your real ${targetChain?.vmType === 'TRON' ? 'TRC-20' : 'ERC-20'} in one click.`
              : deployMode === 'wallet'
                ? 'Broadcasts a real MultiTokenFactory.deployToken() transaction from your connected EVM wallet and reads the deployed contract address directly from the confirmed on-chain TokenDeployed receipt log.'
                : 'Use Ledger Mode for staging or off-chain accounting, Fee Wallet (Auto) for zero-extension EVM deploys, Live Signer for browser wallets, or Import On-Chain for Foundry/Hardhat/TronBox tokens.'}
        </div>

        {snapshot.tenants.length === 0 && (
          <div className="p-3.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
            No App Tenants provisioned yet. Create a tenant in <strong>Tenants &amp; Relayer</strong> first before deploying or importing tokens.
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">Assign to Tenant</label>
            <select
              value={tenantId}
              onChange={(e) => handleTenantChange(e.target.value)}
              className={inputClass}
            >
              {snapshot.tenants.length === 0 && <option value="">No tenants available</option>}
              {snapshot.tenants.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">Target Network</label>
            <select
              value={chainId}
              onChange={(e) => handleChainChange(Number(e.target.value))}
              className={inputClass}
            >
              {snapshot.chains.map((c) => (
                <option key={c.id} value={c.chainId} disabled={c.status === 'paused'}>
                  {c.name} ({c.vmType}) {c.status === 'paused' ? '[Paused]' : ''}
                </option>
              ))}
            </select>
          </div>

          {deployMode === 'import' ? (
            <>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  On-Chain Contract Address ({targetChain?.vmType === 'TRON' ? 'T...' : '0x...'})
                </label>
                <input
                  required
                  value={importAddress}
                  onChange={(e) => setImportAddress(e.target.value)}
                  placeholder={targetChain?.vmType === 'TRON' ? 'T...' : '0x...'}
                  className={`${monoInputClass} ${
                    importAddrInvalid ? 'border-rose-400 focus:border-rose-500 focus:ring-rose-500/20' : ''
                  }`}
                />
                {importAddrInvalid && (
                  <p className="mt-1 text-[11px] text-rose-600">
                    Invalid {targetChain?.vmType === 'TRON' ? 'TRON T...' : 'EVM 0x...'} contract address.
                  </p>
                )}
              </div>
              <div className="flex flex-col justify-end">
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Deployment Tx Hash (Optional)
                </label>
                <input
                  value={importTxHash}
                  onChange={(e) => setImportTxHash(e.target.value)}
                  placeholder="0x..."
                  className={monoInputClass}
                />
              </div>
            </>
          ) : (
            <>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">Token Name</label>
                <input
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Royal Bet Chip"
                  className={inputClass}
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">Ticker Symbol</label>
                <input
                  required
                  maxLength={12}
                  value={symbol}
                  onChange={(e) => setSymbol(e.target.value.toUpperCase())}
                  placeholder="e.g. RBC"
                  className={`${monoInputClass} uppercase`}
                />
              </div>
            </>
          )}
        </div>

        {deployMode === 'import' ? (
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={busy || !tenantId || importAddrInvalid}
              className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-60 whitespace-nowrap cursor-pointer"
            >
              <DownloadCloud className="w-4 h-4" />
              {busy ? 'Reading Chain RPC...' : `Import & Sync ${targetChain?.vmType === 'TRON' ? 'TRC-20' : 'ERC-20'}`}
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 items-end">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">Decimals</label>
              <select
                value={decimals}
                onChange={(e) => setDecimals(e.target.value)}
                className={monoInputClass}
              >
                <option value="6">6 (USDC / TRON TRC-20 standard)</option>
                <option value="18">18 (Standard EVM)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">Initial Supply</label>
              <input
                required
                type="number"
                inputMode="decimal"
                min="1"
                value={initialSupply}
                onChange={(e) => handleInitialSupplyChange(e.target.value)}
                className={monoInputClass}
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">Max Supply (0 = uncapped)</label>
              <input
                type="number"
                inputMode="decimal"
                min="0"
                value={maxSupply}
                onChange={(e) => {
                  setMaxSupply(e.target.value);
                  setMaxSupplyEdited(true);
                }}
                className={monoInputClass}
              />
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <label className="inline-flex items-center gap-2 min-h-[44px] text-sm text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={mintable}
                  onChange={(e) => setMintable(e.target.checked)}
                  className="w-4 h-4 rounded border-slate-300 text-blue-600"
                />
                Admin Mintable
              </label>

              <button
                type="submit"
                disabled={busy || !tenantId}
                className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                {busy ? 'Deploying...' : `Deploy ${targetChain?.vmType === 'TRON' ? 'TRC-20' : 'ERC-20'}`}
              </button>
            </div>
          </div>
        )}
      </form>

      {/* Split Registry + Inspector */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <div className="xl:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <h2 className="text-base font-semibold text-slate-900">Deployed Tokens</h2>
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter symbol, TRC-20, chain..."
              className="w-full sm:w-56 min-h-[40px] px-3 py-1.5 text-base sm:text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600"
            />
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-medium text-slate-500 bg-slate-50/70">
                  <th className="py-2.5 px-5">Token</th>
                  <th className="py-2.5 px-4">Chain &amp; Standard</th>
                  <th className="py-2.5 px-4 text-right">Supply</th>
                  <th className="py-2.5 px-4 text-right">USDC Price</th>
                  <th className="py-2.5 px-5 text-right">State</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredTokens.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-10 px-6 text-center text-sm text-slate-500">
                      No tokens deployed yet. Create a tenant and deploy or import an ERC-20 or TRC-20 token above.
                    </td>
                  </tr>
                ) : (
                  filteredTokens.map((tok) => {
                    const isSelected = activeToken?.id === tok.id;
                    return (
                      <tr
                        key={tok.id}
                        onClick={() => setSelectedTokenId(tok.id)}
                        className={`cursor-pointer transition-colors ${
                          isSelected ? 'bg-blue-50/60' : 'hover:bg-slate-50/80'
                        }`}
                      >
                        <td className="py-3 px-5">
                          <div className="font-medium text-slate-900">
                            {tok.name} <span className="font-mono text-xs text-slate-500">({tok.symbol})</span>
                          </div>
                          <div className="text-xs font-mono text-slate-500 mt-0.5 flex flex-wrap items-center gap-2">
                            <span>{shortHex(tok.contractAddress)}</span>
                            {(() => {
                              const omniRole = (snapshot.omnichainClusters || [])
                                .flatMap((c) => c.deployments)
                                .find((d) => d.tokenId === tok.id)?.role;
                              if (!omniRole) return null;
                              return (
                                <span
                                  className={`font-sans text-[10px] font-semibold ${
                                    omniRole === 'home' ? 'text-blue-700' : 'text-indigo-700'
                                  }`}
                                >
                                  {omniRole === 'home' ? 'Home Hub' : 'OFT Satellite'}
                                </span>
                              );
                            })()}
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          <div className="flex items-center gap-2 text-xs text-slate-700 whitespace-nowrap">
                            <ChainIcon chainId={tok.chainId} size={18} />
                            <span>{tok.chainName} · {tok.tokenStandard}</span>
                          </div>
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-xs text-slate-800">
                          {tok.circulatingSupply.toLocaleString()}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-xs text-slate-800 whitespace-nowrap">
                          {tok.liquidityPool.initialized
                            ? `$${tok.liquidityPool.priceUsdc.toFixed(4)}`
                            : 'No LP'}
                        </td>
                        <td className="py-3 px-5 text-right text-xs font-medium whitespace-nowrap">
                          <span className={tok.paused ? 'text-rose-700' : 'text-emerald-700'}>
                            {tok.paused ? 'Paused' : 'Live'}
                          </span>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Admin Governance & DEX LP Helper */}
        {activeToken && (
          <div className="xl:col-span-5 bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 border-b border-slate-100 pb-4">
              <div className="min-w-0">
                <div className="text-xs text-slate-500">
                  {activeToken.chainName} · {activeToken.tokenStandard} · {activeToken.deploymentMode}
                </div>
                <h3 className="text-lg font-semibold text-slate-900 mt-0.5 truncate">
                  {activeToken.name} ({activeToken.symbol})
                </h3>
                <div className="mt-1 flex flex-wrap items-center gap-3">
                  <button
                    onClick={() => handleCopy(activeToken.id, activeToken.contractAddress)}
                    className="inline-flex items-center gap-1.5 font-mono text-xs text-slate-600 hover:text-blue-600 cursor-pointer break-all text-left"
                  >
                    <span className="hidden sm:inline">{activeToken.contractAddress}</span>
                    <span className="sm:hidden">{shortHex(activeToken.contractAddress, 10, 8)}</span>
                    {copiedId === activeToken.id ? (
                      <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    ) : (
                      <Copy className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    )}
                  </button>
                  {activeContractExplorerUrl && (
                    <a
                      href={activeContractExplorerUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:text-blue-700"
                    >
                      Contract <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                  {activeTxExplorerUrl && (
                    <a
                      href={activeTxExplorerUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900"
                    >
                      Tx <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={syncingTokenId === activeToken.id || busy}
                  onClick={() => handleSyncToken(activeToken.id)}
                  className="inline-flex items-center gap-1.5 px-3 min-h-[40px] py-1.5 text-xs font-medium rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${syncingTokenId === activeToken.id ? 'animate-spin' : ''}`} />
                  Sync Chain
                </button>
                <button
                  onClick={() =>
                    handleTokenAdmin({ type: activeToken.paused ? 'unpause' : 'pause' })
                  }
                  disabled={busy}
                  className={`inline-flex items-center gap-1.5 px-3 min-h-[40px] py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                    activeToken.paused
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                      : 'border-rose-200 bg-rose-50 text-rose-800'
                  }`}
                >
                  {activeToken.paused ? (
                    <>
                      <Play className="w-3.5 h-3.5" /> Unpause
                    </>
                  ) : (
                    <>
                      <Pause className="w-3.5 h-3.5" /> Pause
                    </>
                  )}
                </button>
              </div>
            </div>

            {activeToken.lastSyncedAt && (
              <div className="text-[11px] font-mono text-slate-500">
                Last RPC sync: {new Date(activeToken.lastSyncedAt).toLocaleString()}
              </div>
            )}

            {(() => {
              const activeOmniDep = (snapshot.omnichainClusters || [])
                .flatMap((c) => c.deployments)
                .find((d) => d.tokenId === activeToken.id);
              const isSatellite = activeOmniDep?.role === 'satellite';
              return (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-medium text-slate-700">Supply Governance</span>
                    <div className="flex items-center gap-2.5">
                      <span className="font-mono tabular-nums text-slate-500">
                        Circulating: {activeToken.circulatingSupply.toLocaleString()} /{' '}
                        {activeToken.maxSupply === 0 ? 'Uncapped' : activeToken.maxSupply.toLocaleString()}
                      </span>
                      {onOpenMultichain && (
                        <button
                          type="button"
                          onClick={onOpenMultichain}
                          className="inline-flex items-center gap-1 font-medium text-blue-600 hover:text-blue-700 cursor-pointer"
                        >
                          <GitBranch className="w-3.5 h-3.5" />
                          {activeOmniDep ? 'Multichain OFT' : 'Go Multichain'}
                        </button>
                      )}
                    </div>
                  </div>
                  {isSatellite && (
                    <div className="p-2.5 rounded-lg bg-indigo-50 border border-indigo-200 text-[11px] text-indigo-900">
                      This is a bridged <strong>OFT Satellite</strong>. Direct minting and burning are locked so total supply stays backed 1:1 by the Home Chain—use <strong>Multichain OFT</strong> to move supply.
                    </div>
                  )}
                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                    <input
                      type="number"
                      inputMode="decimal"
                      min="1"
                      disabled={isSatellite}
                      value={mintBurnAmount}
                      onChange={(e) => setMintBurnAmount(e.target.value)}
                      className={`${monoInputClass} sm:flex-1 disabled:opacity-50`}
                    />
                    <div className="grid grid-cols-2 sm:flex items-center gap-2">
                      <button
                        type="button"
                        disabled={busy || !activeToken.mintable || isSatellite}
                        onClick={() => handleTokenAdmin({ type: 'mint', amount: Number(mintBurnAmount) })}
                        className="min-h-[44px] inline-flex items-center justify-center gap-1 px-3.5 py-2 text-xs font-medium text-slate-800 bg-slate-100 rounded-lg hover:bg-slate-200 disabled:opacity-45 cursor-pointer"
                      >
                        <Coins className="w-3.5 h-3.5" /> Mint
                      </button>
                      <button
                        type="button"
                        disabled={busy || isSatellite}
                        onClick={() => handleTokenAdmin({ type: 'burn', amount: Number(mintBurnAmount) })}
                        className="min-h-[44px] inline-flex items-center justify-center gap-1 px-3.5 py-2 text-xs font-medium text-rose-700 bg-rose-50 rounded-lg hover:bg-rose-100 disabled:opacity-45 cursor-pointer"
                      >
                        <Flame className="w-3.5 h-3.5" /> Burn
                      </button>
                    </div>
                  </div>
                </div>
              );
            })()}

            <div className="pt-4 border-t border-slate-200 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h4 className="text-sm font-semibold text-slate-900">
                    {activeChain?.dexName || 'Uniswap V3'} USDC Pool Helper
                  </h4>
                  <p className="text-xs text-slate-500">
                    Seed or sync {activeToken.symbol}/USDC liquidity for instant fee-sponsored swaps.
                  </p>
                </div>
                <Droplets className="w-4 h-4 text-blue-600 shrink-0" />
              </div>

              {activeToken.liquidityPool.initialized && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs">
                  <div>
                    <div className="text-slate-500">USDC Reserve</div>
                    <div className="font-mono font-semibold text-slate-900 tabular-nums mt-0.5">
                      ${activeToken.liquidityPool.usdcReserve.toLocaleString()}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">{activeToken.symbol} Reserve</div>
                    <div className="font-mono font-semibold text-slate-900 tabular-nums mt-0.5">
                      {activeToken.liquidityPool.tokenReserve.toLocaleString()}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">Spot Price</div>
                    <div className="font-mono font-semibold text-slate-900 tabular-nums mt-0.5">
                      ${activeToken.liquidityPool.priceUsdc.toFixed(4)}
                    </div>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-xs text-slate-600 mb-1">Add USDC</label>
                  <input
                    type="number"
                    inputMode="decimal"
                    min="1"
                    value={lpUsdcAmount}
                    onChange={(e) => setLpUsdcAmount(e.target.value)}
                    className={monoInputClass}
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-600 mb-1">Add {activeToken.symbol}</label>
                  <input
                    type="number"
                    inputMode="decimal"
                    min="1"
                    value={lpTokenAmount}
                    onChange={(e) => setLpTokenAmount(e.target.value)}
                    className={monoInputClass}
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-600 mb-1">Fee Tier</label>
                  <select
                    value={lpFeeTier}
                    onChange={(e) => setLpFeeTier(Number(e.target.value) as 500 | 3000 | 10000)}
                    className={monoInputClass}
                  >
                    <option value={500}>0.05%</option>
                    <option value={3000}>0.30%</option>
                    <option value={10000}>1.00%</option>
                  </select>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
                <span className="text-xs font-mono text-slate-500 tabular-nums">
                  Implied: 1 {activeToken.symbol} = $
                  {Number(lpTokenAmount) > 0
                    ? (Number(lpUsdcAmount) / Number(lpTokenAmount)).toFixed(4)
                    : '0.0000'}{' '}
                  USDC
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <a
                    href={dexPoolUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="min-h-[42px] inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
                  >
                    {activeChain?.dexName || 'Uniswap V3'} <ExternalLink className="w-3 h-3" />
                  </a>
                  {activeToken.vmType === 'EVM' && (
                    <button
                      type="button"
                      disabled={busy || !snapshot.chainWallets?.[activeToken.chainId]?.hasPrivateKey}
                      onClick={handleFundPoolOnChain}
                      className="min-h-[42px] px-3.5 py-1.5 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                    >
                      {busy ? 'Funding On-Chain...' : 'Fund On-Chain (Uniswap V3)'}
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      handleTokenAdmin({
                        type: 'init-pool',
                        usdcReserve: Number(lpUsdcAmount),
                        tokenReserve: Number(lpTokenAmount),
                        feeTierBps: lpFeeTier,
                      })
                    }
                    className="min-h-[42px] px-3.5 py-1.5 text-xs font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-60 cursor-pointer"
                  >
                    {activeToken.liquidityPool.initialized ? 'Record Liquidity' : 'Initialize Ledger Pool'}
                  </button>
                </div>
              </div>
              {activeToken.vmType === 'EVM' && (
                <div className="text-[11px] text-slate-600">
                  Fee Wallet USDC:{' '}
                  <strong className="font-mono text-slate-900 tabular-nums">
                    {snapshot.chainWallets?.[activeToken.chainId]?.usdcBalance != null
                      ? `${snapshot.chainWallets[activeToken.chainId].usdcBalance!.toFixed(2)} USDC`
                      : 'Check Balance in Chains'}
                  </strong>
                  {' '}· Gas:{' '}
                  <strong className="font-mono text-slate-900 tabular-nums">
                    {snapshot.chainWallets?.[activeToken.chainId]?.nativeBalance != null
                      ? `${snapshot.chainWallets[activeToken.chainId].nativeBalance!.toFixed(4)} ${activeChain?.nativeSymbol || ''}`
                      : '—'}
                  </strong>
                  . Deposit USDC + gas to your Fee Wallet to create and fund a live Uniswap V3 pool in one click.
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
