# ArzRail — Multi-Chain Token, Custom Relayer & Non-Custodial Wallet Engine

ArzRail is a standalone, white-label Web3 token and wallet infrastructure platform anchored on **Polygon PoS** and **TRON**, with a **pluggable multi-chain adapter architecture** supporting both **EVM** (Polygon, Base, Arbitrum, Optimism) and **TRON TVM** (TRON Mainnet, Nile, Shasta).

## Core Capabilities

1. **Custom Fee Sponsor & Meta-Tx Relayer (No External Paymaster Dependency)**
   - **EVM (`SponsorRelayerVault.sol`)**: In-house EIP-2771 / EIP-712 Meta-Transaction Relayer & Tenant Gas Tank. End-users sign zero-gas `ForwardRequest` payloads off-chain; your relayer executes them and charges the tenant's Sponsor Tank.
   - **TRON (`TronTRC20AndSponsor.sol`)**: TRON Bandwidth & Energy delegation + TRC-20 factory so TRON users pay `0 TRX` during onboarding, SunSwap swaps, and transfers.

2. **Edge-Separated Two-Portal Architecture**
   - **Default End-User Web Wallet (`/` or `/?tenant=ID`):** Clean, mobile-responsive non-custodial wallet web app for your users with client-side key backup, real Email OTP verification, WebAuthn Passkey, Browser Wallet support, QR scanning/receiving, zero-fee USDC swaps, and on-chain balance sync.
   - **Admin Console (`/admin`):** Protected by `ADMIN_PASSCODE` env var or an inline first-run **Admin Bootstrap** claim (`scrypt`-hashed on the server with in-memory Bearer sessions). Includes Pluggable Chain Adapters, ERC-20 & TRC-20 Token Factory, Uniswap V3 / SunSwap V3 LP Helper, Tenant Branding & Sponsor Tank Top-Up, Escrow Bench, SMTP & Docker Mailserver Settings, Contracts Inspector, and API Keys.

3. **SMTP & Docker Mailserver Integration**
   - Built-in `nodemailer` mail transport configured via `/admin` → **SMTP & Mail** or environment variables (`SMTP_HOST=mailserver`, `SMTP_PORT=587`).
   - Sends 6-digit Email OTP verification codes and transaction receipts automatically.

4. **Smart Contracts (`/contracts`)**
   - `MultiTokenFactory.sol` & `ChainRailERC20.sol`
   - `SponsorRelayerVault.sol` (Custom EIP-2771 Meta-Tx Relayer)
   - `TronTRC20AndSponsor.sol` (TRON TVM TRC-20 Factory & Sponsor)
   - `EscrowSettlementRouter.sol` (EIP-712 / TIP-712 Verified Escrow Payouts)
   - `IChainAdapter.sol`

## Docker Compose & Docker Mailserver Deployment

```bash
cp .env.example .env
# Edit .env with strong ADMIN_PASSCODE, SMTP_PASS, and custom ports if needed
docker compose up -d --build

# Or pull the prebuilt image published via GitHub Actions (ghcr.io):
docker compose up -d

# Create your sending mailbox inside the Docker Mailserver container:
docker exec -ti arzrail-mailserver setup email add noreply@arzrail.local 'YOUR_SMTP_PASSWORD'
```

## Flexible Port Configuration

Override any host or container port in `.env` to avoid conflicts:
- `ARZRAIL_PORT` & `PORT`: Web/API host and container port (default `3000`)
- `MAIL_SMTP_PORT`, `MAIL_SMTPS_PORT`, `MAIL_SUBMISSION_PORT`, `MAIL_IMAPS_PORT`: Mailserver host port bindings (defaults `25`, `465`, `587`, `993`)

## GitHub Container Registry Workflow

Pushing to `main`, creating a `v*` tag, or triggering `workflow_dispatch` runs `.github/workflows/docker-publish.yml` to build and push the container image to `ghcr.io/<owner>/<repo>`.

## Environment Variables

See `.env.example`:
- `ADMIN_PASSCODE`: Admin Console passcode (optional; if unset, claim one via the first-run Admin Bootstrap form at `/admin`).
- `SMTP_ENABLED`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`, `SMTP_FROM_NAME`, `SMTP_TLS_REJECT_UNAUTHORIZED`: SMTP / Docker Mailserver relay configuration.
- `ESCROW_SIGNER_KEY`: Optional hex private key for server-side EIP-712 / TIP-712 settlement signatures.
- `RELAYER_PRIVATE_KEY`: Optional EVM hot-wallet key for live meta-transaction relaying.
- `TRON_PRO_API_KEY`: Optional TronGrid API key for live TRON Mainnet / Nile RPC calls.
