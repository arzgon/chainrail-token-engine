import crypto from 'node:crypto';
import nodemailer from 'nodemailer';
import type { MailDeliveryRecord, SmtpPublicConfig } from '../src/types.ts';

export interface StoredSmtpConfig {
  enabled: boolean;
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  passCleared?: boolean;
  fromName: string;
  fromEmail: string;
  rejectUnauthorized: boolean;
}

function stripHeaderControls(value: string): string {
  return value.replace(/[\r\n]+/g, ' ').trim();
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
    rejectUnauthorized: process.env.SMTP_TLS_REJECT_UNAUTHORIZED !== 'false',
  };
}

export function resolveEffectiveSmtp(stored: StoredSmtpConfig | null): {
  config: StoredSmtpConfig;
  passwordSource: 'env' | 'store' | 'unset';
} {
  const envDefaults = getEnvSmtpDefaults();
  const effectivePass = stored
    ? stored.passCleared
      ? ''
      : stored.pass || envDefaults.pass
    : envDefaults.pass;

  const effective: StoredSmtpConfig = stored
    ? {
        enabled: stored.enabled,
        host: stored.host,
        port: stored.port || envDefaults.port,
        secure: stored.secure,
        user: stored.user,
        pass: effectivePass,
        passCleared: stored.passCleared,
        fromName: stripHeaderControls(stored.fromName || envDefaults.fromName),
        fromEmail: stripHeaderControls(stored.fromEmail || envDefaults.fromEmail),
        rejectUnauthorized: stored.rejectUnauthorized,
      }
    : envDefaults;

  const passwordSource: 'env' | 'store' | 'unset' = stored?.passCleared
    ? 'unset'
    : stored?.pass
      ? 'store'
      : envDefaults.pass
        ? 'env'
        : 'unset';

  return { config: effective, passwordSource };
}

export function toPublicSmtpConfig(stored: StoredSmtpConfig | null): SmtpPublicConfig {
  const { config, passwordSource } = resolveEffectiveSmtp(stored);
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
    rejectUnauthorized: config.rejectUnauthorized,
  };
}

function createTransporter(config: StoredSmtpConfig) {
  if (!config.host) {
    throw new Error('SMTP host is not configured. Configure Mailserver settings in /admin first.');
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

export async function verifySmtpConnection(stored: StoredSmtpConfig | null): Promise<{
  ok: boolean;
  host: string;
  port: number;
  error?: string;
}> {
  const { config } = resolveEffectiveSmtp(stored);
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
  }
): Promise<MailDeliveryRecord> {
  const { config } = resolveEffectiveSmtp(stored);
  const cleanTo = stripHeaderControls(params.to);
  const cleanSubject = stripHeaderControls(params.subject);

  if (!config.enabled) {
    return {
      id: `mail_${crypto.randomBytes(4).toString('hex')}`,
      to: cleanTo,
      subject: cleanSubject,
      kind: params.kind,
      status: 'failed',
      error: 'SMTP mail delivery is currently disabled.',
      timestamp: new Date().toISOString(),
    };
  }

  try {
    const transporter = createTransporter(config);
    const info = await transporter.sendMail({
      from: `"${stripHeaderControls(config.fromName || 'ArzRail')}" <${stripHeaderControls(
        config.fromEmail || 'noreply@arzrail.local'
      )}>`,
      to: cleanTo,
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
}): { subject: string; text: string; html: string } {
  const safeTenant = stripHeaderControls(opts.tenantName);
  const safeTenantHtml = escapeHtml(safeTenant);
  const safeCodeHtml = escapeHtml(opts.code);
  const subject = `${opts.code} is your ${safeTenant} verification code`;
  const text = `Your ${safeTenant} (ArzRail) wallet verification code is: ${opts.code}\n\nThis code expires in ${opts.expiresMinutes} minutes. Never share this code with anyone.`;
  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; max-width: 480px; margin: 0 auto; padding: 24px; border: 1px solid #e2e8f0; border-radius: 12px; color: #0f172a;">
      <div style="font-size: 13px; font-weight: 600; color: #475569; margin-bottom: 8px;">${safeTenantHtml} · ArzRail Wallet</div>
      <h2 style="margin: 0 0 12px; font-size: 20px;">Verify your sign-in</h2>
      <p style="margin: 0 0 20px; font-size: 14px; color: #334155; line-height: 1.5;">
        Enter the one-time code below to unlock your non-custodial wallet:
      </p>
      <div style="padding: 16px; background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 10px; text-align: center; font-family: monospace; font-size: 28px; font-weight: 700; letter-spacing: 6px; color: #0f172a;">
        ${safeCodeHtml}
      </div>
      <p style="margin: 20px 0 0; font-size: 12px; color: #64748b;">
        Expires in ${opts.expiresMinutes} minutes. If you did not request this login, you can ignore this email.
      </p>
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
}): { subject: string; text: string; html: string } {
  const safeTenant = stripHeaderControls(opts.tenantName);
  const safeTitle = stripHeaderControls(opts.title);
  const subject = `[${safeTenant}] ${safeTitle}`;
  const text = `${safeTitle}\n\n${opts.summary}\nNetwork: ${opts.chainName}\nTransaction Hash: ${opts.txHash}\nNetwork Fee Paid by User: $0.00 (Relayer Sponsored)`;
  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; max-width: 520px; margin: 0 auto; padding: 24px; border: 1px solid #e2e8f0; border-radius: 12px; color: #0f172a;">
      <div style="font-size: 13px; font-weight: 600; color: #475569; margin-bottom: 8px;">${escapeHtml(safeTenant)} · ArzRail</div>
      <h2 style="margin: 0 0 12px; font-size: 18px;">${escapeHtml(safeTitle)}</h2>
      <p style="margin: 0 0 16px; font-size: 14px; color: #334155;">${escapeHtml(opts.summary)}</p>
      <div style="padding: 12px 14px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; font-size: 12px; color: #334155;">
        <div><strong>Network:</strong> ${escapeHtml(opts.chainName)}</div>
        <div style="margin-top: 6px; word-break: break-all;"><strong>Tx Hash:</strong> <span style="font-family: monospace;">${escapeHtml(opts.txHash)}</span></div>
        <div style="margin-top: 6px; color: #047857;"><strong>User Network Fee:</strong> $0.00 (Sponsored)</div>
      </div>
    </div>
  `;
  return { subject, text, html };
}

