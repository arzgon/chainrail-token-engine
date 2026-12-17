# ChainRail — Multi-Chain Token, Non-Custodial Wallet & Gasless Swap Engine

ChainRail is a standalone, white-label Web3 token and wallet infrastructure platform anchored on **Polygon PoS / Polygon Amoy** with a **pluggable EVM adapter architecture** (`IChainAdapter`) allowing **Base**, **Arbitrum**, **Optimism**, and custom rollups/AppChains to be plugged in dynamically.

## Core Capabilities

1. **Solidity Smart Contracts (`/contracts`)**
   - `MultiTokenFactory.sol`: Deterministic `CREATE2` ERC-20 factory deploying standard Uniswap V3 & ERC-4337 compatible tokens across chains.
   - `ChainRailERC20.sol`: OpenZeppelin v5 ERC-20 with `ERC20Permit` (EIP-2612), `ERC20Burnable`, `Pausable`, and `AccessControl` (fixed cap or controlled mint).
   - `EscrowSettlementRouter.sol`: Non-custodial token escrow vault verifying backend **EIP-712** typed-data signatures (`ECDSA.recover`) with nonce replay protection and expiry refunds.
   - `IChainAdapter.sol`: Cross-chain registry interface for plugging new EVM chains.

2. **White-Label Admin Control Plane**
   - **Pluggable Chain Registry**: Manage Polygon PoS, Polygon Amoy, Base, Base Sepolia, Arbitrum, or plug new EVM chains dynamically.
   - **Token Factory & LP Helper**: Deploy tokens (via Sandbox Engine or connected browser EVM signer), mint/burn/pause supply, and initialize/calculate Uniswap V3 USDC liquidity pools.
   - **Tenant Isolation & Branding**: Configure per-tenant primary colors, monograms, allowed CORS origins, webhook URLs, and **token-locked** wallet UI assignments.
   - **Paymaster Policy Controls**: Configure daily USD gas budgets, max UserOp gas limits, and operation-level sponsorship toggles.

3. **Embeddable Non-Custodial Wallet & Gasless Swap Widget**
   - Client-side ECDSA owner key generation + counterfactual ERC-4337 Smart Account derivation.
   - Token-locked UI displaying only the tenant's custom token and USDC funding balance.
   - In-wallet gasless USDC-to-Token swap via Uniswap V3 constant-product routing with `$0.00` native gas paid by the end user.

4. **REST API (`/api/v1/*`)**
   - `GET /api/v1/health`, `GET /api/v1/state`
   - `GET / POST /api/v1/chains`, `PATCH /api/v1/chains/:chainId/status`
   - `GET / POST /api/v1/tenants`, `PATCH /api/v1/tenants/:tenantId`
   - `POST /api/v1/tenants/:tenantId/api-keys`, `DELETE /api/v1/api-keys/:keyId`
   - `GET /api/v1/tokens`, `POST /api/v1/tokens/deploy`, `POST /api/v1/tokens/:tokenId/action`
   - `POST /api/v1/wallet/auth`, `GET /api/v1/wallet/balance`, `POST /api/v1/wallet/gasless-swap`, `POST /api/v1/wallet/gasless-transfer`
   - `GET /api/v1/escrows`, `POST /api/v1/escrows/lock`, `POST /api/v1/escrows/settle`

## Quick Start

```bash
npm install
cp .env.example .env
npm run dev
```

The server listens on `http://localhost:3000`.
