import { useMemo, useState } from 'react';
import { RefreshCw, Unplug, Landmark, ShieldCheck, TrendingDown, TrendingUp } from 'lucide-react';
import { format, formatDistanceToNow } from 'date-fns';
import { AppHeader } from '../components/Layout';
import { useAuth } from '../hooks/useAuth';
import { useWise } from '../hooks/useWise';
import { fmtMoney, isSpend, lastMonthStartIso, monthSpend, payee, categoryLabel, spendAmount } from '../lib/money';

const CURRENCIES = ['CAD', 'USD', 'COP', 'EUR', 'GBP', 'MXN'];

export default function MoneyPage() {
  const { user } = useAuth();
  const [since] = useState(lastMonthStartIso);
  const w = useWise(user?.id, since);
  const home = w.status?.home_currency ?? 'CAD';
  const m = useMemo(() => monthSpend(w.transactions), [w.transactions]);

  if (w.loading) return <div className="page"><AppHeader title="Money" /><p className="screen-muted">Loading…</p></div>;

  if (!w.status) return <div className="page"><AppHeader title="Money" subtitle="Spending from Wise" /><ConnectCard w={w} /></div>;

  const diff = m.lastMonthToDate > 0 ? (m.total - m.lastMonthToDate) / m.lastMonthToDate : null;
  const maxDay = Math.max(1, ...m.byDay);
  const todayIdx = new Date().getDate() - 1;
  const recent = w.transactions.slice(0, 40);
  const totalBalance = w.balances.reduce((s, b) => s + (b.amount_home ?? 0), 0);

  return (
    <div className="page money-page">
      <AppHeader title="Money" subtitle={w.status.profile_name ? `Wise · ${w.status.profile_name}` : 'Wise'} />

      {(w.error || w.status.last_error) && <div className="money-error">{w.error ?? w.status.last_error}</div>}

      <div className="money-hero">
        <div className="money-hero-label">Spent in {format(new Date(), 'MMMM')}</div>
        <div className="money-hero-num">{fmtMoney(m.total, home, true)}</div>
        <div className="money-hero-sub">
          {diff !== null && (
            <span className={diff > 0 ? 'money-up' : 'money-down'}>
              {diff > 0 ? <TrendingUp size={13} /> : <TrendingDown size={13} />}
              {Math.abs(Math.round(diff * 100))}% {diff > 0 ? 'more' : 'less'} than last month by today
            </span>
          )}
          <span>Today {fmtMoney(m.today, home)}</span>
        </div>
      </div>

      <div className="screen-card">
        <div className="screen-card-title">By day</div>
        <div className="money-days">
          {m.byDay.map((v, i) => (
            <div key={i} className={`money-day ${i === todayIdx ? 'is-today' : ''} ${i > todayIdx ? 'is-future' : ''}`}
              title={`${format(new Date(new Date().getFullYear(), new Date().getMonth(), i + 1), 'MMM d')}: ${fmtMoney(v, home)}`}>
              <span className="money-day-col">{v > 0 && <span className="money-day-bar" style={{ height: `${(v / maxDay) * 100}%` }} />}</span>
              <span className="money-day-label">{(i + 1) % 5 === 0 || i === 0 || i === todayIdx ? i + 1 : ''}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="screen-lists">
        <RankCard title="Categories" items={m.byCategory} currency={home} />
        <RankCard title="Where it went" items={m.byPayee} currency={home} />
      </div>

      <div className="screen-card">
        <div className="screen-card-title">Recent</div>
        {recent.length === 0 && <p className="screen-muted">No transactions yet.</p>}
        {recent.map((t) => (
          <div key={t.reference} className="screen-row money-tx">
            <div className="screen-row-main">
              <span className="screen-row-name">{payee(t)}</span>
              <span className="screen-row-app">{format(new Date(t.occurred_at), 'MMM d, h:mm a')} · {categoryLabel(t)}{!isSpend(t) && t.direction === 'out' ? ' · not counted' : ''}</span>
            </div>
            <span className={`money-tx-amt ${t.direction === 'in' ? 'is-in' : ''}`}>
              {t.direction === 'in' ? '+' : '−'}{fmtMoney(t.amount, t.currency)}
              {t.currency !== home && t.amount_home != null && <em>{fmtMoney(spendAmount(t), home)}</em>}
            </span>
          </div>
        ))}
      </div>

      {w.balances.length > 0 && (
        <div className="screen-card">
          <div className="screen-card-title">Balances <span className="screen-muted">≈ {fmtMoney(totalBalance, home, true)} total</span></div>
          <div className="money-balances">
            {w.balances.map((b) => (
              <div key={b.balance_id} className="money-balance">
                <span>{b.currency}</span>
                <b>{fmtMoney(b.amount, b.currency)}</b>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="screen-footer">
        <span className="screen-muted">
          {w.status.last_synced_at ? `Synced ${formatDistanceToNow(new Date(w.status.last_synced_at), { addSuffix: true })}` : 'Not synced yet'}
          {' · '}conversions between your own balances aren't counted as spending
        </span>
        <div className="screen-footer-actions">
          <button className="btn btn-outline btn-small" onClick={() => w.sync(true)} disabled={w.syncing}>
            <RefreshCw size={14} className={w.syncing ? 'spin' : ''} /> {w.syncing ? 'Syncing…' : 'Sync now'}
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

function RankCard({ title, items, currency }: { title: string; items: [string, number][]; currency: string }) {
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
            <span className="screen-row-bar"><span style={{ width: `${(v / max) * 100}%`, background: 'var(--accent)' }} /></span>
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
            {w.syncing ? 'Connecting… (pulling 90 days)' : 'Connect'}
          </button>
          {w.error && <div className="money-error">{w.error}</div>}
        </li>
      </ol>
      <p className="screen-muted money-safe"><ShieldCheck size={13} /> The token goes to your own server and is never sent back to the app. Disconnecting deletes it.</p>
    </div>
  );
}
