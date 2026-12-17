import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import express, { type NextFunction, type Request, type Response } from 'express';
import { createServer as createViteServer } from 'vite';
import { chainEngine } from './server/chainEngine.ts';

dotenv.config();

const PORT = Number(process.env.PORT || 3000) || 3000;
const CONTRACTS_DIR = path.resolve(process.cwd(), 'contracts');
const ALLOWED_CONTRACTS = new Set([
  'ChainRailERC20.sol',
  'MultiTokenFactory.sol',
  'EscrowSettlementRouter.sol',
  'SponsorRelayerVault.sol',
  'TronTRC20AndSponsor.sol',
  'IChainAdapter.sol',
]);

// Server-side Admin Bootstrap & Session Store (claimed scrypt hash persists via chainEngine; env ADMIN_PASSCODE overrides)
const activeAdminSessions = new Map<string, { createdAt: number; expiresAt: number }>();

function hasEnvAdminPasscode(): boolean {
  return Boolean(process.env.ADMIN_PASSCODE && process.env.ADMIN_PASSCODE.trim().length > 0);
}

function hashAdminPassword(password: string, saltHex?: string): { salt: string; hash: string } {
  const salt = saltHex || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return { salt, hash: derived };
}

function verifyAdminPassword(candidate: string): boolean {
  const envPass = process.env.ADMIN_PASSCODE?.trim();
  if (envPass && envPass.length > 0) {
    const a = Buffer.from(candidate);
    const b = Buffer.from(envPass);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }
  const claimedHash = chainEngine.getClaimedAdminHash();
  if (!claimedHash) return false;
  const check = hashAdminPassword(candidate, claimedHash.salt);
  const a = Buffer.from(check.hash, 'hex');
  const b = Buffer.from(claimedHash.hash, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function issueAdminSessionToken(): string {
  const token = `az_adm_${crypto.randomBytes(32).toString('hex')}`;
  const now = Date.now();
  activeAdminSessions.set(token, {
    createdAt: now,
    expiresAt: now + 12 * 60 * 60 * 1000,
  });
  return token;
}

function isValidAdminToken(token: string): boolean {
  if (!token) return false;
  const session = activeAdminSessions.get(token);
  if (!session || session.expiresAt < Date.now()) {
    if (session) activeAdminSessions.delete(token);
    return false;
  }
  return true;
}

function requireAdminAuth(req: Request, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!isValidAdminToken(token)) {
    res.status(401).json({ error: 'Admin authentication required.' });
    return;
  }
  next();
}

type ScopedRequest = Request & {
  partnerTenantId?: string;
  isAdminRequest?: boolean;
};

function extractAuthToken(req: Request): string {
  const apiKeyHeader = req.headers['x-api-key'];
  if (typeof apiKeyHeader === 'string' && apiKeyHeader.trim()) {
    return apiKeyHeader.trim();
  }
  const authHeader = req.headers.authorization || '';
  return authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
}

function requireAdminOrPartnerScope(requiredScope: string) {
  return (req: ScopedRequest, res: Response, next: NextFunction): void => {
    const token = extractAuthToken(req);
    if (isValidAdminToken(token)) {
      req.isAdminRequest = true;
      next();
      return;
    }
    if (token) {
      const tenant = chainEngine.verifyTenantApiKey(token, requiredScope);
      if (tenant) {
        req.partnerTenantId = tenant.id;
        next();
        return;
      }
    }
    res.status(401).json({ error: `Authentication required (Admin session or API key with scope ${requiredScope}).` });
  };
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '1mb' }));

  // Health
  app.get('/api/v1/health', (_req: Request, res: Response) => {
    res.json({
      status: 'ok',
      engine: 'ArzRail Multi-Chain Token & Wallet Infrastructure',
      escrowSignerAddress: chainEngine.getSnapshot().escrowSignerAddress,
      timestamp: new Date().toISOString(),
    });
  });

  // Admin Auth Status, Bootstrap & Login
  app.get('/api/v1/admin/auth-status', (req: Request, res: Response) => {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    res.json({
      envConfigured: hasEnvAdminPasscode(),
      bootstrapped: chainEngine.getClaimedAdminHash() !== null,
      authenticated: isValidAdminToken(token),
    });
  });

  app.post('/api/v1/admin/bootstrap', (req: Request, res: Response) => {
    if (hasEnvAdminPasscode()) {
      res.status(403).json({
        error: 'ADMIN_PASSCODE environment secret is configured. Sign in with your configured passcode.',
      });
      return;
    }
    if (chainEngine.getClaimedAdminHash() !== null) {
      res.status(409).json({
        error: 'Admin passcode has already been claimed. Please sign in.',
      });
      return;
    }
    const password = typeof req.body?.password === 'string' ? req.body.password.trim() : '';
    if (password.length < 6) {
      res.status(400).json({ error: 'Admin passcode must be at least 6 characters.' });
      return;
    }
    chainEngine.setClaimedAdminHash(hashAdminPassword(password));
    const token = issueAdminSessionToken();
    res.status(201).json({
      token,
      envConfigured: false,
      bootstrapped: true,
      authenticated: true,
    });
  });

  app.post('/api/v1/admin/login', (req: Request, res: Response) => {
    const password = typeof req.body?.password === 'string' ? req.body.password.trim() : '';
    if (!hasEnvAdminPasscode() && !chainEngine.getClaimedAdminHash()) {
      res.status(400).json({ error: 'No admin passcode configured yet. Claim admin access first.' });
      return;
    }
    if (!password || !verifyAdminPassword(password)) {
      res.status(401).json({ error: 'Invalid admin passcode.' });
      return;
    }
    const token = issueAdminSessionToken();
    res.json({
      token,
      envConfigured: hasEnvAdminPasscode(),
      bootstrapped: chainEngine.getClaimedAdminHash() !== null,
      authenticated: true,
    });
  });

  app.post('/api/v1/admin/logout', (req: Request, res: Response) => {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (token) activeAdminSessions.delete(token);
    res.json({ ok: true });
  });

  // SMTP / Docker Mailserver Settings & Testing (Admin Protected)
  app.patch('/api/v1/admin/smtp', requireAdminAuth, (req: Request, res: Response) => {
    try {
      const smtpConfig = chainEngine.updateSmtpConfig(req.body || {});
      res.json({ smtpConfig, snapshot: chainEngine.getSnapshot() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to save SMTP settings.' });
    }
  });

  app.post('/api/v1/admin/smtp/verify', requireAdminAuth, async (_req: Request, res: Response) => {
    try {
      const result = await chainEngine.verifySmtp();
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'SMTP verification failed.' });
    }
  });

  app.post('/api/v1/admin/smtp/test', requireAdminAuth, async (req: Request, res: Response) => {
    try {
      const record = await chainEngine.sendTestMail(String(req.body?.to || ''));
      res.json({ record, snapshot: chainEngine.getSnapshot() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to send test email.' });
    }
  });

  // Public End-User Wallet Portal Snapshot (excludes API key hashes & SMTP secrets)
  app.get('/api/v1/public/portal', (_req: Request, res: Response) => {
    res.json(chainEngine.getPublicPortalSnapshot());
  });

  // Admin Protected Snapshot
  app.get('/api/v1/state', requireAdminAuth, (_req: Request, res: Response) => {
    res.json(chainEngine.getSnapshot());
  });

  // Chain Adapters (Pluggable EVM & TRON Chains)
  app.get('/api/v1/chains', (_req: Request, res: Response) => {
    res.json({ chains: chainEngine.getSnapshot().chains });
  });

  app.post('/api/v1/chains', requireAdminAuth, (req: Request, res: Response) => {
    try {
      const adapter = chainEngine.plugChain(req.body || {});
      res.status(201).json({ adapter, snapshot: chainEngine.getSnapshot() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to plug chain adapter.' });
    }
  });

  app.patch('/api/v1/chains/:chainId/status', requireAdminAuth, (req: Request, res: Response) => {
    try {
      const chainId = Number(req.params.chainId);
      const status = req.body?.status;
      if (status !== 'active' && status !== 'standby' && status !== 'paused') {
        res.status(400).json({ error: 'Invalid status. Must be active, standby, or paused.' });
        return;
      }
      const adapter = chainEngine.updateChainStatus(chainId, status);
      res.json({ adapter, snapshot: chainEngine.getSnapshot() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to update chain status.' });
    }
  });

  app.post('/api/v1/chains/:chainId/ping', requireAdminAuth, async (req: Request, res: Response) => {
    try {
      const chainId = Number(req.params.chainId);
      const result = await chainEngine.pingChainRpc(chainId);
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'RPC ping failed.' });
    }
  });

  // Tenants & White-Label Branding + Custom Fee Sponsor Tank
  app.get('/api/v1/tenants', requireAdminAuth, (_req: Request, res: Response) => {
    res.json({ tenants: chainEngine.getSnapshot().tenants });
  });

  app.post('/api/v1/tenants', requireAdminAuth, (req: Request, res: Response) => {
    try {
      const tenant = chainEngine.createTenant(req.body || {});
      res.status(201).json({ tenant, snapshot: chainEngine.getSnapshot() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to create tenant.' });
    }
  });

  app.patch('/api/v1/tenants/:tenantId', requireAdminAuth, (req: Request, res: Response) => {
    try {
      const tenant = chainEngine.updateTenant(String(req.params.tenantId), req.body || {});
      res.json({ tenant, snapshot: chainEngine.getSnapshot() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to update tenant.' });
    }
  });

  app.post('/api/v1/tenants/:tenantId/fund-sponsor', requireAdminAuth, (req: Request, res: Response) => {
    try {
      const tenant = chainEngine.fundSponsorTank(String(req.params.tenantId), Number(req.body?.amountUsd));
      res.json({ tenant, snapshot: chainEngine.getSnapshot() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to fund sponsor tank.' });
    }
  });

  // API Keys (Admin Only)
  app.post('/api/v1/tenants/:tenantId/rotate-webhook-secret', requireAdminAuth, (req: Request, res: Response) => {
    try {
      const webhookSecret = chainEngine.rotateTenantWebhookSecret(String(req.params.tenantId));
      res.json({ webhookSecret, snapshot: chainEngine.getSnapshot() });
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : 'Tenant not found.' });
    }
  });

  app.post('/api/v1/tenants/:tenantId/api-keys', requireAdminAuth, (req: Request, res: Response) => {
    try {
      const { record, rawSecret } = chainEngine.createApiKey(
        String(req.params.tenantId),
        String(req.body?.label || ''),
        Array.isArray(req.body?.scopes) ? req.body.scopes : []
      );
      res.status(201).json({ apiKey: record, rawSecret, snapshot: chainEngine.getSnapshot() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to generate API key.' });
    }
  });

  app.delete('/api/v1/api-keys/:keyId', requireAdminAuth, (req: Request, res: Response) => {
    try {
      const apiKey = chainEngine.revokeApiKey(String(req.params.keyId));
      res.json({ apiKey, snapshot: chainEngine.getSnapshot() });
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : 'API key not found.' });
    }
  });

  // Multi-Token Factory & Admin Token Controls
  app.get('/api/v1/tokens', (_req: Request, res: Response) => {
    res.json({ tokens: chainEngine.getSnapshot().tokens });
  });

  app.post('/api/v1/tokens/deploy', requireAdminAuth, (req: Request, res: Response) => {
    try {
      const token = chainEngine.deployToken(req.body || {});
      res.status(201).json({ token, snapshot: chainEngine.getSnapshot() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Token deployment failed.' });
    }
  });

  app.post('/api/v1/tokens/:tokenId/action', requireAdminAuth, (req: Request, res: Response) => {
    try {
      const token = chainEngine.tokenAdminAction(String(req.params.tokenId), req.body || {});
      res.json({ token, snapshot: chainEngine.getSnapshot() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Token action failed.' });
    }
  });

  // Non-Custodial Wallet Auth (Email OTP via SMTP, Passkey, or Authenticated Partner API Key)
  app.post('/api/v1/wallet/request-otp', async (req: Request, res: Response) => {
    try {
      const result = await chainEngine.requestWalletOtp(
        String(req.body?.tenantId || ''),
        String(req.body?.email || '')
      );
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to send verification code.' });
    }
  });

  app.post('/api/v1/wallet/auth', (req: Request, res: Response) => {
    try {
      const token = extractAuthToken(req);
      const isAdmin = isValidAdminToken(token);
      const partnerTenant = !isAdmin && token ? chainEngine.verifyTenantApiKey(token, 'wallet:auth') : null;
      if (partnerTenant && req.body?.tenantId && String(req.body.tenantId) !== partnerTenant.id) {
        res.status(403).json({ error: 'API key tenant scope mismatch.' });
        return;
      }
      const trustedPartnerApiCall = isAdmin || Boolean(partnerTenant);

      const wallet = chainEngine.authenticateWallet({
        ...(req.body || {}),
        trustedPartnerApiCall,
      });
      res.json({
        wallet,
        portal: chainEngine.getPublicPortalSnapshot(),
        ...(isValidAdminToken(token) ? { snapshot: chainEngine.getSnapshot() } : {}),
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Wallet authentication failed.' });
    }
  });

  app.get('/api/v1/wallet/balance', (req: Request, res: Response) => {
    try {
      const tenantId = String(req.query.tenantId || '');
      const address = String(req.query.address || '');
      const balance = chainEngine.getWalletBalanceForApi(tenantId, address);
      res.json(balance);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Balance lookup failed.' });
    }
  });

  app.post('/api/v1/wallet/sync-balance', async (req: Request, res: Response) => {
    try {
      const result = await chainEngine.syncWalletBalances(String(req.body?.walletId || ''));
      res.json({ ...result, portal: chainEngine.getPublicPortalSnapshot() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'On-chain balance sync failed.' });
    }
  });

  app.post('/api/v1/admin/wallets/credit', requireAdminOrPartnerScope('escrow:settle'), (req: ScopedRequest, res: Response) => {
    try {
      const walletId = String(req.body?.walletId || '');
      if (req.partnerTenantId) {
        const walletTenant = chainEngine.getWalletTenantId(walletId);
        if (!walletTenant || walletTenant !== req.partnerTenantId) {
          res.status(403).json({ error: 'Forbidden: wallet belongs to another tenant.' });
          return;
        }
      }
      const wallet = chainEngine.adminCreditWallet(
        walletId,
        Number(req.body?.usdcDelta || 0),
        req.body?.tokenId ? String(req.body.tokenId) : undefined,
        req.body?.tokenDelta ? Number(req.body.tokenDelta) : undefined
      );
      res.json({ wallet, ...(req.isAdminRequest ? { snapshot: chainEngine.getSnapshot() } : {}) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Treasury credit failed.' });
    }
  });

  app.post('/api/v1/wallet/gasless-swap', (req: Request, res: Response) => {
    try {
      const token = extractAuthToken(req);
      const partnerTenant = token && !isValidAdminToken(token) ? chainEngine.verifyTenantApiKey(token, 'gasless:swap') : null;
      if (partnerTenant) {
        const ownerTenant = chainEngine.getWalletTenantId(String(req.body?.walletId || ''));
        if (ownerTenant && ownerTenant !== partnerTenant.id) {
          res.status(403).json({ error: 'Forbidden: wallet belongs to another tenant.' });
          return;
        }
      }
      const result = chainEngine.gaslessSwap(req.body || {});
      res.json({
        ...result,
        portal: chainEngine.getPublicPortalSnapshot(),
        ...(isValidAdminToken(token) ? { snapshot: chainEngine.getSnapshot() } : {}),
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Fee-sponsored swap failed.' });
    }
  });

  app.post('/api/v1/wallet/gasless-transfer', (req: Request, res: Response) => {
    try {
      const token = extractAuthToken(req);
      const partnerTenant = token && !isValidAdminToken(token) ? chainEngine.verifyTenantApiKey(token, 'gasless:swap') : null;
      if (partnerTenant) {
        const ownerTenant = chainEngine.getWalletTenantId(String(req.body?.walletId || ''));
        if (ownerTenant && ownerTenant !== partnerTenant.id) {
          res.status(403).json({ error: 'Forbidden: wallet belongs to another tenant.' });
          return;
        }
      }
      const result = chainEngine.gaslessTransfer(req.body || {});
      res.json({
        ...result,
        portal: chainEngine.getPublicPortalSnapshot(),
        ...(isValidAdminToken(token) ? { snapshot: chainEngine.getSnapshot() } : {}),
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Fee-sponsored transfer failed.' });
    }
  });

  // Modular Escrow & EIP-712 / TIP-712 Settlement Router (Admin or Scoped API Key)
  app.get('/api/v1/escrows', requireAdminOrPartnerScope('escrow:settle'), (req: ScopedRequest, res: Response) => {
    const allEscrows = chainEngine.getSnapshot().escrows;
    const escrows = req.partnerTenantId
      ? allEscrows.filter((e) => e.tenantId === req.partnerTenantId)
      : allEscrows;
    res.json({ escrows });
  });

  app.post('/api/v1/escrows/lock', requireAdminOrPartnerScope('escrow:settle'), (req: ScopedRequest, res: Response) => {
    try {
      if (req.partnerTenantId && String(req.body?.tenantId || '') !== req.partnerTenantId) {
        res.status(403).json({ error: 'Forbidden: cannot lock escrow for another tenant.' });
        return;
      }
      const escrow = chainEngine.lockEscrow(req.body || {});
      res.status(201).json({ escrow, ...(req.isAdminRequest ? { snapshot: chainEngine.getSnapshot() } : {}) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Escrow lock failed.' });
    }
  });

  app.post('/api/v1/escrows/settle', requireAdminOrPartnerScope('escrow:settle'), async (req: ScopedRequest, res: Response) => {
    try {
      if (req.partnerTenantId) {
        const ownerTenant = chainEngine.getEscrowTenantId(String(req.body?.escrowId || ''));
        if (!ownerTenant || ownerTenant !== req.partnerTenantId) {
          res.status(403).json({ error: 'Forbidden: escrow belongs to another tenant.' });
          return;
        }
      }
      const result = await chainEngine.settleEscrow(req.body || {});
      res.json({ ...result, ...(req.isAdminRequest ? { snapshot: chainEngine.getSnapshot() } : {}) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Escrow settlement failed.' });
    }
  });

  app.post('/api/v1/escrows/refund', requireAdminOrPartnerScope('escrow:settle'), (req: ScopedRequest, res: Response) => {
    try {
      if (req.partnerTenantId) {
        const ownerTenant = chainEngine.getEscrowTenantId(String(req.body?.escrowId || ''));
        if (!ownerTenant || ownerTenant !== req.partnerTenantId) {
          res.status(403).json({ error: 'Forbidden: escrow belongs to another tenant.' });
          return;
        }
      }
      const escrow = chainEngine.refundEscrow(req.body || {});
      res.json({ escrow, ...(req.isAdminRequest ? { snapshot: chainEngine.getSnapshot() } : {}) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Escrow refund failed.' });
    }
  });

  // Solidity Contract Source Inspector
  app.get('/api/v1/contracts', (_req: Request, res: Response) => {
    const contracts: Record<string, string> = {};
    for (const file of ALLOWED_CONTRACTS) {
      const resolved = path.resolve(CONTRACTS_DIR, file);
      if (resolved.startsWith(CONTRACTS_DIR + path.sep) && fs.existsSync(resolved)) {
        contracts[file] = fs.readFileSync(resolved, 'utf8');
      }
    }
    res.json({ contracts });
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`ArzRail engine listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start ArzRail server:', err);
  process.exit(1);
});
