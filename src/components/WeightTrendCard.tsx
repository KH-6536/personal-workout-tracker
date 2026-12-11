import { useState } from 'react';
import type { HealthMetric } from '../types/database';
import { KG_TO_LBS, type WeightUnit } from '../lib/workoutDraft';

const RANGES = [
  { days: 7, label: '7d' },
  { days: 30, label: '30d' },
  { days: 90, label: '90d' },
] as const;

function dayNum(date: string) {
  return Date.parse(`${date}T00:00:00Z`) / 86400000;
}

export default function WeightTrendCard({
  metrics,
  unit,
}: {
  metrics: HealthMetric[];
  unit: WeightUnit;
}) {
  const [days, setDays] = useState<number>(30);

  // Cutoff relative to the newest weigh-in so the chart isn't empty after a gap.
  const all = metrics
    .filter((m) => m.weight != null)
    .map((m) => {
      const kg = m.weight_unit === 'lbs' ? Number(m.weight) / KG_TO_LBS : Number(m.weight);
      return { date: m.date, value: unit === 'kg' ? kg : kg * KG_TO_LBS };
    })
    .sort((a, b) => a.date.localeCompare(b.date));

  const endNum = all.length ? dayNum(all[all.length - 1].date) : 0;
  const data = all.filter((d) => dayNum(d.date) > endNum - days);

  const header = (
    <div className="weight-trend-header">
      <span className="health-trend-label">Weight trend</span>
      <div className="weight-trend-range">
        {RANGES.map((r) => (
          <button
            key={r.days}
            className={`unit-toggle-btn ${days === r.days ? 'active' : ''}`}
            onClick={() => setDays(r.days)}
          >
            {r.label}
          </button>
        ))}
      </div>
    </div>
  );

  if (data.length < 2) {
    return (
      <div className="weight-trend-card">
        {header}
        <p className="weight-trend-empty">
          {data.length === 0
            ? 'No weigh-ins in this range yet.'
            : 'Log at least two weigh-ins to see a trend.'}
        </p>
      </div>
    );
  }

  const values = data.map((d) => d.value);
  const latest = values[values.length - 1];
  const first = values[0];
  const diff = latest - first;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const pad = Math.max((max - min) * 0.15, unit === 'kg' ? 0.5 : 1);
  const yMin = min - pad;
  const yMax = max + pad;

  // Time-proportional x axis: irregular weigh-ins are spaced by actual date.
  const x0 = dayNum(data[0].date);
  const x1 = dayNum(data[data.length - 1].date);
  const W = 300;
  const H = 110;
  const px = (date: string) => ((dayNum(date) - x0) / (x1 - x0 || 1)) * (W - 12) + 6;
  const py = (v: number) => H - 6 - ((v - yMin) / (yMax - yMin)) * (H - 12);
  const points = data.map((d) => `${px(d.date).toFixed(1)},${py(d.value).toFixed(1)}`).join(' ');

  const fmt = (v: number) => v.toFixed(1);
  const diffStr = `${diff > 0 ? '+' : ''}${diff.toFixed(1)} ${unit}`;

  return (
    <div className="weight-trend-card">
      {header}
      <div className="weight-trend-stats">
        <div>
          <span className="weight-trend-latest">{fmt(latest)}</span>
          <span className="health-metric-unit"> {unit}</span>
        </div>
        <span className={`weight-trend-diff ${diff > 0 ? 'up' : diff < 0 ? 'down' : ''}`}>{diffStr}</span>
      </div>
      <div className="weight-trend-chart">
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none">
          <line x1="0" x2={W} y1={py(max)} y2={py(max)} className="weight-trend-grid" />
          <line x1="0" x2={W} y1={py(min)} y2={py(min)} className="weight-trend-grid" />
          <polyline points={points} fill="none" stroke="var(--accent)" strokeWidth="2"
            strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
        </svg>
        {data.map((d) => (
          <span
            key={d.date}
            className="weight-trend-dot"
            style={{ left: `${(px(d.date) / W) * 100}%`, top: `${(py(d.value) / H) * 100}%` }}
            title={`${d.date}: ${fmt(d.value)} ${unit}`}
          />
        ))}
        <span className="weight-trend-axis" style={{ top: `${(py(max) / H) * 100}%` }}>{fmt(max)}</span>
        <span className="weight-trend-axis" style={{ top: `${(py(min) / H) * 100}%` }}>{fmt(min)}</span>
      </div>
      <div className="health-trend-footer">
        <span className="health-trend-range">
          {data[0].date.slice(5)} to {data[data.length - 1].date.slice(5)}
        </span>
        <span className="health-trend-range">{data.length} weigh-ins</span>
      </div>
    </div>
  );
}
