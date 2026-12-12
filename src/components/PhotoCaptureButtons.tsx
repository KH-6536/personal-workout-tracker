import { useRef, useState } from 'react';
import { Camera, Images } from 'lucide-react';
import type { PhotoPose } from '../types/database';
import { latestByPose, type PhotoWithUrl } from '../hooks/useProgressPhotos';
import PhotoBooth from './PhotoBooth';

const ORDER: PhotoPose[] = ['front', 'side', 'back'];

/**
 * "Take pictures" (in-app camera, one click per pose) and
 * "Import from Photos" (pick 3 shots taken in the iPhone Camera app,
 * assigned Front, Side, Back in the order selected).
 */
export default function PhotoCaptureButtons({
  photos,
  onSaveSession,
  takeLabel = 'Take pictures',
}: {
  photos: PhotoWithUrl[];
  onSaveSession: (shots: Partial<Record<PhotoPose, Blob>>) => Promise<void>;
  takeLabel?: string;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [booth, setBooth] = useState<{ initial?: Partial<Record<PhotoPose, Blob>> } | null>(null);

  const handleImport = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (files.length === 0) return;
    if (files.length > 3) alert('Only the first 3 selected photos will be used (Front, Side, Back).');
    const initial: Partial<Record<PhotoPose, Blob>> = {};
    files.slice(0, 3).forEach((f, i) => (initial[ORDER[i]] = f));
    setBooth({ initial });
  };

  return (
    <>
      <div className="photo-capture-buttons">
        <button className="btn btn-primary" onClick={() => setBooth({})}>
          <Camera size={16} /> {takeLabel}
        </button>
        <button className="btn btn-outline" onClick={() => fileRef.current?.click()}>
          <Images size={16} /> Import from Photos
        </button>
        <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={handleImport} />
      </div>
      {booth && (
        <PhotoBooth
          ghostUrls={latestByPose(photos)}
          initialShots={booth.initial}
          onSave={onSaveSession}
          onClose={() => setBooth(null)}
        />
      )}
    </>
  );
}
