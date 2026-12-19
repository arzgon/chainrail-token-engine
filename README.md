# ArzRail — Multi-Chain Token, Relayer & Non-Custodial Wallet Engine

ArzRail is a production-ready, white-label Web3 wallet and token infrastructure engine supporting **EVM networks** (Polygon, Base, Arbitrum, Optimism, custom EVM RPCs) and **TRON TVM** (TRON Mainnet, Nile, Shasta).

This container package ships the unified ArzRail Node.js/TypeScript backend, prebuilt React web portals, and Solidity smart contract sources in a single non-root container image.

---

## Container Image Reference

| Property | Value |
| :--- | :--- |
| **Registry Path** | `ghcr.io/<owner>/<repo>` (default Compose variable: `ghcr.io/arzgon/chainrail-token-engine:latest`) |
| **Architectures** | `linux/amd64`, `linux/arm64` |
| **Available Tags** | `latest` (default branch), `main`, `vX.Y.Z` / `vX.Y` (releases), `sha-<commit>` |
| **Internal Port** | `3000` (configurable via `PORT` and host binding `ARZRAIL_PORT`) |
| **Persistent Volume** | `/app/data` (stores `arzrail-store.json`: tenants, wallets, SMTP config, tokens, escrows) |
| **Healthcheck Endpoint** | `GET /api/v1/health` |
| **Runtime User** | Non-root `node` (`uid 1000`) |

> **Tip for Fork Owners / Custom Repositories:** Replace `ghcr.io/arzgon/chainrail-token-engine` with your lowercase GitHub path (`ghcr.io/<your-github-username>/<your-repo>`). GitHub Actions automatically builds and pushes to that path via `.github/workflows/docker-publish.yml`.

---

## 1. Registry Authentication (If Package Is Private)

If the GHCR package visibility is **Public**, skip directly to Step 2.

If the package is **Private**, create a GitHub Classic Personal Access Token (PAT) with the `read:packages` scope and log in on your server:

```bash
export CR_PAT="YOUR_GITHUB_PAT"
echo "$CR_PAT" | docker login ghcr.io -u YOUR_GITHUB_USERNAME --password-stdin
```

To make a published package **Public** on GitHub:
1. Open **GitHub Repository → Packages → Package name → Package settings**.
2. Scroll to **Danger Zone → Change visibility → Public**.

---

## 2. Quick Setup from Registry with Docker Compose

You do **not** need to clone the repository to deploy from the container registry.

### Option A: Download Official Compose & Env Files

```bash
mkdir -p arzrail && cd arzrail

# 1. Download the Compose stack and sample environment file
curl -fsSL https://raw.githubusercontent.com/arzgon/chainrail-token-engine/main/docker-compose.yml -o docker-compose.yml
curl -fsSL https://raw.githubusercontent.com/arzgon/chainrail-token-engine/main/.env.example -o .env

# 2. Edit .env (set ADMIN_PASSCODE, ARZRAIL_IMAGE if using a fork, and custom ports if needed)
nano .env

# 3. Pull the prebuilt image from GHCR and start
docker compose pull
docker compose up -d
```

### Option B: Copy-Paste Standalone `docker-compose.yml`

If you prefer creating `docker-compose.yml` manually on any Docker host:

```yaml
services:
  arzrail:
    image: ${ARZRAIL_IMAGE:-ghcr.io/arzgon/chainrail-token-engine:latest}
    container_name: arzrail-engine
    restart: unless-stopped
    ports:
      - "${ARZRAIL_BIND_IP:-0.0.0.0}:${ARZRAIL_PORT:-3000}:${PORT:-3000}"
    environment:
      NODE_ENV: production
      PORT: ${PORT:-3000}
      APP_URL: ${APP_URL:-http://localhost:3000}
      ADMIN_PASSCODE: ${ADMIN_PASSCODE:-}
      ESCROW_SIGNER_KEY: ${ESCROW_SIGNER_KEY:-}
      RELAYER_PRIVATE_KEY: ${RELAYER_PRIVATE_KEY:-}
      TRON_PRO_API_KEY: ${TRON_PRO_API_KEY:-}
      SMTP_ENABLED: ${SMTP_ENABLED:-false}
      SMTP_HOST: ${SMTP_HOST:-mailserver}
      SMTP_PORT: ${SMTP_PORT:-587}
      SMTP_SECURE: ${SMTP_SECURE:-false}
      SMTP_USER: ${SMTP_USER:-}
      SMTP_PASS: ${SMTP_PASS:-}
      SMTP_FROM: ${SMTP_FROM:-noreply@arzrail.local}
      SMTP_FROM_NAME: ${SMTP_FROM_NAME:-ArzRail Wallet}
      SMTP_TLS_REJECT_UNAUTHORIZED: ${SMTP_TLS_REJECT_UNAUTHORIZED:-false}
    volumes:
      - arzrail_data:/app/data
    healthcheck:
      test: ["CMD-SHELL", "wget -qO- http://127.0.0.1:${PORT:-3000}/api/v1/health || exit 1"]
      interval: 30s
      timeout: 5s
      start_period: 15s
      retries: 3
    networks:
      - arzrail_net

volumes:
  arzrail_data:

networks:
  arzrail_net:
    driver: bridge
```

> **Using Bundled Docker Mailserver vs. External SMTP:**
> - **With bundled Docker Mailserver** (included in the repo's `docker-compose.yml`): run `docker compose up -d` to launch both `arzrail` and `mailserver`.
> - **With external SMTP** (Postmark, Resend, AWS SES, Gmail, or an existing mail relay): run `docker compose up -d arzrail` so ports `25/465/587/993` are not bound by a local mail container.

### Verify Deployment

```bash
# Check container status & health
docker compose ps

# Inspect startup logs
docker compose logs -f arzrail

# Verify live health endpoint
curl -fsS http://localhost:${ARZRAIL_PORT:-3000}/api/v1/health
```

---

## 3. First-Boot Configuration Checklist

### Step 1 — Access the Edge-Separated Portals
- **End-User Non-Custodial Web Wallet (Default Route):** `http://localhost:3000/` (or `https://wallet.yourdomain.com/`)
- **Admin Console (Gated Route):** `http://localhost:3000/admin`
  - If `ADMIN_PASSCODE` was set in `.env`, sign in with that passcode.
  - If `ADMIN_PASSCODE` was left blank, the `/admin` screen prompts you once to **claim** an initial admin passcode (hashed with `scrypt` and persisted in `/app/data`).

### Step 2 — Configure Your End-User Wallet Domain (`wallet.app.com`)
1. Open **`/admin` → Tenants & Relayer** and set **End-User Wallet URL** (e.g., `https://wallet.yourdomain.com`).
2. Point your DNS (`A` / `CNAME`) to your reverse proxy (Nginx, Caddy, or Traefik) forwarding `Host`, `X-Forwarded-Host`, and `X-Forwarded-Proto` to `127.0.0.1:${ARZRAIL_PORT:-3000}`.
3. **Important:** Modern browsers require **HTTPS** for **WebAuthn Passkeys** and **Camera QR Code Scanning**. Always terminate TLS in production and lock `/admin` behind a strong passcode or VPN/IP allowlist.

### Step 3 — Initialize SMTP / Docker Mailserver (Email OTP & Receipts)
If using the bundled `mailserver` container:
```bash
# 1. Create the sending mailbox inside the mailserver container
docker exec -ti arzrail-mailserver setup email add noreply@yourdomain.com 'STRONG_SMTP_PASSWORD'

# 2. (Production) Generate DKIM keys and publish A, MX, PTR, SPF, DKIM, DMARC DNS records
docker exec -ti arzrail-mailserver setup config dkim
```
Then open **`/admin` → SMTP & Mail**, click **Use Docker Mailserver Preset** (or enter your external SMTP provider), enter your `SMTP_USER` / `SMTP_PASS`, and click **Send Test Email**.

### Step 4 — Understand the 3 Blockchain Keys in `.env` (Plain English)
You can leave all three blank while exploring and setting up your admin dashboard. Add them when you are ready for real customer transactions (then run `docker compose up -d arzrail`):

| Variable | Everyday Analogy | Holds Money? | How to Get It |
| :--- | :--- | :--- | :--- |
| `ESCROW_SIGNER_KEY` | Your company’s **official rubber stamp** that approves held payouts | **No** ($0) | Generate a random string once (free, offline) and never change it later: `node -e "console.log('0x' + require('crypto').randomBytes(32).toString('hex'))"` |
| `RELAYER_PRIVATE_KEY` | A **petty-cash card** that covers tiny network fees so your users pay $0 | **Yes (small float)** | Create a brand-new wallet (never a personal savings wallet), paste its `0x...` private key, and fund only a small balance (e.g. $20–$100 of POL/ETH) |
| `TRON_PRO_API_KEY` | A **free speed-pass** so TRON balance checks don’t get rate-limited | **No** ($0) | Sign up free at [trongrid.io](https://www.trongrid.io), create an API key, and paste it in. Optional if you don’t use TRON |

Configure dedicated RPC URLs and deployed contract addresses in **`/admin` → Chains & Adapters**.

---

## 4. Custom Ports & Environment Variable Reference

Override any port in `.env` before starting Compose to avoid conflicts with existing services:

| Variable | Default | Description |
| :--- | :--- | :--- |
| `ARZRAIL_IMAGE` | `ghcr.io/arzgon/chainrail-token-engine:latest` | Registry image & tag (`:latest`, `:v1.2.0`, etc.) |
| `ARZRAIL_PORT` | `3000` | Public host port mapped to the container |
| `PORT` | `3000` | Internal Express server listening port |
| `ARZRAIL_BIND_IP` | `0.0.0.0` | Host bind IP (`127.0.0.1` recommended behind local Nginx/Caddy) |
| `APP_URL` | `http://localhost:3000` | Public base URL for links & QR codes |
| `ADMIN_PASSCODE` | *(empty)* | Locks `/admin` via env secret (optional if claimed via UI) |
| `ESCROW_SIGNER_KEY` | *(empty)* | Server EIP-712 / TIP-712 escrow signer private key |
| `RELAYER_PRIVATE_KEY` | *(empty)* | EVM relayer hot-wallet key for gas sponsorship |
| `TRON_PRO_API_KEY` | *(empty)* | TronGrid Pro API key for TRON Mainnet/Nile RPCs |
| `MAIL_HOSTNAME` | `mail.arzrail.local` | Hostname announced by Docker Mailserver |
| `MAIL_SMTP_PORT` | `25` | Host port mapped to container SMTP (`25`) |
| `MAIL_SMTPS_PORT` | `465` | Host port mapped to container SMTPS (`465`) |
| `MAIL_SUBMISSION_PORT` | `587` | Host port mapped to container Submission (`587`) |
| `MAIL_IMAPS_PORT` | `993` | Host port mapped to container IMAPS (`993`) |
| `SMTP_*` | `false` / `mailserver:587` | Optional initial SMTP settings (live-editable in `/admin`) |

---

## 5. How to Update Safely (Zero Data Loss)

All persistent platform state lives inside the named Docker volume **`arzrail_data`** (`/app/data/arzrail-store.json`), and mail data lives in **`dms_data` / `dms_state` / `dms_config`**. Recreating the container replaces only the application binary/frontend layers while keeping every tenant, wallet, token, API key, and SMTP configuration intact.

### Step 1 — Back Up Persistent Data (Recommended Before Major Updates)

```bash
docker run --rm \
  -v arzrail_data:/data:ro \
  -v "$(pwd)":/backup \
  alpine tar czf "/backup/arzrail-backup-$(date +%F-%H%M).tar.gz" -C /data .
```

### Step 2 — Pull & Apply the Update

**If tracking `:latest`:**
```bash
docker compose pull arzrail
docker compose up -d arzrail
```

**If upgrading to a pinned release tag (Recommended for Production):**
1. Update the tag in `.env`:
   ```env
   ARZRAIL_IMAGE=ghcr.io/arzgon/chainrail-token-engine:v1.2.0
   ```
2. Pull and recreate only the updated service:
   ```bash
   docker compose pull arzrail
   docker compose up -d arzrail
   ```

**To update all services (including Docker Mailserver):**
```bash
docker compose pull
docker compose up -d --remove-orphans
```

### Step 3 — Verify & Clean Up Old Images

```bash
# Confirm healthy status and check recent logs
docker compose ps
docker compose logs --tail=50 arzrail
curl -fsS http://localhost:${ARZRAIL_PORT:-3000}/api/v1/health

# Remove unused older image layers to reclaim disk space
docker image prune -f
```

### Rollback to a Previous Version

If you need to revert after an upgrade:
1. Change `ARZRAIL_IMAGE` in `.env` back to the previous tag (e.g., `:v1.1.0` or `:sha-abc1234`).
2. Run `docker compose pull arzrail && docker compose up -d arzrail`.
3. *(Optional)* If restoring the data volume from a backup archive:
   ```bash
   docker compose stop arzrail
   docker run --rm -v arzrail_data:/data -v "$(pwd)":/backup alpine sh -c "rm -rf /data/* && tar xzf /backup/arzrail-backup-YYYY-MM-DD-HHMM.tar.gz -C /data"
   docker compose start arzrail
   ```

---

## 6. Building Locally from Source (Optional)

If you cloned the repository and want to build the container locally instead of pulling from GHCR:

```bash
cp .env.example .env
docker compose -f docker-compose.yml -f docker-compose.build.yml up -d --build
```

---

## 7. Troubleshooting

| Symptom | Cause & Fix |
| :--- | :--- |
| `Error response from daemon: unauthorized` | Package is private or `docker login ghcr.io` credentials expired. Authenticate with a PAT having `read:packages` or set the package visibility to Public. |
| `Bind for 0.0.0.0:3000 failed: port is already allocated` | Change `ARZRAIL_PORT=3080` in `.env` (or `MAIL_SMTP_PORT` / `MAIL_SUBMISSION_PORT` if mail ports conflict), then run `docker compose up -d`. |
| `mailserver` fails to bind port `25` | Another MTA (`postfix`/`exim`) is running on the host, or your VPS blocks port `25`. Stop the host MTA, use an external SMTP relay (`docker compose up -d arzrail`), or remap `MAIL_SMTP_PORT` in `.env`. |
| Camera QR scanner or Passkey login blocked in browser | Browsers require a secure context (`https://` or `localhost`). Serve ArzRail behind Caddy/Nginx/Cloudflare with valid TLS certificates. |
| `ADMIN_PASSCODE` forgotten after claiming in UI | Set a new `ADMIN_PASSCODE=...` in `.env` and run `docker compose up -d arzrail`—the environment secret takes precedence over the claimed browser passcode. |
