import { hashString } from "@/lib/utils";

/**
 * Money rules. Everything is integer minor units (cents). No floating point
 * arithmetic ever decides who owes what.
 */

export const MAX_AMOUNT_MINOR = 9_999_999_999; // 99,999,999.99

export function currencyFactor(currency: string): number {
  return ["JPY", "KRW", "VND", "CLP", "ISK"].includes(currency.toUpperCase()) ? 1 : 100;
}

export function currencyDecimals(currency: string): number {
  return currencyFactor(currency) === 1 ? 0 : 2;
}

/**
 * Parse a human amount ("12.50", "1,234.5", "12,50", "€ 8") into integer minor units.
 * Returns null for anything invalid, negative, over-precise or above the safe cap.
 */
export function parseAmountToMinor(input: string, currency = "INR"): number | null {
  if (typeof input !== "string") return null;
  let s = input.trim().replace(/[\s\u00a0]/g, "").replace(/[€$£₹¥₣]/g, "");
  if (s.startsWith("+")) s = s.slice(1);
  if (s === "" || s.startsWith("-")) return null;
  const decimals = currencyDecimals(currency);
  const hasComma = s.includes(",");
  const hasDot = s.includes(".");
  if (hasComma && hasDot) {
    // "1,234.56" → commas are thousand separators
    s = s.replace(/,/g, "");
  } else if (hasComma) {
    const after = s.split(",")[1] ?? "";
    if (decimals > 0 && after.length > 0 && after.length <= 2) s = s.replace(",", ".");
    else s = s.replace(/,/g, "");
  }
  const re = decimals === 0 ? /^\d+$/ : new RegExp(`^\\d+(\\.\\d{1,${decimals}})?$`);
  if (!re.test(s)) return null;
  const [wholePart, fracPart = ""] = s.split(".");
  if (!/^\d{1,12}$/.test(wholePart)) return null;
  const whole = Number(wholePart);
  const frac = decimals === 0 ? 0 : Number(fracPart.padEnd(decimals, "0"));
  const minor = whole * currencyFactor(currency) + frac;
  if (!Number.isSafeInteger(minor) || minor > MAX_AMOUNT_MINOR) return null;
  return minor;
}

export function minorToInput(minor: number, currency = "INR"): string {
  const decimals = currencyDecimals(currency);
  if (decimals === 0) return String(minor);
  const sign = minor < 0 ? "-" : "";
  const abs = Math.abs(minor);
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, "0")}`;
}

export function formatMoney(minor: number, currency = "INR", opts: { withDecimals?: boolean } = {}): string {
  const code = currency.toUpperCase();
  const decimals = currencyDecimals(code);
  const value = decimals === 0 ? minor : minor / 100;
  const locale = code === "INR" ? "en-IN" : "en";
  try {
    return new Intl.NumberFormat(locale, {
      style: "currency",
      currency: code,
      minimumFractionDigits: opts.withDecimals === false && decimals > 0 ? 0 : decimals,
      maximumFractionDigits: opts.withDecimals === false && decimals > 0 ? 0 : decimals,
    }).format(value);
  } catch {
    return `${code} ${(minor / 100).toFixed(2)}`;
  }
}

/** Signed display for balances: "+₹1,250.00" / "−₹400.00" / "₹0.00". */
export function formatSignedMoney(minor: number, currency = "INR"): string {
  if (minor === 0) return formatMoney(0, currency);
  const sign = minor > 0 ? "+" : "−";
  return `${sign}${formatMoney(Math.abs(minor), currency)}`;
}

export function sumMinor(values: number[]): number {
  return values.reduce((acc, v) => acc + v, 0);
}

/**
 * Equal split. Each participant gets floor(total / n); the `total mod n` extra
 * minor units go to the first participants in a rotation determined by `rotationSeed`,
 * so the same people are not always the ones paying the odd cent.
 */
export function allocateEqual(totalMinor: number, participantIds: string[], rotationSeed: string): Record<string, number> {
  const ids = Array.from(new Set(participantIds));
  const n = ids.length;
  if (n === 0) throw new Error("At least one participant is required");
  if (!Number.isSafeInteger(totalMinor) || totalMinor < 0) throw new Error("Amount must be a non-negative integer");
  const base = Math.floor(totalMinor / n);
  const remainder = totalMinor - base * n;
  const start = hashString(rotationSeed) % n;
  const out: Record<string, number> = {};
  ids.forEach((id, index) => {
    const rotatedIndex = (index - start + n) % n;
    out[id] = base + (rotatedIndex < remainder ? 1 : 0);
  });
  return out;
}

/** Exact amounts: the caller states what each participant owes; the sum must match. */
export function allocateExact(
  totalMinor: number,
  entries: Array<{ userId: string; amountMinor: number }>,
): { ok: true; shares: Record<string, number> } | { ok: false; error: string } {
  if (entries.length === 0) return { ok: false, error: "Choose at least one participant." };
  const seen = new Set<string>();
  for (const e of entries) {
    if (seen.has(e.userId)) return { ok: false, error: "Each person can only appear once." };
    seen.add(e.userId);
    if (!Number.isSafeInteger(e.amountMinor) || e.amountMinor < 0) {
      return { ok: false, error: "Amounts must be valid and not negative." };
    }
  }
  const sum = sumMinor(entries.map((e) => e.amountMinor));
  if (sum !== totalMinor) {
    const diff = totalMinor - sum;
    return {
      ok: false,
      error:
        diff > 0
          ? `Amounts are ${formatMoney(diff, "INR").replace(/^[^\d-]+/, "")} short of the total.`
          : "Amounts add up to more than the total.",
    };
  }
  const shares: Record<string, number> = {};
  for (const e of entries) shares[e.userId] = e.amountMinor;
  return { ok: true, shares };
}

/**
 * Proportional split by weights using the largest-remainder method.
 * Weights are converted to integers (×1000) and the leftover minor units go to
 * the largest fractional remainders; ties break by the rotation order.
 */
export function allocateShares(
  totalMinor: number,
  entries: Array<{ userId: string; weight: number }>,
  rotationSeed: string,
): { ok: true; shares: Record<string, number> } | { ok: false; error: string } {
  if (entries.length === 0) return { ok: false, error: "Choose at least one participant." };
  if (!Number.isSafeInteger(totalMinor) || totalMinor < 0) return { ok: false, error: "Invalid total." };
  const seen = new Set<string>();
  const scaled: Array<{ userId: string; weight: number; index: number }> = [];
  for (const [index, e] of entries.entries()) {
    if (seen.has(e.userId)) return { ok: false, error: "Each person can only appear once." };
    seen.add(e.userId);
    if (!Number.isFinite(e.weight) || e.weight <= 0) return { ok: false, error: "Shares must be greater than zero." };
    const w = Math.round(e.weight * 1000);
    if (w <= 0) return { ok: false, error: "Shares must be greater than zero." };
    scaled.push({ userId: e.userId, weight: w, index });
  }
  const totalWeight = scaled.reduce((acc, s) => acc + BigInt(s.weight), 0n);
  if (totalWeight <= 0n) return { ok: false, error: "Total weight must be greater than zero." };
  const total = BigInt(totalMinor);
  const parts = scaled.map((s) => {
    const numerator = total * BigInt(s.weight);
    return {
      userId: s.userId,
      base: numerator / totalWeight,
      remainder: numerator % totalWeight,
      index: s.index,
    };
  });
  let assigned = parts.reduce((acc, p) => acc + p.base, 0n);
  const leftover = Number(total - assigned);
  const n = parts.length;
  const start = hashString(rotationSeed) % n;
  const rotatedRank = (index: number) => (index - start + n) % n;
  const order = [...parts].sort((a, b) => {
    if (a.remainder !== b.remainder) return a.remainder > b.remainder ? -1 : 1;
    return rotatedRank(a.index) - rotatedRank(b.index);
  });
  for (let i = 0; i < leftover; i++) {
    order[i % n].base += 1n;
    assigned += 1n;
  }
  const shares: Record<string, number> = {};
  for (const p of order.length ? parts : []) shares[p.userId] = Number(p.base);
  return { ok: true, shares };
}

/** Validate an arbitrary share map against the total (used by repo write guards). */
export function sharesAreValid(totalMinor: number, shares: Array<{ userId: string; shareMinor: number }>): boolean {
  if (!Number.isSafeInteger(totalMinor) || totalMinor <= 0 || shares.length === 0) return false;
  let sum = 0;
  for (const s of shares) {
    if (!Number.isSafeInteger(s.shareMinor) || s.shareMinor < 0) return false;
    sum += s.shareMinor;
  }
  return sum === totalMinor;
}

/* ── Balances & settle-up ────────────────────────────────────────────────── */

export interface MemberBalance {
  userId: string;
  paidMinor: number;
  shareMinor: number;
  settledOutMinor: number;
  settledInMinor: number;
  /** Positive: the group owes this member. Negative: this member owes the group. */
  netMinor: number;
}

interface BalanceExpense {
  id: string;
  paidBy: string;
  amountMinor: number;
}
interface BalanceShare {
  expenseId: string;
  userId: string;
  shareMinor: number;
}
interface BalanceSettlement {
  fromUser: string;
  toUser: string;
  amountMinor: number;
  status?: "pending" | "confirmed" | "rejected";
}

export function computeBalances(
  memberIds: string[],
  expenses: BalanceExpense[],
  shares: BalanceShare[],
  settlements: BalanceSettlement[],
): MemberBalance[] {
  const map = new Map<string, MemberBalance>();
  const ensure = (userId: string): MemberBalance => {
    let b = map.get(userId);
    if (!b) {
      b = { userId, paidMinor: 0, shareMinor: 0, settledOutMinor: 0, settledInMinor: 0, netMinor: 0 };
      map.set(userId, b);
    }
    return b;
  };
  for (const id of memberIds) ensure(id);
  const expenseById = new Map(expenses.map((e) => [e.id, e]));
  for (const e of expenses) {
    const b = ensure(e.paidBy);
    b.paidMinor += e.amountMinor;
  }
  for (const s of shares) {
    if (!expenseById.has(s.expenseId)) continue;
    const b = ensure(s.userId);
    b.shareMinor += s.shareMinor;
  }
  for (const s of settlements) {
    // Only confirmed payments reduce owed balances. Pending and rejected stay in history.
    if (s.status && s.status !== "confirmed") continue;
    ensure(s.fromUser).settledOutMinor += s.amountMinor;
    ensure(s.toUser).settledInMinor += s.amountMinor;
  }
  const out: MemberBalance[] = [];
  for (const b of map.values()) {
    // net = paid − owed + what I have already paid others − what others have paid me
    b.netMinor = b.paidMinor - b.shareMinor + b.settledOutMinor - b.settledInMinor;
    out.push(b);
  }
  // stable order: known members first in given order, then any stragglers
  const order = new Map(memberIds.map((id, i) => [id, i]));
  out.sort((a, b) => (order.get(a.userId) ?? 999) - (order.get(b.userId) ?? 999));
  return out;
}

export interface Transfer {
  fromUserId: string;
  toUserId: string;
  amountMinor: number;
}

/**
 * Greedy settle-up: repeatedly match the largest debtor with the largest creditor.
 * Every transfer clears at least one balance, so it needs at most n−1 payments.
 */
export function computeSettleUp(balances: MemberBalance[]): Transfer[] {
  const order = new Map(balances.map((b, i) => [b.userId, i]));
  const debtors = balances
    .filter((b) => b.netMinor < 0)
    .map((b) => ({ userId: b.userId, amount: -b.netMinor }));
  const creditors = balances
    .filter((b) => b.netMinor > 0)
    .map((b) => ({ userId: b.userId, amount: b.netMinor }));
  const byAmount = (a: { amount: number; userId: string }, b: { amount: number; userId: string }) =>
    b.amount - a.amount || (order.get(a.userId) ?? 0) - (order.get(b.userId) ?? 0);
  const transfers: Transfer[] = [];
  let guard = 0;
  while (debtors.length && creditors.length && guard < 10_000) {
    guard++;
    debtors.sort(byAmount);
    creditors.sort(byAmount);
    const d = debtors[0];
    const c = creditors[0];
    const amount = Math.min(d.amount, c.amount);
    if (amount > 0) transfers.push({ fromUserId: d.userId, toUserId: c.userId, amountMinor: amount });
    d.amount -= amount;
    c.amount -= amount;
    if (d.amount === 0) debtors.shift();
    if (c.amount === 0) creditors.shift();
  }
  return transfers;
}

export function totalSpentMinor(expenses: Array<{ amountMinor: number }>): number {
  return expenses.reduce((acc, e) => acc + e.amountMinor, 0);
}

/** Amount a single member has personally consumed (their shares) in an expense list. */
export function sharesByUser(shares: BalanceShare[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const s of shares) out[s.userId] = (out[s.userId] ?? 0) + s.shareMinor;
  return out;
}
