import { z } from 'zod';

// Goal targets (09.0): TOPIK level and bank balance amount, from the active checklist's frozen plan
// and catalog. Spec: meetta-v3 docs/features/09-topik-bank-balance.md "Target rules".
// Byte-identical in meetta-v3/shared/goals and telent-os/src/shared/goals.

export type TopikTarget = { level: number; source: 'plan' | 'program' | 'route' };

const positiveLevel = (value: number | null): number | null =>
  value !== null && value > 0 ? Math.ceil(value) : null;

/** Plan text digit 1-6, else the program's min TOPIK, else the route's; null = any level counts. */
export function topikTarget(input: {
  planTopik: string | null;
  programMinTopik: number | null;
  routeMinTopik: number | null;
}): TopikTarget | null {
  const digit = input.planTopik?.match(/(?<![\d.])[1-6](?![\d.])/)?.[0];
  if (digit) return { level: Number(digit), source: 'plan' };
  const program = positiveLevel(input.programMinTopik);
  if (program !== null) return { level: program, source: 'program' };
  const route = positiveLevel(input.routeMinTopik);
  if (route !== null) return { level: route, source: 'route' };
  return null;
}

export const levelReached = (level: number, target: TopikTarget | null): boolean =>
  target === null || level >= target.level;

export const topikScoreDetailsSchema = z.strictObject({
  level: z.number().int().min(1).max(6),
  totalScore: z.number().int().min(0).max(300).optional(),
});
export type TopikScoreDetails = z.infer<typeof topikScoreDetailsSchema>;

/** source 'none': the program's bank proof is 0 (no savings goal; krw and mmk are 0). */
export type BankTarget = { source: 'program' | 'route' | 'none'; krw: number; mmk: number | null };

/** Program amount, else the route amount for the region (unknown region: the higher); null = none anywhere. */
export function bankTarget(input: {
  programKrw: number | null;
  routeCapitalKrw: number | null;
  routeRegionalKrw: number | null;
  region: string | null;
  mmkPerKrw: number | null;
}): BankTarget | null {
  if (input.programKrw === 0) return { source: 'none', krw: 0, mmk: 0 };
  const toMmk = (krw: number) => (input.mmkPerKrw && input.mmkPerKrw > 0 ? Math.ceil(Math.round(krw * input.mmkPerKrw * 1e6) / 1e6) : null);
  if (input.programKrw !== null) return { source: 'program', krw: input.programKrw, mmk: toMmk(input.programKrw) };
  const { routeCapitalKrw: capital, routeRegionalKrw: regional } = input;
  const routeKrw =
    input.region === 'capital' ? capital
    : input.region === 'regional' ? regional
    : capital === null ? regional
    : regional === null ? capital
    : Math.max(capital, regional);
  if (routeKrw === null) return null;
  return { source: 'route', krw: routeKrw, mmk: toMmk(routeKrw) };
}

/** Save completes: no goal ('none'), or a known MMK target the amount reaches. */
export function bankTargetMet(amountMmk: number, target: BankTarget | null): boolean {
  if (target === null) return false;
  if (target.source === 'none') return true;
  return target.mmk !== null && amountMmk >= target.mmk;
}

const ownerRule = z.object({ requiredWhenAccountOwner: z.array(z.string()) });

/**
 * A paper whose config has `requiredWhenAccountOwner` (parent-support, Security B4): required when the latest
 * bank report's owner is listed, not_required for any other owner, pending_decision without a report.
 * null: the paper has no owner rule.
 */
export function ownerRuleRequirement(config: unknown, owner: string | null): 'required' | 'not_required' | 'pending_decision' | null {
  const owners = ownerRule.safeParse(config ?? {}).data?.requiredWhenAccountOwner;
  if (!owners) return null;
  if (owner === null) return 'pending_decision';
  return owners.includes(owner) ? 'required' : 'not_required';
}

/** Whole MMK, > 0 and < 10^13 (the bank_balance_reports CHECK). */
export const amountMmkSchema = z.number().int().positive().lt(10_000_000_000_000);
