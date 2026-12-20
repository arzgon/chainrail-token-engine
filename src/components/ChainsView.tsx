import React, { useEffect, useState } from 'react';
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
  Wallet,
  QrCode,
  RefreshCw,
  KeyRound,
  Trash2,
  Eye,
  EyeOff,
  ShieldCheck,
  Rocket,
  Download,
} from 'lucide-react';
import { api } from '../api';
import type {
  ChainAdapter,
  DeployContractsResult,
  PlatformSnapshot,
  RpcPingResult,
  VMType,
} from '../types';
import { ChainIcon, shortHex } from './ChainIcon';
import { QrCodeDisplay } from './QrComponents';
import { getAddressExplorerUrl, getTxExplorerUrl, isAddressValidForVm } from '../utils/explorer';

interface ChainsViewProps {
  snapshot: PlatformSnapshot;
  onSnapshot: (s: PlatformSnapshot) => void;
}

const PRESET_PLUGINS = [
  {
    name: 'Linea Mainnet',
    shortName: 'Linea',
    vmType: 'EVM' as VMType,
    chainId: '59144',
    nativeSymbol: 'ETH',
    rpcUrl: 'https://rpc.linea.build',
    explorerUrl: 'https://lineascan.build',
    usdcAddress: '0x176211869cA2b568f2A7D4EE941E073a821EE1ff',
  },
  {
    name: 'Gnosis Chain',
    shortName: 'Gnosis',
    vmType: 'EVM' as VMType,
    chainId: '100',
    nativeSymbol: 'xDAI',
    rpcUrl: 'https://rpc.gnosischain.com',
    explorerUrl: 'https://gnosisscan.io',
    usdcAddress: '0xDDAfbb505ad214D7b80b1f830fcCc89B60fb7A83',
  },
  {
    name: 'TRON Shasta Testnet',
    shortName: 'TRON Shasta',
    vmType: 'TRON' as VMType,
    chainId: '2494104990',
    nativeSymbol: 'TRX',
    rpcUrl: 'https://api.shasta.trongrid.io',
    explorerUrl: 'https://shasta.tronscan.org',
    usdcAddress: 'TG3XXyExBkPp9nzdajDZsozEu4BkaSJozs',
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

  // Escrow Signer (Platform Approval Stamp) controls
  const [escrowBusy, setEscrowBusy] = useState(false);
  const [showEscrowImport, setShowEscrowImport] = useState(false);
  const [escrowImportKey, setEscrowImportKey] = useState('');
  const [confirmEscrowReplace, setConfirmEscrowReplace] = useState(false);

  // Per-chain Fee Wallet & API Key controls
  const [walletBusyId, setWalletBusyId] = useState<number | null>(null);
  const [balanceBusyId, setBalanceBusyId] = useState<number | null>(null);
  const [qrOpenId, setQrOpenId] = useState<number | null>(null);
  const [importOpenId, setImportOpenId] = useState<number | null>(null);
  const [importKeyDraft, setImportKeyDraft] = useState('');
  const [apiKeyOpenId, setApiKeyOpenId] = useState<number | null>(null);
  const [apiKeyDraft, setApiKeyDraft] = useState('');
  const [apiKeyBusyId, setApiKeyBusyId] = useState<number | null>(null);
  const [exportOpenId, setExportOpenId] = useState<number | null>(null);
  const [exportMode, setExportMode] = useState<'keystore' | 'raw'>('keystore');
  const [exportPassword, setExportPassword] = useState('');
  const [exportFilePassword, setExportFilePassword] = useState('');
  const [exportBusy, setExportBusy] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  const [revealedKeys, setRevealedKeys] = useState<
    Record<
      number,
      {
        privateKey: string;
        privateKeyPrefixed: string;
        privateKeyRawHex: string;
        importFormatNote: string;
        expiresAt: number;
      }
    >
  >({});
  const [showPrefixedFor, setShowPrefixedFor] = useState<Record<number, boolean>>({});
  const [nowTick, setNowTick] = useState(() => Date.now());
  const [vaultOpen, setVaultOpen] = useState(false);
  const [vaultAdminPass, setVaultAdminPass] = useState('');
  const [vaultFilePass, setVaultFilePass] = useState('');
  const [vaultBusy, setVaultBusy] = useState(false);
  const [vaultError, setVaultError] = useState<string | null>(null);
  const [confirmRemoveId, setConfirmRemoveId] = useState<number | null>(null);
  const [deployingChainId, setDeployingChainId] = useState<number | null>(null);
  const [deployResults, setDeployResults] = useState<Record<number, DeployContractsResult>>({});

  const storedFeeWalletCount = snapshot.chains.filter((c) => {
    const w = snapshot.chainWallets?.[c.chainId];
    return Boolean(w?.hasPrivateKey && (w.source === 'admin-generated' || w.source === 'admin-imported'));
  }).length;

  useEffect(() => {
    const activeIds = Object.keys(revealedKeys);
    if (activeIds.length === 0) return;
    const timer = window.setInterval(() => {
      const now = Date.now();
      setNowTick(now);
      setRevealedKeys((prev) => {
        let changed = false;
        const next = { ...prev };
        for (const [idStr, entry] of Object.entries(prev)) {
          if (entry.expiresAt <= now) {
            delete next[Number(idStr)];
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [revealedKeys]);

  const triggerJsonDownload = (filename: string, content: string) => {
    const blob = new Blob([content], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleCopy = (key: string, val: string) => {
    navigator.clipboard.writeText(val);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1500);
  };

  const handleGenerateEscrowSigner = async () => {
    setEscrowBusy(true);
    setError(null);
    setChainSuccess(null);
    try {
      const res = await api.generateEscrowSigner();
      onSnapshot(res.snapshot);
      setConfirmEscrowReplace(false);
      setChainSuccess(`Permanent approval stamp saved (${shortHex(res.address, 8, 6)}). Encrypted in server vault.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate approval stamp.');
    } finally {
      setEscrowBusy(false);
    }
  };

  const handleImportEscrowSigner = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!escrowImportKey.trim()) return;
    setEscrowBusy(true);
    setError(null);
    setChainSuccess(null);
    try {
      const res = await api.importEscrowSigner(escrowImportKey.trim());
      onSnapshot(res.snapshot);
      setEscrowImportKey('');
      setShowEscrowImport(false);
      setChainSuccess(`Imported approval stamp (${shortHex(res.address, 8, 6)}). Encrypted in server vault.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to import approval stamp key.');
    } finally {
      setEscrowBusy(false);
    }
  };

  const handleGenerateFeeWallet = async (chain: ChainAdapter) => {
    setWalletBusyId(chain.chainId);
    setError(null);
    setChainSuccess(null);
    try {
      const res = await api.generateChainFeeWallet(chain.chainId);
      onSnapshot(res.snapshot);
      setQrOpenId(chain.chainId);
      setImportOpenId(null);
      setImportKeyDraft('');
      setChainSuccess(
        `Created ${chain.shortName} fee wallet (${shortHex(res.wallet.address || '', 8, 6)}). Send a small ${chain.nativeSymbol} balance to fund user fees.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : `Failed to create ${chain.shortName} fee wallet.`);
    } finally {
      setWalletBusyId(null);
    }
  };

  const handleImportFeeWallet = async (e: React.FormEvent, chain: ChainAdapter) => {
    e.preventDefault();
    if (!importKeyDraft.trim()) return;
    setWalletBusyId(chain.chainId);
    setError(null);
    setChainSuccess(null);
    try {
      const res = await api.importChainFeeWallet(chain.chainId, importKeyDraft.trim());
      onSnapshot(res.snapshot);
      setImportKeyDraft('');
      setImportOpenId(null);
      setQrOpenId(chain.chainId);
      setChainSuccess(`Imported ${chain.shortName} fee wallet (${shortHex(res.wallet.address || '', 8, 6)}). Encrypted on server.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : `Failed to import ${chain.shortName} fee wallet.`);
    } finally {
      setWalletBusyId(null);
    }
  };

  const handleCheckFeeBalance = async (chain: ChainAdapter) => {
    setBalanceBusyId(chain.chainId);
    setError(null);
    try {
      const res = await api.refreshChainFeeWalletBalance(chain.chainId);
      onSnapshot(res.snapshot);
    } catch (err) {
      setError(err instanceof Error ? err.message : `Could not check ${chain.shortName} balance.`);
    } finally {
      setBalanceBusyId(null);
    }
  };

  const handleSaveApiKey = async (e: React.FormEvent, chain: ChainAdapter) => {
    e.preventDefault();
    setApiKeyBusyId(chain.chainId);
    setError(null);
    setChainSuccess(null);
    try {
      const res = await api.updateChainRpcApiKey(chain.chainId, apiKeyDraft.trim(), false);
      onSnapshot(res.snapshot);
      setApiKeyDraft('');
      setApiKeyOpenId(null);
      setChainSuccess(`Saved encrypted API key for ${chain.shortName}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : `Failed to save ${chain.shortName} API key.`);
    } finally {
      setApiKeyBusyId(null);
    }
  };

  const handleClearApiKey = async (chain: ChainAdapter) => {
    setApiKeyBusyId(chain.chainId);
    setError(null);
    setChainSuccess(null);
    try {
      const res = await api.updateChainRpcApiKey(chain.chainId, '', true);
      onSnapshot(res.snapshot);
      setChainSuccess(`Cleared saved API key for ${chain.shortName}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : `Failed to clear ${chain.shortName} API key.`);
    } finally {
      setApiKeyBusyId(null);
    }
  };

  const handleExportPrivateKey = async (e: React.FormEvent, chain: ChainAdapter) => {
    e.preventDefault();
    setExportBusy(true);
    setExportError(null);
    setExportNotice(null);
    try {
      const res = await api.exportChainFeeWalletPrivateKey(chain.chainId, exportPassword);
      if (res.snapshot) onSnapshot(res.snapshot);
      const now = Date.now();
      setNowTick(now);
      setRevealedKeys((prev) => ({
        ...prev,
        [chain.chainId]: {
          privateKey: res.privateKey,
          privateKeyPrefixed: res.privateKeyPrefixed,
          privateKeyRawHex: res.privateKeyRawHex,
          importFormatNote: res.importFormatNote,
          expiresAt: now + 60_000,
        },
      }));
      setExportPassword('');
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'Incorrect admin passcode.');
    } finally {
      setExportBusy(false);
    }
  };

  const handleExportKeystore = async (e: React.FormEvent, chain: ChainAdapter) => {
    e.preventDefault();
    if (exportFilePassword.length < 8) {
      setExportError('Backup file password must be at least 8 characters.');
      return;
    }
    setExportBusy(true);
    setExportError(null);
    setExportNotice(null);
    try {
      const res = await api.exportChainFeeWalletKeystore(
        chain.chainId,
        exportPassword,
        exportFilePassword
      );
      if (res.snapshot) onSnapshot(res.snapshot);
      triggerJsonDownload(res.filename, res.keystore);
      setExportPassword('');
      setExportFilePassword('');
      setExportNotice(
        `Downloaded ${res.filename}. Keep it and your file password safe—MetaMask and Rabby accept it under Import Account → JSON File.`
      );
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'Could not export encrypted keystore.');
    } finally {
      setExportBusy(false);
    }
  };

  const handleExportAllVault = async (e: React.FormEvent) => {
    e.preventDefault();
    if (vaultFilePass.length < 8) {
      setVaultError('Backup file password must be at least 8 characters.');
      return;
    }
    setVaultBusy(true);
    setVaultError(null);
    setError(null);
    setChainSuccess(null);
    try {
      const res = await api.exportAllFeeWalletsVault(vaultAdminPass, vaultFilePass);
      if (res.snapshot) onSnapshot(res.snapshot);
      triggerJsonDownload(res.filename, JSON.stringify(res.vault, null, 2));
      setVaultAdminPass('');
      setVaultFilePass('');
      setVaultOpen(false);
      setChainSuccess(
        `Downloaded encrypted backup (${res.filename}) covering ${res.walletCount} fee wallet${res.walletCount === 1 ? '' : 's'}.`
      );
    } catch (err) {
      setVaultError(err instanceof Error ? err.message : 'Could not export encrypted vault.');
    } finally {
      setVaultBusy(false);
    }
  };

  const closeExportPanel = (targetChainId: number) => {
    setExportOpenId(null);
    setExportPassword('');
    setExportFilePassword('');
    setExportError(null);
    setExportNotice(null);
    setRevealedKeys((prev) => {
      const next = { ...prev };
      delete next[targetChainId];
      return next;
    });
    setShowPrefixedFor((prev) => {
      const next = { ...prev };
      delete next[targetChainId];
      return next;
    });
  };

  const handleRemoveFeeWallet = async (chain: ChainAdapter) => {
    setWalletBusyId(chain.chainId);
    setError(null);
    setChainSuccess(null);
    try {
      const res = await api.deleteChainFeeWallet(chain.chainId);
      onSnapshot(res.snapshot);
      setConfirmRemoveId(null);
      setQrOpenId((prev) => (prev === chain.chainId ? null : prev));
      closeExportPanel(chain.chainId);
      setChainSuccess(`Removed admin-managed fee wallet from ${chain.shortName}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : `Failed to remove ${chain.shortName} fee wallet.`);
    } finally {
      setWalletBusyId(null);
    }
  };

  const handleDeployPlatformContracts = async (chain: ChainAdapter) => {
    setDeployingChainId(chain.chainId);
    setError(null);
    setChainSuccess(null);
    try {
      const res = await api.deployPlatformContracts(chain.chainId);
      onSnapshot(res.snapshot);
      setDeployResults((prev) => ({ ...prev, [chain.chainId]: res.result }));
      if (res.result.ping) {
        setPingResults((prev) => ({ ...prev, [chain.chainId]: res.result.ping! }));
      }
      setChainSuccess(
        res.result.vmType === 'TRON'
          ? `Deployed and bound TronTokenFactory on ${chain.shortName} (fee: ${res.result.gasCostNative} ${res.result.nativeSymbol}).`
          : `Deployed and bound Factory, Escrow Router, and Relayer Vault on ${chain.shortName} (gas: ${res.result.gasCostNative} ${res.result.nativeSymbol}${res.result.escrowBoundTenants ? `, bound ${res.result.escrowBoundTenants} tenant signer(s)` : ''}).`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : `Contract deployment failed on ${chain.shortName}.`);
    } finally {
      setDeployingChainId(null);
    }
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
      if (res.snapshot.rpcChecks) {
        setPingResults(res.snapshot.rpcChecks);
      } else {
        setPingResults((prev) => {
          const next = { ...prev };
          delete next[targetChainId];
          return next;
        });
      }
      setEditingChainId(null);
      setChainSuccess(`Updated contract bindings and re-verified on-chain status for chain ${targetChainId}.`);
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
            Polygon PoS Mainnet and TRON Mainnet operate out-of-the-box alongside Base and Arbitrum.
            Plug in additional EVM or TRON-compatible networks and verify deployed on-chain bytecode via RPC.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {storedFeeWalletCount > 0 && (
            <button
              type="button"
              onClick={() => {
                setVaultOpen((v) => !v);
                setVaultError(null);
                setVaultAdminPass('');
                setVaultFilePass('');
              }}
              className="inline-flex items-center justify-center gap-2 px-4 py-2 min-h-[44px] text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-4 h-4" />
              Export Vault ({storedFeeWalletCount})
            </button>
          )}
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

      {vaultOpen && storedFeeWalletCount > 0 && (
        <form
          onSubmit={handleExportAllVault}
          className="bg-white border border-slate-200 rounded-xl p-5 space-y-3"
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Download Encrypted Backup of All Fee Wallets ({storedFeeWalletCount})
              </h2>
              <p className="text-xs text-slate-600 mt-0.5">
                Bundles every created or imported chain fee wallet into one AES-256-GCM encrypted{' '}
                <code className="font-mono">.enc.json</code> file. No plaintext keys leave the server
                or sit in your Downloads folder.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setVaultOpen(false)}
              className="text-xs font-medium text-slate-500 hover:text-slate-800 cursor-pointer shrink-0"
            >
              Cancel
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <input
              type="password"
              required
              autoComplete="current-password"
              value={vaultAdminPass}
              onChange={(e) => setVaultAdminPass(e.target.value)}
              placeholder="Current admin passcode"
              className={inputClass}
            />
            <input
              type="password"
              required
              minLength={8}
              autoComplete="new-password"
              value={vaultFilePass}
              onChange={(e) => setVaultFilePass(e.target.value)}
              placeholder="Backup file password (8+ chars)"
              className={inputClass}
            />
            <button
              type="submit"
              disabled={vaultBusy}
              className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer disabled:opacity-60"
            >
              <Download className="w-3.5 h-3.5" />
              {vaultBusy ? 'Encrypting...' : 'Download Encrypted Vault'}
            </button>
          </div>
          {vaultError && <p className="text-xs text-rose-700">{vaultError}</p>}
        </form>
      )}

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

      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-blue-600 shrink-0" />
              <h2 className="text-sm font-semibold text-slate-900">
                Platform Approval Stamp (Escrow Signer)
              </h2>
            </div>
            <p className="text-xs text-slate-600 max-w-2xl leading-relaxed">
              Your platform&apos;s digital rubber stamp for approving held escrow payouts. It holds{' '}
              <strong>no money</strong>—create it once here so it stays permanent across restarts.
            </p>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-1 text-xs text-slate-600">
              <button
                type="button"
                onClick={() => handleCopy('escrow-signer', snapshot.escrowSignerAddress)}
                className="inline-flex items-center gap-1.5 font-mono text-slate-900 hover:text-blue-600 cursor-pointer"
              >
                {shortHex(snapshot.escrowSignerAddress, 10, 8)}
                {copiedKey === 'escrow-signer' ? (
                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                ) : (
                  <Copy className="w-3.5 h-3.5 text-slate-400" />
                )}
              </button>
              <span
                className={`font-medium ${
                  snapshot.enterpriseStatus.escrowSignerSource === 'temporary'
                    ? 'text-amber-700'
                    : 'text-emerald-700'
                }`}
              >
                {snapshot.enterpriseStatus.escrowSignerSource === 'env'
                  ? 'Locked by server .env'
                  : snapshot.enterpriseStatus.escrowSignerSource === 'admin-generated'
                    ? 'Saved in encrypted vault'
                    : snapshot.enterpriseStatus.escrowSignerSource === 'admin-imported'
                      ? 'Imported in encrypted vault'
                      : 'Temporary (resets on restart)'}
              </span>
              <span className="text-slate-500">
                Vault encryption:{' '}
                {snapshot.enterpriseStatus.vaultKeyViaEnv
                  ? 'SETTINGS_ENCRYPTION_KEY (.env)'
                  : 'Auto-generated key (data/.vault-key)'}
              </span>
            </div>
          </div>

          {snapshot.enterpriseStatus.escrowSignerSource !== 'env' && (
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {snapshot.enterpriseStatus.escrowSignerSource === 'temporary' ? (
                <button
                  type="button"
                  disabled={escrowBusy}
                  onClick={handleGenerateEscrowSigner}
                  className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer disabled:opacity-60"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  {escrowBusy ? 'Saving...' : 'Generate Permanent Stamp'}
                </button>
              ) : confirmEscrowReplace ? (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={escrowBusy}
                    onClick={handleGenerateEscrowSigner}
                    className="min-h-[44px] px-3 py-2 text-xs font-medium text-white bg-rose-600 rounded-lg hover:bg-rose-700 cursor-pointer disabled:opacity-60"
                  >
                    {escrowBusy ? 'Replacing...' : 'Confirm Rotate'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmEscrowReplace(false)}
                    className="min-h-[44px] px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmEscrowReplace(true)}
                  className="min-h-[44px] px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                >
                  Rotate Stamp
                </button>
              )}

              <button
                type="button"
                onClick={() => setShowEscrowImport((v) => !v)}
                className="min-h-[44px] px-3.5 py-2 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 rounded-lg hover:bg-slate-100 cursor-pointer"
              >
                {showEscrowImport ? 'Close Import' : 'Import Key'}
              </button>
            </div>
          )}
        </div>

        {showEscrowImport && snapshot.enterpriseStatus.escrowSignerSource !== 'env' && (
          <form
            onSubmit={handleImportEscrowSigner}
            className="pt-3 border-t border-slate-100 flex flex-col sm:flex-row gap-2.5"
          >
            <input
              type="password"
              required
              autoComplete="off"
              value={escrowImportKey}
              onChange={(e) => setEscrowImportKey(e.target.value)}
              placeholder="Paste 64-character hex private key (0x...)"
              className={`${monoInputClass} flex-1`}
            />
            <button
              type="submit"
              disabled={escrowBusy}
              className="min-h-[44px] px-4 py-2 text-xs font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 cursor-pointer shrink-0 disabled:opacity-60"
            >
              {escrowBusy ? 'Importing...' : 'Save Encrypted Key'}
            </button>
          </form>
        )}
      </div>

      <div className="p-4 rounded-xl bg-white border border-slate-200 text-xs text-slate-600 leading-relaxed flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <span className="font-semibold text-slate-900">Live Mainnet Verification:</span>{' '}
          Click <strong>Ping RPC</strong> on any network below to query live block height and inspect whether <code className="font-mono text-slate-800">MultiTokenFactory</code>, <code className="font-mono text-slate-800">EscrowSettlementRouter</code>, <code className="font-mono text-slate-800">SponsorRelayerVault</code>, and <code className="font-mono text-slate-800">USDC</code> have verified on-chain bytecode. Click <strong>Configure</strong> to bind your deployed mainnet contracts.
        </div>
        <span className="font-mono text-[11px] text-slate-500 shrink-0 tabular-nums">
          Fee Wallets: {Object.values(snapshot.chainWallets || {}).filter((w) => w.hasPrivateKey).length}/{snapshot.chains.length}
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
          const feeWallet = snapshot.chainWallets?.[chain.chainId];
          const hasStoredVaultKey =
            feeWallet?.source === 'admin-generated' || feeWallet?.source === 'admin-imported';
          const feeExplorerUrl = feeWallet?.address ? getAddressExplorerUrl(chain, feeWallet.address) : null;
          const apiKeyLabel = chain.vmType === 'TRON' ? 'TronGrid API Key' : 'RPC API Key';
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
                    <div className="space-y-1.5 pt-1.5 border-t border-emerald-200/70">
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 text-[11px]">
                        {[
                          ['Factory', ping.contracts.factoryDeployed, false],
                          ['Escrow', ping.contracts.escrowDeployed, chain.vmType === 'TRON'],
                          ['Relayer', ping.contracts.relayerDeployed, chain.vmType === 'TRON'],
                          ['USDC', ping.contracts.usdcDeployed, false],
                        ].map(([label, deployed, evmOnly]) => (
                          <div key={label as string} className="flex items-center justify-between gap-1">
                            <span className="text-emerald-800/80">{label}:</span>
                            <span
                              className={
                                deployed === true
                                  ? 'text-emerald-800 font-semibold'
                                  : evmOnly
                                    ? 'text-slate-500'
                                    : 'text-amber-700'
                              }
                            >
                              {deployed === true
                                ? 'Live'
                                : evmOnly
                                  ? 'EVM only'
                                  : deployed === false
                                    ? 'Not deployed'
                                    : 'N/A'}
                            </span>
                          </div>
                        ))}
                      </div>
                      {(ping.contracts.factoryDeployed === false ||
                        (chain.vmType === 'EVM' &&
                          (ping.contracts.escrowDeployed === false ||
                            ping.contracts.relayerDeployed === false))) && (
                        <div className="text-[11px] font-sans text-emerald-900/80 leading-relaxed">
                          RPC is healthy. Platform contracts show &ldquo;Not deployed&rdquo; until the bound address holds a verified platform contract—either fund this chain&apos;s Fee Wallet and click{' '}
                          <strong>{chain.vmType === 'TRON' ? 'Deploy TRON Factory' : 'Deploy Platform Contracts'}</strong>, or paste your already-deployed contract address under{' '}
                          <strong>Edit Chain Bindings</strong> and save.
                        </div>
                      )}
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

              {/* Per-Chain Fee Wallet & API Key Section */}
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <Wallet className="w-4 h-4 text-slate-700 shrink-0" />
                    <span className="text-xs font-semibold text-slate-900">
                      {chain.shortName} Fee Wallet ({chain.nativeSymbol})
                    </span>
                  </div>
                  <span
                    className={`text-[11px] font-medium ${
                      feeWallet?.address ? 'text-emerald-700' : 'text-slate-500'
                    }`}
                  >
                    {feeWallet?.source === 'admin-generated'
                      ? 'Admin-created (encrypted)'
                      : feeWallet?.source === 'admin-imported'
                        ? 'Imported (encrypted)'
                        : feeWallet?.source === 'env'
                          ? 'From server .env'
                          : 'Not created yet'}
                  </span>
                </div>

                {!feeWallet?.address ? (
                  <div className="space-y-3">
                    <p className="text-xs text-slate-600 leading-relaxed">
                      Create a fresh wallet for {chain.shortName} right here. The private key is encrypted on the server automatically—just deposit a small amount of{' '}
                      <strong>{chain.nativeSymbol}</strong> so your users can transact free.
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={walletBusyId === chain.chainId}
                        onClick={() => handleGenerateFeeWallet(chain)}
                        className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 cursor-pointer disabled:opacity-60"
                      >
                        <Wallet className="w-3.5 h-3.5" />
                        {walletBusyId === chain.chainId ? 'Creating...' : 'Create Fee Wallet'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setImportOpenId((prev) => (prev === chain.chainId ? null : chain.chainId));
                          setImportKeyDraft('');
                        }}
                        className="min-h-[44px] px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                      >
                        {importOpenId === chain.chainId ? 'Cancel Import' : 'Import Existing Key'}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                      <div className="min-w-0">
                        <div className="text-[11px] text-slate-500">Deposit Address</div>
                        <div className="flex items-center gap-1.5 mt-0.5">
                          <button
                            type="button"
                            onClick={() => handleCopy(`fee:${chain.chainId}`, feeWallet.address || '')}
                            className="inline-flex items-center gap-1.5 font-mono text-slate-900 hover:text-blue-600 cursor-pointer"
                          >
                            {shortHex(feeWallet.address, 10, 8)}
                            {copiedKey === `fee:${chain.chainId}` ? (
                              <Check className="w-3.5 h-3.5 text-emerald-600" />
                            ) : (
                              <Copy className="w-3.5 h-3.5 text-slate-400" />
                            )}
                          </button>
                          {feeExplorerUrl && (
                            <a
                              href={feeExplorerUrl}
                              target="_blank"
                              rel="noreferrer"
                              aria-label={`Open ${chain.shortName} fee wallet on explorer`}
                              className="text-slate-400 hover:text-blue-600"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                            </a>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-4 sm:justify-end sm:text-right shrink-0">
                        <div>
                          <div className="text-[11px] text-slate-500">Native Gas</div>
                          <div className="font-mono font-semibold text-slate-900 tabular-nums mt-0.5">
                            {feeWallet.nativeBalance !== null
                              ? `${feeWallet.nativeBalance.toFixed(4)} ${chain.nativeSymbol}`
                              : 'Not checked'}
                          </div>
                        </div>
                        <div>
                          <div className="text-[11px] text-slate-500">USDC (for Pools)</div>
                          <div className="font-mono font-semibold text-slate-900 tabular-nums mt-0.5">
                            {feeWallet.usdcBalance != null
                              ? `${feeWallet.usdcBalance.toFixed(2)} USDC`
                              : '—'}
                          </div>
                        </div>
                      </div>
                    </div>

                    {feeWallet.balanceError && (
                      <div className="text-[11px] text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-2.5 py-1.5">
                        Balance check error: {feeWallet.balanceError}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setQrOpenId((prev) => (prev === chain.chainId ? null : chain.chainId))}
                        className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                      >
                        <QrCode className="w-3.5 h-3.5" />
                        {qrOpenId === chain.chainId ? 'Hide QR' : 'Deposit QR'}
                      </button>

                      <button
                        type="button"
                        disabled={balanceBusyId === chain.chainId}
                        onClick={() => handleCheckFeeBalance(chain)}
                        className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer disabled:opacity-60"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${balanceBusyId === chain.chainId ? 'animate-spin' : ''}`} />
                        {balanceBusyId === chain.chainId ? 'Checking...' : 'Check Balance'}
                      </button>

                      {hasStoredVaultKey && (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              if (exportOpenId === chain.chainId) {
                                closeExportPanel(chain.chainId);
                              } else {
                                setExportOpenId(chain.chainId);
                                setExportMode(chain.vmType === 'TRON' ? 'raw' : 'keystore');
                                setExportPassword('');
                                setExportFilePassword('');
                                setExportError(null);
                                setExportNotice(null);
                              }
                            }}
                            className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                          >
                            {exportOpenId === chain.chainId ? <EyeOff className="w-3.5 h-3.5" /> : <KeyRound className="w-3.5 h-3.5" />}
                            Export Key
                          </button>

                          {confirmRemoveId === chain.chainId ? (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={walletBusyId === chain.chainId}
                                onClick={() => handleRemoveFeeWallet(chain)}
                                className="min-h-[40px] px-2.5 py-1.5 text-xs font-medium text-white bg-rose-600 rounded-lg hover:bg-rose-700 cursor-pointer disabled:opacity-60"
                              >
                                Confirm Remove
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmRemoveId(null)}
                                className="min-h-[40px] px-2.5 py-1.5 text-xs font-medium text-slate-600 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmRemoveId(chain.chainId)}
                              className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-rose-700 bg-white border border-rose-200 rounded-lg hover:bg-rose-50 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              Remove
                            </button>
                          )}
                        </>
                      )}
                    </div>

                    {qrOpenId === chain.chainId && (
                      <div className="pt-3 border-t border-slate-200 flex flex-col items-center gap-2">
                        <p className="text-[11px] text-slate-600 text-center max-w-sm">
                          Scan or copy this address to send a small working balance of{' '}
                          <strong>{chain.nativeSymbol}</strong> on <strong>{chain.name}</strong>.
                        </p>
                        <QrCodeDisplay
                          value={feeWallet.address}
                          size={168}
                          label={feeWallet.address}
                          fileName={`${chain.shortName.toLowerCase().replace(/\s+/g, '-')}-fee-wallet.png`}
                        />
                      </div>
                    )}

                    {exportOpenId === chain.chainId && hasStoredVaultKey && (() => {
                      const revealed = revealedKeys[chain.chainId];
                      const secsLeft = revealed
                        ? Math.max(0, Math.ceil((revealed.expiresAt - nowTick) / 1000))
                        : 0;
                      const displayKey = revealed
                        ? chain.vmType === 'TRON' && showPrefixedFor[chain.chainId]
                          ? revealed.privateKeyPrefixed
                          : revealed.privateKey
                        : '';
                      return (
                        <div className="pt-3 border-t border-slate-200 space-y-3">
                          <div className="inline-flex rounded-lg bg-slate-100 p-0.5 text-[11px] font-medium">
                            <button
                              type="button"
                              onClick={() => {
                                setExportMode('keystore');
                                setExportError(null);
                                setExportNotice(null);
                              }}
                              className={`px-3 py-1.5 rounded-md cursor-pointer transition-colors ${
                                exportMode === 'keystore'
                                  ? 'bg-white text-slate-900 shadow-xs'
                                  : 'text-slate-600 hover:text-slate-900'
                              }`}
                            >
                              Encrypted Keystore (.json)
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setExportMode('raw');
                                setExportError(null);
                                setExportNotice(null);
                              }}
                              className={`px-3 py-1.5 rounded-md cursor-pointer transition-colors ${
                                exportMode === 'raw'
                                  ? 'bg-white text-slate-900 shadow-xs'
                                  : 'text-slate-600 hover:text-slate-900'
                              }`}
                            >
                              Reveal Private Key
                            </button>
                          </div>

                          {exportMode === 'keystore' ? (
                            <form
                              onSubmit={(e) => handleExportKeystore(e, chain)}
                              className="space-y-2"
                            >
                              <p className="text-[11px] text-slate-600">
                                Downloads a password-encrypted Web3 V3 keystore file—no plaintext key
                                shown on screen or saved to disk. Works directly with{' '}
                                <strong>MetaMask, Rabby, Foundry, and ethers.js</strong>.
                              </p>
                              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                                <input
                                  type="password"
                                  required
                                  autoComplete="current-password"
                                  value={exportPassword}
                                  onChange={(e) => setExportPassword(e.target.value)}
                                  placeholder="Current admin passcode"
                                  className={inputClass}
                                />
                                <input
                                  type="password"
                                  required
                                  minLength={8}
                                  autoComplete="new-password"
                                  value={exportFilePassword}
                                  onChange={(e) => setExportFilePassword(e.target.value)}
                                  placeholder="Backup file password (8+ chars)"
                                  className={inputClass}
                                />
                                <button
                                  type="submit"
                                  disabled={exportBusy}
                                  className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer shrink-0 disabled:opacity-60"
                                >
                                  <Download className="w-3.5 h-3.5" />
                                  {exportBusy ? 'Encrypting...' : 'Download Keystore'}
                                </button>
                              </div>
                            </form>
                          ) : !revealed ? (
                            <form
                              onSubmit={(e) => handleExportPrivateKey(e, chain)}
                              className="space-y-2"
                            >
                              <p className="text-[11px] text-slate-600">
                                Re-enter your admin passcode to reveal the{' '}
                                {chain.vmType === 'TRON'
                                  ? 'TronLink-ready 64-character private key (no 0x prefix)'
                                  : 'MetaMask-ready 0x private key'}
                                . It auto-clears from memory after 60 seconds.
                              </p>
                              <div className="flex flex-col sm:flex-row gap-2">
                                <input
                                  type="password"
                                  required
                                  autoComplete="current-password"
                                  value={exportPassword}
                                  onChange={(e) => setExportPassword(e.target.value)}
                                  placeholder="Current admin passcode"
                                  className={`${inputClass} flex-1`}
                                />
                                <button
                                  type="submit"
                                  disabled={exportBusy}
                                  className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer shrink-0 disabled:opacity-60"
                                >
                                  <Eye className="w-3.5 h-3.5" />
                                  {exportBusy ? 'Verifying...' : 'Reveal Key'}
                                </button>
                              </div>
                            </form>
                          ) : (
                            <div className="space-y-2 p-3 rounded-lg bg-amber-50 border border-amber-200">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <p className="text-[11px] font-medium text-amber-900">
                                  Anyone with this key can sign and spend funds in this wallet.
                                </p>
                                <span className="text-[11px] font-mono text-amber-800 tabular-nums">
                                  Auto-hides in {secsLeft}s
                                </span>
                              </div>
                              <div className="font-mono text-xs break-all bg-white border border-amber-200 rounded px-2.5 py-2 text-slate-900 select-all">
                                {displayKey}
                              </div>
                              <p className="text-[11px] text-amber-900/90">
                                {chain.vmType === 'TRON' && showPrefixedFor[chain.chainId]
                                  ? 'Showing 0x-prefixed hex (for developer scripts).'
                                  : revealed.importFormatNote}
                              </p>
                              <div className="flex flex-wrap items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => handleCopy(`pk:${chain.chainId}`, displayKey)}
                                  className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                                >
                                  {copiedKey === `pk:${chain.chainId}` ? (
                                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                                  ) : (
                                    <Copy className="w-3.5 h-3.5" />
                                  )}
                                  {copiedKey === `pk:${chain.chainId}` ? 'Copied' : 'Copy Key'}
                                </button>
                                {chain.vmType === 'TRON' && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setShowPrefixedFor((prev) => ({
                                        ...prev,
                                        [chain.chainId]: !prev[chain.chainId],
                                      }))
                                    }
                                    className="min-h-[40px] px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                                  >
                                    {showPrefixedFor[chain.chainId] ? 'Show TronLink Format' : 'Show 0x Format'}
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => closeExportPanel(chain.chainId)}
                                  className="min-h-[40px] px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                                >
                                  Hide &amp; Clear
                                </button>
                              </div>
                            </div>
                          )}

                          {exportError && (
                            <p className="text-[11px] text-rose-700">{exportError}</p>
                          )}
                          {exportNotice && (
                            <p className="text-[11px] text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-2.5 py-1.5">
                              {exportNotice}
                            </p>
                          )}

                          <div className="rounded-lg bg-slate-50 border border-slate-200 px-3 py-2 text-[11px] text-slate-600 space-y-1">
                            <div className="font-semibold text-slate-800">
                              How to use this wallet elsewhere ({chain.vmType === 'TRON' ? 'TronLink' : 'MetaMask / Rabby'})
                            </div>
                            {chain.vmType === 'TRON' ? (
                              <ol className="list-decimal list-inside space-y-0.5">
                                <li>Open <strong>TronLink</strong> → <strong>Add Wallet</strong> → <strong>Import Wallet</strong> → <strong>Private Key</strong>.</li>
                                <li>Paste the 64-character key (without <code className="font-mono">0x</code>) and set a wallet password.</li>
                                <li>Verify the imported address matches <code className="font-mono">{shortHex(feeWallet.address || '', 8, 6)}</code>.</li>
                              </ol>
                            ) : (
                              <ol className="list-decimal list-inside space-y-0.5">
                                <li>Open <strong>MetaMask</strong> or <strong>Rabby</strong> → <strong>Add account</strong> → <strong>Import account</strong>.</li>
                                <li>Select <strong>JSON File</strong> (encrypted keystore) or <strong>Private Key</strong> (<code className="font-mono">0x...</code>).</li>
                                <li>Switch to <strong>{chain.name}</strong> (ID {chain.chainId}) to sign transactions directly.</li>
                              </ol>
                            )}
                            {chain.vmType === 'EVM' && (
                              <p className="text-slate-500 pt-0.5">
                                Tip: One EVM private key controls the same <code className="font-mono">0x...</code> address across all EVM chains (Polygon, Base, Arbitrum, Ethereum, Optimism, BNB, Avalanche).
                              </p>
                            )}
                          </div>
                        </div>
                      );
                    })()}
                  </div>
                )}

                {importOpenId === chain.chainId && !feeWallet?.address && (
                  <form
                    onSubmit={(e) => handleImportFeeWallet(e, chain)}
                    className="pt-3 border-t border-slate-200 flex flex-col sm:flex-row gap-2"
                  >
                    <input
                      type="password"
                      required
                      autoComplete="off"
                      value={importKeyDraft}
                      onChange={(e) => setImportKeyDraft(e.target.value)}
                      placeholder="Paste 64-character hex private key (0x...)"
                      className={`${monoInputClass} flex-1`}
                    />
                    <button
                      type="submit"
                      disabled={walletBusyId === chain.chainId}
                      className="min-h-[44px] px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer shrink-0 disabled:opacity-60"
                    >
                      {walletBusyId === chain.chainId ? 'Importing...' : 'Save Encrypted'}
                    </button>
                  </form>
                )}

                {/* Per-Chain API Key Row */}
                <div className="pt-2.5 border-t border-slate-200 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="text-slate-600 inline-flex items-center gap-1.5">
                      <KeyRound className="w-3.5 h-3.5 text-slate-500" />
                      {apiKeyLabel}:{' '}
                      <strong
                        className={
                          feeWallet?.hasRpcApiKey ? 'text-emerald-700 font-medium' : 'text-slate-500 font-medium'
                        }
                      >
                        {feeWallet?.rpcApiKeySource === 'admin'
                          ? 'Saved in vault'
                          : feeWallet?.rpcApiKeySource === 'env'
                            ? 'From server .env'
                            : 'Public tier'}
                      </strong>
                    </span>
                    <div className="flex items-center gap-2">
                      {feeWallet?.rpcApiKeySource === 'admin' && (
                        <button
                          type="button"
                          disabled={apiKeyBusyId === chain.chainId}
                          onClick={() => handleClearApiKey(chain)}
                          className="min-h-[36px] px-2.5 py-1 text-[11px] font-medium text-rose-700 hover:underline cursor-pointer disabled:opacity-50"
                        >
                          Clear
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setApiKeyOpenId((prev) => (prev === chain.chainId ? null : chain.chainId));
                          setApiKeyDraft('');
                        }}
                        className="min-h-[36px] px-2.5 py-1 text-[11px] font-medium text-blue-700 hover:underline cursor-pointer"
                      >
                        {apiKeyOpenId === chain.chainId
                          ? 'Cancel'
                          : feeWallet?.rpcApiKeySource === 'admin'
                            ? 'Replace Key'
                            : 'Set API Key'}
                      </button>
                    </div>
                  </div>

                  {apiKeyOpenId === chain.chainId && (
                    <form
                      onSubmit={(e) => handleSaveApiKey(e, chain)}
                      className="flex flex-col sm:flex-row gap-2"
                    >
                      <input
                        type="password"
                        required
                        autoComplete="off"
                        value={apiKeyDraft}
                        onChange={(e) => setApiKeyDraft(e.target.value)}
                        placeholder={
                          chain.vmType === 'TRON'
                            ? 'Paste free key from trongrid.io'
                            : 'Optional node provider API key'
                        }
                        className={`${monoInputClass} flex-1`}
                      />
                      <button
                        type="submit"
                        disabled={apiKeyBusyId === chain.chainId}
                        className="min-h-[44px] px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer shrink-0 disabled:opacity-60"
                      >
                        {apiKeyBusyId === chain.chainId ? 'Saving...' : 'Save Key'}
                      </button>
                    </form>
                  )}
                </div>
                {/* One-Click Platform Contract Deploy (EVM & TRON) */}
                <div className="pt-2.5 border-t border-slate-200 space-y-2.5">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="text-xs text-slate-600 min-w-0">
                      <span className="font-semibold text-slate-900">Core Contracts:</span>{' '}
                      {snapshot.compiledContractsReady === false
                        ? 'Compiled bundle unavailable on server.'
                        : !feeWallet?.hasPrivateKey
                          ? 'Create & fund a Fee Wallet above to deploy in one click.'
                          : chain.vmType === 'TRON'
                            ? 'Deploy TronTokenFactory directly from this TRON Fee Wallet.'
                            : 'Deploy Factory, Escrow & Relayer Vault and auto-bind tenant signers.'}
                    </div>
                    <button
                      type="button"
                      disabled={
                        deployingChainId === chain.chainId ||
                        !feeWallet?.hasPrivateKey ||
                        snapshot.compiledContractsReady === false
                      }
                      onClick={() => handleDeployPlatformContracts(chain)}
                      className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Rocket className="w-3.5 h-3.5" />
                      {deployingChainId === chain.chainId
                        ? 'Deploying...'
                        : chain.vmType === 'TRON'
                          ? 'Deploy TRON Factory'
                          : 'Deploy Platform Contracts'}
                    </button>
                  </div>

                  {deployResults[chain.chainId] && (() => {
                    const dr = deployResults[chain.chainId];
                    const txItems: Array<[string, string]> = (
                      [
                        ['Factory Tx', dr.txHashes.factory],
                        ['Escrow Tx', dr.txHashes.escrow],
                        ['Relayer Tx', dr.txHashes.relayer],
                      ] as Array<[string, string]>
                    ).filter(([, h]) => Boolean(h));
                    return (
                      <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-[11px] text-emerald-900 space-y-1.5">
                        <div className="flex flex-wrap items-center justify-between gap-2 font-medium">
                          <span>
                            {dr.vmType === 'TRON'
                              ? 'TronTokenFactory deployed & auto-bound'
                              : `All 3 contracts deployed & bound${dr.escrowBoundTenants ? ` (${dr.escrowBoundTenants} tenant signer${dr.escrowBoundTenants === 1 ? '' : 's'})` : ''}`}
                          </span>
                          <span className="font-mono tabular-nums">
                            {dr.vmType === 'TRON' ? 'Fee' : 'Gas'}: {dr.gasCostNative} {dr.nativeSymbol}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-3">
                          {txItems.map(([label, txHash]) => {
                            const txUrl = getTxExplorerUrl(chain, txHash);
                            return txUrl ? (
                              <a
                                key={label}
                                href={txUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 font-mono text-emerald-800 hover:underline"
                              >
                                {label}: {shortHex(txHash, 6, 4)}
                                <ExternalLink className="w-3 h-3" />
                              </a>
                            ) : (
                              <span key={label} className="font-mono">
                                {label}: {shortHex(txHash, 6, 4)}
                              </span>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })()}
                </div>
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
