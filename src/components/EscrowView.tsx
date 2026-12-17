import React, { useState } from 'react';
import { Lock, CheckCircle2, ShieldCheck } from 'lucide-react';
import { api } from '../api';
import type { EscrowRecord, PlatformSnapshot } from '../types';
import { shortHex } from './ChainIcon';

interface EscrowViewProps {
  snapshot: PlatformSnapshot;
  onSnapshot: (s: PlatformSnapshot) => void;
}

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
  const [payoutAmount, setPayoutAmount] = useState('100');

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [verificationNotice, setVerificationNotice] = useState<string | null>(null);

  const selectedToken = snapshot.tokens.find((t) => t.id === tokenId) || snapshot.tokens[0];
  const selectedEscrow: EscrowRecord | undefined =
    snapshot.escrows.find((e) => e.id === selectedEscrowId) || snapshot.escrows[0];

  const handleTokenChange = (newTokenId: string) => {
    setTokenId(newTokenId);
    const tok = snapshot.tokens.find((t) => t.id === newTokenId);
    if (tok) {
      const matchingWallet = snapshot.wallets.find((w) => w.vmType === tok.vmType);
      if (matchingWallet) setDepositorAddress(matchingWallet.smartAccountAddress);
    }
  };

  const handleLock = async (e: React.FormEvent) => {
    e.preventDefault();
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
        const matchingRecipient = res.snapshot.wallets.find((w) => w.vmType === newest.vmType);
        if (matchingRecipient) setWinnerAddress(matchingRecipient.smartAccountAddress);
      }
      setReferenceId(`wager_${Math.floor(1000 + Math.random() * 9000)}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to lock funds in escrow.');
    } finally {
      setBusy(false);
    }
  };

  const handleSettle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedEscrow) return;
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
      setVerificationNotice(
        `${selectedEscrow.vmType === 'TRON' ? 'TIP-712' : 'EIP-712'} Signature Verified · Recovered Signer ${res.recoveredSigner}`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Settlement verification failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleRefund = async () => {
    if (!selectedEscrow) return;
    setBusy(true);
    setError(null);
    setVerificationNotice(null);
    try {
      const res = await api.refundEscrow({
        escrowId: selectedEscrow.id,
        reason: 'Operator refund to depositor',
      });
      onSnapshot(res.snapshot);
      setVerificationNotice(`Refunded ${selectedEscrow.amount} ${selectedEscrow.tokenSymbol} to depositor`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Escrow refund failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="pb-5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Modular Escrow &amp; EIP-712 / TIP-712 Settlement Router
          </h1>
          <p className="mt-1 text-sm text-slate-600 max-w-2xl">
            Lock ERC-20 (Polygon/Base) or TRC-20 (TRON) tokens into non-custodial escrow and release
            payouts upon verified EIP-712/TIP-712 backend signatures, relayed gaslessly via your Sponsor Tank.
          </p>
        </div>
        <div className="text-xs font-mono text-slate-600 bg-white border border-slate-200 rounded-lg px-3 py-2 shrink-0">
          Authorized Signer: {shortHex(snapshot.escrowSignerAddress, 8, 6)}
        </div>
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
        <form onSubmit={handleLock} className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <h2 className="text-base font-semibold text-slate-900">1. Lock Tokens in Escrow</h2>
            <Lock className="w-4 h-4 text-slate-400" />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">Tenant App</label>
              <select
                value={tenantId}
                onChange={(e) => setTenantId(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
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
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                {snapshot.tokens.length === 0 && <option value="">No tokens deployed yet</option>}
                {snapshot.tokens.map((tok) => (
                  <option key={tok.id} value={tok.id}>
                    {tok.symbol} ({tok.tokenStandard} · {tok.chainName})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Depositor Wallet ({selectedToken?.vmType === 'TRON' ? 'T... TRON' : '0x... EVM'})
            </label>
            <input
              required
              value={depositorAddress}
              onChange={(e) => setDepositorAddress(e.target.value)}
              className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">Lock Amount</label>
              <input
                required
                type="number"
                min="1"
                step="0.01"
                value={lockAmount}
                onChange={(e) => setLockAmount(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">Session / Match ID</label>
              <input
                required
                value={referenceId}
                onChange={(e) => setReferenceId(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={busy || !tenantId || !tokenId}
            className="w-full py-2.5 text-sm font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
          >
            Lock Escrow Position
          </button>
        </form>

        <form onSubmit={handleSettle} className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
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
                  const matchingRecipient = snapshot.wallets.find((w) => w.vmType === found.vmType);
                  if (matchingRecipient) setWinnerAddress(matchingRecipient.smartAccountAddress);
                }
              }}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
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
              Winner Wallet ({selectedEscrow?.vmType === 'TRON' ? 'T... TRON' : '0x... EVM'})
            </label>
            <input
              required
              value={winnerAddress}
              onChange={(e) => setWinnerAddress(e.target.value)}
              className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Release Amount ({selectedEscrow?.tokenSymbol || 'Token'})
            </label>
            <input
              required
              type="number"
              min="0.01"
              step="0.01"
              value={payoutAmount}
              onChange={(e) => setPayoutAmount(e.target.value)}
              className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              type="submit"
              disabled={busy || !selectedEscrow || selectedEscrow.status !== 'LOCKED'}
              className="w-full py-2.5 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
            >
              Sign &amp; Release Payout
            </button>
            <button
              type="button"
              onClick={handleRefund}
              disabled={busy || !selectedEscrow || selectedEscrow.status !== 'LOCKED'}
              className="w-full py-2.5 text-sm font-medium text-slate-700 bg-slate-100 border border-slate-300 rounded-lg hover:bg-slate-200 disabled:opacity-50 cursor-pointer"
            >
              Refund Depositor
            </button>
          </div>
        </form>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200">
          <h2 className="text-base font-semibold text-slate-900">Escrow Positions &amp; Cryptographic Receipts</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 text-xs font-medium text-slate-500 bg-slate-50/70">
                <th className="py-2.5 px-6">Escrow ID</th>
                <th className="py-2.5 px-4">VM</th>
                <th className="py-2.5 px-4">Depositor</th>
                <th className="py-2.5 px-4">Recipient</th>
                <th className="py-2.5 px-4 text-right">Locked</th>
                <th className="py-2.5 px-4">Signature</th>
                <th className="py-2.5 px-6 text-right">Status</th>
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
                snapshot.escrows.map((esc) => (
                  <tr key={esc.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-6 font-mono font-medium text-slate-900">{esc.id}</td>
                    <td className="py-3 px-4 font-mono text-slate-600">{esc.vmType}</td>
                    <td className="py-3 px-4 font-mono text-slate-600">{shortHex(esc.depositorAddress)}</td>
                    <td className="py-3 px-4 font-mono text-slate-600">
                      {esc.recipientAddress ? shortHex(esc.recipientAddress) : 'Pending settlement'}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-medium text-slate-900">
                      {esc.amount} {esc.tokenSymbol}
                    </td>
                    <td className="py-3 px-4 font-mono text-slate-500">
                      {esc.signature ? shortHex(esc.signature, 12, 8) : `Nonce #${esc.nonce}`}
                    </td>
                    <td className="py-3 px-6 text-right font-medium">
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
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
