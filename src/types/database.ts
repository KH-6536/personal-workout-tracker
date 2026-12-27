export interface Profile {
  id: string;
  display_name: string | null;
  created_at: string;
}

export interface Exercise {
  id: string;
  user_id: string;
  name: string;
  muscle_group: string | null;
  created_at: string;
}

export interface SplitTemplate {
  id: string;
  user_id: string;
  name: string;
  created_at: string;
  updated_at: string;
}

export interface TemplateExercise {
  id: string;
  template_id: string;
  exercise_id: string;
  sort_order: number;
  default_sets: number;
  created_at: string;
  exercise?: Exercise;
}

export interface WeeklySchedule {
  id: string;
  user_id: string;
  day_of_week: number; // 0=Sunday, 6=Saturday
  template_id: string | null;
  template?: SplitTemplate;
}

export interface WorkoutSession {
  id: string;
  user_id: string;
  template_id: string | null;
  template_name: string | null;
  started_at: string;
  completed_at: string;
  notes: string | null;
  created_at: string;
}

export interface WorkoutSet {
  id: string;
  session_id: string;
  exercise_id: string | null;
  exercise_name: string;
  set_number: number;
  reps: number | null;
  weight: number | null;
  created_at: string;
}

// For active workout tracking (in-memory before save)
export interface ActiveSet {
  id: string; // temp client ID
  exercise_id: string;
  exercise_name: string;
  set_number: number;
  reps: string;
  weight: string;
  previous_reps: number | null;
  previous_weight: number | null;
}

export interface ActiveExercise {
  exercise_id: string;
  exercise_name: string;
  sets: ActiveSet[];
}

export interface HealthMetric {
  id: string;
  user_id: string;
  date: string; // YYYY-MM-DD
  weight: number | null;
  weight_unit: string | null;
  body_fat_pct: number | null;
  lean_mass_kg: number | null;
  recovery_score: number | null;
  resting_heart_rate: number | null;
  hrv: number | null;
  spo2: number | null;
  skin_temp: number | null;
  strain_score: number | null;
  calories: number | null;
  sleep_duration_minutes: number | null;
  sleep_efficiency: number | null;
  sleep_performance: number | null;
  source: string;
  created_at: string;
  updated_at: string;
}

export interface WhoopConnection {
  id: string;
  user_id: string;
  expires_at: string;
  whoop_user_id: string | null;
  created_at: string;
  updated_at: string;
}

export type DayOfWeek = 0 | 1 | 2 | 3 | 4 | 5 | 6;

export const DAY_NAMES: Record<DayOfWeek, string> = {
  0: 'Sunday',
  1: 'Monday',
  2: 'Tuesday',
  3: 'Wednesday',
  4: 'Thursday',
  5: 'Friday',
  6: 'Saturday',
};

// ============================================
// Nutrition Tracking
// ============================================

export type MealType = 'breakfast' | 'lunch' | 'dinner' | 'snack';

export const MEAL_LABELS: Record<MealType, string> = {
  breakfast: 'Breakfast',
  lunch: 'Lunch',
  dinner: 'Dinner',
  snack: 'Snack',
};

export interface Micronutrients {
  vitamin_a_mcg?: number;
  vitamin_c_mg?: number;
  vitamin_d_mcg?: number;
  calcium_mg?: number;
  iron_mg?: number;
  potassium_mg?: number;
  magnesium_mg?: number;
  zinc_mg?: number;
  [key: string]: number | undefined;
}

export interface NutritionGoals {
  id: string;
  user_id: string;
  calorie_target: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  created_at: string;
  updated_at: string;
}

export interface FoodLog {
  id: string;
  user_id: string;
  date: string;
  meal_type: MealType;
  food_name: string;
  serving_description: string | null;
  calories: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  fiber_g: number | null;
  sugar_g: number | null;
  sodium_mg: number | null;
  micronutrients: Micronutrients;
  source: string;
  raw_input: string | null;
  created_at: string;
}

export interface ParsedFoodItem {
  food_name: string;
  serving_description: string;
  calories: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  fiber_g: number | null;
  sugar_g: number | null;
  sodium_mg: number | null;
  micronutrients: Micronutrients;
}

export interface CustomFood {
  id: string;
  user_id: string;
  food_name: string;
  serving_description: string | null;
  calories: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  fiber_g: number | null;
  sugar_g: number | null;
  sodium_mg: number | null;
  micronutrients: Micronutrients;
  use_count: number;
  last_used_at: string;
  created_at: string;
}

export interface DailyNutritionSummary {
  date: string;
  total_calories: number;
  total_protein: number;
  total_carbs: number;
  total_fat: number;
  meals: Record<MealType, FoodLog[]>;
}

// ============================================
// Habits
// ============================================

export interface Habit {
  id: string;
  user_id: string;
  name: string;
  emoji: string | null;
  goal_per_month: number;
  display_order: number;
  archived: boolean;
  created_at: string;
  updated_at: string;
}

export interface HabitLog {
  habit_id: string;
  user_id: string;
  log_date: string; // YYYY-MM-DD
  created_at: string;
}

export interface HabitStats {
  habit_id: string;
  total_completions: number;
  goal: number;
  consistency_pct: number; // 0-100, completions / goal
  current_streak: number;
  longest_streak: number;
  last_completed_date: string | null;
}

// ============================================
// Rize integration
// ============================================

export interface RizeDaily {
  user_id: string;
  log_date: string; // YYYY-MM-DD (in user's timezone)
  work_seconds: number;
  focus_seconds: number | null;
  meeting_seconds: number | null;
  break_seconds: number | null;
  fetched_at: string;
}

export interface RizeConnectionStatus {
  user_id: string;
  timezone: string;
  last_synced_at: string | null;
  created_at: string;
  updated_at: string;
}

// ============================================
// Time-blocking (Schedule page)
// ============================================

export interface BlockCategory {
  id: string;
  user_id: string;
  name: string;           // normalized key (lowercase, trimmed) — the join value
  color: string;          // hex
  icon: string | null;    // lucide icon name
  override_calendar_color?: boolean; // true: this color beats the calendar's color for synced events
  created_at: string;
  updated_at: string;
}

export interface TimeBlock {
  id: string;
  user_id: string;
  block_date: string;     // YYYY-MM-DD
  start_time: string;     // HH:MM:SS
  end_time: string;       // HH:MM:SS
  title: string;
  category_name: string | null;
  notes: string | null;
  completed_at: string | null;
  source: 'manual' | 'gcal';
  external_id: string | null;
  calendar_id: string | null; // which calendar feed a synced block came from
  tz?: string | null;         // time zone the synced wall times were written in
  created_at: string;
  updated_at: string;
}

// Bundle of the block plus its resolved category (color/icon) for rendering.
export interface TimeBlockWithCategory extends TimeBlock {
  category: BlockCategory | null;
}

// A connected calendar (Google Calendar secret iCal address). Users can have several.
export interface CalendarFeed {
  id: string;
  user_id: string;
  name: string;
  color: string;
  ical_url: string;
  last_synced_at: string | null;
  last_error: string | null;
  created_at: string;
  updated_at: string;
}

export type PhotoPose = 'front' | 'side' | 'back';

export const PHOTO_POSES: { pose: PhotoPose; label: string }[] = [
  { pose: 'front', label: 'Front' },
  { pose: 'side', label: 'Side' },
  { pose: 'back', label: 'Back' },
];

export interface ProgressPhoto {
  id: string;
  user_id: string;
  photo_date: string; // YYYY-MM-DD, local
  pose: PhotoPose;
  storage_path: string;
  thumb_path: string | null;
  created_at: string;
  updated_at: string;
}

export type TaskStatus = 'todo' | 'in_progress' | 'done';

export const TASK_STATUSES: { status: TaskStatus; label: string }[] = [
  { status: 'todo', label: 'Not started' },
  { status: 'in_progress', label: 'In progress' },
  { status: 'done', label: 'Done' },
];

export interface TaskLabel {
  id: string;
  user_id: string;
  name: string;
  color: string;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export type ProjectStatus = 'active' | 'done' | 'archived';

export interface Project {
  id: string;
  user_id: string;
  name: string;
  objective: string | null;
  color: string;
  deadline: string | null; // YYYY-MM-DD
  pinned: boolean;
  status: ProjectStatus;
  sort_order: number;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface Task {
  id: string;
  user_id: string;
  title: string;
  notes: string | null;
  status: TaskStatus;
  label_id: string | null;
  project_id: string | null;
  scheduled_date: string | null; // YYYY-MM-DD, set when planned onto a day
  start_time: string | null;     // HH:MM:SS
  duration_min: number;
  sort_order: number;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface DailyNote {
  id: string;
  user_id: string;
  note_date: string; // YYYY-MM-DD, local
  body: string;
  tags: string[];
  created_at: string;
  updated_at: string;
}

export interface ScreenTimeHour {
  user_id: string;
  hour_start: string; // ISO, start of a UTC clock hour
  active_seconds: number;
  apps: [string, number][];
  domains: [string, number][];
  titles: [string, string, number][];
  updated_at: string;
}

export interface WiseStatus {
  profile_name: string | null;
  home_currency: string;
  last_synced_at: string | null;
  last_error: string | null;
  connected_at: string;
  profiles: { id: number; type: string; name: string | null }[] | null;
}
export interface WiseBalance {
  balance_id: number;
  profile_id: number | null;
  balance_type: string | null;
  name: string | null;
  currency: string;
  amount: number;
  amount_home: number | null;
}
export interface WiseTransaction {
  reference: string;
  profile_id: number | null;
  occurred_at: string;
  direction: 'in' | 'out';
  kind: string | null;
  amount: number;
  currency: string;
  amount_home: number | null;
  fees: number;
  description: string | null;
  merchant: string | null;
  category: string | null;
}
