import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export interface EncryptedSecret {
  v: 1;
  iv: string;
  tag: string;
  data: string;
}

const VAULT_KEY_FILE = path.resolve(process.cwd(), 'data/.vault-key');

let cachedMasterKey: Buffer | null = null;

function resolveMasterKey(): Buffer {
  const envKey = process.env.SETTINGS_ENCRYPTION_KEY?.trim();
  if (envKey && envKey.length > 0) {
    return crypto.createHash('sha256').update(`arzrail-vault-env:${envKey}`).digest();
  }

  if (cachedMasterKey) {
    return cachedMasterKey;
  }

  const dir = path.dirname(VAULT_KEY_FILE);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }

  if (fs.existsSync(VAULT_KEY_FILE)) {
    const hex = fs.readFileSync(VAULT_KEY_FILE, 'utf8').trim();
    if (/^[0-9a-fA-F]{64}$/.test(hex)) {
      cachedMasterKey = Buffer.from(hex, 'hex');
      return cachedMasterKey;
    }
  }

  const generated = crypto.randomBytes(32);
  fs.writeFileSync(VAULT_KEY_FILE, generated.toString('hex'), { mode: 0o600, encoding: 'utf8' });
  cachedMasterKey = generated;
  return cachedMasterKey;
}

export function isEncryptionKeyViaEnv(): boolean {
  return Boolean(process.env.SETTINGS_ENCRYPTION_KEY && process.env.SETTINGS_ENCRYPTION_KEY.trim().length > 0);
}

export function encryptSecret(plaintext: string): EncryptedSecret {
  const key = resolveMasterKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    v: 1,
    iv: iv.toString('hex'),
    tag: tag.toString('hex'),
    data: encrypted.toString('hex'),
  };
}

export function decryptSecret(payload: EncryptedSecret): string {
  if (!payload || payload.v !== 1 || !payload.iv || !payload.tag || !payload.data) {
    throw new Error('Invalid encrypted vault record.');
  }
  const key = resolveMasterKey();
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(payload.iv, 'hex'));
  decipher.setAuthTag(Buffer.from(payload.tag, 'hex'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(payload.data, 'hex')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}
