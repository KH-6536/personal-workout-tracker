import { useState, useEffect, useCallback, useRef } from 'react';
import { preparePhoto } from '../lib/photoCapture';
import { supabase } from '../lib/supabase';
import type { PhotoPose, ProgressPhoto } from '../types/database';

const BUCKET = 'progress-photos';
const SIGNED_URL_TTL = 60 * 60 * 6; // 6h

export interface PhotoWithUrl extends ProgressPhoto {
  url: string | null; // full resolution
  thumbUrl: string | null; // small preview (falls back to full)
}

/** Local YYYY-MM-DD (photos are a daily ritual, so use the phone's date, not UTC). */
export function localYmd(d: Date = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** Most recent photo of each pose (photos are sorted newest first), for the alignment ghost. */
export function latestByPose(photos: PhotoWithUrl[]): Partial<Record<PhotoPose, string>> {
  const out: Partial<Record<PhotoPose, string>> = {};
  for (const p of photos) {
    const url = p.url ?? p.thumbUrl;
    if (!out[p.pose] && url) out[p.pose] = url;
  }
  return out;
}

async function signPaths(paths: string[]): Promise<Record<string, string>> {
  if (paths.length === 0) return {};
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrls(paths, SIGNED_URL_TTL);
  if (error) console.error('Error signing photo URLs:', error);
  return Object.fromEntries(
    (data ?? []).filter((s) => s.signedUrl && s.path).map((s) => [s.path as string, s.signedUrl])
  );
}

export function useProgressPhotos(userId: string | undefined) {
  const [photos, setPhotos] = useState<PhotoWithUrl[]>([]);
  const [loading, setLoading] = useState(true);

  const fetchPhotos = useCallback(async () => {
    if (!userId) return;
    const { data, error } = await supabase
      .from('progress_photos')
      .select('*')
      .eq('user_id', userId)
      .order('photo_date', { ascending: false })
      .limit(1500); // ~16 months of 3/day
    if (error) {
      console.error('Error fetching progress photos:', error);
      setLoading(false);
      return;
    }
    const rows = (data ?? []) as ProgressPhoto[];
    const thumbPaths = rows.map((r) => r.thumb_path).filter((p): p is string => !!p);
    const [fullUrls, thumbUrls] = await Promise.all([
      signPaths(rows.map((r) => r.storage_path)),
      signPaths(thumbPaths),
    ]);
    setPhotos(
      rows.map((r) => {
        const url = fullUrls[r.storage_path] ?? null;
        return { ...r, url, thumbUrl: (r.thumb_path && thumbUrls[r.thumb_path]) || url };
      })
    );
    setLoading(false);
  }, [userId]);

  useEffect(() => {
    fetchPhotos();
  }, [fetchPhotos]);

  const photosRef = useRef(photos);
  useEffect(() => {
    photosRef.current = photos;
  }, [photos]);

  const uploadOne = useCallback(
    async (date: string, pose: PhotoPose, image: Blob) => {
      if (!userId) return;
      const existing = photosRef.current.find((p) => p.photo_date === date && p.pose === pose);
      const { full, thumb } = await preparePhoto(image);
      const base = `${userId}/${date}/${pose}-${Date.now()}`;
      const path = `${base}.jpg`;
      const thumbPath = `${base}-thumb.jpg`;

      const bucket = supabase.storage.from(BUCKET);
      const { error: upErr } = await bucket.upload(path, full, { contentType: 'image/jpeg', upsert: false });
      if (upErr) throw upErr;
      const { error: thumbErr } = await bucket.upload(thumbPath, thumb, { contentType: 'image/jpeg', upsert: false });
      if (thumbErr) console.error('Thumbnail upload failed (full photo is saved):', thumbErr);

      const { error: rowErr } = await supabase.from('progress_photos').upsert(
        {
          user_id: userId,
          photo_date: date,
          pose,
          storage_path: path,
          thumb_path: thumbErr ? null : thumbPath,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'user_id,photo_date,pose' }
      );
      if (rowErr) {
        await bucket.remove([path, thumbPath]);
        throw rowErr;
      }

      if (existing) {
        await bucket.remove([existing.storage_path, existing.thumb_path].filter((p): p is string => !!p));
      }
    },
    [userId]
  );

  /** Take or retake the photo for a date + pose. Replaces any existing one. */
  const savePhoto = useCallback(
    async (date: string, pose: PhotoPose, image: Blob) => {
      await uploadOne(date, pose, image);
      await fetchPhotos();
    },
    [uploadOne, fetchPhotos]
  );

  /** Save a whole front/side/back session in one go. */
  const saveSession = useCallback(
    async (date: string, shots: Partial<Record<PhotoPose, Blob>>) => {
      try {
        for (const [pose, blob] of Object.entries(shots) as [PhotoPose, Blob][]) {
          await uploadOne(date, pose, blob);
        }
      } finally {
        await fetchPhotos();
      }
    },
    [uploadOne, fetchPhotos]
  );

  const deletePhoto = useCallback(async (photo: ProgressPhoto) => {
    const { error } = await supabase.from('progress_photos').delete().eq('id', photo.id);
    if (error) throw error;
    await supabase.storage
      .from(BUCKET)
      .remove([photo.storage_path, photo.thumb_path].filter((p): p is string => !!p));
    setPhotos((prev) => prev.filter((p) => p.id !== photo.id));
  }, []);

  return { photos, loading, savePhoto, saveSession, deletePhoto, refetch: fetchPhotos };
}
