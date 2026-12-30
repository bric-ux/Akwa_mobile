import { supabase } from './supabase';
import { addDaysStr } from '../utils/blockedNights';

/**
 * Disponibilités lisibles par tous (visiteurs non connectés compris).
 *
 * Les tables `bookings` / `vehicle_bookings` sont protégées par RLS : un visiteur (ou un
 * utilisateur qui n'est ni le voyageur ni l'hôte) les lit VIDES, sans erreur. Toute
 * vérification de disponibilité publique doit donc passer par les fonctions SQL
 * SECURITY DEFINER ci-dessous (migration 20261211120000_public_availability_rpcs).
 */

export type BusyRange = {
  start_date: string;
  end_date: string;
  /** booking : jour de fin libre (fin exclusive) ; blocked : fin inclusive. */
  kind: 'booking' | 'blocked';
  reason: string;
};

/** PostgREST ne trouve pas la fonction : migration pas encore appliquée. */
const isMissingFunction = (error: { code?: string; message?: string } | null) =>
  !!error && (error.code === 'PGRST202' || error.code === '42883');

const RPC_CHUNK = 500;
const FALLBACK_CHUNK = 10;

/**
 * Parmi `propertyIds`, renvoie ceux qui sont indisponibles sur [checkIn, checkOut).
 * Lève une erreur si la vérification est impossible (l'appelant décide quoi faire).
 */
export async function fetchUnavailablePropertyIds(
  propertyIds: string[],
  checkIn: string,
  checkOut: string,
): Promise<Set<string>> {
  const unavailable = new Set<string>();
  if (propertyIds.length === 0) return unavailable;
  // Départ égal à l'arrivée : compter une nuit (sinon la fonction SQL ne renvoie rien).
  if (checkOut <= checkIn) checkOut = addDaysStr(checkIn, 1);

  for (let i = 0; i < propertyIds.length; i += RPC_CHUNK) {
    const chunk = propertyIds.slice(i, i + RPC_CHUNK);
    const { data, error } = await supabase.rpc('get_unavailable_property_ids', {
      p_property_ids: chunk,
      p_check_in: checkIn,
      p_check_out: checkOut,
    });
    if (error) {
      if (isMissingFunction(error)) {
        return fetchUnavailablePropertyIdsFallback(propertyIds, checkIn, checkOut);
      }
      throw error;
    }
    for (const row of (data || []) as unknown[]) {
      const id =
        typeof row === 'string'
          ? row
          : (row as Record<string, string>)?.get_unavailable_property_ids;
      if (id) unavailable.add(id);
    }
  }
  return unavailable;
}

type StayCheck = (propertyIds: string[]) => Promise<Set<string>>;
const STAY_CHECK_TTL_MS = 20 * 1000;
let lastStayCheck: { key: string; at: number; check: StayCheck } | null = null;

/**
 * Lance la vérification des dates tout de suite, sur tous les logements en ligne, PENDANT que la
 * recherche tourne : l'affichage n'attend pas une étape de plus. La fonction renvoyée donne,
 * parmi les logements trouvés, ceux qui sont pris. Erreur si la vérification est impossible.
 */
export function startStayCheck(checkIn: string, checkOut: string, fresh = false): StayCheck {
  const key = `${checkIn}|${checkOut}`;
  if (!fresh && lastStayCheck?.key === key && Date.now() - lastStayCheck.at < STAY_CHECK_TTL_MS) {
    return lastStayCheck.check;
  }
  const all = (async () => {
    const { data, error } = await supabase
      .from('properties')
      .select('id')
      .eq('is_active', true)
      .eq('is_hidden', false);
    if (error) throw error;
    const ids = (data || []).map((row) => row.id as string);
    return { known: new Set(ids), taken: await fetchUnavailablePropertyIds(ids, checkIn, checkOut) };
  })();
  all.catch(() => {
    if (lastStayCheck?.key === key) lastStayCheck = null;
  });
  const check: StayCheck = async (propertyIds) => {
    const { known, taken } = await all;
    const missing = propertyIds.filter((id) => !known.has(id));
    if (missing.length === 0) return taken;
    return new Set([...taken, ...(await fetchUnavailablePropertyIds(missing, checkIn, checkOut))]);
  };
  lastStayCheck = { key, at: Date.now(), check };
  return check;
}

/** Repli tant que la migration n'est pas en ligne : une requête par logement. */
async function fetchUnavailablePropertyIdsFallback(
  propertyIds: string[],
  checkIn: string,
  checkOut: string,
): Promise<Set<string>> {
  const unavailable = new Set<string>();
  for (let i = 0; i < propertyIds.length; i += FALLBACK_CHUNK) {
    const chunk = propertyIds.slice(i, i + FALLBACK_CHUNK);
    const results = await Promise.all(
      chunk.map(async (id) => {
        const { data, error } = await supabase.rpc('get_unavailable_dates', {
          property_id_param: id,
        });
        if (error) throw error;
        const ranges = (data || []) as { start_date: string; end_date: string }[];
        const busy = ranges.some(
          ({ start_date, end_date }) =>
            checkIn < String(end_date).slice(0, 10) && checkOut > String(start_date).slice(0, 10),
        );
        return busy ? id : null;
      }),
    );
    results.forEach((id) => id && unavailable.add(id));
  }
  return unavailable;
}

async function fetchBusyRanges(
  fn: 'get_property_busy_ranges' | 'get_vehicle_busy_ranges',
  args: Record<string, string>,
): Promise<BusyRange[] | null> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) {
    if (!isMissingFunction(error)) console.error(`❌ [availability] ${fn}:`, error);
    return null;
  }
  return ((data || []) as any[]).map((r) => ({
    start_date: String(r.start_date).slice(0, 10),
    end_date: String(r.end_date).slice(0, 10),
    kind: r.kind === 'blocked' ? 'blocked' : 'booking',
    reason: r.reason || '',
  }));
}

/** Plages occupées d'un logement (réservations, cagnottes, blocages). `null` si indisponible. */
export const fetchPropertyBusyRanges = (propertyId: string) =>
  fetchBusyRanges('get_property_busy_ranges', { p_property_id: propertyId });

/** Plages occupées d'un véhicule (réservations, cagnottes, blocages). `null` si indisponible. */
export const fetchVehicleBusyRanges = (vehicleId: string) =>
  fetchBusyRanges('get_vehicle_busy_ranges', { p_vehicle_id: vehicleId });

/**
 * Parmi `vehicleIds`, renvoie ceux qui sont indisponibles sur [startIso, endIso)
 * (réservations, blocages et cagnottes en cours), en un seul appel.
 * Repli véhicule par véhicule si la migration n'est pas en ligne ; dans ce repli,
 * un véhicule dont la vérification échoue est considéré indisponible (comportement historique).
 */
export async function fetchUnavailableVehicleIds(
  vehicleIds: string[],
  startIso: string,
  endIso: string,
): Promise<Set<string>> {
  const unavailable = new Set<string>();
  if (vehicleIds.length === 0) return unavailable;

  for (let i = 0; i < vehicleIds.length; i += RPC_CHUNK) {
    const chunk = vehicleIds.slice(i, i + RPC_CHUNK);
    const { data, error } = await supabase.rpc('get_unavailable_vehicle_ids', {
      p_vehicle_ids: chunk,
      p_start: startIso,
      p_end: endIso,
    });
    if (error) {
      if (!isMissingFunction(error)) console.error('❌ [availability] get_unavailable_vehicle_ids:', error);
      return fetchUnavailableVehicleIdsFallback(vehicleIds, startIso, endIso);
    }
    for (const row of (data || []) as unknown[]) {
      const id =
        typeof row === 'string'
          ? row
          : (row as Record<string, string>)?.get_unavailable_vehicle_ids;
      if (id) unavailable.add(id);
    }
  }
  return unavailable;
}

async function fetchUnavailableVehicleIdsFallback(
  vehicleIds: string[],
  startIso: string,
  endIso: string,
): Promise<Set<string>> {
  const unavailable = new Set<string>();
  for (let i = 0; i < vehicleIds.length; i += FALLBACK_CHUNK) {
    const chunk = vehicleIds.slice(i, i + FALLBACK_CHUNK);
    const results = await Promise.all(
      chunk.map(async (id) => {
        try {
          const { data, error } = await supabase.rpc('check_vehicle_hourly_availability', {
            p_vehicle_id: id,
            p_start_datetime: startIso,
            p_end_datetime: endIso,
            p_exclude_booking_id: null,
          });
          return error || data !== true ? id : null;
        } catch {
          return id;
        }
      }),
    );
    results.forEach((id) => id && unavailable.add(id));
  }
  return unavailable;
}
