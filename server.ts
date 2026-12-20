import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import express, { type NextFunction, type Request, type Response } from 'express';
import { createServer as createViteServer } from 'vite';
import { chainEngine, CooldownError } from './server/chainEngine.ts';
import { runDomainDiagnostics } from './server/dnsDiagnostics.ts';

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
  'ArzRailOmnichain.sol',
  'TronOmnichainVault.sol',
]);

// Server-side Admin Bootstrap & Session Store (claimed scrypt hash persists via chainEngine; env ADMIN_PASSCODE overrides)
const activeAdminSessions = new Map<string, { createdAt: number; expiresAt: number }>();
const activeWalletSessions = new Map<string, { tenantId: string; email: string; expiresAt: number }>();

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

const SESSION_TTL_MS = 12 * 60 * 60 * 1000;

function isValidAdminToken(token: string): boolean {
  if (!token) return false;
  const session = activeAdminSessions.get(token);
  const now = Date.now();
  if (!session || session.expiresAt < now) {
    if (session) activeAdminSessions.delete(token);
    return false;
  }
  if (session.expiresAt - now < SESSION_TTL_MS / 2) {
    session.expiresAt = now + SESSION_TTL_MS;
  }
  return true;
}

function issueWalletSessionToken(tenantId: string, email: string): string {
  const token = `az_wal_${crypto.randomBytes(24).toString('hex')}`;
  activeWalletSessions.set(token, {
    tenantId,
    email: email.trim().toLowerCase(),
    expiresAt: Date.now() + SESSION_TTL_MS,
  });
  return token;
}

interface PartnerScopedRequest extends Request {
  partnerTenantId?: string;
}

function hasWalletAccess(
  req: Request,
  tenantId: string,
  email: string,
  extraPartnerScope?: string
): boolean {
  const authHeader = req.headers.authorization || '';
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (isValidAdminToken(bearer)) return true;
  if (bearer) {
    const authKeyTenant = chainEngine.verifyTenantApiKey(bearer, 'wallet:auth');
    if (authKeyTenant && authKeyTenant.id === tenantId) return true;
    if (extraPartnerScope) {
      const scopedTenant = chainEngine.verifyTenantApiKey(bearer, extraPartnerScope);
      if (scopedTenant && scopedTenant.id === tenantId) return true;
    }
  }

  const walletToken = String(req.headers['x-wallet-token'] || '').trim();
  if (!walletToken) return false;
  const sess = activeWalletSessions.get(walletToken);
  const now = Date.now();
  if (!sess || sess.expiresAt < now) {
    if (sess) activeWalletSessions.delete(walletToken);
    return false;
  }
  if (sess.expiresAt - now < SESSION_TTL_MS / 2) {
    sess.expiresAt = now + SESSION_TTL_MS;
  }
  return sess.tenantId === tenantId && sess.email === email.trim().toLowerCase();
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

function requireAdminOrPartnerScope(requiredScope: string) {
  return (req: PartnerScopedRequest, res: Response, next: NextFunction): void => {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (isValidAdminToken(token)) {
      next();
      return;
    }
    if (token) {
      const partnerTenant = chainEngine.verifyTenantApiKey(token, requiredScope);
      if (partnerTenant) {
        req.partnerTenantId = partnerTenant.id;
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
  app.use((req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(self), microphone=(), geolocation=()');

    // Scoped CORS for external tenant apps (never allow wildcards, never expose /api/v1/admin/*)
    const originHeader = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
    if (originHeader && req.path.startsWith('/api/v1/') && !req.path.startsWith('/api/v1/admin')) {
      const rawHost = String(
        (req.headers['x-forwarded-host'] as string | undefined) || req.headers.host || ''
      )
        .split(',')[0]
        .trim()
        .toLowerCase();
      let isSameOrigin = false;
      try {
        isSameOrigin = new URL(originHeader).host.toLowerCase() === rawHost;
      } catch {
        isSameOrigin = false;
      }
      if (isSameOrigin || chainEngine.isAllowedTenantOrigin(originHeader)) {
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Origin', originHeader);
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, PUT, DELETE, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Wallet-Token');
        res.setHeader('Access-Control-Expose-Headers', 'Retry-After');
      }
      if (req.method === 'OPTIONS') {
        res.status(204).end();
        return;
      }
    }
    next();
  });

  const adminPasscodeFailures = new Map<string, { count: number; resetAt: number }>();
  const ADMIN_PASSCODE_MAX_FAILURES = 5;
  const ADMIN_PASSCODE_WINDOW_MS = 15 * 60 * 1000;

  const sendErrorResponse = (
    res: Response,
    err: unknown,
    defaultStatus: number,
    fallbackMsg: string
  ): void => {
    if (err instanceof CooldownError) {
      res.setHeader('Retry-After', String(err.retryAfterSeconds));
      res.status(429).json({
        error: err.message,
        retryAfterSeconds: err.retryAfterSeconds,
        code: err.code,
      });
      return;
    }
    res.status(defaultStatus).json({
      error: err instanceof Error ? err.message : fallbackMsg,
    });
  };

  const verifyPasscodeWithLimit = (
    req: Request,
    res: Response,
    candidate: string,
    errMsg = 'Current admin passcode is incorrect.'
  ): boolean => {
    const key = req.ip || 'unknown';
    const now = Date.now();
    const record = adminPasscodeFailures.get(key);
    if (record && record.resetAt > now && record.count >= ADMIN_PASSCODE_MAX_FAILURES) {
      const retryAfterSeconds = Math.max(1, Math.ceil((record.resetAt - now) / 1000));
      const waitMin = Math.max(1, Math.ceil(retryAfterSeconds / 60));
      res.setHeader('Retry-After', String(retryAfterSeconds));
      res.status(429).json({
        error: `Too many incorrect passcode attempts. Try again in ${waitMin} minute${waitMin === 1 ? '' : 's'}.`,
        retryAfterSeconds,
        code: 'PASSCODE_LOCKED',
      });
      return false;
    }
    if (!candidate || !verifyAdminPassword(candidate)) {
      const nextCount = record && record.resetAt > now ? record.count + 1 : 1;
      adminPasscodeFailures.set(key, {
        count: nextCount,
        resetAt: record && record.resetAt > now ? record.resetAt : now + ADMIN_PASSCODE_WINDOW_MS,
      });
      res.status(401).json({ error: errMsg });
      return false;
    }
    adminPasscodeFailures.delete(key);
    return true;
  };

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
    if (!verifyPasscodeWithLimit(req, res, password, 'Invalid admin passcode.')) {
      return;
    }
    const token = issueAdminSessionToken();
    res.setHeader('Cache-Control', 'no-store');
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
      sendErrorResponse(res, err, 400, 'Failed to send test email.');
    }
  });

  // Public End-User Wallet Portal Snapshot (scoped by custom walletUrl Host header when matched; excludes API keys & SMTP secrets)
  app.get('/api/v1/public/portal', (req: Request, res: Response) => {
    const hostHeader = (req.headers['x-forwarded-host'] as string | undefined) || req.headers.host;
    const matched = chainEngine.resolveTenantByHost(hostHeader);
    const requestedTenantId = typeof req.query.tenant === 'string' ? req.query.tenant.trim() : null;
    res.json(chainEngine.getPublicPortalSnapshot(matched?.id || null, requestedTenantId));
  });

  // Dynamic Tenant-Branded PWA Web App Manifest (supports custom domain or ?tenant=<id>)
  app.get('/api/v1/public/manifest.webmanifest', (req: Request, res: Response) => {
    const hostHeader = (req.headers['x-forwarded-host'] as string | undefined) || req.headers.host;
    const hostMatched = chainEngine.resolveTenantByHost(hostHeader);
    const requestedId = typeof req.query.tenant === 'string' ? req.query.tenant.trim() : '';
    const snap = chainEngine.getPublicPortalSnapshot(hostMatched?.id || null, requestedId || null);
    const targetTenant =
      (hostMatched ? snap.tenants.find((t) => t.id === hostMatched.id) : undefined) ||
      (requestedId ? snap.tenants.find((t) => t.id === requestedId) : undefined) ||
      snap.tenants[0];

    const appName = targetTenant ? `${targetTenant.name} Wallet` : 'ArzRail Multi-Chain Wallet';
    const shortName = targetTenant ? targetTenant.name.slice(0, 12) : 'ArzRail';
    const themeColor = targetTenant?.primaryColor || '#0F172A';
    const startUrl = hostMatched || !targetTenant ? '/' : `/?tenant=${encodeURIComponent(targetTenant.id)}`;

    res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache');
    res.json({
      id: startUrl,
      name: appName,
      short_name: shortName,
      description: `Non-custodial gasless Web3 wallet & asset manager for ${targetTenant?.name || 'ArzRail'}.`,
      theme_color: themeColor,
      background_color: '#f8fafc',
      display: 'standalone',
      orientation: 'portrait-primary',
      scope: '/',
      start_url: startUrl,
      launch_handler: {
        client_mode: ['focus-existing', 'auto'],
      },
      categories: ['finance', 'utilities'],
      icons: [
        { src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
        { src: '/pwa-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
        { src: '/pwa-maskable-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      ],
    });
  });

  // Admin Protected Snapshot & Live Market Valuation Refresh
  app.get('/api/v1/state', requireAdminAuth, (_req: Request, res: Response) => {
    res.json(chainEngine.getSnapshot());
  });

  app.post('/api/v1/admin/market/refresh', requireAdminAuth, async (_req: Request, res: Response) => {
    try {
      const market = await chainEngine.refreshMarketPrices();
      res.json({ ...market, snapshot: chainEngine.getSnapshot() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Market price refresh failed.' });
    }
  });

  // Admin Go-Live Checklist, Passcode Rotation & Sanitized Backup Export
  app.patch('/api/v1/admin/checklist', requireAdminAuth, (req: Request, res: Response) => {
    try {
      const itemId = typeof req.body?.itemId === 'string' ? req.body.itemId : '';
      const checked = Boolean(req.body?.checked);
      const note = typeof req.body?.note === 'string' ? req.body.note : undefined;
      const checklistState = chainEngine.updateChecklistItem(itemId, checked, note);
      res.json({ checklistState, snapshot: chainEngine.getSnapshot() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to update checklist item.' });
    }
  });

  app.post('/api/v1/admin/checklist/reset', requireAdminAuth, (_req: Request, res: Response) => {
    const checklistState = chainEngine.resetChecklistManual();
    res.json({ checklistState, snapshot: chainEngine.getSnapshot() });
  });

  app.post('/api/v1/admin/change-password', requireAdminAuth, (req: Request, res: Response) => {
    if (hasEnvAdminPasscode()) {
      res.status(403).json({
        error: 'ADMIN_PASSCODE is managed via server environment variable. Update it in .env and redeploy.',
      });
      return;
    }
    const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword.trim() : '';
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword.trim() : '';
    if (!verifyPasscodeWithLimit(req, res, currentPassword)) {
      return;
    }
    if (newPassword.length < 8) {
      res.status(400).json({ error: 'New admin passcode must be at least 8 characters.' });
      return;
    }
    chainEngine.setClaimedAdminHash(hashAdminPassword(newPassword));
    activeAdminSessions.clear();
    const token = issueAdminSessionToken();
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true, token });
  });

  app.get('/api/v1/admin/backup', requireAdminAuth, (_req: Request, res: Response) => {
    const backup = chainEngine.getSanitizedBackup();
    const stamp = new Date().toISOString().slice(0, 10);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="arzrail-backup-${stamp}.json"`);
    res.send(JSON.stringify(backup, null, 2));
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

  app.patch('/api/v1/chains/:chainId', requireAdminAuth, async (req: Request, res: Response) => {
    try {
      const chainId = Number(req.params.chainId);
      const adapter = chainEngine.updateChainAdapter(chainId, req.body || {});
      await chainEngine.pingChainRpc(chainId).catch(() => undefined);
      res.json({ adapter, snapshot: chainEngine.getSnapshot() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to update chain adapter.' });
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

  app.post('/api/v1/chains/ping-all', requireAdminAuth, async (_req: Request, res: Response) => {
    try {
      const results = await chainEngine.pingAllActiveRpcs();
      res.json({ results, snapshot: chainEngine.getSnapshot() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Batch RPC ping failed.' });
    }
  });

  app.post('/api/v1/chains/:chainId/ping', requireAdminAuth, async (req: Request, res: Response) => {
    try {
      const chainId = Number(req.params.chainId);
      const result = await chainEngine.pingChainRpc(chainId);
      res.json({ ...result, snapshot: chainEngine.getSnapshot() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'RPC ping failed.' });
    }
  });

  // Per-Chain Fee Wallets, RPC API Keys & Escrow Signer Vault (Admin Protected)
  app.post('/api/v1/chains/:chainId/fee-wallet/generate', requireAdminAuth, (req: Request, res: Response) => {
    try {
      const chainId = Number(req.params.chainId);
      if (!Number.isInteger(chainId) || chainId <= 0) {
        res.status(400).json({ error: 'Invalid chain ID.' });
        return;
      }
      const wallet = chainEngine.generateChainFeeWallet(chainId);
      res.status(201).json({ wallet, snapshot: chainEngine.getSnapshot() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to create fee wallet.' });
    }
  });

  app.post('/api/v1/chains/:chainId/fee-wallet/import', requireAdminAuth, (req: Request, res: Response) => {
    try {
      const chainId = Number(req.params.chainId);
      const privateKey = typeof req.body?.privateKey === 'string' ? req.body.privateKey : '';
      if (!Number.isInteger(chainId) || chainId <= 0 || !privateKey.trim()) {
        res.status(400).json({ error: 'Valid chain ID and private key are required.' });
        return;
      }
      const wallet = chainEngine.importChainFeeWallet(chainId, privateKey);
      res.json({ wallet, snapshot: chainEngine.getSnapshot() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to import fee wallet.' });
    }
  });

  app.post('/api/v1/chains/:chainId/fee-wallet/balance', requireAdminAuth, async (req: Request, res: Response) => {
    try {
      const chainId = Number(req.params.chainId);
      if (!Number.isInteger(chainId) || chainId <= 0) {
        res.status(400).json({ error: 'Invalid chain ID.' });
        return;
      }
      const wallet = await chainEngine.refreshChainFeeWalletBalance(chainId);
      res.json({ wallet, snapshot: chainEngine.getSnapshot() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Balance check failed.' });
    }
  });

  app.patch('/api/v1/chains/:chainId/rpc-api-key', requireAdminAuth, (req: Request, res: Response) => {
    try {
      const chainId = Number(req.params.chainId);
      if (!Number.isInteger(chainId) || chainId <= 0) {
        res.status(400).json({ error: 'Invalid chain ID.' });
        return;
      }
      const apiKey = typeof req.body?.apiKey === 'string' ? req.body.apiKey : '';
      const clear = Boolean(req.body?.clear);
      const wallet = chainEngine.updateChainRpcApiKey(chainId, apiKey, clear);
      res.json({ wallet, snapshot: chainEngine.getSnapshot() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to save RPC API key.' });
    }
  });

  app.delete('/api/v1/chains/:chainId/fee-wallet', requireAdminAuth, (req: Request, res: Response) => {
    try {
      const chainId = Number(req.params.chainId);
      if (!Number.isInteger(chainId) || chainId <= 0) {
        res.status(400).json({ error: 'Invalid chain ID.' });
        return;
      }
      const wallet = chainEngine.deleteChainFeeWallet(chainId);
      res.json({ wallet, snapshot: chainEngine.getSnapshot() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to remove fee wallet.' });
    }
  });

  const verifyExportPasscodeWithLimit = (req: Request, res: Response): boolean => {
    const adminPassword = typeof req.body?.adminPassword === 'string' ? req.body.adminPassword.trim() : '';
    return verifyPasscodeWithLimit(req, res, adminPassword);
  };

  app.post('/api/v1/chains/fee-wallets/export-vault', requireAdminAuth, (req: Request, res: Response) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Pragma', 'no-cache');
      if (!verifyExportPasscodeWithLimit(req, res)) return;
      const vaultPassword = typeof req.body?.vaultPassword === 'string' ? req.body.vaultPassword : '';
      if (vaultPassword.length < 8) {
        res.status(400).json({ error: 'Backup file password must be at least 8 characters.' });
        return;
      }
      const result = chainEngine.exportAllFeeWalletsVault(vaultPassword);
      res.json({ ...result, snapshot: chainEngine.getSnapshot() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to export encrypted vault.' });
    }
  });

  app.post('/api/v1/chains/:chainId/fee-wallet/export-keystore', requireAdminAuth, async (req: Request, res: Response) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Pragma', 'no-cache');
      if (!verifyExportPasscodeWithLimit(req, res)) return;
      const chainId = Number(req.params.chainId);
      if (!Number.isInteger(chainId) || chainId <= 0) {
        res.status(400).json({ error: 'Invalid chain ID.' });
        return;
      }
      const keystorePassword = typeof req.body?.keystorePassword === 'string' ? req.body.keystorePassword : '';
      if (keystorePassword.length < 8) {
        res.status(400).json({ error: 'Backup file password must be at least 8 characters.' });
        return;
      }
      const result = await chainEngine.exportChainFeeWalletKeystore(chainId, keystorePassword);
      res.json({ ...result, snapshot: chainEngine.getSnapshot() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to export encrypted keystore.' });
    }
  });

  app.post('/api/v1/chains/:chainId/fee-wallet/export', requireAdminAuth, (req: Request, res: Response) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Pragma', 'no-cache');
      if (!verifyExportPasscodeWithLimit(req, res)) return;
      const chainId = Number(req.params.chainId);
      if (!Number.isInteger(chainId) || chainId <= 0) {
        res.status(400).json({ error: 'Invalid chain ID.' });
        return;
      }
      const exported = chainEngine.exportChainFeeWalletPrivateKey(chainId);
      res.json({ ...exported, snapshot: chainEngine.getSnapshot() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to export private key.' });
    }
  });

  app.post('/api/v1/admin/escrow-signer/generate', requireAdminAuth, (_req: Request, res: Response) => {
    try {
      const result = chainEngine.generateOrImportEscrowSigner();
      res.status(201).json({ ...result, snapshot: chainEngine.getSnapshot() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to generate approval stamp.' });
    }
  });

  app.post('/api/v1/admin/escrow-signer/import', requireAdminAuth, (req: Request, res: Response) => {
    try {
      const privateKey = typeof req.body?.privateKey === 'string' ? req.body.privateKey : '';
      if (!privateKey.trim()) {
        res.status(400).json({ error: 'Private key is required.' });
        return;
      }
      const result = chainEngine.generateOrImportEscrowSigner(privateKey);
      res.json({ ...result, snapshot: chainEngine.getSnapshot() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to import approval stamp key.' });
    }
  });

  // One-Click On-Chain Contract Suite Deployment (uses chain's encrypted Fee Wallet)
  app.post('/api/v1/chains/:chainId/deploy-contracts', requireAdminAuth, async (req: Request, res: Response) => {
    try {
      const chainId = Number(req.params.chainId);
      if (!Number.isInteger(chainId) || chainId <= 0) {
        res.status(400).json({ error: 'Invalid chain ID.' });
        return;
      }
      const result = await chainEngine.deployPlatformContractsForChain(chainId);
      res.status(201).json({ result, snapshot: chainEngine.getSnapshot() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Contract deployment failed.' });
    }
  });

  // Automation, Monitoring Alerts, Local Backups/Restore, Tank Sync & DNS Diagnostics
  app.get('/api/v1/admin/automation', requireAdminAuth, (_req: Request, res: Response) => {
    const snap = chainEngine.getSnapshot();
    res.json({
      automationConfig: snap.automationConfig,
      alertLogs: snap.alertLogs,
      lastAutoCheckAt: snap.lastAutoCheckAt,
      lastAutoBackupAt: snap.lastAutoBackupAt,
      totalFundedFeeUsd: snap.totalFundedFeeUsd,
      backups: chainEngine.listBackups(),
    });
  });

  app.patch('/api/v1/admin/automation', requireAdminAuth, (req: Request, res: Response) => {
    try {
      const automationConfig = chainEngine.updateAutomationConfig(req.body || {});
      res.json({ automationConfig, snapshot: chainEngine.getSnapshot() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to save automation settings.' });
    }
  });

  app.post('/api/v1/admin/automation/run', requireAdminAuth, async (req: Request, res: Response) => {
    try {
      const result = await chainEngine.runAutomationCycle({
        force: true,
        triggerBackup: Boolean(req.body?.triggerBackup),
      });
      res.json({ result, backups: chainEngine.listBackups(), snapshot: chainEngine.getSnapshot() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Automation check failed.' });
    }
  });

  app.post('/api/v1/admin/sponsor-tanks/sync', requireAdminAuth, (_req: Request, res: Response) => {
    try {
      const result = chainEngine.syncSponsorTanksToWallets();
      res.json({ result, snapshot: chainEngine.getSnapshot() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Sponsor tank sync failed.' });
    }
  });

  app.get('/api/v1/admin/backups', requireAdminAuth, (_req: Request, res: Response) => {
    res.json({ backups: chainEngine.listBackups() });
  });

  app.post('/api/v1/admin/backups', requireAdminAuth, (_req: Request, res: Response) => {
    try {
      const backup = chainEngine.createLocalBackup('manual');
      res.status(201).json({ backup, backups: chainEngine.listBackups(), snapshot: chainEngine.getSnapshot() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to create local backup.' });
    }
  });

  app.get('/api/v1/admin/backups/:filename', requireAdminAuth, (req: Request, res: Response) => {
    try {
      const filename = String(req.params.filename || '');
      const content = chainEngine.readBackupFile(filename);
      const safeName = path.basename(filename).replace(/[^a-zA-Z0-9._-]/g, '') || 'backup.json';
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
      res.send(content);
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : 'Backup not found.' });
    }
  });

  app.delete('/api/v1/admin/backups/:filename', requireAdminAuth, (req: Request, res: Response) => {
    try {
      chainEngine.deleteBackupFile(String(req.params.filename || ''));
      res.json({ backups: chainEngine.listBackups() });
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : 'Backup not found.' });
    }
  });

  app.post('/api/v1/admin/backups/restore', requireAdminAuth, (req: Request, res: Response) => {
    try {
      const adminPassword = typeof req.body?.adminPassword === 'string' ? req.body.adminPassword.trim() : '';
      if (!verifyPasscodeWithLimit(req, res, adminPassword)) {
        return;
      }
      let payload: unknown = req.body?.backupData;
      if (!payload && typeof req.body?.filename === 'string') {
        payload = JSON.parse(chainEngine.readBackupFile(req.body.filename));
      }
      const result = chainEngine.restoreFromBackupData(payload);
      res.json({ result, backups: chainEngine.listBackups(), snapshot: chainEngine.getSnapshot() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Restore failed.' });
    }
  });

  app.post('/api/v1/admin/diagnostics/dns', requireAdminAuth, async (req: Request, res: Response) => {
    try {
      const mailDomain = typeof req.body?.mailDomain === 'string' ? req.body.mailDomain : null;
      const walletUrl = typeof req.body?.walletUrl === 'string' ? req.body.walletUrl : null;
      const diagnostics = await runDomainDiagnostics({ mailDomain, walletUrl });
      res.json(diagnostics);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'DNS diagnostics failed.' });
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

  app.post('/api/v1/tenants/:tenantId/bind-escrow-onchain', requireAdminAuth, async (req: Request, res: Response) => {
    try {
      const chainId = req.body?.chainId ? Number(req.body.chainId) : undefined;
      const result = await chainEngine.bindEscrowSignerOnChain(String(req.params.tenantId), chainId);
      res.json({ result, snapshot: chainEngine.getSnapshot() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to bind escrow signer on-chain.' });
    }
  });

  app.post('/api/v1/tenants/:tenantId/fund-tank-onchain', requireAdminAuth, async (req: Request, res: Response) => {
    try {
      const chainId = Number(req.body?.chainId || 0);
      const amountNative = Number(req.body?.amountNative || 0);
      const result = await chainEngine.fundRelayerTankOnChain(
        String(req.params.tenantId),
        chainId,
        amountNative
      );
      res.json({ result, snapshot: chainEngine.getSnapshot() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to fund on-chain relayer tank.' });
    }
  });

  app.post('/api/v1/tenants/:tenantId/test-webhook', requireAdminAuth, async (req: Request, res: Response) => {
    try {
      const record = await chainEngine.sendTestWebhook(String(req.params.tenantId));
      res.json({ record, snapshot: chainEngine.getSnapshot() });
    } catch (err) {
      sendErrorResponse(res, err, 400, 'Webhook test failed.');
    }
  });

  app.post('/api/v1/tenants/:tenantId/webhook-secret/reveal', requireAdminAuth, (req: Request, res: Response) => {
    try {
      const adminPassword = typeof req.body?.adminPassword === 'string' ? req.body.adminPassword.trim() : '';
      if (!verifyPasscodeWithLimit(req, res, adminPassword)) {
        return;
      }
      const result = chainEngine.revealTenantWebhookSecret(String(req.params.tenantId));
      res.setHeader('Cache-Control', 'no-store');
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to reveal webhook secret.' });
    }
  });

  app.post('/api/v1/tenants/:tenantId/webhook-secret/rotate', requireAdminAuth, (req: Request, res: Response) => {
    try {
      const adminPassword = typeof req.body?.adminPassword === 'string' ? req.body.adminPassword.trim() : '';
      if (!verifyPasscodeWithLimit(req, res, adminPassword)) {
        return;
      }
      const result = chainEngine.rotateTenantWebhookSecret(String(req.params.tenantId));
      res.setHeader('Cache-Control', 'no-store');
      res.json({ ...result, snapshot: chainEngine.getSnapshot() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to rotate webhook secret.' });
    }
  });

  // Per-Tenant Dedicated SMTP Relay (Admin Only — encrypted at rest)
  app.put('/api/v1/tenants/:tenantId/smtp', requireAdminAuth, (req: Request, res: Response) => {
    try {
      const smtpConfig = chainEngine.updateTenantSmtpConfig(String(req.params.tenantId), req.body || {});
      res.json({ smtpConfig, snapshot: chainEngine.getSnapshot() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to save tenant SMTP settings.' });
    }
  });

  app.delete('/api/v1/tenants/:tenantId/smtp', requireAdminAuth, (req: Request, res: Response) => {
    try {
      chainEngine.deleteTenantSmtpConfig(String(req.params.tenantId));
      res.json({ ok: true, snapshot: chainEngine.getSnapshot() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to remove tenant SMTP settings.' });
    }
  });

  app.post('/api/v1/tenants/:tenantId/smtp/verify', requireAdminAuth, async (req: Request, res: Response) => {
    try {
      const result = await chainEngine.verifyTenantSmtp(String(req.params.tenantId));
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Tenant SMTP verification failed.' });
    }
  });

  app.post('/api/v1/tenants/:tenantId/smtp/test', requireAdminAuth, async (req: Request, res: Response) => {
    try {
      const record = await chainEngine.sendTenantTestMail(
        String(req.params.tenantId),
        String(req.body?.to || '')
      );
      res.json({ record, snapshot: chainEngine.getSnapshot() });
    } catch (err) {
      sendErrorResponse(res, err, 400, 'Tenant test email failed.');
    }
  });

  // API Keys (Admin Only)
  app.post('/api/v1/tenants/:tenantId/api-keys', requireAdminAuth, (req: Request, res: Response) => {
    try {
      const { record, rawSecret } = chainEngine.createApiKey(
        String(req.params.tenantId),
        String(req.body?.label || ''),
        Array.isArray(req.body?.scopes) ? req.body.scopes : []
      );
      res.setHeader('Cache-Control', 'no-store');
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

  app.post('/api/v1/tokens/deploy-onchain', requireAdminAuth, async (req: Request, res: Response) => {
    try {
      const token = await chainEngine.deployTokenViaFeeWallet({
        tenantId: String(req.body?.tenantId || ''),
        chainId: Number(req.body?.chainId || 0),
        name: String(req.body?.name || ''),
        symbol: String(req.body?.symbol || ''),
        decimals: Number(req.body?.decimals || 18),
        initialSupply: Number(req.body?.initialSupply || 0),
        maxSupply: Number(req.body?.maxSupply || 0),
        mintable: Boolean(req.body?.mintable),
      });
      res.status(201).json({ token, snapshot: chainEngine.getSnapshot() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'On-chain token deployment failed.' });
    }
  });

  app.post('/api/v1/tokens/import', requireAdminAuth, async (req: Request, res: Response) => {
    try {
      const token = await chainEngine.importOnChainToken({
        tenantId: String(req.body?.tenantId || ''),
        chainId: Number(req.body?.chainId || 0),
        contractAddress: String(req.body?.contractAddress || ''),
        txHash: typeof req.body?.txHash === 'string' ? req.body.txHash : undefined,
      });
      res.status(201).json({ token, snapshot: chainEngine.getSnapshot() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'On-chain token import failed.' });
    }
  });

  app.post('/api/v1/tokens/:tokenId/sync-onchain', requireAdminAuth, async (req: Request, res: Response) => {
    try {
      const token = await chainEngine.syncTokenOnChain(String(req.params.tokenId));
      res.json({ token, snapshot: chainEngine.getSnapshot() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'On-chain token sync failed.' });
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

  app.post('/api/v1/tokens/:tokenId/admin-action-onchain', requireAdminAuth, async (req: Request, res: Response) => {
    try {
      const { token, result } = await chainEngine.executeLiveTokenAction(
        String(req.params.tokenId),
        req.body || {}
      );
      res.json({ token, result, snapshot: chainEngine.getSnapshot() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'On-chain token action failed.' });
    }
  });

  app.post('/api/v1/tokens/:tokenId/fund-pool-onchain', requireAdminAuth, async (req: Request, res: Response) => {
    try {
      const { token, result } = await chainEngine.fundUniswapPoolViaFeeWallet({
        tokenId: String(req.params.tokenId),
        usdcReserve: Number(req.body?.usdcReserve || 0),
        tokenReserve: Number(req.body?.tokenReserve || 0),
        feeTierBps: Number(req.body?.feeTierBps || 3000) as 500 | 3000 | 10000,
      });
      res.json({ token, result, snapshot: chainEngine.getSnapshot() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'On-chain Uniswap V3 pool funding failed.' });
    }
  });

  // Universal Chain-Agnostic Omnichain Hub & Satellite Routes (LayerZero OFT / Chainlink CCIP / Hybrid)
  app.get('/api/v1/omnichain/profiles', (_req: Request, res: Response) => {
    res.json({ profiles: chainEngine.getOmnichainProfiles() });
  });

  app.post('/api/v1/omnichain/clusters', requireAdminAuth, async (req: Request, res: Response) => {
    try {
      const { cluster, audit } = await chainEngine.createOmnichainCluster({
        homeTokenId: String(req.body?.homeTokenId || ''),
        framework: req.body?.framework,
        maxSingleTransfer: req.body?.maxSingleTransfer !== undefined ? Number(req.body.maxSingleTransfer) : undefined,
        defaultDailyCap: req.body?.defaultDailyCap !== undefined ? Number(req.body.defaultDailyCap) : undefined,
        domainId: req.body?.domainId !== undefined ? Number(req.body.domainId) : undefined,
        ccipSelector: typeof req.body?.ccipSelector === 'string' ? req.body.ccipSelector : undefined,
        messagingEndpoint: typeof req.body?.messagingEndpoint === 'string' ? req.body.messagingEndpoint : undefined,
        deployOnChain: Boolean(req.body?.deployOnChain),
      });
      res.status(201).json({ cluster, audit, snapshot: chainEngine.getSnapshot() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to initialize Home Chain Lockbox.' });
    }
  });

  app.post('/api/v1/omnichain/clusters/:clusterId/expand', requireAdminAuth, async (req: Request, res: Response) => {
    try {
      const { cluster, audit } = await chainEngine.expandOmnichainToChain({
        clusterId: String(req.params.clusterId),
        chainId: Number(req.body?.chainId || 0),
        dailyCap: req.body?.dailyCap !== undefined ? Number(req.body.dailyCap) : undefined,
        domainId: req.body?.domainId !== undefined ? Number(req.body.domainId) : undefined,
        ccipSelector: typeof req.body?.ccipSelector === 'string' ? req.body.ccipSelector : undefined,
        messagingEndpoint: typeof req.body?.messagingEndpoint === 'string' ? req.body.messagingEndpoint : undefined,
        deployOnChain: Boolean(req.body?.deployOnChain),
      });
      res.status(201).json({ cluster, audit, snapshot: chainEngine.getSnapshot() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Chain expansion failed.' });
    }
  });

  app.patch('/api/v1/omnichain/clusters/:clusterId/chains/:chainId', requireAdminAuth, (req: Request, res: Response) => {
    try {
      const { cluster, audit } = chainEngine.updateOmnichainDeployment({
        clusterId: String(req.params.clusterId),
        chainId: Number(req.params.chainId),
        dailyCap: req.body?.dailyCap !== undefined ? Number(req.body.dailyCap) : undefined,
        domainId: req.body?.domainId !== undefined ? Number(req.body.domainId) : undefined,
        ccipSelector: typeof req.body?.ccipSelector === 'string' ? req.body.ccipSelector : undefined,
        messagingEndpoint: typeof req.body?.messagingEndpoint === 'string' ? req.body.messagingEndpoint : undefined,
        status: req.body?.status,
        maxSingleTransfer: req.body?.maxSingleTransfer !== undefined ? Number(req.body.maxSingleTransfer) : undefined,
        defaultDailyCap: req.body?.defaultDailyCap !== undefined ? Number(req.body.defaultDailyCap) : undefined,
        framework: req.body?.framework,
      });
      res.json({ cluster, audit, snapshot: chainEngine.getSnapshot() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to update omnichain route.' });
    }
  });

  app.post('/api/v1/omnichain/clusters/:clusterId/bridge', requireAdminAuth, (req: Request, res: Response) => {
    try {
      const { transfer, cluster, audit } = chainEngine.executeOmnichainTransfer({
        clusterId: String(req.params.clusterId),
        srcChainId: Number(req.body?.srcChainId || 0),
        dstChainId: Number(req.body?.dstChainId || 0),
        amount: Number(req.body?.amount || 0),
        recipient: String(req.body?.recipient || ''),
      });
      res.status(201).json({ transfer, cluster, audit, snapshot: chainEngine.getSnapshot() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Cross-chain transfer blocked.' });
    }
  });

  app.post('/api/v1/omnichain/clusters/:clusterId/wire-peers', requireAdminAuth, async (req: Request, res: Response) => {
    try {
      const { cluster, results, audit } = await chainEngine.wireOmnichainPeersOnChain(
        String(req.params.clusterId)
      );
      res.json({ cluster, results, audit, snapshot: chainEngine.getSnapshot() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Peer wiring failed.' });
    }
  });

  app.post('/api/v1/omnichain/clusters/:clusterId/sync-onchain', requireAdminAuth, async (req: Request, res: Response) => {
    try {
      const { cluster, sync, audit } = await chainEngine.syncOmnichainOnChain(
        String(req.params.clusterId)
      );
      res.json({ cluster, sync, audit, snapshot: chainEngine.getSnapshot() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'On-chain supply sync failed.' });
    }
  });

  app.get('/api/v1/omnichain/clusters/:clusterId/audit', requireAdminAuth, (req: Request, res: Response) => {
    try {
      res.json(chainEngine.auditOmnichainSupply(String(req.params.clusterId)));
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : 'Omnichain cluster not found.' });
    }
  });

  app.get('/api/v1/omnichain/clusters/:clusterId/wiring-manifest', requireAdminAuth, (req: Request, res: Response) => {
    try {
      res.json(chainEngine.buildOmnichainWiringManifest(String(req.params.clusterId)));
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : 'Omnichain cluster not found.' });
    }
  });

  const otpRequestTracker = new Map<string, { count: number; resetAt: number }>();
  const challengeRequestTracker = new Map<string, { count: number; resetAt: number }>();
  const walletAuthFailures = new Map<string, { count: number; resetAt: number }>();
  const resolveWebAuthnContext = (req: Request): { rpId: string; allowedOrigins: string[] } => {
    const rawHost = String(
      (req.headers['x-forwarded-host'] as string | undefined) || req.headers.host || 'localhost'
    )
      .split(',')[0]
      .trim();
    const rpId = rawHost.split(':')[0].toLowerCase() || 'localhost';
    const proto = String(
      (req.headers['x-forwarded-proto'] as string | undefined) || req.protocol || 'https'
    )
      .split(',')[0]
      .trim()
      .toLowerCase();
    const origins = new Set<string>([`${proto}://${rawHost}`, `https://${rawHost}`, `http://${rawHost}`]);
    const originHeader = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
    if (originHeader) {
      try {
        const parsed = new URL(originHeader);
        if (parsed.hostname.toLowerCase() === rpId) {
          origins.add(parsed.origin);
        }
      } catch {
        // Ignore malformed Origin header
      }
    }
    return { rpId, allowedOrigins: Array.from(origins) };
  };

  // Non-Custodial Wallet Auth (Email OTP via SMTP, WebAuthn Passkey, EIP-191 Browser Wallet, or Partner API Key)
  app.post('/api/v1/wallet/request-otp', async (req: Request, res: Response) => {
    try {
      const tenantId = String(req.body?.tenantId || '').trim();
      const email = String(req.body?.email || '').trim().toLowerCase();
      const rateKey = `${req.ip || 'unknown'}:${tenantId}:${email}`;
      const now = Date.now();
      const entry = otpRequestTracker.get(rateKey);
      if (entry && entry.resetAt > now && entry.count >= 5) {
        const retryAfterSeconds = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
        res.setHeader('Retry-After', String(retryAfterSeconds));
        res.status(429).json({
          error: `Too many OTP requests. Please wait ${retryAfterSeconds}s before trying again.`,
          retryAfterSeconds,
          code: 'OTP_IP_RATE_LIMIT',
        });
        return;
      }
      const result = await chainEngine.requestWalletOtp(tenantId, email);
      otpRequestTracker.set(rateKey, {
        count: entry && entry.resetAt > now ? entry.count + 1 : 1,
        resetAt: entry && entry.resetAt > now ? entry.resetAt : now + 15 * 60 * 1000,
      });
      res.json(result);
    } catch (err) {
      sendErrorResponse(res, err, 400, 'Failed to send verification code.');
    }
  });

  app.post('/api/v1/wallet/challenge', (req: Request, res: Response) => {
    try {
      const now = Date.now();
      const ipKey = req.ip || 'unknown';
      const cEntry = challengeRequestTracker.get(ipKey);
      if (cEntry && cEntry.resetAt > now && cEntry.count >= 25) {
        const retryAfterSeconds = Math.max(1, Math.ceil((cEntry.resetAt - now) / 1000));
        res.setHeader('Retry-After', String(retryAfterSeconds));
        res.status(429).json({
          error: `Too many challenge requests. Try again in ${retryAfterSeconds}s.`,
          retryAfterSeconds,
          code: 'CHALLENGE_RATE_LIMIT',
        });
        return;
      }
      challengeRequestTracker.set(ipKey, {
        count: cEntry && cEntry.resetAt > now ? cEntry.count + 1 : 1,
        resetAt: cEntry && cEntry.resetAt > now ? cEntry.resetAt : now + 5 * 60 * 1000,
      });

      const purposeRaw = String(req.body?.purpose || '');
      if (purposeRaw !== 'browser-wallet' && purposeRaw !== 'passkey-auth') {
        res.status(400).json({ error: 'Invalid authentication challenge purpose.' });
        return;
      }
      const { rpId, allowedOrigins } = resolveWebAuthnContext(req);
      const challenge = chainEngine.createWalletAuthChallenge({
        tenantId: String(req.body?.tenantId || ''),
        email: String(req.body?.email || ''),
        purpose: purposeRaw,
        rpId,
        allowedOrigins,
        ownerEoa: typeof req.body?.ownerEoa === 'string' ? req.body.ownerEoa : undefined,
        chainId: req.body?.chainId ? Number(req.body.chainId) : undefined,
      });
      res.setHeader('Cache-Control', 'no-store');
      res.json(challenge);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to issue challenge.' });
    }
  });

  app.get('/api/v1/wallet/passkeys', (req: Request, res: Response) => {
    const tenantId = String(req.query.tenantId || '');
    const email = String(req.query.email || '');
    if (!hasWalletAccess(req, tenantId, email)) {
      res.status(401).json({ error: 'Wallet session or admin authorization required.' });
      return;
    }
    res.json({ passkeys: chainEngine.getPasskeysForAccount(tenantId, email) });
  });

  app.post('/api/v1/wallet/passkey/register-options', (req: Request, res: Response) => {
    try {
      const tenantId = String(req.body?.tenantId || '');
      const email = String(req.body?.email || '');
      if (!hasWalletAccess(req, tenantId, email)) {
        res.status(401).json({ error: 'Sign in to your wallet before adding a passkey.' });
        return;
      }
      const { rpId, allowedOrigins } = resolveWebAuthnContext(req);
      const options = chainEngine.createWalletAuthChallenge({
        tenantId,
        email,
        purpose: 'passkey-register',
        rpId,
        allowedOrigins,
      });
      res.setHeader('Cache-Control', 'no-store');
      res.json(options);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to prepare passkey registration.' });
    }
  });

  app.post('/api/v1/wallet/passkey/register', (req: Request, res: Response) => {
    try {
      const tenantId = String(req.body?.tenantId || '');
      const email = String(req.body?.email || '');
      if (!hasWalletAccess(req, tenantId, email)) {
        res.status(401).json({ error: 'Sign in to your wallet before adding a passkey.' });
        return;
      }
      const passkey = chainEngine.registerWalletPasskey({
        tenantId,
        email,
        challengeId: String(req.body?.challengeId || ''),
        credentialId: String(req.body?.credentialId || ''),
        clientDataJSON: String(req.body?.clientDataJSON || ''),
        attestationObject: String(req.body?.attestationObject || ''),
        label: typeof req.body?.label === 'string' ? req.body.label : undefined,
      });
      res.status(201).json({
        passkey,
        passkeys: chainEngine.getPasskeysForAccount(tenantId, email),
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Passkey registration failed.' });
    }
  });

  app.delete('/api/v1/wallet/passkeys/:id', (req: Request, res: Response) => {
    try {
      const tenantId = String(req.query.tenantId || req.body?.tenantId || '');
      const email = String(req.query.email || req.body?.email || '');
      if (!hasWalletAccess(req, tenantId, email)) {
        res.status(401).json({ error: 'Wallet session or admin authorization required.' });
        return;
      }
      chainEngine.deleteWalletPasskey(tenantId, email, String(req.params.id || ''));
      res.json({ passkeys: chainEngine.getPasskeysForAccount(tenantId, email) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to remove passkey.' });
    }
  });

  app.post('/api/v1/wallet/auth', async (req: Request, res: Response) => {
    const tenantId = String(req.body?.tenantId || '').trim();
    const email = String(req.body?.email || '').trim().toLowerCase();
    const authFailKey = `${req.ip || 'unknown'}:${tenantId}:${email}`;
    const now = Date.now();
    const failEntry = walletAuthFailures.get(authFailKey);
    if (failEntry && failEntry.resetAt > now && failEntry.count >= 10) {
      const retryAfterSeconds = Math.max(1, Math.ceil((failEntry.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSeconds));
      res.status(429).json({
        error: `Too many failed sign-in attempts. Please wait ${retryAfterSeconds}s before trying again.`,
        retryAfterSeconds,
        code: 'WALLET_AUTH_RATE_LIMIT',
      });
      return;
    }

    try {
      const authHeader = req.headers.authorization || '';
      const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      // Only a real server-to-server Partner API Key (wallet:auth scope) belonging to THIS tenant may bypass end-user proof.
      // Browser Admin session tokens must NEVER silently bypass OTP / Passkey / Wallet signature checks.
      const partnerTenant = token ? chainEngine.verifyTenantApiKey(token, 'wallet:auth') : null;
      const trustedPartnerApiCall = Boolean(partnerTenant && partnerTenant.id === tenantId);

      const hostHeader = (req.headers['x-forwarded-host'] as string | undefined) || req.headers.host;
      const matched = chainEngine.resolveTenantByHost(hostHeader);

      const wallet = chainEngine.authenticateWallet({
        ...(req.body || {}),
        trustedPartnerApiCall,
      });
      walletAuthFailures.delete(authFailKey);
      const walletToken = issueWalletSessionToken(wallet.tenantId, wallet.email);
      const portfolio = await chainEngine.syncUserPortfolio({
        tenantId: wallet.tenantId,
        email: wallet.email,
        syncOnChain: false,
      });
      res.setHeader('Cache-Control', 'no-store');
      res.json({
        wallet,
        walletToken,
        portfolio,
        portal: chainEngine.getPublicPortalSnapshot(matched?.id || null),
      });
    } catch (err) {
      const failNow = Date.now();
      const cur = walletAuthFailures.get(authFailKey);
      walletAuthFailures.set(authFailKey, {
        count: cur && cur.resetAt > failNow ? cur.count + 1 : 1,
        resetAt: cur && cur.resetAt > failNow ? cur.resetAt : failNow + 15 * 60 * 1000,
      });
      res.status(401).json({ error: err instanceof Error ? err.message : 'Wallet authentication failed.' });
    }
  });

  app.get('/api/v1/wallet/session', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const walletToken = String(req.headers['x-wallet-token'] || '').trim();
    if (!walletToken) {
      res.json({ authenticated: false });
      return;
    }
    const sess = activeWalletSessions.get(walletToken);
    const now = Date.now();
    if (!sess || sess.expiresAt < now) {
      if (sess) activeWalletSessions.delete(walletToken);
      res.json({ authenticated: false });
      return;
    }
    try {
      sess.expiresAt = now + SESSION_TTL_MS;
      const hostHeader = (req.headers['x-forwarded-host'] as string | undefined) || req.headers.host;
      const matched = chainEngine.resolveTenantByHost(hostHeader);
      const portfolio = await chainEngine.syncUserPortfolio({
        tenantId: sess.tenantId,
        email: sess.email,
        syncOnChain: false,
      });
      const preferredWalletId = typeof req.query.walletId === 'string' ? req.query.walletId.trim() : '';
      const wallet =
        (preferredWalletId ? portfolio.wallets.find((w) => w.id === preferredWalletId) : undefined) ||
        portfolio.wallets[0];
      if (!wallet) {
        activeWalletSessions.delete(walletToken);
        res.json({ authenticated: false });
        return;
      }
      res.json({
        authenticated: true,
        wallet,
        portfolio,
        portal: chainEngine.getPublicPortalSnapshot(matched?.id || null),
      });
    } catch {
      res.json({ authenticated: false });
    }
  });

  app.post('/api/v1/wallet/logout', (req: Request, res: Response) => {
    const walletToken = String(req.headers['x-wallet-token'] || '').trim();
    if (walletToken) activeWalletSessions.delete(walletToken);
    res.json({ ok: true });
  });

  app.post('/api/v1/admin/wallets/provision', requireAdminAuth, async (req: Request, res: Response) => {
    try {
      const wallet = chainEngine.adminProvisionWallet({
        tenantId: String(req.body?.tenantId || ''),
        email: String(req.body?.email || ''),
        authMethod: req.body?.authMethod || 'email',
        chainId: req.body?.chainId ? Number(req.body.chainId) : undefined,
        ownerEoa: typeof req.body?.ownerEoa === 'string' ? req.body.ownerEoa : undefined,
      });
      const portfolio = await chainEngine.syncUserPortfolio({
        tenantId: wallet.tenantId,
        email: wallet.email,
        syncOnChain: false,
      });
      res.status(201).json({
        wallet,
        portfolio,
        snapshot: chainEngine.getSnapshot(),
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Wallet provisioning failed.' });
    }
  });

  app.post('/api/v1/wallet/portfolio', async (req: Request, res: Response) => {
    try {
      const tenantId = String(req.body?.tenantId || '');
      const email = String(req.body?.email || '');
      if (!hasWalletAccess(req, tenantId, email, 'token:read')) {
        res.status(401).json({ error: 'Wallet session or admin authorization required.' });
        return;
      }
      const hostHeader = (req.headers['x-forwarded-host'] as string | undefined) || req.headers.host;
      const matched = chainEngine.resolveTenantByHost(hostHeader);
      const authHeader = req.headers.authorization || '';
      const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';

      const portfolio = await chainEngine.syncUserPortfolio({
        tenantId,
        email,
        syncOnChain: req.body?.syncOnChain !== false,
      });
      res.json({
        portfolio,
        portal: chainEngine.getPublicPortalSnapshot(matched?.id || null),
        ...(isValidAdminToken(token) ? { snapshot: chainEngine.getSnapshot() } : {}),
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Portfolio sync failed.' });
    }
  });

  app.post('/api/v1/wallet/activate-chain', async (req: Request, res: Response) => {
    try {
      const tenantId = String(req.body?.tenantId || '');
      const email = String(req.body?.email || '');
      if (!hasWalletAccess(req, tenantId, email)) {
        res.status(401).json({ error: 'Wallet session or admin authorization required.' });
        return;
      }
      const hostHeader = (req.headers['x-forwarded-host'] as string | undefined) || req.headers.host;
      const matched = chainEngine.resolveTenantByHost(hostHeader);
      const wallet = chainEngine.activateWalletChain({
        tenantId,
        email,
        chainId: Number(req.body?.chainId || 0),
      });
      const portfolio = await chainEngine.syncUserPortfolio({
        tenantId: wallet.tenantId,
        email: wallet.email,
        syncOnChain: true,
      });
      res.status(201).json({
        wallet,
        portfolio,
        portal: chainEngine.getPublicPortalSnapshot(matched?.id || null),
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to activate network wallet.' });
    }
  });

  app.patch('/api/v1/wallet/preferences', async (req: Request, res: Response) => {
    try {
      const tenantId = String(req.body?.tenantId || '');
      const email = String(req.body?.email || '');
      if (!hasWalletAccess(req, tenantId, email)) {
        res.status(401).json({ error: 'Wallet session or admin authorization required.' });
        return;
      }
      const preferences = chainEngine.updateWalletPreferences(tenantId, email, {
        emailReceiptsEnabled: req.body?.emailReceiptsEnabled,
        preferredChainId: req.body?.preferredChainId,
        displayLabel: req.body?.displayLabel,
      });
      const portfolio = await chainEngine.syncUserPortfolio({
        tenantId,
        email,
        syncOnChain: false,
      });
      res.json({ preferences, portfolio });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to save wallet preferences.' });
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
      const walletId = String(req.body?.walletId || '');
      const targetWallet = chainEngine.getWalletById(walletId);
      if (!targetWallet) {
        res.status(404).json({ error: 'Wallet not found.' });
        return;
      }
      if (!hasWalletAccess(req, targetWallet.tenantId, targetWallet.email)) {
        res.status(401).json({ error: 'Wallet session or admin authorization required.' });
        return;
      }
      const hostHeader = (req.headers['x-forwarded-host'] as string | undefined) || req.headers.host;
      const matched = chainEngine.resolveTenantByHost(hostHeader);
      const result = await chainEngine.syncWalletBalances(walletId);
      const portfolio = await chainEngine.syncUserPortfolio({
        tenantId: result.wallet.tenantId,
        email: result.wallet.email,
        syncOnChain: false,
      });
      res.json({ ...result, portfolio, portal: chainEngine.getPublicPortalSnapshot(matched?.id || null) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'On-chain balance sync failed.' });
    }
  });

  app.post('/api/v1/admin/wallets/credit', requireAdminAuth, (req: Request, res: Response) => {
    try {
      const wallet = chainEngine.adminCreditWallet(
        String(req.body?.walletId || ''),
        Number(req.body?.usdcDelta || 0),
        req.body?.tokenId ? String(req.body.tokenId) : undefined,
        req.body?.tokenDelta ? Number(req.body.tokenDelta) : undefined
      );
      res.json({ wallet, snapshot: chainEngine.getSnapshot() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Treasury credit failed.' });
    }
  });

  app.post('/api/v1/wallet/gasless-swap', (req: Request, res: Response) => {
    try {
      const walletId = String(req.body?.walletId || '');
      const targetWallet = chainEngine.getWalletById(walletId);
      if (!targetWallet) {
        res.status(404).json({ error: 'Wallet not found.' });
        return;
      }
      if (!hasWalletAccess(req, targetWallet.tenantId, targetWallet.email, 'gasless:swap')) {
        res.status(401).json({ error: 'Wallet session or admin authorization required.' });
        return;
      }
      const hostHeader = (req.headers['x-forwarded-host'] as string | undefined) || req.headers.host;
      const matched = chainEngine.resolveTenantByHost(hostHeader);
      const result = chainEngine.gaslessSwap(req.body || {});
      const authHeader = req.headers.authorization || '';
      const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      const portfolio = chainEngine.buildUserPortfolio(result.wallet.tenantId, result.wallet.email);
      res.json({
        ...result,
        portfolio,
        portal: chainEngine.getPublicPortalSnapshot(matched?.id || null),
        ...(isValidAdminToken(token) ? { snapshot: chainEngine.getSnapshot() } : {}),
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Fee-sponsored swap failed.' });
    }
  });

  app.post('/api/v1/wallet/gasless-transfer', (req: Request, res: Response) => {
    try {
      const walletId = String(req.body?.walletId || '');
      const targetWallet = chainEngine.getWalletById(walletId);
      if (!targetWallet) {
        res.status(404).json({ error: 'Wallet not found.' });
        return;
      }
      if (!hasWalletAccess(req, targetWallet.tenantId, targetWallet.email, 'gasless:swap')) {
        res.status(401).json({ error: 'Wallet session or admin authorization required.' });
        return;
      }
      const hostHeader = (req.headers['x-forwarded-host'] as string | undefined) || req.headers.host;
      const matched = chainEngine.resolveTenantByHost(hostHeader);
      const result = chainEngine.gaslessTransfer(req.body || {});
      const authHeader = req.headers.authorization || '';
      const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      const portfolio = chainEngine.buildUserPortfolio(result.wallet.tenantId, result.wallet.email);
      res.json({
        ...result,
        portfolio,
        portal: chainEngine.getPublicPortalSnapshot(matched?.id || null),
        ...(isValidAdminToken(token) ? { snapshot: chainEngine.getSnapshot() } : {}),
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Fee-sponsored transfer failed.' });
    }
  });

  // Modular Escrow & EIP-712 / TIP-712 Settlement Router (Admin or Scoped API Key)
  app.get('/api/v1/escrows', requireAdminOrPartnerScope('escrow:settle'), (req: PartnerScopedRequest, res: Response) => {
    const allEscrows = chainEngine.getSnapshot().escrows;
    const escrows = req.partnerTenantId
      ? allEscrows.filter((e) => e.tenantId === req.partnerTenantId)
      : allEscrows;
    res.json({ escrows });
  });

  app.post('/api/v1/escrows/lock', requireAdminOrPartnerScope('escrow:settle'), (req: PartnerScopedRequest, res: Response) => {
    try {
      const requestedTenantId = String(req.body?.tenantId || '');
      if (req.partnerTenantId && requestedTenantId !== req.partnerTenantId) {
        res.status(403).json({ error: 'API key is not authorized for this tenant.' });
        return;
      }
      const escrow = chainEngine.lockEscrow(req.body || {});
      res.status(201).json({
        escrow,
        ...(req.partnerTenantId ? {} : { snapshot: chainEngine.getSnapshot() }),
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Escrow lock failed.' });
    }
  });

  app.post('/api/v1/escrows/settle', requireAdminOrPartnerScope('escrow:settle'), async (req: PartnerScopedRequest, res: Response) => {
    try {
      const escrowId = String(req.body?.escrowId || '');
      if (req.partnerTenantId) {
        const target = chainEngine
          .getSnapshot()
          .escrows.find((e) => e.id === escrowId || e.escrowIdBytes32 === escrowId);
        if (target && target.tenantId !== req.partnerTenantId) {
          res.status(403).json({ error: 'API key is not authorized for this escrow tenant.' });
          return;
        }
      }
      const result = await chainEngine.settleEscrow(req.body || {});
      res.json({
        ...result,
        ...(req.partnerTenantId ? {} : { snapshot: chainEngine.getSnapshot() }),
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Escrow settlement failed.' });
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
    app.use((req: Request, res: Response, next: NextFunction) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        next();
        return;
      }
      if (req.path.startsWith('/api/')) {
        res.status(404).json({ error: 'API route not found' });
        return;
      }
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`ArzRail engine listening on http://0.0.0.0:${PORT}`);
  });

  // Non-blocking background automation loop (balance checks, low-gas SMTP alerts, scheduled backups)
  let automationRunning = false;
  const automationTimer = setInterval(async () => {
    if (automationRunning) return;
    const snap = chainEngine.getSnapshot();
    const cfg = snap.automationConfig;
    if (!cfg?.enabled) return;
    const intervalMs = Math.max(5, cfg.balanceCheckIntervalMinutes || 30) * 60 * 1000;
    const lastMs = snap.lastAutoCheckAt ? new Date(snap.lastAutoCheckAt).getTime() : 0;
    if (Date.now() - lastMs < intervalMs) return;
    automationRunning = true;
    try {
      await chainEngine.runAutomationCycle();
    } catch {
      // Errors are logged inside alertLogs
    } finally {
      automationRunning = false;
    }
  }, 60 * 1000);
  automationTimer.unref();

  const sessionCleanupTimer = setInterval(() => {
    const now = Date.now();
    for (const [k, s] of activeAdminSessions.entries()) {
      if (s.expiresAt < now) activeAdminSessions.delete(k);
    }
    for (const [k, s] of activeWalletSessions.entries()) {
      if (s.expiresAt < now) activeWalletSessions.delete(k);
    }
    for (const [k, v] of adminPasscodeFailures.entries()) {
      if (v.resetAt <= now) adminPasscodeFailures.delete(k);
    }
    for (const [k, v] of otpRequestTracker.entries()) {
      if (v.resetAt <= now) otpRequestTracker.delete(k);
    }
    for (const [k, v] of challengeRequestTracker.entries()) {
      if (v.resetAt <= now) challengeRequestTracker.delete(k);
    }
    for (const [k, v] of walletAuthFailures.entries()) {
      if (v.resetAt <= now) walletAuthFailures.delete(k);
    }
    chainEngine.pruneTransientMaps(now);
  }, 5 * 60 * 1000);
  sessionCleanupTimer.unref();

  const stop = () => {
    clearInterval(automationTimer);
    clearInterval(sessionCleanupTimer);
    server.close();
  };
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
}

startServer().catch((err) => {
  console.error('Failed to start ArzRail server:', err);
  process.exit(1);
});
