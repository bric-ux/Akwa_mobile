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
  /** Photos de la fiche (colonne images). */
  images?: string[];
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

type Loc = { id: string; parent_id: string | null; type: string | null; name?: string | null };

/** Liste des lieux chargée une seule fois par visite (partagée par les fiches, Le Plan, les suggestions). */
let locationsPromise: Promise<Loc[]> | null = null;
function loadLocations(): Promise<Loc[]> {
  if (!locationsPromise) {
    locationsPromise = Promise.resolve(supabase.from('locations').select('id, parent_id, type, name'))
      .then(({ data, error }) => {
        if (error) throw error;
        return (data ?? []) as Loc[];
      })
      .catch((e) => {
        locationsPromise = null;
        throw e;
      });
  }
  return locationsPromise;
}

/** Ville d'un emplacement (quartier → commune → ville) et tous ses sous-emplacements. */
export async function resolveCity(locationId: string | null): Promise<{ ids: string[]; name: string | null }> {
  if (!locationId) return { ids: [], name: null };
  const locs = await loadLocations();
  const byId = new Map(locs.map((l) => [l.id, l]));
  let city: Loc | undefined = byId.get(locationId);
  for (let i = 0; i < 5 && city && city.type !== 'city' && city.parent_id; i++) city = byId.get(city.parent_id);
  if (!city) return { ids: [locationId], name: null };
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
  return { ids: [...ids], name: city.name ?? null };
}

async function cityLocationIds(locationId: string | null): Promise<string[]> {
  if (!locationId) return [];
  const locs = await loadLocations();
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
  propertyId?: string;
  /** À la place du logement : une ville (assistant « Monte ton Plan »). */
  locationId?: string | null;
  checkIn: string;
  checkOut: string;
  userId: string;
  quote: QuoteFn;
  limit?: number;
  /** Voiture choisie ailleurs (fiche voiture / fiche logement) : toujours incluse si elle est disponible. */
  includeVehicleId?: string | null;
}): Promise<PlanVehicle[]> {
  let locationId = opts.locationId ?? null;
  if (!locationId && opts.propertyId) {
    const { data: prop } = await supabase.from('properties').select('location_id').eq('id', opts.propertyId).maybeSingle();
    locationId = (prop as { location_id?: string | null } | null)?.location_id ?? null;
  }
  const cityIds = await cityLocationIds(locationId);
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
  const rows = [...(vehicles ?? [])] as { id: string }[];
  if (opts.includeVehicleId && !rows.some((v) => v.id === opts.includeVehicleId)) {
    const { data: extra } = await supabase
      .from('vehicles')
      .select('id, title, brand, model, seats, images, location_id, allow_out_of_town, owner_id')
      .eq('id', opts.includeVehicleId)
      .eq('with_driver', true)
      .eq('is_active', true)
      .eq('is_approved', true)
      .neq('owner_id', opts.userId)
      .maybeSingle();
    if (extra) rows.push(extra as { id: string });
  }
  const list = rows as unknown as {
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
          images: v.images ?? [],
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
    .sort(
      (a, b) =>
        Number(b.id === opts.includeVehicleId) - Number(a.id === opts.includeVehicleId) ||
        Number(a.outOfTown) - Number(b.outOfTown) ||
        a.quote.totalPrice - b.quote.totalPrice,
    )
    .slice(0, opts.limit ?? 6);
}

/** Prix réel d'une voiture avec chauffeur pour un séjour (null = indisponible). */
export async function quotePlanVehicle(opts: {
  vehicleId: string;
  locationId: string | null;
  checkIn: string;
  checkOut: string;
  quote: QuoteFn;
  /** false : voiture sans chauffeur. */
  withDriver?: boolean;
}): Promise<PlanVehicleQuote | null> {
  const [{ data: v }, cityIds] = await Promise.all([
    supabase.from('vehicles').select('location_id').eq('id', opts.vehicleId).maybeSingle(),
    cityLocationIds(opts.locationId),
  ]);
  const outOfTown = !!cityIds.length && !cityIds.includes((v as { location_id?: string } | null)?.location_id ?? '');
  const { startDateTime, endDateTime } = planRentalWindow(opts.checkIn, opts.checkOut);
  try {
    const r = await opts.quote({
      vehicleId: opts.vehicleId,
      startDateTime,
      endDateTime,
      useDriver: opts.withDriver !== false,
      isOutOfTownRental: outOfTown,
      paymentMethod: 'wave',
      paymentCurrency: 'XOF',
      quoteOnly: true,
    });
    return r.success && r.quote && r.quote.totalPrice > 0 ? r.quote : null;
  } catch {
    return null;
  }
}

/** Fiche logement : voitures avec chauffeur de la ville (prix par jour, sans dates). */
export type PlanCarTeaser = { id: string; title: string; photo: string | null; pricePerDay: number; seats: number | null };

export async function listPlanCarsForProperty(
  propertyId: string,
  limit = 3,
  /** Emplacement du logement déjà connu par la fiche : évite une requête. */
  knownLocationId?: string | null,
) {
  let locationId = knownLocationId ?? null;
  if (!locationId) {
    const { data: prop } = await supabase.from('properties').select('location_id').eq('id', propertyId).maybeSingle();
    locationId = (prop as { location_id?: string | null } | null)?.location_id ?? null;
  }
  const { ids, name } = await resolveCity(locationId);
  if (!ids.length) return { cars: [] as PlanCarTeaser[], cityName: name };
  // Photos dans la même requête (un seul aller-retour pour les voitures).
  const { data } = await supabase
    .from('vehicles')
    .select('id, title, brand, model, seats, images, price_per_day, vehicle_photos(url, display_order)')
    .eq('with_driver', true)
    .eq('is_active', true)
    .eq('is_approved', true)
    .in('location_id', ids)
    .gt('price_per_day', 0)
    .order('price_per_day', { ascending: true })
    .limit(limit);
  const list = (data ?? []) as unknown as {
    id: string; title: string | null; brand: string | null; model: string | null; seats: number | null;
    images: string[] | null; price_per_day: number;
    vehicle_photos: { url: string; display_order: number | null }[] | null;
  }[];
  const cars: PlanCarTeaser[] = list.map((v) => {
    const first = [...(v.vehicle_photos ?? [])].sort((a, b) => (a.display_order ?? 0) - (b.display_order ?? 0))[0];
    return {
      id: v.id,
      title: v.title || `${v.brand || ''} ${v.model || ''}`.trim() || 'Véhicule',
      photo: first?.url ?? v.images?.[0] ?? null,
      pricePerDay: Number(v.price_per_day),
      seats: v.seats,
    };
  });
  return { cars, cityName: name };
}

/** Fiche voiture : logements de la même ville. */
export type PlanStayTeaser = { id: string; title: string; photo: string | null; pricePerNight: number; maxGuests: number | null };

export async function listPlanStaysForVehicle(locationId: string | null, limit = 3) {
  const { ids, name } = await resolveCity(locationId);
  if (!ids.length) return { stays: [] as PlanStayTeaser[], cityName: name };
  const { data } = await supabase
    .from('properties')
    .select('id, title, price_per_night, max_guests, images, rating, property_type, property_photos(url, display_order, is_main)')
    .eq('is_active', true)
    .eq('is_hidden', false)
    .in('location_id', ids)
    .neq('property_type', 'long_term_rental')
    .gt('price_per_night', 0)
    .order('rating', { ascending: false, nullsFirst: false })
    .limit(limit);
  const stays: PlanStayTeaser[] = ((data ?? []) as {
    id: string; title: string; price_per_night: number; max_guests: number | null; images: string[] | null;
    property_photos: { url: string; display_order: number | null; is_main: boolean | null }[] | null;
  }[]).map((p) => {
    const photos = [...(p.property_photos ?? [])].sort(
      (a, b) => Number(!!b.is_main) - Number(!!a.is_main) || (a.display_order ?? 0) - (b.display_order ?? 0),
    );
    return {
      id: p.id,
      title: p.title,
      photo: photos[0]?.url ?? p.images?.[0] ?? null,
      pricePerNight: Number(p.price_per_night),
      maxGuests: p.max_guests,
    };
  });
  return { stays, cityName: name };
}

/**
 * Fiche voiture : d'autres voitures de la même ville (même carte que les résultats).
 * Renvoie les lignes complètes (avec emplacement et photos triées) pour la carte VehicleCard.
 */
export async function suggestVehicles(opts: {
  vehicleId?: string | null;
  locationId: string | null;
  limit?: number;
}): Promise<Record<string, any>[]> {
  const { ids } = await resolveCity(opts.locationId);
  if (!ids.length) return [];
  let q = supabase
    .from('vehicles')
    .select('*, location:locations(id, name, type, latitude, longitude, parent_id), vehicle_photos(id, url, category, is_main, display_order)')
    .eq('is_active', true)
    .eq('is_approved', true)
    .in('location_id', ids)
    .gt('price_per_day', 0)
    .order('rating', { ascending: false, nullsFirst: false })
    .limit(opts.limit ?? 8);
  if (opts.vehicleId) q = q.neq('id', opts.vehicleId);
  const { data } = await q;
  return ((data ?? []) as Record<string, any>[]).map((v) => ({
    ...v,
    vehicle_photos: [...(v.vehicle_photos ?? [])].sort(
      (a: { is_main?: boolean | null; display_order?: number | null }, b: { is_main?: boolean | null; display_order?: number | null }) =>
        Number(!!b.is_main) - Number(!!a.is_main) || (a.display_order ?? 0) - (b.display_order ?? 0),
    ),
  }));
}
