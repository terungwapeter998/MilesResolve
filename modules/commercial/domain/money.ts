// Billing arithmetic. Whole numbers of the currency's smallest unit, as BigInt: nothing is ever a floating-point number.
export interface Limit { entitlement: string; limit: bigint | null; mode: "hard" | "soft"; overageUnit: bigint; overageMinor: bigint }
export interface Line {
  kind: "plan" | "overage" | "proration" | "units"; description: string; quantity: bigint; unitMinor: bigint; amountMinor: bigint;
  provenance: Record<string, string | number>;
}

/** Nearest whole unit, a half going up. Inputs are never negative. */
export function divideRounded(numerator: bigint, denominator: bigint): bigint {
  if (numerator < 0n || denominator <= 0n) throw new Error("billing: amounts are not negative");
  return (numerator * 2n + denominator) / (denominator * 2n);
}

/** Use above the included amount, charged per started block. Nothing for unlimited, hard or unpriced entitlements. */
export function overage(l: Limit, used: bigint): Line | undefined {
  if (l.mode !== "soft" || l.limit === null || l.overageMinor === 0n || used <= l.limit) return undefined;
  const blocks = (used - l.limit + l.overageUnit - 1n) / l.overageUnit;
  return { kind: "overage", description: `${l.entitlement} above ${l.limit}, per ${l.overageUnit}`, quantity: blocks,
    unitMinor: l.overageMinor, amountMinor: blocks * l.overageMinor,
    provenance: { entitlement: l.entitlement, used: used.toString(), included: l.limit.toString(), unit: l.overageUnit.toString() } };
}

export interface Tier { upTo: number | string | null; unitMinor: number | string; flatMinor?: number | string }

/** Per-seat and tiered prices. Graduated: each tier's units at that tier's price. Volume: every unit at the price of the
 * tier the total reaches. Per seat is one open tier; free units are a first tier priced at nothing. */
export function tiered(entitlement: string, model: "graduated" | "volume", tiers: readonly Tier[], quantity: bigint): Line[] {
  const lines: Line[] = [];
  if (quantity <= 0n) return lines;
  const line = (units: bigint, t: Tier, label: string) => {
    const provenance = { entitlement, model, quantity: quantity.toString(), tier: label };
    const unit = BigInt(t.unitMinor), flat = BigInt(t.flatMinor ?? 0);
    if (unit > 0n) lines.push({ kind: "units", description: `${entitlement}, ${label}`, quantity: units, unitMinor: unit,
      amountMinor: units * unit, provenance });
    if (flat > 0n) lines.push({ kind: "units", description: `${entitlement}, ${label}, fixed`, quantity: 1n, unitMinor: flat,
      amountMinor: flat, provenance });
  };
  let below = 0n;
  for (const t of tiers) {
    const top = t.upTo === null ? null : BigInt(t.upTo);
    const label = top === null ? `above ${below}` : `${below + 1n} to ${top}`;
    if (model === "volume") {
      if (top === null || quantity <= top) { line(quantity, t, label); break; }
    } else {
      line((top === null || quantity < top ? quantity : top) - below, t, label);
      if (top === null || quantity <= top) break;
    }
    below = top!;
  }
  return lines;
}

/** The price difference for the part of the period that is left. A cheaper plan is never prorated: it waits for the end. */
export function proration(oldMinor: bigint, newMinor: bigint, start: Date, end: Date, at: Date): bigint {
  if (newMinor <= oldMinor) return 0n;
  const whole = BigInt(end.getTime() - start.getTime());
  const left = BigInt(Math.max(0, Math.min(end.getTime() - at.getTime(), end.getTime() - start.getTime())));
  return whole > 0n ? divideRounded((newMinor - oldMinor) * left, whole) : 0n;
}

export const planLine = (name: string, plan: string, amountMinor: bigint, from: Date, to: Date): Line => ({
  kind: "plan", description: `${name}, ${from.toISOString().slice(0, 10)} to ${to.toISOString().slice(0, 10)}`,
  quantity: 1n, unitMinor: amountMinor, amountMinor, provenance: { plan, from: from.toISOString(), to: to.toISOString() },
});

export const total = (lines: readonly Line[]) => lines.reduce((sum, l) => sum + l.amountMinor, 0n);
