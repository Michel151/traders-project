// Position sizing: how big a trade can be so that hitting the stop loses a chosen amount.
// Account currency is USD for now.
import { pipSize, type Market } from "./journal";

/** Units in one standard lot. Brokers can differ for metals, so the calculator lets you override it. */
export function defaultContractSize(symbol: string): number {
  const s = symbol.toUpperCase().replace(/[^A-Z]/g, "");
  if (s.startsWith("XAU")) return 100; // oz
  if (s.startsWith("XAG")) return 5000; // oz
  if (s.startsWith("XPT") || s.startsWith("XPD")) return 100;
  return 100_000;
}

export const baseOf = (symbol: string) => symbol.toUpperCase().replace(/[^A-Z]/g, "").slice(0, 3);
export const quoteOf = (symbol: string) => symbol.toUpperCase().replace(/[^A-Z]/g, "").slice(3, 6);

/**
 * Yahoo symbol whose price converts 1 unit of the quote currency into USD, or null if no lookup is
 * needed (quote is USD, or base is USD so the trade price itself converts).
 */
export function conversionSymbol(symbol: string): string | null {
  const q = quoteOf(symbol);
  if (q === "USD" || baseOf(symbol) === "USD") return null;
  return `${q}USD=X`;
}

export type RiskInput = {
  market: Market;
  symbol: string;
  balance: number;
  riskMode: "percent" | "amount";
  risk: number; // % of balance or USD amount
  entry: number;
  stop: number;
  target?: number;
  contractSize?: number;
  quoteToUsd?: number; // for crosses, from conversionSymbol()
};

export type RiskResult = {
  riskAmount: number; // USD the trader is willing to lose
  side: "long" | "short";
  stopDistance: number; // price distance
  stopPips?: number;
  targetPips?: number;
  pipValuePerLot?: number; // USD per pip for 1.00 lot
  lots?: number; // rounded down to 0.01
  units: number; // base units / coins / ounces
  notional: number; // USD value of the position
  actualRisk: number; // USD lost at the stop with the rounded size
  reward?: number; // USD made at the target
  rr?: number; // reward : risk
  leverage: number; // notional / balance
  error?: string;
};

export function calcRisk(i: RiskInput): RiskResult {
  const riskAmount = i.riskMode === "percent" ? (i.balance * i.risk) / 100 : i.risk;
  const stopDistance = Math.abs(i.entry - i.stop);
  const side = i.stop < i.entry ? "long" : "short";
  const empty = { riskAmount, side, stopDistance, units: 0, notional: 0, actualRisk: 0, leverage: 0 } as RiskResult;
  if (!(i.entry > 0) || !(i.stop > 0)) return { ...empty, error: "Enter the entry and stop-loss prices." };
  if (!stopDistance) return { ...empty, error: "The stop loss must be different from the entry." };
  if (!(riskAmount > 0)) return { ...empty, error: "Enter how much you want to risk." };
  if (i.target !== undefined && i.target > 0 && (side === "long" ? i.target <= i.entry : i.target >= i.entry))
    return { ...empty, error: `For a ${side} trade the take profit must be ${side === "long" ? "above" : "below"} the entry.` };

  const targetDistance = i.target && i.target > 0 ? Math.abs(i.target - i.entry) : undefined;

  if (i.market === "crypto") {
    const units = riskAmount / stopDistance; // coins (linear USDT contracts)
    const notional = units * i.entry;
    const reward = targetDistance ? units * targetDistance : undefined;
    return {
      riskAmount,
      side,
      stopDistance,
      units,
      notional,
      actualRisk: riskAmount,
      reward,
      rr: targetDistance ? targetDistance / stopDistance : undefined,
      leverage: i.balance > 0 ? notional / i.balance : 0,
    };
  }

  // Forex & metals
  const pip = pipSize(i.symbol);
  const contract = i.contractSize || defaultContractSize(i.symbol);
  const quote = quoteOf(i.symbol);
  let toUsd: number | undefined;
  if (quote === "USD") toUsd = 1;
  else if (baseOf(i.symbol) === "USD") toUsd = 1 / i.entry;
  else toUsd = i.quoteToUsd;
  if (!toUsd || !Number.isFinite(toUsd)) return { ...empty, error: `Need the ${quote}/USD rate to value a pip. Enter it below.` };

  const pipValuePerLot = pip * contract * toUsd;
  const stopPips = stopDistance / pip;
  const rawLots = riskAmount / (stopPips * pipValuePerLot);
  const lots = Math.floor(rawLots * 100 + 1e-9) / 100;
  const units = lots * contract;
  const actualRisk = lots * stopPips * pipValuePerLot;
  const baseToUsd = baseOf(i.symbol) === "USD" ? 1 : i.entry * toUsd; // value of 1 base unit in USD
  const notional = units * baseToUsd;
  const targetPips = targetDistance !== undefined ? targetDistance / pip : undefined;
  return {
    riskAmount,
    side,
    stopDistance,
    stopPips,
    targetPips,
    pipValuePerLot,
    lots,
    units,
    notional,
    actualRisk,
    reward: targetPips !== undefined ? lots * targetPips * pipValuePerLot : undefined,
    rr: targetDistance !== undefined ? targetDistance / stopDistance : undefined,
    leverage: i.balance > 0 ? notional / i.balance : 0,
    error: lots < 0.01 ? `The stop is too wide for this risk: the size is below 0.01 lot (exact ${rawLots.toFixed(4)}).` : undefined,
  };
}
