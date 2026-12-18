import { useEffect, useState } from 'react';
import { supabase } from '../services/supabase';
import { buildDirections, type Directions, type DirectionsKind } from '../lib/directions';

const cache = new Map<string, Promise<Directions | null>>();

async function load(kind: DirectionsKind, id: string): Promise<Directions | null> {
  if (kind === 'vehicle') {
    const { data, error } = await supabase
      .from('vehicles')
      .select('location:locations ( name )')
      .eq('id', id)
      .maybeSingle();
    if (error) throw error;
    return buildDirections(null, null, ((data as any)?.location as { name?: string } | null)?.name);
  }
  const { data, error } = await supabase
    .from(kind === 'hotel' ? 'hotel_establishments' : 'properties')
    .select('address, latitude, longitude')
    .eq('id', id)
    .maybeSingle();
  if (error) throw error;
  return buildDirections(data?.latitude, data?.longitude, data?.address);
}

/** Itinéraire vers l'annonce réservée, ou null s'il n'y en a pas. */
export function useDirections(kind: DirectionsKind, id: string | null | undefined, enabled: boolean): Directions | null {
  const [state, setState] = useState<{ key: string; value: Directions | null } | null>(null);
  const key = enabled && id ? `${kind}:${id}` : null;

  useEffect(() => {
    if (!key || !id) return;
    let cancelled = false;
    let request = cache.get(key);
    if (!request) {
      request = load(kind, id);
      cache.set(key, request);
      request.catch(() => cache.delete(key));
    }
    request
      .then((value) => {
        if (!cancelled) setState({ key, value });
      })
      .catch((e) => console.warn('Itinéraire indisponible:', e));
    return () => {
      cancelled = true;
    };
  }, [key, kind, id]);

  return state && state.key === key ? state.value : null;
}
