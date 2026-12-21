-- Workouts save to the database while you log them (not only on "Finish").
-- Each save replaces that session's sets, which needs update/delete rights.

create policy "Users can update own workout sets"
  on public.workout_sets for update
  using (exists (
    select 1 from public.workout_sessions
    where id = workout_sets.session_id and user_id = auth.uid()
  ));

create policy "Users can delete own workout sets"
  on public.workout_sets for delete
  using (exists (
    select 1 from public.workout_sessions
    where id = workout_sets.session_id and user_id = auth.uid()
  ));

create policy "Users can delete own workout sessions"
  on public.workout_sessions for delete using (auth.uid() = user_id);
