import { useMemo } from 'react';
import { Property } from '../types';

// Trier sur le prix affiché (prix personnalisé du jour ou de la date d'arrivée), pas sur le prix de base.
const shownPrice = (p: { dynamic_price_today?: number | null; price_per_night?: number | null }) =>
  p.dynamic_price_today ?? p.price_per_night ?? 0;

export type SortOption = 'popular' | 'price_asc' | 'price_desc' | 'rating' | 'rating_desc' | 'newest' | 'recent' | '';

export const usePropertySorting = (properties: Property[], sortBy: SortOption | string) => {
  const sortedProperties = useMemo(() => {
    if (!properties || properties.length === 0) return [];

    const sorted = [...properties];
    
    if (__DEV__) {
      console.log('🔍 Tri des propriétés:', {
        sortBy,
        count: sorted.length,
        sample: sorted.slice(0, 2).map((p) => ({
          title: p.title,
          price: p.price_per_night,
          rating: p.rating,
          review_count: p.review_count,
          created_at: p.created_at,
        })),
      });
    }

    switch (sortBy) {
      case 'price_asc':
        if (__DEV__) {
          console.log('📊 Tri prix croissant avant:', sorted.map((p) => ({ title: p.title, price: p.price_per_night })));
        }
        const sortedAsc = sorted.sort((a, b) => shownPrice(a) - shownPrice(b));
        if (__DEV__) {
          console.log('📊 Tri prix croissant après:', sortedAsc.map((p) => ({ title: p.title, price: p.price_per_night })));
        }
        return sortedAsc;

      case 'price_desc':
        if (__DEV__) {
          console.log('📊 Tri prix décroissant avant:', sorted.map((p) => ({ title: p.title, price: p.price_per_night })));
        }
        const sortedDesc = sorted.sort((a, b) => shownPrice(b) - shownPrice(a));
        if (__DEV__) {
          console.log('📊 Tri prix décroissant après:', sortedDesc.map((p) => ({ title: p.title, price: p.price_per_night })));
        }
        return sortedDesc;
      
      case 'rating':
      case 'rating_desc':
        return sorted.sort((a, b) => {
          const ratingA = a.rating || 0;
          const ratingB = b.rating || 0;
          if (ratingA === ratingB) {
            // En cas d'égalité, trier par nombre d'avis
            return (b.review_count || 0) - (a.review_count || 0);
          }
          return ratingB - ratingA;
        });
      
      case 'newest':
      case 'recent':
        return sorted.sort((a, b) => {
          const dateA = new Date(a.created_at || 0).getTime();
          const dateB = new Date(b.created_at || 0).getTime();
          return dateB - dateA;
        });
      
      case 'popular':
      default:
        // Tri par popularité : combinaison de rating et nombre d'avis
        return sorted.sort((a, b) => {
          const scoreA = (a.rating || 0) * Math.log((a.review_count || 0) + 1);
          const scoreB = (b.rating || 0) * Math.log((b.review_count || 0) + 1);
          return scoreB - scoreA;
        });
    }
  }, [properties, sortBy]);

  return sortedProperties;
};
