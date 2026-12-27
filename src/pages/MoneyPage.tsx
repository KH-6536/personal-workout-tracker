import { useMemo, useState } from 'react';
import { RefreshCw, Unplug, Landmark, ShieldCheck, EyeOff, Eye, History } from 'lucide-react';
import { format, formatDistanceToNow } from 'date-fns';
import { AppHeader } from '../components/Layout';
import { useAuth } from '../hooks/useAuth';
import { useWise } from '../hooks/useWise';
import {
  categoryLabel, flowOf, fmtMoney, homeAmount, isOwnTransfer, loadExcluded, monthsAgoIso, ownNames, payee, saveExcluded, summarize,
  type FlowSide,
} from '../lib/money';

const CURRENCIES = ['CAD', 'USD', 'COP', 'EUR', 'GBP', 'MXN'];
type View = 'expense' | 'income';
type TxFilter = 'all' | 'income' | 'expense' | 'hidden';

export default function MoneyPage() {
  const { user } = useAuth();
  const [since] = useState(() => monthsAgoIso(5));
  const w = useWise(user?.id, since);
  const home = w.status?.home_currency ?? 'CAD';
  const [excluded, setExcluded] = useState(loadExcluded);
  const [view, setView] = useState<View>('expense');
  const [txFilter, setTxFilter] = useState<TxFilter>('all');
  const [showAll, setShowAll] = useState(false);
  const [profileId, setProfileId] = useState<number | 'all'>('all');
  const profiles = useMemo(() => w.status?.profiles ?? [], [w.status]);
  const own = useMemo(() => ownNames(profiles), [profiles]);
  const scoped = useMemo(
    () => (profileId === 'all' ? w.transactions : w.transactions.filter((t) => t.profile_id === profileId)),
    [w.transactions, profileId],
  );
  const balances = profileId === 'all' ? w.balances : w.balances.filter((b) => b.profile_id === profileId);
  const s = useMemo(() => summarize(scoped, excluded, new Date(), 6, own), [scoped, excluded, own]);

  if (w.loading) return <div className="page"><AppHeader title="Money" /><p className="screen-muted">Loading…</p></div>;
  if (!w.status) return <div className="page"><AppHeader title="Money" subtitle="Income and expenses from Wise" /><ConnectCard w={w} /></div>;

  const toggleExcluded = (name: string) => {
    const next = new Set(excluded);
    if (next.has(name)) next.delete(name); else next.add(name);
    saveExcluded(next);
    setExcluded(next);
  };

  const net = s.income.total - s.expense.total;
  const now = new Date();
  const todayIdx = now.getDate() - 1;
  const maxMonth = Math.max(1, ...s.months.flatMap((m) => [m.income, m.expense]));
  const maxDay = Math.max(1, ...s.days.map((d) => d.expense));
  const side: FlowSide = s[view];

  const txs = scoped.filter((t) => {
    const f = flowOf(t, excluded, own);
    if (txFilter === 'all') return true;
    if (txFilter === 'hidden') return f === null;
    return f === txFilter;
  });
  const shown = showAll ? txs : txs.slice(0, 30);
  const totalBalance = balances.reduce((sum, b) => sum + (b.amount_home ?? 0), 0);

  return (
    <div className="page money-page">
      <AppHeader title="Money" subtitle={w.status.profile_name ? `Wise · ${w.status.profile_name}` : 'Wise'} />

      {(w.error || w.status.last_error) && <div className="money-error">{w.error ?? w.status.last_error}</div>}

      {profiles.length > 1 && (
        <div className="money-seg money-profiles">
          <button className={profileId === 'all' ? 'is-on' : ''} onClick={() => setProfileId('all')}>All accounts</button>
          {profiles.map((p) => (
            <button key={p.id} className={profileId === p.id ? 'is-on' : ''} onClick={() => setProfileId(p.id)}>
              {p.type === 'BUSINESS' ? p.name ?? 'Business' : 'Personal'}
            </button>
          ))}
        </div>
      )}

      <div className="money-tiles">
        <Tile label="Income" swatch="in" value={s.income.total} prev={s.income.lastMonthToDate} home={home} goodWhenUp />
        <Tile label="Expenses" swatch="out" value={s.expense.total} prev={s.expense.lastMonthToDate} home={home} goodWhenUp={false} />
        <div className="money-tile">
          <div className="money-tile-label">Net · {format(now, 'MMMM')}</div>
          <div className="money-tile-num">{net >= 0 ? '+' : '−'}{fmtMoney(Math.abs(net), home, true)}</div>
          <div className="money-tile-sub">
            {s.income.total > 0 ? `You kept ${Math.max(0, Math.round((net / s.income.total) * 100))}% of income` : 'No income yet this month'}
          </div>
        </div>
      </div>

      <div className="screen-card">
        <div className="money-card-head">
          <div className="screen-card-title">Last 6 months</div>
          <div className="money-legend">
            <span><i className="sw-in" /> Income</span>
            <span><i className="sw-out" /> Expenses</span>
          </div>
        </div>
        <div className="money-months">
          {s.months.map((m) => (
            <div key={m.label} className={`money-month ${m.current ? 'is-current' : ''}`}
              title={`${m.label}: income ${fmtMoney(m.income, home, true)}, expenses ${fmtMoney(m.expense, home, true)}, net ${fmtMoney(m.income - m.expense, home, true)}`}>
              <div className="money-month-bars">
                <span className="money-bar is-in" style={{ height: `${(m.income / maxMonth) * 100}%` }} />
                <span className="money-bar is-out" style={{ height: `${(m.expense / maxMonth) * 100}%` }} />
              </div>
              <div className="money-month-label">{m.label}</div>
              <div className={`money-month-net ${m.income - m.expense < 0 ? 'is-neg' : ''}`}>
                {m.income || m.expense ? `${m.income - m.expense >= 0 ? '+' : '−'}${fmtMoney(Math.abs(m.income - m.expense), home, true)}` : '—'}
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="screen-card">
        <div className="money-card-head">
          <div className="screen-card-title">Spending by day</div>
          <span className="screen-muted">Today {fmtMoney(s.expense.today, home)}</span>
        </div>
        <div className="money-days">
          {s.days.map((d, i) => (
            <div key={i} className={`money-day ${i === todayIdx ? 'is-today' : ''} ${i > todayIdx ? 'is-future' : ''}`}
              title={`${format(new Date(now.getFullYear(), now.getMonth(), i + 1), 'MMM d')}: spent ${fmtMoney(d.expense, home)}${d.income ? `, received ${fmtMoney(d.income, home)}` : ''}`}>
              <span className="money-day-col">{d.expense > 0 && <span className="money-day-bar" style={{ height: `${(d.expense / maxDay) * 100}%` }} />}</span>
              <span className="money-day-label">{(i + 1) % 5 === 0 || i === 0 || i === todayIdx ? i + 1 : ''}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="money-seg">
        <button className={view === 'expense' ? 'is-on' : ''} onClick={() => setView('expense')}>Expenses</button>
        <button className={view === 'income' ? 'is-on' : ''} onClick={() => setView('income')}>Income</button>
      </div>
      <div className="screen-lists">
        <RankCard title={view === 'expense' ? 'Categories' : 'Income types'} items={side.byCategory} currency={home} tone={view} />
        <RankCard title={view === 'expense' ? 'Where it went' : 'Who paid you'} items={side.byPayee} currency={home} tone={view} />
      </div>
      {side.byPayee.length === 0 && <p className="screen-muted money-empty">No {view === 'expense' ? 'expenses' : 'income'} this month yet.</p>}

      <div className="screen-card">
        <div className="money-card-head">
          <div className="screen-card-title">Transactions</div>
          <div className="money-seg is-small">
            {(['all', 'income', 'expense', 'hidden'] as TxFilter[]).map((f) => (
              <button key={f} className={txFilter === f ? 'is-on' : ''} onClick={() => setTxFilter(f)}>
                {f === 'all' ? 'All' : f === 'income' ? 'In' : f === 'expense' ? 'Out' : 'Not counted'}
              </button>
            ))}
          </div>
        </div>
        {shown.length === 0 && <p className="screen-muted">Nothing here.</p>}
        {shown.map((t) => {
          const f = flowOf(t, excluded, own);
          const name = payee(t);
          const isHidden = excluded.has(name);
          const isOwn = isOwnTransfer(t, own);
          return (
            <div key={t.reference} className={`screen-row money-tx ${f === null ? 'is-muted' : ''}`}>
              <div className="screen-row-main">
                <span className="screen-row-name">{name}</span>
                <span className="screen-row-app">
                  {format(new Date(t.occurred_at), 'MMM d, h:mm a')} · {categoryLabel(t)}
                  {f === null && (isHidden ? ' · hidden by you' : isOwn ? ' · your own account' : ' · own money moved')}
                </span>
              </div>
              <span className={`money-tx-amt ${t.direction === 'in' ? 'is-in' : ''}`}>
                {t.direction === 'in' ? '+' : '−'}{fmtMoney(t.amount, t.currency)}
                {t.currency !== home && t.amount_home != null && <em>{fmtMoney(homeAmount(t), home)}</em>}
              </span>
              <button className="money-hide" onClick={() => toggleExcluded(name)}
                title={isHidden ? `Count "${name}" again` : `Don't count "${name}" (e.g. moving money to your own bank)`}
                aria-label={isHidden ? 'Count again' : "Don't count"}>
                {isHidden ? <Eye size={14} /> : <EyeOff size={14} />}
              </button>
            </div>
          );
        })}
        {txs.length > 30 && <button className="screen-more" onClick={() => setShowAll(!showAll)}>{showAll ? 'Show less' : `Show all ${txs.length}`}</button>}
      </div>

      <div className="screen-card">
        <div className="screen-card-title">Balances <span className="screen-muted">≈ {fmtMoney(totalBalance, home, true)} total</span></div>
        {balances.length === 0 ? <p className="screen-muted">No balances found.</p> : (
          <div className="money-balances">
            {balances.map((b) => {
              const prof = profiles.find((p) => p.id === b.profile_id);
              return (
                <div key={b.balance_id} className="money-balance">
                  <span>{b.balance_type === 'SAVINGS' ? `${b.name ?? 'Jar'} · ` : ''}{b.currency}{profileId === 'all' && profiles.length > 1 && prof ? ` · ${prof.type === 'BUSINESS' ? 'Business' : 'Personal'}` : ''}</span>
                  <b>{fmtMoney(b.amount, b.currency)}</b>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="screen-footer">
        <span className="screen-muted">
          {w.status.last_synced_at ? `Synced ${formatDistanceToNow(new Date(w.status.last_synced_at), { addSuffix: true })}` : 'Not synced yet'}
          {' · '}conversions, top-ups and transfers between your own accounts aren't counted. Tap <EyeOff size={11} /> on a transaction to stop counting that payee.
        </span>
        <div className="screen-footer-actions">
          <button className="btn btn-outline btn-small" onClick={() => w.sync(true)} disabled={w.syncing}>
            <RefreshCw size={14} className={w.syncing ? 'spin' : ''} /> {w.syncing ? 'Syncing…' : 'Sync now'}
          </button>
          <button className="btn btn-outline btn-small" onClick={() => w.sync(true, 365)} disabled={w.syncing} title="Pull the last 12 months again from Wise">
            <History size={14} /> Re-pull 12 months
          </button>
          <select className="input money-currency" value={home} onChange={(e) => w.setCurrency(e.target.value)} disabled={w.syncing} aria-label="Show totals in">
            {[...new Set([home, ...CURRENCIES])].map((c) => <option key={c} value={c}>Totals in {c}</option>)}
          </select>
          <button className="btn btn-outline btn-small btn-danger-outline"
            onClick={() => { if (confirm('Disconnect Wise? The token is deleted; past transactions stay.')) void w.disconnect(); }}>
            <Unplug size={14} /> Disconnect
          </button>
        </div>
      </div>
    </div>
  );
}

function Tile({ label, swatch, value, prev, home, goodWhenUp }: { label: string; swatch: 'in' | 'out'; value: number; prev: number; home: string; goodWhenUp: boolean }) {
  const diff = prev > 0 ? (value - prev) / prev : null;
  const good = diff !== null && (diff > 0) === goodWhenUp;
  return (
    <div className="money-tile">
      <div className="money-tile-label"><i className={`sw-${swatch}`} /> {label}</div>
      <div className="money-tile-num">{fmtMoney(value, home, true)}</div>
      <div className="money-tile-sub">
        {diff === null ? 'Nothing to compare yet' : (
          <span className={good ? 'money-good' : 'money-bad'}>
            {diff > 0 ? '▲' : '▼'} {Math.abs(Math.round(diff * 100))}% vs last month by today
          </span>
        )}
      </div>
    </div>
  );
}

function RankCard({ title, items, currency, tone }: { title: string; items: [string, number][]; currency: string; tone: View }) {
  const [all, setAll] = useState(false);
  if (items.length === 0) return null;
  const max = items[0][1];
  return (
    <div className="screen-card">
      <div className="screen-card-title">{title}</div>
      {(all ? items : items.slice(0, 7)).map(([name, v]) => (
        <div key={name} className="screen-row">
          <div className="screen-row-main">
            <span className="screen-row-name">{name}</span>
            <span className="screen-row-bar"><span className={tone === 'income' ? 'is-in' : 'is-out'} style={{ width: `${(v / max) * 100}%` }} /></span>
          </div>
          <span className="screen-row-time">{fmtMoney(v, currency, true)}</span>
        </div>
      ))}
      {items.length > 7 && <button className="screen-more" onClick={() => setAll(!all)}>{all ? 'Show less' : `Show all ${items.length}`}</button>}
    </div>
  );
}

function ConnectCard({ w }: { w: ReturnType<typeof useWise> }) {
  const [token, setToken] = useState('');
  const [home, setHome] = useState('CAD');
  return (
    <div className="screen-card screen-setup">
      <div className="screen-setup-head"><Landmark size={18} /> Connect Wise</div>
      <ol>
        <li>On <b>wise.com</b> (desktop), go to <b>Settings → Integrations and tools → API tokens</b> and create a token. Choose <b>Read only</b>: it can see balances and transactions but can't move money.</li>
        <li>
          Paste it here:
          <input className="input money-token" type="password" autoComplete="off" spellCheck={false}
            placeholder="Wise API token" value={token} onChange={(e) => setToken(e.target.value)} />
          <label className="money-home">
            Show totals in
            <select className="input" value={home} onChange={(e) => setHome(e.target.value)}>
              {CURRENCIES.map((c) => <option key={c}>{c}</option>)}
            </select>
          </label>
          <button className="btn btn-primary btn-small screen-setup-btn" disabled={w.syncing || token.trim().length < 20}
            onClick={async () => { if (await w.connect(token.trim(), home)) setToken(''); }}>
            {w.syncing ? 'Connecting… (pulling 12 months)' : 'Connect'}
          </button>
          {w.error && <div className="money-error">{w.error}</div>}
        </li>
      </ol>
      <p className="screen-muted money-safe"><ShieldCheck size={13} /> The token goes to your own server and is never sent back to the app. Disconnecting deletes it.</p>
    </div>
  );
}
