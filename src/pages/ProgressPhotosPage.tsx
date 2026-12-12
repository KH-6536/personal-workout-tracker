import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, ChevronLeft, ChevronRight, Camera } from 'lucide-react';
import { addDays, format, parseISO } from 'date-fns';
import { useAuth } from '../hooks/useAuth';
import { useProgressPhotos, localYmd, latestByPose, type PhotoWithUrl } from '../hooks/useProgressPhotos';
import PhotoBooth from '../components/PhotoBooth';
import ProgressPhotoSlots from '../components/ProgressPhotoSlots';
import ProgressPhotoViewer from '../components/ProgressPhotoViewer';
import LoadingSpinner from '../components/LoadingSpinner';
import { PHOTO_POSES } from '../types/database';

export default function ProgressPhotosPage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { photos, loading, savePhoto, saveSession, deletePhoto } = useProgressPhotos(user?.id);
  const [today] = useState(() => localYmd());
  const [date, setDate] = useState(today);
  const [viewing, setViewing] = useState<PhotoWithUrl | null>(null);
  const [booth, setBooth] = useState(false);

  const shiftDate = (n: number) => {
    const next = localYmd(addDays(parseISO(date), n));
    if (next <= today) setDate(next);
  };

  // Group by day, newest first
  const days = [...new Set(photos.map((p) => p.photo_date))].sort().reverse();

  if (loading) return <LoadingSpinner message="Loading photos..." />;

  return (
    <div className="page">
      <div className="photos-page-header">
        <button className="btn-icon" onClick={() => navigate('/health')} aria-label="Back">
          <ArrowLeft size={24} />
        </button>
        <div>
          <p className="header-subtitle">{days.length} {days.length === 1 ? 'day' : 'days'} logged</p>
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

      <button className="btn btn-primary btn-full photo-take-btn" onClick={() => setBooth(true)}>
        <Camera size={16} /> Take pictures{date === today ? '' : ` for ${format(parseISO(date), 'MMM d')}`}
      </button>
      <ProgressPhotoSlots
        date={date}
        photos={photos}
        onSave={savePhoto}
        onDelete={deletePhoto}
        onView={setViewing}
      />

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
            </div>
          ))}
        </div>
      )}

      {booth && (
        <PhotoBooth
          ghostUrls={latestByPose(photos)}
          onSave={(shots) => saveSession(date, shots)}
          onClose={() => setBooth(false)}
        />
      )}
      {viewing && (
        <ProgressPhotoViewer photos={photos} initial={viewing} onClose={() => setViewing(null)} />
      )}
    </div>
  );
}
