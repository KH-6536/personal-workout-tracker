// Helpers for high-quality progress photos: sharpest-frame burst capture,
// full-res / thumbnail encoding, and audio cues for hands-free shooting.

export const FULL_JPEG_QUALITY = 0.92;
const MAX_FULL_DIMENSION = 4032; // iPhone main-camera native long edge
const THUMB_DIMENSION = 480;
const MAX_ORIGINAL_BYTES = 12 * 1024 * 1024;

function canvasToBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Encoding failed'))), 'image/jpeg', quality)
  );
}

function loadImage(blob: Blob): Promise<{ img: HTMLImageElement; revoke: () => void }> {
  const url = URL.createObjectURL(blob);
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve({ img, revoke: () => URL.revokeObjectURL(url) });
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Could not read that image'));
    };
    img.src = url; // <img> applies EXIF rotation, so portraits stay upright
  });
}

function drawScaled(src: CanvasImageSource, w: number, h: number, maxDim: number) {
  const scale = Math.min(1, maxDim / Math.max(w, h));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, 0, 0, canvas.width, canvas.height);
  return canvas;
}

/**
 * Turn a picked/captured image into { full, thumb }.
 * JPEGs from the camera are uploaded untouched (no re-compression = no quality loss);
 * anything else is re-encoded at high quality.
 */
export async function preparePhoto(input: Blob): Promise<{ full: Blob; thumb: Blob }> {
  const { img, revoke } = await loadImage(input);
  try {
    const w = img.naturalWidth;
    const h = img.naturalHeight;
    const full =
      input.type === 'image/jpeg' && input.size <= MAX_ORIGINAL_BYTES
        ? input
        : await canvasToBlob(drawScaled(img, w, h, MAX_FULL_DIMENSION), FULL_JPEG_QUALITY);
    const thumb = await canvasToBlob(drawScaled(img, w, h, THUMB_DIMENSION), 0.8);
    return { full, thumb };
  } finally {
    revoke();
  }
}

/** Variance of the Laplacian on a small grayscale crop: higher = sharper. */
function sharpness(ctx: CanvasRenderingContext2D, w: number, h: number): number {
  const { data } = ctx.getImageData(0, 0, w, h);
  const gray = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    gray[i] = 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2];
  }
  let sum = 0;
  let sumSq = 0;
  let n = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const lap = gray[i - w] + gray[i + w] + gray[i - 1] + gray[i + 1] - 4 * gray[i];
      sum += lap;
      sumSq += lap * lap;
      n++;
    }
  }
  const mean = sum / n;
  return sumSq / n - mean * mean;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Grab `frames` video frames over ~0.6s and return the sharpest one as a
 * full-resolution JPEG. Only two canvases are kept in memory at once.
 */
export async function captureSharpest(video: HTMLVideoElement, frames = 6): Promise<Blob> {
  const w = video.videoWidth;
  const h = video.videoHeight;
  if (!w || !h) throw new Error('Camera is not ready');

  const full = document.createElement('canvas');
  full.width = w;
  full.height = h;
  const fullCtx = full.getContext('2d')!;

  // Score the centre of the frame (where the body is), downscaled for speed.
  const probeW = 240;
  const probeH = Math.round((probeW * h) / w);
  const probe = document.createElement('canvas');
  probe.width = probeW;
  probe.height = probeH;
  const probeCtx = probe.getContext('2d', { willReadFrequently: true })!;

  let best = -1;
  for (let i = 0; i < frames; i++) {
    probeCtx.drawImage(video, w * 0.2, h * 0.1, w * 0.6, h * 0.8, 0, 0, probeW, probeH);
    const score = sharpness(probeCtx, probeW, probeH);
    if (score > best) {
      best = score;
      fullCtx.drawImage(video, 0, 0, w, h);
    }
    if (i < frames - 1) await sleep(110);
  }
  return canvasToBlob(full, FULL_JPEG_QUALITY);
}

// ---------- Audio cues (must be unlocked from a tap on iOS) ----------

let audioCtx: AudioContext | null = null;

export function unlockAudio() {
  try {
    audioCtx ??= new AudioContext();
    if (audioCtx.state === 'suspended') void audioCtx.resume();
    // iOS only speaks after speechSynthesis has been used inside a gesture.
    if ('speechSynthesis' in window) {
      const u = new SpeechSynthesisUtterance(' ');
      u.volume = 0;
      window.speechSynthesis.speak(u);
    }
  } catch {
    // audio is a nice-to-have
  }
}

export function beep(freq = 880, ms = 120) {
  if (!audioCtx) return;
  const osc = audioCtx.createOscillator();
  const gain = audioCtx.createGain();
  osc.frequency.value = freq;
  gain.gain.value = 0.25;
  osc.connect(gain).connect(audioCtx.destination);
  osc.start();
  osc.stop(audioCtx.currentTime + ms / 1000);
}

export function say(text: string) {
  if (!('speechSynthesis' in window)) return;
  window.speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.rate = 1.05;
  window.speechSynthesis.speak(u);
}
