import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Camera, ChevronRight } from 'lucide-react';
import { useProgressPhotos, localYmd, latestByPose, type PhotoWithUrl } from '../hooks/useProgressPhotos';
import PhotoBooth from './PhotoBooth';
import ProgressPhotoSlots from './ProgressPhotoSlots';
import ProgressPhotoViewer from './ProgressPhotoViewer';

/** Today's front/side/back on the Health page, with a link to history + compare. */
export default function ProgressPhotosCard({ userId }: { userId: string }) {
  const navigate = useNavigate();
  const { photos, savePhoto, saveSession, deletePhoto } = useProgressPhotos(userId);
  const [today] = useState(() => localYmd());
  const [viewing, setViewing] = useState<PhotoWithUrl | null>(null);
  const [booth, setBooth] = useState(false);
  const doneToday = photos.filter((p) => p.photo_date === today).length;

  return (
    <div className="progress-photos-card">
      <div className="progress-photos-head">
        <div className="progress-photos-title">
          <Camera size={16} />
          <span>Progress Photos</span>
          <span className="progress-photos-count">{doneToday}/3 today</span>
        </div>
        <button className="progress-photos-link" onClick={() => navigate('/health/photos')}>
          History <ChevronRight size={14} />
        </button>
      </div>
      <button className="btn btn-primary btn-full photo-take-btn" onClick={() => setBooth(true)}>
        <Camera size={16} /> {doneToday === 3 ? 'Retake all 3' : 'Take pictures'}
      </button>
      <ProgressPhotoSlots
        date={today}
        photos={photos}
        onSave={savePhoto}
        onDelete={deletePhoto}
        onView={setViewing}
      />
      {booth && (
        <PhotoBooth
          ghostUrls={latestByPose(photos)}
          onSave={(shots) => saveSession(today, shots)}
          onClose={() => setBooth(false)}
        />
      )}
      {viewing && <ProgressPhotoViewer photos={photos} initial={viewing} onClose={() => setViewing(null)} />}
    </div>
  );
}
