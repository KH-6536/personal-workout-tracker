import { useRef, useState } from 'react';
import { Camera, RefreshCw, Trash2, Loader2 } from 'lucide-react';
import { PHOTO_POSES, type PhotoPose } from '../types/database';
import type { PhotoWithUrl } from '../hooks/useProgressPhotos';

function Slot({
  label,
  photo,
  onPick,
  onDelete,
  onView,
}: {
  label: string;
  photo: PhotoWithUrl | undefined;
  onPick: (file: File) => Promise<void>;
  onDelete: () => Promise<void>;
  onView: () => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<'upload' | 'delete' | null>(null);

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ''; // allow picking the same file again
    if (!file) return;
    setBusy('upload');
    try {
      await onPick(file);
    } catch (err) {
      console.error('Photo upload failed:', err);
      alert(`Couldn't save the ${label.toLowerCase()} photo. Please try again.`);
    } finally {
      setBusy(null);
    }
  };

  const handleDelete = async () => {
    if (!window.confirm(`Delete the ${label.toLowerCase()} photo?`)) return;
    setBusy('delete');
    try {
      await onDelete();
    } catch (err) {
      console.error('Photo delete failed:', err);
      alert('Could not delete the photo. Please try again.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="photo-slot">
      <input ref={inputRef} type="file" accept="image/*" hidden onChange={handleFile} />
      {photo?.url ? (
        <>
          <button className="photo-slot-img" onClick={onView} aria-label={`View ${label} photo`}>
            <img src={photo.thumbUrl ?? photo.url} alt={`${label} progress photo`} loading="lazy" />
          </button>
          <div className="photo-slot-actions">
            <button className="photo-slot-action" onClick={() => inputRef.current?.click()} disabled={!!busy} title="Retake">
              <RefreshCw size={14} />
            </button>
            <button className="photo-slot-action danger" onClick={handleDelete} disabled={!!busy} title="Delete">
              <Trash2 size={14} />
            </button>
          </div>
        </>
      ) : (
        <button className="photo-slot-empty" onClick={() => inputRef.current?.click()} disabled={!!busy}>
          <Camera size={22} />
          <span>Add</span>
        </button>
      )}
      {busy && (
        <div className="photo-slot-busy">
          <Loader2 size={22} className="spin" />
        </div>
      )}
      <div className="photo-slot-label">{label}</div>
    </div>
  );
}

export default function ProgressPhotoSlots({
  date,
  photos,
  onSave,
  onDelete,
  onView,
}: {
  date: string;
  photos: PhotoWithUrl[];
  onSave: (date: string, pose: PhotoPose, file: File) => Promise<void>;
  onDelete: (photo: PhotoWithUrl) => Promise<void>;
  onView: (photo: PhotoWithUrl) => void;
}) {
  return (
    <div className="photo-slots">
      {PHOTO_POSES.map(({ pose, label }) => {
        const photo = photos.find((p) => p.photo_date === date && p.pose === pose);
        return (
          <Slot
            key={pose}
            label={label}
            photo={photo}
            onPick={(file) => onSave(date, pose, file)}
            onDelete={() => onDelete(photo!)}
            onView={() => photo && onView(photo)}
          />
        );
      })}
    </div>
  );
}
