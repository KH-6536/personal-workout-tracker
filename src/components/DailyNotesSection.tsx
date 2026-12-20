import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useDailyNotes } from '../hooks/useDailyNotes';
import { localYmd } from '../hooks/useProgressPhotos';
import DailyNoteCard from './DailyNoteCard';

/** Today's diary entry on the Health page, with recent entries underneath. */
export default function DailyNotesSection({ userId }: { userId: string }) {
  const navigate = useNavigate();
  const { notes, loading, saveNote } = useDailyNotes(userId);
  const [today] = useState(() => localYmd());
  if (loading) return null;
  return (
    <DailyNoteCard
      key={today}
      date={today}
      note={notes.find((n) => n.note_date === today)}
      history={notes}
      onSave={saveNote}
      onPickDate={(d) => navigate(`/health/photos?date=${d}`)}
      title="Today's notes"
    />
  );
}
