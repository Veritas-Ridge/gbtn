import { formatCurrency } from "@/lib/format";

type Valued = { value: number | string | null; value_type: string | null };
export type DealMoney = { monthly: number; once: number };

/**
 * Recurring and one time money, kept apart: $4,200 a month is not $4,200.
 * Yearly deals count at a twelfth, the same way the lead report does it.
 */
export function dealMoney(deals: Valued[]): DealMoney {
  const m: DealMoney = { monthly: 0, once: 0 };
  for (const d of deals) {
    const v = Number(d.value) || 0;
    if (d.value_type === "monthly") m.monthly += v;
    else if (d.value_type === "annual") m.monthly += v / 12;
    else m.once += v;
  }
  return m;
}

/** "$9,500/mo", "$18,000 one time", or both. "$0" when there is neither. */
export function moneyText({ monthly, once }: DealMoney): string {
  const parts = [monthly ? `${formatCurrency(Math.round(monthly))}/mo` : "", once ? `${formatCurrency(Math.round(once))} one time` : ""].filter(Boolean);
  return parts.join(" and ") || formatCurrency(0);
}
