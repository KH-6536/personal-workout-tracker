import { Outlet, NavLink, useLocation } from 'react-router-dom';
import { Home, Calendar, Layers, Heart, Utensils, LogOut, Dumbbell, CheckSquare, CalendarClock, Monitor } from 'lucide-react';
import { useEffect } from 'react';
import { useAuth } from '../hooks/useAuth';
import { peekWorkoutDraft, saveWorkoutDraft, markWorkoutDraftSynced } from '../lib/workoutDraft';
import { queueWorkoutSave } from '../lib/workoutSync';

/** A workout left unsaved (no signal, app killed) gets pushed to the database on the next app open. */
function useFlushLeftoverWorkout(userId: string | undefined, onWorkoutPage: boolean) {
  useEffect(() => {
    if (!userId || onWorkoutPage) return;
    const draft = peekWorkoutDraft();
    if (!draft || (draft.syncedAt && draft.syncedAt === draft.updatedAt)) return;
    let d = draft;
    if (!d.sessionId) {
      d = { ...d, sessionId: crypto.randomUUID() };
      saveWorkoutDraft(d);
    }
    queueWorkoutSave({
      sessionId: d.sessionId!,
      userId,
      templateId: d.templateId,
      templateName: d.templateName,
      startedAt: d.startedAt,
      exercises: d.exercises,
    }).then((ok) => ok && markWorkoutDraftSynced(d.updatedAt));
  }, [userId, onWorkoutPage]);
}

export default function Layout() {
  const { signOut, user } = useAuth();
  const location = useLocation();
  const isWorkout = location.pathname.startsWith('/workout/');
  useFlushLeftoverWorkout(user?.id, isWorkout);

  // Hide bottom nav during active workout for max screen real estate
  if (isWorkout) {
    return <Outlet />;
  }

  return (
    <div className="app-layout">
      <main className="app-main">
        <Outlet />
      </main>
      <nav className="bottom-nav">
        <NavLink to="/" className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}>
          <Home size={22} />
          <span>Home</span>
        </NavLink>
        <NavLink to="/schedule" className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}>
          <CalendarClock size={22} />
          <span>Schedule</span>
        </NavLink>
        <NavLink to="/screen" className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}>
          <Monitor size={22} />
          <span>Screen</span>
        </NavLink>
        <NavLink to="/habits" className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}>
          <CheckSquare size={22} />
          <span>Habits</span>
        </NavLink>
        <NavLink to="/nutrition" className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}>
          <Utensils size={22} />
          <span>Nutrition</span>
        </NavLink>
        <NavLink to="/health" className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}>
          <Heart size={22} />
          <span>Health</span>
        </NavLink>
        <NavLink to="/templates" className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}>
          <Layers size={22} />
          <span>Splits</span>
        </NavLink>
        <NavLink to="/history" className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}>
          <Calendar size={22} />
          <span>History</span>
        </NavLink>
        <button className="nav-item" onClick={signOut}>
          <LogOut size={22} />
          <span>Logout</span>
        </button>
      </nav>
    </div>
  );
}

export function AppHeader({ title, subtitle }: { title: string; subtitle?: string }) {
  return (
    <header className="app-header">
      <Dumbbell size={28} className="header-icon" />
      <div>
        {subtitle && <p className="header-subtitle">{subtitle}</p>}
        <h1 className="header-title">{title}</h1>
      </div>
    </header>
  );
}
