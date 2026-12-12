import { useEffect, useRef, useState } from 'react';
import { X, ChevronLeft, ChevronRight, Columns2 } from 'lucide-react';
import { format, parseISO } from 'date-fns';
import { PHOTO_POSES, type PhotoPose } from '../types/database';
import type { PhotoWithUrl } from '../hooks/useProgressPhotos';

const fmtDate = (d: string) => format(parseISO(d), 'EEE, MMM d, yyyy');
const fmtShort = (d: string) => format(parseISO(d), 'MMM d');

export default function ProgressPhotoViewer({
  photos,
  initial,
  onClose,
}: {
  photos: PhotoWithUrl[];
  initial: PhotoWithUrl;
  onClose: () => void;
}) {
  const [pose, setPose] = useState<PhotoPose>(initial.pose);
  const [date, setDate] = useState(initial.photo_date);
  const [compare, setCompare] = useState(false);
  const [compareDate, setCompareDate] = useState<string | null>(null);
  const touchX = useRef<number | null>(null);

  // Oldest -> newest dates that have this pose
  const poseDates = photos
    .filter((p) => p.pose === pose)
    .map((p) => p.photo_date)
    .sort();
  const idx = poseDates.indexOf(date);
  const current = photos.find((p) => p.pose === pose && p.photo_date === date);
  const baseDate = compareDate && poseDates.includes(compareDate) ? compareDate : poseDates[0];
  const base = photos.find((p) => p.pose === pose && p.photo_date === baseDate);

  const go = (dir: -1 | 1) => {
    const next = poseDates[idx + dir];
    if (next) setDate(next);
  };

  const switchPose = (next: PhotoPose) => {
    setPose(next);
    // Stay on the same day if it has that pose, otherwise jump to the closest earlier one.
    const dates = photos.filter((p) => p.pose === next).map((p) => p.photo_date).sort();
    if (!dates.includes(date) && dates.length) {
      setDate([...dates].reverse().find((d) => d <= date) ?? dates[0]);
    }
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowLeft') go(-1);
      if (e.key === 'ArrowRight') go(1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const onTouchStart = (e: React.TouchEvent) => {
    touchX.current = e.touches[0].clientX;
  };
  const onTouchEnd = (e: React.TouchEvent) => {
    if (touchX.current == null) return;
    const dx = e.changedTouches[0].clientX - touchX.current;
    touchX.current = null;
    if (Math.abs(dx) > 50) go(dx > 0 ? -1 : 1);
  };

  return (
    <div className="photo-viewer">
      <div className="photo-viewer-top">
        <div className="unit-toggle">
          {PHOTO_POSES.map((p) => (
            <button
              key={p.pose}
              className={`unit-toggle-btn ${pose === p.pose ? 'active' : ''}`}
              onClick={() => switchPose(p.pose)}
            >
              {p.label}
            </button>
          ))}
        </div>
        <div className="photo-viewer-top-right">
          <button
            className={`btn-icon-small ${compare ? 'swap-active' : ''}`}
            onClick={() => setCompare((c) => !c)}
            title="Compare"
            disabled={poseDates.length < 2}
          >
            <Columns2 size={18} />
          </button>
          <button className="btn-icon-small" onClick={onClose} title="Close">
            <X size={20} />
          </button>
        </div>
      </div>

      <div className="photo-viewer-stage" onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
        {compare && base ? (
          <div className="photo-compare">
            <figure>
              {base.url && <img src={base.url} alt="" />}
              <figcaption>
                <select value={baseDate} onChange={(e) => setCompareDate(e.target.value)}>
                  {poseDates.map((d) => (
                    <option key={d} value={d}>{fmtShort(d)}</option>
                  ))}
                </select>
              </figcaption>
            </figure>
            <figure>
              {current?.url && <img src={current.url} alt="" />}
              <figcaption>{fmtShort(date)}</figcaption>
            </figure>
          </div>
        ) : current?.url ? (
          <img className="photo-viewer-img" src={current.url} alt={`${pose} on ${date}`} />
        ) : (
          <p className="empty-text">No {pose} photo for this day.</p>
        )}
      </div>

      <div className="photo-viewer-nav">
        <button className="btn-icon" onClick={() => go(-1)} disabled={idx <= 0} aria-label="Previous day">
          <ChevronLeft size={26} />
        </button>
        <div className="photo-viewer-date">
          <div>{fmtDate(date)}</div>
          <div className="photo-viewer-count">
            {idx + 1} of {poseDates.length}
          </div>
        </div>
        <button
          className="btn-icon"
          onClick={() => go(1)}
          disabled={idx < 0 || idx >= poseDates.length - 1}
          aria-label="Next day"
        >
          <ChevronRight size={26} />
        </button>
      </div>
    </div>
  );
}
