import type { WiseTransaction } from '../types/database';

/** Money moving between your own Wise balances or added from your bank isn't spending. */
const NOT_SPENDING = new Set(['CONVERSION', 'DEPOSIT', 'MONEY_ADDED', 'BALANCE_CASHBACK', 'ACCRUAL_CHARGE']);

export function isSpend(t: WiseTransaction) {
  return t.direction === 'out' && !NOT_SPENDING.has((t.kind ?? '').toUpperCase());
}

export function spendAmount(t: WiseTransaction) {
  return t.amount_home ?? t.amount;
}

const KIND_LABEL: Record<string, string> = {
  CARD: 'Card', TRANSFER: 'Transfers', DIRECT_DEBIT: 'Direct debits', CASH_WITHDRAWAL: 'Cash',
};

/** Best label for grouping: the merchant category if Wise gives one, else the kind of payment. */
export function categoryLabel(t: WiseTransaction) {
  if (t.category) return t.category.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()).replace(/\B\w+/g, (w) => w.toLowerCase());
  return KIND_LABEL[(t.kind ?? '').toUpperCase()] ?? 'Other';
}

export function payee(t: WiseTransaction) {
  return t.merchant || t.description || categoryLabel(t);
}

export function fmtMoney(v: number, currency: string, compact = false) {
  try {
    return new Intl.NumberFormat('en-CA', {
      style: 'currency', currency, maximumFractionDigits: compact || Math.abs(v) >= 1000 ? 0 : 2,
    }).format(v);
  } catch {
    return `${v.toFixed(compact ? 0 : 2)} ${currency}`;
  }
}

/** Local YYYY-MM-DD for a timestamp. */
export function localDay(iso: string) {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export interface MonthSpend {
  total: number;
  lastMonthToDate: number;   // last month, up to the same day of the month
  byDay: number[];           // index 0 = day 1
  byCategory: [string, number][];
  byPayee: [string, number][];
  today: number;
}

export function monthSpend(txs: WiseTransaction[], now = new Date()): MonthSpend {
  const y = now.getFullYear();
  const m = now.getMonth();
  const daysIn = new Date(y, m + 1, 0).getDate();
  const byDay = Array<number>(daysIn).fill(0);
  const cat = new Map<string, number>();
  const pay = new Map<string, number>();
  let total = 0;
  let lastMonthToDate = 0;
  let today = 0;
  const todayKey = localDay(now.toISOString());
  for (const t of txs) {
    if (!isSpend(t)) continue;
    const d = new Date(t.occurred_at);
    const v = spendAmount(t);
    if (d.getFullYear() === y && d.getMonth() === m) {
      total += v;
      byDay[d.getDate() - 1] += v;
      cat.set(categoryLabel(t), (cat.get(categoryLabel(t)) ?? 0) + v);
      pay.set(payee(t), (pay.get(payee(t)) ?? 0) + v);
      if (localDay(t.occurred_at) === todayKey) today += v;
    } else {
      const lm = new Date(y, m - 1, 1);
      if (d.getFullYear() === lm.getFullYear() && d.getMonth() === lm.getMonth() && d.getDate() <= now.getDate()) lastMonthToDate += v;
    }
  }
  const sort = (mp: Map<string, number>) => [...mp.entries()].sort((a, b) => b[1] - a[1]);
  return { total, lastMonthToDate, byDay, byCategory: sort(cat), byPayee: sort(pay), today };
}

/** Start of last month, as ISO: enough history for "vs last month". */
export function lastMonthStartIso(now = new Date()) {
  return new Date(now.getFullYear(), now.getMonth() - 1, 1).toISOString();
}
