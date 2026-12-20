import crypto from 'node:crypto';
import nodemailer from 'nodemailer';
import type { MailDeliveryRecord, SmtpPublicConfig, TenantMailPolicy } from '../src/types.ts';
import { decryptSecret, encryptSecret, type EncryptedSecret } from './keyVault.ts';

export interface StoredSmtpConfig {
  enabled: boolean;
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass?: string;
  encryptedPass?: EncryptedSecret;
  passCleared?: boolean;
  fromName: string;
  fromEmail: string;
  replyToEmail?: string;
  rejectUnauthorized: boolean;
}

function stripHeaderControls(value: string): string {
  return value.replace(/[\r\n]+/g, ' ').trim();
}

function safeHexColor(color?: string): string {
  const c = (color || '').trim();
  return /^#[0-9a-fA-F]{3,8}$/.test(c) ? c : '#0f172a';
}

function readStoredPassword(stored: StoredSmtpConfig | null): string {
  if (!stored || stored.passCleared) return '';
  if (stored.encryptedPass) {
    try {
      return decryptSecret(stored.encryptedPass);
    } catch {
      return '';
    }
  }
  return stored.pass || '';
}

export function buildStoredSmtpWithEncryptedPass(
  current: StoredSmtpConfig | null,
  input: Partial<StoredSmtpConfig> & { pass?: string; clearPassword?: boolean },
  fallbackDefaults?: StoredSmtpConfig
): StoredSmtpConfig {
  const base = current || fallbackDefaults || getEnvSmtpDefaults();
  const clearPassword = Boolean(input.clearPassword);
  const hasNewPass = typeof input.pass === 'string' && input.pass.length > 0;

  let encryptedPass: EncryptedSecret | undefined = undefined;
  let passCleared = false;

  if (clearPassword) {
    encryptedPass = undefined;
    passCleared = true;
  } else if (hasNewPass) {
    encryptedPass = encryptSecret(input.pass!);
    passCleared = false;
  } else if (current?.encryptedPass) {
    encryptedPass = current.encryptedPass;
    passCleared = Boolean(current.passCleared);
  } else if (current?.pass && !current.passCleared) {
    // Transparently upgrade legacy plaintext password to AES-256-GCM encrypted vault record
    encryptedPass = encryptSecret(current.pass);
    passCleared = false;
  } else if (current?.passCleared) {
    passCleared = true;
  }

  return {
    enabled: input.enabled !== undefined ? Boolean(input.enabled) : base.enabled,
    host: input.host !== undefined ? input.host.trim() : base.host,
    port: input.port !== undefined ? Math.min(65535, Math.max(1, Number(input.port) || 587)) : base.port,
    secure: input.secure !== undefined ? Boolean(input.secure) : base.secure,
    user: input.user !== undefined ? input.user.trim() : base.user,
    encryptedPass,
    passCleared,
    fromName: input.fromName !== undefined ? stripHeaderControls(input.fromName) : base.fromName,
    fromEmail: input.fromEmail !== undefined ? stripHeaderControls(input.fromEmail) : base.fromEmail,
    replyToEmail:
      input.replyToEmail !== undefined
        ? stripHeaderControls(input.replyToEmail)
        : base.replyToEmail
          ? stripHeaderControls(base.replyToEmail)
          : undefined,
    rejectUnauthorized:
      input.rejectUnauthorized !== undefined ? Boolean(input.rejectUnauthorized) : base.rejectUnauthorized,
  };
}

export function getEnvSmtpDefaults(): StoredSmtpConfig {
  return {
    enabled: process.env.SMTP_ENABLED ? process.env.SMTP_ENABLED === 'true' : false,
    host: (process.env.SMTP_HOST || '').trim(),
    port: Number(process.env.SMTP_PORT || 587) || 587,
    secure: process.env.SMTP_SECURE === 'true',
    user: (process.env.SMTP_USER || '').trim(),
    pass: (process.env.SMTP_PASS || '').trim(),
    fromName: stripHeaderControls(process.env.SMTP_FROM_NAME || 'ArzRail Wallet'),
    fromEmail: stripHeaderControls(process.env.SMTP_FROM || 'noreply@arzrail.local'),
    replyToEmail: stripHeaderControls(process.env.SMTP_REPLY_TO || '') || undefined,
    rejectUnauthorized: process.env.SMTP_TLS_REJECT_UNAUTHORIZED !== 'false',
  };
}

export function resolveEffectiveSmtp(
  stored: StoredSmtpConfig | null,
  allowEnvFallback = true
): {
  config: StoredSmtpConfig;
  passwordSource: 'env' | 'store' | 'unset';
} {
  const envDefaults = getEnvSmtpDefaults();
  const storedPass = readStoredPassword(stored);
  const effectivePass = stored
    ? stored.passCleared
      ? ''
      : storedPass || (allowEnvFallback ? envDefaults.pass || '' : '')
    : allowEnvFallback
      ? envDefaults.pass || ''
      : '';

  const effective: StoredSmtpConfig = stored
    ? {
        enabled: stored.enabled,
        host: stored.host,
        port: stored.port || (allowEnvFallback ? envDefaults.port : 587),
        secure: stored.secure,
        user: stored.user,
        pass: effectivePass,
        passCleared: stored.passCleared,
        fromName: stripHeaderControls(stored.fromName || (allowEnvFallback ? envDefaults.fromName : '')),
        fromEmail: stripHeaderControls(stored.fromEmail || (allowEnvFallback ? envDefaults.fromEmail : '')),
        replyToEmail: stripHeaderControls(
          stored.replyToEmail || (allowEnvFallback ? envDefaults.replyToEmail || '' : '')
        ) || undefined,
        rejectUnauthorized: stored.rejectUnauthorized,
      }
    : allowEnvFallback
      ? envDefaults
      : {
          enabled: false,
          host: '',
          port: 587,
          secure: false,
          user: '',
          pass: '',
          fromName: '',
          fromEmail: '',
          rejectUnauthorized: true,
        };

  const passwordSource: 'env' | 'store' | 'unset' = stored?.passCleared
    ? 'unset'
    : storedPass
      ? 'store'
      : allowEnvFallback && envDefaults.pass
        ? 'env'
        : 'unset';

  return { config: effective, passwordSource };
}

export function resolveTenantSmtp(
  platformStored: StoredSmtpConfig | null,
  tenantStored: StoredSmtpConfig | null | undefined,
  policy?: TenantMailPolicy | null
): {
  stored: StoredSmtpConfig | null;
  smtpScope: 'platform' | 'tenant';
  allowEnvFallback: boolean;
  fromNameOverride?: string;
  fromEmailOverride?: string;
  replyToOverride?: string;
} {
  const useCustom = Boolean(policy?.useCustomSmtp && tenantStored && tenantStored.enabled && tenantStored.host);
  if (useCustom) {
    return {
      stored: tenantStored!,
      smtpScope: 'tenant',
      allowEnvFallback: false,
      fromNameOverride: policy?.fromName?.trim() || undefined,
      fromEmailOverride: policy?.fromEmail?.trim() || undefined,
      replyToOverride: policy?.replyToEmail?.trim() || undefined,
    };
  }
  return {
    stored: platformStored,
    smtpScope: 'platform',
    allowEnvFallback: true,
    fromNameOverride: policy?.fromName?.trim() || undefined,
    fromEmailOverride: policy?.fromEmail?.trim() || undefined,
    replyToOverride: policy?.replyToEmail?.trim() || undefined,
  };
}

export function toPublicSmtpConfig(
  stored: StoredSmtpConfig | null,
  allowEnvFallback = true
): SmtpPublicConfig {
  const { config, passwordSource } = resolveEffectiveSmtp(stored, allowEnvFallback);
  return {
    enabled: config.enabled,
    host: config.host,
    port: config.port,
    secure: config.secure,
    user: config.user,
    hasPassword: Boolean(config.pass),
    passwordSource,
    fromName: config.fromName,
    fromEmail: config.fromEmail,
    replyToEmail: config.replyToEmail,
    rejectUnauthorized: config.rejectUnauthorized,
  };
}

function createTransporter(config: StoredSmtpConfig) {
  if (!config.host) {
    throw new Error('SMTP host is not configured.');
  }
  return nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.secure,
    auth: config.user
      ? {
          user: config.user,
          pass: config.pass,
        }
      : undefined,
    tls: {
      rejectUnauthorized: config.rejectUnauthorized,
    },
    connectionTimeout: 8000,
    greetingTimeout: 8000,
    socketTimeout: 10000,
  });
}

export async function verifySmtpConnection(
  stored: StoredSmtpConfig | null,
  allowEnvFallback = true
): Promise<{
  ok: boolean;
  host: string;
  port: number;
  error?: string;
}> {
  const { config } = resolveEffectiveSmtp(stored, allowEnvFallback);
  try {
    const transporter = createTransporter(config);
    await transporter.verify();
    return { ok: true, host: config.host, port: config.port };
  } catch (err) {
    return {
      ok: false,
      host: config.host,
      port: config.port,
      error: err instanceof Error ? err.message : 'SMTP verification failed',
    };
  }
}

export async function sendMailViaSmtp(
  stored: StoredSmtpConfig | null,
  params: {
    to: string;
    subject: string;
    text: string;
    html: string;
    kind: MailDeliveryRecord['kind'];
    tenantId?: string;
    smtpScope?: 'platform' | 'tenant';
    allowEnvFallback?: boolean;
    fromNameOverride?: string;
    fromEmailOverride?: string;
    replyToOverride?: string;
  }
): Promise<MailDeliveryRecord> {
  const allowEnv = params.allowEnvFallback !== undefined ? params.allowEnvFallback : true;
  const { config } = resolveEffectiveSmtp(stored, allowEnv);
  const cleanTo = stripHeaderControls(params.to);
  const cleanSubject = stripHeaderControls(params.subject);

  if (!config.enabled || !config.host) {
    return {
      id: `mail_${crypto.randomBytes(4).toString('hex')}`,
      to: cleanTo,
      subject: cleanSubject,
      kind: params.kind,
      status: 'failed',
      tenantId: params.tenantId,
      smtpScope: params.smtpScope || 'platform',
      error: 'SMTP mail delivery is currently disabled or missing host.',
      timestamp: new Date().toISOString(),
    };
  }

  const fromName = stripHeaderControls(params.fromNameOverride || config.fromName || 'ArzRail');
  const fromEmail = stripHeaderControls(params.fromEmailOverride || config.fromEmail || 'noreply@arzrail.local');
  const replyTo = stripHeaderControls(params.replyToOverride || config.replyToEmail || '');

  try {
    const transporter = createTransporter(config);
    const info = await transporter.sendMail({
      from: `"${fromName}" <${fromEmail}>`,
      to: cleanTo,
      replyTo: replyTo || undefined,
      subject: cleanSubject,
      text: params.text,
      html: params.html,
    });

    return {
      id: `mail_${crypto.randomBytes(4).toString('hex')}`,
      to: cleanTo,
      subject: cleanSubject,
      kind: params.kind,
      status: 'sent',
      tenantId: params.tenantId,
      smtpScope: params.smtpScope || 'platform',
      messageId: info.messageId,
      timestamp: new Date().toISOString(),
    };
  } catch (err) {
    return {
      id: `mail_${crypto.randomBytes(4).toString('hex')}`,
      to: cleanTo,
      subject: cleanSubject,
      kind: params.kind,
      status: 'failed',
      tenantId: params.tenantId,
      smtpScope: params.smtpScope || 'platform',
      error: err instanceof Error ? err.message : 'Failed to deliver email',
      timestamp: new Date().toISOString(),
    };
  }
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function buildOtpEmailContent(opts: {
  tenantName: string;
  code: string;
  expiresMinutes: number;
  primaryColor?: string;
  supportEmail?: string;
  whiteLabelBrand?: boolean;
}): { subject: string; text: string; html: string } {
  const safeTenant = stripHeaderControls(opts.tenantName);
  const safeTenantHtml = escapeHtml(safeTenant);
  const safeCodeHtml = escapeHtml(opts.code);
  const accent = safeHexColor(opts.primaryColor);
  const brandLine = opts.whiteLabelBrand ? safeTenant : `${safeTenant} · ArzRail Wallet`;
  const supportNote = opts.supportEmail?.trim()
    ? `\n\nNeed help? Contact ${stripHeaderControls(opts.supportEmail)}.`
    : '';
  const supportHtml = opts.supportEmail?.trim()
    ? `<p style="margin: 12px 0 0; font-size: 12px; color: #64748b;">Need help? Contact <a href="mailto:${escapeHtml(stripHeaderControls(opts.supportEmail))}" style="color: ${accent};">${escapeHtml(stripHeaderControls(opts.supportEmail))}</a>.</p>`
    : '';

  const subject = `${opts.code} is your ${safeTenant} verification code`;
  const text = `Your ${opts.whiteLabelBrand ? safeTenant : `${safeTenant} (ArzRail)`} wallet verification code is: ${opts.code}\n\nThis code expires in ${opts.expiresMinutes} minutes. Never share this code with anyone.${supportNote}`;
  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; max-width: 480px; margin: 0 auto; padding: 24px; border: 1px solid #e2e8f0; border-top: 4px solid ${accent}; border-radius: 12px; color: #0f172a;">
      <div style="font-size: 13px; font-weight: 600; color: #475569; margin-bottom: 8px;">${escapeHtml(brandLine)}</div>
      <h2 style="margin: 0 0 12px; font-size: 20px;">Verify your sign-in</h2>
      <p style="margin: 0 0 20px; font-size: 14px; color: #334155; line-height: 1.5;">
        Enter the one-time code below to unlock your ${safeTenantHtml} wallet:
      </p>
      <div style="padding: 16px; background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 10px; text-align: center; font-family: monospace; font-size: 28px; font-weight: 700; letter-spacing: 6px; color: #0f172a;">
        ${safeCodeHtml}
      </div>
      <p style="margin: 20px 0 0; font-size: 12px; color: #64748b;">
        Expires in ${opts.expiresMinutes} minutes. If you did not request this login, you can ignore this email.
      </p>
      ${supportHtml}
    </div>
  `;
  return { subject, text, html };
}

export function buildReceiptEmailContent(opts: {
  tenantName: string;
  title: string;
  summary: string;
  txHash: string;
  chainName: string;
  primaryColor?: string;
  supportEmail?: string;
  whiteLabelBrand?: boolean;
}): { subject: string; text: string; html: string } {
  const safeTenant = stripHeaderControls(opts.tenantName);
  const safeTitle = stripHeaderControls(opts.title);
  const accent = safeHexColor(opts.primaryColor);
  const brandLine = opts.whiteLabelBrand ? safeTenant : `${safeTenant} · ArzRail`;
  const supportNote = opts.supportEmail?.trim()
    ? `\nSupport: ${stripHeaderControls(opts.supportEmail)}`
    : '';
  const supportHtml = opts.supportEmail?.trim()
    ? `<p style="margin: 14px 0 0; font-size: 12px; color: #64748b;">Support: <a href="mailto:${escapeHtml(stripHeaderControls(opts.supportEmail))}" style="color: ${accent};">${escapeHtml(stripHeaderControls(opts.supportEmail))}</a></p>`
    : '';

  const subject = `[${safeTenant}] ${safeTitle}`;
  const text = `${safeTitle}\n\n${opts.summary}\nNetwork: ${opts.chainName}\nTransaction Hash: ${opts.txHash}\nNetwork Fee Paid by User: $0.00 (Sponsored)${supportNote}`;
  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; max-width: 520px; margin: 0 auto; padding: 24px; border: 1px solid #e2e8f0; border-top: 4px solid ${accent}; border-radius: 12px; color: #0f172a;">
      <div style="font-size: 13px; font-weight: 600; color: #475569; margin-bottom: 8px;">${escapeHtml(brandLine)}</div>
      <h2 style="margin: 0 0 12px; font-size: 18px;">${escapeHtml(safeTitle)}</h2>
      <p style="margin: 0 0 16px; font-size: 14px; color: #334155;">${escapeHtml(opts.summary)}</p>
      <div style="padding: 12px 14px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; font-size: 12px; color: #334155;">
        <div><strong>Network:</strong> ${escapeHtml(opts.chainName)}</div>
        <div style="margin-top: 6px; word-break: break-all;"><strong>Tx Hash:</strong> <span style="font-family: monospace;">${escapeHtml(opts.txHash)}</span></div>
        <div style="margin-top: 6px; color: #047857;"><strong>User Network Fee:</strong> $0.00 (Sponsored)</div>
      </div>
      ${supportHtml}
    </div>
  `;
  return { subject, text, html };
}
