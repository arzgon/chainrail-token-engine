import React, { useState } from 'react';
import {
  Plus,
  Copy,
  Check,
  Pause,
  Play,
  Activity,
  SlidersHorizontal,
  Save,
  ExternalLink,
} from 'lucide-react';
import { api } from '../api';
import type { ChainAdapter, PlatformSnapshot, RpcPingResult, VMType } from '../types';
import { ChainIcon, shortHex } from './ChainIcon';
import { getAddressExplorerUrl, isAddressValidForVm } from '../utils/explorer';

interface ChainsViewProps {
  snapshot: PlatformSnapshot;
  onSnapshot: (s: PlatformSnapshot) => void;
}

const PRESET_PLUGINS = [
  {
    name: 'Optimism Mainnet',
    shortName: 'Optimism',
    vmType: 'EVM' as VMType,
    chainId: '10',
    nativeSymbol: 'ETH',
    rpcUrl: 'https://mainnet.optimism.io',
    explorerUrl: 'https://optimistic.etherscan.io',
    usdcAddress: '0x0b2C639c533813f4Aa9D7837CAf62653d097Ff85',
  },
  {
    name: 'Avalanche C-Chain',
    shortName: 'Avalanche',
    vmType: 'EVM' as VMType,
    chainId: '43114',
    nativeSymbol: 'AVAX',
    rpcUrl: 'https://api.avax.network/ext/bc/C/rpc',
    explorerUrl: 'https://snowtrace.io',
    usdcAddress: '0xB97EF9Ef8734C71904D8002F8b6Bc66Dd9c48a6E',
  },
  {
    name: 'TRON Shasta Testnet',
    shortName: 'TRON Shasta',
    vmType: 'TRON' as VMType,
    chainId: '2494104990',
    nativeSymbol: 'TRX',
    rpcUrl: 'https://api.shasta.trongrid.io',
    explorerUrl: 'https://shasta.tronscan.org',
    usdcAddress: 'TEkxiTehnzSmSe2XqrBj4w32RUN966rdz8',
  },
];

const inputClass =
  'w-full min-h-[44px] px-3 py-2 text-base sm:text-sm border border-slate-300 rounded-lg bg-white text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600 transition-colors';

const monoInputClass =
  'w-full min-h-[44px] px-3 py-2 text-base sm:text-sm font-mono border border-slate-300 rounded-lg bg-white text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600 transition-colors';

export const ChainsView: React.FC<ChainsViewProps> = ({ snapshot, onSnapshot }) => {
  const [showPlugForm, setShowPlugForm] = useState(false);
  const [vmType, setVmType] = useState<VMType>('EVM');
  const [chainId, setChainId] = useState('');
  const [name, setName] = useState('');
  const [shortName, setShortName] = useState('');
  const [shortNameEdited, setShortNameEdited] = useState(false);
  const [nativeSymbol, setNativeSymbol] = useState('ETH');
  const [symbolEdited, setSymbolEdited] = useState(false);
  const [rpcUrl, setRpcUrl] = useState('');
  const [explorerUrl, setExplorerUrl] = useState('');
  const [usdcAddress, setUsdcAddress] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [pingingId, setPingingId] = useState<number | null>(null);
  const [pingingAll, setPingingAll] = useState(false);
  const [pingResults, setPingResults] = useState<Record<number, RpcPingResult>>(
    () => snapshot.rpcChecks || {}
  );
  const [editingChainId, setEditingChainId] = useState<number | null>(null);
  const [editForm, setEditForm] = useState({
    rpcUrl: '',
    explorerUrl: '',
    factoryAddress: '',
    escrowRouterAddress: '',
    relayerVaultAddress: '',
    usdcAddress: '',
    dexFactoryAddress: '',
  });
  const [chainSuccess, setChainSuccess] = useState<string | null>(null);

  const handleCopy = (key: string, val: string) => {
    navigator.clipboard.writeText(val);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1500);
  };

  const handleVmChange = (nextVm: VMType) => {
    setVmType(nextVm);
    if (!symbolEdited) {
      setNativeSymbol(nextVm === 'TRON' ? 'TRX' : 'ETH');
    }
  };

  const handleNameChange = (nextName: string) => {
    setName(nextName);
    if (!shortNameEdited) {
      const firstWord = nextName.trim().split(/\s+/)[0] || '';
      setShortName(firstWord);
    }
  };

  const applyPreset = (p: (typeof PRESET_PLUGINS)[number]) => {
    setVmType(p.vmType);
    setChainId(p.chainId);
    setName(p.name);
    setShortName(p.shortName);
    setShortNameEdited(true);
    setNativeSymbol(p.nativeSymbol);
    setSymbolEdited(true);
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
        vmType,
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
      setShortNameEdited(false);
      setSymbolEdited(false);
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

  const handlePingRpc = async (targetChainId: number) => {
    setPingingId(targetChainId);
    try {
      const res = await api.pingChainRpc(targetChainId);
      setPingResults((prev) => ({ ...prev, [targetChainId]: res }));
      if (res.snapshot) {
        onSnapshot(res.snapshot);
      }
    } catch (err) {
      setPingResults((prev) => ({
        ...prev,
        [targetChainId]: {
          chainId: targetChainId,
          ok: false,
          blockHeight: null,
          latencyMs: 0,
          checkedAt: new Date().toISOString(),
          error: err instanceof Error ? err.message : 'Ping failed',
        },
      }));
    } finally {
      setPingingId(null);
    }
  };

  const handlePingAll = async () => {
    setPingingAll(true);
    setError(null);
    setChainSuccess(null);
    try {
      const res = await api.pingAllActiveRpcs();
      setPingResults((prev) => ({ ...prev, ...res.results }));
      onSnapshot(res.snapshot);
      const total = Object.keys(res.results).length;
      const ok = Object.values(res.results).filter((r) => r.ok).length;
      setChainSuccess(`Pinged ${total} active chain RPC${total === 1 ? '' : 's'} — ${ok} healthy.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Batch RPC ping failed.');
    } finally {
      setPingingAll(false);
    }
  };

  const openEditChain = (chain: ChainAdapter) => {
    if (editingChainId === chain.chainId) {
      setEditingChainId(null);
      return;
    }
    setEditingChainId(chain.chainId);
    setEditForm({
      rpcUrl: chain.rpcUrl,
      explorerUrl: chain.explorerUrl,
      factoryAddress: chain.factoryAddress,
      escrowRouterAddress: chain.escrowRouterAddress,
      relayerVaultAddress: chain.relayerVaultAddress,
      usdcAddress: chain.usdcAddress,
      dexFactoryAddress: chain.dexFactoryAddress,
    });
    setError(null);
    setChainSuccess(null);
  };

  const handleSaveChainConfig = async (e: React.FormEvent, targetChainId: number) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setChainSuccess(null);
    try {
      const res = await api.updateChainAdapter(targetChainId, editForm);
      onSnapshot(res.snapshot);
      setEditingChainId(null);
      setChainSuccess(`Updated contract bindings and RPC endpoint for chain ${targetChainId}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save chain configuration.');
    } finally {
      setBusy(false);
    }
  };

  const usdcInvalid = usdcAddress.trim().length > 0 && !isAddressValidForVm(usdcAddress, vmType);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-slate-200">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Pluggable Chain Adapters (EVM &amp; TRON TVM)
          </h1>
          <p className="mt-1 text-sm text-slate-600 max-w-2xl">
            Polygon PoS and TRON Mainnet operate out-of-the-box alongside Base and Arbitrum.
            Plug in additional EVM or TRON-compatible networks and verify deployed on-chain bytecode via RPC.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            disabled={pingingAll}
            onClick={handlePingAll}
            className="inline-flex items-center justify-center gap-2 px-4 py-2 min-h-[44px] text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
          >
            <Activity className={`w-4 h-4 ${pingingAll ? 'animate-spin' : ''}`} />
            {pingingAll ? 'Pinging...' : 'Ping All Active'}
          </button>
          <button
            onClick={() => setShowPlugForm((v) => !v)}
            className="inline-flex items-center justify-center gap-2 px-4 py-2 min-h-[44px] text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            {showPlugForm ? 'Close Plugin Form' : 'Plug New Chain'}
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
        <span className="font-medium text-slate-700">Quick-Plug Presets:</span>
        {PRESET_PLUGINS.map((preset) => {
          const alreadyInstalled = snapshot.chains.some((c) => c.chainId === Number(preset.chainId));
          return (
            <button
              key={preset.chainId}
              disabled={alreadyInstalled}
              onClick={() => applyPreset(preset)}
              className="px-3 py-2 min-h-[40px] rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed font-medium text-slate-800 transition-colors cursor-pointer"
            >
              {preset.name} ({preset.vmType}){alreadyInstalled ? ' · Installed' : ''}
            </button>
          );
        })}
      </div>

      <div className="p-4 rounded-xl bg-white border border-slate-200 text-xs text-slate-600 leading-relaxed flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <span className="font-semibold text-slate-900">Live Mainnet Verification:</span>{' '}
          Click <strong>Ping RPC</strong> on any network below to query live block height and inspect whether <code className="font-mono text-slate-800">MultiTokenFactory</code>, <code className="font-mono text-slate-800">EscrowSettlementRouter</code>, <code className="font-mono text-slate-800">SponsorRelayerVault</code>, and <code className="font-mono text-slate-800">USDC</code> have verified on-chain bytecode. Click <strong>Configure</strong> to bind your deployed mainnet contracts.
        </div>
        <span className="font-mono text-[11px] text-slate-500 shrink-0">
          TRON Key: {snapshot.enterpriseStatus.tronApiKeyConfigured ? 'Configured' : 'Public tier'}
        </span>
      </div>

      {error && (
        <div className="p-3.5 rounded-lg border border-rose-200 bg-rose-50 text-sm text-rose-800">
          {error}
        </div>
      )}
      {chainSuccess && (
        <div className="p-3.5 rounded-lg border border-emerald-200 bg-emerald-50 text-sm text-emerald-800 flex items-center gap-2">
          <Check className="w-4 h-4 shrink-0" /> {chainSuccess}
        </div>
      )}

      {showPlugForm && (
        <form
          onSubmit={handlePlugChain}
          className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-5"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <h2 className="text-base font-semibold text-slate-900">Register Chain Adapter</h2>
            <span className="text-xs text-slate-500">
              Derives {vmType === 'TRON' ? 'Base58Check T...' : '0x...'} Factory, Escrow &amp; Relayer Vault addresses
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">VM Architecture</label>
              <select
                value={vmType}
                onChange={(e) => handleVmChange(e.target.value as VMType)}
                className={inputClass}
              >
                <option value="EVM">EVM (ERC-20 / Meta-Tx Relayer)</option>
                <option value="TRON">TRON TVM (TRC-20 / Energy Sponsor)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">Chain Name</label>
              <input
                required
                value={name}
                onChange={(e) => handleNameChange(e.target.value)}
                placeholder="e.g. Optimism Mainnet"
                className={inputClass}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">Short Label</label>
              <input
                required
                value={shortName}
                onChange={(e) => {
                  setShortName(e.target.value);
                  setShortNameEdited(true);
                }}
                placeholder="Auto-filled from name"
                className={inputClass}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">Chain ID</label>
                <input
                  required
                  type="number"
                  inputMode="numeric"
                  min="1"
                  value={chainId}
                  onChange={(e) => setChainId(e.target.value)}
                  placeholder="10"
                  className={monoInputClass}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">Gas Token</label>
                <input
                  required
                  value={nativeSymbol}
                  onChange={(e) => {
                    setNativeSymbol(e.target.value.toUpperCase());
                    setSymbolEdited(true);
                  }}
                  placeholder={vmType === 'TRON' ? 'TRX' : 'ETH'}
                  className={`${monoInputClass} uppercase`}
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">RPC / Node Endpoint</label>
              <input
                required
                type="url"
                value={rpcUrl}
                onChange={(e) => setRpcUrl(e.target.value)}
                placeholder="https://..."
                className={monoInputClass}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">Explorer URL</label>
              <input
                required
                type="url"
                value={explorerUrl}
                onChange={(e) => setExplorerUrl(e.target.value)}
                placeholder="https://..."
                className={monoInputClass}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Canonical USDC ({vmType === 'TRON' ? 'T...' : '0x...'})
              </label>
              <input
                required
                value={usdcAddress}
                onChange={(e) => setUsdcAddress(e.target.value)}
                placeholder={vmType === 'TRON' ? 'TEkxi...' : '0x...'}
                className={`${monoInputClass} ${
                  usdcInvalid ? 'border-rose-400 focus:border-rose-500 focus:ring-rose-500/20' : ''
                }`}
              />
              {usdcInvalid && (
                <p className="mt-1 text-[11px] text-rose-600">
                  Must be a valid {vmType === 'TRON' ? 'TRON Base58 (T...)' : 'EVM hex (0x...)'} address.
                </p>
              )}
            </div>
          </div>

          <div className="flex flex-col-reverse sm:flex-row justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={() => setShowPlugForm(false)}
              className="w-full sm:w-auto min-h-[44px] px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy || usdcInvalid}
              className="w-full sm:w-auto min-h-[44px] px-4 py-2 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-60 cursor-pointer"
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
          const ping = pingResults[chain.chainId];
          return (
            <div key={chain.id} className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <ChainIcon chainId={chain.chainId} size={32} />
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <h3 className="text-base font-semibold text-slate-900 truncate">{chain.name}</h3>
                      <a
                        href={chain.explorerUrl}
                        target="_blank"
                        rel="noreferrer"
                        aria-label={`Open ${chain.name} block explorer`}
                        className="text-slate-400 hover:text-blue-600 shrink-0"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    </div>
                    <div className="text-xs text-slate-500 font-mono tabular-nums mt-0.5 truncate">
                      {chain.vmType} · ID {chain.chainId} · {chain.gasModel} · {chain.dexName}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => openEditChain(chain)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[40px] text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 rounded-lg hover:bg-slate-100 cursor-pointer"
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5" />
                    {editingChainId === chain.chainId ? 'Close' : 'Configure'}
                  </button>

                  <button
                    type="button"
                    disabled={pingingId === chain.chainId}
                    onClick={() => handlePingRpc(chain.chainId)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[40px] text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 rounded-lg hover:bg-slate-100 cursor-pointer disabled:opacity-60"
                  >
                    <Activity className="w-3.5 h-3.5 text-blue-600" />
                    {pingingId === chain.chainId ? 'Pinging...' : 'Ping RPC'}
                  </button>

                  <button
                    onClick={() => handleToggleStatus(chain)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[40px] text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                      chain.status === 'active'
                        ? 'border-slate-200 text-slate-700 hover:bg-slate-50'
                        : 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                    }`}
                  >
                    {chain.status === 'active' ? (
                      <>
                        <Pause className="w-3.5 h-3.5" /> Pause
                      </>
                    ) : (
                      <>
                        <Play className="w-3.5 h-3.5" /> Activate
                      </>
                    )}
                  </button>
                </div>
              </div>

              {editingChainId === chain.chainId && (
                <form
                  onSubmit={(e) => handleSaveChainConfig(e, chain.chainId)}
                  className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3"
                >
                  <div className="text-xs font-semibold text-slate-900">
                    Deployed Contract Addresses &amp; RPC ({chain.vmType})
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <div>
                      <label className="block text-slate-600 mb-1">RPC URL</label>
                      <input
                        required
                        type="url"
                        value={editForm.rpcUrl}
                        onChange={(e) => setEditForm((f) => ({ ...f, rpcUrl: e.target.value }))}
                        className={monoInputClass}
                      />
                    </div>
                    <div>
                      <label className="block text-slate-600 mb-1">Explorer URL</label>
                      <input
                        required
                        type="url"
                        value={editForm.explorerUrl}
                        onChange={(e) => setEditForm((f) => ({ ...f, explorerUrl: e.target.value }))}
                        className={monoInputClass}
                      />
                    </div>
                    <div>
                      <label className="block text-slate-600 mb-1">
                        {chain.vmType === 'TRON' ? 'TRC-20 Factory' : 'MultiTokenFactory'}
                      </label>
                      <input
                        required
                        value={editForm.factoryAddress}
                        onChange={(e) => setEditForm((f) => ({ ...f, factoryAddress: e.target.value }))}
                        className={monoInputClass}
                      />
                    </div>
                    <div>
                      <label className="block text-slate-600 mb-1">Escrow Settlement Router</label>
                      <input
                        required
                        value={editForm.escrowRouterAddress}
                        onChange={(e) => setEditForm((f) => ({ ...f, escrowRouterAddress: e.target.value }))}
                        className={monoInputClass}
                      />
                    </div>
                    <div>
                      <label className="block text-slate-600 mb-1">
                        {chain.vmType === 'TRON' ? 'TRON Energy Sponsor' : 'SponsorRelayerVault'}
                      </label>
                      <input
                        required
                        value={editForm.relayerVaultAddress}
                        onChange={(e) => setEditForm((f) => ({ ...f, relayerVaultAddress: e.target.value }))}
                        className={monoInputClass}
                      />
                    </div>
                    <div>
                      <label className="block text-slate-600 mb-1">Canonical USDC</label>
                      <input
                        required
                        value={editForm.usdcAddress}
                        onChange={(e) => setEditForm((f) => ({ ...f, usdcAddress: e.target.value }))}
                        className={monoInputClass}
                      />
                    </div>
                  </div>
                  <div className="flex flex-col-reverse sm:flex-row justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setEditingChainId(null)}
                      className="min-h-[42px] px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={busy}
                      className="min-h-[42px] inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer disabled:opacity-60"
                    >
                      <Save className="w-3.5 h-3.5" /> Save Chain Bindings
                    </button>
                  </div>
                </form>
              )}

              {ping && (
                <div
                  className={`px-3.5 py-2.5 rounded-lg text-xs font-mono tabular-nums space-y-1.5 ${
                    ping.ok
                      ? 'bg-emerald-50 border border-emerald-200 text-emerald-900'
                      : 'bg-rose-50 border border-rose-200 text-rose-800'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 font-medium">
                    <span>
                      {ping.ok
                        ? `Live Block #${ping.blockHeight?.toLocaleString()}`
                        : `RPC unreachable: ${ping.error || 'Timeout'}`}
                    </span>
                    <span>{ping.latencyMs}ms</span>
                  </div>
                  {ping.ok && ping.contracts && (
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 pt-1.5 border-t border-emerald-200/70 text-[11px]">
                      {[
                        ['Factory', ping.contracts.factoryDeployed],
                        ['Escrow', ping.contracts.escrowDeployed],
                        ['Relayer', ping.contracts.relayerDeployed],
                        ['USDC', ping.contracts.usdcDeployed],
                      ].map(([label, deployed]) => (
                        <div key={label as string} className="flex items-center justify-between gap-1">
                          <span className="text-emerald-800/80">{label}:</span>
                          <span className={deployed ? 'text-emerald-800 font-semibold' : 'text-amber-700'}>
                            {deployed === true ? 'Live' : deployed === false ? 'Unbound' : 'N/A'}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2.5 pt-3 border-t border-slate-100 text-xs">
                {[
                  [chain.vmType === 'TRON' ? 'TRC-20 Factory' : 'ERC-20 Factory', chain.factoryAddress],
                  ['Escrow Router', chain.escrowRouterAddress],
                  ['Canonical USDC', chain.usdcAddress],
                  [chain.vmType === 'TRON' ? 'Energy Sponsor' : 'Relayer Vault', chain.relayerVaultAddress],
                  [`${chain.dexName} Factory`, chain.dexFactoryAddress],
                  ['Fee Unit', `${chain.nativeSymbol} (${chain.blockTimeSec}s block)`],
                ].map(([label, val]) => {
                  const k = `${chain.id}:${label}`;
                  const isCopyable = val.startsWith('0x') || val.startsWith('T');
                  const explorerAddrUrl = isCopyable ? getAddressExplorerUrl(chain, val) : null;
                  return (
                    <div key={label} className="flex items-center justify-between gap-2">
                      <span className="text-slate-500">{label}</span>
                      {isCopyable ? (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            onClick={() => handleCopy(k, val)}
                            className="inline-flex items-center gap-1 font-mono text-slate-800 hover:text-blue-600 cursor-pointer"
                          >
                            {shortHex(val, 6, 4)}
                            {copiedKey === k ? (
                              <Check className="w-3 h-3 text-emerald-600" />
                            ) : (
                              <Copy className="w-3 h-3 text-slate-400" />
                            )}
                          </button>
                          {explorerAddrUrl && (
                            <a
                              href={explorerAddrUrl}
                              target="_blank"
                              rel="noreferrer"
                              aria-label={`View ${label} on explorer`}
                              className="text-slate-400 hover:text-blue-600"
                            >
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          )}
                        </div>
                      ) : (
                        <span className="font-mono text-slate-800">{val}</span>
                      )}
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
