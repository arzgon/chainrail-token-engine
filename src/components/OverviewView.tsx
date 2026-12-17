import React, { useState } from 'react';
import { ArrowUpRight, Copy, Check, Layers, Coins, Building2, ShieldCheck } from 'lucide-react';
import type { LedgerEventType, PlatformSnapshot } from '../types';
import { ChainIcon, shortHex } from './ChainIcon';

interface OverviewViewProps {
  snapshot: PlatformSnapshot;
  onNavigate: (tab: string) => void;
}

export const OverviewView: React.FC<OverviewViewProps> = ({ snapshot, onNavigate }) => {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [eventFilter, setEventFilter] = useState<'ALL' | LedgerEventType>('ALL');

  const totalLiquidityUsdc = snapshot.tokens.reduce(
    (sum, t) => sum + (t.liquidityPool.initialized ? t.liquidityPool.usdcReserve * 2 : 0),
    0
  );
  const totalGasSponsoredToday = snapshot.tenants.reduce(
    (sum, t) => sum + t.paymasterPolicy.spentTodayUsd,
    0
  );
  const activeChains = snapshot.chains.filter((c) => c.status === 'active');

  const filteredEvents =
    eventFilter === 'ALL'
      ? snapshot.events
      : snapshot.events.filter((e) => e.type === eventFilter);

  const handleCopy = (id: string, value: string) => {
    navigator.clipboard.writeText(value);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1500);
  };

  return (
    <div className="space-y-8">
      {/* Intro Banner */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-6 border-b border-slate-200">
        <div className="max-w-2xl">
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 text-balance">
            Cross-Chain Token &amp; Non-Custodial Wallet Infrastructure
          </h1>
          <p className="mt-1.5 text-sm text-slate-600 leading-relaxed">
            Deploy standard ERC-20 ecosystems anchored on Polygon PoS with pluggable L2 adapters,
            ERC-4337 Paymaster gas sponsorship, Uniswap V3 liquidity routing, and EIP-712 escrow settlement.
          </p>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <button
            onClick={() => onNavigate('factory')}
            className="px-4 py-2 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Deploy New Token
          </button>
          <button
            onClick={() => onNavigate('wallet')}
            className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Open Wallet Widget
          </button>
        </div>
      </div>

      {/* 4-Column KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Total Pool TVL</span>
            <Coins className="w-4 h-4 text-slate-400" />
          </div>
          <div className="mt-3 text-2xl font-semibold text-slate-900 tabular-nums">
            ${totalLiquidityUsdc.toLocaleString()}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            Paired with USDC across {snapshot.tokens.filter((t) => t.liquidityPool.initialized).length} pools
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Deployed Tokens</span>
            <Layers className="w-4 h-4 text-slate-400" />
          </div>
          <div className="mt-3 text-2xl font-semibold text-slate-900 tabular-nums">
            {snapshot.tokens.length}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            Across {activeChains.length} active EVM adapters
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>App Tenants</span>
            <Building2 className="w-4 h-4 text-slate-400" />
          </div>
          <div className="mt-3 text-2xl font-semibold text-slate-900 tabular-nums">
            {snapshot.tenants.length}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            {snapshot.wallets.length} non-custodial smart wallets
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Paymaster Gas Sponsored</span>
            <ShieldCheck className="w-4 h-4 text-slate-400" />
          </div>
          <div className="mt-3 text-2xl font-semibold text-slate-900 tabular-nums">
            ${totalGasSponsoredToday.toFixed(2)}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            {snapshot.escrows.filter((e) => e.status === 'LOCKED').length} active escrow locks
          </div>
        </div>
      </div>

      {/* Pluggable Multi-Chain Matrix */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Pluggable Chain Matrix</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Polygon PoS serves as primary settlement hub; additional EVM networks plug in via IChainAdapter.
            </p>
          </div>
          <button
            onClick={() => onNavigate('chains')}
            className="text-xs font-medium text-blue-600 hover:text-blue-700 inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
          >
            Manage Adapters <ArrowUpRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 text-xs font-medium text-slate-500 bg-slate-50/70">
                <th className="py-2.5 px-6">Network</th>
                <th className="py-2.5 px-4">Role</th>
                <th className="py-2.5 px-4">Factory Contract</th>
                <th className="py-2.5 px-4 text-right">Tokens</th>
                <th className="py-2.5 px-4 text-right">Liquidity (USD)</th>
                <th className="py-2.5 px-4 text-right">Avg UserOp Gas</th>
                <th className="py-2.5 px-6 text-right">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {snapshot.chains.map((chain) => {
                const chainTokens = snapshot.tokens.filter((t) => t.chainId === chain.chainId);
                const chainLiquidity = chainTokens.reduce(
                  (sum, t) => sum + (t.liquidityPool.initialized ? t.liquidityPool.usdcReserve * 2 : 0),
                  0
                );
                return (
                  <tr key={chain.id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-3 px-6">
                      <div className="flex items-center gap-2.5">
                        <ChainIcon chainId={chain.chainId} size={22} />
                        <div>
                          <div className="font-medium text-slate-900">{chain.name}</div>
                          <div className="text-xs text-slate-500 font-mono tabular-nums">
                            Chain ID {chain.chainId} · {chain.nativeSymbol}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600">{chain.role}</td>
                    <td className="py-3 px-4">
                      <button
                        onClick={() => handleCopy(chain.id, chain.factoryAddress)}
                        className="inline-flex items-center gap-1.5 font-mono text-xs text-slate-600 hover:text-slate-900 cursor-pointer"
                        title="Copy Factory Address"
                      >
                        {shortHex(chain.factoryAddress)}
                        {copiedId === chain.id ? (
                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                        ) : (
                          <Copy className="w-3.5 h-3.5 text-slate-400" />
                        )}
                      </button>
                    </td>
                    <td className="py-3 px-4 text-right tabular-nums font-medium text-slate-900">
                      {chainTokens.length}
                    </td>
                    <td className="py-3 px-4 text-right tabular-nums font-medium text-slate-900">
                      ${chainLiquidity.toLocaleString()}
                    </td>
                    <td className="py-3 px-4 text-right tabular-nums text-slate-600 font-mono text-xs">
                      ${chain.avgGasSponsorUsd.toFixed(3)}
                    </td>
                    <td className="py-3 px-6 text-right">
                      <span
                        className={`text-xs font-medium ${
                          chain.status === 'active'
                            ? 'text-emerald-700'
                            : chain.status === 'standby'
                              ? 'text-amber-700'
                              : 'text-rose-700'
                        }`}
                      >
                        {chain.status === 'active'
                          ? 'Active'
                          : chain.status === 'standby'
                            ? 'Standby'
                            : 'Paused'}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Recent Operations Ledger */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Protocol Execution Ledger</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Verified factory deployments, Uniswap V3 pool initializations, UserOps, and EIP-712 settlements.
            </p>
          </div>
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto">
            {(
              [
                ['ALL', 'All'],
                ['TOKEN_DEPLOYED', 'Tokens'],
                ['GASLESS_SWAP', 'Swaps'],
                ['ESCROW_SETTLED', 'Escrows'],
                ['WALLET_CREATED', 'Wallets'],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                onClick={() => setEventFilter(value)}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  eventFilter === value
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {filteredEvents.length === 0 ? (
          <div className="py-10 px-6 text-center text-sm text-slate-500">
            No operations recorded for this filter yet.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {filteredEvents.slice(0, 12).map((evt) => {
              const chain = snapshot.chains.find((c) => c.chainId === evt.chainId);
              return (
                <div
                  key={evt.id}
                  className="px-6 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 hover:bg-slate-50/70 transition-colors"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-slate-900 truncate">{evt.summary}</div>
                    <div className="mt-0.5 flex items-center gap-2 text-xs text-slate-500">
                      <span>{chain?.name || `Chain ${evt.chainId}`}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono">{evt.type}</span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">
                        {new Date(evt.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-4 shrink-0">
                    {evt.gasSponsoredUsd > 0 && (
                      <span className="text-xs font-mono tabular-nums text-emerald-700">
                        Sponsored ${evt.gasSponsoredUsd.toFixed(3)}
                      </span>
                    )}
                    <button
                      onClick={() => handleCopy(evt.id, evt.txHash)}
                      className="inline-flex items-center gap-1 font-mono text-xs text-slate-500 hover:text-slate-900 cursor-pointer"
                    >
                      {shortHex(evt.txHash, 8, 6)}
                      {copiedId === evt.id ? (
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="w-3.5 h-3.5 text-slate-400" />
                      )}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
