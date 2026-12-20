import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  Check,
  Copy,
  Download,
  GitBranch,
  Globe,
  Pause,
  Play,
  Plus,
  ShieldCheck,
  Terminal,
  AlertTriangle,
  ExternalLink,
  SlidersHorizontal,
  RefreshCw,
  Link2,
} from 'lucide-react';
import { api } from '../api';
import type {
  OmnichainCluster,
  OmnichainDeployment,
  OmnichainFramework,
  OmnichainPeerWireResult,
  OmnichainSupplyAudit,
  OmnichainSyncResult,
  PlatformSnapshot,
} from '../types';
import { ChainIcon, shortHex } from './ChainIcon';
import { getAddressExplorerUrl, getTxExplorerUrl, isAddressValidForVm } from '../utils/explorer';

interface MultichainViewProps {
  snapshot: PlatformSnapshot;
  onSnapshot: (s: PlatformSnapshot) => void;
  onOpenTab?: (tab: 'chains' | 'factory' | 'contracts') => void;
}

const inputClass =
  'w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600 transition-colors';

const monoInputClass =
  'w-full min-h-[42px] px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg bg-white text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600 transition-colors';

const FRAMEWORK_LABELS: Record<OmnichainFramework, string> = {
  LAYERZERO_OFT: 'LayerZero V2 OFT',
  CHAINLINK_CCIP: 'Chainlink CCIP',
  HYBRID_ADAPTER: 'Hybrid Adapter (EVM + TVM / Custom)',
};

const BAR_COLORS = [
  'bg-blue-600',
  'bg-emerald-600',
  'bg-indigo-600',
  'bg-amber-500',
  'bg-violet-600',
  'bg-cyan-600',
  'bg-rose-500',
  'bg-slate-600',
];

function computeLocalAudit(cluster: OmnichainCluster): OmnichainSupplyAudit {
  const homeDep = cluster.deployments.find((d) => d.role === 'home');
  const homeLockedSupply = homeDep?.lockedOnChain || 0;
  const homeCirculatingSupply = homeDep?.circulatingOnChain || 0;
  const homeTotalSupply = homeCirculatingSupply + homeLockedSupply;
  const satelliteTotalMinted = cluster.deployments
    .filter((d) => d.role === 'satellite')
    .reduce((acc, d) => acc + d.circulatingOnChain, 0);
  const globalCirculatingSupply = homeCirculatingSupply + satelliteTotalMinted;
  const supplyDrift = Number((satelliteTotalMinted - homeLockedSupply).toFixed(8));
  const denom = globalCirculatingSupply > 0 ? globalCirculatingSupply : 1;

  return {
    clusterId: cluster.id,
    symbol: cluster.symbol,
    homeChainId: cluster.homeChainId,
    canonicalMaxSupply: cluster.canonicalMaxSupply,
    homeTotalSupply,
    homeLockedSupply,
    homeCirculatingSupply,
    satelliteTotalMinted,
    globalCirculatingSupply,
    supplyDrift,
    invariantOk:
      Math.abs(supplyDrift) < 0.000001 &&
      (cluster.canonicalMaxSupply === 0 || globalCirculatingSupply <= cluster.canonicalMaxSupply + 0.000001),
    byChain: cluster.deployments.map((d) => ({
      chainId: d.chainId,
      chainName: d.chainName,
      role: d.role,
      circulating: d.circulatingOnChain,
      locked: d.lockedOnChain,
      sharePct: Number(((d.circulatingOnChain / denom) * 100).toFixed(2)),
    })),
  };
}

export const MultichainView: React.FC<MultichainViewProps> = ({
  snapshot,
  onSnapshot,
  onOpenTab,
}) => {
  const clusters = snapshot.omnichainClusters || [];
  const transfers = snapshot.omnichainTransfers || [];
  const profiles = snapshot.omnichainProfiles || {};

  const [selectedClusterId, setSelectedClusterId] = useState<string>(clusters[0]?.id || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Create Home Chain Lockbox state
  const existingHomeTokenIds = useMemo(
    () => new Set(clusters.map((c) => c.homeTokenId)),
    [clusters]
  );
  const eligibleHomeTokens = useMemo(
    () =>
      snapshot.tokens.filter(
        (t) =>
          !existingHomeTokenIds.has(t.id) &&
          !clusters.some((c) => c.deployments.some((d) => d.tokenId === t.id))
      ),
    [snapshot.tokens, existingHomeTokenIds, clusters]
  );
  const [homeTokenId, setHomeTokenId] = useState<string>('');
  const [framework, setFramework] = useState<OmnichainFramework>('LAYERZERO_OFT');
  const [homeDomainId, setHomeDomainId] = useState<string>('');
  const [homeEndpoint, setHomeEndpoint] = useState<string>('');
  const [maxSingleTransfer, setMaxSingleTransfer] = useState<string>('0');
  const [defaultDailyCap, setDefaultDailyCap] = useState<string>('0');
  const [deployHomeOnChain, setDeployHomeOnChain] = useState(false);

  // Expand to another chain state
  const activeCluster = clusters.find((c) => c.id === selectedClusterId) || clusters[0] || null;
  const availableExpansionChains = useMemo(() => {
    if (!activeCluster) return [];
    const wiredIds = new Set(activeCluster.deployments.map((d) => d.chainId));
    return snapshot.chains.filter((c) => !wiredIds.has(c.chainId) && c.status !== 'paused');
  }, [activeCluster, snapshot.chains]);

  const [expandChainId, setExpandChainId] = useState<string>('');
  const [expandDailyCap, setExpandDailyCap] = useState<string>('');
  const [expandDomainId, setExpandDomainId] = useState<string>('');
  const [expandEndpoint, setExpandEndpoint] = useState<string>('');
  const [expandOnChain, setExpandOnChain] = useState(false);

  // Bridge Transfer state
  const [srcChainId, setSrcChainId] = useState<string>('');
  const [dstChainId, setDstChainId] = useState<string>('');
  const [bridgeAmount, setBridgeAmount] = useState<string>('1000');
  const [bridgeRecipient, setBridgeRecipient] = useState<string>('');

  // Edit route modal/inline state
  const [editingChainId, setEditingChainId] = useState<number | null>(null);
  const [editDailyCap, setEditDailyCap] = useState<string>('');
  const [editDomainId, setEditDomainId] = useState<string>('');
  const [editCcipSelector, setEditCcipSelector] = useState<string>('');
  const [editEndpoint, setEditEndpoint] = useState<string>('');

  // Live sync & peer wiring results
  const [syncResult, setSyncResult] = useState<OmnichainSyncResult | null>(null);
  const [wireResults, setWireResults] = useState<OmnichainPeerWireResult[] | null>(null);

  // Wiring Manifest
  const [manifestTab, setManifestTab] = useState<'cast' | 'lz' | 'ccip' | 'json'>('cast');
  const [manifestData, setManifestData] = useState<{
    manifest: Record<string, unknown>;
    castCommands: string[];
    layerZeroConfig: string;
    ccipUpdatesJson: Record<string, unknown>;
  } | null>(null);

  useEffect(() => {
    if (!selectedClusterId && clusters.length > 0) {
      setSelectedClusterId(clusters[0].id);
    }
  }, [clusters, selectedClusterId]);

  useEffect(() => {
    if (!homeTokenId && eligibleHomeTokens.length > 0) {
      setHomeTokenId(eligibleHomeTokens[0].id);
    }
  }, [eligibleHomeTokens, homeTokenId]);

  // Auto-fill Home Chain protocol metadata whenever token or framework changes
  useEffect(() => {
    const tok = snapshot.tokens.find((t) => t.id === homeTokenId);
    if (!tok) return;
    const p = profiles[tok.chainId];
    if (p) {
      setHomeDomainId(String(p.lzEid || tok.chainId));
      setHomeEndpoint(
        framework === 'CHAINLINK_CCIP'
          ? p.ccipRouter || p.lzEndpoint || ''
          : p.lzEndpoint || p.ccipRouter || ''
      );
    } else {
      setHomeDomainId(String(tok.chainId));
      setHomeEndpoint('');
    }
  }, [homeTokenId, framework, profiles, snapshot.tokens]);

  // Auto-select expansion chain and populate its profile metadata
  useEffect(() => {
    if (availableExpansionChains.length === 0) {
      setExpandChainId('');
      return;
    }
    const stillValid = availableExpansionChains.some((c) => String(c.chainId) === expandChainId);
    const chosen = stillValid
      ? availableExpansionChains.find((c) => String(c.chainId) === expandChainId)!
      : availableExpansionChains[0];
    if (!stillValid) setExpandChainId(String(chosen.chainId));

    const p = profiles[chosen.chainId];
    setExpandDomainId(String(p?.lzEid || chosen.chainId));
    setExpandEndpoint(
      activeCluster?.framework === 'CHAINLINK_CCIP'
        ? p?.ccipRouter || p?.lzEndpoint || ''
        : p?.lzEndpoint || p?.ccipRouter || ''
    );
  }, [availableExpansionChains, expandChainId, profiles, activeCluster?.framework]);

  // Keep bridge source/dest valid
  useEffect(() => {
    if (!activeCluster) return;
    const deps = activeCluster.deployments;
    if (deps.length > 0 && !deps.some((d) => String(d.chainId) === srcChainId)) {
      setSrcChainId(String(deps[0].chainId));
    }
    if (deps.length > 1) {
      const candidateDst = deps.find((d) => String(d.chainId) !== srcChainId);
      if (
        !dstChainId ||
        dstChainId === srcChainId ||
        !deps.some((d) => String(d.chainId) === dstChainId)
      ) {
        setDstChainId(String((candidateDst || deps[1]).chainId));
      }
    }
    setManifestData(null);
    setSyncResult(null);
    setWireResults(null);
  }, [activeCluster?.id, activeCluster?.deployments.length, srcChainId]);

  const audit = useMemo(
    () => (activeCluster ? computeLocalAudit(activeCluster) : null),
    [activeCluster]
  );

  const selectedHomeToken = snapshot.tokens.find((t) => t.id === homeTokenId);
  const selectedExpandChain = snapshot.chains.find((c) => String(c.chainId) === expandChainId);
  const dstChainObj = snapshot.chains.find((c) => String(c.chainId) === dstChainId);
  const srcDep = activeCluster?.deployments.find((d) => String(d.chainId) === srcChainId);
  const dstDep = activeCluster?.deployments.find((d) => String(d.chainId) === dstChainId);

  const bridgeDirectionLabel = useMemo(() => {
    if (!srcDep || !dstDep) return 'Cross-Chain Transfer';
    if (srcDep.role === 'home' && dstDep.role === 'satellite') return 'Lock & Mint';
    if (srcDep.role === 'satellite' && dstDep.role === 'home') return 'Burn & Release';
    return 'Burn & Mint';
  }, [srcDep, dstDep]);

  const copyText = (id: string, value: string) => {
    navigator.clipboard.writeText(value);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1500);
  };

  const handleCreateCluster = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!homeTokenId) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.createOmnichainCluster({
        homeTokenId,
        framework,
        domainId: Number(homeDomainId) || undefined,
        messagingEndpoint: homeEndpoint.trim() || undefined,
        maxSingleTransfer: Number(maxSingleTransfer || 0),
        defaultDailyCap: Number(defaultDailyCap || 0),
        deployOnChain: deployHomeOnChain,
      });
      onSnapshot(res.snapshot);
      setSelectedClusterId(res.cluster.id);
      setNotice(
        `Configured ${res.cluster.symbol} canonical Home Lockbox on ${res.cluster.deployments[0]?.chainName}. Canonical cap locked at ${res.cluster.canonicalMaxSupply.toLocaleString()} ${res.cluster.symbol}.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to initialize Home Chain Lockbox.');
    } finally {
      setBusy(false);
    }
  };

  const handleExpandChain = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeCluster || !expandChainId) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.expandOmnichainToChain(activeCluster.id, {
        chainId: Number(expandChainId),
        dailyCap: expandDailyCap ? Number(expandDailyCap) : undefined,
        domainId: Number(expandDomainId) || undefined,
        messagingEndpoint: expandEndpoint.trim() || undefined,
        deployOnChain: expandOnChain,
      });
      onSnapshot(res.snapshot);
      setExpandDailyCap('');
      setNotice(
        `Expanded ${activeCluster.symbol} to ${selectedExpandChain?.name || `Chain ${expandChainId}`} starting at 0 circulating supply. Global supply invariant verified.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to expand to target chain.');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleRoutePause = async (dep: OmnichainDeployment) => {
    if (!activeCluster) return;
    setBusy(true);
    setError(null);
    try {
      const nextStatus = dep.status === 'active' ? 'paused' : 'active';
      const res = await api.updateOmnichainDeployment(activeCluster.id, dep.chainId, {
        status: nextStatus,
      });
      onSnapshot(res.snapshot);
      setNotice(`${dep.chainName} route is now ${nextStatus}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update route status.');
    } finally {
      setBusy(false);
    }
  };

  const startEditDep = (dep: OmnichainDeployment) => {
    setEditingChainId(dep.chainId);
    setEditDailyCap(String(dep.dailyCap));
    setEditDomainId(String(dep.domainId));
    setEditCcipSelector(dep.ccipSelector || '');
    setEditEndpoint(dep.messagingEndpoint || '');
  };

  const handleSaveDepEdit = async (chainId: number) => {
    if (!activeCluster) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api.updateOmnichainDeployment(activeCluster.id, chainId, {
        dailyCap: Number(editDailyCap || 0),
        domainId: Number(editDomainId) || undefined,
        ccipSelector: editCcipSelector.trim() || undefined,
        messagingEndpoint: editEndpoint.trim(),
      });
      onSnapshot(res.snapshot);
      setEditingChainId(null);
      setNotice('Updated chain route settings.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save route settings.');
    } finally {
      setBusy(false);
    }
  };

  const handleWirePeers = async () => {
    if (!activeCluster) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.wireOmnichainPeers(activeCluster.id);
      onSnapshot(res.snapshot);
      setWireResults(res.results);
      const wiredCount = res.results.filter((r) => r.status === 'wired').length;
      const failCount = res.results.filter((r) => r.status === 'failed').length;
      setNotice(
        `Peer wiring check complete: ${wiredCount} wired on-chain, ${failCount} pending.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Peer wiring failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleSyncOnChain = async () => {
    if (!activeCluster) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.syncOmnichainOnChain(activeCluster.id);
      onSnapshot(res.snapshot);
      setSyncResult(res.sync);
      const liveOk = res.sync.chains.filter((c) => c.ok).length;
      setNotice(
        res.sync.onChainInvariantOk === true
          ? `Live on-chain sync verified (${liveOk} chain${liveOk === 1 ? '' : 's'} checked, 0 drift).`
          : res.sync.onChainInvariantOk === false
            ? `On-chain supply drift detected: ${res.sync.onChainDrift}. Check peer routes immediately.`
            : `Synced ${liveOk} live on-chain deployment${liveOk === 1 ? '' : 's'}.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Live on-chain sync failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleExecuteBridge = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeCluster) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.executeOmnichainTransfer(activeCluster.id, {
        srcChainId: Number(srcChainId),
        dstChainId: Number(dstChainId),
        amount: Number(bridgeAmount),
        recipient: bridgeRecipient.trim(),
      });
      onSnapshot(res.snapshot);
      setNotice(
        `Completed ${res.transfer.direction} of ${res.transfer.amount.toLocaleString()} ${res.transfer.symbol}: ${res.transfer.srcChainName} -> ${res.transfer.dstChainName}. Global supply strictly conserved at ${res.audit.globalCirculatingSupply.toLocaleString()}.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Cross-chain transfer blocked.');
    } finally {
      setBusy(false);
    }
  };

  const handleLoadManifest = async () => {
    if (!activeCluster) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api.getOmnichainWiringManifest(activeCluster.id);
      setManifestData({
        manifest: res.manifest,
        castCommands: res.castCommands,
        layerZeroConfig: res.layerZeroConfig,
        ccipUpdatesJson: res.ccipUpdatesJson,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate wiring manifest.');
    } finally {
      setBusy(false);
    }
  };

  const activeManifestText = useMemo(() => {
    if (!manifestData) return '';
    if (manifestTab === 'cast') return manifestData.castCommands.join('\n\n');
    if (manifestTab === 'lz') return manifestData.layerZeroConfig;
    if (manifestTab === 'ccip') return JSON.stringify(manifestData.ccipUpdatesJson, null, 2);
    return JSON.stringify(manifestData.manifest, null, 2);
  }, [manifestData, manifestTab]);

  const handleDownloadManifest = () => {
    if (!manifestData || !activeCluster) return;
    const ext =
      manifestTab === 'lz' ? 'layerzero.config.ts' : manifestTab === 'cast' ? 'wire-peers.sh' : manifestTab === 'ccip' ? 'ccip-updates.json' : 'omnichain-manifest.json';
    const blob = new Blob([activeManifestText], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeCluster.symbol.toLowerCase()}-${ext}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const clusterTransfers = activeCluster
    ? transfers.filter((t) => t.clusterId === activeCluster.id)
    : [];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="pb-5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Multichain Expansion (Home &amp; Satellite OFT)
          </h1>
          <p className="mt-1 text-sm text-slate-600 max-w-3xl">
            Keep <strong>one canonical Home Chain</strong> as the single source of truth for your max
            supply, then expand to <strong>any chain on the platform</strong> (EVM, TRON, or future
            Custom Plugins) using Lock &amp; Mint and Burn &amp; Mint — so total supply never drifts.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {onOpenTab && (
            <>
              <button
                type="button"
                onClick={() => onOpenTab('chains')}
                className="min-h-[38px] px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
              >
                Add Custom Chain
              </button>
              <button
                type="button"
                onClick={() => onOpenTab('contracts')}
                className="min-h-[38px] px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
              >
                View OFT Contracts
              </button>
            </>
          )}
        </div>
      </div>

      {error && (
        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-sm text-rose-800 flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}
      {notice && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-900 flex items-start gap-2.5">
          <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{notice}</span>
        </div>
      )}

      {/* Three-Step Architecture Strip */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs font-semibold text-blue-700">1. One Canonical Home Chain</div>
          <p className="mt-1 text-xs text-slate-600 leading-relaxed">
            Pick any network as your token&apos;s source of truth. Its Lockbox holds locked tokens 1:1
            against every satellite minted elsewhere.
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs font-semibold text-blue-700">2. Standard Cross-Chain Messaging</div>
          <p className="mt-1 text-xs text-slate-600 leading-relaxed">
            Pre-configured for <strong>LayerZero V2 OFT</strong> and <strong>Chainlink CCIP</strong>,
            plus customizable domains &amp; endpoints for any new or private chain.
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs font-semibold text-blue-700">3. Expand One Chain at a Time</div>
          <p className="mt-1 text-xs text-slate-600 leading-relaxed">
            Every satellite deploys at <strong>0 initial supply</strong> with replay protection,
            daily caps, emergency pause, and exported peer-wiring scripts.
          </p>
        </div>
      </div>

      {/* Initialize Home Chain Lockbox */}
      <form
        onSubmit={handleCreateCluster}
        className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-100">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Register Canonical Home Chain Hub
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Wrap any deployed token on any chain in an omnichain Lockbox so it can safely expand anywhere.
            </p>
          </div>
          {eligibleHomeTokens.length === 0 && snapshot.tokens.length === 0 && onOpenTab && (
            <button
              type="button"
              onClick={() => onOpenTab('factory')}
              className="text-xs font-medium text-blue-600 hover:text-blue-700 cursor-pointer"
            >
              Deploy your first token in Token Factory →
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Canonical Home Token
            </label>
            <select
              value={homeTokenId}
              onChange={(e) => setHomeTokenId(e.target.value)}
              className={inputClass}
              disabled={eligibleHomeTokens.length === 0}
            >
              {eligibleHomeTokens.length === 0 && (
                <option value="">No unregistered tokens available</option>
              )}
              {eligibleHomeTokens.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.symbol} · {t.chainName} ({(t.maxSupply || t.circulatingSupply).toLocaleString()} cap)
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Cross-Chain Standard
            </label>
            <select
              value={framework}
              onChange={(e) => setFramework(e.target.value as OmnichainFramework)}
              className={inputClass}
            >
              <option value="LAYERZERO_OFT">LayerZero V2 OFT (Lock &amp; Mint)</option>
              <option value="CHAINLINK_CCIP">Chainlink CCIP TokenPool</option>
              <option value="HYBRID_ADAPTER">Hybrid Adapter (Any EVM / TVM)</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Domain ID / LZ EID
            </label>
            <input
              type="number"
              min="1"
              value={homeDomainId}
              onChange={(e) => setHomeDomainId(e.target.value)}
              placeholder="Auto-filled"
              className={monoInputClass}
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Messaging Endpoint / Router
            </label>
            <input
              value={homeEndpoint}
              onChange={(e) => setHomeEndpoint(e.target.value)}
              placeholder="0x... (optional for blueprint)"
              className={monoInputClass}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Max Single Transfer (0 = uncapped)
            </label>
            <input
              type="number"
              min="0"
              value={maxSingleTransfer}
              onChange={(e) => setMaxSingleTransfer(e.target.value)}
              className={monoInputClass}
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Default Daily Cap per Chain (0 = uncapped)
            </label>
            <input
              type="number"
              min="0"
              value={defaultDailyCap}
              onChange={(e) => setDefaultDailyCap(e.target.value)}
              className={monoInputClass}
            />
          </div>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer min-h-[42px]">
              <input
                type="checkbox"
                checked={deployHomeOnChain}
                onChange={(e) => setDeployHomeOnChain(e.target.checked)}
                disabled={selectedHomeToken?.vmType === 'TRON'}
                className="w-4 h-4 rounded border-slate-300 text-blue-600"
              />
              Deploy Lockbox On-Chain
            </label>
            <button
              type="submit"
              disabled={busy || !homeTokenId}
              className="min-h-[42px] inline-flex items-center justify-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Initialize Hub
            </button>
          </div>
        </div>
      </form>

      {/* Active Omnichain Clusters */}
      {clusters.length > 0 && activeCluster && audit && (
        <div className="space-y-6">
          {/* Cluster Picker */}
          {clusters.length > 1 && (
            <div className="flex flex-wrap items-center gap-2">
              {clusters.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setSelectedClusterId(c.id)}
                  className={`px-3.5 py-2 rounded-lg text-xs font-medium border cursor-pointer transition-colors ${
                    c.id === activeCluster.id
                      ? 'bg-slate-900 border-slate-900 text-white'
                      : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {c.symbol} · {c.deployments.length} chain{c.deployments.length === 1 ? '' : 's'}
                </button>
              ))}
            </div>
          )}

          {/* Supply Conservation Summary */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
              <div className="flex items-center gap-3">
                <ChainIcon chainId={activeCluster.homeChainId} size={28} />
                <div>
                  <h2 className="text-lg font-semibold text-slate-900">
                    {activeCluster.name} ({activeCluster.symbol})
                  </h2>
                  <p className="text-xs text-slate-500">
                    {FRAMEWORK_LABELS[activeCluster.framework]} · Home Chain:{' '}
                    <strong>{activeCluster.deployments[0]?.chainName}</strong> ·{' '}
                    {activeCluster.deployments.length} connected network
                    {activeCluster.deployments.length === 1 ? '' : 's'}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleSyncOnChain}
                  className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Sync Live Supply
                </button>
                <button
                  type="button"
                  disabled={busy || activeCluster.deployments.length < 2}
                  onClick={handleWirePeers}
                  className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
                >
                  <Link2 className="w-3.5 h-3.5" />
                  Wire Mesh Peers
                </button>
                <div
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border ${
                    audit.invariantOk
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                      : 'bg-rose-50 border-rose-200 text-rose-800'
                  }`}
                >
                  {audit.invariantOk ? (
                    <ShieldCheck className="w-4 h-4" />
                  ) : (
                    <AlertTriangle className="w-4 h-4" />
                  )}
                  {audit.invariantOk
                    ? 'Supply Invariant Locked (0 Drift)'
                    : `Drift Detected: ${audit.supplyDrift}`}
                </div>
              </div>
            </div>

            {syncResult && (
              <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-700 space-y-1">
                <div className="font-semibold text-slate-900">
                  Live RPC Audit ({new Date(syncResult.checkedAt).toLocaleTimeString()})
                  {syncResult.onChainDrift !== null && (
                    <span className={syncResult.onChainInvariantOk ? 'text-emerald-700 ml-2' : 'text-rose-700 ml-2'}>
                      On-chain drift: {syncResult.onChainDrift}
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px]">
                  {syncResult.chains.map((c) => (
                    <span key={c.chainId} className={c.ok ? 'text-emerald-700' : 'text-slate-500'}>
                      {c.chainName}: {c.ok ? `${c.onChainSupply?.toLocaleString()}${c.onChainLocked !== null ? ` (${c.onChainLocked.toLocaleString()} locked)` : ''}` : c.error}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {wireResults && wireResults.length > 0 && (
              <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-700 space-y-1">
                <div className="font-semibold text-slate-900">Mesh Peer Status</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1 text-[11px]">
                  {wireResults.map((r, i) => (
                    <div key={`${r.srcChainId}-${r.dstChainId}-${i}`}>
                      <span className="font-medium">{r.srcChainName} → {r.dstChainName}:</span>{' '}
                      <span className={r.status === 'wired' ? 'text-emerald-700' : r.status === 'failed' ? 'text-rose-700' : 'text-slate-500'}>
                        {r.status}
                      </span>
                      {r.error ? <span className="text-slate-500"> · {r.error}</span> : null}
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
              <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200">
                <div className="text-[11px] font-medium text-slate-500">Canonical Max Cap</div>
                <div className="font-mono text-base font-semibold text-slate-900 tabular-nums mt-1">
                  {audit.canonicalMaxSupply.toLocaleString()}
                </div>
              </div>
              <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200">
                <div className="text-[11px] font-medium text-slate-500">Home Circulating</div>
                <div className="font-mono text-base font-semibold text-slate-900 tabular-nums mt-1">
                  {audit.homeCirculatingSupply.toLocaleString()}
                </div>
              </div>
              <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200">
                <div className="text-[11px] font-medium text-slate-500">Locked in Lockbox</div>
                <div className="font-mono text-base font-semibold text-blue-700 tabular-nums mt-1">
                  {audit.homeLockedSupply.toLocaleString()}
                </div>
              </div>
              <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200">
                <div className="text-[11px] font-medium text-slate-500">Minted on Satellites</div>
                <div className="font-mono text-base font-semibold text-indigo-700 tabular-nums mt-1">
                  {audit.satelliteTotalMinted.toLocaleString()}
                </div>
              </div>
              <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 col-span-2 lg:col-span-1">
                <div className="text-[11px] font-medium text-slate-500">Global Total Supply</div>
                <div className="font-mono text-base font-semibold text-emerald-700 tabular-nums mt-1">
                  {audit.globalCirculatingSupply.toLocaleString()}
                </div>
              </div>
            </div>

            {/* Supply distribution bar */}
            <div className="space-y-2">
              <div className="w-full h-3 bg-slate-100 rounded-full overflow-hidden flex">
                {audit.byChain.map((item, idx) => (
                  <div
                    key={item.chainId}
                    style={{ width: `${Math.max(item.sharePct, item.circulating > 0 ? 1 : 0)}%` }}
                    className={`${BAR_COLORS[idx % BAR_COLORS.length]} h-full transition-all`}
                    title={`${item.chainName}: ${item.circulating.toLocaleString()} (${item.sharePct}%)`}
                  />
                ))}
              </div>
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600">
                {audit.byChain.map((item, idx) => (
                  <div key={item.chainId} className="inline-flex items-center gap-1.5">
                    <span
                      className={`w-2.5 h-2.5 rounded-sm ${BAR_COLORS[idx % BAR_COLORS.length]}`}
                    />
                    <span className="font-medium text-slate-800">{item.chainName}</span>
                    <span className="font-mono tabular-nums">{item.sharePct}%</span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Connected Chains Matrix */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-2">
              <h3 className="text-base font-semibold text-slate-900">
                Connected Chain Deployments
              </h3>
              <span className="text-xs text-slate-500">
                Every chain shares identical symbol, decimals ({activeCluster.decimals}), and global cap.
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 text-xs font-medium text-slate-500 bg-slate-50/70">
                    <th className="py-2.5 px-5">Network</th>
                    <th className="py-2.5 px-4">Role &amp; Standard</th>
                    <th className="py-2.5 px-4">Domain ID</th>
                    <th className="py-2.5 px-4">Contract / Peer</th>
                    <th className="py-2.5 px-4 text-right">Circulating / Locked</th>
                    <th className="py-2.5 px-4 text-right">Daily Cap</th>
                    <th className="py-2.5 px-5 text-right">Controls</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {activeCluster.deployments.map((dep) => {
                    const ch = snapshot.chains.find((c) => c.chainId === dep.chainId);
                    const contractAddr = dep.role === 'home' ? dep.lockboxAddress || dep.tokenAddress : dep.tokenAddress;
                    const explorerHref = ch ? getAddressExplorerUrl(ch, contractAddr) : null;
                    const isEditing = editingChainId === dep.chainId;
                    return (
                      <React.Fragment key={dep.chainId}>
                        <tr className="hover:bg-slate-50/70">
                          <td className="py-3 px-5">
                            <div className="flex items-center gap-2.5 whitespace-nowrap">
                              <ChainIcon chainId={dep.chainId} size={20} />
                              <div>
                                <div className="font-medium text-slate-900">{dep.chainName}</div>
                                <div className="text-[11px] text-slate-500">
                                  Chain ID {dep.chainId} · {dep.deploymentMode}
                                </div>
                              </div>
                            </div>
                          </td>
                          <td className="py-3 px-4 text-xs">
                            <div
                              className={`font-semibold ${
                                dep.role === 'home' ? 'text-blue-700' : 'text-slate-800'
                              }`}
                            >
                              {dep.role === 'home' ? 'Home Chain' : 'Satellite Chain'}
                            </div>
                            <div className="text-slate-500">{dep.contractStandard}</div>
                          </td>
                          <td className="py-3 px-4 font-mono text-xs tabular-nums text-slate-700">
                            {dep.domainId}
                          </td>
                          <td className="py-3 px-4 font-mono text-xs text-slate-600">
                            <div className="flex items-center gap-1.5">
                              <span>{shortHex(contractAddr)}</span>
                              <button
                                type="button"
                                onClick={() => copyText(`addr-${dep.chainId}`, contractAddr)}
                                className="text-slate-400 hover:text-blue-600 cursor-pointer"
                                title="Copy address"
                              >
                                {copiedId === `addr-${dep.chainId}` ? (
                                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                                ) : (
                                  <Copy className="w-3.5 h-3.5" />
                                )}
                              </button>
                              {explorerHref && (
                                <a
                                  href={explorerHref}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="text-slate-400 hover:text-blue-600"
                                >
                                  <ExternalLink className="w-3.5 h-3.5" />
                                </a>
                              )}
                            </div>
                            <div className="text-[11px] text-slate-400">
                              {dep.dexPoolReady ? 'DEX Pool Live' : 'Add LP in Token Factory'}
                            </div>
                          </td>
                          <td className="py-3 px-4 text-right font-mono text-xs tabular-nums">
                            <div className="text-slate-900 font-medium">
                              {dep.circulatingOnChain.toLocaleString()}
                            </div>
                            {dep.role === 'home' && (
                              <div className="text-blue-700">
                                {dep.lockedOnChain.toLocaleString()} locked
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-4 text-right font-mono text-xs tabular-nums text-slate-700">
                            <div>
                              {dep.dailyCap > 0
                                ? `Out: ${dep.dailyUsed.toLocaleString()} / ${dep.dailyCap.toLocaleString()}`
                                : `Out: ${dep.dailyUsed.toLocaleString()} / ∞`}
                            </div>
                            {dep.role === 'satellite' && (
                              <div className="text-[11px] text-slate-500">
                                {dep.dailyCap > 0
                                  ? `Mint: ${(dep.dailyMintUsed || 0).toLocaleString()} / ${dep.dailyCap.toLocaleString()}`
                                  : `Mint: ${(dep.dailyMintUsed || 0).toLocaleString()} / ∞`}
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-5 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => (isEditing ? setEditingChainId(null) : startEditDep(dep))}
                                className="p-2 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 cursor-pointer"
                                title="Configure cap & endpoint"
                              >
                                <SlidersHorizontal className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => handleToggleRoutePause(dep)}
                                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border cursor-pointer ${
                                  dep.status === 'active'
                                    ? 'border-slate-200 text-slate-700 hover:bg-slate-100'
                                    : 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                                }`}
                              >
                                {dep.status === 'active' ? (
                                  <>
                                    <Pause className="w-3 h-3" /> Pause
                                  </>
                                ) : (
                                  <>
                                    <Play className="w-3 h-3" /> Resume
                                  </>
                                )}
                              </button>
                            </div>
                          </td>
                        </tr>
                        {isEditing && (
                          <tr className="bg-slate-50/90">
                            <td colSpan={7} className="px-5 py-3.5">
                              <div className="grid grid-cols-1 md:grid-cols-5 gap-3 items-end">
                                <div>
                                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                                    Domain ID / EID
                                  </label>
                                  <input
                                    type="number"
                                    min="1"
                                    value={editDomainId}
                                    onChange={(e) => setEditDomainId(e.target.value)}
                                    className={monoInputClass}
                                  />
                                </div>
                                <div>
                                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                                    CCIP Selector (uint64)
                                  </label>
                                  <input
                                    value={editCcipSelector}
                                    onChange={(e) => setEditCcipSelector(e.target.value)}
                                    placeholder="Digits only"
                                    className={monoInputClass}
                                  />
                                </div>
                                <div>
                                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                                    24h Cap (0 = uncapped)
                                  </label>
                                  <input
                                    type="number"
                                    min="0"
                                    value={editDailyCap}
                                    onChange={(e) => setEditDailyCap(e.target.value)}
                                    className={monoInputClass}
                                  />
                                </div>
                                <div>
                                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                                    Messaging Endpoint / Router
                                  </label>
                                  <input
                                    value={editEndpoint}
                                    onChange={(e) => setEditEndpoint(e.target.value)}
                                    placeholder="0x... or T..."
                                    className={monoInputClass}
                                  />
                                </div>
                                <div className="flex items-center gap-2">
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => handleSaveDepEdit(dep.chainId)}
                                    className="min-h-[42px] px-4 py-2 text-xs font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 cursor-pointer"
                                  >
                                    Save
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setEditingChainId(null)}
                                    className="min-h-[42px] px-3 py-2 text-xs font-medium text-slate-600 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                                  >
                                    Cancel
                                  </button>
                                </div>
                              </div>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Expand to Next Chain + Cross-Chain Supply Bridge */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
            {/* One-Click Expand */}
            <form
              onSubmit={handleExpandChain}
              className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4"
            >
              <div className="flex items-center gap-2.5 pb-3 border-b border-slate-100">
                <GitBranch className="w-4 h-4 text-blue-600 shrink-0" />
                <div>
                  <h3 className="text-base font-semibold text-slate-900">
                    Expand to Another Chain
                  </h3>
                  <p className="text-xs text-slate-500">
                    Adds a zero-initial-supply satellite wired straight back to the Home Lockbox.
                  </p>
                </div>
              </div>

              {availableExpansionChains.length === 0 ? (
                <p className="text-sm text-slate-500 py-4">
                  Every active chain is already wired into {activeCluster.symbol}. Add a new network in{' '}
                  <strong>Chains &amp; Adapters</strong> to keep expanding.
                </p>
              ) : (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1.5">
                        Destination Chain
                      </label>
                      <select
                        value={expandChainId}
                        onChange={(e) => setExpandChainId(e.target.value)}
                        className={inputClass}
                      >
                        {availableExpansionChains.map((c) => (
                          <option key={c.id} value={c.chainId}>
                            {c.name} ({c.vmType})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1.5">
                        Daily Mint Cap (optional)
                      </label>
                      <input
                        type="number"
                        min="0"
                        value={expandDailyCap}
                        onChange={(e) => setExpandDailyCap(e.target.value)}
                        placeholder={
                          activeCluster.defaultDailyCap > 0
                            ? `Default: ${activeCluster.defaultDailyCap}`
                            : '0 = uncapped'
                        }
                        className={monoInputClass}
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1.5">
                        Domain ID / EID
                      </label>
                      <input
                        type="number"
                        min="1"
                        value={expandDomainId}
                        onChange={(e) => setExpandDomainId(e.target.value)}
                        className={monoInputClass}
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1.5">
                        Endpoint / Router Address
                      </label>
                      <input
                        value={expandEndpoint}
                        onChange={(e) => setExpandEndpoint(e.target.value)}
                        placeholder="Auto-filled or custom"
                        className={monoInputClass}
                      />
                    </div>
                  </div>

                  {selectedExpandChain && profiles[selectedExpandChain.chainId]?.notes && (
                    <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-[11px] text-slate-600">
                      <Globe className="w-3.5 h-3.5 inline mr-1.5 text-slate-400" />
                      {profiles[selectedExpandChain.chainId].notes}
                    </div>
                  )}

                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
                    <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer min-h-[40px]">
                      <input
                        type="checkbox"
                        checked={expandOnChain}
                        onChange={(e) => setExpandOnChain(e.target.checked)}
                        disabled={selectedExpandChain?.vmType === 'TRON'}
                        className="w-4 h-4 rounded border-slate-300 text-blue-600"
                      />
                      Deploy Satellite OFT On-Chain
                    </label>
                    <button
                      type="submit"
                      disabled={busy || !expandChainId}
                      className="min-h-[42px] inline-flex items-center justify-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                    >
                      <Plus className="w-4 h-4" />
                      Expand to {selectedExpandChain?.shortName || 'Chain'}
                    </button>
                  </div>
                </>
              )}
            </form>

            {/* Cross-Chain Bridge Router */}
            <form
              onSubmit={handleExecuteBridge}
              className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4"
            >
              <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100">
                <div className="flex items-center gap-2.5">
                  <ArrowLeftRight className="w-4 h-4 text-emerald-600 shrink-0" />
                  <div>
                    <h3 className="text-base font-semibold text-slate-900">
                      Bridge Supply ({bridgeDirectionLabel})
                    </h3>
                    <p className="text-xs text-slate-500">
                      Move {activeCluster.symbol} across any two wired chains with zero supply drift.
                    </p>
                  </div>
                </div>
              </div>

              {activeCluster.deployments.length < 2 ? (
                <p className="text-sm text-slate-500 py-4">
                  Expand {activeCluster.symbol} to at least one satellite chain on the left to move supply cross-chain.
                </p>
              ) : (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1.5">
                        Source Chain
                      </label>
                      <select
                        value={srcChainId}
                        onChange={(e) => setSrcChainId(e.target.value)}
                        className={inputClass}
                      >
                        {activeCluster.deployments.map((d) => (
                          <option key={d.chainId} value={d.chainId}>
                            {d.chainName} ({d.circulatingOnChain.toLocaleString()})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1.5">
                        Destination Chain
                      </label>
                      <select
                        value={dstChainId}
                        onChange={(e) => setDstChainId(e.target.value)}
                        className={inputClass}
                      >
                        {activeCluster.deployments
                          .filter((d) => String(d.chainId) !== srcChainId)
                          .map((d) => (
                            <option key={d.chainId} value={d.chainId}>
                              {d.chainName} ({d.role})
                            </option>
                          ))}
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1.5">
                        Amount ({activeCluster.symbol})
                      </label>
                      <input
                        required
                        type="number"
                        min="0.000001"
                        step="any"
                        value={bridgeAmount}
                        onChange={(e) => setBridgeAmount(e.target.value)}
                        className={monoInputClass}
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1.5">
                        Recipient ({dstChainObj?.vmType === 'TRON' ? 'T...' : '0x...'})
                      </label>
                      <input
                        required
                        value={bridgeRecipient}
                        onChange={(e) => setBridgeRecipient(e.target.value)}
                        placeholder={dstChainObj?.vmType === 'TRON' ? 'T...' : '0x...'}
                        className={`${monoInputClass} ${
                          bridgeRecipient &&
                          dstChainObj &&
                          !isAddressValidForVm(bridgeRecipient.trim(), dstChainObj.vmType)
                            ? 'border-rose-400 focus:border-rose-500'
                            : ''
                        }`}
                      />
                    </div>
                  </div>

                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
                    <span className="text-[11px] text-slate-500">
                      Mechanism: <strong className="text-slate-800">{bridgeDirectionLabel}</strong> ·
                      Supply stays strictly locked at {audit.globalCirculatingSupply.toLocaleString()}
                    </span>
                    <button
                      type="submit"
                      disabled={busy || !bridgeRecipient.trim()}
                      className="min-h-[42px] inline-flex items-center justify-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                    >
                      <ArrowLeftRight className="w-4 h-4" />
                      Execute Transfer
                    </button>
                  </div>
                </>
              )}
            </form>
          </div>

          {/* Wiring Manifest Exporter */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <Terminal className="w-4 h-4 text-slate-700 shrink-0" />
                <div>
                  <h3 className="text-base font-semibold text-slate-900">
                    Peer Wiring Manifest &amp; CLI Commands
                  </h3>
                  <p className="text-xs text-slate-500">
                    Export ready-to-run Foundry <code className="font-mono">setPeer</code> commands and JSON config for LayerZero V2 or Chainlink CCIP.
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleLoadManifest}
                  className="min-h-[38px] px-3.5 py-1.5 text-xs font-medium text-slate-800 bg-slate-100 rounded-lg hover:bg-slate-200 cursor-pointer"
                >
                  Generate Manifest
                </button>
                {manifestData && (
                  <>
                    <button
                      type="button"
                      onClick={() => copyText('manifest-active', activeManifestText)}
                      className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                    >
                      {copiedId === 'manifest-active' ? (
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      {copiedId === 'manifest-active' ? 'Copied' : 'Copy'}
                    </button>
                    <button
                      type="button"
                      onClick={handleDownloadManifest}
                      className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Download
                    </button>
                  </>
                )}
              </div>
            </div>

            {manifestData && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-1.5 p-1 bg-slate-100 rounded-lg w-fit">
                  {(
                    [
                      ['cast', 'cast / TronBox'],
                      ['lz', 'layerzero.config.ts'],
                      ['ccip', 'Chainlink CCIP'],
                      ['json', 'Full Manifest'],
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setManifestTab(key)}
                      className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer transition-colors ${
                        manifestTab === key
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                {activeManifestText ? (
                  <pre className="p-4 rounded-lg bg-slate-950 text-slate-100 text-[11px] font-mono overflow-x-auto leading-relaxed max-h-80">
                    {activeManifestText}
                  </pre>
                ) : (
                  <div className="text-xs text-slate-500">
                    Expand to at least 2 chains to generate bidirectional peer wiring commands.
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Transfer Audit Trail */}
          {clusterTransfers.length > 0 && (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200">
                <h3 className="text-base font-semibold text-slate-900">
                  Cross-Chain Supply History
                </h3>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 text-xs font-medium text-slate-500 bg-slate-50/70">
                      <th className="py-2.5 px-5">Route</th>
                      <th className="py-2.5 px-4">Mechanism</th>
                      <th className="py-2.5 px-4 text-right">Amount</th>
                      <th className="py-2.5 px-4 text-right">Global Supply After</th>
                      <th className="py-2.5 px-5 text-right">Message / Tx</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {clusterTransfers.slice(0, 20).map((tr) => {
                      const dstCh = snapshot.chains.find((c) => c.chainId === tr.dstChainId);
                      const txHref = dstCh ? getTxExplorerUrl(dstCh, tr.txHash) : null;
                      return (
                        <tr key={tr.id}>
                          <td className="py-3 px-5 font-medium text-slate-800 whitespace-nowrap">
                            {tr.srcChainName} → {tr.dstChainName}
                          </td>
                          <td className="py-3 px-4 text-slate-600 capitalize">
                            {tr.direction.replace(/-/g, ' ')}
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-900">
                            {tr.amount.toLocaleString()} {tr.symbol}
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums text-emerald-700">
                            {tr.globalSupplyAfter.toLocaleString()}
                          </td>
                          <td className="py-3 px-5 text-right font-mono text-slate-500">
                            {txHref && tr.executionMode === 'on-chain' ? (
                              <a
                                href={txHref}
                                target="_blank"
                                rel="noreferrer"
                                className="hover:text-blue-600 inline-flex items-center gap-1"
                              >
                                {shortHex(tr.txHash, 6, 4)}
                                <ExternalLink className="w-3 h-3" />
                              </a>
                            ) : (
                              shortHex(tr.messageId, 6, 4)
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
