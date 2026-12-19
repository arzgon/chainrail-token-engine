import dns from 'node:dns/promises';
import net from 'node:net';
import type { DnsCheckRecord, DomainDiagnosticsResult } from '../src/types.ts';

function sanitizeDomain(input?: string | null): string | null {
  if (!input) return null;
  let cleaned = input.trim().toLowerCase();
  if (!cleaned) return null;
  if (cleaned.includes('@')) {
    cleaned = cleaned.split('@').pop() || '';
  }
  if (/^https?:\/\//.test(cleaned)) {
    try {
      cleaned = new URL(cleaned).hostname.toLowerCase();
    } catch {
      return null;
    }
  }
  cleaned = cleaned.replace(/\.$/, '');
  if (!cleaned || cleaned.length > 253) return null;
  if (cleaned === 'localhost' || cleaned.endsWith('.local') || net.isIP(cleaned)) {
    return cleaned;
  }
  if (!/^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/.test(cleaned)) {
    return null;
  }
  return cleaned;
}

function isPrivateOrLocalIp(ip: string): boolean {
  if (ip === '::1' || ip.startsWith('fc') || ip.startsWith('fd') || ip.startsWith('fe80:')) {
    return true;
  }
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return false;
  return (
    parts[0] === 0 ||
    parts[0] === 10 ||
    parts[0] === 127 ||
    (parts[0] === 169 && parts[1] === 254) ||
    (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) ||
    (parts[0] === 192 && parts[1] === 168)
  );
}

async function resolveTxtSafe(host: string): Promise<string[]> {
  try {
    const rows = await dns.resolveTxt(host);
    return rows.map((chunks) => chunks.join(''));
  } catch {
    return [];
  }
}

export async function runDomainDiagnostics(input: {
  mailDomain?: string | null;
  walletUrl?: string | null;
}): Promise<DomainDiagnosticsResult> {
  const records: DnsCheckRecord[] = [];
  const mailDomain = sanitizeDomain(input.mailDomain);
  const walletHost = sanitizeDomain(input.walletUrl);

  if (mailDomain) {
    const isLocalMail = mailDomain === 'localhost' || mailDomain.endsWith('.local') || Boolean(net.isIP(mailDomain));
    if (isLocalMail) {
      records.push({
        type: 'MX',
        host: mailDomain,
        status: 'warn',
        found: 'Local/placeholder domain',
        expected: 'Set a real public sender domain (e.g. yourdomain.com) in SMTP & Mail',
      });
    } else {
      // MX
      try {
        const mx = await dns.resolveMx(mailDomain);
        if (mx.length > 0) {
          const top = mx.sort((a, b) => a.priority - b.priority).map((r) => `${r.exchange} (${r.priority})`).slice(0, 2).join(', ');
          records.push({
            type: 'MX',
            host: mailDomain,
            status: 'pass',
            found: top,
            expected: 'Valid mail exchanger pointing to your mail server',
          });
        } else {
          records.push({
            type: 'MX',
            host: mailDomain,
            status: 'fail',
            found: 'No MX records found',
            expected: `MX 10 mail.${mailDomain}`,
          });
        }
      } catch {
        records.push({
          type: 'MX',
          host: mailDomain,
          status: 'fail',
          found: 'Lookup failed / missing',
          expected: `MX 10 mail.${mailDomain}`,
        });
      }

      // SPF
      const rootTxt = await resolveTxtSafe(mailDomain);
      const spf = rootTxt.find((t) => t.toLowerCase().startsWith('v=spf1'));
      records.push({
        type: 'SPF',
        host: mailDomain,
        status: spf ? 'pass' : 'fail',
        found: spf || 'Missing SPF TXT record',
        expected: 'TXT "v=spf1 mx -all" (or include your SMTP relay provider)',
      });

      // DKIM (check common selectors)
      const selectors = ['mail', 'default', 'selector1', 'resend', 'dkim'];
      let dkimMatch: { host: string; value: string } | null = null;
      for (const sel of selectors) {
        const candidate = `${sel}._domainkey.${mailDomain}`;
        const txts = await resolveTxtSafe(candidate);
        const found = txts.find((t) => t.toLowerCase().includes('v=dkim1') || t.includes('p='));
        if (found) {
          dkimMatch = { host: candidate, value: found.slice(0, 72) + (found.length > 72 ? '…' : '') };
          break;
        }
      }
      records.push({
        type: 'DKIM',
        host: dkimMatch ? dkimMatch.host : `mail._domainkey.${mailDomain}`,
        status: dkimMatch ? 'pass' : 'warn',
        found: dkimMatch ? dkimMatch.value : 'No DKIM record found on standard selectors',
        expected: 'TXT record from Docker Mailserver (setup config dkim) or your SMTP provider',
      });

      // DMARC
      const dmarcHost = `_dmarc.${mailDomain}`;
      const dmarcTxts = await resolveTxtSafe(dmarcHost);
      const dmarc = dmarcTxts.find((t) => t.toLowerCase().startsWith('v=dmarc1'));
      records.push({
        type: 'DMARC',
        host: dmarcHost,
        status: dmarc ? 'pass' : 'warn',
        found: dmarc || 'Missing DMARC TXT record',
        expected: `TXT "v=DMARC1; p=quarantine; rua=mailto:postmaster@${mailDomain}"`,
      });
    }
  }

  if (walletHost) {
    const isLocalWallet = walletHost === 'localhost' || walletHost.endsWith('.local') || Boolean(net.isIP(walletHost));
    if (isLocalWallet) {
      records.push({
        type: 'A/AAAA',
        host: walletHost,
        status: 'warn',
        found: 'Local/IP address',
        expected: 'Bind a public HTTPS domain (e.g. wallet.yourdomain.com) via Traefik',
      });
    } else {
      let resolvedIps: string[] = [];
      try {
        const [v4, v6] = await Promise.allSettled([dns.resolve4(walletHost), dns.resolve6(walletHost)]);
        if (v4.status === 'fulfilled') resolvedIps = resolvedIps.concat(v4.value);
        if (v6.status === 'fulfilled') resolvedIps = resolvedIps.concat(v6.value);
      } catch {
        // Handled below
      }

      if (resolvedIps.length > 0) {
        records.push({
          type: 'A/AAAA',
          host: walletHost,
          status: 'pass',
          found: resolvedIps.slice(0, 3).join(', '),
          expected: 'Points to your Traefik server public IP',
        });
      } else {
        try {
          const cnames = await dns.resolveCname(walletHost);
          records.push({
            type: 'CNAME',
            host: walletHost,
            status: cnames.length > 0 ? 'pass' : 'fail',
            found: cnames.join(', ') || 'No DNS records found',
            expected: 'A/AAAA or CNAME pointing to your Traefik server',
          });
        } catch {
          records.push({
            type: 'A/AAAA',
            host: walletHost,
            status: 'fail',
            found: 'DNS record not found',
            expected: 'Add an A or CNAME record pointing to your Traefik server',
          });
        }
      }

      // Safe HTTPS reachability probe (skip private/loopback IPs to prevent SSRF)
      const safeToProbe = resolvedIps.length > 0 && resolvedIps.every((ip) => !isPrivateOrLocalIp(ip));
      if (safeToProbe) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 4500);
        try {
          const res = await fetch(`https://${walletHost}/api/v1/health`, {
            method: 'GET',
            redirect: 'manual',
            signal: controller.signal,
          });
          records.push({
            type: 'HTTPS',
            host: `https://${walletHost}/api/v1/health`,
            status: res.ok ? 'pass' : 'warn',
            found: `TLS OK · HTTP ${res.status}`,
            expected: 'HTTP 200 from ArzRail behind Traefik TLS',
          });
        } catch (err) {
          records.push({
            type: 'HTTPS',
            host: `https://${walletHost}/api/v1/health`,
            status: 'fail',
            found: err instanceof Error ? err.message : 'TLS/HTTPS unreachable',
            expected: 'Valid Traefik Let’s Encrypt certificate routing to ArzRail',
          });
        } finally {
          clearTimeout(timer);
        }
      }
    }
  }

  return {
    checkedAt: new Date().toISOString(),
    mailDomain,
    walletHost,
    records,
    summary: {
      passed: records.filter((r) => r.status === 'pass').length,
      warned: records.filter((r) => r.status === 'warn').length,
      failed: records.filter((r) => r.status === 'fail').length,
    },
  };
}
