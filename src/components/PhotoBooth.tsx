import { useCallback, useEffect, useRef, useState } from 'react';
import { X, RefreshCw, SwitchCamera, Ghost, Check, Loader2, ArrowLeftRight, Camera } from 'lucide-react';
import type { PhotoPose } from '../types/database';
import { captureSharpest, unlockAudio, beep, say } from '../lib/photoCapture';

type Phase = 'shooting' | 'review' | 'saving';
type Facing = 'user' | 'environment';

const POSE_ORDER: PhotoPose[] = ['front', 'side', 'back'];
const LABEL: Record<PhotoPose, string> = { front: 'Front', side: 'Side', back: 'Back' };
const SETTINGS_KEY = 'photoBoothSettings:v2';

// Keys a Bluetooth shutter remote can send when it acts as a keyboard.
// (iOS keeps the hardware volume buttons to itself, so volume-only remotes
// won't register here; the indicator in the corner shows if yours does.)
const SHUTTER_KEYS = new Set([
  'Enter', ' ', 'AudioVolumeUp', 'AudioVolumeDown', 'VolumeUp', 'VolumeDown',
  'ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'MediaPlayPause', 'Camera',
]);

interface Settings {
  facing: Facing;
  ghost: boolean;
}

function loadSettings(): Settings {
  const defaults: Settings = { facing: 'user', ghost: true };
  try {
    return { ...defaults, ...JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}') };
  } catch {
    return defaults;
  }
}

export default function PhotoBooth({
  ghostUrls,
  initialShots,
  onSave,
  onClose,
}: {
  /** Latest saved photo per pose, shown faintly to line up against. */
  ghostUrls: Partial<Record<PhotoPose, string>>;
  /** Pre-filled shots (e.g. imported from the photo library): opens straight to review. */
  initialShots?: Partial<Record<PhotoPose, Blob>>;
  onSave: (shots: Partial<Record<PhotoPose, Blob>>) => Promise<void>;
  onClose: () => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [settings, setSettings] = useState<Settings>(loadSettings);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [resolution, setResolution] = useState('');
  const [phase, setPhase] = useState<Phase>(initialShots ? 'review' : 'shooting');
  const [queue, setQueue] = useState<PhotoPose[]>(initialShots ? [] : POSE_ORDER);
  const [shots, setShots] = useState<Partial<Record<PhotoPose, Blob>>>(initialShots ?? {});
  const [capturing, setCapturing] = useState(false);
  const [flash, setFlash] = useState(false);
  const [remoteSeen, setRemoteSeen] = useState(false);
  const capturingRef = useRef(false);
  const cameraWanted = phase === 'shooting';

  const updateSettings = (patch: Partial<Settings>) => {
    setSettings((s) => {
      const next = { ...s, ...patch };
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
      return next;
    });
  };

  // ---- Camera stream (only while shooting) ----
  useEffect(() => {
    if (!cameraWanted) return;
    let cancelled = false;
    let stream: MediaStream | null = null;
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          // Ask for the biggest frames the camera offers; the browser picks the closest.
          video: { facingMode: settings.facing, width: { ideal: 4096 }, height: { ideal: 4096 } },
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        const video = videoRef.current!;
        video.srcObject = stream;
        await video.play();
        setResolution(`${video.videoWidth}×${video.videoHeight}`);
        setCameraError(null);
        const track = stream.getVideoTracks()[0];
        const caps = (track.getCapabilities?.() ?? {}) as Record<string, unknown>;
        if (Array.isArray(caps.focusMode) && caps.focusMode.includes('continuous')) {
          track.applyConstraints({ advanced: [{ focusMode: 'continuous' } as MediaTrackConstraintSet] }).catch(() => {});
        }
      } catch (err) {
        console.error('Camera error:', err);
        if (!cancelled) setCameraError('Could not open the camera. Allow camera access for this app in Settings and try again.');
      }
    })();
    return () => {
      cancelled = true;
      stream?.getTracks().forEach((t) => t.stop());
      setResolution(''); // camera is off until the next stream is playing
    };
  }, [cameraWanted, settings.facing]);

  // ---- Keep the screen awake while the booth is open ----
  useEffect(() => {
    let lock: WakeLockSentinel | null = null;
    navigator.wakeLock?.request('screen').then((l) => (lock = l)).catch(() => {});
    return () => {
      lock?.release().catch(() => {});
    };
  }, []);

  const current = queue[0];

  /** One click = capture the current pose, then move to the next one. */
  const shoot = useCallback(async () => {
    if (capturingRef.current || !current) return;
    if (!videoRef.current?.videoWidth) {
      beep(220, 250); // low buzz: camera still warming up, click again
      return;
    }
    capturingRef.current = true;
    setCapturing(true);
    try {
      const blob = await captureSharpest(videoRef.current);
      beep(1320, 150);
      setFlash(true);
      setTimeout(() => setFlash(false), 150);
      setShots((s) => ({ ...s, [current]: blob }));
      const rest = queue.slice(1);
      setQueue(rest);
      if (rest.length === 0) {
        say('Done');
        setPhase('review');
      } else {
        say(LABEL[rest[0]]);
      }
    } catch (err) {
      console.error('Capture failed:', err);
      say('Try again');
    } finally {
      capturingRef.current = false;
      setCapturing(false);
    }
  }, [current, queue]);

  // ---- Shutter remote / keyboard ----
  useEffect(() => {
    if (phase !== 'shooting') return;
    const onKey = (e: KeyboardEvent) => {
      if (!SHUTTER_KEYS.has(e.key)) return;
      e.preventDefault();
      setRemoteSeen(true);
      void shoot();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [phase, shoot]);

  const retake = (pose: PhotoPose) => {
    unlockAudio();
    setQueue([pose]);
    setPhase('shooting');
  };

  const swap = (a: PhotoPose, b: PhotoPose) =>
    setShots((s) => ({ ...s, [a]: s[b], [b]: s[a] }));

  // Object URLs for the review thumbnails; created and freed in the same effect
  // so StrictMode's mount/unmount/mount cycle can't leave dead links behind.
  const [previews, setPreviews] = useState<Partial<Record<PhotoPose, string>>>({});
  useEffect(() => {
    const urls: Partial<Record<PhotoPose, string>> = {};
    for (const [pose, blob] of Object.entries(shots) as [PhotoPose, Blob | undefined][]) {
      if (blob) urls[pose] = URL.createObjectURL(blob);
    }
    setPreviews(urls);
    return () => Object.values(urls).forEach((u) => u && URL.revokeObjectURL(u));
  }, [shots]);

  const handleSave = async () => {
    setPhase('saving');
    try {
      const toSave = Object.fromEntries(Object.entries(shots).filter(([, b]) => b)) as Partial<Record<PhotoPose, Blob>>;
      await onSave(toSave);
      onClose();
    } catch (err) {
      console.error('Saving photos failed:', err);
      alert('Could not save the photos. Check your connection and try again.');
      setPhase('review');
    }
  };

  const mirrored = settings.facing === 'user';
  const ghostUrl = settings.ghost && current ? ghostUrls[current] : undefined;
  const shotCount = Object.values(shots).filter(Boolean).length;

  return (
    <div className="booth" onPointerDown={unlockAudio}>
      {phase === 'shooting' && (
        <>
          <div className="booth-stage">
            <video ref={videoRef} className={`booth-video ${mirrored ? 'mirrored' : ''}`} playsInline muted />
            {ghostUrl && <img className={`booth-ghost ${mirrored ? 'mirrored' : ''}`} src={ghostUrl} alt="" />}
            {flash && <div className="booth-flash" />}
            {cameraError && <div className="booth-error">{cameraError}</div>}
            {current && (
              <div className="booth-overlay">
                <div className="booth-pose">{LABEL[current]}</div>
                <div className="booth-progress">
                  {POSE_ORDER.map((p) => (
                    <span
                      key={p}
                      className={`booth-dot ${shots[p] && !queue.includes(p) ? 'done' : ''} ${p === current ? 'active' : ''}`}
                    />
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="booth-top">
            <button className="booth-round" onClick={onClose} aria-label="Close">
              <X size={20} />
            </button>
            <div className="booth-top-right">
              <span className={`booth-res ${remoteSeen ? 'ok' : ''}`}>
                {remoteSeen ? 'Remote ✓' : 'Remote: press to test'}
              </span>
              <span className="booth-res">{resolution}</span>
              <button
                className={`booth-round ${settings.ghost ? 'on' : ''}`}
                onClick={() => updateSettings({ ghost: !settings.ghost })}
                aria-label="Toggle alignment ghost"
                title="Show last photo to line up"
              >
                <Ghost size={18} />
              </button>
              <button
                className="booth-round"
                onClick={() => updateSettings({ facing: settings.facing === 'user' ? 'environment' : 'user' })}
                aria-label="Switch camera"
              >
                <SwitchCamera size={18} />
              </button>
            </div>
          </div>

          <div className="booth-bottom">
            {shotCount > 0 && (
              <button className="btn btn-outline btn-small booth-review-link" onClick={() => setPhase('review')}>
                Review ({shotCount})
              </button>
            )}
            <button
              className="booth-shutter-round"
              onClick={() => void shoot()}
              disabled={!!cameraError || !resolution || capturing}
              aria-label={`Take ${current ? LABEL[current] : ''} photo`}
            >
              {capturing ? <Loader2 size={28} className="spin" /> : <Camera size={28} />}
            </button>
            <p className="booth-hint">Click your remote or tap: Front → Side → Back</p>
          </div>
        </>
      )}

      {(phase === 'review' || phase === 'saving') && (
        <div className="booth-review">
          <div className="booth-review-head">
            <h2>Review</h2>
            <button className="booth-round" onClick={onClose} aria-label="Close" disabled={phase === 'saving'}>
              <X size={20} />
            </button>
          </div>
          <div className="booth-review-grid">
            {POSE_ORDER.map((pose, i) => (
              <div key={pose} className="booth-review-item">
                {previews[pose] ? (
                  <img src={previews[pose]} alt={LABEL[pose]} />
                ) : (
                  <div className="booth-review-missing">Not taken</div>
                )}
                <div className="booth-review-label">
                  {LABEL[pose]}
                  {i < POSE_ORDER.length - 1 && (
                    <button
                      className="booth-swap"
                      onClick={() => swap(pose, POSE_ORDER[i + 1])}
                      disabled={phase === 'saving'}
                      title={`Swap ${LABEL[pose]} and ${LABEL[POSE_ORDER[i + 1]]}`}
                      aria-label={`Swap ${LABEL[pose]} and ${LABEL[POSE_ORDER[i + 1]]}`}
                    >
                      <ArrowLeftRight size={14} />
                    </button>
                  )}
                </div>
                <button className="btn btn-outline btn-small" disabled={phase === 'saving'} onClick={() => retake(pose)}>
                  <RefreshCw size={14} /> Retake
                </button>
              </div>
            ))}
          </div>
          <div className="booth-review-actions">
            <button
              className="btn btn-outline"
              disabled={phase === 'saving'}
              onClick={() => {
                setShots({});
                setQueue(POSE_ORDER);
                setPhase('shooting');
              }}
            >
              Start over
            </button>
            <button className="btn btn-primary" disabled={phase === 'saving' || shotCount === 0} onClick={handleSave}>
              {phase === 'saving' ? <><Loader2 size={16} className="spin" /> Saving…</> : <><Check size={16} /> Save</>}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
