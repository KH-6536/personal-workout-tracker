import { useEffect, useMemo, useRef, useState } from 'react';
import { format } from 'date-fns';
import { useNutritionAnalytics } from '../hooks/useNutrition';
import { KG_TO_LBS, type WeightUnit } from '../lib/workoutDraft';

const DAYS = 7;
const KCAL_PER_KG = 7700;
const CAL_COLOR = '#e76624';

function utcDay(offset: number) {
  return new Date(Date.now() - offset * 86_400_000).toISOString().slice(0, 10);
}
function dayNum(date: string) {
  return Date.parse(`${date}T00:00:00Z`) / 86_400_000;
}

/** Last 7 days: calories eaten (bars vs target) above, bodyweight (line) below, same timeline. */
export default function CalorieWeightCard({ userId, unit, calorieTarget, version }: {
  userId: string | undefined;
  unit: WeightUnit;
  calorieTarget: number;
  /** Change this to reload (e.g. after logging food or a weigh-in). */
  version?: unknown;
}) {
  const { dailyTotals, weightData, loading, refetch } = useNutritionAnalytics(userId, DAYS);
  const firstVersion = useRef(true);
  useEffect(() => {
    if (firstVersion.current) { firstVersion.current = false; return; }
    void refetch();
  }, [version, refetch]);
  const [hover, setHover] = useState<number | null>(null);

  const days = useMemo(() => {
    const cal = new Map(dailyTotals.map((d) => [d.date, d.calories]));
    // useNutritionAnalytics returns pounds.
    const wt = new Map(weightData.map((w) => [w.date, unit === 'kg' ? w.weight / KG_TO_LBS : w.weight]));
    return Array.from({ length: DAYS }, (_, i) => {
      const date = utcDay(DAYS - 1 - i);
      const c = cal.get(date);
      return { date, calories: c && c > 0 ? Math.round(c) : null, weight: wt.get(date) ?? null };
    });
  }, [dailyTotals, weightData, unit]);

  const calDays = days.filter((d) => d.calories !== null);
  const wDays = days.filter((d) => d.weight !== null) as { date: string; calories: number | null; weight: number }[];
  const avgCal = calDays.length ? Math.round(calDays.reduce((s, d) => s + d.calories!, 0) / calDays.length) : null;

  // Weight trend: least-squares slope per day (less jumpy than first vs last).
  let slopePerDay: number | null = null;
  if (wDays.length >= 2) {
    const xs = wDays.map((d) => dayNum(d.date));
    const ys = wDays.map((d) => d.weight);
    const mx = xs.reduce((a, b) => a + b, 0) / xs.length;
    const my = ys.reduce((a, b) => a + b, 0) / ys.length;
    const num = xs.reduce((s, x, i) => s + (x - mx) * (ys[i] - my), 0);
    const den = xs.reduce((s, x) => s + (x - mx) ** 2, 0);
    slopePerDay = den ? num / den : null;
  }
  const weekChange = slopePerDay !== null ? slopePerDay * (DAYS - 1) : null;
  const spanDays = wDays.length >= 2 ? dayNum(wDays[wDays.length - 1].date) - dayNum(wDays[0].date) : 0;
  // Maintenance estimate: intake minus the energy the weight change implies.
  const slopeKg = slopePerDay !== null ? (unit === 'kg' ? slopePerDay : slopePerDay / KG_TO_LBS) : null;
  const maintenance = avgCal !== null && slopeKg !== null && calDays.length >= 4 && spanDays >= 4
    ? Math.round((avgCal - slopeKg * KCAL_PER_KG) / 10) * 10
    : null;

  // Scales
  const calMax = Math.max(calorieTarget * 1.15, ...calDays.map((d) => d.calories!));
  const wVals = wDays.map((d) => d.weight);
  const wMin = wVals.length ? Math.min(...wVals) : 0;
  const wMax = wVals.length ? Math.max(...wVals) : 1;
  const wPad = Math.max((wMax - wMin) * 0.2, unit === 'kg' ? 0.3 : 0.6);
  const wy = (v: number) => 1 - (v - (wMin - wPad)) / (wMax + wPad - (wMin - wPad)); // 0..1 from top
  const colX = (i: number) => ((i + 0.5) / DAYS) * 100;
  const linePts = days
    .map((d, i) => (d.weight !== null ? `${colX(i)},${wy(d.weight) * 100}` : null))
    .filter(Boolean)
    .join(' ');

  const h = hover !== null ? days[hover] : null;
  const fmtW = (v: number) => v.toFixed(1);

  return (
    <div className="cw-card">
      <div className="cw-head">
        <span className="health-trend-label">Calories vs weight · last 7 days</span>
      </div>

      <div className="cw-stats">
        <div>
          <span className="cw-stat-val">{avgCal !== null ? avgCal.toLocaleString() : '–'}</span>
          <span className="cw-stat-label">avg kcal/day{avgCal !== null && <> · target {calorieTarget.toLocaleString()}</>}</span>
        </div>
        <div>
          <span className="cw-stat-val">{weekChange !== null ? `${weekChange > 0 ? '+' : ''}${weekChange.toFixed(1)}` : '–'}</span>
          <span className="cw-stat-label">{unit} this week (trend)</span>
        </div>
        <div>
          <span className="cw-stat-val">{maintenance !== null ? `~${maintenance.toLocaleString()}` : '–'}</span>
          <span className="cw-stat-label">est. maintenance kcal</span>
        </div>
      </div>

      {loading ? (
        <p className="weight-trend-empty">Loading…</p>
      ) : calDays.length === 0 && wDays.length === 0 ? (
        <p className="weight-trend-empty">Log food and weigh-ins to see how they line up.</p>
      ) : (
        <div className="cw-chart" onMouseLeave={() => setHover(null)}>
          {/* Calories panel */}
          <div className="cw-panel-label">Calories</div>
          <div className="cw-panel cw-panel-cal">
            <div className="cw-target" style={{ bottom: `${(calorieTarget / calMax) * 100}%` }}>
              <span>target</span>
            </div>
            {days.map((d, i) => (
              <div key={d.date} className={`cw-col ${hover === i ? 'is-hover' : ''}`}>
                {d.calories !== null ? (
                  <div className="cw-bar" style={{ height: `${(d.calories / calMax) * 100}%`, background: CAL_COLOR }} />
                ) : (
                  <div className="cw-nolog">no log</div>
                )}
              </div>
            ))}
          </div>

          {/* Weight panel */}
          <div className="cw-panel-label">Weight ({unit})</div>
          <div className="cw-panel cw-panel-w">
            {wDays.length > 0 && (
              <>
                <span className="cw-axis" style={{ top: `${wy(wMax) * 100}%` }}>{fmtW(wMax)}</span>
                {wMin !== wMax && <span className="cw-axis" style={{ top: `${wy(wMin) * 100}%` }}>{fmtW(wMin)}</span>}
                <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
                  <polyline points={linePts} fill="none" stroke="var(--accent)" strokeWidth="2"
                    strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
                </svg>
                {days.map((d, i) => d.weight !== null && (
                  <span key={d.date} className={`cw-dot ${hover === i ? 'is-hover' : ''}`} style={{ left: `${colX(i)}%`, top: `${wy(d.weight) * 100}%` }} />
                ))}
              </>
            )}
            {wDays.length === 0 && <p className="cw-panel-empty">No weigh-ins this week</p>}
          </div>

          {/* Day labels + hover targets spanning both panels */}
          <div className="cw-days">
            {days.map((d, i) => (
              <span key={d.date} className={i === DAYS - 1 ? 'is-today' : ''}>{format(new Date(`${d.date}T12:00:00Z`), 'EEE')}</span>
            ))}
          </div>
          <div className="cw-hits">
            {days.map((d, i) => (
              <button
                key={d.date}
                onMouseEnter={() => setHover(i)}
                onFocus={() => setHover(i)}
                onClick={() => setHover(hover === i ? null : i)}
                aria-label={`${d.date}: ${d.calories !== null ? `${d.calories} kcal` : 'no food logged'}, ${d.weight !== null ? `${fmtW(d.weight)} ${unit}` : 'no weigh-in'}`}
              />
            ))}
          </div>
        </div>
      )}

      <div className="cw-tooltip" aria-live="polite">
        {h ? (
          <>
            <b>{format(new Date(`${h.date}T12:00:00Z`), 'EEE MMM d')}</b>
            {' · '}{h.calories !== null ? `${h.calories.toLocaleString()} kcal` : 'no food logged'}
            {' · '}{h.weight !== null ? `${fmtW(h.weight)} ${unit}` : 'no weigh-in'}
          </>
        ) : (
          <span>{maintenance !== null
            ? 'Maintenance is a rough estimate. A week of scale data is noisy, so watch it over a few weeks.'
            : 'Hover or tap a day for details. Maintenance needs 4+ days of food and weigh-ins.'}</span>
        )}
      </div>
    </div>
  );
}
