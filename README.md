# ChainRail — Multi-Chain Token, Custom Relayer & Non-Custodial Wallet Engine

ChainRail is a standalone, white-label Web3 token and wallet infrastructure platform anchored on **Polygon PoS** and **TRON**, with a **pluggable multi-chain adapter architecture** supporting both **EVM** (Polygon, Base, Arbitrum, Optimism) and **TRON TVM** (TRON Mainnet, Nile, Shasta).

## Core Capabilities

1. **Custom Fee Sponsor & Meta-Tx Relayer (No External Paymaster Dependency)**
   - **EVM (`SponsorRelayerVault.sol`)**: In-house EIP-2771 / EIP-712 Meta-Transaction Relayer & Tenant Gas Tank. End-users sign zero-gas `ForwardRequest` payloads off-chain; your relayer executes them and charges the tenant's Sponsor Tank.
   - **TRON (`TronTRC20AndSponsor.sol`)**: TRON Bandwidth & Energy delegation + TRC-20 factory so TRON users pay `0 TRX` during onboarding, SunSwap swaps, and transfers.

2. **Two-Portal Architecture**
   - **Admin Console (`/`):** Protected by `ADMIN_PASSCODE` env var or an inline first-run **Admin Bootstrap** claim (`scrypt`-hashed on the server with in-memory Bearer sessions). Includes Pluggable Chain Adapters, ERC-20 & TRC-20 Token Factory, Uniswap V3 / SunSwap V3 LP Helper, Tenant Branding & Sponsor Tank Top-Up, Escrow Bench, Contracts Inspector, and Admin Playbook.
   - **Standalone End-User Web Wallet (`/?portal=wallet&tenant=ten_apexwager`):** A clean, public-facing non-custodial wallet web app for your players/customers with client-side key backup, zero-fee USDC swaps, and token-locked balances.

3. **Smart Contracts (`/contracts`)**
   - `MultiTokenFactory.sol` & `ChainRailERC20.sol`
   - `SponsorRelayerVault.sol` (Custom EIP-2771 Meta-Tx Relayer)
   - `TronTRC20AndSponsor.sol` (TRON TVM TRC-20 Factory & Sponsor)
   - `EscrowSettlementRouter.sol` (EIP-712 / TIP-712 Verified Escrow Payouts)
   - `IChainAdapter.sol`

## Environment Variables

See `.env.example`:
- `ADMIN_PASSCODE`: Admin Console passcode (optional; if unset, claim one via the first-run Admin Bootstrap form).
- `ESCROW_SIGNER_KEY`: Optional hex private key for server-side EIP-712 / TIP-712 settlement signatures.
- `RELAYER_PRIVATE_KEY`: Optional EVM hot-wallet key for live meta-transaction relaying.
- `TRON_PRO_API_KEY`: Optional TronGrid API key for live TRON Mainnet / Nile RPC calls.
