import * as ImagePicker from 'expo-image-picker';
import { supabase } from '../services/supabase';
import { guessImageContentType, guessVideoContentType } from '../utils/media';

export const MESSAGE_ATTACHMENTS_BUCKET = 'message-attachments';
const MAX_IMAGE_BYTES = 15 * 1024 * 1024;
const MAX_VIDEO_BYTES = 50 * 1024 * 1024;
/** Lien signé gardé dans file_url : lisible aussi par les anciennes versions de l'app. */
const SIGNED_URL_SECONDS = 60 * 60 * 24 * 365;

export type UploadedAttachment = { kind: 'image' | 'video'; path: string; url: string; name: string; size: number };

export const attachmentFallbackText = (kind: 'image' | 'video') => (kind === 'image' ? '📷 Photo' : '🎥 Vidéo');

const uuid = () =>
  'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });

/** Ouvre la galerie (photo ou vidéo de 2 min max). Renvoie null si annulé. */
export async function pickMessageMedia(): Promise<ImagePicker.ImagePickerAsset | null> {
  const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (perm.status !== 'granted') throw new Error('Autorisez l’accès à vos photos dans les réglages.');
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images', 'videos'],
    allowsMultipleSelection: false,
    quality: 0.7,
    videoMaxDuration: 120,
  });
  if (result.canceled || !result.assets?.length) return null;
  return result.assets[0];
}

export async function uploadMessageAttachment(
  conversationId: string,
  userId: string,
  asset: ImagePicker.ImagePickerAsset,
): Promise<UploadedAttachment> {
  const kind: 'image' | 'video' = asset.type === 'video' ? 'video' : 'image';
  const response = await fetch(asset.uri);
  if (!response.ok) throw new Error(`Lecture du fichier impossible (${response.status})`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (kind === 'image' && bytes.byteLength > MAX_IMAGE_BYTES) throw new Error('Photo trop lourde (15 Mo maximum).');
  if (kind === 'video' && bytes.byteLength > MAX_VIDEO_BYTES) throw new Error('Vidéo trop lourde (50 Mo maximum).');

  const raw = (asset.fileName || asset.uri.split('?')[0]).split('.').pop()?.toLowerCase() || '';
  const ext = kind === 'video' ? (/^(mp4|mov|m4v|webm|3gp)$/.test(raw) ? raw : 'mp4') : (/^(jpe?g|png|webp|heic|heif)$/.test(raw) ? raw : 'jpg');
  const contentType = asset.mimeType || (kind === 'video' ? guessVideoContentType(ext) : guessImageContentType(ext));
  const path = `${conversationId}/${userId}/${uuid()}.${ext}`;

  const { error } = await supabase.storage
    .from(MESSAGE_ATTACHMENTS_BUCKET)
    .upload(path, bytes, { contentType, upsert: false });
  if (error) throw new Error(error.message);
  const { data: signed, error: signErr } = await supabase.storage
    .from(MESSAGE_ATTACHMENTS_BUCKET)
    .createSignedUrl(path, SIGNED_URL_SECONDS);
  if (signErr || !signed?.signedUrl) throw new Error(signErr?.message || 'Lien indisponible');
  return { kind, path, url: signed.signedUrl, name: (asset.fileName || `${kind}.${ext}`).slice(0, 120), size: bytes.byteLength };
}
