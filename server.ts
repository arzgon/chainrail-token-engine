import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import express, { type Request, type Response } from 'express';
import { createServer as createViteServer } from 'vite';
import { chainEngine } from './server/chainEngine.ts';

dotenv.config();

const PORT = 3000;
const CONTRACTS_DIR = path.resolve(process.cwd(), 'contracts');
const ALLOWED_CONTRACTS = new Set([
  'ChainRailERC20.sol',
  'MultiTokenFactory.sol',
  'EscrowSettlementRouter.sol',
  'IChainAdapter.sol',
]);

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '1mb' }));

  // Health & Platform Snapshot
  app.get('/api/v1/health', (_req: Request, res: Response) => {
    res.json({
      status: 'ok',
      engine: 'ChainRail Multi-Chain Token & Wallet Infrastructure',
      escrowSignerAddress: chainEngine.getSnapshot().escrowSignerAddress,
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/api/v1/state', (_req: Request, res: Response) => {
    res.json(chainEngine.getSnapshot());
  });

  // Chain Adapters (Pluggable EVM Chains)
  app.get('/api/v1/chains', (_req: Request, res: Response) => {
    res.json({ chains: chainEngine.getSnapshot().chains });
  });

  app.post('/api/v1/chains', (req: Request, res: Response) => {
    try {
      const adapter = chainEngine.plugChain(req.body || {});
      res.status(201).json({ adapter, snapshot: chainEngine.getSnapshot() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to plug chain adapter.' });
    }
  });

  app.patch('/api/v1/chains/:chainId/status', (req: Request, res: Response) => {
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

  // Tenants & White-Label Branding + Paymaster Policies
  app.get('/api/v1/tenants', (_req: Request, res: Response) => {
    res.json({ tenants: chainEngine.getSnapshot().tenants });
  });

  app.post('/api/v1/tenants', (req: Request, res: Response) => {
    try {
      const tenant = chainEngine.createTenant(req.body || {});
      res.status(201).json({ tenant, snapshot: chainEngine.getSnapshot() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to create tenant.' });
    }
  });

  app.patch('/api/v1/tenants/:tenantId', (req: Request, res: Response) => {
    try {
      const tenant = chainEngine.updateTenant(String(req.params.tenantId), req.body || {});
      res.json({ tenant, snapshot: chainEngine.getSnapshot() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to update tenant.' });
    }
  });

  // API Keys
  app.post('/api/v1/tenants/:tenantId/api-keys', (req: Request, res: Response) => {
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

  app.delete('/api/v1/api-keys/:keyId', (req: Request, res: Response) => {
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

  app.post('/api/v1/tokens/deploy', (req: Request, res: Response) => {
    try {
      const token = chainEngine.deployToken(req.body || {});
      res.status(201).json({ token, snapshot: chainEngine.getSnapshot() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Token deployment failed.' });
    }
  });

  app.post('/api/v1/tokens/:tokenId/action', (req: Request, res: Response) => {
    try {
      const token = chainEngine.tokenAdminAction(String(req.params.tokenId), req.body || {});
      res.json({ token, snapshot: chainEngine.getSnapshot() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Token action failed.' });
    }
  });

  // Non-Custodial ERC-4337 Wallet & Gasless Engine
  app.post('/api/v1/wallet/auth', (req: Request, res: Response) => {
    try {
      const wallet = chainEngine.authenticateWallet(req.body || {});
      res.json({ wallet, snapshot: chainEngine.getSnapshot() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Wallet auth failed.' });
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

  app.post('/api/v1/wallet/gasless-swap', (req: Request, res: Response) => {
    try {
      const result = chainEngine.gaslessSwap(req.body || {});
      res.json({ ...result, snapshot: chainEngine.getSnapshot() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Gasless swap failed.' });
    }
  });

  app.post('/api/v1/wallet/gasless-transfer', (req: Request, res: Response) => {
    try {
      const result = chainEngine.gaslessTransfer(req.body || {});
      res.json({ ...result, snapshot: chainEngine.getSnapshot() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Gasless transfer failed.' });
    }
  });

  // Modular Escrow & EIP-712 Settlement Router
  app.get('/api/v1/escrows', (_req: Request, res: Response) => {
    res.json({ escrows: chainEngine.getSnapshot().escrows });
  });

  app.post('/api/v1/escrows/lock', (req: Request, res: Response) => {
    try {
      const escrow = chainEngine.lockEscrow(req.body || {});
      res.status(201).json({ escrow, snapshot: chainEngine.getSnapshot() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Escrow lock failed.' });
    }
  });

  app.post('/api/v1/escrows/settle', async (req: Request, res: Response) => {
    try {
      const result = await chainEngine.settleEscrow(req.body || {});
      res.json({ ...result, snapshot: chainEngine.getSnapshot() });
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
    app.get('/{*splat}', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`ChainRail engine listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start ChainRail server:', err);
  process.exit(1);
});
