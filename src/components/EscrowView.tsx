import React, { useEffect, useRef, useState } from 'react';
import { Lock, CheckCircle2, ShieldCheck, ExternalLink } from 'lucide-react';
import { api } from '../api';
import type { EscrowRecord, PlatformSnapshot } from '../types';
import { shortHex } from './ChainIcon';
import { getTxExplorerUrl, isAddressValidForVm } from '../utils/explorer';

interface EscrowViewProps {
  snapshot: PlatformSnapshot;
  onSnapshot: (s: PlatformSnapshot) => void;
}

const inputClass =
  'w-full min-h-[44px] px-3 py-2 text-base sm:text-sm border border-slate-300 rounded-lg bg-white text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600 transition-colors';

const monoInputClass =
  'w-full min-h-[44px] px-3 py-2 text-base sm:text-sm font-mono tabular-nums border border-slate-300 rounded-lg bg-white text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600 transition-colors';

export const EscrowView: React.FC<EscrowViewProps> = ({ snapshot, onSnapshot }) => {
  const [tenantId, setTenantId] = useState(snapshot.tenants[0]?.id || '');
  const [tokenId, setTokenId] = useState(snapshot.tokens[0]?.id || '');
  const [depositorAddress, setDepositorAddress] = useState(
    snapshot.wallets[0]?.smartAccountAddress || ''
  );
  const [lockAmount, setLockAmount] = useState('100');
  const [referenceId, setReferenceId] = useState(`wager_${Math.floor(1000 + Math.random() * 9000)}`);

  const [selectedEscrowId, setSelectedEscrowId] = useState(snapshot.escrows[0]?.id || '');
  const [winnerAddress, setWinnerAddress] = useState(
    snapshot.wallets[1]?.smartAccountAddress || snapshot.wallets[0]?.smartAccountAddress || ''
  );
  const [payoutAmount, setPayoutAmount] = useState(
    snapshot.escrows[0] ? String(snapshot.escrows[0].amount) : '100'
  );

  const [busy, setBusy] = useState(false);
  const submitLockRef = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [verificationNotice, setVerificationNotice] = useState<string | null>(null);

  // Auto-select first tenant when tenants load
  useEffect(() => {
    if (!tenantId && snapshot.tenants.length > 0) {
      setTenantId(snapshot.tenants[0].id);
    }
  }, [snapshot.tenants, tenantId]);

  // Auto-select token when tenant changes or tokens populate
  useEffect(() => {
    if (snapshot.tokens.length === 0) return;
    const currentTenant = snapshot.tenants.find((t) => t.id === tenantId);
    const currentValid = snapshot.tokens.find((t) => t.id === tokenId);
    if (!currentValid || (tenantId && currentValid.tenantId !== tenantId)) {
      const preferred =
        snapshot.tokens.find((t) => t.id === currentTenant?.assignedTokenId) ||
        snapshot.tokens.find((t) => t.tenantId === tenantId) ||
        snapshot.tokens[0];
      if (preferred) {
        setTokenId(preferred.id);
        const matchWallet =
          snapshot.wallets.find((w) => w.tenantId === preferred.tenantId && w.vmType === preferred.vmType) ||
          snapshot.wallets.find((w) => w.vmType === preferred.vmType);
        if (matchWallet) setDepositorAddress(matchWallet.smartAccountAddress);
      }
    }
  }, [tenantId, snapshot.tokens, snapshot.tenants, snapshot.wallets, tokenId]);

  // Auto-select escrow and populate payout details when escrows populate
  useEffect(() => {
    if (snapshot.escrows.length === 0) return;
    if (!selectedEscrowId || !snapshot.escrows.some((e) => e.id === selectedEscrowId)) {
      const firstOpen = snapshot.escrows.find((e) => e.status === 'LOCKED') || snapshot.escrows[0];
      setSelectedEscrowId(firstOpen.id);
      setPayoutAmount(String(firstOpen.amount));
      const recipient =
        snapshot.wallets.find(
          (w) =>
            w.vmType === firstOpen.vmType &&
            w.smartAccountAddress.toLowerCase() !== firstOpen.depositorAddress.toLowerCase()
        ) || snapshot.wallets.find((w) => w.vmType === firstOpen.vmType);
      if (recipient) setWinnerAddress(recipient.smartAccountAddress);
    }
  }, [snapshot.escrows, snapshot.wallets, selectedEscrowId]);

  const selectedToken = snapshot.tokens.find((t) => t.id === tokenId) || snapshot.tokens[0];
  const selectedEscrow: EscrowRecord | undefined =
    snapshot.escrows.find((e) => e.id === selectedEscrowId) || snapshot.escrows[0];

  const handleTenantChange = (nextTenantId: string) => {
    setTenantId(nextTenantId);
    const t = snapshot.tenants.find((item) => item.id === nextTenantId);
    const matchingTok =
      snapshot.tokens.find((tok) => tok.id === t?.assignedTokenId) ||
      snapshot.tokens.find((tok) => tok.tenantId === nextTenantId) ||
      snapshot.tokens[0];
    if (matchingTok) {
      setTokenId(matchingTok.id);
      const matchingWallet =
        snapshot.wallets.find((w) => w.tenantId === nextTenantId && w.vmType === matchingTok.vmType) ||
        snapshot.wallets.find((w) => w.vmType === matchingTok.vmType);
      if (matchingWallet) setDepositorAddress(matchingWallet.smartAccountAddress);
    }
  };

  const handleTokenChange = (newTokenId: string) => {
    setTokenId(newTokenId);
    const tok = snapshot.tokens.find((t) => t.id === newTokenId);
    if (tok) {
      if (tok.tenantId !== tenantId) setTenantId(tok.tenantId);
      const matchingWallet =
        snapshot.wallets.find((w) => w.tenantId === tok.tenantId && w.vmType === tok.vmType) ||
        snapshot.wallets.find((w) => w.vmType === tok.vmType);
      if (matchingWallet) setDepositorAddress(matchingWallet.smartAccountAddress);
    }
  };

  const handleLock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitLockRef.current) return;
    submitLockRef.current = true;
    setBusy(true);
    setError(null);
    setVerificationNotice(null);
    try {
      const res = await api.lockEscrow({
        tenantId,
        tokenId,
        depositorAddress,
        amount: Number(lockAmount),
        referenceId,
      });
      onSnapshot(res.snapshot);
      const newest = res.snapshot.escrows[0];
      if (newest) {
        setSelectedEscrowId(newest.id);
        setPayoutAmount(String(newest.amount));
        const matchingRecipient =
          res.snapshot.wallets.find(
            (w) =>
              w.vmType === newest.vmType &&
              w.smartAccountAddress.toLowerCase() !== newest.depositorAddress.toLowerCase()
          ) || res.snapshot.wallets.find((w) => w.vmType === newest.vmType);
        if (matchingRecipient) setWinnerAddress(matchingRecipient.smartAccountAddress);
      }
      setReferenceId(`wager_${Math.floor(1000 + Math.random() * 9000)}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to lock funds in escrow.');
    } finally {
      submitLockRef.current = false;
      setBusy(false);
    }
  };

  const handleSettle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedEscrow || submitLockRef.current) return;
    submitLockRef.current = true;
    setBusy(true);
    setError(null);
    setVerificationNotice(null);
    try {
      const res = await api.settleEscrow({
        escrowId: selectedEscrow.id,
        recipientAddress: winnerAddress,
        payoutAmount: Number(payoutAmount),
      });
      onSnapshot(res.snapshot);
      const modeTag = res.escrow?.executionMode === 'on-chain' ? 'Broadcasted On-Chain' : 'Signed Ledger Settlement';
      setVerificationNotice(
        `${selectedEscrow.vmType === 'TRON' ? 'TIP-712' : 'EIP-712'} Verified (${modeTag}) · Signer ${shortHex(res.recoveredSigner, 8, 6)}`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Settlement verification failed.');
    } finally {
      submitLockRef.current = false;
      setBusy(false);
    }
  };

  const selectedEscrowExpired =
    Boolean(selectedEscrow) &&
    selectedEscrow!.status === 'LOCKED' &&
    Math.floor(Date.now() / 1000) > selectedEscrow!.deadline;

  const depositorVm = selectedToken?.vmType || 'EVM';
  const depositorInvalid =
    depositorAddress.trim().length > 0 && !isAddressValidForVm(depositorAddress, depositorVm);
  const winnerVm = selectedEscrow?.vmType || 'EVM';
  const winnerInvalid =
    winnerAddress.trim().length > 0 && !isAddressValidForVm(winnerAddress, winnerVm);

  const tenantTokens = snapshot.tokens.filter((tok) => !tenantId || tok.tenantId === tenantId);
  const displayTokens = tenantTokens.length > 0 ? tenantTokens : snapshot.tokens;

  return (
    <div className="space-y-6">
      <div className="pb-5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Modular Escrow &amp; EIP-712 / TIP-712 Settlement Router
          </h1>
          <p className="mt-1 text-sm text-slate-600 max-w-2xl">
            Lock ERC-20 (Ethereum, BNB, Polygon, Base, Arbitrum, Optimism, Avalanche) or TRC-20 (TRON) tokens into non-custodial escrow and release
            payouts upon verified EIP-712/TIP-712 backend signatures, relayed automatically via your chain&apos;s encrypted Fee Wallet (or optional <code className="font-mono text-xs">RELAYER_PRIVATE_KEY</code> fallback).
          </p>
        </div>
        <div className="text-xs font-mono text-slate-600 bg-white border border-slate-200 rounded-lg px-3 py-2 shrink-0">
          Authorized Signer: {shortHex(snapshot.escrowSignerAddress, 8, 6)}
        </div>
      </div>

      <div
        className={`p-3.5 rounded-xl border text-xs leading-relaxed ${
          snapshot.enterpriseStatus.escrowSignerConfigured
            ? 'bg-white border-slate-200 text-slate-600'
            : 'bg-amber-50 border-amber-200 text-amber-900'
        }`}
      >
        <span className="font-semibold">
          {snapshot.enterpriseStatus.escrowSignerConfigured
            ? snapshot.enterpriseStatus.escrowSignerSource === 'env'
              ? 'Permanent Signer Active (.env):'
              : 'Permanent Signer Active (Encrypted Admin Vault):'
            : 'Temporary Signer Warning:'}
        </span>{' '}
        {snapshot.enterpriseStatus.escrowSignerConfigured
          ? 'Your approval stamp persists across restarts. EIP-712 (EVM) and TIP-712 (TRON) typed-data signatures include chainId, verifyingContract, incrementing nonce, and 24-hour deadline for replay protection.'
          : 'This approval stamp is temporary and will rotate on container restart. Open Chains & Adapters and click Generate Permanent Stamp (no .env edit required).'}
      </div>

      {error && (
        <div className="p-3.5 rounded-lg border border-rose-200 bg-rose-50 text-sm text-rose-800">
          {error}
        </div>
      )}
      {verificationNotice && (
        <div className="p-3.5 rounded-lg border border-emerald-200 bg-emerald-50 text-sm text-emerald-800 flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 shrink-0" />
          <span className="font-mono text-xs">{verificationNotice}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <form onSubmit={handleLock} className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <h2 className="text-base font-semibold text-slate-900">1. Lock Tokens in Escrow</h2>
            <Lock className="w-4 h-4 text-slate-400" />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">Tenant App</label>
              <select
                value={tenantId}
                onChange={(e) => handleTenantChange(e.target.value)}
                className={inputClass}
              >
                {snapshot.tenants.length === 0 && <option value="">No tenants yet</option>}
                {snapshot.tenants.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">Factory Token</label>
              <select
                value={tokenId}
                onChange={(e) => handleTokenChange(e.target.value)}
                className={inputClass}
              >
                {displayTokens.length === 0 && <option value="">No tokens deployed yet</option>}
                {displayTokens.map((tok) => (
                  <option key={tok.id} value={tok.id}>
                    {tok.symbol} ({tok.tokenStandard} · {tok.chainName})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Depositor Wallet ({depositorVm === 'TRON' ? 'T... TRON' : '0x... EVM'})
            </label>
            <input
              required
              value={depositorAddress}
              onChange={(e) => setDepositorAddress(e.target.value)}
              placeholder={depositorVm === 'TRON' ? 'T...' : '0x...'}
              className={`${monoInputClass} ${
                depositorInvalid ? 'border-rose-400 focus:border-rose-500 focus:ring-rose-500/20' : ''
              }`}
            />
            {depositorInvalid && (
              <p className="mt-1 text-[11px] text-rose-600">
                Enter a valid {depositorVm === 'TRON' ? 'TRON (T...)' : 'EVM (0x...)'} wallet address.
              </p>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">Lock Amount</label>
              <input
                required
                type="number"
                inputMode="decimal"
                min="0.01"
                step="0.01"
                value={lockAmount}
                onChange={(e) => setLockAmount(e.target.value)}
                className={monoInputClass}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">Session / Match ID</label>
              <input
                required
                value={referenceId}
                onChange={(e) => setReferenceId(e.target.value)}
                className={monoInputClass}
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={busy || !tenantId || !tokenId || depositorInvalid}
            className="w-full min-h-[44px] py-2.5 text-sm font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
          >
            Lock Escrow Position
          </button>
        </form>

        <form onSubmit={handleSettle} className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <h2 className="text-base font-semibold text-slate-900">2. Typed-Data Verified Payout</h2>
            <CheckCircle2 className="w-4 h-4 text-slate-400" />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">Target Escrow Position</label>
            <select
              value={selectedEscrow?.id || ''}
              onChange={(e) => {
                setSelectedEscrowId(e.target.value);
                const found = snapshot.escrows.find((esc) => esc.id === e.target.value);
                if (found) {
                  setPayoutAmount(String(found.amount));
                  const matchingRecipient =
                    snapshot.wallets.find(
                      (w) =>
                        w.vmType === found.vmType &&
                        w.smartAccountAddress.toLowerCase() !== found.depositorAddress.toLowerCase()
                    ) || snapshot.wallets.find((w) => w.vmType === found.vmType);
                  if (matchingRecipient) setWinnerAddress(matchingRecipient.smartAccountAddress);
                }
              }}
              className={inputClass}
            >
              {snapshot.escrows.length === 0 && <option value="">No escrow positions locked yet</option>}
              {snapshot.escrows.map((esc) => (
                <option key={esc.id} value={esc.id}>
                  {esc.id} — {esc.amount} {esc.tokenSymbol} ({esc.vmType}) [{esc.status}]
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Winner Wallet ({winnerVm === 'TRON' ? 'T... TRON' : '0x... EVM'})
            </label>
            <input
              required
              value={winnerAddress}
              onChange={(e) => setWinnerAddress(e.target.value)}
              placeholder={winnerVm === 'TRON' ? 'T...' : '0x...'}
              className={`${monoInputClass} ${
                winnerInvalid ? 'border-rose-400 focus:border-rose-500 focus:ring-rose-500/20' : ''
              }`}
            />
            {winnerInvalid && (
              <p className="mt-1 text-[11px] text-rose-600">
                Enter a valid {winnerVm === 'TRON' ? 'TRON (T...)' : 'EVM (0x...)'} winner wallet address.
              </p>
            )}
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Release Amount ({selectedEscrow?.tokenSymbol || 'Token'})
            </label>
            <input
              required
              type="number"
              inputMode="decimal"
              min="0.01"
              step="0.01"
              max={selectedEscrow?.amount}
              value={payoutAmount}
              onChange={(e) => setPayoutAmount(e.target.value)}
              className={monoInputClass}
            />
          </div>

          <button
            type="submit"
            disabled={
              busy ||
              !selectedEscrow ||
              selectedEscrow.status !== 'LOCKED' ||
              selectedEscrowExpired ||
              winnerInvalid
            }
            className="w-full min-h-[44px] py-2.5 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
          >
            {selectedEscrowExpired ? 'Authorization Deadline Expired' : 'Sign & Release Payout'}
          </button>
        </form>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 sm:px-6 py-4 border-b border-slate-200">
          <h2 className="text-base font-semibold text-slate-900">Escrow Positions &amp; Cryptographic Receipts</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 text-xs font-medium text-slate-500 bg-slate-50/70">
                <th className="py-2.5 px-5 sm:px-6">Escrow ID</th>
                <th className="py-2.5 px-4">VM</th>
                <th className="py-2.5 px-4">Depositor</th>
                <th className="py-2.5 px-4">Recipient</th>
                <th className="py-2.5 px-4 text-right">Locked</th>
                <th className="py-2.5 px-4">Signature / Tx</th>
                <th className="py-2.5 px-5 sm:px-6 text-right">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {snapshot.escrows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 px-6 text-center text-sm text-slate-500">
                    No escrow positions recorded yet. Deploy a token and lock an escrow position above.
                  </td>
                </tr>
              ) : (
                snapshot.escrows.map((esc) => {
                  const chain = snapshot.chains.find((c) => c.chainId === esc.chainId);
                  const txUrl = getTxExplorerUrl(chain, esc.txHash);
                  return (
                    <tr key={esc.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-5 sm:px-6 font-mono font-medium text-slate-900 whitespace-nowrap">{esc.id}</td>
                      <td className="py-3 px-4 font-mono text-slate-600">{esc.vmType}</td>
                      <td className="py-3 px-4 font-mono text-slate-600 whitespace-nowrap">{shortHex(esc.depositorAddress)}</td>
                      <td className="py-3 px-4 font-mono text-slate-600 whitespace-nowrap">
                        {esc.recipientAddress ? shortHex(esc.recipientAddress) : 'Pending settlement'}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-medium text-slate-900 whitespace-nowrap">
                        {esc.amount} {esc.tokenSymbol}
                      </td>
                      <td className="py-3 px-4 font-mono text-slate-500 whitespace-nowrap">
                        <div className="inline-flex items-center gap-2">
                          <span>{esc.signature ? shortHex(esc.signature, 10, 6) : `Nonce #${esc.nonce}`}</span>
                          {txUrl && esc.executionMode === 'on-chain' && (
                            <a
                              href={txUrl}
                              target="_blank"
                              rel="noreferrer"
                              aria-label="View settlement on explorer"
                              className="text-blue-600 hover:text-blue-700"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                            </a>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-5 sm:px-6 text-right font-medium whitespace-nowrap">
                        <span
                          className={
                            esc.status === 'SETTLED'
                              ? 'text-emerald-700'
                              : esc.status === 'LOCKED'
                                ? 'text-amber-700'
                                : 'text-slate-600'
                          }
                        >
                          {esc.status}
                          {esc.executionMode === 'on-chain' ? ' · ON-CHAIN' : ''}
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
    </div>
  );
};
