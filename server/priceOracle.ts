import type { NativePriceQuote } from '../src/types.ts';

const COINGECKO_SYMBOL_MAP: Record<string, string> = {
  ETH: 'ethereum',
  POL: 'polygon-ecosystem-token',
  MATIC: 'polygon-ecosystem-token',
  TRX: 'tron',
  BNB: 'binancecoin',
  AVAX: 'avalanche-2',
  USDC: 'usd-coin',
  USDT: 'tether',
};

const CACHE_TTL_MS = 45_000;

interface CachedQuoteMap {
  quotes: Record<string, NativePriceQuote>;
  fetchedAtMs: number;
}

let cachedMap: CachedQuoteMap = {
  quotes: {},
  fetchedAtMs: 0,
};

export function getCachedNativePrices(symbols: string[]): Record<string, NativePriceQuote> {
  const out: Record<string, NativePriceQuote> = {};
  const nowIso = new Date().toISOString();
  for (const rawSym of symbols) {
    const sym = rawSym.trim().toUpperCase();
    if (!sym) continue;
    if (sym === 'USDC' || sym === 'USDT') {
      out[sym] = cachedMap.quotes[sym] || {
        symbol: sym,
        usd: 1,
        change24hPct: 0,
        source: 'cached',
        updatedAt: nowIso,
      };
      continue;
    }
    const cached = cachedMap.quotes[sym];
    if (cached) {
      out[sym] = cached;
    } else {
      out[sym] = {
        symbol: sym,
        usd: 0,
        change24hPct: null,
        source: 'unavailable',
        updatedAt: nowIso,
      };
    }
  }
  return out;
}

export async function fetchLiveNativePrices(
  symbols: string[],
  forceRefresh = false
): Promise<{
  quotes: Record<string, NativePriceQuote>;
  status: 'live' | 'cached' | 'partial';
}> {
  const uniqueSymbols = Array.from(
    new Set(
      symbols
        .map((s) => s.trim().toUpperCase())
        .filter(Boolean)
        .concat(['ETH', 'POL', 'TRX', 'BNB', 'AVAX', 'USDC'])
    )
  );

  const now = Date.now();
  if (
    !forceRefresh &&
    now - cachedMap.fetchedAtMs < CACHE_TTL_MS &&
    uniqueSymbols.every((s) => cachedMap.quotes[s])
  ) {
    const quotes: Record<string, NativePriceQuote> = {};
    for (const sym of uniqueSymbols) {
      quotes[sym] = { ...cachedMap.quotes[sym], source: 'cached' };
    }
    return { quotes, status: 'cached' };
  }

  const nowIso = new Date().toISOString();
  const nextQuotes: Record<string, NativePriceQuote> = {};
  let liveCount = 0;

  // 1. Primary live feed: CoinGecko public simple/price API
  const cgIds = Array.from(
    new Set(uniqueSymbols.map((s) => COINGECKO_SYMBOL_MAP[s]).filter(Boolean))
  );

  if (cgIds.length > 0) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 4500);
    try {
      const url = `https://api.coingecko.com/api/v3/simple/price?ids=${encodeURIComponent(
        cgIds.join(',')
      )}&vs_currencies=usd&include_24hr_change=true`;
      const res = await fetch(url, {
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      });
      if (res.ok) {
        const json = (await res.json()) as Record<
          string,
          { usd?: number; usd_24h_change?: number }
        >;
        for (const sym of uniqueSymbols) {
          const cgId = COINGECKO_SYMBOL_MAP[sym];
          const row = cgId ? json[cgId] : undefined;
          if (row && typeof row.usd === 'number' && Number.isFinite(row.usd) && row.usd > 0) {
            nextQuotes[sym] = {
              symbol: sym,
              usd: row.usd,
              change24hPct:
                typeof row.usd_24h_change === 'number' && Number.isFinite(row.usd_24h_change)
                  ? Number(row.usd_24h_change.toFixed(2))
                  : null,
              source: 'live-market',
              updatedAt: nowIso,
            };
            liveCount += 1;
          }
        }
      }
    } catch {
      // Fallback below
    } finally {
      clearTimeout(timeout);
    }
  }

  // 2. Fallback live feed for any missing symbols: CryptoCompare full/multi price API
  const missingSymbols = uniqueSymbols.filter((s) => !nextQuotes[s]);
  if (missingSymbols.length > 0) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 4500);
    try {
      const url = `https://min-api.cryptocompare.com/data/pricemultifull?fsyms=${encodeURIComponent(
        missingSymbols.join(',')
      )}&tsyms=USD`;
      const res = await fetch(url, {
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      });
      if (res.ok) {
        const json = (await res.json()) as {
          RAW?: Record<string, { USD?: { PRICE?: number; CHANGEPCT24HOUR?: number } }>;
        };
        const raw = json?.RAW || {};
        for (const sym of missingSymbols) {
          const entry = raw[sym]?.USD;
          if (entry && typeof entry.PRICE === 'number' && Number.isFinite(entry.PRICE) && entry.PRICE > 0) {
            nextQuotes[sym] = {
              symbol: sym,
              usd: entry.PRICE,
              change24hPct:
                typeof entry.CHANGEPCT24HOUR === 'number' && Number.isFinite(entry.CHANGEPCT24HOUR)
                  ? Number(entry.CHANGEPCT24HOUR.toFixed(2))
                  : null,
              source: 'live-market',
              updatedAt: nowIso,
            };
            liveCount += 1;
          }
        }
      }
    } catch {
      // Keep cached values if available
    } finally {
      clearTimeout(timeout);
    }
  }

  // Fill any remaining symbols from stale cache or stablecoin $1 peg / unavailable
  for (const sym of uniqueSymbols) {
    if (!nextQuotes[sym]) {
      if (cachedMap.quotes[sym] && cachedMap.quotes[sym].usd > 0) {
        nextQuotes[sym] = { ...cachedMap.quotes[sym], source: 'cached' };
      } else if (sym === 'USDC' || sym === 'USDT') {
        nextQuotes[sym] = {
          symbol: sym,
          usd: 1,
          change24hPct: 0,
          source: 'cached',
          updatedAt: nowIso,
        };
      } else {
        nextQuotes[sym] = {
          symbol: sym,
          usd: 0,
          change24hPct: null,
          source: 'unavailable',
          updatedAt: nowIso,
        };
      }
    }
  }

  if (liveCount > 0) {
    cachedMap = {
      quotes: { ...cachedMap.quotes, ...nextQuotes },
      fetchedAtMs: now,
    };
  }

  const status: 'live' | 'cached' | 'partial' =
    liveCount === uniqueSymbols.length
      ? 'live'
      : liveCount > 0
        ? 'partial'
        : 'cached';

  return { quotes: nextQuotes, status };
}
