import { Platform } from 'react-native';
import { Directory, File, Paths } from 'expo-file-system';
import { Asset, requestPermissionsAsync } from 'expo-media-library';
import { supabase } from './supabase';
import { isVideoUrl } from '../utils/media';

/**
 * Médiathèque admin / sous-admin : photos et vidéos des annonces publiées
 * (résidences, véhicules, hôtels, baux longue durée), à enregistrer dans la
 * galerie du téléphone pour les réseaux sociaux.
 */

export type MediaListingKind = 'residence' | 'vehicle' | 'hotel' | 'monthly';

export type MediaItem = { url: string; isVideo: boolean };

export type MediaListing = {
  id: string;
  kind: MediaListingKind;
  title: string;
  subtitle: string | null;
  media: MediaItem[];
};

type PhotoRow = { url: string | null; display_order: number | null };

const byOrder = (a: PhotoRow, b: PhotoRow) => (a.display_order ?? 0) - (b.display_order ?? 0);

/** Fusionne les sources dans l'ordre, sans doublon ni URL vide. */
function collectMedia(...sources: (string | null | undefined)[][]): MediaItem[] {
  const seen = new Set<string>();
  const out: MediaItem[] = [];
  for (const list of sources) {
    for (const raw of list) {
      const url = typeof raw === 'string' ? raw.trim() : '';
      if (!url || !/^https?:\/\//i.test(url) || seen.has(url)) continue;
      seen.add(url);
      out.push({ url, isVideo: isVideoUrl(url) });
    }
  }
  return out;
}

const urls = (rows: PhotoRow[] | null | undefined) => [...(rows ?? [])].sort(byOrder).map((r) => r.url);
const asArray = (v: unknown): string[] => (Array.isArray(v) ? (v as string[]) : []);

async function fetchResidences(): Promise<MediaListing[]> {
  const { data, error } = await supabase
    .from('properties')
    .select('id, title, location_label, images, property_photos(url, display_order)')
    .eq('is_active', true)
    .eq('hidden_by_admin', false)
    .order('created_at', { ascending: false });
  if (error) throw error;
  return ((data ?? []) as any[]).map((p) => ({
    id: p.id,
    kind: 'residence' as const,
    title: p.title || 'Résidence',
    subtitle: p.location_label ?? null,
    media: collectMedia(urls(p.property_photos), asArray(p.images)),
  }));
}

async function fetchVehicles(): Promise<MediaListing[]> {
  const { data, error } = await supabase
    .from('vehicles')
    .select('id, title, brand, model, location_label, images, vehicle_photos(url, display_order)')
    .eq('is_active', true)
    .eq('is_approved', true)
    .order('created_at', { ascending: false });
  if (error) throw error;
  return ((data ?? []) as any[]).map((v) => ({
    id: v.id,
    kind: 'vehicle' as const,
    title: v.title || `${v.brand || ''} ${v.model || ''}`.trim() || 'Véhicule',
    subtitle: v.location_label ?? null,
    media: collectMedia(urls(v.vehicle_photos), asArray(v.images)),
  }));
}

async function fetchHotels(): Promise<MediaListing[]> {
  const { data, error } = await supabase
    .from('hotel_establishments')
    .select(
      'id, title, location_label, images, hotel_establishment_photos(url, display_order), hotel_room_types(images, sort_order, status)',
    )
    .eq('status', 'active')
    .eq('hidden_by_admin', false)
    .order('created_at', { ascending: false });
  if (error) throw error;
  return ((data ?? []) as any[]).map((h) => {
    const rooms = [...(h.hotel_room_types ?? [])]
      .filter((r: any) => r.status === 'active')
      .sort((a: any, b: any) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
    return {
      id: h.id,
      kind: 'hotel' as const,
      title: h.title || 'Hôtel',
      subtitle: h.location_label ?? null,
      media: collectMedia(
        urls(h.hotel_establishment_photos),
        asArray(h.images),
        ...rooms.map((r: any) => asArray(r.images)),
      ),
    };
  });
}

async function fetchMonthly(): Promise<MediaListing[]> {
  const { data, error } = await supabase
    .from('monthly_rental_listings')
    .select('id, title, location, location_label, images, categorized_photos')
    .eq('status', 'approved')
    .eq('hidden_by_admin', false)
    .order('created_at', { ascending: false });
  if (error) throw error;
  return ((data ?? []) as any[]).map((m) => {
    const categorized = Array.isArray(m.categorized_photos)
      ? (m.categorized_photos as { url?: string }[]).map((c) => c?.url ?? null)
      : [];
    return {
      id: m.id,
      kind: 'monthly' as const,
      title: m.title || 'Bail longue durée',
      subtitle: m.location_label ?? m.location ?? null,
      media: collectMedia(categorized, asArray(m.images)),
    };
  });
}

/** Annonces publiées d'un type, avec leurs médias (celles sans média sont écartées). */
export async function fetchMediaListings(kind: MediaListingKind): Promise<MediaListing[]> {
  const fetcher = { residence: fetchResidences, vehicle: fetchVehicles, hotel: fetchHotels, monthly: fetchMonthly }[kind];
  const listings = await fetcher();
  return listings.filter((l) => l.media.length > 0);
}

export type SaveResult = { saved: number; failed: number; denied: boolean };

/**
 * Télécharge les fichiers originaux (pleine qualité) puis les enregistre dans la
 * galerie du téléphone. Accès en écriture seule : aucune lecture de la galerie.
 */
export async function saveMediaToGallery(
  items: MediaItem[],
  onProgress?: (done: number, total: number) => void,
): Promise<SaveResult> {
  const permission = await requestPermissionsAsync(true, Platform.OS === 'android' ? [] : undefined);
  if (!permission.granted) return { saved: 0, failed: 0, denied: true };

  const dir = new Directory(Paths.cache, 'mediatheque');
  dir.create({ idempotent: true, intermediates: true });

  let saved = 0;
  let failed = 0;
  for (let i = 0; i < items.length; i++) {
    let file: File | null = null;
    try {
      file = await File.downloadFileAsync(items[i].url, dir, { idempotent: true });
      await Asset.create(file.uri);
      saved += 1;
    } catch (e) {
      console.warn('[Médiathèque] échec', items[i].url, e);
      failed += 1;
    } finally {
      try {
        if (file?.exists) file.delete();
      } catch {
        // le cache sera vidé par le système
      }
      onProgress?.(i + 1, items.length);
    }
  }
  return { saved, failed, denied: false };
}
