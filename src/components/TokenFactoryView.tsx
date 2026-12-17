import React, { useState } from 'react';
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
} from 'lucide-react';
import { api } from '../api';
import type { DeployedToken, PlatformSnapshot } from '../types';
import { ChainIcon, shortHex } from './ChainIcon';

interface TokenFactoryViewProps {
  snapshot: PlatformSnapshot;
  selectedChainId: number;
  connectedSigner: string | null;
  onSnapshot: (s: PlatformSnapshot) => void;
}

export const TokenFactoryView: React.FC<TokenFactoryViewProps> = ({
  snapshot,
  selectedChainId,
  connectedSigner,
  onSnapshot,
}) => {
  const [tenantId, setTenantId] = useState(snapshot.tenants[0]?.id || '');
  const [chainId, setChainId] = useState(selectedChainId || 137);
  const [name, setName] = useState('');
  const [symbol, setSymbol] = useState('');
  const [decimals, setDecimals] = useState('6');
  const [initialSupply, setInitialSupply] = useState('10000000');
  const [maxSupply, setMaxSupply] = useState('10000000');
  const [mintable, setMintable] = useState(false);
  const [deployMode, setDeployMode] = useState<'ledger' | 'wallet'>('ledger');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [selectedTokenId, setSelectedTokenId] = useState<string>(snapshot.tokens[0]?.id || '');
  const [mintBurnAmount, setMintBurnAmount] = useState('50000');
  const [lpUsdcAmount, setLpUsdcAmount] = useState('25000');
  const [lpTokenAmount, setLpTokenAmount] = useState('50000');
  const [lpFeeTier, setLpFeeTier] = useState<500 | 3000 | 10000>(3000);
  const [searchQuery, setSearchQuery] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const targetChain = snapshot.chains.find((c) => c.chainId === chainId);
  const activeToken: DeployedToken | undefined =
    snapshot.tokens.find((t) => t.id === selectedTokenId) || snapshot.tokens[0];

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
      let liveTxHash: string | undefined;
      let liveContractAddress: string | undefined;
      let liveDeployer: string | undefined;
      let mode: DeployedToken['deploymentMode'] = 'ledger-settlement';

      if (deployMode === 'wallet') {
        if (targetChain?.vmType === 'TRON') {
          throw new Error('Live browser signer currently supports EVM wallets (Polygon/Base). Use Ledger Mode for TRON TRC-20.');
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

        const iface = new ethers.Interface([
          'function deployToken(string name,string symbol,uint8 decimals_,uint256 initialSupply,uint256 maxSupply,address admin,string tenantId,bytes32 salt) returns (address)',
        ]);
        const dec = Number(decimals);
        const salt = ethers.keccak256(ethers.toUtf8Bytes(`${tenantId}:${symbol}:${Date.now()}`));
        const data = iface.encodeFunctionData('deployToken', [
          name.trim(),
          symbol.trim().toUpperCase(),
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
        liveContractAddress = ethers.getCreate2Address(
          targetChain.factoryAddress,
          ethers.keccak256(
            ethers.AbiCoder.defaultAbiCoder().encode(
              ['address', 'string', 'string', 'bytes32'],
              [liveDeployer, tenantId, symbol.trim().toUpperCase(), salt]
            )
          ),
          ethers.keccak256(ethers.toUtf8Bytes(`ArzRailERC20:${symbol.trim().toUpperCase()}`))
        );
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
      setSuccessMsg(`Deployed ${newest.tokenStandard} ${newest.name} (${newest.symbol}) on ${newest.chainName}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Token deployment failed.');
    } finally {
      setBusy(false);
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
      const res = await api.tokenAction(activeToken.id, action);
      onSnapshot(res.snapshot);
      setSuccessMsg(`Executed ${action.type} on ${activeToken.symbol}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed.');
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

  const dexPoolUrl =
    activeToken && activeChain
      ? activeToken.vmType === 'TRON'
        ? `https://sunswap.com/#/add?tokenA=${activeChain.usdcAddress}&tokenB=${activeToken.contractAddress}`
        : `https://app.uniswap.org/add/${activeChain.usdcAddress}/${activeToken.contractAddress}/${lpFeeTier}`
      : 'https://app.uniswap.org';

  return (
    <div className="space-y-6">
      <div className="pb-5 border-b border-slate-200">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
          Multi-Chain Token Factory (ERC-20 &amp; TRON TRC-20)
        </h1>
        <p className="mt-1 text-sm text-slate-600 max-w-2xl">
          Deploy standard ERC-20 tokens on Polygon/Base/Arbitrum or TRC-20 tokens on TRON Mainnet
          &amp; Nile Testnet. Manage supply caps, emergency pause, and Uniswap V3 / SunSwap V3 USDC pools.
        </p>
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

      {/* Deploy New Token Form */}
      <form onSubmit={handleDeploy} className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Deploy New {targetChain?.vmType === 'TRON' ? 'TRC-20' : 'ERC-20'} Token
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Target Standard: <strong>{targetChain?.vmType === 'TRON' ? 'TRON TRC-20 (T... Base58Check)' : 'EVM ERC-20 + EIP-2612 Permit'}</strong>
            </p>
          </div>
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg self-start">
            <button
              type="button"
              onClick={() => setDeployMode('ledger')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                deployMode === 'ledger' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
              }`}
            >
              Ledger Mode
            </button>
            <button
              type="button"
              onClick={() => setDeployMode('wallet')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                deployMode === 'wallet' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
              }`}
            >
              Live Signer {connectedSigner ? `(${shortHex(connectedSigner)})` : ''}
            </button>
          </div>
        </div>

        {snapshot.tenants.length === 0 && (
          <div className="p-3.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
            No App Tenants provisioned yet. Create a tenant in <strong>Tenants &amp; Relayer</strong> first before deploying tokens.
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">Assign to Tenant</label>
            <select
              value={tenantId}
              onChange={(e) => setTenantId(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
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
              onChange={(e) => setChainId(Number(e.target.value))}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
            >
              {snapshot.chains.map((c) => (
                <option key={c.id} value={c.chainId} disabled={c.status === 'paused'}>
                  {c.name} ({c.vmType}) {c.status === 'paused' ? '[Paused]' : ''}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">Token Name</label>
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Royal Bet Chip"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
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
              className="w-full px-3 py-2 text-sm font-mono uppercase border border-slate-300 rounded-lg"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-4 gap-4 items-end">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">Decimals</label>
            <select
              value={decimals}
              onChange={(e) => setDecimals(e.target.value)}
              className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg bg-white"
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
              min="1"
              value={initialSupply}
              onChange={(e) => setInitialSupply(e.target.value)}
              className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">Max Supply (0 = uncapped)</label>
            <input
              type="number"
              min="0"
              value={maxSupply}
              onChange={(e) => setMaxSupply(e.target.value)}
              className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg"
            />
          </div>

          <div className="flex items-center justify-between gap-3">
            <label className="inline-flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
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
              className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              {busy ? 'Deploying...' : `Deploy ${targetChain?.vmType === 'TRON' ? 'TRC-20' : 'ERC-20'}`}
            </button>
          </div>
        </div>
      </form>

      {/* Split Registry + Inspector */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <div className="xl:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
            <h2 className="text-base font-semibold text-slate-900">Deployed Tokens</h2>
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter symbol, TRC-20, chain..."
              className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg w-56"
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
                      No tokens deployed yet. Create a tenant and deploy your first ERC-20 or TRC-20 above.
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
                        <div className="text-xs font-mono text-slate-500 mt-0.5">
                          {shortHex(tok.contractAddress)}
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2 text-xs text-slate-700">
                          <ChainIcon chainId={tok.chainId} size={18} />
                          <span>{tok.chainName} · {tok.tokenStandard}</span>
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-xs text-slate-800">
                        {tok.circulatingSupply.toLocaleString()}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-xs text-slate-800">
                        {tok.liquidityPool.initialized
                          ? `$${tok.liquidityPool.priceUsdc.toFixed(4)}`
                          : 'No LP'}
                      </td>
                      <td className="py-3 px-5 text-right text-xs font-medium">
                        <span className={tok.paused ? 'text-rose-700' : 'text-emerald-700'}>
                          {tok.paused ? 'Paused' : 'Live'}
                        </span>
                      </td>
                    </tr>
                  );
                }))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Admin Governance & DEX LP Helper */}
        {activeToken && (
          <div className="xl:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-6">
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-4">
              <div>
                <div className="text-xs text-slate-500">
                  {activeToken.chainName} · {activeToken.tokenStandard} · {activeToken.deploymentMode}
                </div>
                <h3 className="text-lg font-semibold text-slate-900 mt-0.5">
                  {activeToken.name} ({activeToken.symbol})
                </h3>
                <button
                  onClick={() => handleCopy(activeToken.id, activeToken.contractAddress)}
                  className="mt-1 inline-flex items-center gap-1.5 font-mono text-xs text-slate-600 hover:text-blue-600 cursor-pointer"
                >
                  {activeToken.contractAddress}
                  {copiedId === activeToken.id ? (
                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                  ) : (
                    <Copy className="w-3.5 h-3.5 text-slate-400" />
                  )}
                </button>
              </div>
              <button
                onClick={() =>
                  handleTokenAdmin({ type: activeToken.paused ? 'unpause' : 'pause' })
                }
                disabled={busy}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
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
                    <Pause className="w-3.5 h-3.5" /> Emergency Pause
                  </>
                )}
              </button>
            </div>

            <div className="space-y-3">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-slate-700">Supply Governance</span>
                <span className="font-mono tabular-nums text-slate-500">
                  Circulating: {activeToken.circulatingSupply.toLocaleString()} /{' '}
                  {activeToken.maxSupply === 0 ? 'Uncapped' : activeToken.maxSupply.toLocaleString()}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min="1"
                  value={mintBurnAmount}
                  onChange={(e) => setMintBurnAmount(e.target.value)}
                  className="flex-1 px-3 py-2 text-xs font-mono tabular-nums border border-slate-300 rounded-lg"
                />
                <button
                  type="button"
                  disabled={busy || !activeToken.mintable}
                  onClick={() => handleTokenAdmin({ type: 'mint', amount: Number(mintBurnAmount) })}
                  className="inline-flex items-center gap-1 px-3 py-2 text-xs font-medium text-slate-800 bg-slate-100 rounded-lg hover:bg-slate-200 disabled:opacity-45 cursor-pointer"
                >
                  <Coins className="w-3.5 h-3.5" /> Mint
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleTokenAdmin({ type: 'burn', amount: Number(mintBurnAmount) })}
                  className="inline-flex items-center gap-1 px-3 py-2 text-xs font-medium text-rose-700 bg-rose-50 rounded-lg hover:bg-rose-100 disabled:opacity-45 cursor-pointer"
                >
                  <Flame className="w-3.5 h-3.5" /> Burn
                </button>
              </div>
            </div>

            <div className="pt-4 border-t border-slate-200 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h4 className="text-sm font-semibold text-slate-900">
                    {activeChain?.dexName || 'Uniswap V3'} USDC Pool Helper
                  </h4>
                  <p className="text-xs text-slate-500">
                    Seed or top-up {activeToken.symbol}/USDC liquidity for instant fee-sponsored swaps.
                  </p>
                </div>
                <Droplets className="w-4 h-4 text-blue-600 shrink-0" />
              </div>

              {activeToken.liquidityPool.initialized && (
                <div className="grid grid-cols-3 gap-2 p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs">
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

              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-xs text-slate-600 mb-1">Add USDC</label>
                  <input
                    type="number"
                    min="1"
                    value={lpUsdcAmount}
                    onChange={(e) => setLpUsdcAmount(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-600 mb-1">Add {activeToken.symbol}</label>
                  <input
                    type="number"
                    min="1"
                    value={lpTokenAmount}
                    onChange={(e) => setLpTokenAmount(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-600 mb-1">Fee Tier</label>
                  <select
                    value={lpFeeTier}
                    onChange={(e) => setLpFeeTier(Number(e.target.value) as 500 | 3000 | 10000)}
                    className="w-full px-2 py-1.5 text-xs font-mono border border-slate-300 rounded-lg bg-white"
                  >
                    <option value={500}>0.05%</option>
                    <option value={3000}>0.30%</option>
                    <option value={10000}>1.00%</option>
                  </select>
                </div>
              </div>

              <div className="flex items-center justify-between gap-3 pt-1">
                <span className="text-xs font-mono text-slate-500 tabular-nums">
                  Implied: 1 {activeToken.symbol} = $
                  {Number(lpTokenAmount) > 0
                    ? (Number(lpUsdcAmount) / Number(lpTokenAmount)).toFixed(4)
                    : '0.0000'}{' '}
                  USDC
                </span>
                <div className="flex items-center gap-2">
                  <a
                    href={dexPoolUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
                  >
                    {activeChain?.dexName || 'Uniswap V3'} <ExternalLink className="w-3 h-3" />
                  </a>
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
                    className="px-3 py-1.5 text-xs font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-60 cursor-pointer"
                  >
                    {activeToken.liquidityPool.initialized ? 'Add Liquidity' : 'Initialize Pool'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
