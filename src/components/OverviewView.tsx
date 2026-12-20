import React, { useState } from 'react';
import {
  ArrowUpRight,
  Copy,
  Check,
  Layers,
  Coins,
  Building2,
  ShieldCheck,
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
} from 'lucide-react';
import type { LedgerEventType, PlatformSnapshot } from '../types';
import { ChainIcon, shortHex } from './ChainIcon';
import { getAddressExplorerUrl, getTxExplorerUrl } from '../utils/explorer';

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
  const totalFeeSponsoredToday = snapshot.tenants.reduce(
    (sum, t) => sum + t.sponsorPolicy.spentTodayUsd,
    0
  );
  const totalTankReserve = snapshot.tenants.reduce(
    (sum, t) => sum + t.sponsorPolicy.tankBalanceUsd,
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

  const envStatus = snapshot.enterpriseStatus;
  const smtpReady = snapshot.smtpConfig.enabled && Boolean(snapshot.smtpConfig.host);
  const hasTenantWithDomain = snapshot.tenants.some((t) => Boolean(t.walletUrl));
  const hasTokenWithLp = snapshot.tokens.some((t) => t.liquidityPool.initialized);
  const hasApiKey = snapshot.apiKeys.some((k) => !k.revoked);

  const readinessItems = [
    {
      id: 'signer',
      title: 'Platform Approval Stamp (Escrow Signer)',
      ready: envStatus.escrowSignerConfigured,
      detail: envStatus.escrowSignerConfigured
        ? `Permanent stamp active (${shortHex(snapshot.escrowSignerAddress, 8, 6)}) · ${
            envStatus.escrowSignerSource === 'env' ? 'locked in .env' : 'encrypted Admin Vault'
          }`
        : 'Temporary boot key — click Generate Permanent Stamp in Chains & Adapters so approvals persist across restarts.',
      actionLabel: 'Chains & Adapters',
      tab: 'chains',
    },
    {
      id: 'relayer',
      title: 'Per-Chain Fee Wallets (Automated Relayer)',
      ready: envStatus.relayerKeyConfigured,
      detail:
        envStatus.relayerFeeWalletCount > 0
          ? `${envStatus.relayerFeeWalletCount} encrypted Fee Wallet${envStatus.relayerFeeWalletCount === 1 ? '' : 's'} created (${envStatus.relayerFundedWalletCount} funded with gas).${
              envStatus.tronApiKeyConfigured ? ' TRON API key active.' : ''
            }`
          : envStatus.relayerEnvConfigured
            ? 'Using legacy RELAYER_PRIVATE_KEY fallback from .env.'
            : 'No Fee Wallet created yet — create isolated per-chain Fee Wallets in Chains & Adapters (no .env needed).',
      actionLabel: 'Manage Fee Wallets',
      tab: 'chains',
    },
    {
      id: 'smtp',
      title: 'SMTP / Docker Mailserver OTP Delivery',
      ready: smtpReady,
      detail: smtpReady
        ? `Active relay at ${snapshot.smtpConfig.host}:${snapshot.smtpConfig.port}`
        : 'Email OTP disabled — configure Docker Mailserver or external SMTP relay.',
      actionLabel: 'SMTP & Mail',
      tab: 'mail',
    },
    {
      id: 'tenant',
      title: 'White-Label Tenant & Custom Wallet Domain',
      ready: snapshot.tenants.length > 0 && hasTenantWithDomain,
      detail:
        snapshot.tenants.length === 0
          ? 'No tenants provisioned yet.'
          : hasTenantWithDomain
            ? 'Custom end-user wallet domain configured for isolated edge routing.'
            : 'Tenant active; set End-User Wallet URL (e.g. wallet.app.com) for branded edge routing.',
      actionLabel: 'Tenants & Relayer',
      tab: 'tenants',
    },
    {
      id: 'token-lp',
      title: 'Factory Token, Liquidity Pool & Partner API Key',
      ready: hasTokenWithLp && hasApiKey,
      detail:
        hasTokenWithLp && hasApiKey
          ? 'Token LP seeded and scoped server API key issued.'
          : 'Deploy a token with USDC liquidity and issue a scoped partner API key.',
      actionLabel: hasTokenWithLp ? 'Issue API Key' : 'Token Factory',
      tab: hasTokenWithLp ? 'api' : 'factory',
    },
  ];
  const readyCount = readinessItems.filter((item) => item.ready).length;

  return (
    <div className="space-y-8">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-6 border-b border-slate-200">
        <div className="max-w-2xl">
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 text-balance">
            Cross-Chain Token &amp; Non-Custodial Wallet Infrastructure
          </h1>
          <p className="mt-1.5 text-sm text-slate-600 leading-relaxed">
            Deploy ERC-20 and TRON TRC-20 tokens anchored on Polygon PoS Mainnet and TRON with pluggable L2
            adapters, in-house Meta-Tx Relayer &amp; TRON Energy sponsorship, Uniswap V3 / SunSwap V3
            liquidity routing, and typed-data escrow settlement.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => onNavigate('factory')}
            className="min-h-[44px] px-4 py-2 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Deploy New Token
          </button>
          <button
            type="button"
            onClick={() => onNavigate('wallet')}
            className="min-h-[44px] px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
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
            Uniswap V3 &amp; SunSwap V3 pools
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
            ERC-20 &amp; TRC-20 across {activeChains.length} active chains
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>User Wallets Custody</span>
            <Building2 className="w-4 h-4 text-slate-400" />
          </div>
          <div className="mt-3 text-2xl font-semibold text-slate-900 tabular-nums">
            ${(snapshot.totalUserAssetsUsd ?? 0).toLocaleString('en-US', {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            })}
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums">
            {snapshot.wallets.length} wallet{snapshot.wallets.length === 1 ? '' : 's'} across{' '}
            {snapshot.tenants.length} tenant{snapshot.tenants.length === 1 ? '' : 's'}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Relayer Sponsor Tank</span>
            <ShieldCheck className="w-4 h-4 text-slate-400" />
          </div>
          <div className="mt-3 text-2xl font-semibold text-slate-900 tabular-nums">
            ${totalTankReserve.toLocaleString()}
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums">
            ${totalFeeSponsoredToday.toFixed(2)} sponsored today (zero vendor Paymaster)
          </div>
        </div>
      </div>

      {/* Live Enterprise Operations Readiness */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-4 sm:px-6 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Enterprise Production Readiness
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Live server configuration checks for key custody, relayer infrastructure, SMTP delivery, and edge routing.
            </p>
          </div>
          <div className="flex items-center gap-4 shrink-0">
            <span className="text-xs font-mono tabular-nums text-slate-700 font-medium">
              {readyCount} / {readinessItems.length} Configured
            </span>
            <button
              type="button"
              onClick={() => onNavigate('checklist')}
              className="min-h-[36px] text-xs font-medium text-blue-600 hover:text-blue-700 inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
            >
              Open Go-Live Checklist <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <div className="divide-y divide-slate-100">
          {readinessItems.map((item) => (
            <div
              key={item.id}
              className="px-4 sm:px-6 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/70 transition-colors"
            >
              <div className="flex items-start gap-3 min-w-0">
                {item.ready ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 mt-0.5 shrink-0" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-amber-600 mt-0.5 shrink-0" />
                )}
                <div className="min-w-0">
                  <div className="text-sm font-medium text-slate-900">{item.title}</div>
                  <div className="text-xs text-slate-600 mt-0.5">{item.detail}</div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onNavigate(item.tab)}
                className="self-start sm:self-center inline-flex items-center gap-1 min-h-[40px] px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                {item.actionLabel} <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      </section>

      {/* Pluggable Multi-Chain Matrix */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-4 sm:px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Pluggable Chain Matrix</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Supports both EVM networks (Meta-Tx Relayer) and TRON TVM (Bandwidth &amp; Energy delegation).
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('chains')}
            className="min-h-[36px] text-xs font-medium text-blue-600 hover:text-blue-700 inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
          >
            Manage Adapters <ArrowUpRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 text-xs font-medium text-slate-500 bg-slate-50/70">
                <th className="py-2.5 px-4 sm:px-6">Network</th>
                <th className="py-2.5 px-4">VM &amp; Fee Model</th>
                <th className="py-2.5 px-4">Factory Contract</th>
                <th className="py-2.5 px-4 text-right">Tokens</th>
                <th className="py-2.5 px-4 text-right">Liquidity (USD)</th>
                <th className="py-2.5 px-4 text-right">Avg Relayer Cost</th>
                <th className="py-2.5 px-4 sm:px-6 text-right">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {snapshot.chains.map((chain) => {
                const chainTokens = snapshot.tokens.filter((t) => t.chainId === chain.chainId);
                const chainLiquidity = chainTokens.reduce(
                  (sum, t) => sum + (t.liquidityPool.initialized ? t.liquidityPool.usdcReserve * 2 : 0),
                  0
                );
                const factoryUrl = getAddressExplorerUrl(chain, chain.factoryAddress);
                return (
                  <tr key={chain.id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-3 px-4 sm:px-6">
                      <div className="flex items-center gap-2.5">
                        <ChainIcon chainId={chain.chainId} size={22} />
                        <div>
                          <div className="font-medium text-slate-900 whitespace-nowrap">{chain.name}</div>
                          <div className="text-xs text-slate-500 font-mono tabular-nums whitespace-nowrap">
                            {chain.vmType} · ID {chain.chainId} · {chain.nativeSymbol}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600 whitespace-nowrap">
                      {chain.gasModel} · {chain.dexName}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleCopy(chain.id, chain.factoryAddress)}
                          className="inline-flex items-center gap-1.5 font-mono text-xs text-slate-600 hover:text-slate-900 cursor-pointer"
                        >
                          {shortHex(chain.factoryAddress)}
                          {copiedId === chain.id ? (
                            <Check className="w-3.5 h-3.5 text-emerald-600" />
                          ) : (
                            <Copy className="w-3.5 h-3.5 text-slate-400" />
                          )}
                        </button>
                        {factoryUrl && (
                          <a
                            href={factoryUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-slate-400 hover:text-blue-600"
                            aria-label="Inspect factory contract on explorer"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-right tabular-nums font-medium text-slate-900">
                      {chainTokens.length}
                    </td>
                    <td className="py-3 px-4 text-right tabular-nums font-medium text-slate-900">
                      ${chainLiquidity.toLocaleString()}
                    </td>
                    <td className="py-3 px-4 text-right tabular-nums text-slate-600 font-mono text-xs">
                      ${chain.avgSponsorCostUsd.toFixed(3)}
                    </td>
                    <td className="py-3 px-4 sm:px-6 text-right">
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
        <div className="px-4 sm:px-6 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Protocol Execution Ledger</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Factory deployments, Uniswap V3 / SunSwap V3 pools, Relayer meta-transactions, and escrow settlements.
            </p>
          </div>
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto max-w-full">
            {(
              [
                ['ALL', 'All'],
                ['TOKEN_DEPLOYED', 'Tokens'],
                ['GASLESS_SWAP', 'Swaps'],
                ['ESCROW_SETTLED', 'Escrows'],
                ['SPONSOR_FUNDED', 'Relayer Tank'],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                onClick={() => setEventFilter(value)}
                className={`min-h-[36px] px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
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
              const txUrl = getTxExplorerUrl(chain, evt.txHash);
              return (
                <div
                  key={evt.id}
                  className="px-4 sm:px-6 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 hover:bg-slate-50/70 transition-colors"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-slate-900 truncate">{evt.summary}</div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      <span>{chain?.name || `Chain ${evt.chainId}`}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono">{evt.type}</span>
                      {evt.executionMode && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span
                            className={`font-mono ${
                              evt.executionMode === 'on-chain' ? 'text-emerald-700' : 'text-slate-600'
                            }`}
                          >
                            {evt.executionMode === 'on-chain' ? 'On-Chain' : 'Ledger'}
                          </span>
                        </>
                      )}
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">
                        {new Date(evt.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    {evt.feeSponsoredUsd > 0 && (
                      <span className="text-xs font-mono tabular-nums text-emerald-700">
                        Relayer ${evt.feeSponsoredUsd.toFixed(3)}
                      </span>
                    )}
                    <button
                      type="button"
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
                    {txUrl && (
                      <a
                        href={txUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-slate-400 hover:text-blue-600"
                        aria-label="View transaction on block explorer"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    )}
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
