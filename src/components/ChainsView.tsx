import React, { useState } from 'react';
import { Plus, Copy, Check, Pause, Play } from 'lucide-react';
import { api } from '../api';
import type { ChainAdapter, PlatformSnapshot } from '../types';
import { ChainIcon, shortHex } from './ChainIcon';

interface ChainsViewProps {
  snapshot: PlatformSnapshot;
  onSnapshot: (s: PlatformSnapshot) => void;
}

const PRESET_PLUGINS = [
  {
    name: 'Optimism Mainnet',
    shortName: 'Optimism',
    chainId: '10',
    nativeSymbol: 'ETH',
    rpcUrl: 'https://mainnet.optimism.io',
    explorerUrl: 'https://optimistic.etherscan.io',
    usdcAddress: '0x0b2C639c533813f4Aa9D7837CAf62653d097Ff85',
  },
  {
    name: 'Avalanche C-Chain',
    shortName: 'Avalanche',
    chainId: '43114',
    nativeSymbol: 'AVAX',
    rpcUrl: 'https://api.avax.network/ext/bc/C/rpc',
    explorerUrl: 'https://snowtrace.io',
    usdcAddress: '0xB97EF9Ef8734C71904D8002F8b6Bc66Dd9c48a6E',
  },
  {
    name: 'BNB Smart Chain',
    shortName: 'BSC',
    chainId: '56',
    nativeSymbol: 'BNB',
    rpcUrl: 'https://bsc-dataseed.binance.org',
    explorerUrl: 'https://bscscan.com',
    usdcAddress: '0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d',
  },
];

export const ChainsView: React.FC<ChainsViewProps> = ({ snapshot, onSnapshot }) => {
  const [showPlugForm, setShowPlugForm] = useState(false);
  const [chainId, setChainId] = useState('');
  const [name, setName] = useState('');
  const [shortName, setShortName] = useState('');
  const [nativeSymbol, setNativeSymbol] = useState('ETH');
  const [rpcUrl, setRpcUrl] = useState('');
  const [explorerUrl, setExplorerUrl] = useState('');
  const [usdcAddress, setUsdcAddress] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const handleCopy = (key: string, val: string) => {
    navigator.clipboard.writeText(val);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1500);
  };

  const applyPreset = (p: (typeof PRESET_PLUGINS)[number]) => {
    setChainId(p.chainId);
    setName(p.name);
    setShortName(p.shortName);
    setNativeSymbol(p.nativeSymbol);
    setRpcUrl(p.rpcUrl);
    setExplorerUrl(p.explorerUrl);
    setUsdcAddress(p.usdcAddress);
    setShowPlugForm(true);
    setError(null);
  };

  const handlePlugChain = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await api.plugChain({
        chainId: Number(chainId),
        name,
        shortName: shortName || name,
        nativeSymbol,
        rpcUrl,
        explorerUrl,
        usdcAddress,
      });
      onSnapshot(res.snapshot);
      setShowPlugForm(false);
      setChainId('');
      setName('');
      setShortName('');
      setRpcUrl('');
      setExplorerUrl('');
      setUsdcAddress('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to register chain adapter.');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleStatus = async (chain: ChainAdapter) => {
    const nextStatus = chain.status === 'active' ? 'paused' : 'active';
    try {
      const res = await api.updateChainStatus(chain.chainId, nextStatus);
      onSnapshot(res.snapshot);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update status.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-slate-200">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Pluggable Chain Adapters
          </h1>
          <p className="mt-1 text-sm text-slate-600 max-w-2xl">
            Polygon PoS operates as the primary settlement rail. Plug in any EVM Layer-2 or AppChain
            with deterministic Factory, Escrow Router, USDC, and ERC-4337 EntryPoint v0.7 bindings.
          </p>
        </div>
        <button
          onClick={() => setShowPlugForm((v) => !v)}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          {showPlugForm ? 'Close Plugin Form' : 'Plug New EVM Chain'}
        </button>
      </div>

      {/* Quick Presets */}
      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
        <span className="font-medium text-slate-700">Quick-Plug Presets:</span>
        {PRESET_PLUGINS.map((preset) => {
          const alreadyInstalled = snapshot.chains.some((c) => c.chainId === Number(preset.chainId));
          return (
            <button
              key={preset.chainId}
              disabled={alreadyInstalled}
              onClick={() => applyPreset(preset)}
              className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed font-medium text-slate-800 transition-colors cursor-pointer"
            >
              {preset.name} ({preset.chainId}){alreadyInstalled ? ' · Installed' : ''}
            </button>
          );
        })}
      </div>

      {error && (
        <div className="p-3.5 rounded-lg border border-rose-200 bg-rose-50 text-sm text-rose-800">
          {error}
        </div>
      )}

      {showPlugForm && (
        <form
          onSubmit={handlePlugChain}
          className="bg-white border border-slate-200 rounded-xl p-6 space-y-5"
        >
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <h2 className="text-base font-semibold text-slate-900">Register EVM Chain Adapter</h2>
            <span className="text-xs text-slate-500">Computes deterministic Factory &amp; Escrow addresses</span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">Chain Name</label>
              <input
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Optimism Mainnet"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">Short Label</label>
              <input
                required
                value={shortName}
                onChange={(e) => setShortName(e.target.value)}
                placeholder="e.g. Optimism"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">Chain ID</label>
                <input
                  required
                  type="number"
                  value={chainId}
                  onChange={(e) => setChainId(e.target.value)}
                  placeholder="10"
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">Gas Token</label>
                <input
                  required
                  value={nativeSymbol}
                  onChange={(e) => setNativeSymbol(e.target.value)}
                  placeholder="ETH"
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">JSON-RPC Endpoint</label>
              <input
                required
                type="url"
                value={rpcUrl}
                onChange={(e) => setRpcUrl(e.target.value)}
                placeholder="https://mainnet.optimism.io"
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">Block Explorer URL</label>
              <input
                required
                type="url"
                value={explorerUrl}
                onChange={(e) => setExplorerUrl(e.target.value)}
                placeholder="https://optimistic.etherscan.io"
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">Canonical USDC Address</label>
              <input
                required
                value={usdcAddress}
                onChange={(e) => setUsdcAddress(e.target.value)}
                placeholder="0x..."
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
          </div>

          <div className="flex justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={() => setShowPlugForm(false)}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="px-4 py-2 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-60 cursor-pointer"
            >
              {busy ? 'Registering...' : 'Register Chain Adapter'}
            </button>
          </div>
        </form>
      )}

      {/* Adapter Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {snapshot.chains.map((chain) => {
          const tokenCount = snapshot.tokens.filter((t) => t.chainId === chain.chainId).length;
          return (
            <div key={chain.id} className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
              <div className="flex items-start justify-between gap-4">
                <div className="flex items-center gap-3">
                  <ChainIcon chainId={chain.chainId} size={32} />
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-base font-semibold text-slate-900">{chain.name}</h3>
                    </div>
                    <div className="text-xs text-slate-500 font-mono tabular-nums mt-0.5">
                      Chain ID {chain.chainId} · {chain.role} · {chain.blockTimeSec}s finality
                    </div>
                  </div>
                </div>

                <button
                  onClick={() => handleToggleStatus(chain)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                    chain.status === 'active'
                      ? 'border-slate-200 text-slate-700 hover:bg-slate-50'
                      : 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                  }`}
                >
                  {chain.status === 'active' ? (
                    <>
                      <Pause className="w-3.5 h-3.5" /> Pause Chain
                    </>
                  ) : (
                    <>
                      <Play className="w-3.5 h-3.5" /> Activate
                    </>
                  )}
                </button>
              </div>

              <div className="grid grid-cols-2 gap-x-6 gap-y-2.5 pt-3 border-t border-slate-100 text-xs">
                {[
                  ['Token Factory', chain.factoryAddress],
                  ['Escrow Router', chain.escrowRouterAddress],
                  ['Canonical USDC', chain.usdcAddress],
                  ['Paymaster', chain.paymasterAddress],
                  ['Uniswap V3 Factory', chain.uniswapV3Factory],
                  ['ERC-4337 EntryPoint', chain.entryPoint4337],
                ].map(([label, addr]) => {
                  const k = `${chain.id}:${label}`;
                  return (
                    <div key={label} className="flex items-center justify-between gap-2">
                      <span className="text-slate-500">{label}</span>
                      <button
                        onClick={() => handleCopy(k, addr)}
                        className="inline-flex items-center gap-1 font-mono text-slate-800 hover:text-blue-600 cursor-pointer"
                      >
                        {shortHex(addr, 6, 4)}
                        {copiedKey === k ? (
                          <Check className="w-3 h-3 text-emerald-600" />
                        ) : (
                          <Copy className="w-3 h-3 text-slate-400" />
                        )}
                      </button>
                    </div>
                  );
                })}
              </div>

              <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
                <span>
                  Status:{' '}
                  <strong
                    className={
                      chain.status === 'active'
                        ? 'text-emerald-700 font-medium'
                        : chain.status === 'standby'
                          ? 'text-amber-700 font-medium'
                          : 'text-rose-700 font-medium'
                    }
                  >
                    {chain.status.toUpperCase()}
                  </strong>
                </span>
                <span className="tabular-nums">{tokenCount} deployed tokens</span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
