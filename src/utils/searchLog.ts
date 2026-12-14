import { useEffect, useRef } from 'react';
import { supabase } from '../services/supabase';

/**
 * Recherches et filtres pour le Reporting admin (anonyme : aucune donnée personnelle).
 * Même format que le site (website/src/lib/searchLog.ts) : les deux sont agrégés ensemble.
 */
export type SearchService = 'residences' | 'vehicles' | 'hotels' | 'monthly';

export type SearchLogInput = {
  destination?: string | null;
  checkIn?: string | null;
  checkOut?: string | null;
  guests?: number | null;
  /** Filtres choisis ; destination, dates et coordonnées sont retirées automatiquement. */
  filters?: Record<string, unknown>;
};

const IGNORED = new Set([
  'city', 'neighborhood', 'location', 'locationId', 'locationName', 'search',
  'checkIn', 'checkOut', 'startDate', 'endDate', 'startDateTime', 'endDateTime',
  'guests', 'adults', 'children', 'babies', 'centerLat', 'centerLng', 'radiusKm',
]);

const recent = new Map<string, number>();

const day = (v?: string | null) => (v && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null);

function cleanFilters(raw?: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw ?? {})) {
    if (IGNORED.has(k) || v === undefined || v === null || v === '') continue;
    if (Array.isArray(v)) {
      const items = v.filter((x) => typeof x === 'string' || typeof x === 'number').slice(0, 20);
      if (items.length) out[k] = items;
    } else if (['string', 'number', 'boolean'].includes(typeof v)) {
      out[k] = v;
    }
  }
  return out;
}

export function logSearch(service: SearchService, input: SearchLogInput, resultsCount: number | null) {
  const filters = cleanFilters(input.filters);
  const destination = (input.destination ?? '').trim() || null;
  const checkIn = day(input.checkIn);
  if (!destination && !checkIn && Object.keys(filters).length === 0) return;

  const key = JSON.stringify([service, destination, checkIn, day(input.checkOut), input.guests ?? null, filters]);
  const now = Date.now();
  if ((recent.get(key) ?? 0) > now - 60_000) return;
  recent.set(key, now);

  void (supabase as any)
    .rpc('log_search', {
      p_platform: 'app',
      p_service: service,
      p_destination: destination,
      p_check_in: checkIn,
      p_check_out: day(input.checkOut),
      p_guests: input.guests ?? null,
      p_filters: filters,
      p_results_count: resultsCount,
    })
    .then(() => undefined, () => undefined);
}

/**
 * Enregistre la recherche quand de nouveaux résultats arrivent et restent affichés 2 s
 * (évite de compter chaque lettre tapée quand la liste se met à jour pendant la saisie).
 */
export function useSearchLogOnResults(
  service: SearchService,
  results: readonly unknown[] | null | undefined,
  loading: boolean,
  enabled: boolean,
  getInput: () => SearchLogInput,
) {
  const inputRef = useRef(getInput);
  inputRef.current = getInput;
  useEffect(() => {
    if (!enabled || loading || !results) return;
    const timer = setTimeout(() => logSearch(service, inputRef.current(), results.length), 2000);
    return () => clearTimeout(timer);
  }, [service, results, loading, enabled]);
}
