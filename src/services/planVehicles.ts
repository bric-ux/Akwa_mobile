import { supabase } from './supabase';

/**
 * « Le Plan » : voitures avec chauffeur proposées avec un logement (pas de permis à fournir).
 * Même ville que le logement, ou véhicules qui acceptent la location hors ville. Même logique que le site.
 */
export type PlanVehicleQuote = { bookingInsert: Record<string, unknown>; totalPrice: number };
export type PlanVehicle = {
  id: string;
  title: string;
  seats: number | null;
  photo: string | null;
  outOfTown: boolean;
  quote: PlanVehicleQuote;
};

type QuoteFn = (data: {
  vehicleId: string;
  startDateTime: string;
  endDateTime: string;
  useDriver: boolean;
  isOutOfTownRental: boolean;
  paymentMethod: 'wave';
  paymentCurrency: 'XOF';
  quoteOnly: true;
}) => Promise<{ success: boolean; quote?: PlanVehicleQuote }>;

type Loc = { id: string; parent_id: string | null; type: string | null };

async function cityLocationIds(locationId: string | null): Promise<string[]> {
  if (!locationId) return [];
  const { data } = await supabase.from('locations').select('id, parent_id, type');
  const locs = (data ?? []) as Loc[];
  const byId = new Map(locs.map((l) => [l.id, l]));
  let city: Loc | undefined = byId.get(locationId);
  for (let i = 0; i < 5 && city && city.type !== 'city' && city.parent_id; i++) city = byId.get(city.parent_id);
  if (!city) return [locationId];
  const ids = new Set([city.id]);
  for (let changed = true; changed; ) {
    changed = false;
    for (const l of locs) {
      if (l.parent_id && ids.has(l.parent_id) && !ids.has(l.id)) {
        ids.add(l.id);
        changed = true;
      }
    }
  }
  return [...ids];
}

/** Jour d'arrivée 10:00 → jour de départ 10:00 (heure d'Abidjan = UTC). */
export function planRentalWindow(checkIn: string, checkOut: string) {
  return { startDateTime: `${checkIn}T10:00:00.000Z`, endDateTime: `${checkOut}T10:00:00.000Z` };
}

export async function findPlanVehicles(opts: {
  propertyId: string;
  checkIn: string;
  checkOut: string;
  userId: string;
  quote: QuoteFn;
  limit?: number;
}): Promise<PlanVehicle[]> {
  const { data: prop } = await supabase.from('properties').select('location_id').eq('id', opts.propertyId).maybeSingle();
  const cityIds = await cityLocationIds((prop as { location_id?: string | null } | null)?.location_id ?? null);
  let q = supabase
    .from('vehicles')
    .select('id, title, brand, model, seats, images, location_id, allow_out_of_town, owner_id')
    .eq('with_driver', true)
    .eq('is_active', true)
    .eq('is_approved', true)
    .neq('owner_id', opts.userId)
    .limit(30);
  q = cityIds.length ? q.or(`location_id.in.(${cityIds.join(',')}),allow_out_of_town.eq.true`) : q.eq('allow_out_of_town', true);
  const { data: vehicles } = await q;
  const list = (vehicles ?? []) as {
    id: string; title: string | null; brand: string | null; model: string | null; seats: number | null;
    images: string[] | null; location_id: string | null;
  }[];
  if (!list.length) return [];
  const { data: photos } = await supabase
    .from('vehicle_photos')
    .select('vehicle_id, url, display_order')
    .in('vehicle_id', list.map((v) => v.id))
    .order('display_order', { ascending: true });
  const photoOf = new Map<string, string>();
  for (const p of (photos ?? []) as { vehicle_id: string; url: string }[]) if (!photoOf.has(p.vehicle_id)) photoOf.set(p.vehicle_id, p.url);

  const { startDateTime, endDateTime } = planRentalWindow(opts.checkIn, opts.checkOut);
  const quoted = await Promise.all(
    list.map(async (v) => {
      const outOfTown = !cityIds.includes(v.location_id ?? '');
      try {
        const r = await opts.quote({
          vehicleId: v.id,
          startDateTime,
          endDateTime,
          useDriver: true,
          isOutOfTownRental: outOfTown,
          paymentMethod: 'wave',
          paymentCurrency: 'XOF',
          quoteOnly: true,
        });
        if (!r.success || !r.quote) return null;
        return {
          id: v.id,
          title: v.title || `${v.brand || ''} ${v.model || ''}`.trim() || 'Véhicule',
          seats: v.seats,
          photo: photoOf.get(v.id) ?? v.images?.[0] ?? null,
          outOfTown,
          quote: r.quote,
        } as PlanVehicle;
      } catch {
        return null;
      }
    }),
  );
  return quoted
    .filter((x): x is PlanVehicle => !!x && x.quote.totalPrice > 0)
    .sort((a, b) => Number(a.outOfTown) - Number(b.outOfTown) || a.quote.totalPrice - b.quote.totalPrice)
    .slice(0, opts.limit ?? 6);
}
