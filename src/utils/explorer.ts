import type { ChainAdapter, VMType } from '../types';

export function getTxExplorerUrl(chain: ChainAdapter | undefined, txHash?: string | null): string | null {
  if (!chain || !chain.explorerUrl || !txHash) return null;
  const base = chain.explorerUrl.replace(/\/+$/, '');
  const cleanHash = txHash.trim();
  if (!cleanHash) return null;
  if (chain.vmType === 'TRON') {
    const tronHash = cleanHash.startsWith('0x') ? cleanHash.slice(2) : cleanHash;
    return `${base}/#/transaction/${tronHash}`;
  }
  return `${base}/tx/${cleanHash}`;
}

export function getAddressExplorerUrl(chain: ChainAdapter | undefined, address?: string | null): string | null {
  if (!chain || !chain.explorerUrl || !address) return null;
  const base = chain.explorerUrl.replace(/\/+$/, '');
  const clean = address.trim();
  if (!clean) return null;
  if (chain.vmType === 'TRON') {
    return `${base}/#/address/${clean}`;
  }
  return `${base}/address/${clean}`;
}

export function isAddressValidForVm(address: string, vmType: VMType): boolean {
  const trimmed = address.trim();
  if (!trimmed) return false;
  if (vmType === 'TRON') {
    return /^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(trimmed);
  }
  return /^0x[0-9a-fA-F]{40}$/.test(trimmed);
}
