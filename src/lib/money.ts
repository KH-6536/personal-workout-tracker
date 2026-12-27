import type { WiseTransaction } from '../types/database';

/** Moving money between your own Wise balances isn't income or spending. */
const INTERNAL = new Set(['CONVERSION', 'ACCRUAL_CHARGE']);
/** Topping up Wise from your own card/bank isn't income. */
const TOP_UP = new Set(['MONEY_ADDED', 'TOPUP', 'TOP_UP']);

const EXCLUDE_KEY = 'moneyExcluded:v1';
export function loadExcluded(): Set<string> {
  try { return new Set(JSON.parse(localStorage.getItem(EXCLUDE_KEY) ?? '[]')); } catch { return new Set(); }
}
export function saveExcluded(s: Set<string>) {
  localStorage.setItem(EXCLUDE_KEY, JSON.stringify([...s]));
}

const kindOf = (t: WiseTransaction) => (t.kind ?? '').toUpperCase();

export type Flow = 'income' | 'expense' | null;

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

/** Names that are you: your Wise profiles (personal and business). Money to/from them isn't income or spending. */
export function ownNames(profiles: { name: string | null }[] | null | undefined): Set<string> {
  return new Set((profiles ?? []).map((p) => p.name).filter((n): n is string => !!n).map(norm));
}

/** True when the money went to or came from one of your own accounts. */
export function isOwnTransfer(t: WiseTransaction, own: Set<string>) {
  return !!t.merchant && own.has(norm(t.merchant));
}

/** Which side a transaction counts on, or null if it's internal / excluded. */
export function flowOf(t: WiseTransaction, excluded: Set<string>, own: Set<string> = new Set()): Flow {
  if (INTERNAL.has(kindOf(t))) return null;
  if (excluded.has(payee(t))) return null;
  if (isOwnTransfer(t, own)) return null;
  if (t.direction === 'out') return 'expense';
  return TOP_UP.has(kindOf(t)) ? null : 'income';
}

export function homeAmount(t: WiseTransaction) {
  return t.amount_home ?? t.amount;
}

const KIND_LABEL: Record<string, string> = {
  CARD: 'Card', TRANSFER: 'Transfers', DIRECT_DEBIT: 'Direct debits', CASH_WITHDRAWAL: 'Cash',
  DEPOSIT: 'Payments received', MONEY_ADDED: 'Top-ups', CONVERSION: 'Conversions',
};

/** Best label for grouping: the merchant category if Wise gives one, else the kind of payment. */
export function categoryLabel(t: WiseTransaction) {
  if (t.category) return t.category.replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase());
  return KIND_LABEL[kindOf(t)] ?? 'Other';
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

const ymKey = (d: Date) => `${d.getFullYear()}-${d.getMonth()}`;
const sameDay = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

export interface FlowSide {
  total: number;
  lastMonthToDate: number;
  byCategory: [string, number][];
  byPayee: [string, number][];
  today: number;
}
export interface MonthSummary {
  income: FlowSide;
  expense: FlowSide;
  /** Daily totals for the current month, index 0 = day 1. */
  days: { income: number; expense: number }[];
  /** Last `n` months, oldest first. */
  months: { label: string; income: number; expense: number; current: boolean }[];
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function summarize(txs: WiseTransaction[], excluded: Set<string>, now = new Date(), monthsBack = 6, own: Set<string> = new Set()): MonthSummary {
  const y = now.getFullYear();
  const m = now.getMonth();
  const daysIn = new Date(y, m + 1, 0).getDate();
  const days = Array.from({ length: daysIn }, () => ({ income: 0, expense: 0 }));
  const lastKey = ymKey(new Date(y, m - 1, 1));
  const curKey = ymKey(now);
  const months = Array.from({ length: monthsBack }, (_, i) => {
    const d = new Date(y, m - (monthsBack - 1 - i), 1);
    return { key: ymKey(d), label: MONTHS[d.getMonth()], income: 0, expense: 0, current: i === monthsBack - 1 };
  });
  const monthIdx = new Map(months.map((x, i) => [x.key, i]));
  const side = () => ({ total: 0, lastMonthToDate: 0, cat: new Map<string, number>(), pay: new Map<string, number>(), today: 0 });
  const acc = { income: side(), expense: side() };

  for (const t of txs) {
    const f = flowOf(t, excluded, own);
    if (!f) continue;
    const d = new Date(t.occurred_at);
    const v = homeAmount(t);
    const k = ymKey(d);
    const mi = monthIdx.get(k);
    if (mi !== undefined) months[mi][f] += v;
    const a = acc[f];
    if (k === curKey) {
      a.total += v;
      days[d.getDate() - 1][f] += v;
      a.cat.set(categoryLabel(t), (a.cat.get(categoryLabel(t)) ?? 0) + v);
      a.pay.set(payee(t), (a.pay.get(payee(t)) ?? 0) + v);
      if (sameDay(d, now)) a.today += v;
    } else if (k === lastKey && d.getDate() <= now.getDate()) {
      a.lastMonthToDate += v;
    }
  }
  const sort = (mp: Map<string, number>) => [...mp.entries()].sort((p, q) => q[1] - p[1]);
  const fin = (a: ReturnType<typeof side>): FlowSide => ({ total: a.total, lastMonthToDate: a.lastMonthToDate, byCategory: sort(a.cat), byPayee: sort(a.pay), today: a.today });
  return { income: fin(acc.income), expense: fin(acc.expense), days, months: months.map((x) => ({ label: x.label, income: x.income, expense: x.expense, current: x.current })) };
}

/** Start of the month `n` months back, as ISO. */
export function monthsAgoIso(n: number, now = new Date()) {
  return new Date(now.getFullYear(), now.getMonth() - n, 1).toISOString();
}
