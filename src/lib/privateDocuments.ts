import { useEffect, useState } from 'react';
import { Alert, Linking } from 'react-native';
import { supabase } from '../services/supabase';

/**
 * Documents sensibles (pièces d'identité, dossiers de location…) stockés dans un
 * bucket PRIVÉ. En base on enregistre le chemin de l'objet (ex.
 * `<userId>/identity/<fichier>`), jamais une URL publique ; l'affichage passe par
 * une URL signée temporaire.
 *
 * Compatibilité : les anciens documents ont une URL publique complète (https://…)
 * dans `property-images` ; elle est renvoyée telle quelle.
 */
export const PRIVATE_DOCUMENTS_BUCKET = 'private-documents';

export type PrivateDocumentKind = 'identity' | 'monthly-rental' | 'monthly-candidatures';

/** Construit `<userId>/<kind>/<sous-dossiers…>/<fichier>` (le 1er dossier = propriétaire, exigé par les policies). */
export function privateDocumentPath(
  userId: string,
  kind: PrivateDocumentKind,
  ...segments: string[]
): string {
  return [userId, kind, ...segments].join('/');
}

export async function uploadPrivateDocument(
  path: string,
  data: Uint8Array | ArrayBuffer | Blob,
  contentType?: string,
  upsert = false,
): Promise<string> {
  const { error } = await supabase.storage
    .from(PRIVATE_DOCUMENTS_BUCKET)
    .upload(path, data, { contentType, upsert });
  if (error) throw error;
  return path;
}

/** Renvoie une URL affichable (signée si document privé), ou null. */
export async function resolveDocumentUrl(
  stored: string | null | undefined,
  expiresSec = 3600,
): Promise<string | null> {
  const s = stored?.trim();
  if (!s) return null;
  if (/^(https?|file):\/\//i.test(s)) return s;
  const { data, error } = await supabase.storage
    .from(PRIVATE_DOCUMENTS_BUCKET)
    .createSignedUrl(s, expiresSec);
  if (error || !data?.signedUrl) {
    console.error('resolveDocumentUrl:', error?.message);
    return null;
  }
  return data.signedUrl;
}

/** Pour <Image source={{ uri }} /> : résout l'URL signée de façon asynchrone. */
export function useResolvedDocumentUrl(stored: string | null | undefined): string | null {
  const [url, setUrl] = useState<string | null>(() =>
    stored && /^(https?|file):\/\//i.test(stored.trim()) ? stored.trim() : null,
  );
  useEffect(() => {
    let alive = true;
    resolveDocumentUrl(stored).then((u) => {
      if (alive) setUrl(u);
    });
    return () => {
      alive = false;
    };
  }, [stored]);
  return url;
}

/** Nom/extension du document, que la valeur soit un chemin ou une URL (pour détecter les PDF). */
export function documentPathForType(stored: string | null | undefined): string {
  return (stored || '').split('?')[0].toLowerCase();
}

/** Ouvre un document (privé ou URL historique) dans le navigateur / visionneuse du système. */
export async function openDocument(stored: string | null | undefined): Promise<void> {
  try {
    const url = await resolveDocumentUrl(stored);
    if (!url) throw new Error('unavailable');
    await Linking.openURL(url);
  } catch {
    Alert.alert('Erreur', "Impossible d'ouvrir ce document.");
  }
}
