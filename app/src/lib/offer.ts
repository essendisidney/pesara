// Works out a Murabaha or Qard offer the same way the database does (make_offer),
// so admins and members see the right numbers before anything is saved.
import type { FinancingPlan } from './types';

export type OfferNumbers = {
  cost: number;
  deposit: number;
  financed: number;
  markup: number;
  owed: number;
  weekly: number;
};

const toShillingMinor = (minor: number) => Math.round(minor / 100) * 100;

export function offerNumbers(costMinor: number, plan: Pick<FinancingPlan, 'deposit_bps' | 'markup_bps' | 'weeks'>): OfferNumbers {
  const deposit = toShillingMinor((costMinor * plan.deposit_bps) / 10000);
  const financed = costMinor - deposit;
  const markup = toShillingMinor((financed * plan.markup_bps) / 10000);
  const owed = financed + markup;
  return { cost: costMinor, deposit, financed, markup, owed, weekly: Math.ceil(owed / 100 / plan.weeks) * 100 };
}

// Most a member can get for their savings (0 means no savings limit for this product).
export function savingsLimit(savingsMinor: number, multiple: number) {
  return multiple > 0 ? savingsMinor * multiple : Infinity;
}
