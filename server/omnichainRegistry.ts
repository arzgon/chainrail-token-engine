import { ethers } from 'ethers';
import type { ChainAdapter, OmnichainProtocolProfile, VMType } from '../src/types.ts';

/**
 * LayerZero V2 EndpointV2 universal address deployed across standard EVM networks.
 * Users can override per chain for custom/new rollups or private L2s.
 */
export const DEFAULT_LZ_V2_ENDPOINT = '0x1a44076050125825900e736c501f859c50fE728c';

/**
 * Pre-filled canonical LayerZero V2 EIDs & Chainlink CCIP selectors/routers for well-known networks.
 * Any chain NOT listed here (including future Custom Plugin chains & TVM chains) automatically
 * falls back to an editable universal domain profile so expansion is never restricted to this list.
 */
const KNOWN_OMNICHAIN_PROFILES: Record<number, Omit<OmnichainProtocolProfile, 'chainId' | 'vmType' | 'isCustomProfile'>> = {
  1: {
    lzEid: 30101,
    lzEndpoint: DEFAULT_LZ_V2_ENDPOINT,
    ccipSelector: '5009297550715157269',
    ccipRouter: '0x80226fc0Ee2b096224EeAc085Bb9a8cba1146f7D',
    recommendedBridgeRole: 'Both (LZ V2 / CCIP)',
    notes: 'Ethereum Mainnet L1 settlement endpoint.',
  },
  10: {
    lzEid: 30111,
    lzEndpoint: DEFAULT_LZ_V2_ENDPOINT,
    ccipSelector: '3734403246176062136',
    ccipRouter: '0x3206695CaE29952f4b0c22a169725a865bc8Ce0f',
    recommendedBridgeRole: 'Both (LZ V2 / CCIP)',
    notes: 'OP Mainnet LayerZero V2 + Chainlink CCIP.',
  },
  56: {
    lzEid: 30102,
    lzEndpoint: DEFAULT_LZ_V2_ENDPOINT,
    ccipSelector: '11344663589394136015',
    ccipRouter: '0x34B03Cb9086d7D758AC55af71584F81A598759FE',
    recommendedBridgeRole: 'Both (LZ V2 / CCIP)',
    notes: 'BNB Smart Chain LayerZero V2 + Chainlink CCIP.',
  },
  137: {
    lzEid: 30109,
    lzEndpoint: DEFAULT_LZ_V2_ENDPOINT,
    ccipSelector: '4051577828743386545',
    ccipRouter: '0x849c5ED5a80F5B408Dd4969b78c2C8fdf0565Bfe',
    recommendedBridgeRole: 'Both (LZ V2 / CCIP)',
    notes: 'Polygon PoS Mainnet LayerZero V2 + Chainlink CCIP.',
  },
  8453: {
    lzEid: 30184,
    lzEndpoint: DEFAULT_LZ_V2_ENDPOINT,
    ccipSelector: '15971525489660198786',
    ccipRouter: '0x881e3A65B4d4a04dD529061dd0071cf975F58bCD',
    recommendedBridgeRole: 'Both (LZ V2 / CCIP)',
    notes: 'Base Mainnet LayerZero V2 + Chainlink CCIP.',
  },
  42161: {
    lzEid: 30110,
    lzEndpoint: DEFAULT_LZ_V2_ENDPOINT,
    ccipSelector: '4949039107694359620',
    ccipRouter: '0x141fa059441E0ca23ce184B6A78bafD2A517DdE8',
    recommendedBridgeRole: 'Both (LZ V2 / CCIP)',
    notes: 'Arbitrum One LayerZero V2 + Chainlink CCIP.',
  },
  43114: {
    lzEid: 30106,
    lzEndpoint: DEFAULT_LZ_V2_ENDPOINT,
    ccipSelector: '6433500567565415381',
    ccipRouter: '0xF4c7E640EdA248ef95972845a62bdC74237805dB',
    recommendedBridgeRole: 'Both (LZ V2 / CCIP)',
    notes: 'Avalanche C-Chain LayerZero V2 + Chainlink CCIP.',
  },
  80002: {
    lzEid: 40267,
    lzEndpoint: DEFAULT_LZ_V2_ENDPOINT,
    ccipSelector: '16281711391670634445',
    ccipRouter: '',
    recommendedBridgeRole: 'LayerZero V2 (Testnet)',
    notes: 'Verify latest CCIP Router from docs.chain.link/ccip/directory before mainnet wiring.',
  },
  84532: {
    lzEid: 40245,
    lzEndpoint: DEFAULT_LZ_V2_ENDPOINT,
    ccipSelector: '10344971235874465080',
    ccipRouter: '',
    recommendedBridgeRole: 'LayerZero V2 (Testnet)',
    notes: 'Verify latest CCIP Router from docs.chain.link/ccip/directory before testnet wiring.',
  },
  421614: {
    lzEid: 40231,
    lzEndpoint: DEFAULT_LZ_V2_ENDPOINT,
    ccipSelector: '3478487238524512106',
    ccipRouter: '',
    recommendedBridgeRole: 'LayerZero V2 (Testnet)',
    notes: 'Verify latest CCIP Router from docs.chain.link/ccip/directory before testnet wiring.',
  },
  11155111: {
    lzEid: 40161,
    lzEndpoint: DEFAULT_LZ_V2_ENDPOINT,
    ccipSelector: '16015286601757825753',
    ccipRouter: '',
    recommendedBridgeRole: 'LayerZero V2 (Testnet)',
    notes: 'Verify latest CCIP Router from docs.chain.link/ccip/directory before testnet wiring.',
  },
};

/**
 * Resolve omnichain protocol configuration for ANY chain adapter — known EVM, TRON TVM, or future custom plugin.
 */
export function resolveOmnichainProfile(chain: ChainAdapter): OmnichainProtocolProfile {
  const known = KNOWN_OMNICHAIN_PROFILES[chain.chainId];
  if (known) {
    return {
      chainId: chain.chainId,
      vmType: chain.vmType,
      isCustomProfile: false,
      ...known,
    };
  }
  if (chain.vmType === 'TRON') {
    return {
      chainId: chain.chainId,
      vmType: 'TRON',
      isCustomProfile: true,
      lzEid: chain.chainId,
      lzEndpoint: '',
      ccipSelector: String(chain.chainId),
      ccipRouter: '',
      recommendedBridgeRole: 'Hybrid Bridge Adapter (TVM)',
      notes: 'Uses TronSatelliteOFT + authorized bridge relayer peer mapping for cross-VM Lock/Mint & Burn/Mint.',
    };
  }
  return {
    chainId: chain.chainId,
    vmType: chain.vmType,
    isCustomProfile: true,
    lzEid: chain.chainId,
    lzEndpoint: '',
    ccipSelector: String(chain.chainId),
    ccipRouter: '',
    recommendedBridgeRole: 'Custom Domain Adapter',
    notes: 'Custom chain plugin: enter the network LayerZero V2 EID / Endpoint or CCIP Selector / Router when wiring live.',
  };
}

/**
 * Universal 32-byte peer encoding compatible with LayerZero V2, Chainlink CCIP, EVM 0x addresses, and TRON T... addresses.
 */
export function encodePeerBytes32(address: string, vmType: VMType, tronToEvmHex: (a: string) => string | null): string {
  if (vmType === 'TRON') {
    const hex = tronToEvmHex(address);
    if (!hex) return ethers.zeroPadValue('0x00', 32);
    return ethers.zeroPadValue(ethers.getAddress(hex), 32);
  }
  if (/^0x[0-9a-fA-F]{40}$/.test(address)) {
    return ethers.zeroPadValue(ethers.getAddress(address), 32);
  }
  return ethers.zeroPadValue('0x00', 32);
}

/**
 * Returns a consistent uint64 domain ID for any chain (prefers LayerZero EID, or falls back safely to chainId within uint64).
 */
export function resolveChainDomainId(chain: ChainAdapter, overrideDomainId?: number): number {
  if (overrideDomainId && Number.isInteger(overrideDomainId) && overrideDomainId > 0) {
    return overrideDomainId;
  }
  const known = KNOWN_OMNICHAIN_PROFILES[chain.chainId];
  return known?.lzEid || chain.chainId;
}
