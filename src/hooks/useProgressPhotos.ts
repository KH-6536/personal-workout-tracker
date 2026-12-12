import { useState, useEffect, useCallback } from 'react';
import { supabase } from '../lib/supabase';
import type { PhotoPose, ProgressPhoto } from '../types/database';

const BUCKET = 'progress-photos';
const SIGNED_URL_TTL = 60 * 60 * 6; // 6h
const MAX_DIMENSION = 1600;
const JPEG_QUALITY = 0.82;

export interface PhotoWithUrl extends ProgressPhoto {
  url: string | null;
}

/** Local YYYY-MM-DD (photos are a daily ritual, so use the phone's date, not UTC). */
export function localYmd(d: Date = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/**
 * Phone photos are 3-8 MB. Downscale to MAX_DIMENSION and re-encode as JPEG.
 * Drawing through an <img> applies the EXIF rotation, so portraits stay upright.
 */
async function compressImage(file: File): Promise<Blob> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not read that image'));
      el.src = objectUrl;
    });
    const scale = Math.min(1, MAX_DIMENSION / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.round(img.naturalWidth * scale);
    const h = Math.round(img.naturalHeight * scale);
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    canvas.getContext('2d')!.drawImage(img, 0, 0, w, h);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', JPEG_QUALITY));
    return blob ?? file;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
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
    let urls: Record<string, string> = {};
    if (rows.length > 0) {
      const { data: signed, error: signErr } = await supabase.storage
        .from(BUCKET)
        .createSignedUrls(rows.map((r) => r.storage_path), SIGNED_URL_TTL);
      if (signErr) console.error('Error signing photo URLs:', signErr);
      urls = Object.fromEntries(
        (signed ?? []).filter((s) => s.signedUrl && s.path).map((s) => [s.path as string, s.signedUrl])
      );
    }
    setPhotos(rows.map((r) => ({ ...r, url: urls[r.storage_path] ?? null })));
    setLoading(false);
  }, [userId]);

  useEffect(() => {
    fetchPhotos();
  }, [fetchPhotos]);

  /** Take or retake the photo for a date + pose. Replaces any existing one. */
  const savePhoto = useCallback(
    async (date: string, pose: PhotoPose, file: File) => {
      if (!userId) return;
      const existing = photos.find((p) => p.photo_date === date && p.pose === pose);
      const blob = await compressImage(file);
      const path = `${userId}/${date}/${pose}-${Date.now()}.jpg`;

      const { error: upErr } = await supabase.storage
        .from(BUCKET)
        .upload(path, blob, { contentType: 'image/jpeg', upsert: false });
      if (upErr) throw upErr;

      const { error: rowErr } = await supabase
        .from('progress_photos')
        .upsert(
          { user_id: userId, photo_date: date, pose, storage_path: path, updated_at: new Date().toISOString() },
          { onConflict: 'user_id,photo_date,pose' }
        );
      if (rowErr) {
        await supabase.storage.from(BUCKET).remove([path]);
        throw rowErr;
      }

      if (existing && existing.storage_path !== path) {
        await supabase.storage.from(BUCKET).remove([existing.storage_path]);
      }
      await fetchPhotos();
    },
    [userId, photos, fetchPhotos]
  );

  const deletePhoto = useCallback(
    async (photo: ProgressPhoto) => {
      const { error } = await supabase.from('progress_photos').delete().eq('id', photo.id);
      if (error) throw error;
      await supabase.storage.from(BUCKET).remove([photo.storage_path]);
      setPhotos((prev) => prev.filter((p) => p.id !== photo.id));
    },
    []
  );

  return { photos, loading, savePhoto, deletePhoto, refetch: fetchPhotos };
}
