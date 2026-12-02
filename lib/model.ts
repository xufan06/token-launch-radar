// Token Launch Radar: the model. One sealed DefiLlama snapshot in, one ranked board out.
//
// The board ranks every protocol that records no token and is not a wrapped, staked or bridged
// product of one that trades. The screen is the snapshot watchlist's own rule with its TVL floor
// removed: the watchlist is a floor, never a ceiling, so the radar applies the same test at every
// size and ranks what passes, from the largest pre-token protocol down.
//
// The implied value is priced off the market itself, not off a fixed constant. Protocols whose
// token already trades reveal what a dollar of TVL is worth in each category: the model takes the
// median market-cap-to-TVL ratio of the live protocols in a protocol's own category (a documented
// family of categories, or the whole live market, when a category has too few live peers), shrunk
// toward the market median by the peer count so a thin group cannot shout, then adjusts for the
// protocol's own seven-day TVL growth and for how long it has run with no token:
//
//   implied = tvl_usd x category_multiple x growth_multiplier x maturity_multiplier
//
// Every figure comes from the snapshot's own fields. No protocol name is ever special-cased: the
// same functions score every row, and the dashboard restates the model and recomputes each row.

/** The snapshot's protocol entry: exactly the ten fields the sealed input carries. */
export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The model's stated constants: the dashboard prints them and the sandbox may change them. */
export interface ModelConstants {
  /** A live peer's market-cap-to-TVL ratio is kept when inside this band. */
  ratio_min: number;
  ratio_max: number;
  /** Live peers a category (or family) needs before its own median is trusted. */
  min_peers: number;
  /** Credibility weight: a group's median is pulled toward the market median as if the market had this many extra peers. */
  shrink_peers: number;
  /** The final multiple is kept inside this band, whatever a thin group says. */
  multiple_min: number;
  multiple_max: number;
  /** change_7d is clamped to this band before it moves the value. */
  growth_floor: number;
  growth_cap: number;
  /** How much of the clamped growth passes into the value. */
  growth_weight: number;
  /** The maturity multiplier runs from maturity_floor to maturity_floor + maturity_range. */
  maturity_floor: number;
  maturity_range: number;
  /** Days over which the maturity multiplier reaches its top. */
  maturity_days: number;
  /** The age a protocol with no listed_at is scored with. */
  unknown_age_days: number;
}

export const MODEL: ModelConstants = {
  ratio_min: 0.01,
  ratio_max: 25,
  min_peers: 3,
  shrink_peers: 6,
  multiple_min: 0.02,
  multiple_max: 1.5,
  growth_floor: -40,
  growth_cap: 80,
  growth_weight: 0.5,
  maturity_floor: 0.7,
  maturity_range: 0.5,
  maturity_days: 1825,
  unknown_age_days: 365,
};

/** The model's version label: the dashboard names it and the board's rows carry it. */
export const MODEL_VERSION = 'radar-2';

/** How many live-token protocols the dashboard's Live view carries, by market cap. */
export const LIVE_ROWS = 24;

/**
 * Category families: categories whose live tokens price alike, grouped so a thin category still
 * gets an empirical multiple. A category not listed here is its own family.
 */
export const FAMILIES: Record<string, string> = {
  'Risk Curators': 'Curators & allocators',
  'Onchain Capital Allocator': 'Curators & allocators',
  'Liquidity Manager': 'Curators & allocators',
  'Collateral Markets': 'Curators & allocators',
  'Collateral Management': 'Curators & allocators',
  'CDP Manager': 'Curators & allocators',
  Derivatives: 'Derivatives',
  'Interest Rate Derivatives': 'Derivatives',
  Options: 'Derivatives',
  Yield: 'Yield',
  'Yield Aggregator': 'Yield',
  Farm: 'Yield',
  'Leveraged Farming': 'Yield',
  Lending: 'Lending',
  'Uncollateralized Lending': 'Lending',
  CDP: 'Lending',
  'Stablecoin Wrapper': 'Stablecoins & BTC',
  'Dual-Token Stablecoin': 'Stablecoins & BTC',
  'Anchor BTC': 'Stablecoins & BTC',
  'Decentralized BTC': 'Stablecoins & BTC',
  Restaking: 'Staking',
  'Staking Pool': 'Staking',
};

/** The family a category prices with. */
export function familyOf(category: string | null): string {
  if (category === null) return 'Uncategorised';
  return FAMILIES[category] ?? category;
}

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** Categories that are a wrapped, staked or bridged product of a token that already trades. */
const DERIVATIVE_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);
/** Names that begin with an exchange's name are that exchange's product, not a launch of their own. */
const EXCHANGE_PREFIXES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];
/** A name ending in a version marker is a later pool of a protocol that already exists. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
/** Whole words that mark a wrapped or staked product in a name. */
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;

/**
 * Why a pre-token protocol is set aside as a derivative of a token that trades, or null when it is
 * a launch candidate of its own. This is the watchlist's own screen, word for word, at any TVL.
 */
export function derivativeReason(p: SnapshotProtocol): string | null {
  if (p.category !== null && DERIVATIVE_CATEGORIES.has(p.category)) return `category ${p.category}`;
  if (WRAPPED_WORD.test(p.name)) return 'name carries wrapped, staked or staking';
  for (const ex of EXCHANGE_PREFIXES) if (p.name.startsWith(ex)) return `name begins with ${ex}`;
  if (VERSIONED.test(p.name)) return 'name ends in a version marker';
  return null;
}

/** Whether the board may rank a protocol: it records no token and passes the derivative screen. */
export function isRankable(p: SnapshotProtocol): boolean {
  return isPreToken(p) && derivativeReason(p) === null;
}

const DAY_MS = 86_400_000;

/** A whole day count from `listedAt` to `asOf`, clamped at zero; null when either date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** The median of a non-empty list of numbers. */
function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

/** One peer group's pricing: the median market-cap-to-TVL ratio of its live protocols. */
export interface PeerPricing {
  multiple: number;
  peers: number;
}

/** The model's peer tables, all computed from the snapshot's live-token protocols. */
export interface PeerTables {
  byCategory: Map<string, PeerPricing>;
  byFamily: Map<string, PeerPricing>;
  market: PeerPricing;
}

/**
 * What the market pays for a dollar of TVL, by category and by family: for every protocol whose
 * token already trades, its market cap over its TVL, kept inside the model's stated band, grouped
 * and medianed. A group is only priced when it holds at least one usable peer.
 */
export function peerTables(snapshot: Snapshot, model: ModelConstants = MODEL): PeerTables {
  const byCategoryRaw = new Map<string, number[]>();
  const byFamilyRaw = new Map<string, number[]>();
  const all: number[] = [];
  const push = (map: Map<string, number[]>, key: string, v: number): void => {
    const list = map.get(key);
    if (list === undefined) map.set(key, [v]);
    else list.push(v);
  };
  for (const p of snapshot.protocols) {
    if (isPreToken(p) || p.mcap_usd === null || p.mcap_usd <= 0 || p.tvl_usd <= 0) continue;
    const ratio = p.mcap_usd / p.tvl_usd;
    if (ratio < model.ratio_min || ratio > model.ratio_max) continue;
    push(byCategoryRaw, p.category ?? 'Uncategorised', ratio);
    push(byFamilyRaw, familyOf(p.category), ratio);
    all.push(ratio);
  }
  const price = (map: Map<string, number[]>): Map<string, PeerPricing> => {
    const out = new Map<string, PeerPricing>();
    for (const [key, values] of map) out.set(key, { multiple: round4(median(values)), peers: values.length });
    return out;
  };
  const byCategory = price(byCategoryRaw);
  const byFamily = price(byFamilyRaw);
  const market: PeerPricing = { multiple: round4(median(all)), peers: all.length };
  // Credibility shrinkage: a group's own median counts for its peer count, the market median for
  // shrink_peers more, and the result is kept inside the model's stated band. A group priced off
  // hundreds of peers barely moves; a group of three is mostly the market speaking.
  const shrink = (map: Map<string, PeerPricing>): Map<string, PeerPricing> => {
    const out = new Map<string, PeerPricing>();
    for (const [key, t] of map) {
      const pulled = (t.peers * t.multiple + model.shrink_peers * market.multiple) / (t.peers + model.shrink_peers);
      out.set(key, { multiple: round4(Math.min(model.multiple_max, Math.max(model.multiple_min, pulled))), peers: t.peers });
    }
    return out;
  };
  return { byCategory: shrink(byCategory), byFamily: shrink(byFamily), market };
}

/** Which peer group priced a protocol, and what it said. */
export interface MultipleBasis {
  multiple: number;
  peers: number;
  /** 'category', 'family' or 'market': the group the multiple came from. */
  basis: 'category' | 'family' | 'market';
  /** The group's name: the category, the family, or 'all live protocols'. */
  group: string;
}

/** A protocol's multiple: its category's own median when it has enough live peers, else its family's, else the market's. */
export function multipleFor(p: SnapshotProtocol, tables: PeerTables, model: ModelConstants = MODEL): MultipleBasis {
  const category = p.category ?? 'Uncategorised';
  const own = tables.byCategory.get(category);
  if (own !== undefined && own.peers >= model.min_peers) return { multiple: own.multiple, peers: own.peers, basis: 'category', group: category };
  const family = familyOf(p.category);
  const kin = tables.byFamily.get(family);
  if (kin !== undefined && kin.peers >= model.min_peers) return { multiple: kin.multiple, peers: kin.peers, basis: 'family', group: family };
  return { multiple: tables.market.multiple, peers: tables.market.peers, basis: 'market', group: 'all live protocols' };
}

/** The full arithmetic of one protocol's implied value, every factor named. */
export interface Valuation {
  implied: number;
  age: number | null;
  multiple: number;
  multiplePeers: number;
  multipleBasis: 'category' | 'family' | 'market';
  multipleGroup: string;
  growthPct: number;
  growthMultiplier: number;
  maturityMultiplier: number;
}

/** One protocol's implied value under the model, from the snapshot's figures alone. */
export function impliedValue(p: SnapshotProtocol, asOf: string, tables: PeerTables, model: ModelConstants = MODEL): Valuation {
  const age = ageDays(asOf, p.listed_at);
  const basis = multipleFor(p, tables, model);
  const rawGrowth = p.change_7d === null ? 0 : p.change_7d;
  const growthPct = Math.min(model.growth_cap, Math.max(model.growth_floor, rawGrowth));
  const growthMultiplier = 1 + (growthPct / 100) * model.growth_weight;
  const ageForModel = age ?? model.unknown_age_days;
  const maturityMultiplier = model.maturity_floor + (Math.min(Math.max(ageForModel, 0), model.maturity_days) / model.maturity_days) * model.maturity_range;
  const implied = Math.max(1, Math.round(p.tvl_usd * basis.multiple * growthMultiplier * maturityMultiplier));
  return {
    implied,
    age,
    multiple: basis.multiple,
    multiplePeers: basis.peers,
    multipleBasis: basis.basis,
    multipleGroup: basis.group,
    growthPct,
    growthMultiplier: round4(growthMultiplier),
    maturityMultiplier: round4(maturityMultiplier),
  };
}

// ---------------------------------------------------------------- farm plans

/** How much capital one farm position needs, from the protocol's own TVL. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 1_000_000_000) return 250;
  if (p.tvl_usd >= 100_000_000) return 150;
  if (p.tvl_usd >= 10_000_000) return 100;
  return 50;
}

/** The gas a step on the protocol's first chain roughly costs, by the chain's fee tier. */
function gasFor(chain: string): string {
  if (chain === 'Ethereum') return '$8-15 of gas on Ethereum';
  if (chain === 'Solana' || chain === 'Base' || chain === 'Arbitrum' || chain === 'Optimism' || chain === 'Polygon' || chain === 'BSC' || chain === 'Avalanche') return 'under $2 of gas';
  return 'about $3 of gas';
}

/** How long to hold, from the protocol's age: younger protocols get a longer qualifying window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 45;
  if (age < 180) return 60;
  if (age < 365) return 45;
  if (age < 730) return 35;
  return 30;
}

/** The second chain a protocol names, for plans that spread activity, or null. */
function secondChain(p: SnapshotProtocol): string | null {
  return p.chains.length > 1 ? p.chains[1]! : null;
}

/**
 * The two protocol-specific actions of a plan, by category family: what a farmer actually does in
 * this kind of protocol. Each returns [open the position, work the position].
 */
function actionsFor(p: SnapshotProtocol, capital: number, chain: string): [string, string] {
  const name = p.name;
  const fam = familyOf(p.category);
  const c = (p.category ?? '').toLowerCase();
  if (fam === 'Lending' || c.includes('cdp')) {
    return [
      `Supply $${capital} of USDC to ${name} on ${chain} as collateral, then borrow about 40% of it back in the same asset so the position counts on both sides of the market.`,
      `Repay and re-borrow a small slice once a week to keep the account active, and never let the health factor fall below 1.6 if rates move.`,
    ];
  }
  if (c.includes('dex')) {
    return [
      `Provide $${capital} of liquidity to ${name}'s busiest stable or ETH pool on ${chain}, split evenly on both sides of the pair.`,
      `Make two small swaps a week through ${name}'s own interface and claim any trading fees it lets liquidity providers collect.`,
    ];
  }
  if (fam === 'Yield') {
    return [
      `Deposit $${capital} of USDC into ${name}'s main vault on ${chain} and keep the vault shares in the same wallet.`,
      `Harvest or compound the vault's yield once a week from ${name}'s own page so the deposit shows a season of activity, not one visit.`,
    ];
  }
  if (fam === 'Curators & allocators') {
    return [
      `Deposit $${capital} of USDC into a ${name} vault on ${chain}: pick the vault with the most deposits that this curator manages.`,
      `Split a second, smaller deposit into another ${name} vault on a different asset, and check the curator's vault page weekly for new vaults to join early.`,
    ];
  }
  if (fam === 'Derivatives') {
    return [
      `Deposit $${capital} of USDC as margin on ${name} and open one small position hedged on a second venue, so the account trades without carrying market risk.`,
      `Place two or three small trades a week on ${name} to build volume history, closing each within the day it was opened.`,
    ];
  }
  if (c.includes('rwa')) {
    return [
      `Complete ${name}'s onboarding on ${chain} and mint $${capital} of its yield-bearing asset; some RWA issuers ask for KYC before the first mint.`,
      `Hold the minted asset and claim its yield on the schedule ${name} publishes, keeping every claim receipt in the farm log.`,
    ];
  }
  if (c.includes('basis')) {
    return [
      `Deposit $${capital} of USDC or staked ETH into ${name}'s basis vault on ${chain}, which runs the hedged position for you.`,
      `Add a small top-up once a month while the position seasons, and watch the vault's funding-rate page for a negative stretch before adding more.`,
    ];
  }
  if (c.includes('chain')) {
    return [
      `Bridge $${capital} of USDC to ${name}'s chain and make it the wallet you transact from there for the season.`,
      `Use two or three of the chain's own apps each week (a swap, a lend, a mint) so the wallet shows real activity on ${name}, not one bridge in and out.`,
    ];
  }
  if (c.includes('prediction')) {
    return [
      `Fund the account with $${capital} of USDC and take one small position in ${name}'s most liquid market.`,
      `Trade in two or three markets a week at small size, settling each position as its market resolves.`,
    ];
  }
  if (c.includes('insurance')) {
    return [
      `Buy $${capital} of cover from ${name} on ${chain} against a position you actually hold, and keep the policy NFT in the wallet.`,
      `Renew the cover when it lapses rather than letting the policy history end after a single purchase.`,
    ];
  }
  if (fam === 'Staking') {
    return [
      `Stake $${capital} of the chain's asset through ${name} on ${chain} and keep the staking receipt token in the same wallet.`,
      `Claim or compound the staking rewards weekly from ${name}'s page, and add a small top-up once a month.`,
    ];
  }
  return [
    `Deposit $${capital} of USDC into ${name} on ${chain} through its own app and keep the position open.`,
    `Repeat one qualifying action a week in ${name}'s app (a deposit, a swap or a vote) so the wallet builds a season of history.`,
  ];
}

/** Keep a step inside the gate's 20 to 600 characters once trimmed. */
function fitStep(s: string): string {
  const t = s.trim();
  if (t.length > 600) return `${t.slice(0, 596)}...`;
  if (t.length < 20) return `${t} Keep the position open and log it.`;
  return t;
}

/**
 * A protocol's farm plan: six steps, each a concrete action with what it costs and how long it
 * takes, derived from the protocol's own record (category, chains, TVL, age) and nothing else.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): string[] {
  const chain = p.chains.length > 0 ? p.chains[0]! : 'its main chain';
  const other = secondChain(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const gas = gasFor(chain);
  const [open, work] = actionsFor(p, capital, chain);
  const steps = [
    `Open a fresh wallet for this farm and fund it from your main wallet in one transfer, keeping the seed phrase offline. Cost: ${gas} for the funding move. Time: 10 minutes.`,
    `${open} Cost: $${capital} of capital plus ${gas}. Time: 15 minutes to set up.`,
    `${work} Cost: about $2 of gas a week. Time: 10 minutes a week.`,
    other === null
      ? `Hold the position for at least ${hold} days so it is live across several weekly snapshots, and check it twice a week. Cost: the $${capital} stays in the position. Time: ${hold} days.`
      : `Hold the position for at least ${hold} days, and in the second week repeat one small action on ${other}, the protocol's next chain, so the wallet is active on two chains. Cost: the $${capital} stays in the position, plus under $2 of gas on ${other}. Time: ${hold} days.`,
    `Once a week, open ${p.name}'s own points, rewards or governance page from the link in its app and screenshot the wallet's standing into your farm log. Cost: nothing to check, and never pay a third party to claim. Time: 5 minutes a week.`,
    `When you decide to exit, withdraw in the reverse order you entered, claim anything the app shows as claimable first, and write the wallet, dates and every transaction hash into the farm log. Cost: ${gas} to unwind. Time: 20 minutes.`,
  ];
  return steps.map(fitStep);
}

// ---------------------------------------------------------------- the board

/** One row of board.json: the ranked board's row, with the model's arithmetic on it. */
export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
  token_status: 'pre-token';
  on_watchlist: boolean;
  age_days: number | null;
  implied_value_usd: number;
  model: {
    version: string;
    multiple: number;
    multiple_peers: number;
    multiple_basis: 'category' | 'family' | 'market';
    multiple_group: string;
    growth_pct: number;
    growth_multiplier: number;
    maturity_multiplier: number;
    age_days: number | null;
  };
  farm_steps: string[];
}

/** The dashboard's view of one row: the board row's figures, its farm plan and its set-aside peers. */
export interface RadarRow extends BoardRow {
  /** Live protocols in this row's category, the peers its multiple came from, largest first. */
  peers_live: { name: string; mcap_usd: number; tvl_usd: number; ratio: number }[];
}

/** A live-token protocol: it already trades, so the board shows the market's own value, not a model's. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
  ratio: number | null;
}

/** One line of the model's peer table, for the dashboard's Model view. */
export interface PeerLine {
  group: string;
  kind: 'category' | 'family';
  peers: number;
  multiple: number;
}

/** Everything the dashboard renders, from the snapshot. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  market_multiple: number;
  market_peers: number;
  peer_table: PeerLine[];
  scanned_size: number;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  derivative_size: number;
  live_size: number;
  rows: RadarRow[];
  live: LiveRow[];
}

/** The protocols the board ranks, strongest first, with ranks 1..n. */
export function buildBoard(snapshot: Snapshot, tables: PeerTables, model: ModelConstants = MODEL): BoardRow[] {
  const scored = snapshot.protocols
    .filter(isRankable)
    .map((p) => ({ p, v: impliedValue(p, snapshot.as_of, tables, model) }));
  scored.sort((a, b) => b.v.implied - a.v.implied || b.p.tvl_usd - a.p.tvl_usd || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  const watch = new Set(snapshot.watchlist);
  return scored.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    mcap_usd: s.p.mcap_usd,
    listed_at: s.p.listed_at,
    gecko_id: s.p.gecko_id,
    symbol: s.p.symbol,
    token_status: 'pre-token' as const,
    on_watchlist: watch.has(s.p.slug),
    age_days: s.v.age,
    implied_value_usd: s.v.implied,
    model: {
      version: MODEL_VERSION,
      multiple: s.v.multiple,
      multiple_peers: s.v.multiplePeers,
      multiple_basis: s.v.multipleBasis,
      multiple_group: s.v.multipleGroup,
      growth_pct: s.v.growthPct,
      growth_multiplier: s.v.growthMultiplier,
      maturity_multiplier: s.v.maturityMultiplier,
      age_days: s.v.age,
    },
    farm_steps: farmSteps(s.p, s.v.age),
  }));
}

/** The live peers a row's detail view shows: its category's trading protocols, by market cap. */
function livePeers(p: SnapshotProtocol, snapshot: Snapshot, model: ModelConstants): { name: string; mcap_usd: number; tvl_usd: number; ratio: number }[] {
  return snapshot.protocols
    .filter((q) => !isPreToken(q) && q.category === p.category && q.mcap_usd !== null && q.mcap_usd > 0 && q.tvl_usd > 0)
    .map((q) => ({ name: q.name, mcap_usd: q.mcap_usd!, tvl_usd: q.tvl_usd, ratio: round4(q.mcap_usd! / q.tvl_usd) }))
    .filter((q) => q.ratio >= model.ratio_min && q.ratio <= model.ratio_max)
    .sort((a, b) => b.mcap_usd - a.mcap_usd)
    .slice(0, 5);
}

/** The live-token protocols, by market cap, for the dashboard's Live view. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p))
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0))
    .slice(0, LIVE_ROWS)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
      ratio: p.mcap_usd !== null && p.tvl_usd > 0 ? round4(p.mcap_usd / p.tvl_usd) : null,
    }));
}

/** Everything the dashboard renders: the board, the live set, the peer table and the model. */
export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const tables = peerTables(snapshot, model);
  const board = buildBoard(snapshot, tables, model);
  const bySlug = new Map(snapshot.protocols.map((p) => [p.slug, p]));
  const rows: RadarRow[] = board.map((row) => ({ ...row, peers_live: livePeers(bySlug.get(row.slug)!, snapshot, model) }));
  const peerTable: PeerLine[] = [
    ...[...tables.byCategory.entries()].map(([group, t]) => ({ group, kind: 'category' as const, peers: t.peers, multiple: t.multiple })),
    ...[...tables.byFamily.entries()].map(([group, t]) => ({ group, kind: 'family' as const, peers: t.peers, multiple: t.multiple })),
  ].sort((a, b) => b.peers - a.peers || (a.group < b.group ? -1 : a.group > b.group ? 1 : 0));
  const watch = new Set(snapshot.watchlist);
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model,
    model_version: MODEL_VERSION,
    market_multiple: tables.market.multiple,
    market_peers: tables.market.peers,
    peer_table: peerTable,
    scanned_size: snapshot.protocols.length,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: board.filter((r) => !watch.has(r.slug)).length,
    derivative_size: snapshot.protocols.filter((p) => isPreToken(p) && derivativeReason(p) !== null).length,
    live_size: snapshot.protocols.filter((p) => !isPreToken(p)).length,
    rows,
    live: liveRows(snapshot),
  };
  return { board, radar };
}

/** Why a board is not one the gate will take, or null: coverage, ranks, order, one shared implied value, and farm steps. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) return `the board holds ${board.length} rows, outside 100 to 4000`;
  const slugs = new Set(board.map((r) => r.slug));
  if (slugs.size !== board.length) return 'a slug appears twice on the board';
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  for (let i = 0; i < board.length; i++) {
    if (board[i]!.rank !== i + 1) return `rank ${i + 1} is ${board[i]!.rank}`;
    if (i > 0 && board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  }
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) return `${r.slug} has ${r.farm_steps.length} farm steps`;
    for (const s of r.farm_steps) {
      const t = s.trim();
      if (t.length < 20 || t.length > 600) return `${r.slug} has a farm step of ${t.length} characters`;
    }
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0 || r.implied_value_usd > 100_000_000_000_000) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return {
    as_of: o.as_of,
    source: o.source,
    floor_usd: o.floor_usd,
    protocols,
    watchlist: o.watchlist as string[],
  };
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
