import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Play, TrendingUp, TrendingDown, Heart, Scale, Utensils, Beef, Wheat, Droplet, Dumbbell, Moon, Clock, CheckSquare, Landmark, ChevronRight, Plus } from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { useSchedule } from '../hooks/useSchedule';
import { useWorkoutHistory } from '../hooks/useWorkoutHistory';
import { useTemplates, useTemplateExercises } from '../hooks/useTemplates';
import { useWise } from '../hooks/useWise';
import { fmtMoney, lastMonthStartIso, monthSpend } from '../lib/money';
import { useHealthMetrics } from '../hooks/useHealthMetrics';
import { useNutritionGoals, useFoodLogs } from '../hooks/useNutrition';
import { useHabits, useHabitLogs, useRizeDaily } from '../hooks/useHabits';
import { AppHeader } from '../components/Layout';
import { useTasks } from '../hooks/useTasks';
import { PinnedProject } from '../components/schedule/Projects';
import { loadScheduleSettings, scheduleToday } from '../lib/scheduleTime';
import LoadingSpinner from '../components/LoadingSpinner';
import { DAY_NAMES, type DayOfWeek, type MealType } from '../types/database';
import { format } from 'date-fns';
import { loadWorkoutDraft, clearWorkoutDraft, getWeightUnit, KG_TO_LBS } from '../lib/workoutDraft';

// YYYY-MM-DD in local (browser) time — matches what we write to habit_logs from the client.
function ymd(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function MiniCalorieRing({ consumed, target }: { consumed: number; target: number }) {
  const pct = Math.min(consumed / (target || 1), 1.5);
  const radius = 40;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - pct * circumference;
  const remaining = target - consumed;
  const color = consumed > target ? 'var(--danger)' : 'var(--accent)';

  return (
    <div className="dash-ring-container">
      <svg viewBox="0 0 96 96" className="dash-ring-svg">
        <circle cx="48" cy="48" r={radius} fill="none" stroke="var(--bg-input)" strokeWidth="7" />
        <circle
          cx="48" cy="48" r={radius} fill="none"
          stroke={color} strokeWidth="7" strokeLinecap="round"
          strokeDasharray={circumference} strokeDashoffset={offset}
          transform="rotate(-90 48 48)"
        />
      </svg>
      <div className="dash-ring-text">
        <div className="dash-ring-value">{Math.round(consumed)}</div>
        <div className="dash-ring-label">
          {remaining >= 0 ? `${Math.round(remaining)} left` : `${Math.round(-remaining)} over`}
        </div>
      </div>
    </div>
  );
}

function MiniMacroBar({ label, icon, current, target, color }: { label: string; icon: React.ReactNode; current: number; target: number; color: string }) {
  const pct = Math.min((current / (target || 1)) * 100, 100);
  return (
    <div className="dash-macro-row">
      <div className="dash-macro-icon" style={{ color }}>{icon}</div>
      <div className="dash-macro-info">
        <div className="dash-macro-header">
          <span className="dash-macro-label">{label}</span>
          <span className="dash-macro-nums">{Math.round(current)}/{Math.round(target)}g</span>
        </div>
        <div className="dash-macro-track">
          <div className="dash-macro-fill" style={{ width: `${pct}%`, background: color }} />
        </div>
      </div>
    </div>
  );
}

export default function HomePage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const { schedule, loading: scheduleLoading } = useSchedule(user?.id);
  const { templates } = useTemplates(user?.id);
  const { sessions, loading: historyLoading } = useWorkoutHistory(user?.id);
  const { getToday: getHealthToday } = useHealthMetrics(user?.id);
  const { goals } = useNutritionGoals(user?.id);
  const todayStr = new Date().toISOString().split('T')[0];
  const { dailySummary, loading: nutritionLoading } = useFoodLogs(user?.id, todayStr);
  const tk = useTasks(user?.id);
  const [scheduleDay] = useState(() => scheduleToday(loadScheduleSettings()));
  const pinnedProject = tk.projects.find((p) => p.pinned && p.status === 'active');
  const [moneySince] = useState(lastMonthStartIso);
  const wise = useWise(user?.id, moneySince);

  const todayLocal = ymd(new Date());
  const [yesterdayLocal] = useState(() => ymd(new Date(Date.now() - 86400000)));
  const { habits } = useHabits(user?.id);
  const { isCompleted, toggle } = useHabitLogs(user?.id, todayLocal, todayLocal);
  const { getDate: getRize } = useRizeDaily(user?.id, yesterdayLocal, yesterdayLocal);
  const rizeYesterday = getRize(yesterdayLocal);

  const [draft, setDraft] = useState(loadWorkoutDraft);
  const weightUnit = getWeightUnit();
  const healthToday = getHealthToday();

  const today = new Date();
  const dayOfWeek = today.getDay() as DayOfWeek;
  const todayTemplate = schedule.find((s) => s.day_of_week === dayOfWeek)?.template;
  const { templateExercises } = useTemplateExercises(todayTemplate?.id);
  const doneToday = sessions.some((s) => ymd(new Date(s.completed_at)) === todayLocal);
  const weekPreview = Array.from({ length: 7 }, (_, i) => {
    const d = (dayOfWeek + i) % 7 as DayOfWeek;
    const entry = schedule.find((s) => s.day_of_week === d);
    return { day: d, name: DAY_NAMES[d].slice(0, 3), template: entry?.template?.name ?? null, isToday: i === 0 };
  });
  const [weekAgo] = useState(() => Date.now() - 7 * 86400000);
  const thisWeekCount = sessions.filter((s) => new Date(s.completed_at).getTime() >= weekAgo).length;

  const calorieTarget = goals?.calorie_target ?? 2500;
  const proteinTarget = goals?.protein_g ?? 180;
  const carbsTarget = goals?.carbs_g ?? 250;
  const fatTarget = goals?.fat_g ?? 80;
  const mealsLogged = (['breakfast', 'lunch', 'dinner', 'snack'] as MealType[]).filter((mt) => dailySummary.meals[mt].length > 0).length;

  const spend = monthSpend(wise.transactions);
  const home = wise.status?.home_currency ?? 'CAD';
  const spendDiff = spend.lastMonthToDate > 0 ? (spend.total - spend.lastMonthToDate) / spend.lastMonthToDate : null;
  const maxDay = Math.max(1, ...spend.byDay);

  const habitsDone = habits.filter((h) => isCompleted(h.id, todayLocal)).length;
  const hour = today.getHours();
  const greeting = hour < 5 ? 'Late night' : hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';

  if (scheduleLoading || historyLoading) return <LoadingSpinner message="Loading..." />;

  return (
    <div className="page home-page">
      <AppHeader title={greeting} subtitle={format(today, 'EEEE, MMMM d')} />

      {draft && (() => {
        const total = draft.exercises.reduce((n, ex) => n + ex.sets.length, 0);
        return (
          <div className="resume-banner">
            <div>
              <div className="resume-banner-title">Workout in progress</div>
              <div className="resume-banner-sub">
                {draft.templateName ?? 'Workout'} · {draft.completedSetIds.length}/{total} sets · started {format(new Date(draft.startedAt), 'h:mm a')}
              </div>
            </div>
            <div className="resume-banner-actions">
              <button className="btn btn-outline btn-small" onClick={() => {
                if (window.confirm('Discard this unfinished workout? Logged sets will be lost.')) { clearWorkoutDraft(); setDraft(null); }
              }}>Discard</button>
              <button className="btn btn-primary btn-small" onClick={() => navigate(`/workout/${draft.templateId}`)}>
                <Play size={14} /> Resume
              </button>
            </div>
          </div>
        );
      })()}

      {/* 1. Focus */}
      {!tk.loading && (
        <PinnedProject project={pinnedProject} tasks={tk.tasks} today={scheduleDay}
          onUpdateTask={(id, patch) => { void tk.updateTask(id, patch); }} />
      )}

      <div className="home-grid">
        {/* 2. Workout */}
        <section className="home-card home-workout">
          <header className="home-card-head" onClick={() => navigate('/templates')}>
            <span><Dumbbell size={15} /> Workout</span>
            <span className="home-card-meta">{thisWeekCount} this week <ChevronRight size={14} /></span>
          </header>
          {todayTemplate ? (
            <>
              <div className="home-workout-title">
                <div>
                  <div className="home-eyebrow">{doneToday ? 'Done today' : 'Today'}</div>
                  <div className="home-big">{todayTemplate.name}</div>
                </div>
                <button className="btn btn-primary home-start" onClick={() => navigate(`/workout/${todayTemplate.id}`)}>
                  <Play size={16} /> {doneToday ? 'Again' : 'Start'}
                </button>
              </div>
              {templateExercises.length > 0 && (
                <ul className="home-exercises">
                  {templateExercises.slice(0, 5).map((te) => (
                    <li key={te.id}><span>{te.exercise?.name ?? 'Exercise'}</span><em>{te.default_sets} sets</em></li>
                  ))}
                  {templateExercises.length > 5 && <li className="home-more">+{templateExercises.length - 5} more</li>}
                </ul>
              )}
            </>
          ) : (
            <div className="home-workout-title">
              <div>
                <div className="home-eyebrow">Today</div>
                <div className="home-big">Rest day</div>
                <div className="home-sub">Recovery counts. Walk, stretch, sleep.</div>
              </div>
            </div>
          )}
          <div className="home-week">
            {weekPreview.map((d) => (
              <div key={d.day} className={`home-week-day ${d.isToday ? 'is-today' : ''} ${d.template ? '' : 'is-rest'}`}>
                <span>{d.name.slice(0, 1)}</span>
                <b>{d.template ?? '·'}</b>
              </div>
            ))}
          </div>
        </section>

        {/* 3. Nutrition */}
        <section className="home-card home-nutrition">
          <header className="home-card-head" onClick={() => navigate('/nutrition')}>
            <span><Utensils size={15} /> Nutrition</span>
            <span className="home-card-meta">{mealsLogged ? `${mealsLogged} meal${mealsLogged > 1 ? 's' : ''} logged` : 'Nothing logged'} <ChevronRight size={14} /></span>
          </header>
          {nutritionLoading ? <div className="home-sub">Loading…</div> : (
            <div className="home-nutrition-body">
              <MiniCalorieRing consumed={dailySummary.total_calories} target={calorieTarget} />
              <div className="dash-macros">
                <MiniMacroBar label="Protein" icon={<Beef size={14} />} current={dailySummary.total_protein} target={proteinTarget} color="var(--protein-color)" />
                <MiniMacroBar label="Carbs" icon={<Wheat size={14} />} current={dailySummary.total_carbs} target={carbsTarget} color="var(--carbs-color)" />
                <MiniMacroBar label="Fat" icon={<Droplet size={14} />} current={dailySummary.total_fat} target={fatTarget} color="var(--fat-color)" />
              </div>
            </div>
          )}
          <button className="btn btn-outline btn-small home-log" onClick={() => navigate('/nutrition')}><Plus size={14} /> Log food</button>
        </section>
      </div>

      {/* 4. Money */}
      <section className="home-card home-money" onClick={() => navigate('/money')}>
        <header className="home-card-head">
          <span><Landmark size={15} /> Spending</span>
          <span className="home-card-meta">{wise.status ? format(today, 'MMMM') : 'Connect Wise'} <ChevronRight size={14} /></span>
        </header>
        {wise.loading ? <div className="home-sub">Loading…</div> : !wise.status ? (
          <div className="home-sub">Connect your Wise account to see what you spend each day and month.</div>
        ) : (
          <div className="home-money-body">
            <div className="home-money-stats">
              <div>
                <div className="home-eyebrow">This month</div>
                <div className="home-big">{fmtMoney(spend.total, home, true)}</div>
                {spendDiff !== null && (
                  <div className={`home-money-diff ${spendDiff > 0 ? 'money-up' : 'money-down'}`}>
                    {spendDiff > 0 ? <TrendingUp size={12} /> : <TrendingDown size={12} />}
                    {Math.abs(Math.round(spendDiff * 100))}% vs last month
                  </div>
                )}
              </div>
              <div>
                <div className="home-eyebrow">Today</div>
                <div className="home-mid">{fmtMoney(spend.today, home)}</div>
                {spend.byCategory[0] && <div className="home-sub">Top this month: {spend.byCategory[0][0]}</div>}
              </div>
            </div>
            <div className="home-money-spark" aria-hidden="true">
              {spend.byDay.map((v, i) => (
                <span key={i} className={i === today.getDate() - 1 ? 'is-today' : i >= today.getDate() ? 'is-future' : ''}>
                  {v > 0 && <i style={{ height: `${(v / maxDay) * 100}%` }} />}
                </span>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* 5. Habits + vitals, compact */}
      {habits.length > 0 && (
        <section className="home-card home-habits">
          <header className="home-card-head" onClick={() => navigate('/habits')}>
            <span><CheckSquare size={15} /> Habits</span>
            <span className="home-card-meta">{habitsDone}/{habits.length} <ChevronRight size={14} /></span>
          </header>
          <div className="home-habit-row">
            {habits.map((h) => {
              const done = isCompleted(h.id, todayLocal);
              return (
                <button key={h.id} className={`home-habit ${done ? 'is-done' : ''}`} onClick={() => toggle(h.id, todayLocal)} title={h.name}>
                  <span>{h.emoji || '•'}</span>{h.name}
                </button>
              );
            })}
          </div>
        </section>
      )}

      {healthToday && (
        <div className="dash-vitals home-vitals">
          {healthToday.weight != null && (
            <div className="dash-vital" onClick={() => navigate('/health')}>
              <Scale size={14} />
              <span className="dash-vital-val">
                {(() => {
                  const kg = healthToday.weight_unit === 'lbs' ? healthToday.weight / KG_TO_LBS : healthToday.weight;
                  return weightUnit === 'kg' ? kg.toFixed(1) : (kg * KG_TO_LBS).toFixed(0);
                })()}
              </span>
              <span className="dash-vital-label">{weightUnit}</span>
            </div>
          )}
          {healthToday.recovery_score != null && (
            <div className="dash-vital"><Heart size={14} /><span className="dash-vital-val">{healthToday.recovery_score}%</span><span className="dash-vital-label">Recovery</span></div>
          )}
          {healthToday.hrv != null && (
            <div className="dash-vital"><TrendingUp size={14} /><span className="dash-vital-val">{Math.round(healthToday.hrv)}</span><span className="dash-vital-label">HRV</span></div>
          )}
          {healthToday.sleep_duration_minutes != null && (
            <div className="dash-vital"><Moon size={14} /><span className="dash-vital-val">{Math.floor(healthToday.sleep_duration_minutes / 60)}h{Math.round(healthToday.sleep_duration_minutes % 60)}m</span><span className="dash-vital-label">Sleep</span></div>
          )}
          {rizeYesterday && (
            <div className="dash-vital"><Clock size={14} /><span className="dash-vital-val">{Math.floor(rizeYesterday.work_seconds / 3600)}h</span><span className="dash-vital-label">yest. work</span></div>
          )}
        </div>
      )}

      {templates.length === 0 && (
        <div className="empty-state">
          <h3>Get Started</h3>
          <p>Create your workout splits to begin tracking.</p>
          <button className="btn btn-primary" onClick={() => navigate('/templates')}>Create Splits</button>
        </div>
      )}
    </div>
  );
}
