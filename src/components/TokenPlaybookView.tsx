import React, { useMemo, useState } from 'react';
import {
  ArrowUpRight,
  BookOpen,
  Calculator,
  Check,
  CheckCircle2,
  Circle,
  Compass,
  Copy,
  ListTodo,
  Save,
  Search,
  ShieldAlert,
} from 'lucide-react';
import { api } from '../api';
import type { PlatformSnapshot } from '../types';

interface TokenPlaybookViewProps {
  snapshot: PlatformSnapshot;
  onSnapshot: (s: PlatformSnapshot) => void;
  onNavigate: (tab: string) => void;
}

type PlaybookTab = 'economics' | 'calculators' | 'strategies' | 'traps' | 'todos';
type TodoFilter = 'all' | 'remaining' | 'done';

interface EconPrinciple {
  number: string;
  title: string;
  formula: string;
  plainRule: string;
  whyItMatters: string;
  redFlag: string;
  actionLabel: string;
  actionTab: string;
}

interface PlaybookTodo {
  id: string;
  phase: string;
  cadence: string;
  title: string;
  priority: 'Essential' | 'Standard' | 'Pro';
  summary: string;
  hint: string;
  actionLabel?: string;
  actionTab?: string;
}

const ECON_PRINCIPLES: EconPrinciple[] = [
  {
    number: '01',
    title: 'Equation of Exchange & Velocity',
    formula: 'M × V = P × Q',
    plainRule:
      'Price only rises sustainably when real usage (Q) grows faster than supply (M) and how quickly people dump tokens after receiving them (Velocity, V).',
    whyItMatters:
      'A token that users immediately sell the second they earn it behaves like a hot potato. Lower velocity through real utility—fee discounts, escrow collateral, access tiers, or staking locks—keeps value inside your economy.',
    redFlag: 'High reward payouts with zero reason to hold the token longer than 5 minutes.',
    actionLabel: 'Review Escrow Utility',
    actionTab: 'escrow',
  },
  {
    number: '02',
    title: 'Circulating Supply vs. FDV (Float Discipline)',
    formula: 'FDV = Price × Max Supply',
    plainRule:
      'Never judge a token only by its live circulating market cap. Serious researchers always compare circulating supply against Fully Diluted Valuation (FDV) and upcoming unlocks.',
    whyItMatters:
      'If only 5% of supply is unlocked today and 95% unlocks later, early buyers absorb massive sell pressure as new tokens flood the market. Healthy launches keep float balanced and unlock schedules transparent.',
    redFlag: 'Launching below 10% circulating float with large cliff unlocks inside 6 months.',
    actionLabel: 'Check Token Caps',
    actionTab: 'factory',
  },
  {
    number: '03',
    title: 'Liquidity Depth & Price Impact (Slippage)',
    formula: 'Price Impact ≈ Trade Size / Pool Reserve',
    plainRule:
      'Your market cap is paper value; your USDC liquidity pool is real exit capacity. Thin pools let a tiny trade crash or spike the displayed price by double digits.',
    whyItMatters:
      'As a rule of thumb, healthy early utility tokens maintain at least 5%–15% of circulating market cap as paired USDC/stablecoin liquidity (or enough depth that a typical customer order causes under 1% slippage).',
    redFlag: 'Advertising a $1M+ market cap backed by less than $5,000 of real USDC pool liquidity.',
    actionLabel: 'Fund USDC Pools',
    actionTab: 'factory',
  },
  {
    number: '04',
    title: 'Faucets (Inflation) vs. Sinks (Burns)',
    formula: 'Net Flow = Monthly Mint − Monthly Burn',
    plainRule:
      'Every currency needs clear inflows (rewards, incentives, payroll) matched by believable outflows (fee burns, buyback-and-burn, redemption, escrow lockups, membership tiers).',
    whyItMatters:
      'Central banks raise rates to cool inflation; token managers tune minting and burn rates. If Net Flow stays strongly positive without matching demand growth, purchasing power quietly erodes.',
    redFlag: 'Printing new tokens to pay "yield" without revenue or real user demand funding it.',
    actionLabel: 'Manage Mint & Burn',
    actionTab: 'factory',
  },
  {
    number: '05',
    title: 'Treasury Reserve & Operational Separation',
    formula: 'Runway = Liquid Reserves / Monthly Burn',
    plainRule:
      'Keep at least 12–24 months of operating reserves in stablecoins (USDC) and never confuse gas petty-cash Fee Wallets with long-term company treasury reserves.',
    whyItMatters:
      'In a downturn, projects holding 100% of their treasury in their own token enter a death spiral: selling their own coin to pay bills drives the price even lower.',
    redFlag: 'Holding company payroll or relayer gas reserves exclusively in your own native token.',
    actionLabel: 'Inspect Fee Wallets',
    actionTab: 'chains',
  },
  {
    number: '06',
    title: 'Impermanent Loss & Fee-Tier Alignment',
    formula: 'IL = 2√r / (1 + r) − 1',
    plainRule:
      'When you fund a Uniswap V3 pool with Token + USDC, sharp price moves leave you holding more of the weaker asset. Swap fees must compensate liquidity providers over time.',
    whyItMatters:
      'Pick 0.05% for pegged/stable tokens, 0.30% for established utility tokens, and 1.00% for volatile or newly launched tokens so trading fees cushion natural price swings.',
    redFlag: 'Putting a brand-new volatile token into a 0.05% pool where arbitrageurs extract fees for free.',
    actionLabel: 'Adjust Pool Settings',
    actionTab: 'factory',
  },
];

const ARCHETYPE_MATRIX = [
  {
    archetype: 'Pegged / Voucher Credit',
    supply: 'Elastic (1:1 backed by USDC or fiat reserves)',
    feeTier: '0.05% (500 bps)',
    liquidity: 'Deep stable pair; redemptions always honored at par',
    sink: 'Direct redemption / burn on invoice settlement',
    topRisk: 'Under-collateralized reserves triggering a bank run',
  },
  {
    archetype: 'Loyalty & Rewards Currency',
    supply: 'Capped or strictly budgeted annual emission',
    feeTier: '0.30% (3000 bps)',
    liquidity: '5%–10% of circulating value paired in USDC',
    sink: 'Store perks, fee waivers, tier upgrades, burn on redeem',
    topRisk: 'Reward farming & instant sell-offs (high velocity)',
  },
  {
    archetype: 'Platform Utility & Escrow',
    supply: 'Fixed cap with 36–48 mo ecosystem vesting',
    feeTier: '0.30% (3000 bps)',
    liquidity: '10%–15% depth so B2B orders have <1% slippage',
    sink: 'Escrow bond locks, gas rebates, fee burn share',
    topRisk: 'Weak utility forcing artificial buybacks to prop price',
  },
  {
    archetype: 'Early Community / Launch',
    supply: 'Fixed cap, zero hidden mint backdoor',
    feeTier: '1.00% (10000 bps)',
    liquidity: 'Start modest & scale with organic volume',
    sink: 'Community access, governance weight, partner fees',
    topRisk: 'Snipers or insiders dumping on thin day-one liquidity',
  },
];

const ALLOCATION_BENCHMARKS = [
  { bucket: 'Community, Users & Ecosystem', range: '35% – 50%', vesting: 'Released over 36–60 months tied to real activity', note: 'Never release all at once; tie to milestones.' },
  { bucket: 'Liquidity & Market Making', range: '10% – 20%', vesting: 'Available at launch in paired USDC pools', note: 'Owned/tracked by treasury, never loaned blindly.' },
  { bucket: 'Treasury / Reserve Buffer', range: '15% – 25%', vesting: 'Multi-sig/governed reserve, gradual unlock', note: 'Covers audits, partnerships, and shocks.' },
  { bucket: 'Core Team & Builders', range: '15% – 20%', vesting: '12-month cliff + 24–36 months linear monthly', note: 'Proves long-term skin in the game.' },
  { bucket: 'Early Backers & Advisors', range: '5% – 15%', vesting: '6–12 month cliff + 18–24 months linear', note: 'Avoid massive single-day unlock cliffs.' },
];

const FEE_TIER_CHEAT_SHEET = [
  { tier: '0.05% (500 bps)', pairType: 'Pegged tokens & stablecoins (e.g., Voucher/USDC)', tickSpacing: '10', guidance: 'Lowest spread; attracts high arbitrage volume only when prices stay tightly anchored.' },
  { tier: '0.30% (3000 bps)', pairType: 'Standard utility, loyalty & established tokens', tickSpacing: '60', guidance: 'Default industry standard balancing affordable swaps with healthy LP fee income.' },
  { tier: '1.00% (10000 bps)', pairType: 'New launches, thin depth, or high-volatility assets', tickSpacing: '200', guidance: 'Protects liquidity providers from impermanent loss during early price discovery.' },
];

const SHOCK_PLAYBOOK = [
  {
    trigger: 'Sharp sell-off (-25%+ in 24h)',
    doNow: 'Check pool reserves, top-10 wallet transfers, and whether a legitimate holder exited or a contract bug occurred. Communicate facts calmly with on-chain links.',
    avoid: 'Do not panic-dump treasury tokens, halt withdrawals secretly, or promise guaranteed price recovery.',
  },
  {
    trigger: 'Sudden buy spike (+50%+ in hours)',
    doNow: 'Confirm no erroneous pool pricing or misconfigured mint rate exists. Consider gradually deepening USDC liquidity from treasury if demand is genuinely organic.',
    avoid: 'Do not chase hype by minting surprise supply or removing existing liquidity.',
  },
  {
    trigger: 'Cross-chain price drift (>2% gap)',
    doNow: 'Compare USDC pool prices across Polygon, Base, Arbitrum, BNB, and TRON. Rebalance depth or note bridge latency so users do not suffer unexpected quotes.',
    avoid: 'Do not deploy identical tickers across 5 chains with tiny fractured pools before proving demand on 1–2 hubs.',
  },
  {
    trigger: 'Suspected exploit or abnormal mint',
    doNow: 'Immediately trigger on-chain pause() in Token Factory, pause tenant sponsor relayer budgets, snapshot affected addresses, and issue an honest incident timeline.',
    avoid: 'Do not delay pausing while waiting to see if the anomaly stops on its own.',
  },
];

const DEADLY_MISTAKES = [
  {
    title: 'Low-Float, High-FDV Trap',
    symptom: 'Launching with 5% circulating supply and a sky-high headline valuation.',
    fix: 'Launch with realistic pricing, transparent unlock calendars, and smaller steady monthly unlocks instead of giant cliffs.',
  },
  {
    title: 'Mercenary Incentives (Yield Without Utility)',
    symptom: 'Paying huge free-token rewards just to attract short-term wallets.',
    fix: 'Reward real revenue-generating behaviors (retained users, escrow completions, verified merchants) with capped budgets.',
  },
  {
    title: 'Paper Market Cap, Empty Pool',
    symptom: 'A $10M implied valuation sitting on $2,000 of real USDC liquidity.',
    fix: 'Scale circulating supply alongside real USDC pool liquidity before promoting volume or large B2B settlements.',
  },
  {
    title: 'Opaque Mint Authority',
    symptom: 'Users discover you can mint unlimited tokens with zero public policy.',
    fix: 'Enforce a hard Max Supply on-chain or publish a signed monetary policy detailing exactly when and why minting happens.',
  },
  {
    title: 'Mixing Treasury Reserves with Hot Fee Wallets',
    symptom: 'Keeping all USDC and native gas in a single operational server wallet.',
    fix: 'Fund each chain Fee Wallet strictly as petty cash (days/weeks of gas + planned LP deposits). Keep long-term reserves in cold/multisig storage.',
  },
  {
    title: 'Multi-Chain Liquidity Fragmentation',
    symptom: 'Spreading $10,000 across 7 networks ($1,400 each) so every swap suffers huge slippage.',
    fix: 'Start on 1 primary low-fee hub (Polygon, Base, or TRON). Expand to additional built-in chains only after depth and demand justify it.',
  },
  {
    title: 'Ignoring Off-Chain Legal & Accounting',
    symptom: 'Treating a token launch purely as a technical button click.',
    fix: 'Confirm classification (loyalty point, utility credit, voucher, or regulated asset), tax reporting, and Terms of Service with qualified counsel before public trading.',
  },
  {
    title: 'Wrong DEX Fee Tier',
    symptom: 'Using 0.05% for a highly volatile token or 1.00% for a $1.00 pegged credit.',
    fix: 'Match fee tier to volatility: 0.05% pegged, 0.30% standard utility, 1.00% early/volatile.',
  },
  {
    title: 'No Vesting or Cliff Discipline',
    symptom: 'Team or advisor allocations fully liquid on day one.',
    fix: 'Enforce multi-year vesting schedules and announce upcoming unlocks 30 days ahead so the market never gets blindsided.',
  },
  {
    title: 'Silent During Volatility',
    symptom: 'Disappearing from user channels when price drops or RPC nodes lag.',
    fix: 'Publish concise weekly/monthly reserve, supply, and roadmap updates—trust compounds faster than marketing hype.',
  },
];

const GLOSSARY_TERMS = [
  { term: 'Circulating Supply', def: 'Tokens actively held by the public and freely tradable right now (excludes locked team, unvested, or burned tokens).' },
  { term: 'FDV (Fully Diluted Valuation)', def: 'Current price multiplied by total Max Supply—shows what the project would be worth if every future token existed today.' },
  { term: 'Float Ratio', def: 'Circulating Supply divided by Max Supply. Low float (<15%) signals heavier future unlock dilution.' },
  { term: 'Velocity', def: 'How frequently a unit of currency changes hands or gets sold. Lower velocity from real utility strengthens price stability.' },
  { term: 'Slippage / Price Impact', def: 'The difference between the quoted price and the actual fill price caused by trade size relative to pool liquidity.' },
  { term: 'Impermanent Loss (IL)', def: 'Temporary value gap between holding two tokens in a liquidity pool versus simply holding them separately when their price ratio changes.' },
  { term: 'Sink vs. Faucet', def: 'Faucets add tokens into circulation (rewards, emissions). Sinks remove or lock tokens (burns, fees, escrow collateral).' },
  { term: 'Cliff & Linear Vesting', def: 'A waiting period (cliff) before any tokens unlock, followed by steady monthly/daily releases (linear) to prevent sudden dumps.' },
  { term: 'Basis Points (bps)', def: 'One hundredth of a percent (100 bps = 1%). Uniswap V3 fee tiers use 500 (0.05%), 3000 (0.30%), and 10000 (1.00%).' },
  { term: 'Liquidity-to-MCap Ratio', def: 'Total stablecoin/token pool depth divided by circulating market cap. Healthy utility tokens typically target 5%–15%+.' },
  { term: 'TVL (Total Value Locked)', def: 'Dollar value deposited inside smart contracts such as liquidity pools or escrow routers. Useful only if organic and non-subsidized.' },
  { term: 'Arbitrage', def: 'Traders buying cheaper on one chain/pool and selling higher on another, automatically aligning prices across markets.' },
  { term: 'Pegged Token', def: 'A token designed to stay anchored to a reference asset (like $1.00 USDC) backed by verifiable liquid reserves.' },
  { term: 'Mint / Burn / Pause Authority', def: 'Admin permissions controlling whether new tokens can be created, permanently destroyed, or frozen in emergencies.' },
];

const PLAYBOOK_TODOS: PlaybookTodo[] = [
  // Phase 01: Pre-Launch Design
  {
    id: 'econ-define-purpose',
    phase: '01. Pre-Launch Design & Monetary Policy',
    cadence: 'Before deploy',
    title: 'Write a 1-page monetary charter (purpose, archetype, peg vs floating)',
    priority: 'Essential',
    summary: 'Clearly state why users hold the token, whether it floats freely or targets a fixed value (e.g. $1.00 credit), and what problem disappears because it exists.',
    hint: 'If you cannot explain the token in two plain sentences without buzzwords, simplify it before deploying.',
  },
  {
    id: 'econ-supply-cap',
    phase: '01. Pre-Launch Design & Monetary Policy',
    cadence: 'Before deploy',
    title: 'Lock Max Supply, decimals, and mint/burn rules',
    priority: 'Essential',
    summary: 'Decide on a fixed cap (e.g., 10M or 100M) or transparent reserve-backed minting. Use 6 decimals for USD-style credits or 18 decimals for general utility tokens.',
    hint: 'Zero ambiguity around Max Supply is the fastest way to earn trust from serious users and auditors.',
    actionLabel: 'Open Token Factory',
    actionTab: 'factory',
  },
  {
    id: 'econ-sinks-faucets',
    phase: '01. Pre-Launch Design & Monetary Policy',
    cadence: 'Before deploy',
    title: 'Design at least 2 real token sinks before turning on rewards',
    priority: 'Essential',
    summary: 'Pair every reward faucet with real reasons to spend, lock, redeem, or burn tokens (escrow collateral, fee discounts, premium access, membership tiers).',
    hint: 'Never ship rewards first and "figure out utility later"—that guarantees high velocity and continuous sell pressure.',
    actionLabel: 'Open Escrow',
    actionTab: 'escrow',
  },
  {
    id: 'econ-allocation-vesting',
    phase: '01. Pre-Launch Design & Monetary Policy',
    cadence: 'Before deploy',
    title: 'Document allocation splits and cliff/vesting calendar',
    priority: 'Standard',
    summary: 'Record exact percentages for Community, Liquidity, Treasury, Team, and Advisors with multi-year vesting schedules and zero surprise unlocks.',
    hint: 'Publish unlock dates publicly so holders never mistake scheduled treasury moves for insider dumping.',
  },
  {
    id: 'econ-legal-compliance',
    phase: '01. Pre-Launch Design & Monetary Policy',
    cadence: 'Before deploy',
    title: 'Confirm legal classification, Terms of Service, and tax treatment',
    priority: 'Essential',
    summary: 'Review your token model with qualified legal/accounting counsel for your operating jurisdictions before enabling public trading or third-party swaps.',
    hint: 'Keep clean audit exports of every mint, burn, escrow settlement, and pool deposit for bookkeeping.',
  },

  // Phase 02: Launch Day
  {
    id: 'econ-testnet-rehearsal',
    phase: '02. Launch Day Execution',
    cadence: 'Launch week',
    title: 'Dry-run deploy, mint, burn, pause, and LP creation on a testnet',
    priority: 'Essential',
    summary: 'Verify full lifecycle behavior on Polygon Amoy, Base Sepolia, Arbitrum Sepolia, Sepolia, or TRON Nile before funding mainnet wallets.',
    hint: 'A 10-minute testnet rehearsal eliminates 99% of costly mainnet typos.',
    actionLabel: 'Open Chains',
    actionTab: 'chains',
  },
  {
    id: 'econ-hub-selection',
    phase: '02. Launch Day Execution',
    cadence: 'Launch week',
    title: 'Launch on 1 primary low-fee hub chain first (avoid splitting liquidity)',
    priority: 'Essential',
    summary: 'Concentrate your initial USDC pool depth on a single chain (e.g. Polygon, Base, Arbitrum, or TRON) before expanding cross-chain.',
    hint: 'One $25,000 pool gives vastly better user pricing than five $5,000 pools.',
    actionLabel: 'Manage Chains',
    actionTab: 'chains',
  },
  {
    id: 'econ-fund-pool-depth',
    phase: '02. Launch Day Execution',
    cadence: 'Launch week',
    title: 'Seed initial USDC pool using the right fee tier and realistic launch price',
    priority: 'Essential',
    summary: 'Use the Live Calculator tab to confirm initial price, implied FDV, and expected slippage before clicking Fund On-Chain (Uniswap V3).',
    hint: 'Keep excess uncirculated treasury tokens out of the hot Fee Wallet.',
    actionLabel: 'Open Token Factory',
    actionTab: 'factory',
  },
  {
    id: 'econ-verify-slippage',
    phase: '02. Launch Day Execution',
    cadence: 'Launch day',
    title: 'Execute a small live test swap and verify <1–2% slippage & explorer links',
    priority: 'Standard',
    summary: 'Confirm end-user Wallet & Swap quotes match pool reserves, gas sponsorship works cleanly, and block explorer links open the live contract.',
    hint: 'Check both buy and sell paths so rounding or decimal issues never surprise real customers.',
    actionLabel: 'Open Wallet & Swap',
    actionTab: 'wallet',
  },

  // Phase 03: Weekly Ops
  {
    id: 'econ-weekly-depth',
    phase: '03. Weekly Currency Operations',
    cadence: 'Weekly',
    title: 'Check USDC pool depth vs. circulating market cap & recent slippage',
    priority: 'Essential',
    summary: 'Track whether real trading activity or user growth has outpaced your pool liquidity; widen or deepen pools proactively.',
    hint: 'Aim for typical customer orders to execute under 1% price impact.',
    actionLabel: 'Open Token Factory',
    actionTab: 'factory',
  },
  {
    id: 'econ-weekly-netflow',
    phase: '03. Weekly Currency Operations',
    cadence: 'Weekly',
    title: 'Reconcile weekly Mint vs. Burn net supply flow',
    priority: 'Essential',
    summary: 'Confirm rewards issued did not silently exceed planned emission budgets and verify sinks are actually removing tokens.',
    hint: 'If net inflation runs hot for 3 straight weeks without user growth, throttle rewards immediately.',
  },
  {
    id: 'econ-weekly-wallets',
    phase: '03. Weekly Currency Operations',
    cadence: 'Weekly',
    title: 'Review Fee Wallet gas/USDC balances & sponsor relayer daily spend caps',
    priority: 'Essential',
    summary: 'Confirm each active chain has comfortable gas runway and check per-tenant daily sponsor budgets so user transactions never stall.',
    hint: 'Enable low-balance alert thresholds inside Ops & Automation so you get emailed automatically.',
    actionLabel: 'Open Ops & Automation',
    actionTab: 'automation',
  },
  {
    id: 'econ-weekly-concentration',
    phase: '03. Weekly Currency Operations',
    cadence: 'Weekly',
    title: 'Monitor top-10 holder concentration & unusual wallet outflows',
    priority: 'Standard',
    summary: 'Watch block explorer holder tabs for sudden whale accumulation or large transfers toward DEX routers ahead of volatility.',
    hint: 'Healthy distribution lowers the odds that one exit wipes out pool liquidity.',
  },

  // Phase 04: Monthly & Quarterly
  {
    id: 'econ-monthly-report',
    phase: '04. Monthly & Quarterly Policy Review',
    cadence: 'Monthly',
    title: 'Publish a plain-English supply, reserve & pool transparency snapshot',
    priority: 'Pro',
    summary: 'Share total supply, circulating supply, USDC pool reserves, tokens burned, and upcoming 30-day unlocks in 5 bullet points.',
    hint: 'Radical transparency separates respected currency managers from short-lived token experiments.',
  },
  {
    id: 'econ-monthly-unlocks',
    phase: '04. Monthly & Quarterly Policy Review',
    cadence: 'Monthly',
    title: 'Audit upcoming vesting unlocks 30 days ahead & backup platform state',
    priority: 'Standard',
    summary: 'Review any scheduled releases, confirm treasury reserve runway (12–24 mo in stables), and export a sanitized JSON backup.',
    hint: 'Never treat scheduled backup exports as optional—store them off-server.',
    actionLabel: 'Open Checklist',
    actionTab: 'checklist',
  },
  {
    id: 'econ-quarterly-policy',
    phase: '04. Monthly & Quarterly Policy Review',
    cadence: 'Quarterly',
    title: 'Re-calibrate emission rates, fee tiers & cross-chain expansion plans',
    priority: 'Pro',
    summary: 'Review 90-day velocity, retention, pool fee income vs. impermanent loss, and whether expanding to a second chain adds real user value.',
    hint: 'Treat monetary policy like steering a ship: make small, announced adjustments instead of abrupt surprises.',
  },
  {
    id: 'econ-quarterly-pause-drill',
    phase: '04. Monthly & Quarterly Policy Review',
    cadence: 'Quarterly',
    title: 'Run an emergency response drill (pause authority, contacts, comms)',
    priority: 'Pro',
    summary: 'Verify every key decision-maker knows who can pause contracts, revoke compromised tenant API keys, and notify users within 15 minutes.',
    hint: 'Practicing the checklist once a quarter turns chaos into a calm 3-minute procedure.',
    actionLabel: 'Open Tenants',
    actionTab: 'tenants',
  },
];

function fmtUsd(value: number, maxDigits = 2): string {
  if (!Number.isFinite(value)) return '$0.00';
  if (value > 0 && value < 0.0001) return `$${value.toExponential(2)}`;
  if (value > 0 && value < 1) return `$${value.toFixed(Math.min(6, Math.max(4, maxDigits)))}`;
  return `$${value.toLocaleString(undefined, { maximumFractionDigits: maxDigits, minimumFractionDigits: maxDigits === 0 ? 0 : 2 })}`;
}

function fmtNum(value: number, maxDigits = 2): string {
  if (!Number.isFinite(value)) return '0';
  return value.toLocaleString(undefined, { maximumFractionDigits: maxDigits });
}

const INPUT_CLASS =
  'w-full min-h-[44px] px-3 py-2 text-base sm:text-sm font-mono tabular-nums border border-slate-300 rounded-lg bg-white text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600 transition-colors';

export const TokenPlaybookView: React.FC<TokenPlaybookViewProps> = ({
  snapshot,
  onSnapshot,
  onNavigate,
}) => {
  const [tab, setTab] = useState<PlaybookTab>('economics');
  const [glossaryQuery, setGlossaryQuery] = useState('');
  const [todoFilter, setTodoFilter] = useState<TodoFilter>('all');
  const [todoQuery, setTodoQuery] = useState('');
  const [savingId, setSavingId] = useState<string | null>(null);
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [statusErr, setStatusErr] = useState<string | null>(null);

  // Calculator 1: Launch Price, FDV & Slippage
  const [calcTokenId, setCalcTokenId] = useState<string>('');
  const [calcMaxSupply, setCalcMaxSupply] = useState<string>('10000000');
  const [calcCircSupply, setCalcCircSupply] = useState<string>('2000000');
  const [calcPoolUsdc, setCalcPoolUsdc] = useState<string>('25000');
  const [calcPoolTokens, setCalcPoolTokens] = useState<string>('250000');

  // Calculator 2: Impermanent Loss & Fee Breakeven
  const [ilPriceChangePct, setIlPriceChangePct] = useState<string>('100');
  const [ilFeeTierBps, setIlFeeTierBps] = useState<500 | 3000 | 10000>(3000);
  const [ilPoolSizeUsd, setIlPoolSizeUsd] = useState<string>('25000');

  // Calculator 3: Mint / Burn Runway
  const [runCircSupply, setRunCircSupply] = useState<string>('2000000');
  const [runMonthlyMint, setRunMonthlyMint] = useState<string>('40000');
  const [runMonthlyBurn, setRunMonthlyBurn] = useState<string>('15000');
  const [runTreasuryTokens, setRunTreasuryTokens] = useState<string>('1500000');

  const savedChecklist = snapshot.checklistState || {};

  const applyLiveTokenToCalc = (tokenId: string) => {
    setCalcTokenId(tokenId);
    const t = snapshot.tokens.find((tok) => tok.id === tokenId);
    if (!t) return;
    setCalcMaxSupply(String(t.maxSupply > 0 ? t.maxSupply : t.circulatingSupply || t.initialSupply));
    setCalcCircSupply(String(t.circulatingSupply || t.initialSupply));
    if (t.liquidityPool.usdcReserve > 0) setCalcPoolUsdc(String(t.liquidityPool.usdcReserve));
    if (t.liquidityPool.tokenReserve > 0) setCalcPoolTokens(String(t.liquidityPool.tokenReserve));
    if (t.liquidityPool.initialized) {
      setIlFeeTierBps(t.liquidityPool.feeTierBps);
      setIlPoolSizeUsd(String(Math.round(t.liquidityPool.usdcReserve * 2)));
    }
    setRunCircSupply(String(t.circulatingSupply || t.initialSupply));
  };

  // Live overview stats from real platform snapshot
  const initializedPools = snapshot.tokens.filter((t) => t.liquidityPool.initialized).length;
  const doneTodoCount = PLAYBOOK_TODOS.filter((item) => Boolean(savedChecklist[item.id]?.checked)).length;
  const thinPoolCount = snapshot.tokens.filter(
    (t) => t.liquidityPool.initialized && t.liquidityPool.usdcReserve < 1000
  ).length;
  const poolHealthText =
    snapshot.tokens.length === 0
      ? 'No tokens yet'
      : initializedPools === 0
        ? 'No pools funded'
        : thinPoolCount > 0
          ? `${thinPoolCount} thin (<$1k)`
          : 'Healthy depth';

  // Launch Price, FDV & Slippage Math
  const launchMath = useMemo(() => {
    const maxS = Math.max(0, Number(calcMaxSupply) || 0);
    const circS = Math.max(0, Number(calcCircSupply) || 0);
    const usdc = Math.max(0, Number(calcPoolUsdc) || 0);
    const tok = Math.max(0, Number(calcPoolTokens) || 0);

    const price = tok > 0 ? usdc / tok : 0;
    const fdv = price * maxS;
    const mcap = price * circS;
    const floatPct = maxS > 0 ? (circS / maxS) * 100 : 0;
    const liqToMcapPct = mcap > 0 ? ((usdc * 2) / mcap) * 100 : 0;

    const k = usdc * tok;
    const buyImpact = (tradeUsd: number) => {
      if (usdc <= 0 || tok <= 0 || tradeUsd <= 0) return 0;
      const newUsdc = usdc + tradeUsd;
      const newTok = k / newUsdc;
      const tokOut = tok - newTok;
      if (tokOut <= 0) return 100;
      const execPrice = tradeUsd / tokOut;
      return ((execPrice - price) / price) * 100;
    };

    return {
      price,
      fdv,
      mcap,
      floatPct,
      liqToMcapPct,
      impact100: buyImpact(100),
      impact500: buyImpact(500),
      impact1000: buyImpact(1000),
    };
  }, [calcMaxSupply, calcCircSupply, calcPoolUsdc, calcPoolTokens]);

  // Impermanent Loss Math
  const ilMath = useMemo(() => {
    const pct = Number(ilPriceChangePct);
    const r = Number.isFinite(pct) ? Math.max(0.01, 1 + pct / 100) : 1;
    const ilRatio = (2 * Math.sqrt(r)) / (1 + r) - 1;
    const ilPct = Math.abs(ilRatio * 100);
    const poolUsd = Math.max(0, Number(ilPoolSizeUsd) || 0);
    const ilUsd = poolUsd * Math.abs(ilRatio);
    const feeRate = ilFeeTierBps / 1_000_000;
    const dailyVol30d = feeRate > 0 ? ilUsd / (feeRate * 30) : 0;
    return { r, ilPct, ilUsd, dailyVol30d, feePct: ilFeeTierBps / 10000 };
  }, [ilPriceChangePct, ilFeeTierBps, ilPoolSizeUsd]);

  // Emission & Burn Math
  const runwayMath = useMemo(() => {
    const circ = Math.max(0, Number(runCircSupply) || 0);
    const mint = Math.max(0, Number(runMonthlyMint) || 0);
    const burn = Math.max(0, Number(runMonthlyBurn) || 0);
    const treasury = Math.max(0, Number(runTreasuryTokens) || 0);
    const netMonthly = mint - burn;
    const monthlyPct = circ > 0 ? (netMonthly / circ) * 100 : 0;
    const annualizedPct = circ > 0 ? ((netMonthly * 12) / circ) * 100 : 0;
    const supply12m = Math.max(0, circ + netMonthly * 12);
    const runwayMonths = mint > 0 ? treasury / mint : Infinity;
    return { netMonthly, monthlyPct, annualizedPct, supply12m, runwayMonths };
  }, [runCircSupply, runMonthlyMint, runMonthlyBurn, runTreasuryTokens]);

  const filteredGlossary = useMemo(() => {
    const q = glossaryQuery.trim().toLowerCase();
    if (!q) return GLOSSARY_TERMS;
    return GLOSSARY_TERMS.filter(
      (g) => g.term.toLowerCase().includes(q) || g.def.toLowerCase().includes(q)
    );
  }, [glossaryQuery]);

  const filteredTodos = useMemo(() => {
    const q = todoQuery.trim().toLowerCase();
    return PLAYBOOK_TODOS.filter((item) => {
      const done = Boolean(savedChecklist[item.id]?.checked);
      if (todoFilter === 'remaining' && done) return false;
      if (todoFilter === 'done' && !done) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.summary.toLowerCase().includes(q) ||
        item.phase.toLowerCase().includes(q) ||
        item.cadence.toLowerCase().includes(q)
      );
    });
  }, [todoFilter, todoQuery, savedChecklist]);

  const groupedTodos = useMemo(() => {
    const map = new Map<string, PlaybookTodo[]>();
    for (const item of filteredTodos) {
      const list = map.get(item.phase) || [];
      list.push(item);
      map.set(item.phase, list);
    }
    return Array.from(map.entries());
  }, [filteredTodos]);

  const handleToggleTodo = async (id: string, nextChecked: boolean) => {
    setSavingId(id);
    setStatusErr(null);
    setStatusMsg(null);
    try {
      const res = await api.updateChecklistItem(id, nextChecked);
      onSnapshot(res.snapshot);
    } catch (err) {
      setStatusErr(err instanceof Error ? err.message : 'Failed to save checklist item.');
    } finally {
      setSavingId(null);
    }
  };

  const handleSaveNote = async (id: string) => {
    setSavingId(id);
    setStatusErr(null);
    setStatusMsg(null);
    try {
      const currentChecked = Boolean(savedChecklist[id]?.checked);
      const draft = noteDrafts[id] ?? savedChecklist[id]?.note ?? '';
      const res = await api.updateChecklistItem(id, currentChecked, draft);
      onSnapshot(res.snapshot);
      setStatusMsg('Manager note saved.');
    } catch (err) {
      setStatusErr(err instanceof Error ? err.message : 'Failed to save note.');
    } finally {
      setSavingId(null);
    }
  };

  const handleCopySummary = async () => {
    const lines = [
      'ArzRail Currency Manager Quick Cheat Sheet',
      `Live Tokens: ${snapshot.tokens.length} | Funded Pools: ${initializedPools}`,
      `Playbook Progress: ${doneTodoCount}/${PLAYBOOK_TODOS.length} TODOs checked`,
      'Core Rules: M*V = P*Q | Keep 5%-15%+ liquidity/MCap | 0.05% pegged, 0.30% utility, 1.00% volatile | Separate Fee Wallets from Treasury Reserves',
      'Open Remaining TODOs:',
      ...PLAYBOOK_TODOS.filter((t) => !savedChecklist[t.id]?.checked).map((t) => `- [${t.cadence}] ${t.title}`),
    ].join('\n');
    try {
      await navigator.clipboard.writeText(lines);
      setCopiedKey('cheat-summary');
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      setStatusErr('Clipboard permission denied.');
    }
  };

  const TABS: Array<{ id: PlaybookTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'economics', label: 'Core Economics', icon: BookOpen },
    { id: 'calculators', label: 'Live Calculators', icon: Calculator },
    { id: 'strategies', label: 'Strategies & Cheat Sheets', icon: Compass },
    { id: 'traps', label: 'Must-Knows & Traps', icon: ShieldAlert },
    { id: 'todos', label: `Manager TODOs (${doneTodoCount}/${PLAYBOOK_TODOS.length})`, icon: ListTodo },
  ];

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="pb-5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Token Economics &amp; Currency Manager Playbook
          </h1>
          <p className="mt-1 text-sm text-slate-600 max-w-2xl leading-relaxed">
            Plain-English monetary economics, battle-tested launch strategies, quick-reference cheat sheets, live calculators, and recurring TODOs so anyone can operate a disciplined, trustworthy token economy.
          </p>
        </div>
        <button
          type="button"
          onClick={handleCopySummary}
          className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          {copiedKey === 'cheat-summary' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
          {copiedKey === 'cheat-summary' ? 'Cheat Sheet Copied' : 'Copy Cheat Sheet'}
        </button>
      </div>

      {/* Live Snapshot Summary Strip (Single Elevation, Tabular Numerals) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-px bg-slate-200 border border-slate-200 rounded-xl overflow-hidden">
        <div className="bg-white p-4 sm:p-5">
          <div className="text-xs text-slate-500">Tracked Tokens</div>
          <div className="mt-1 text-2xl font-semibold text-slate-900 tabular-nums">{snapshot.tokens.length}</div>
          <div className="mt-1 text-xs text-slate-500">Across {snapshot.chains.filter((c) => c.status === 'active').length} active chains</div>
        </div>
        <div className="bg-white p-4 sm:p-5">
          <div className="text-xs text-slate-500">Funded USDC Pools</div>
          <div className="mt-1 text-2xl font-semibold text-slate-900 tabular-nums">
            {initializedPools} / {snapshot.tokens.length}
          </div>
          <div className="mt-1 text-xs text-slate-500">Uniswap V3 &amp; SunSwap V3</div>
        </div>
        <div className="bg-white p-4 sm:p-5">
          <div className="text-xs text-slate-500">Pool Depth Health</div>
          <div className="mt-1 text-lg sm:text-xl font-semibold text-slate-900">{poolHealthText}</div>
          <div className="mt-1 text-xs text-slate-500">Target &ge; 5%–15% of MCap</div>
        </div>
        <div className="bg-white p-4 sm:p-5">
          <div className="text-xs text-slate-500">Manager TODOs</div>
          <div className="mt-1 text-2xl font-semibold text-slate-900 tabular-nums">
            {doneTodoCount} / {PLAYBOOK_TODOS.length}
          </div>
          <div className="mt-1 text-xs text-slate-500">Saved on your server</div>
        </div>
      </div>

      {/* Segmented Navigation Bar */}
      <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl overflow-x-auto">
        {TABS.map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3.5 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                active ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      {statusErr && (
        <div className="p-3.5 rounded-lg border border-rose-200 bg-rose-50 text-xs text-rose-800">
          {statusErr}
        </div>
      )}
      {statusMsg && (
        <div className="p-3.5 rounded-lg border border-emerald-200 bg-emerald-50 text-xs text-emerald-800">
          {statusMsg}
        </div>
      )}

      {/* TAB 1: Core Economics */}
      {tab === 'economics' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {ECON_PRINCIPLES.map((p) => (
              <div key={p.number} className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-4">
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                    <span>Law {p.number}</span>
                    <span className="font-mono text-slate-700 tabular-nums">{p.formula}</span>
                  </div>
                  <h2 className="text-base font-semibold text-slate-900">{p.title}</h2>
                  <p className="text-sm text-slate-700 leading-relaxed">{p.plainRule}</p>
                  <p className="text-xs text-slate-600 leading-relaxed">{p.whyItMatters}</p>
                </div>

                <div className="pt-3 border-t border-slate-100 space-y-3">
                  <div className="text-xs text-rose-700 leading-relaxed">
                    <span className="font-semibold">Warning sign:</span> {p.redFlag}
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigate(p.actionTab)}
                    className="inline-flex items-center gap-1 min-h-[36px] text-xs font-medium text-blue-600 hover:text-blue-700 cursor-pointer"
                  >
                    {p.actionLabel} <ArrowUpRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2">
            <h3 className="text-sm font-semibold text-slate-900">Golden Rule of Monetary Management</h3>
            <p className="text-sm text-slate-600 leading-relaxed max-w-3xl">
              Great currency managers optimize for <strong className="text-slate-900">credibility and predictability</strong>, not short-term price spikes. Publish clear supply rules, back your pool with real stablecoin liquidity, keep operational gas wallets separate from long-term reserves, and never print supply faster than real user demand grows.
            </p>
          </div>
        </div>
      )}

      {/* TAB 2: Live Calculators */}
      {tab === 'calculators' && (
        <div className="space-y-6">
          {/* Calculator 1: Launch Price, FDV & Slippage */}
          <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Launch Price, Market Cap, FDV &amp; Slippage Simulator
                </h2>
                <p className="text-xs text-slate-600 mt-0.5">
                  Model your opening Uniswap V3 pool ratio before deploying real USDC. Uses exact constant-product swap math.
                </p>
              </div>
              {snapshot.tokens.length > 0 && (
                <select
                  value={calcTokenId}
                  onChange={(e) => applyLiveTokenToCalc(e.target.value)}
                  className="min-h-[44px] px-3 py-2 text-xs font-medium border border-slate-300 rounded-lg bg-white text-slate-800 cursor-pointer"
                >
                  <option value="">Load numbers from a live token...</option>
                  {snapshot.tokens.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.symbol} ({t.name})
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">Max / Total Supply</label>
                <input
                  type="number"
                  min="0"
                  value={calcMaxSupply}
                  onChange={(e) => setCalcMaxSupply(e.target.value)}
                  className={INPUT_CLASS}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">Circulating Supply</label>
                <input
                  type="number"
                  min="0"
                  value={calcCircSupply}
                  onChange={(e) => setCalcCircSupply(e.target.value)}
                  className={INPUT_CLASS}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">Initial Pool USDC ($)</label>
                <input
                  type="number"
                  min="0"
                  value={calcPoolUsdc}
                  onChange={(e) => setCalcPoolUsdc(e.target.value)}
                  className={INPUT_CLASS}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">Initial Pool Tokens</label>
                <input
                  type="number"
                  min="0"
                  value={calcPoolTokens}
                  onChange={(e) => setCalcPoolTokens(e.target.value)}
                  className={INPUT_CLASS}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-5 gap-4 pt-4 border-t border-slate-100">
              <div>
                <div className="text-xs text-slate-500">Opening Token Price</div>
                <div className="mt-1 text-lg font-semibold text-slate-900 font-mono tabular-nums">
                  {fmtUsd(launchMath.price, 4)}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500">Circulating Market Cap</div>
                <div className="mt-1 text-lg font-semibold text-slate-900 font-mono tabular-nums">
                  {fmtUsd(launchMath.mcap, 0)}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500">FDV (Max Supply)</div>
                <div className="mt-1 text-lg font-semibold text-slate-900 font-mono tabular-nums">
                  {fmtUsd(launchMath.fdv, 0)}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500">Float Ratio</div>
                <div className={`mt-1 text-lg font-semibold font-mono tabular-nums ${launchMath.floatPct < 15 ? 'text-amber-700' : 'text-slate-900'}`}>
                  {launchMath.floatPct.toFixed(1)}%
                </div>
                <div className="text-xs text-slate-500">{launchMath.floatPct < 15 ? 'Low float caution' : 'Balanced range'}</div>
              </div>
              <div>
                <div className="text-xs text-slate-500">Pool / MCap Depth</div>
                <div className={`mt-1 text-lg font-semibold font-mono tabular-nums ${launchMath.liqToMcapPct < 5 ? 'text-rose-700' : 'text-emerald-700'}`}>
                  {launchMath.liqToMcapPct.toFixed(1)}%
                </div>
                <div className="text-xs text-slate-500">Goal: 5%–15%+</div>
              </div>
            </div>

            <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-slate-600 tabular-nums">
              <span className="font-medium text-slate-800">Estimated Buy Slippage:</span>
              <span>$100 buy: <strong className="font-mono text-slate-900">+{launchMath.impact100.toFixed(2)}%</strong></span>
              <span>$500 buy: <strong className="font-mono text-slate-900">+{launchMath.impact500.toFixed(2)}%</strong></span>
              <span>$1,000 buy: <strong className="font-mono text-slate-900">+{launchMath.impact1000.toFixed(2)}%</strong></span>
            </div>
          </section>

          {/* Calculator 2 & 3 Side-by-Side */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
            <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-5 flex flex-col justify-between">
              <div className="space-y-4">
                <div>
                  <h2 className="text-base font-semibold text-slate-900">
                    Impermanent Loss &amp; Fee Break-Even
                  </h2>
                  <p className="text-xs text-slate-600 mt-0.5">
                    See how much price movement affects your liquidity pool and what daily swap volume offsets it in 30 days.
                  </p>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1.5">Price Change (%)</label>
                    <input
                      type="number"
                      value={ilPriceChangePct}
                      onChange={(e) => setIlPriceChangePct(e.target.value)}
                      className={INPUT_CLASS}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1.5">Pool Size ($)</label>
                    <input
                      type="number"
                      min="0"
                      value={ilPoolSizeUsd}
                      onChange={(e) => setIlPoolSizeUsd(e.target.value)}
                      className={INPUT_CLASS}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1.5">Fee Tier</label>
                    <select
                      value={ilFeeTierBps}
                      onChange={(e) => setIlFeeTierBps(Number(e.target.value) as 500 | 3000 | 10000)}
                      className={INPUT_CLASS}
                    >
                      <option value={500}>0.05%</option>
                      <option value={3000}>0.30%</option>
                      <option value={10000}>1.00%</option>
                    </select>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3 pt-4 border-t border-slate-100">
                <div>
                  <div className="text-xs text-slate-500">IL Rate</div>
                  <div className="mt-1 text-lg font-semibold text-rose-700 font-mono tabular-nums">
                    -{ilMath.ilPct.toFixed(2)}%
                  </div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">IL Dollar Gap</div>
                  <div className="mt-1 text-lg font-semibold text-slate-900 font-mono tabular-nums">
                    {fmtUsd(ilMath.ilUsd, 0)}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">Daily Vol (30d BE)</div>
                  <div className="mt-1 text-lg font-semibold text-slate-900 font-mono tabular-nums">
                    {fmtUsd(ilMath.dailyVol30d, 0)}
                  </div>
                </div>
              </div>
            </section>

            <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-5 flex flex-col justify-between">
              <div className="space-y-4">
                <div>
                  <h2 className="text-base font-semibold text-slate-900">
                    Mint / Burn &amp; Inflation Runway
                  </h2>
                  <p className="text-xs text-slate-600 mt-0.5">
                    Compare monthly rewards (faucets) against burns (sinks) to avoid silent currency dilution.
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1.5">Circulating Supply</label>
                    <input
                      type="number"
                      min="0"
                      value={runCircSupply}
                      onChange={(e) => setRunCircSupply(e.target.value)}
                      className={INPUT_CLASS}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1.5">Treasury Reserve</label>
                    <input
                      type="number"
                      min="0"
                      value={runTreasuryTokens}
                      onChange={(e) => setRunTreasuryTokens(e.target.value)}
                      className={INPUT_CLASS}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1.5">Monthly Mint (+)</label>
                    <input
                      type="number"
                      min="0"
                      value={runMonthlyMint}
                      onChange={(e) => setRunMonthlyMint(e.target.value)}
                      className={INPUT_CLASS}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1.5">Monthly Burn (−)</label>
                    <input
                      type="number"
                      min="0"
                      value={runMonthlyBurn}
                      onChange={(e) => setRunMonthlyBurn(e.target.value)}
                      className={INPUT_CLASS}
                    />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3 pt-4 border-t border-slate-100">
                <div>
                  <div className="text-xs text-slate-500">Annualized Net</div>
                  <div className={`mt-1 text-lg font-semibold font-mono tabular-nums ${runwayMath.annualizedPct > 15 ? 'text-rose-700' : runwayMath.annualizedPct < 0 ? 'text-emerald-700' : 'text-slate-900'}`}>
                    {runwayMath.annualizedPct >= 0 ? '+' : ''}{runwayMath.annualizedPct.toFixed(1)}%
                  </div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">12-Mo Supply</div>
                  <div className="mt-1 text-lg font-semibold text-slate-900 font-mono tabular-nums">
                    {fmtNum(runwayMath.supply12m, 0)}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">Treasury Runway</div>
                  <div className="mt-1 text-lg font-semibold text-slate-900 font-mono tabular-nums">
                    {Number.isFinite(runwayMath.runwayMonths) ? `${runwayMath.runwayMonths.toFixed(1)} mo` : '∞'}
                  </div>
                </div>
              </div>
            </section>
          </div>
        </div>
      )}

      {/* TAB 3: Strategies & Cheat Sheets */}
      {tab === 'strategies' && (
        <div className="space-y-6">
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200">
              <h2 className="text-base font-semibold text-slate-900">Token Archetype Strategy Matrix</h2>
              <p className="text-xs text-slate-600 mt-0.5">Match your supply model, pool fee tier, and value sink to what your currency actually does.</p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse min-w-[780px]">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                    <th className="py-3 px-4">Archetype</th>
                    <th className="py-3 px-4">Supply Design</th>
                    <th className="py-3 px-4">Fee Tier</th>
                    <th className="py-3 px-4">Liquidity Goal</th>
                    <th className="py-3 px-4">Primary Sink</th>
                    <th className="py-3 px-4">#1 Failure Mode</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs text-slate-700">
                  {ARCHETYPE_MATRIX.map((row) => (
                    <tr key={row.archetype} className="hover:bg-slate-50/70">
                      <td className="py-3.5 px-4 font-semibold text-slate-900">{row.archetype}</td>
                      <td className="py-3.5 px-4">{row.supply}</td>
                      <td className="py-3.5 px-4 font-mono tabular-nums text-slate-900">{row.feeTier}</td>
                      <td className="py-3.5 px-4">{row.liquidity}</td>
                      <td className="py-3.5 px-4">{row.sink}</td>
                      <td className="py-3.5 px-4 text-rose-700">{row.topRisk}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200">
                <h2 className="text-base font-semibold text-slate-900">Industry Allocation &amp; Vesting Benchmarks</h2>
                <p className="text-xs text-slate-600 mt-0.5">Standard ranges used by credible teams to avoid sudden unlock crashes.</p>
              </div>
              <div className="divide-y divide-slate-100">
                {ALLOCATION_BENCHMARKS.map((row) => (
                  <div key={row.bucket} className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2">
                    <div>
                      <div className="text-sm font-medium text-slate-900">{row.bucket}</div>
                      <div className="text-xs text-slate-600 mt-0.5">{row.vesting}</div>
                      <div className="text-xs text-slate-500 mt-0.5">{row.note}</div>
                    </div>
                    <div className="text-sm font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap shrink-0">
                      {row.range}
                    </div>
                  </div>
                ))}
              </div>
            </section>

            <section className="bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col justify-between">
              <div>
                <div className="px-5 py-4 border-b border-slate-200">
                  <h2 className="text-base font-semibold text-slate-900">DEX Fee-Tier Cheat Sheet (Uniswap V3)</h2>
                  <p className="text-xs text-slate-600 mt-0.5">One click to match fee tier with asset volatility when funding pools.</p>
                </div>
                <div className="divide-y divide-slate-100">
                  {FEE_TIER_CHEAT_SHEET.map((row) => (
                    <div key={row.tier} className="px-5 py-3.5 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-mono font-semibold text-slate-900 tabular-nums">{row.tier}</span>
                        <span className="text-xs text-slate-500 font-mono tabular-nums">Tick spacing {row.tickSpacing}</span>
                      </div>
                      <div className="text-xs font-medium text-slate-700">{row.pairType}</div>
                      <div className="text-xs text-slate-600">{row.guidance}</div>
                    </div>
                  ))}
                </div>
              </div>
              <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 text-xs text-slate-600 flex items-center justify-between gap-2">
                <span>Ready to create or fund a pool?</span>
                <button
                  type="button"
                  onClick={() => onNavigate('factory')}
                  className="inline-flex items-center gap-1 font-medium text-blue-600 hover:text-blue-700 cursor-pointer whitespace-nowrap"
                >
                  Open Token Factory <ArrowUpRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </section>
          </div>

          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200">
              <h2 className="text-base font-semibold text-slate-900">Market-Shock Response Cheat Sheet</h2>
              <p className="text-xs text-slate-600 mt-0.5">Decide your calm response before volatility hits.</p>
            </div>
            <div className="divide-y divide-slate-100">
              {SHOCK_PLAYBOOK.map((row) => (
                <div key={row.trigger} className="px-5 py-4 grid grid-cols-1 md:grid-cols-3 gap-3 text-xs leading-relaxed">
                  <div className="font-semibold text-slate-900 text-sm">{row.trigger}</div>
                  <div className="text-slate-700">
                    <span className="font-semibold text-emerald-700">Do: </span>
                    {row.doNow}
                  </div>
                  <div className="text-slate-700">
                    <span className="font-semibold text-rose-700">Avoid: </span>
                    {row.avoid}
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {/* TAB 4: Must-Knows & Traps */}
      {tab === 'traps' && (
        <div className="space-y-6">
          <section className="space-y-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900">10 Classic Mistakes Token Managers Must Avoid</h2>
              <p className="text-xs text-slate-600 mt-0.5">Every one of these has sank real projects—review this list before every major release.</p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {DEADLY_MISTAKES.map((m, idx) => (
                <div key={m.title} className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-2">
                  <div className="text-xs text-slate-500 font-mono tabular-nums">Trap {String(idx + 1).padStart(2, '0')}</div>
                  <h3 className="text-sm font-semibold text-slate-900">{m.title}</h3>
                  <p className="text-xs text-rose-700 leading-relaxed">
                    <span className="font-semibold">Symptom:</span> {m.symptom}
                  </p>
                  <p className="text-xs text-slate-700 leading-relaxed">
                    <span className="font-semibold text-slate-900">Expert standard:</span> {m.fix}
                  </p>
                </div>
              ))}
            </div>
          </section>

          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-slate-900">Plain-English Currency Manager Glossary</h2>
                <p className="text-xs text-slate-600 mt-0.5">Quick definitions for terms researchers and exchanges use every day.</p>
              </div>
              <div className="relative w-full sm:w-64">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={glossaryQuery}
                  onChange={(e) => setGlossaryQuery(e.target.value)}
                  placeholder="Search terms..."
                  className="w-full min-h-[40px] pl-9 pr-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600"
                />
              </div>
            </div>
            <div className="divide-y divide-slate-100">
              {filteredGlossary.length === 0 ? (
                <div className="px-5 py-8 text-center text-xs text-slate-500">
                  No glossary terms match "{glossaryQuery}".
                </div>
              ) : (
                filteredGlossary.map((g) => (
                  <div key={g.term} className="px-5 py-3.5 grid grid-cols-1 sm:grid-cols-4 gap-2 text-xs leading-relaxed">
                    <div className="font-semibold text-slate-900">{g.term}</div>
                    <div className="sm:col-span-3 text-slate-700">{g.def}</div>
                  </div>
                ))
              )}
            </div>
          </section>
        </div>
      )}

      {/* TAB 5: Manager TODOs */}
      {tab === 'todos' && (
        <div className="space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg w-fit">
              {(['all', 'remaining', 'done'] as TodoFilter[]).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setTodoFilter(f)}
                  className={`min-h-[36px] px-3 py-1 text-xs font-medium rounded-md transition-colors capitalize cursor-pointer ${
                    todoFilter === f ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {f}
                </button>
              ))}
            </div>
            <div className="relative w-full sm:w-72">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={todoQuery}
                onChange={(e) => setTodoQuery(e.target.value)}
                placeholder="Filter TODOs or cadence..."
                className="w-full min-h-[40px] pl-9 pr-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600"
              />
            </div>
          </div>

          {groupedTodos.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-500">
              No manager TODOs match the current filter.
            </div>
          ) : (
            groupedTodos.map(([phase, items]) => (
              <section key={phase} className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold text-slate-900">{phase}</h2>
                  <span className="text-xs text-slate-500 tabular-nums">
                    {items.filter((i) => savedChecklist[i.id]?.checked).length} / {items.length} done
                  </span>
                </div>
                <div className="divide-y divide-slate-100">
                  {items.map((item) => {
                    const entry = savedChecklist[item.id];
                    const checked = Boolean(entry?.checked);
                    const draft = noteDrafts[item.id] ?? entry?.note ?? '';
                    const isSaving = savingId === item.id;
                    return (
                      <div key={item.id} className="p-4 sm:p-5 space-y-3">
                        <div className="flex items-start gap-3">
                          <button
                            type="button"
                            disabled={isSaving}
                            onClick={() => handleToggleTodo(item.id, !checked)}
                            aria-label={checked ? `Uncheck ${item.title}` : `Check ${item.title}`}
                            className="mt-0.5 min-w-[28px] min-h-[28px] flex items-center justify-center rounded-md hover:bg-slate-100 cursor-pointer disabled:opacity-50 shrink-0"
                          >
                            {checked ? (
                              <CheckCircle2 className="w-5 h-5 text-emerald-600" />
                            ) : (
                              <Circle className="w-5 h-5 text-slate-300" />
                            )}
                          </button>
                          <div className="flex-1 min-w-0 space-y-1.5">
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
                              <span>{item.cadence}</span>
                              <span aria-hidden="true">·</span>
                              <span className={item.priority === 'Essential' ? 'text-slate-900 font-medium' : ''}>
                                {item.priority}
                              </span>
                            </div>
                            <div className={`text-sm font-semibold ${checked ? 'text-slate-500 line-through' : 'text-slate-900'}`}>
                              {item.title}
                            </div>
                            <p className="text-xs text-slate-600 leading-relaxed">{item.summary}</p>
                            <p className="text-xs text-slate-500 leading-relaxed">
                              <span className="font-medium text-slate-700">Tip:</span> {item.hint}
                            </p>

                            <div className="pt-2 flex flex-col sm:flex-row sm:items-center gap-2">
                              <input
                                type="text"
                                value={draft}
                                onChange={(e) =>
                                  setNoteDrafts((prev) => ({ ...prev, [item.id]: e.target.value }))
                                }
                                placeholder="Add private manager note (policy link, date, owner)..."
                                className="flex-1 min-h-[38px] px-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600"
                              />
                              <button
                                type="button"
                                disabled={isSaving}
                                onClick={() => handleSaveNote(item.id)}
                                className="inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                              >
                                <Save className="w-3.5 h-3.5" /> Save Note
                              </button>
                              {item.actionTab && item.actionLabel && (
                                <button
                                  type="button"
                                  onClick={() => onNavigate(item.actionTab!)}
                                  className="inline-flex items-center justify-center gap-1 min-h-[38px] px-3 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 rounded-lg hover:bg-blue-100 cursor-pointer whitespace-nowrap"
                                >
                                  {item.actionLabel} <ArrowUpRight className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            ))
          )}
        </div>
      )}
    </div>
  );
};
