import type { Property } from '../types';

/**
 * Ouverture instantanée des fiches logement : la carte touchée laisse ici l'annonce qu'elle
 * affiche déjà (photos, titre, prix, équipements…), la fiche s'ouvre avec, puis se complète
 * au retour du chargement complet. Les fiches complètes déjà ouvertes sont gardées aussi :
 * les rouvrir est immédiat.
 */
const MAX = 40;
const cache = new Map<string, { property: Property; full: boolean }>();

function put(id: string, property: Property, full: boolean) {
  cache.delete(id);
  cache.set(id, { property, full });
  if (cache.size > MAX) cache.delete(cache.keys().next().value as string);
}

/** Avant d'ouvrir une fiche depuis une liste. N'écrase pas une version complète. */
export function rememberPropertySeed(property: Property | null | undefined) {
  if (!property?.id || typeof property.title !== 'string') return;
  if (cache.get(property.id)?.full) return;
  put(property.id, property, false);
}

/** Après le chargement complet d'une fiche. */
export function rememberFullProperty(property: Property | null | undefined) {
  if (!property?.id) return;
  put(property.id, property, true);
}

/** Ce qu'on peut afficher tout de suite pour cette fiche (complète ou aperçu de liste). */
export function getPropertySeed(id: string | undefined): Property | null {
  if (!id) return null;
  const hit = cache.get(id);
  if (!hit) return null;
  const p = hit.property as any;
  // Champs que la fiche parcourt : jamais undefined, même pour un aperçu partiel.
  return {
    ...p,
    photos: Array.isArray(p.photos) ? p.photos : [],
    images: Array.isArray(p.images) ? p.images : [],
    amenities: Array.isArray(p.amenities) ? p.amenities : [],
  } as Property;
}
