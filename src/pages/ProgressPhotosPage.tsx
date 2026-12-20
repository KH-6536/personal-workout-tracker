import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ChevronLeft, ChevronRight } from 'lucide-react';
import { addDays, format, parseISO } from 'date-fns';
import { useAuth } from '../hooks/useAuth';
import { useProgressPhotos, localYmd, type PhotoWithUrl } from '../hooks/useProgressPhotos';
import PhotoCaptureButtons from '../components/PhotoCaptureButtons';
import ProgressPhotoSlots from '../components/ProgressPhotoSlots';
import ProgressPhotoViewer from '../components/ProgressPhotoViewer';
import LoadingSpinner from '../components/LoadingSpinner';
import DailyNoteCard from '../components/DailyNoteCard';
import { useDailyNotes } from '../hooks/useDailyNotes';
import { PHOTO_POSES } from '../types/database';

export default function ProgressPhotosPage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { photos, loading, savePhoto, saveSession, deletePhoto } = useProgressPhotos(user?.id);
  const [today] = useState(() => localYmd());
  const [params] = useSearchParams();
  const asked = params.get('date');
  const [date, setDate] = useState(asked && /^\d{4}-\d{2}-\d{2}$/.test(asked) && asked <= today ? asked : today);
  const { notes, loading: notesLoading, saveNote } = useDailyNotes(user?.id);
  const noteFor = (d: string) => notes.find((n) => n.note_date === d);
  const [viewing, setViewing] = useState<PhotoWithUrl | null>(null);

  const shiftDate = (n: number) => {
    const next = localYmd(addDays(parseISO(date), n));
    if (next <= today) setDate(next);
  };

  // Group by day, newest first (days with only a note count too)
  const days = [...new Set([...photos.map((p) => p.photo_date), ...notes.map((n) => n.note_date)])].sort().reverse();
  const photoDays = new Set(photos.map((p) => p.photo_date)).size;

  if (loading) return <LoadingSpinner message="Loading photos..." />;

  return (
    <div className="page">
      <div className="photos-page-header">
        <button className="btn-icon" onClick={() => navigate('/health')} aria-label="Back">
          <ArrowLeft size={24} />
        </button>
        <div>
          <p className="header-subtitle">{photoDays} {photoDays === 1 ? 'day' : 'days'} logged</p>
          <h1 className="header-title">Progress Photos</h1>
        </div>
      </div>

      <div className="photos-date-nav">
        <button className="btn-icon-small" onClick={() => shiftDate(-1)} aria-label="Previous day">
          <ChevronLeft size={20} />
        </button>
        <span>{date === today ? 'Today' : format(parseISO(date), 'EEE, MMM d')}</span>
        <button className="btn-icon-small" onClick={() => shiftDate(1)} disabled={date >= today} aria-label="Next day">
          <ChevronRight size={20} />
        </button>
      </div>

      <PhotoCaptureButtons
        photos={photos}
        onSaveSession={(shots) => saveSession(date, shots)}
        takeLabel={date === today ? 'Take pictures' : `Take for ${format(parseISO(date), 'MMM d')}`}
      />
      <ProgressPhotoSlots
        date={date}
        photos={photos}
        onSave={savePhoto}
        onDelete={deletePhoto}
        onView={setViewing}
      />

      {!notesLoading && (
        <DailyNoteCard
          key={date}
          date={date}
          note={noteFor(date)}
          onSave={saveNote}
          title={date === today ? "Today's notes" : `Notes for ${format(parseISO(date), 'MMM d')}`}
        />
      )}

      <h3 className="section-title" style={{ marginTop: '1.5rem' }}>History</h3>
      {days.length === 0 ? (
        <p className="empty-text">No photos yet. Take today's three above.</p>
      ) : (
        <div className="photo-history">
          {days.map((d) => (
            <div key={d} className="photo-history-row">
              <button className="photo-history-date" onClick={() => setDate(d)} title="Edit this day">
                <span>{format(parseISO(d), 'MMM d')}</span>
                <span className="photo-history-dow">{format(parseISO(d), 'EEE')}</span>
              </button>
              <div className="photo-history-thumbs">
                {PHOTO_POSES.map(({ pose, label }) => {
                  const p = photos.find((x) => x.photo_date === d && x.pose === pose);
                  return p?.url ? (
                    <button key={pose} className="photo-history-thumb" onClick={() => setViewing(p)}>
                      <img src={p.thumbUrl ?? p.url} alt={`${label} ${d}`} loading="lazy" />
                    </button>
                  ) : (
                    <div key={pose} className="photo-history-thumb photo-history-thumb--empty">{label}</div>
                  );
                })}
              </div>
              {noteFor(d) && (
                <button className="photo-history-note" onClick={() => setDate(d)}>
                  {noteFor(d)!.tags.map((t) => (
                    <span key={t} className="daily-note-chip">{t}</span>
                  ))}
                  {noteFor(d)!.body && <span className="photo-history-note-body">{noteFor(d)!.body}</span>}
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {viewing && (
        <ProgressPhotoViewer photos={photos} initial={viewing} onClose={() => setViewing(null)} />
      )}
    </div>
  );
}
