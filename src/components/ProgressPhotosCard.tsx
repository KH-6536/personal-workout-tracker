import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Camera, ChevronRight } from 'lucide-react';
import { useProgressPhotos, localYmd, type PhotoWithUrl } from '../hooks/useProgressPhotos';
import PhotoCaptureButtons from './PhotoCaptureButtons';
import ProgressPhotoSlots from './ProgressPhotoSlots';
import ProgressPhotoViewer from './ProgressPhotoViewer';

/** Today's front/side/back on the Health page, with a link to history + compare. */
export default function ProgressPhotosCard({ userId }: { userId: string }) {
  const navigate = useNavigate();
  const { photos, savePhoto, saveSession, deletePhoto } = useProgressPhotos(userId);
  const [today] = useState(() => localYmd());
  const [viewing, setViewing] = useState<PhotoWithUrl | null>(null);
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
      <PhotoCaptureButtons
        photos={photos}
        onSaveSession={(shots) => saveSession(today, shots)}
        takeLabel={doneToday === 3 ? 'Retake all 3' : 'Take pictures'}
      />
      <ProgressPhotoSlots
        date={today}
        photos={photos}
        onSave={savePhoto}
        onDelete={deletePhoto}
        onView={setViewing}
      />
      {viewing && <ProgressPhotoViewer photos={photos} initial={viewing} onClose={() => setViewing(null)} />}
    </div>
  );
}
