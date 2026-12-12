import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { X, RefreshCw, SwitchCamera, Ghost, Check, Loader2 } from 'lucide-react';
import { PHOTO_POSES, type PhotoPose } from '../types/database';
import { captureSharpest, unlockAudio, beep, say } from '../lib/photoCapture';

type Phase = 'setup' | 'running' | 'review' | 'saving';
type Facing = 'user' | 'environment';

const SETTINGS_KEY = 'photoBoothSettings:v1';
const CUES: Record<PhotoPose, string> = {
  front: 'Face the camera',
  side: 'Turn to your side',
  back: 'Turn around',
};
// Keys that Bluetooth shutter remotes / keyboards may send. iOS does not pass
// the hardware volume buttons to web apps, but remotes in keyboard mode work.
const SHUTTER_KEYS = new Set([
  'Enter', ' ', 'AudioVolumeUp', 'AudioVolumeDown', 'VolumeUp', 'VolumeDown',
  'ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'MediaPlayPause',
]);

interface Settings {
  facing: Facing;
  firstDelay: number;
  betweenDelay: number;
  ghost: boolean;
}

function loadSettings(): Settings {
  const defaults: Settings = { facing: 'user', firstDelay: 10, betweenDelay: 5, ghost: true };
  try {
    return { ...defaults, ...JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}') };
  } catch {
    return defaults;
  }
}

export default function PhotoBooth({
  ghostUrls,
  onSave,
  onClose,
}: {
  /** Latest saved photo per pose, shown faintly to line up against. */
  ghostUrls: Partial<Record<PhotoPose, string>>;
  onSave: (shots: Partial<Record<PhotoPose, Blob>>) => Promise<void>;
  onClose: () => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [settings, setSettings] = useState<Settings>(loadSettings);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [resolution, setResolution] = useState<string>('');
  const [phase, setPhase] = useState<Phase>('setup');
  const [queue, setQueue] = useState<PhotoPose[]>([]); // poses still to shoot this run
  const [count, setCount] = useState(0);
  const [flash, setFlash] = useState(false);
  const [shots, setShots] = useState<Partial<Record<PhotoPose, Blob>>>({});
  const shootingRef = useRef(false);

  const updateSettings = (patch: Partial<Settings>) => {
    setSettings((s) => {
      const next = { ...s, ...patch };
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
      return next;
    });
  };

  // ---- Camera stream ----
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: {
            facingMode: settings.facing,
            // Ask for the biggest frames the camera offers; the browser picks the closest.
            width: { ideal: 4096 },
            height: { ideal: 4096 },
          },
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        const video = videoRef.current!;
        video.srcObject = stream;
        await video.play();
        setResolution(`${video.videoWidth}×${video.videoHeight}`);
        setCameraError(null);
        // Keep focus/exposure continuous where the browser allows it.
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
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    };
  }, [settings.facing]);

  // ---- Keep the screen awake while the booth is open ----
  useEffect(() => {
    let lock: WakeLockSentinel | null = null;
    navigator.wakeLock?.request('screen').then((l) => (lock = l)).catch(() => {});
    return () => {
      lock?.release().catch(() => {});
    };
  }, []);

  const current = queue[0];

  const shoot = useCallback(async () => {
    if (shootingRef.current || !current || !videoRef.current) return;
    shootingRef.current = true;
    try {
      beep(1320, 180);
      const blob = await captureSharpest(videoRef.current);
      setFlash(true);
      setTimeout(() => setFlash(false), 150);
      setShots((s) => ({ ...s, [current]: blob }));
      const rest = queue.slice(1);
      setQueue(rest);
      if (rest.length === 0) {
        say('Done');
        setPhase('review');
      } else {
        say(CUES[rest[0]]);
        setCount(settings.betweenDelay);
      }
    } catch (err) {
      console.error('Capture failed:', err);
      say('Capture failed');
      setPhase('setup');
    } finally {
      shootingRef.current = false;
    }
  }, [current, queue, settings.betweenDelay]);

  // ---- Countdown ----
  useEffect(() => {
    if (phase !== 'running' || !current) return;
    if (count <= 0) {
      void shoot();
      return;
    }
    const t = setTimeout(() => {
      if (count <= 3) beep(count === 1 ? 990 : 660, 100);
      if (count === 2) say('Hold still');
      setCount((c) => c - 1);
    }, 1000);
    return () => clearTimeout(t);
  }, [phase, count, current, shoot]);

  // ---- Remote / keyboard shutter: fire the current shot right away ----
  useEffect(() => {
    if (phase !== 'running') return;
    const onKey = (e: KeyboardEvent) => {
      if (SHUTTER_KEYS.has(e.key)) {
        e.preventDefault();
        void shoot();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [phase, shoot]);

  const start = (poses: PhotoPose[], delay: number) => {
    unlockAudio(); // must run inside the tap on iOS
    say(CUES[poses[0]]);
    setQueue(poses);
    setCount(delay);
    setPhase('running');
  };

  const previews = useMemo(() => {
    const urls: Partial<Record<PhotoPose, string>> = {};
    for (const [pose, blob] of Object.entries(shots) as [PhotoPose, Blob][]) urls[pose] = URL.createObjectURL(blob);
    return urls;
  }, [shots]);
  useEffect(() => () => Object.values(previews).forEach((u) => u && URL.revokeObjectURL(u)), [previews]);

  const handleSave = async () => {
    setPhase('saving');
    try {
      await onSave(shots);
      onClose();
    } catch (err) {
      console.error('Saving photos failed:', err);
      alert('Could not save the photos. Check your connection and try again.');
      setPhase('review');
    }
  };

  const mirrored = settings.facing === 'user';
  const ghostPose = phase === 'running' ? current : 'front';
  const ghostUrl = settings.ghost && ghostPose ? ghostUrls[ghostPose] : undefined;
  const showCamera = phase === 'setup' || phase === 'running';

  return (
    <div className="booth">
      <div className="booth-stage" style={{ display: showCamera ? undefined : 'none' }}>
        <video ref={videoRef} className={`booth-video ${mirrored ? 'mirrored' : ''}`} playsInline muted />
        {ghostUrl && <img className={`booth-ghost ${mirrored ? 'mirrored' : ''}`} src={ghostUrl} alt="" />}
        {flash && <div className="booth-flash" />}
        {cameraError && <div className="booth-error">{cameraError}</div>}

        {phase === 'running' && current && (
          <div className="booth-overlay">
            <div className="booth-pose">{PHOTO_POSES.find((p) => p.pose === current)?.label}</div>
            <div className="booth-count">{count > 0 ? count : ''}</div>
            <div className="booth-progress">
              {PHOTO_POSES.map((p) => (
                <span key={p.pose} className={`booth-dot ${shots[p.pose] && !queue.includes(p.pose) ? 'done' : ''} ${p.pose === current ? 'active' : ''}`} />
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Top bar */}
      <div className="booth-top">
        <button className="booth-round" onClick={onClose} aria-label="Close">
          <X size={20} />
        </button>
        {phase === 'setup' && (
          <div className="booth-top-right">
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
        )}
      </div>

      {/* Bottom controls */}
      {phase === 'setup' && (
        <div className="booth-bottom">
          <div className="booth-timers">
            <label>
              Start in
              <select value={settings.firstDelay} onChange={(e) => updateSettings({ firstDelay: Number(e.target.value) })}>
                {[3, 5, 10, 15, 20].map((n) => <option key={n} value={n}>{n}s</option>)}
              </select>
            </label>
            <label>
              Between
              <select value={settings.betweenDelay} onChange={(e) => updateSettings({ betweenDelay: Number(e.target.value) })}>
                {[3, 4, 5, 7, 10].map((n) => <option key={n} value={n}>{n}s</option>)}
              </select>
            </label>
          </div>
          <button
            className="booth-shutter"
            disabled={!!cameraError || !resolution}
            onClick={() => {
              setShots({});
              start(['front', 'side', 'back'], settings.firstDelay);
            }}
          >
            Take pictures
          </button>
          <p className="booth-hint">Front, side and back are taken automatically with voice cues.</p>
        </div>
      )}

      {phase === 'running' && (
        <div className="booth-bottom">
          <button className="btn btn-outline btn-small" onClick={() => { setPhase(Object.keys(shots).length ? 'review' : 'setup'); setQueue([]); window.speechSynthesis?.cancel(); }}>
            Stop
          </button>
        </div>
      )}

      {(phase === 'review' || phase === 'saving') && (
        <div className="booth-review">
          <h2>Review</h2>
          <div className="booth-review-grid">
            {PHOTO_POSES.map(({ pose, label }) => (
              <div key={pose} className="booth-review-item">
                {previews[pose] ? <img src={previews[pose]} alt={label} /> : <div className="booth-review-missing">Not taken</div>}
                <div className="booth-review-label">{label}</div>
                <button
                  className="btn btn-outline btn-small"
                  disabled={phase === 'saving'}
                  onClick={() => start([pose], settings.betweenDelay)}
                >
                  <RefreshCw size={14} /> Retake
                </button>
              </div>
            ))}
          </div>
          <div className="booth-review-actions">
            <button className="btn btn-outline" disabled={phase === 'saving'} onClick={() => { setShots({}); setPhase('setup'); }}>
              Start over
            </button>
            <button className="btn btn-primary" disabled={phase === 'saving' || Object.keys(shots).length === 0} onClick={handleSave}>
              {phase === 'saving' ? <><Loader2 size={16} className="spin" /> Saving…</> : <><Check size={16} /> Save</>}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
