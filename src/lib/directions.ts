/** Itinéraire vers un logement, un hôtel ou un véhicule réservé. Même règle sur le site et dans send-email. */
export type DirectionsKind = 'property' | 'vehicle' | 'hotel';

export type Directions = {
  url: string;
  /** Faux quand on ne connaît que le quartier. */
  exact: boolean;
};

/** Position exacte si elle est connue, sinon le quartier. Rien si on ne connaît que la ville. */
export function buildDirections(lat: unknown, lng: unknown, address: unknown): Directions | null {
  const base = 'https://www.google.com/maps/dir/?api=1&destination=';
  if (lat != null && lng != null && Number.isFinite(Number(lat)) && Number.isFinite(Number(lng))) {
    return { url: `${base}${Number(lat)},${Number(lng)}`, exact: true };
  }
  const place = String(address ?? '').trim();
  if (!place || /^(abidjan|c[ôo]te d['’]ivoire)$/i.test(place)) return null;
  const full = /ivoire/i.test(place) ? place : `${place}, Côte d'Ivoire`;
  return { url: base + encodeURIComponent(full), exact: false };
}

/** Réservation confirmée dont la date de fin n'est pas passée. */
export function canShowDirections(status: string | null | undefined, endDate: string | null | undefined): boolean {
  if (status !== 'confirmed' && status !== 'in_progress') return false;
  if (!endDate) return true;
  const now = new Date();
  const today = [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0'),
  ].join('-');
  return endDate.slice(0, 10) >= today;
}
