export interface TraefikGenOptions {
  domains: string[];
  serviceUrl?: string;
  port: number;
  network: string;
  entrypoint: string;
  certResolver: string;
  adminAllowedIps: string;
}

function normalizeHostList(domains: string[]): string[] {
  const unique = new Set<string>();
  for (const raw of domains) {
    const clean = raw.trim();
    if (!clean) continue;
    try {
      const withScheme = /^https?:\/\//i.test(clean) ? clean : `https://${clean}`;
      const host = new URL(withScheme).hostname.toLowerCase();
      if (host && host !== 'localhost') unique.add(host);
    } catch {
      if (/^[a-z0-9.-]+$/i.test(clean)) unique.add(clean.toLowerCase());
    }
  }
  return unique.size > 0 ? [...unique] : ['wallet.example.com'];
}

export function generateTraefikComposeLabels(opts: TraefikGenOptions): string {
  const hosts = normalizeHostList(opts.domains);
  const hostRule = hosts.map((h) => `Host(\`${h}\`)`).join(' || ');
  const ipList = opts.adminAllowedIps
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const adminMiddlewares = ipList.length > 0
    ? 'arzrail-sec-headers,arzrail-admin-ips'
    : 'arzrail-sec-headers';

  const lines = [
    `# Add to your arzrail service in docker-compose.yml (or use docker-compose.traefik.yml)`,
    `networks:`,
    `  - arzrail_net`,
    `  - ${opts.network || 'traefik'}`,
    `labels:`,
    `  - "traefik.enable=true"`,
    `  - "traefik.docker.network=${opts.network || 'traefik'}"`,
    `  - "traefik.http.routers.arzrail.rule=${hostRule}"`,
    `  - "traefik.http.routers.arzrail.entrypoints=${opts.entrypoint || 'websecure'}"`,
    `  - "traefik.http.routers.arzrail.tls=true"`,
    `  - "traefik.http.routers.arzrail.tls.certresolver=${opts.certResolver || 'letsencrypt'}"`,
    `  - "traefik.http.routers.arzrail.service=arzrail-svc"`,
    `  - "traefik.http.routers.arzrail.middlewares=arzrail-sec-headers"`,
    `  - "traefik.http.routers.arzrail-admin.rule=(${hostRule}) && PathPrefix(\`/admin\`)"`,
    `  - "traefik.http.routers.arzrail-admin.entrypoints=${opts.entrypoint || 'websecure'}"`,
    `  - "traefik.http.routers.arzrail-admin.tls=true"`,
    `  - "traefik.http.routers.arzrail-admin.tls.certresolver=${opts.certResolver || 'letsencrypt'}"`,
    `  - "traefik.http.routers.arzrail-admin.priority=100"`,
    `  - "traefik.http.routers.arzrail-admin.service=arzrail-svc"`,
    `  - "traefik.http.routers.arzrail-admin.middlewares=${adminMiddlewares}"`,
    `  - "traefik.http.middlewares.arzrail-sec-headers.headers.stsSeconds=31536000"`,
    `  - "traefik.http.middlewares.arzrail-sec-headers.headers.stsIncludeSubdomains=true"`,
    `  - "traefik.http.middlewares.arzrail-sec-headers.headers.contentTypeNosniff=true"`,
    `  - "traefik.http.middlewares.arzrail-sec-headers.headers.referrerPolicy=strict-origin-when-cross-origin"`,
  ];

  if (ipList.length > 0) {
    lines.push(
      `  - "traefik.http.middlewares.arzrail-admin-ips.ipallowlist.sourcerange=${ipList.join(',')}"`
    );
  }

  lines.push(
    `  - "traefik.http.services.arzrail-svc.loadbalancer.server.port=${opts.port || 3000}"`
  );

  return lines.join('\n');
}

export function generateTraefikDynamicYaml(opts: TraefikGenOptions): string {
  const hosts = normalizeHostList(opts.domains);
  const hostRule = hosts.map((h) => `Host(\`${h}\`)`).join(' || ');
  const ipList = opts.adminAllowedIps
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const upstream = opts.serviceUrl?.trim() || `http://arzrail-engine:${opts.port || 3000}`;
  const adminMiddlewares =
    ipList.length > 0
      ? ['arzrail-sec-headers', 'arzrail-admin-ips']
      : ['arzrail-sec-headers'];

  const lines = [
    `# Traefik v3 dynamic file provider (dynamic/arzrail.yml)`,
    `http:`,
    `  routers:`,
    `    arzrail:`,
    `      rule: "${hostRule}"`,
    `      entryPoints:`,
    `        - ${opts.entrypoint || 'websecure'}`,
    `      service: arzrail-svc`,
    `      middlewares:`,
    `        - arzrail-sec-headers`,
    `      tls:`,
    `        certResolver: ${opts.certResolver || 'letsencrypt'}`,
    `    arzrail-admin:`,
    `      rule: "(${hostRule}) && PathPrefix(\`/admin\`)"`,
    `      priority: 100`,
    `      entryPoints:`,
    `        - ${opts.entrypoint || 'websecure'}`,
    `      service: arzrail-svc`,
    `      middlewares:`,
    ...adminMiddlewares.map((m) => `        - ${m}`),
    `      tls:`,
    `        certResolver: ${opts.certResolver || 'letsencrypt'}`,
    `  middlewares:`,
    `    arzrail-sec-headers:`,
    `      headers:`,
    `        stsSeconds: 31536000`,
    `        stsIncludeSubdomains: true`,
    `        contentTypeNosniff: true`,
    `        referrerPolicy: strict-origin-when-cross-origin`,
  ];

  if (ipList.length > 0) {
    lines.push(
      `    arzrail-admin-ips:`,
      `      ipAllowList:`,
      `        sourceRange:`,
      ...ipList.map((ip) => `          - "${ip}"`)
    );
  }

  lines.push(
    `  services:`,
    `    arzrail-svc:`,
    `      loadBalancer:`,
    `        servers:`,
    `          - url: "${upstream}"`
  );

  return lines.join('\n');
}
