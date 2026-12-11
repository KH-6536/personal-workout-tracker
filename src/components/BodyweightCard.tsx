import { useEffect, useState } from 'react';
import { Scale, Check } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { getWeightUnit, setWeightUnit, KG_TO_LBS, type WeightUnit } from '../lib/workoutDraft';

// Same date convention as the rest of health_metrics (Whoop sync + dashboard).
function todayStr() {
  return new Date().toISOString().split('T')[0];
}

function toDisplay(kg: number, unit: WeightUnit) {
  return unit === 'kg' ? kg : kg * KG_TO_LBS;
}

/** Stored value -> kg. Legacy rows may be in lbs. */
function rowToKg(weight: number, rowUnit: string | null) {
  return rowUnit === 'lbs' ? weight / KG_TO_LBS : weight;
}

export default function BodyweightCard({
  userId,
  onSaved,
  onUnitChange,
}: {
  userId: string;
  onSaved?: () => void;
  onUnitChange?: (unit: WeightUnit) => void;
}) {
  const [unit, setUnit] = useState<WeightUnit>(getWeightUnit);
  const [input, setInput] = useState('');
  const [todayKg, setTodayKg] = useState<number | null>(null);
  const [last, setLast] = useState<{ kg: number; date: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [justSaved, setJustSaved] = useState(false);

  useEffect(() => {
    let cancelled = false;
    supabase
      .from('health_metrics')
      .select('date, weight, weight_unit')
      .eq('user_id', userId)
      .not('weight', 'is', null)
      .order('date', { ascending: false })
      .limit(1)
      .then(({ data }) => {
        if (cancelled || !data?.[0]) return;
        const row = data[0];
        const kg = rowToKg(Number(row.weight), row.weight_unit);
        if (row.date === todayStr()) setTodayKg(kg);
        else setLast({ kg, date: row.date });
      });
    return () => {
      cancelled = true;
    };
  }, [userId]);

  const switchUnit = (next: WeightUnit) => {
    if (next === unit) return;
    // Convert whatever is typed so switching units doesn't change the meaning.
    const n = parseFloat(input);
    if (!isNaN(n)) {
      const converted = next === 'lbs' ? n * KG_TO_LBS : n / KG_TO_LBS;
      setInput(converted.toFixed(1));
    }
    setUnit(next);
    setWeightUnit(next);
    onUnitChange?.(next);
  };

  const save = async () => {
    const n = parseFloat(input);
    if (isNaN(n) || n <= 0) return;
    const kg = Math.round((unit === 'kg' ? n : n / KG_TO_LBS) * 100) / 100;
    setSaving(true);
    try {
      const date = todayStr();
      const { data: existing } = await supabase
        .from('health_metrics')
        .select('id')
        .eq('user_id', userId)
        .eq('date', date)
        .maybeSingle();

      const now = new Date().toISOString();
      const { error } = existing
        ? await supabase
            .from('health_metrics')
            .update({ weight: kg, weight_unit: 'kg', updated_at: now })
            .eq('id', existing.id)
        : await supabase
            .from('health_metrics')
            .insert({ user_id: userId, date, weight: kg, weight_unit: 'kg', source: 'manual' });
      if (error) throw error;

      setTodayKg(kg);
      setInput('');
      onSaved?.();
      setJustSaved(true);
      setTimeout(() => setJustSaved(false), 2000);
    } catch (err) {
      console.error('Error saving bodyweight:', err);
      alert('Failed to save weight. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const hint =
    todayKg != null
      ? `Today: ${toDisplay(todayKg, unit).toFixed(1)} ${unit}`
      : last
        ? `Last: ${toDisplay(last.kg, unit).toFixed(1)} ${unit} (${last.date.slice(5)})`
        : 'No weigh-ins yet';

  return (
    <div className="bodyweight-card">
      <div className="bodyweight-label">
        <Scale size={16} />
        <div>
          <div className="bodyweight-title">Bodyweight</div>
          <div className="bodyweight-hint">{justSaved ? 'Saved' : hint}</div>
        </div>
      </div>
      <div className="bodyweight-controls">
        <input
          type="number"
          inputMode="decimal"
          step="0.1"
          className="set-input-field bodyweight-input"
          placeholder={todayKg != null ? toDisplay(todayKg, unit).toFixed(1) : '0.0'}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && save()}
        />
        <div className="unit-toggle">
          {(['kg', 'lbs'] as WeightUnit[]).map((u) => (
            <button
              key={u}
              className={`unit-toggle-btn ${unit === u ? 'active' : ''}`}
              onClick={() => switchUnit(u)}
            >
              {u}
            </button>
          ))}
        </div>
        <button
          className="btn-icon-small bodyweight-save"
          onClick={save}
          disabled={saving || !input}
          title="Save weight"
        >
          <Check size={18} />
        </button>
      </div>
    </div>
  );
}
